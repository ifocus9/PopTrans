# PopTrans

<div align="center">

[![Go](https://img.shields.io/badge/Go-1.26-00ADD8?logo=go&logoColor=white)](https://go.dev/)
[![Wails](https://img.shields.io/badge/Wails-v2.13-DF0000?logo=wails&logoColor=white)](https://wails.io/)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://python.org/)
[![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)
[![Changelog](https://img.shields.io/badge/Changelog-Releases-orange)](CHANGELOG.md)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-blue)]()
[![Download](https://img.shields.io/github/v/release/ifocus9/PopTrans?label=Download&color=success)](https://github.com/ifocus9/PopTrans/releases/latest)

[简体中文](README.md) | **English**

**100% Offline Windows AI Translator & Screen OCR**
Powered by local **Hy-MT3-1.8B** (`llama.cpp`), **Vulkan / CUDA GPU & CPU support**, **zero Python / Ollama setup**, and a built-in **OpenAI-compatible local API** to power Immersive Translate, PDFMathTranslate, Pot, and Zotero for free.

</div>

---

## 🌟 Highlights

- **🔒 100% Offline & Private**: Runs Tencent's `Hy-MT3-1.8B-GGUF` (~1.26 GB) locally on your machine. Once downloaded, it works completely offline — your text and screenshots never leave your PC.
- **⚡ GPU & CPU Acceleration with Auto-Fallback**: Runs smoothly on pure CPU, and accelerates 3–5× on NVIDIA (CUDA / Vulkan), AMD, and Intel iGPU / Arc GPUs (Vulkan). Automatically falls back to CPU if VRAM or drivers fail.
- **📦 Zero Environment Setup**: The AI engine is bundled into a standalone `ai_engine.exe`. **No Python, CUDA Toolkit, or Ollama installation required** — just unzip and run.
- **🚀 Selection Popup, Offline Screen OCR & Live Watch**: Trigger instant translation from any app via a global hotkey, capture any screen region with multi-scale (1.0× / 1.5× / 2.0×) RapidOCR, or run **fixed-region real-time OCR watch translation** for subtitles, games, and manga with two-stage frame & text diff debouncing. Includes **PDF smart line-break merging**, **Pin-to-keep-open**, **copy source**, and **in-place target language switching**.
- **✍️ Translation Workbench**: Double-click the tray icon to open the dual-pane workbench with **real-time SSE streaming**, wide side-by-side layout, drag-and-drop / <kbd>Ctrl+V</kbd> image OCR translation, one-click line merge, **style presets (Default / Academic / Technical / Concise)**, **searchable local history & favorites**, elapsed time display, and one-click copy.
- **🌐 38 Languages & Custom Glossary**: Automatic Chinese ↔ English detection by default, 38 target languages across the UI and API (`target_lang`), plus a **custom glossary** injected dynamically only when terms appear in the source text.
- **🔌 OpenAI-Compatible Local API Hub & Multi-Model GGUF**: Serves standard `GET /v1/models` and `/v1/chat/completions` (SSE streaming + safe loopback/extension CORS) on `127.0.0.1:<port>`. Switch between any `.gguf` models placed in `models/` and use the built-in Settings API Hub card for one-click copy & connectivity tests (see [Integrations Guide](docs/INTEGRATIONS.md)).
- **🎨 Native Modern UI**: Wails acrylic glass UI with system/light/dark themes, single-instance UI reuse, launch-at-login, and configurable idle memory reclamation for both UI and AI processes.

---

## 🆚 Why PopTrans?

| Feature | **PopTrans** | Cloud APIs / Online Translators | Ollama / LM Studio DIY | Legacy Offline Dictionaries |
| :--- | :---: | :---: | :---: | :---: |
| **Offline & Privacy** | ✅ 100% Local | ❌ Sent to cloud | ✅ 100% Local | ✅ Local |
| **Setup Effort** | ✅ Unzip & run | ✅ Account / API key | ❌ Pull model + client app | ✅ Install & run |
| **Hardware** | ✅ CPU or GPU | ✅ None | ⚠️ Heavy VRAM / RAM | ✅ Very low |
| **Screen OCR** | ✅ Built-in RapidOCR | ⚠️ Usually extra plugins | ❌ None | ⚠️ Often paid |
| **API Cost** | ✅ Free forever | ❌ Metered / rate-limited | ✅ Free | ⚠️ Often subscription |
| **OpenAI-Compatible API** | ✅ Built-in (`127.0.0.1`) | ✅ Native | ✅ Native | ❌ None |

---

## 📸 Screenshots

| Selection Streaming (`Ctrl+Alt+Q` + Glossary) | Fixed-Region Live Watch (`Ctrl+Alt+W`) |
| :---: | :---: |
| ![Selection streaming demo](images/demo-select.gif) | ![Live watch subtitle translation demo](images/demo-watch.gif) |

| Selection / OCR Popup | Translation Workbench | Settings |
| :---: | :---: | :---: |
| ![Selection translation result](images/result.png) | ![Translation workbench](images/translate.png) | ![Settings window](images/setting.png) |

---

## 🚀 Quick Start

### System Requirements

- **OS**: Windows 10 / 11 (x64)
- **Runtime**: [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) (pre-installed on Windows 11)
- **Hardware**:
  - **CPU mode**: 8 GB+ RAM recommended; no dedicated GPU required.
  - **GPU mode**: ≥ 2 GB VRAM or shared memory fits the full 4-bit `Hy-MT3-1.8B` model for 3–5× faster inference.

### Installation

**Option 1: Release ZIP (Recommended)**

Download `PopTrans-vX.Y.Z.zip` from [GitHub Releases](https://github.com/ifocus9/PopTrans/releases/latest), extract it, and run `PopTrans.exe`.

**Option 2: Scoop**

```powershell
scoop bucket add poptrans https://github.com/ifocus9/PopTrans
scoop install poptrans/poptrans
```

> Scoop preserves `settings.json` and your downloaded model directory across upgrades.

### First Run & Model Download

1. Launch `PopTrans.exe` to open the workbench. PopTrans automatically checks for and downloads `Hy-MT3-1.8B-Q4_K_M.gguf` (~**1.26 GB**) with resume support.
2. **Download source**: Defaults to **ModelScope** (faster in Mainland China). **Global users can switch to `HuggingFace`** or enter a custom mirror / direct `.gguf` URL in **Settings**.
3. Once stored in `models/Hy-MT3-1.8B-GGUF/`, PopTrans runs completely offline.

### Shortcuts

| Action | Shortcut | Description |
| :--- | :--- | :--- |
| **Open Workbench** | `Double-click tray icon` | Type, drag, or paste images to translate; Settings is in the top-right |
| **Translate Selection** | `Ctrl+Alt+Q` | Capture selected text in any app and show a floating translation card |
| **OCR Screenshot Translate** | `Ctrl+Alt+E` | Capture a screen region for offline OCR + translation (enable OCR in Settings) |
| **Live Watch Translate** | `Ctrl+Alt+W` | Watch a fixed region for subtitle/game text changes and translate live (requires OCR; press again to stop) |
| **Translate (Workbench)** | `Ctrl+Enter` | Submit the source text immediately |
| **Paste Image for OCR** | `Ctrl+V` | Paste a screenshot into the workbench to recognize and translate |
| **Close / Cancel** | `Esc` | Hide the popup or cancel screenshot selection |

---

## 🔌 Local OpenAI-Compatible API & Integrations

PopTrans exposes a loopback-only HTTP API at `http://127.0.0.1:<port>` (default `8989`):

- `GET /health` — Readiness status and active hardware info (`device_info`)
- `POST /v1/chat/completions` — OpenAI-compatible translation endpoint (supports SSE `stream: true` and optional `target_lang`)
- `POST /api/v1/ocr` — Offline image OCR
- `POST /api/v1/ocr_translate` — Combined OCR + translation (optional `target_lang`)

Plug it into **Immersive Translate**, **PDFMathTranslate / BabelDOC**, **Pot Desktop**, **Zotero (`zotero-pdf-translate`)**, or your own Python scripts:

- **[Integrations Guide (docs/INTEGRATIONS.md)](docs/INTEGRATIONS.md)** *(in Chinese, with copy-ready English URLs/env vars)*
- **[HTTP API Reference (docs/API.md)](docs/API.md)**

> Tip: Enable **"AI Engine Always in Memory"** (`"ai_idle_minutes": 0` in `settings.json`) when using PopTrans as a backend for third-party tools so idle reclamation doesn't trigger cold-start timeouts.

---

## ⚙️ Configuration (`settings.json`)

Generated automatically next to `PopTrans.exe` and hot-reloaded on save:

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `hotkey` | string | `<ctrl>+<alt>+q` | Global selection hotkey (`<ctrl>`/`<alt>`/`<shift>`/`<cmd>`) |
| `ocr_enabled` | bool | `false` | Enable the global OCR screenshot hotkey |
| `ocr_hotkey` | string | `<ctrl>+<alt>+e` | Global OCR screenshot hotkey |
| `watch_hotkey` | string | `<ctrl>+<alt>+w` | Global live watch translation hotkey (requires OCR) |
| `watch_hotkey_display` | string | `Ctrl+Alt+W` | Display label for the live watch hotkey |
| `watch_interval_ms` | int | `1200` | Polling interval in ms for live watch mode (`500`–`5000`) |
| `server_port` | int | `8989` | Local loopback API port (`1024`–`65535`) |
| `theme` | string | `system` | UI theme: `system` / `light` / `dark` |
| `acceleration_device` | string | `auto` | Inference device: `auto` (GPU preferred + CPU fallback) / `gpu` / `cpu` |
| `cpu_threads` | int | `0` | `llama.cpp` thread count (`0` = auto-detect, max `256`) |
| `logging_enabled` | bool | `false` | Write diagnostic logs to `translate.log` |
| `ui_idle_minutes` | int | `5` | Exit UI process after idle minutes (`0` = keep resident) |
| `ai_idle_minutes` | int | `15` | Exit AI engine after idle minutes (`0` = keep resident) |
| `launch_at_login` | bool | `false` | Start silently in tray on Windows login (`HKCU\...\Run`) |
| `target_lang` | string | `""` | Default target language code (`""` = auto ZH↔EN; supports 38 codes such as `ja`, `ko`, `fr`) |
| `translation_style` | string | `"default"` | Default style preset: `default` / `academic` / `technical` / `concise` |
| `glossary` | array | `[]` | Custom terminology pairs (`[{"source":"...","target":"..."}]`, max 200) |
| `history_enabled` | bool | `true` | Save completed translations locally to `history.json` (max 500 unstarred; starred kept) |
| `smart_line_merge` | bool | `true` | Automatically merge PDF/OCR hard line breaks before translating |
| `model_download_source` | string | `modelscope` | `modelscope` / `huggingface` / `custom` |
| `model_download_base_url` | string | `""` | Custom mirror root or direct `.gguf` URL when source is `custom` |
| `active_model_path` | string | `""` | Relative path to a custom `.gguf` model inside `models/` (`""` = default `Hy-MT3-1.8B`) |

Set `POPTRANS_OFFLINE=1` to strictly forbid model downloads.

---

## 💻 Building from Source (including GPU Builds)

See **[docs/BUILD.md](docs/BUILD.md)** *(in Chinese with copy-ready PowerShell commands)* for development workflows (`wails dev`), PyInstaller packaging, and **Vulkan / CUDA GPU acceleration builds**.

Quick build (Windows 10/11 x64):

```powershell
python -m pip install -r backend/requirements-build.txt
.\scripts\build_all.bat
.\scripts\package_zip.bat
```

---

## 📝 Changelog & Community

- Release notes: **[CHANGELOG.md](CHANGELOG.md)**
- Questions, workflows & integration tips: **[GitHub Discussions](https://github.com/ifocus9/PopTrans/discussions)**
- Bug reports & feature requests: **[GitHub Issues](https://github.com/ifocus9/PopTrans/issues)**

## 📄 License

Licensed under the [MIT License](LICENSE).
