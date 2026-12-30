import io
import json
import logging
import time
import uuid
from contextlib import asynccontextmanager
from typing import List, Optional

from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from fastapi.responses import StreamingResponse
from PIL import Image, UnidentifiedImageError

from backend.ocr_service import OCRService
from backend.runtime_paths import log_path, settings_path
from backend.server_config import server_port
from backend.translator import (
    Translator,
    discover_local_models,
    normalize_target_language,
    normalize_translation_style,
)


def configure_logging():
    try:
        settings = json.loads(settings_path().read_text(encoding="utf-8"))
        enabled = bool(settings.get("logging_enabled", False))
    except (OSError, ValueError, TypeError):
        enabled = False

    if not enabled:
        logging.basicConfig(
            level=logging.CRITICAL + 1,
            handlers=[logging.NullHandler()],
            force=True,
        )
        return

    handler = logging.FileHandler(
        log_path("translate.log"),
        mode="a",
        encoding="utf-8",
    )
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [ai-engine] %(levelname)s %(name)s: %(message)s",
        handlers=[handler],
        force=True,
    )


configure_logging()
logger = logging.getLogger(__name__)

# 全局单例服务
translator_engine = Translator()
ocr_engine = OCRService()

@asynccontextmanager
async def lifespan(app: FastAPI):
    # 启动时初始化
    logger.info("正在初始化 AI 模型...")
    # translator.setup 在后台线程中加载
    translator_engine.setup()
    # OCR 是懒加载的，但可以预热
    # ocr_engine._ensure_engine()
    yield
    # 关闭时清理
    logger.info("正在关闭 AI 模型...")
    translator_engine.close()
    ocr_engine.release()

app = FastAPI(title="Translate API", lifespan=lifespan)

# Allow only local loopback origins and browser extensions (e.g. Immersive Translate).
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(https?://(127\.0\.0\.1|localhost)(:\d+)?|(chrome|moz|edge)-extension://.+)$",
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)

@app.get("/health")
def health_check():
    """检查模型是否准备就绪"""
    return {
        "status": "ok",
        "translator_ready": translator_engine.ready,
        "translator_status": translator_engine.status,
        "active_model": translator_engine.active_model_id,
        "active_model_path": translator_engine.active_model_relpath,
        "device_info": translator_engine.device_info,
        "ocr_loaded": ocr_engine.is_loaded(),
    }


@app.get("/v1/models")
def list_models():
    """OpenAI 兼容的本地模型列表接口"""
    created_ts = int(time.time())
    seen = set()
    data = []

    def add_model(model_id: str):
        if not model_id or model_id in seen:
            return
        seen.add(model_id)
        data.append(
            {
                "id": model_id,
                "object": "model",
                "created": created_ts,
                "owned_by": "poptrans-local",
            }
        )

    add_model(translator_engine.active_model_id)
    for item in discover_local_models():
        add_model(item.get("id", ""))

    return {"object": "list", "data": data}

MAX_UPLOAD_IMAGE_BYTES = 10 * 1024 * 1024


def _open_uploaded_image(file: UploadFile) -> Image.Image:
    """Validate an image upload, enforce size bounds, and normalize PIL mode."""
    chunks = []
    total = 0
    while True:
        chunk = file.file.read(64 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_UPLOAD_IMAGE_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"Image file exceeds {MAX_UPLOAD_IMAGE_BYTES // (1024 * 1024)}MB limit",
            )
        chunks.append(chunk)

    content = b"".join(chunks)
    if not content:
        raise HTTPException(status_code=400, detail="Empty image file")

    try:
        image = Image.open(io.BytesIO(content))
        image.load()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail="Invalid or corrupted image file") from exc

    if image.mode not in ("L", "RGB", "RGBA"):
        image = image.convert("RGB")
    return image


def _require_image_content_type(file: UploadFile) -> None:
    if not (file.content_type or "").startswith("image/"):
        raise HTTPException(status_code=400, detail="Must be an image file")


