import json
import os
import tempfile
import unittest
from unittest.mock import patch

from backend.translator import (
    DEFAULT_MODEL_ID_ALIAS,
    MODEL_FILENAME,
    Translator,
    _read_cpu_threads,
    _resolve_n_threads,
    build_translation_prompt,
    discover_local_models,
    filter_glossary_for_text,
    model_id_from_path,
    normalize_active_model_relpath,
    normalize_glossary,
    normalize_target_language,
    normalize_translation_style,
)


class FakeModel:
    def __init__(self):
        self.prompts = []

    def create_chat_completion(self, messages, **kwargs):
        prompt = messages[0]["content"]
        self.prompts.append(prompt)
        return {
            "choices": [
                {
                    "message": {
                        "content": f"result-{len(self.prompts)}",
                    }
                }
            ]
        }


class TranslatorLanguageTests(unittest.TestCase):
    def setUp(self):
        self.translator = Translator()
        self.translator.ready = True
        self.translator._model = FakeModel()

    def test_normalizes_language_codes_names_and_locales(self):
        self.assertEqual(normalize_target_language("vi"), "vi")
        self.assertEqual(normalize_target_language("vi-VN"), "vi")
        self.assertEqual(normalize_target_language("越南语"), "vi")
        self.assertEqual(normalize_target_language("Vietnamese"), "vi")
        self.assertEqual(normalize_target_language("zh-Hant"), "zh-hant")
        self.assertIsNone(normalize_target_language(None))

    def test_rejects_unsupported_language(self):
        with self.assertRaisesRegex(ValueError, "不支持的目标语言"):
            normalize_target_language("unknown")

    def test_translates_to_explicit_vietnamese(self):
        result, error = self.translator.translate("你好", "vi")

        self.assertIsNone(error)
        self.assertEqual(result, "result-1")
        self.assertIn("into Vietnamese", self.translator._model.prompts[0])
        self.assertTrue(self.translator._model.prompts[0].endswith("\n\n你好"))

    def test_builds_official_prompt_with_full_language_name(self):
        prompt = build_translation_prompt("vi", "欢迎使用")

        self.assertIn("into Vietnamese", prompt)
        self.assertNotIn("vi", prompt)
        self.assertTrue(prompt.endswith("\n\n欢迎使用"))

    def test_cache_is_isolated_by_target_language(self):
        first, _ = self.translator.translate("你好", "vi")
        second, _ = self.translator.translate("你好", "en")
        cached, _ = self.translator.translate("你好", "vi")

        self.assertEqual(first, "result-1")
        self.assertEqual(second, "result-2")
        self.assertEqual(cached, first)
        self.assertEqual(len(self.translator._model.prompts), 2)

    def test_automatic_mode_keeps_existing_direction(self):
        _, error = self.translator.translate("你好")

        self.assertIsNone(error)
        self.assertIn("into English", self.translator._model.prompts[0])

    def test_long_text_is_chunked_and_joined(self):
        long_text = "这是一段用于验证长文分块翻译的中文文本。" * 200

        result, error = self.translator.translate(long_text, "vi")

        self.assertIsNone(error)
        self.assertGreater(len(self.translator._model.prompts), 1)
        expected = "\n".join(
            f"result-{i + 1}" for i in range(len(self.translator._model.prompts))
        )
        self.assertEqual(result, expected)

    def test_short_text_stays_single_inference(self):
        result, error = self.translator.translate("你好世界", "vi")

        self.assertIsNone(error)
        self.assertEqual(len(self.translator._model.prompts), 1)
        self.assertEqual(result, "result-1")

    def test_device_info_structure(self):
        info = self.translator.device_info
        self.assertIn("configured", info)
        self.assertIn("actual", info)
        self.assertIn("gpu_layers", info)
        self.assertIn("configured_threads", info)
        self.assertIn("threads", info)
        self.assertGreaterEqual(info["threads"], 1)

    def test_cpu_threads_config_and_resolution(self):
        self.assertGreaterEqual(_resolve_n_threads(0), 1)
        self.assertEqual(_resolve_n_threads(6), 6)

        with tempfile.TemporaryDirectory() as tmpdir:
            from pathlib import Path

            cfg_file = Path(tmpdir) / "settings.json"
            with patch("backend.translator.settings_path", return_value=cfg_file):
                self.assertEqual(_read_cpu_threads(), 0)

                cfg_file.write_text(json.dumps({"cpu_threads": 8}), encoding="utf-8")
                self.assertEqual(_read_cpu_threads(), 8)

                cfg_file.write_text(json.dumps({"cpu_threads": -2}), encoding="utf-8")
                self.assertEqual(_read_cpu_threads(), 0)

                cfg_file.write_text(json.dumps({"cpu_threads": 999}), encoding="utf-8")
                self.assertEqual(_read_cpu_threads(), 256)

                cfg_file.write_text(json.dumps({"cpu_threads": True}), encoding="utf-8")
                self.assertEqual(_read_cpu_threads(), 0)

    def test_count_tokens_prefers_model_tokenizer_and_falls_back(self):
        self.assertGreater(self.translator._count_tokens("你好世界"), 0)

        class TokenizingModel(FakeModel):
            def tokenize(self, data, add_bos=False):
                return [1, 2]

        self.translator._model = TokenizingModel()
        self.assertEqual(self.translator._count_tokens("你好世界"), 2)

    def test_compute_max_tokens_scales_with_source_length(self):
        short_cap = self.translator._compute_max_tokens("hi", "Translate hi")
        self.assertEqual(short_cap, 64)

        class LongTokenModel(FakeModel):
            def tokenize(self, data, add_bos=False):
                return [0] * (len(data) // 4)

        self.translator._model = LongTokenModel()
        medium_cap = self.translator._compute_max_tokens("a" * 400, "p" * 480)
        self.assertEqual(medium_cap, 332)

        huge_cap = self.translator._compute_max_tokens("a" * 2000, "p" * 2400)
        self.assertEqual(huge_cap, 768)

    def test_warmup_model_runs_single_token_and_tolerates_errors(self):
        self.translator._warmup_model()
        self.assertEqual(len(self.translator._model.prompts), 1)

        class BrokenModel:
            def create_chat_completion(self, **kwargs):
                raise RuntimeError("boom")

        self.translator._model = BrokenModel()
        self.translator._warmup_model()

    def test_stream_caches_result_and_isolates_target_lang(self):
        class StreamingModel:
            def __init__(self):
                self.calls = 0

            def create_chat_completion(self, messages, stream=False, **kwargs):
                self.calls += 1
                self.assert_stream = stream
                return iter([
                    {"choices": [{"delta": {"content": "こん"}}]},
                    {"choices": [{"delta": {"content": "にちは"}}]},
                ])

        model = StreamingModel()
        self.translator._model = model

        first = "".join(self.translator.chat_completion_stream("你好", "ja"))
        second = "".join(self.translator.chat_completion_stream("你好", "ja"))
        third = "".join(self.translator.chat_completion_stream("你好", None))

        self.assertEqual(first, "こんにちは")
        self.assertEqual(second, "こんにちは")
        self.assertEqual(third, "こんにちは")
        self.assertEqual(model.calls, 2)

    def test_stream_error_does_not_pollute_cache(self):
        class FailingStreamModel:
            def create_chat_completion(self, messages, stream=False, **kwargs):
                def gen():
                    yield {"choices": [{"delta": {"content": "partial"}}]}
                    raise RuntimeError("stream boom")

                return gen()

        self.translator._model = FailingStreamModel()
        output = "".join(self.translator.chat_completion_stream("你好", "fr"))
        self.assertIn("partial", output)
        self.assertIn("翻译出错", output)
        self.assertIsNone(self.translator._get_cached_translation(("你好", "fr", "default", ())))

    def test_style_normalization_and_prompt_generation(self):
        self.assertEqual(normalize_translation_style(None), "default")
        self.assertEqual(normalize_translation_style(" Academic "), "academic")
        with self.assertRaisesRegex(ValueError, "不支持的翻译风格"):
            normalize_translation_style("poetic")

        default_prompt = build_translation_prompt("zh", "Hello")
        self.assertNotIn("参考下面的翻译", default_prompt)
        self.assertNotIn("academic", default_prompt)

        styled_no_glossary = build_translation_prompt("zh", "Use PopTrans SDK", style="technical")
        header, body = styled_no_glossary.split(":\n\n", 1)
        self.assertIn("technical documentation style", header)
        self.assertEqual(body, "Use PopTrans SDK")

        concise_prompt = build_translation_prompt("zh", "Hello world", style="concise")
        self.assertIn("into concise, natural Chinese", concise_prompt.split(":\n\n", 1)[0])

        glossary_prompt = build_translation_prompt(
            "zh",
            "Use PopTrans SDK",
            style="technical",
            glossary=(("PopTrans", "PopTrans 翻译器"),),
        )
        self.assertIn("参考下面的翻译：\nPopTrans 翻译成PopTrans 翻译器\n", glossary_prompt)
        self.assertIn("以技术文档风格（保留代码与专业术语）翻译为中文", glossary_prompt)
        self.assertTrue(glossary_prompt.endswith("\n\nUse PopTrans SDK"))

    def test_glossary_filters_to_present_terms_and_isolates_cache(self):
        glossary = [
            {"source": "PopTrans", "target": "PopTrans 翻译器"},
            {"source": "UnusedTerm", "target": "不会出现"},
            {"source": "  poptrans  ", "target": "重复项被去重"},
        ]
        norm = normalize_glossary(glossary)
        self.assertEqual(norm, (("PopTrans", "PopTrans 翻译器"), ("UnusedTerm", "不会出现")))
        self.assertEqual(
            filter_glossary_for_text("Run poptrans locally", norm),
            (("PopTrans", "PopTrans 翻译器"),),
        )

        # Unmatched glossary shares cache with empty glossary.
        r1, _ = self.translator.translate("Hello world", "zh", style="default", glossary=[{"source": "Absent", "target": "无"}])
        r2, _ = self.translator.translate("Hello world", "zh", style="default", glossary=[])
        self.assertEqual(r1, r2)
        self.assertEqual(len(self.translator._model.prompts), 1)

        # Different style or matched glossary misses cache and builds distinct prompts.
        r3, _ = self.translator.translate("Hello world", "zh", style="concise", glossary=[])
        r4, _ = self.translator.translate("Hello world", "zh", style="default", glossary=[{"source": "world", "target": "世界"}])
        self.assertNotEqual(r1, r3)
        self.assertNotEqual(r1, r4)
        self.assertEqual(len(self.translator._model.prompts), 3)
        self.assertIn("world 翻译成世界", self.translator._model.prompts[2])

    def test_normalize_and_discover_local_models(self):
        self.assertEqual(
            normalize_active_model_relpath(r"custom\My-Model-Q8.gguf"),
            "custom/My-Model-Q8.gguf",
        )
        self.assertEqual(normalize_active_model_relpath("../secret.gguf"), "")
        self.assertEqual(normalize_active_model_relpath(r"C:\models\a.gguf"), "")
        self.assertEqual(normalize_active_model_relpath("/etc/a.gguf"), "")
        self.assertEqual(normalize_active_model_relpath("notes.txt"), "")
        self.assertEqual(model_id_from_path(f"/x/{MODEL_FILENAME}"), DEFAULT_MODEL_ID_ALIAS)
        self.assertEqual(model_id_from_path("/x/Qwen3-4B-Q4.gguf"), "Qwen3-4B-Q4")

        with tempfile.TemporaryDirectory() as tmp:
            default_dir = os.path.join(tmp, "Hy-MT3-1.8B-GGUF")
            os.makedirs(default_dir)
            with open(os.path.join(default_dir, MODEL_FILENAME), "wb") as f:
                f.write(b"default")
            with open(os.path.join(tmp, "custom.gguf"), "wb") as f:
                f.write(b"custom")
            with open(os.path.join(tmp, "partial.gguf.part"), "wb") as f:
                f.write(b"part")
            with open(os.path.join(tmp, "empty.gguf"), "wb") as f:
                f.write(b"")

            discovered = discover_local_models(tmp)
            self.assertEqual(len(discovered), 2)
            self.assertEqual(discovered[0]["id"], DEFAULT_MODEL_ID_ALIAS)
            self.assertEqual(discovered[1]["id"], "custom")
            self.assertEqual(discovered[1]["rel_path"], "custom.gguf")


if __name__ == "__main__":
    unittest.main()

