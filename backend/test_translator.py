import json
import os
import tempfile
import unittest
from unittest.mock import patch

from backend.translator import (
    Translator,
    _read_cpu_threads,
    _resolve_n_threads,
    build_translation_prompt,
    normalize_target_language,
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


if __name__ == "__main__":
    unittest.main()

