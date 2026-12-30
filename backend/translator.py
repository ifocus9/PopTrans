"""
translator.py — Hy-MT3-1.8B 翻译引擎模块

使用腾讯 Hy-MT3-1.8B 提供高质量离线翻译。
支持多语言翻译，未指定目标语言时默认进行中英文互译。
使用 llama-cpp-python 进行推理，支持 CPU 加速。
"""

import os
import sys
import re
import json
import time
import socket
import ipaddress
import threading
import logging
from collections import OrderedDict
from typing import Optional, Tuple
from urllib.parse import urljoin, urlsplit

from backend.runtime_paths import application_dir, settings_path

logger = logging.getLogger(__name__)

# ── 模型配置 ──────────────────────────────────────────────

MODEL_ID = "tencent/Hy-MT3-1.8B-GGUF"
MODELSCOPE_MODEL_ID = "Tencent-Hunyuan/Hy-MT3-1.8B-GGUF"
MODEL_FILENAME = "Hy-MT3-1.8B-Q4_K_M.gguf"
DEFAULT_MODEL_ID_ALIAS = "hy-mt3-1.8b"

_BASE_DIR = os.fspath(application_dir())

MODEL_DIR = os.path.join(_BASE_DIR, "models", "Hy-MT3-1.8B-GGUF")
MODEL_PATH = os.path.join(MODEL_DIR, MODEL_FILENAME)


def _models_root_dir() -> str:
    return os.path.join(os.fspath(application_dir()), "models")


def normalize_active_model_relpath(raw: Optional[str]) -> str:
    """Normalize a relative .gguf path inside models/; reject traversal or absolute paths."""
    value = str(raw or "").strip().replace("\\", "/")
    if not value:
        return ""
    if value.startswith("/") or os.path.isabs(value) or ":" in value:
        return ""
    if not value.lower().endswith(".gguf"):
        return ""
    parts = [p for p in value.split("/") if p != ""]
    if not parts or any(p in (".", "..") for p in parts):
        return ""
    return "/".join(parts)


def model_id_from_path(path: str) -> str:
    """Return 'hy-mt3-1.8b' for the default GGUF file, or the filename stem otherwise."""
    name = os.path.basename(path or "")
    if name.lower() == MODEL_FILENAME.lower():
        return DEFAULT_MODEL_ID_ALIAS
    return os.path.splitext(name)[0] or DEFAULT_MODEL_ID_ALIAS