@app.post("/api/v1/ocr")
def recognize_ocr(file: UploadFile = File(...)):
    """接收图片并进行 OCR 识别"""
    _require_image_content_type(file)

    try:
        image = _open_uploaded_image(file)
        result = ocr_engine.recognize_image(image)
        return result
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("OCR 处理异常")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/v1/ocr_translate")
def recognize_and_translate_ocr(
    file: UploadFile = File(...),
    target_lang: Optional[str] = Form(None),
):
    """接收图片，OCR 识别后直接翻译并返回。"""
    _require_image_content_type(file)
    try:
        normalize_target_language(target_lang)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))
    if not translator_engine.ready:
        raise HTTPException(status_code=503, detail="Translator model is loading or not ready.")

    try:
        image = _open_uploaded_image(file)

        ocr_result = ocr_engine.recognize_image(image)
        source_text = (ocr_result.get("text") or "").strip()
        if not source_text:
            return {
                "source_text": "",
                "translation": "",
                "lines": ocr_result.get("lines", []),
                "scale": ocr_result.get("scale"),
            }

        translation, error = translator_engine.translate(source_text, target_lang)
        if error:
            raise HTTPException(status_code=500, detail=error)

        return {
            "source_text": source_text,
            "translation": translation,
            "lines": ocr_result.get("lines", []),
            "scale": ocr_result.get("scale"),
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("OCR 翻译处理异常")
        raise HTTPException(status_code=500, detail=str(e))

class ChatMessage(BaseModel):
    role: str
    content: str

class GlossaryItem(BaseModel):
    source: str
    target: str

class ChatCompletionRequest(BaseModel):
    model: Optional[str] = None
    messages: List[ChatMessage]
    stream: Optional[bool] = False
    target_lang: Optional[str] = None
    style: Optional[str] = None
    glossary: Optional[List[GlossaryItem]] = None

@app.post("/v1/chat/completions")
def chat_completions(req: ChatCompletionRequest):
    """OpenAI 兼容的对话/翻译接口"""
    if not translator_engine.ready:
        raise HTTPException(status_code=503, detail="Translator model is loading or not ready.")

    if not req.messages:
        raise HTTPException(status_code=400, detail="Messages cannot be empty")

    # 提取最后一条用户消息
    user_msg = next((m.content for m in reversed(req.messages) if m.role == "user"), None)
    if not user_msg:
        raise HTTPException(status_code=400, detail="No user message found")

    try:
        normalize_target_language(req.target_lang)
        normalize_translation_style(req.style)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

    glossary_items = (
        [{"source": item.source, "target": item.target} for item in req.glossary]
        if req.glossary
        else None
    )

    completion_id = f"chatcmpl-{uuid.uuid4().hex[:24]}"
    created_ts = int(time.time())
    model_name = translator_engine.active_model_id

    if req.stream:
        # 如果需要流式输出，调用 translator_engine 新增的流式方法
        if hasattr(translator_engine, "chat_completion_stream"):
            generator = translator_engine.chat_completion_stream(
                user_msg,
                req.target_lang,
                style=req.style,
                glossary=glossary_items,
            )

            def stream_openai_format():
                for chunk in generator:
                    data = {
                        "id": completion_id,
                        "object": "chat.completion.chunk",
                        "created": created_ts,
                        "model": model_name,
                        "choices": [
                            {
                                "index": 0,
                                "delta": {"content": chunk},
                                "finish_reason": None,
                            }
                        ],
                    }
                    yield f"data: {json.dumps(data)}\n\n"
                stop_data = {
                    "id": completion_id,
                    "object": "chat.completion.chunk",
                    "created": created_ts,
                    "model": model_name,
                    "choices": [
                        {
                            "index": 0,
                            "delta": {},
                            "finish_reason": "stop",
                        }
                    ],
                }
                yield f"data: {json.dumps(stop_data)}\n\n"
                yield "data: [DONE]\n\n"

            return StreamingResponse(stream_openai_format(), media_type="text/event-stream")
        else:
            raise HTTPException(status_code=501, detail="Streaming not implemented in translator")
    else:
        # 普通翻译
        result, error = translator_engine.translate(
            user_msg,
            req.target_lang,
            style=req.style,
            glossary=glossary_items,
        )
        if error:
            raise HTTPException(status_code=500, detail=error)

        return {
            "id": completion_id,
            "object": "chat.completion",
            "created": created_ts,
            "model": model_name,
            "choices": [
                {
                    "index": 0,
                    "message": {
                        "role": "assistant",
                        "content": result,
                    },
                    "finish_reason": "stop",
                }
            ],
        }

def main():
    import uvicorn

    uvicorn.run(
        app,
        host="127.0.0.1",
        port=server_port(),
        access_log=False,
        log_config=None,
    )


if __name__ == "__main__":
    main()