def _read_active_model_relpath() -> str:
    try:
        cfg_file = settings_path()
        if not os.path.exists(cfg_file):
            return ""
        with open(cfg_file, "r", encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            return ""
        return normalize_active_model_relpath(data.get("active_model_path"))
    except Exception:
        return ""


def discover_local_models(models_dir: Optional[str] = None) -> list:
    """Scan models/ recursively for non-empty .gguf files, default model first."""
    root = models_dir or _models_root_dir()
    if not root or not os.path.isdir(root):
        return []
    found = []
    for dirpath, _dirnames, filenames in os.walk(root):
        for name in filenames:
            lower = name.lower()
            if not lower.endswith(".gguf"):
                continue
            full = os.path.join(dirpath, name)
            try:
                if not os.path.isfile(full):
                    continue
                size = os.path.getsize(full)
                if size <= 0:
                    continue
            except OSError:
                continue
            rel = os.path.relpath(full, root).replace("\\", "/")
            found.append(
                {
                    "id": model_id_from_path(full),
                    "rel_path": rel,
                    "filename": name,
                    "size_bytes": size,
                }
            )
    found.sort(
        key=lambda item: (
            0 if item["filename"].lower() == MODEL_FILENAME.lower() else 1,
            item["rel_path"].lower(),
        )
    )
    return found


def _resolve_active_model_path() -> Tuple[str, str, bool]:
    """Resolve (abs_path, rel_path, is_custom) safely inside models/."""
    default_rel = f"Hy-MT3-1.8B-GGUF/{MODEL_FILENAME}"
    rel = _read_active_model_relpath()
    if rel:
        root_real = os.path.realpath(_models_root_dir())
        candidate = os.path.realpath(os.path.join(root_real, *rel.split("/")))
        try:
            in_root = os.path.commonpath([root_real, candidate]) == root_real
        except ValueError:
            in_root = False
        if in_root and os.path.isfile(candidate) and os.path.getsize(candidate) > 0:
            is_custom = os.path.basename(candidate).lower() != MODEL_FILENAME.lower()
            return candidate, rel, is_custom
        logger.warning("配置的自定义模型无效或不存在 (%s)，回退默认模型", rel)
    return MODEL_PATH, default_rel, False

MODEL_SOURCE_MODELSCOPE = "modelscope"
MODEL_SOURCE_HUGGINGFACE = "huggingface"
MODEL_SOURCE_CUSTOM = "custom"
MODELSCOPE_BASE_URL = "https://modelscope.cn"
HF_ENDPOINT = "https://huggingface.co"
os.environ.setdefault("HF_ENDPOINT", HF_ENDPOINT)

# 离线模式开关：设置环境变量 POPTRANS_OFFLINE=1 时禁止联网下载（其余情况本地缺模型即自动下载）。
_OFFLINE_MODE = os.environ.get("POPTRANS_OFFLINE", "").strip() == "1"

# Hy-MT3 推荐参数
MODEL_N_CTX = 1536
TRANSLATION_MAX_TOKENS = 384
CACHE_MAX_ENTRIES = 256
_MAX_MODEL_REDIRECTS = 5
_MAX_CPU_THREADS = 256


class UnsafeModelURLError(ValueError):
    """Raised when a model download URL targets an unapproved or local address."""


def _is_http_url(raw: str) -> bool:
    """Return True when raw is an http or https URL with a non-empty host."""
    try:
        parsed = urlsplit((raw or "").strip())
    except ValueError:
        return False
    return parsed.scheme.lower() in ("http", "https") and bool(parsed.netloc)


def _read_model_download_config() -> Tuple[str, str]:
    """Read normalized (model_download_source, model_download_base_url) from settings.json."""
    try:
        path = settings_path()
        if not os.path.exists(path):
            return MODEL_SOURCE_MODELSCOPE, ""
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return MODEL_SOURCE_MODELSCOPE, ""
    if not isinstance(data, dict):
        return MODEL_SOURCE_MODELSCOPE, ""

    source = str(data.get("model_download_source") or "").strip().lower()
    base_url = str(data.get("model_download_base_url") or "").strip().rstrip("/")
    if source == MODEL_SOURCE_CUSTOM:
        if _is_http_url(base_url):
            return MODEL_SOURCE_CUSTOM, base_url
        return MODEL_SOURCE_MODELSCOPE, ""
    if source in (MODEL_SOURCE_MODELSCOPE, MODEL_SOURCE_HUGGINGFACE):
        return source, base_url if _is_http_url(base_url) else ""
    return MODEL_SOURCE_MODELSCOPE, ""


def _resolve_model_url(source: str, base_url: str = "") -> Tuple[str, str]:
    """Resolve (download_url, display_label) for the selected download source."""
    normalized = (source or "").strip().lower()
    cleaned_base = (base_url or "").strip().rstrip("/")

    if normalized == MODEL_SOURCE_CUSTOM and _is_http_url(cleaned_base):
        if cleaned_base.lower().endswith(".gguf"):
            return cleaned_base, "自定义下载链接"
        return f"{cleaned_base}/{MODEL_ID}/resolve/main/{MODEL_FILENAME}", "自定义镜像源"

    if normalized == MODEL_SOURCE_HUGGINGFACE:
        return f"{HF_ENDPOINT}/{MODEL_ID}/resolve/main/{MODEL_FILENAME}", "HuggingFace 官网"

    return (
        f"{MODELSCOPE_BASE_URL}/models/{MODELSCOPE_MODEL_ID}/resolve/master/{MODEL_FILENAME}",
        "魔搭 ModelScope",
    )
# 长文翻译：上下文窗口有限（n_ctx=1536）。单次请求必须同时容纳
# prompt 模板、源文与译文，源文过长时要么触发 "requested tokens exceed
# context window" 报错，要么输出被 max_tokens 截断。因此：
#   - 源文按句子边界分块，每块输入估算不超过 SOURCE_MAX_TOKENS；
#   - 每块按剩余上下文动态分配输出上限（最高 OUTPUT_MAX_TOKENS）。
OUTPUT_MAX_TOKENS = 768
TEMPLATE_OVERHEAD_TOKENS = 64
SAFETY_MARGIN_TOKENS = 32
SOURCE_MAX_TOKENS = (
    MODEL_N_CTX - TEMPLATE_OVERHEAD_TOKENS - OUTPUT_MAX_TOKENS - SAFETY_MARGIN_TOKENS
)

GENERATION_CONFIG = {
    "temperature": 0.7,
    "top_p": 0.6,
    "top_k": 20,
    "repeat_penalty": 1.05,
    # max_tokens 由 _complete 按剩余上下文动态计算，这里不写死。
}

# 语言名称映射
LANG_NAMES = {
    "zh": "中文",
    "en": "英语",
    "vi": "越南语",
    "ja": "日语",
    "tr": "土耳其语",
    "ko": "韩语",
    "th": "泰语",
    "it": "意大利语",
    "id": "印度尼西亚语",
    "ms": "马来语",
    "tl": "菲律宾语",
    "hi": "印地语",
    "zh-hant": "繁体中文",
    "fr": "法语",
    "es": "西班牙语",
    "de": "德语",
    "pt": "葡萄牙语",
    "ru": "俄语",
    "ar": "阿拉伯语",
    "pl": "波兰语",
    "cs": "捷克语",
    "nl": "荷兰语",
    "km": "高棉语",
    "my": "缅甸语",
    "fa": "波斯语",
    "gu": "古吉拉特语",
    "ur": "乌尔都语",
    "te": "泰卢固语",
    "mr": "马拉地语",
    "he": "希伯来语",
    "bn": "孟加拉语",
    "ta": "泰米尔语",
    "uk": "乌克兰语",
    "bo": "藏语",
    "kk": "哈萨克语",
    "mn": "蒙古语",
    "ug": "维吾尔语",
    "yue": "粤语",
}

LANG_NAMES_EN = {
    "zh": "Chinese",
    "en": "English",
    "vi": "Vietnamese",
    "ja": "Japanese",
    "tr": "Turkish",
    "ko": "Korean",
    "th": "Thai",
    "it": "Italian",
    "id": "Indonesian",
    "ms": "Malay",
    "tl": "Filipino",
    "hi": "Hindi",
    "zh-hant": "Traditional Chinese",
    "fr": "French",
    "es": "Spanish",
    "de": "German",
    "pt": "Portuguese",
    "ru": "Russian",
    "ar": "Arabic",
    "pl": "Polish",
    "cs": "Czech",
    "nl": "Dutch",
    "km": "Khmer",
    "my": "Burmese",
    "fa": "Persian",
    "gu": "Gujarati",
    "ur": "Urdu",
    "te": "Telugu",
    "mr": "Marathi",
    "he": "Hebrew",
    "bn": "Bengali",
    "ta": "Tamil",
    "uk": "Ukrainian",
    "bo": "Tibetan",
    "kk": "Kazakh",
    "mn": "Mongolian",
    "ug": "Uyghur",
    "yue": "Cantonese",
}

LANG_ALIASES = {
    "中文": "zh",
    "汉语": "zh",
    "普通话": "zh",
    "chinese": "zh",
    "英语": "en",
    "英文": "en",
    "english": "en",
    "越南语": "vi",
    "越南文": "vi",
    "vietnamese": "vi",
    "日语": "ja",
    "日文": "ja",
    "japanese": "ja",
    "土耳其语": "tr",
    "turkish": "tr",
    "韩语": "ko",
    "韩文": "ko",
    "korean": "ko",
    "泰语": "th",
    "thai": "th",
    "意大利语": "it",
    "italian": "it",
    "印度尼西亚语": "id",
    "印尼语": "id",
    "indonesian": "id",
    "马来语": "ms",
    "malay": "ms",
    "菲律宾语": "tl",
    "filipino": "tl",
    "印地语": "hi",
    "hindi": "hi",
    "繁体中文": "zh-hant",
    "traditional chinese": "zh-hant",
    "法语": "fr",
    "french": "fr",
    "西班牙语": "es",
    "西班牙文": "es",
    "spanish": "es",
    "德语": "de",
    "german": "de",
    "葡萄牙语": "pt",
    "portuguese": "pt",
    "俄语": "ru",
    "russian": "ru",
    "阿拉伯语": "ar",
    "arabic": "ar",
    "波兰语": "pl",
    "polish": "pl",
    "捷克语": "cs",
    "czech": "cs",
    "荷兰语": "nl",
    "dutch": "nl",
    "高棉语": "km",
    "khmer": "km",
    "缅甸语": "my",
    "burmese": "my",
    "波斯语": "fa",
    "persian": "fa",
    "古吉拉特语": "gu",
    "gujarati": "gu",
    "乌尔都语": "ur",
    "urdu": "ur",
    "泰卢固语": "te",
    "telugu": "te",
    "马拉地语": "mr",
    "marathi": "mr",
    "希伯来语": "he",
    "hebrew": "he",
    "孟加拉语": "bn",
    "bengali": "bn",
    "泰米尔语": "ta",
    "tamil": "ta",
    "乌克兰语": "uk",
    "ukrainian": "uk",
    "藏语": "bo",
    "tibetan": "bo",
    "哈萨克语": "kk",
    "kazakh": "kk",
    "蒙古语": "mn",
    "mongolian": "mn",
    "维吾尔语": "ug",
    "uyghur": "ug",
    "粤语": "yue",
    "cantonese": "yue",
}


def normalize_target_language(target_lang: Optional[str]) -> Optional[str]:
    """Return a supported ISO language code, or None for automatic mode."""
    if target_lang is None:
        return None

    value = str(target_lang).strip()
    if not value:
        return None

    normalized = value.lower().replace("_", "-")
    if normalized in LANG_NAMES:
        return normalized

    language_code = normalized.split("-", 1)[0]
    if language_code in LANG_NAMES:
        return language_code

    alias = LANG_ALIASES.get(normalized) or LANG_ALIASES.get(value)
    if alias:
        return alias

    supported = ", ".join(sorted(LANG_NAMES))
    raise ValueError(
        f"不支持的目标语言: {value}，支持的语言代码: {supported}"
    )


# 翻译 prompt 模板
PROMPT_TEMPLATE = (
    "Translate the following text into {target_lang}. Note that you should "
    "only output the translated result without any additional explanation:\n\n"
    "{source_text}"
)

TRANSLATION_STYLES = {
    "default": "",
    "academic": "in a formal academic style",
    "technical": "in a technical documentation style, keeping code identifiers and technical terms intact",
    "concise": "in a concise, natural way",
}

TRANSLATION_STYLES_ZH = {
    "default": "",
    "academic": "以正式学术风格",
    "technical": "以技术文档风格（保留代码与专业术语）",
    "concise": "以简洁自然的风格",
}

MAX_GLOSSARY_ENTRIES = 200
MAX_GLOSSARY_FIELD_LEN = 120
MAX_MATCHED_GLOSSARY = 24


def normalize_translation_style(style: Optional[str]) -> str:
    """Return a supported translation style key, defaulting to 'default'."""
    if style is None:
        return "default"
    value = str(style).strip().lower()
    if not value:
        return "default"
    if value in TRANSLATION_STYLES:
        return value
    supported = ", ".join(TRANSLATION_STYLES)
    raise ValueError(f"不支持的翻译风格: {value}，支持的风格: {supported}")


def normalize_glossary(glossary: Optional[list]) -> Tuple[Tuple[str, str], ...]:
    """Normalize glossary entries into an immutable deduplicated tuple."""
    if not glossary:
        return ()
    seen = set()
    normalized = []
    for item in glossary:
        src = ""
        tgt = ""
        if isinstance(item, dict):
            src = str(item.get("source") or "").strip()
            tgt = str(item.get("target") or "").strip()
        elif isinstance(item, (list, tuple)) and len(item) >= 2:
            src = str(item[0] or "").strip()
            tgt = str(item[1] or "").strip()
        else:
            src = str(getattr(item, "source", "") or "").strip()
            tgt = str(getattr(item, "target", "") or "").strip()
        if not src or not tgt:
            continue
        src = src[:MAX_GLOSSARY_FIELD_LEN]
        tgt = tgt[:MAX_GLOSSARY_FIELD_LEN]
        key = src.lower()
        if key in seen:
            continue
        seen.add(key)
        normalized.append((src, tgt))
        if len(normalized) >= MAX_GLOSSARY_ENTRIES:
            break
    return tuple(normalized)


def filter_glossary_for_text(
    source_text: str,
    glossary: Tuple[Tuple[str, str], ...],
) -> Tuple[Tuple[str, str], ...]:
    """Keep only glossary terms that actually appear in source_text."""
    if not source_text or not glossary:
        return ()
    text_lower = source_text.lower()
    matched = []
    for src, tgt in glossary:
        if src.lower() in text_lower:
            matched.append((src, tgt))
            if len(matched) >= MAX_MATCHED_GLOSSARY:
                break
    return tuple(matched)


def build_translation_prompt(
    target_lang: str,
    source_text: str,
    style: str = "default",
    glossary: Tuple[Tuple[str, str], ...] = (),
) -> str:
    """Build Hy-MT3 prompt using official terminology format and inline style clauses."""
    normalized_style = style if style in TRANSLATION_STYLES else "default"

    if glossary:
        glossary_lines = "\n".join(f"{src} 翻译成{tgt}" for src, tgt in glossary)
        style_zh = TRANSLATION_STYLES_ZH[normalized_style]
        return (
            f"参考下面的翻译：\n"
            f"{glossary_lines}\n"
            f"将以下文本{style_zh}翻译为{LANG_NAMES[target_lang]}，注意只需要输出翻译后的结果，不要额外解释：\n\n"
            f"{source_text}"
        )

    if normalized_style == "default":
        return PROMPT_TEMPLATE.format(
            target_lang=LANG_NAMES_EN[target_lang],
            source_text=source_text,
        )

    if normalized_style == "concise":
        return (
            f"Translate the following text into concise, natural {LANG_NAMES_EN[target_lang]}. "
            "Note that you should only output the translated result without any additional explanation:\n\n"
            f"{source_text}"
        )

    style_clause = TRANSLATION_STYLES[normalized_style]
    return (
        f"Translate the following text into {LANG_NAMES_EN[target_lang]} {style_clause}. "
        "Note that you should only output the translated result without any additional explanation:\n\n"
        f"{source_text}"
    )


# ── 长文分块 ──────────────────────────────────────────────

# 中文/日文等 CJK 二元码约 1 token/字，其余按 ~0.35 token/字符估算。
# 估算刻意偏保守，宁可多切一刀也绝不让单块溢出上下文。
_CJK_TOKEN_CHARS_RE = re.compile(r'[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]')
_NON_CJK_TOKEN_CHARS_RE = re.compile(r'[^\s\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]')
# 博客/文档常见断点：中文句末标点、英文句号后空白、以及换行/空行。
_SENTENCE_SPLIT_RE = re.compile(r'[\u3002\uff01\uff1f!?.…;;\n]+|(?<=[a-zA-Z0-9\u4e00-\u9fff])\.\s+')


def estimate_tokens(text: str) -> int:
    """估算 llama.cpp BPE 的 token 数（保守加权 + 少量固定开销）。"""
    if not text:
        return 0
    cjk = len(_CJK_TOKEN_CHARS_RE.findall(text))
    other = len(_NON_CJK_TOKEN_CHARS_RE.findall(text))
    return int(cjk * 1.0 + other * 0.35) + 8


def _hard_split_by_tokens(text: str, max_tokens: int) -> list[str]:
    """按 token 估算将一段超长文本硬切为多块（逐字符累积）。"""
    pieces = []
    current = []
    current_tokens = 0
    for char in text:
        if _CJK_TOKEN_CHARS_RE.match(char):
            tok = 1.0
        elif not char.isspace():
            tok = 0.35
        else:
            tok = 0.0
        if current and current_tokens + tok > max_tokens:
            pieces.append("".join(current))
            current = []
            current_tokens = 0
        current.append(char)
        current_tokens += tok
    if current:
        pieces.append("".join(current))
    return pieces


def _split_long_text(text: str, token_counter=None):
    """把超长源文按句子边界拆成可放入单次上下文的块。

    Returns:
        (chunks, split): split 为 True 表示发生了分块。
        未超限时直接返回 [text], False，保持原有单次推理路径。
    """
    count_tokens = token_counter or estimate_tokens
    if count_tokens(text) <= SOURCE_MAX_TOKENS:
        return [text], False

    parts = [p.strip() for p in _SENTENCE_SPLIT_RE.split(text) if p and p.strip()]
    if not parts:
        parts = [text]

    chunks = []
    current = []
    current_tokens = 0
    for part in parts:
        part_tokens = count_tokens(part)
        if part_tokens > SOURCE_MAX_TOKENS:
            if current:
                chunks.append("\n".join(current))
                current = []
                current_tokens = 0
            chunks.extend(_hard_split_by_tokens(part, SOURCE_MAX_TOKENS))
            continue
        if current and current_tokens + part_tokens > SOURCE_MAX_TOKENS:
            chunks.append("\n".join(current))
            current = []
            current_tokens = 0
        current.append(part)
        current_tokens += part_tokens
    if current:
        chunks.append("\n".join(current))
    return chunks, True


def _validate_model_url(url: str) -> str:
    """Reject non-HTTP schemes and loopback/private/link-local/reserved hosts."""
    try:
        parts = urlsplit(url)
    except ValueError as error:
        raise UnsafeModelURLError(f"无效的下载地址: {error}") from error

    scheme = parts.scheme.lower()
    if scheme not in ("http", "https"):
        raise UnsafeModelURLError(f"仅支持 http/https 下载地址: {url}")

    host = parts.hostname
    if not host:
        raise UnsafeModelURLError(f"下载地址缺少主机名: {url}")

    lowered = host.lower()
    if lowered == "localhost" or lowered.endswith(".localhost"):
        raise UnsafeModelURLError(f"拒绝下载到本机地址: {host}")

    addresses = []
    literal_host = host.split("%", 1)[0]
    try:
        addresses = [ipaddress.ip_address(literal_host)]
    except ValueError:
        try:
            port = parts.port or (443 if scheme == "https" else 80)
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except OSError as error:
            raise UnsafeModelURLError(f"无法解析下载地址主机 {host}: {error}") from error
        for info in infos:
            raw = str(info[4][0]).split("%", 1)[0]
            try:
                addresses.append(ipaddress.ip_address(raw))
            except ValueError:
                continue

    if not addresses:
        raise UnsafeModelURLError(f"下载地址无法解析: {host}")

    for address in addresses:
        if (
            address.is_loopback
            or address.is_private
            or address.is_link_local
            or address.is_reserved
            or address.is_multicast
            or address.is_unspecified
        ):
            raise UnsafeModelURLError(f"下载地址 {host} 指向回环/内网/保留地址，已拒绝")

    return url


def _request_with_validated_redirects(session, method: str, url: str, **kwargs):
    """Issue an HTTP request while validating every redirect hop before following."""
    current = url
    for _ in range(_MAX_MODEL_REDIRECTS + 1):
        _validate_model_url(current)
        response = session.request(method, current, allow_redirects=False, **kwargs)
        if response.status_code in (301, 302, 303, 307, 308):
            location = response.headers.get("Location")
            response.close()
            if not location:
                raise IOError("下载服务器返回了缺少 Location 的重定向")
            current = urljoin(current, location)
            continue
        return response
    raise IOError("模型下载重定向次数过多")


def _read_acceleration_preference() -> str:
    """读取用户配置的推理硬件偏好（auto / gpu / cpu）"""
    try:
        cfg_file = settings_path()
        if cfg_file.is_file():
            data = json.loads(cfg_file.read_text(encoding="utf-8"))
            dev = str(data.get("acceleration_device", "auto")).strip().lower()
            if dev in ("auto", "gpu", "cpu"):
                return dev
    except Exception as e:
        logger.warning("读取加速配置失败，使用默认 auto: %s", e)
    return "auto"


def _read_cpu_threads() -> int:
    """读取用户配置的 CPU 推理线程数（0 表示自动检测）"""
    try:
        cfg_file = settings_path()
        if cfg_file.is_file():
            data = json.loads(cfg_file.read_text(encoding="utf-8"))
            raw = data.get("cpu_threads", 0)
            if isinstance(raw, bool):
                return 0
            val = int(raw)
            if val <= 0:
                return 0
            return min(val, _MAX_CPU_THREADS)
    except Exception as e:
        logger.warning("读取 CPU 线程数配置失败，使用自动检测: %s", e)
    return 0


def _resolve_n_threads(configured: Optional[int] = None) -> int:
    """Return effective llama.cpp worker thread count."""
    if configured is not None and not isinstance(configured, bool) and 0 < int(configured) <= _MAX_CPU_THREADS:
        return int(configured)
    return max(1, os.cpu_count() or 4)


class Translator:
    """Hy-MT3-1.8B 翻译引擎封装（使用 llama-cpp-python）"""

    # 中文 Unicode 范围正则
    _CJK_PATTERN = re.compile(r'[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]')

    def __init__(self):
        self.ready = False
        self._model = None
        self._setup_lock = threading.Lock()
        self._infer_lock = threading.Lock()
        self._cache_lock = threading.Lock()
        self._translation_cache = OrderedDict()
        self._status_message = "翻译引擎未初始化"
        self._configured_device = "auto"
        self._actual_device = "cpu"
        self._gpu_layers = 0
        self._configured_threads = 0
        self._actual_threads = _resolve_n_threads(0)
        self._active_model_path = MODEL_PATH
        self._active_model_relpath = f"Hy-MT3-1.8B-GGUF/{MODEL_FILENAME}"
        self._active_model_id = DEFAULT_MODEL_ID_ALIAS

    @property
    def status(self) -> str:
        return self._status_message

    @property
    def active_model_id(self) -> str:
        return self._active_model_id

    @property
    def active_model_relpath(self) -> str:
        return self._active_model_relpath

    @property
    def device_info(self) -> dict:
        return {
            "configured": self._configured_device,
            "actual": self._actual_device,
            "gpu_layers": self._gpu_layers,
            "configured_threads": self._configured_threads,
            "threads": self._actual_threads,
        }

    # ── 初始化 ──────────────────────────────────────────────

    def setup(self, on_ready=None, on_status=None):
        """
        异步初始化翻译引擎（加载模型）。

        Args:
            on_ready: 初始化完成时的回调 callback(success: bool)
            on_status: 状态变化时的回调 callback(message: str)
        """
        thread = threading.Thread(
            target=self._setup_worker,
            args=(on_ready, on_status),
            daemon=True,
        )
        thread.start()

    def _setup_worker(self, on_ready, on_status):
        """后台线程：加载模型"""
        def update_status(msg):
            self._status_message = msg
            logger.info(msg)
            if on_status:
                on_status(msg)

        with self._setup_lock:
            try:
                target_path, rel_path, is_custom = _resolve_active_model_path()
                self._active_model_path = target_path
                self._active_model_relpath = rel_path
                self._active_model_id = model_id_from_path(target_path)

                # 本地缺少默认模型时，按配置的下载源自动下载
                if not is_custom and not os.path.exists(target_path):
                    if _OFFLINE_MODE:
                        raise FileNotFoundError(
                            f"模型文件未找到: {target_path}\n"
                            "当前为离线模式（POPTRANS_OFFLINE=1），已禁止联网下载。"
                            "请将模型文件放置到上述路径，或取消离线模式后重试。"
                        )
                    update_status("首次使用需下载 Hy-MT3 模型（约 1.26GB）...")
                    self._download_model(update_status)

                update_status(f"正在加载翻译模型 ({self._active_model_id})...")
                self._load_model()
                loaded_status = self._status_message
                self._warmup_model()
                self._status_message = loaded_status

                self.ready = True
                update_status(self._status_message)

                if on_ready:
                    on_ready(True)

            except Exception as e:
                error_msg = f"翻译引擎初始化失败: {e}"
                update_status(error_msg)
                logger.exception("翻译引擎初始化异常")
                if on_ready:
                    on_ready(False)

    def _download_model(self, update_status):
        """按配置下载源下载 Hy-MT3 GGUF 模型（支持断点续传、重试）"""
        import requests

        source, base_url = _read_model_download_config()
        url, source_label = _resolve_model_url(source, base_url)
        update_status(f"正在从 {source_label} 下载模型...")
        os.makedirs(MODEL_DIR, exist_ok=True)

        # 走系统代理访问下载源（默认 requests 行为），避免直连被网络阻断。
        # 证书校验保持开启；如需自定义 CA，请使用 REQUESTS_CA_BUNDLE。
        session = requests.Session()
        try:
            _validate_model_url(url)
        except UnsafeModelURLError as e:
            update_status(f"模型下载地址不安全，已拒绝: {e}")
            raise RuntimeError(f"模型下载地址不安全，已拒绝: {e}") from e

        # 探测文件大小（最多重试 5 次）
        total_size = 1348432160
        for attempt in range(1, 6):
            try:
                with _request_with_validated_redirects(
                    session,
                    "HEAD",
                    url,
                    timeout=(15, 30),
                ) as resp:
                    resp.raise_for_status()
                    try:
                        size = int(resp.headers.get("Content-Length", total_size))
                    except (ValueError, TypeError):
                        size = total_size
                    if size >= 1024 * 1024:
                        total_size = size
                break
            except UnsafeModelURLError as e:
                update_status(f"模型下载地址不安全，已拒绝: {e}")
                raise RuntimeError(f"模型下载地址不安全，已拒绝: {e}") from e
            except Exception as e:
                logger.warning("探测模型大小第 %d/5 次失败: %s", attempt, e)
                if attempt == 5:
                    update_status("无法获取模型大小，使用默认 1.26GB 继续下载")
                else:
                    update_status(f"连接 {source_label} 失败，正在重试（{attempt}/5）...")
                    time.sleep(1)

        part_path = MODEL_PATH + ".part"
        max_retries = 10
        chunk_size = 1024 * 1024  # 1 MB

        for attempt in range(1, max_retries + 1):
            existing = 0
            if os.path.exists(part_path):
                existing = os.path.getsize(part_path)
                if existing >= total_size:
                    os.replace(part_path, MODEL_PATH)
                    update_status("模型下载完成")
                    return

            headers = {}
            mode = "wb"
            if existing > 0:
                headers["Range"] = f"bytes={existing}-"
                mode = "ab"

            response = None
            try:
                response = _request_with_validated_redirects(
                    session,
                    "GET",
                    url,
                    stream=True,
                    headers=headers,
                    timeout=(15, 300),
                )

                # 200 表示服务器忽略 Range 要求从头传；206 才是断点续传
                if response.status_code == 206:
                    content_range = response.headers.get("Content-Range", "")
                    # bytes 402536757-1133080447/1133080448
                    if content_range and "/" in content_range:
                        try:
                            total_size = int(content_range.split("/")[-1])
                        except (ValueError, IndexError):
                            pass
                elif response.status_code == 200:
                    # 不支持 Range，只能从头再来
                    existing = 0
                    mode = "wb"
                    update_status("服务器不支持断点续传，从头开始下载...")
                elif response.status_code == 416:
                    # .part 文件偏移超出远端大小或 Range 校验失败，清理后从头重下
                    try:
                        os.remove(part_path)
                    except OSError:
                        pass
                    if attempt < max_retries:
                        update_status("断点续传校验异常，从头开始下载...")
                        continue
                    response.raise_for_status()
                else:
                    response.raise_for_status()

                downloaded = existing
                last_reported_mb = existing // (1024 * 1024)
                fsync_counter = 0
                with open(part_path, mode) as f:
                    for chunk in response.iter_content(chunk_size=chunk_size):
                        if not chunk:
                            continue
                        f.write(chunk)
                        downloaded += len(chunk)
                        fsync_counter += len(chunk)
                        # 每写入约 10 MB 做一次 fsync，确保断点可靠
                        if fsync_counter >= 10 * 1024 * 1024:
                            f.flush()
                            os.fsync(f.fileno())
                            fsync_counter = 0
                        current_mb = downloaded // (1024 * 1024)
                        if current_mb > last_reported_mb:
                            last_reported_mb = current_mb
                            percent = min(int(downloaded / total_size * 100), 100)
                            update_status(
                                f"正在下载模型... {downloaded / (1024*1024):.1f}/{total_size / (1024*1024):.1f} MB ({percent}%)"
                            )
                    f.flush()
                    os.fsync(f.fileno())

                if downloaded >= total_size:
                    os.replace(part_path, MODEL_PATH)
                    update_status("模型下载完成")
                    return

                # 走到这里说明连接被提前关闭，但已有数据已落盘，可续传
                raise IOError(f"连接提前关闭：已下载 {downloaded} / {total_size} 字节")

            except UnsafeModelURLError as e:
                update_status(f"模型下载地址不安全，已拒绝: {e}")
                raise RuntimeError(f"模型下载地址不安全，已拒绝: {e}") from e
            except Exception as e:
                logger.warning("模型下载第 %d/%d 次失败: %s", attempt, max_retries, e)
                if attempt < max_retries:
                    wait = min(2 ** (attempt - 1), 30)  # 1, 2, 4, 8, 16, 30...
                    update_status(
                        f"下载中断，已保存 {existing / (1024*1024):.1f} MB，"
                        f"{wait} 秒后断点续传（{attempt}/{max_retries}）..."
                    )
                    time.sleep(wait)
                else:
                    update_status(f"模型下载失败（已重试 {max_retries} 次）: {e}")
                    raise RuntimeError(f"模型下载失败（已重试 {max_retries} 次）: {e}") from e
            finally:
                if response is not None:
                    response.close()

    def _load_model(self):
        """加载 llama-cpp-python 模型，支持根据配置启用显卡加速并在异常时自动回退 CPU"""
        # PyInstaller 打包后，需要手动设置 DLL 路径
        if getattr(sys, 'frozen', False):
            import ctypes
            _internal_dir = os.path.join(os.path.dirname(sys.executable), '_internal')
            _lib_dir = os.path.join(_internal_dir, 'llama_cpp', 'lib')
            if os.path.exists(_lib_dir):
                os.add_dll_directory(_lib_dir)
                os.environ["PATH"] = _lib_dir + os.pathsep + os.environ.get("PATH", "")

        from llama_cpp import Llama, llama_supports_gpu_offload

        preference = _read_acceleration_preference()
        configured_threads = _read_cpu_threads()
        n_threads = _resolve_n_threads(configured_threads)
        self._configured_device = preference
        self._configured_threads = configured_threads
        self._actual_threads = n_threads

        target_path, rel_path, _is_custom = _resolve_active_model_path()
        self._active_model_path = target_path
        self._active_model_relpath = rel_path
        self._active_model_id = model_id_from_path(target_path)

        def load_llama(n_gpu_layers: int):
            common_kwargs = {
                "model_path": self._active_model_path,
                "n_ctx": MODEL_N_CTX,
                "n_gpu_layers": n_gpu_layers,
                "n_threads": n_threads,
                "verbose": False,
            }
            try:
                model = Llama(**common_kwargs, flash_attn=True)
            except (TypeError, ValueError, RuntimeError) as fa_err:
                logger.debug("flash_attn=True 未启用 (%s)，回退标准注意力", fa_err)
                model = Llama(**common_kwargs)

            try:
                from llama_cpp import LlamaRAMCache

                # 64MB 内存前缀缓存：复用固定翻译指令前缀的 KV Cache，降低短句首字延迟
                model.set_cache(LlamaRAMCache(capacity_bytes=64 * 1024 * 1024))
            except Exception as cache_err:
                logger.debug("初始化 LlamaRAMCache 跳过: %s", cache_err)
            return model

        can_gpu = False
        try:
            can_gpu = bool(llama_supports_gpu_offload())
        except Exception:
            can_gpu = False

        logger.info(
            "加载翻译模型: 配置偏好=%s, 线程数=%d(配置=%d), 环境支持GPU卸载=%s",
            preference,
            n_threads,
            configured_threads,
            can_gpu,
        )

        if preference == "cpu":
            logger.info("用户配置使用 CPU 推理")
            self._model = load_llama(0)
            self._actual_device = "cpu"
            self._gpu_layers = 0
            self._status_message = "翻译引擎就绪 (CPU)"
            return

        if not can_gpu:
            if preference == "gpu":
                logger.warning("用户配置为 GPU 模式，但当前 llama-cpp 运行库未启用 GPU 支持，降级使用 CPU")
            else:
                logger.info("当前环境未检测到 GPU 卸载支持，使用 CPU 推理")
            self._model = load_llama(0)
            self._actual_device = "cpu"
            self._gpu_layers = 0
            self._status_message = "翻译引擎就绪 (CPU)"
            return

        # 尝试使用 GPU 加载
        try:
            logger.info("尝试启用显卡 (GPU) 加速加载模型 (n_gpu_layers=-1)...")
            self._model = load_llama(-1)
            self._actual_device = "gpu"
            self._gpu_layers = -1
            self._status_message = "翻译引擎就绪 (GPU 加速)"
            logger.info("模型成功加载至 GPU")
        except Exception as gpu_err:
            logger.warning("显卡 (GPU) 加载失败 (%s)，安全降级至纯 CPU 模式...", gpu_err)
            self._model = load_llama(0)
            self._actual_device = "cpu"
            self._gpu_layers = 0
            self._status_message = "翻译引擎就绪 (CPU 降级)"


    def _warmup_model(self):
        """执行 1-token 轻量预热，提前完成 mmap 缺页与 GPU 计算管线编译。"""
        if self._model is None:
            return
        try:
            prompt = build_translation_prompt("en", "你好")
            with self._infer_lock:
                self._model.create_chat_completion(
                    messages=[{"role": "user", "content": prompt}],
                    max_tokens=1,
                    temperature=0.0,
                )
            logger.info("翻译模型预热完成")
        except Exception as exc:
            logger.debug("翻译模型预热跳过: %s", exc)

    def _count_tokens(self, text: str) -> int:
        """优先使用模型原生 tokenizer 统计 token 数，不可用时回退保守估算。"""
        if self._model is not None and hasattr(self._model, "tokenize"):
            try:
                return len(self._model.tokenize(text.encode("utf-8"), add_bos=False))
            except Exception:
                pass
        return estimate_tokens(text)

    def _compute_max_tokens(self, source_text: str, prompt: str) -> int:
        """按剩余上下文与源文长度动态计算输出上限，防止短句发散或上下文溢出。"""
        prompt_tokens = self._count_tokens(prompt)
        source_tokens = self._count_tokens(source_text)
        remaining_ctx = MODEL_N_CTX - prompt_tokens - SAFETY_MARGIN_TOKENS
        proportional_cap = max(64, int(source_tokens * 3.0) + 32)
        return max(64, min(OUTPUT_MAX_TOKENS, remaining_ctx, proportional_cap))

    def close(self):
        """Release the loaded llama.cpp model before application exit."""
        self.ready = False
        model = self._model
        self._model = None
        if model and hasattr(model, "close"):
            model.close()
    # ── 翻译 ──────────────────────────────────────────────

    def _complete(
        self,
        source_text: str,
        target_code: str,
        style: str = "default",
        glossary: Tuple[Tuple[str, str], ...] = (),
    ) -> Optional[str]:
        """单次调用模型完成一段文本的翻译，按剩余上下文与源文长度动态分配输出上限。"""
        matched_glossary = filter_glossary_for_text(source_text, glossary)
        prompt = build_translation_prompt(
            target_code,
            source_text,
            style=style,
            glossary=matched_glossary,
        )
        max_tokens = self._compute_max_tokens(source_text, prompt)

        with self._infer_lock:
            response = self._model.create_chat_completion(
                messages=[{"role": "user", "content": prompt}],
                max_tokens=max_tokens,
                **GENERATION_CONFIG,
            )
        if (
            response
            and "choices" in response
            and len(response["choices"]) > 0
        ):
            content = response["choices"][0]["message"]["content"]
            if content and content.strip():
                return content.strip()
        return None

    def translate(
        self,
        text: str,
        target_lang: Optional[str] = None,
        style: Optional[str] = None,
        glossary: Optional[list] = None,
    ) -> Tuple[Optional[str], Optional[str]]:
        """
        翻译文本。未指定目标语言时，自动进行中英文互译。

        Args:
            text: 待翻译文本
            target_lang: 目标语言代码或名称，例如 vi、vi-VN、越南语
            style: 翻译风格（default / academic / technical / concise）
            glossary: 可选自定义术语表列表

        Returns:
            (翻译结果, 错误信息) — 成功时错误信息为 None
        """
        if not self.ready:
            return None, self._status_message

        text = text.strip()
        if not text:
            return None, "文本为空"

        try:
            normalized_target = normalize_target_language(target_lang)
            normalized_style = normalize_translation_style(style)
        except ValueError as error:
            return None, str(error)

        normalized_glossary = normalize_glossary(glossary)
        matched_glossary = filter_glossary_for_text(text, normalized_glossary)
        cache_key = (
            text,
            normalized_target or "auto",
            normalized_style,
            matched_glossary,
        )
        cached_result = self._get_cached_translation(cache_key)
        if cached_result is not None:
            logger.info(f"翻译缓存命中: {text[:30]}...")
            return cached_result, None

        try:
            if normalized_target:
                tgt_lang = LANG_NAMES[normalized_target]
                direction = f"目标语言={tgt_lang}"
                target_code = normalized_target
            else:
                # 保留现有前端依赖的中英自动互译行为。
                if self._is_chinese(text):
                    tgt_lang = LANG_NAMES["en"]
                    direction = "中→英"
                    target_code = "en"
                else:
                    tgt_lang = LANG_NAMES["zh"]
                    direction = "英→中"
                    target_code = "zh"

            # 构造翻译 prompt。长文先分块，避免上下文溢出报错与输出截断。
            chunks, split = _split_long_text(text, token_counter=self._count_tokens)
            if split:
                logger.info(f"翻译长文分块: chunks={len(chunks)}")
                results = []
                for chunk in chunks:
                    part = self._complete(
                        chunk,
                        target_code,
                        style=normalized_style,
                        glossary=matched_glossary,
                    )
                    if part is None:
                        return None, "翻译分块失败（模型返回空结果）"
                    results.append(part)
                result = "\n".join(results)
            else:
                result = self._complete(
                    text,
                    target_code,
                    style=normalized_style,
                    glossary=matched_glossary,
                )

            if result:
                self._store_cached_translation(cache_key, result)
                logger.info(f"翻译成功 [{direction}]{'（分块 %d）' % len(chunks) if split else ''}: {text[:30]}...")
                return result, None
            else:
                return None, "翻译返回空结果"

        except Exception as e:
            logger.exception(f"翻译失败: {text[:30]}...")
            return None, f"翻译出错: {e}"

    def chat_completion_stream(
        self,
        text: str,
        target_lang: Optional[str] = None,
        style: Optional[str] = None,
        glossary: Optional[list] = None,
    ):
        """流式输出翻译结果的生成器（支持 LRU 缓存命中与完成后写入）。"""
        if not self.ready:
            yield "翻译引擎未就绪"
            return

        text = text.strip()
        if not text:
            return

        try:
            normalized_target = normalize_target_language(target_lang)
            normalized_style = normalize_translation_style(style)
            normalized_glossary = normalize_glossary(glossary)
            matched_glossary = filter_glossary_for_text(text, normalized_glossary)
            cache_key = (
                text,
                normalized_target or "auto",
                normalized_style,
                matched_glossary,
            )
            cached_result = self._get_cached_translation(cache_key)
            if cached_result is not None:
                logger.info(f"流式翻译缓存命中: {text[:30]}...")
                yield cached_result
                return

            if normalized_target:
                target_code = normalized_target
            else:
                target_code = "en" if self._is_chinese(text) else "zh"

            chunks, split = _split_long_text(text, token_counter=self._count_tokens)
            collected = []
            with self._infer_lock:
                for index, chunk in enumerate(chunks):
                    if split and index > 0:
                        collected.append("\n")
                        yield "\n"
                    chunk_glossary = filter_glossary_for_text(chunk, matched_glossary)
                    prompt = build_translation_prompt(
                        target_code,
                        chunk,
                        style=normalized_style,
                        glossary=chunk_glossary,
                    )
                    max_tokens = self._compute_max_tokens(chunk, prompt)
                    response_stream = self._model.create_chat_completion(
                        messages=[{"role": "user", "content": prompt}],
                        stream=True,
                        max_tokens=max_tokens,
                        **GENERATION_CONFIG,
                    )
                    for part in response_stream:
                        if "choices" in part and len(part["choices"]) > 0:
                            delta = part["choices"][0].get("delta", {})
                            content = delta.get("content")
                            if content:
                                collected.append(content)
                                yield content

            full_result = "".join(collected).strip()
            if full_result:
                self._store_cached_translation(cache_key, full_result)

        except Exception as e:
            logger.exception(f"流式翻译失败: {text[:30]}...")
            yield f"\n[翻译出错: {e}]"

    def _is_chinese(self, text: str) -> bool:
        """
        判断文本是否主要为中文。
        如果中文字符占比超过 30%，视为中文文本。
        """
        if not text:
            return False
        cjk_chars = len(self._CJK_PATTERN.findall(text))
        # 去除空白字符后的总字符数
        total_chars = len(text.replace(" ", "").replace("\n", "").replace("\t", ""))
        if total_chars == 0:
            return False
        return (cjk_chars / total_chars) > 0.3

    def _get_cached_translation(self, cache_key) -> Optional[str]:
        """返回缓存中的翻译结果，并在命中时刷新 LRU 顺序。"""
        with self._cache_lock:
            cached_result = self._translation_cache.get(cache_key)
            if cached_result is None:
                return None

            self._translation_cache.move_to_end(cache_key)
            return cached_result

    def _store_cached_translation(self, cache_key, result: str):
        """缓存成功的翻译结果，避免重复文本反复推理。"""
        with self._cache_lock:
            self._translation_cache[cache_key] = result
            self._translation_cache.move_to_end(cache_key)

            while len(self._translation_cache) > CACHE_MAX_ENTRIES:
                self._translation_cache.popitem(last=False)

    def translate_async(self, text: str, callback):
        """
        异步翻译，在后台线程执行翻译并通过回调返回结果。

        Args:
            text: 待翻译文本
            callback: 回调函数 callback(original, result, error)
        """
        def worker():
            result, error = self.translate(text)
            callback(text, result, error)

        thread = threading.Thread(target=worker, daemon=True)
        thread.start()
