# PopTrans (选中翻译)

<div align="center">

[![Go](https://img.shields.io/badge/Go-1.26-00ADD8?logo=go&logoColor=white)](https://go.dev/)
[![Wails](https://img.shields.io/badge/Wails-v2.13-DF0000?logo=wails&logoColor=white)](https://wails.io/)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://python.org/)
[![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)
[![Changelog](https://img.shields.io/badge/Changelog-更新日志-orange)](CHANGELOG.md)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-blue)]()
[![Download](https://img.shields.io/github/v/release/ifocus9/PopTrans?label=Download&color=success)](https://github.com/ifocus9/PopTrans/releases/latest)

**简体中文** | [English](README_EN.md)

**Windows 100% 本地离线 AI 翻译与截图 OCR 中枢**
基于 Go + Wails + llama.cpp 运行腾讯 **Hy-MT3-1.8B**，**免装 Python / Ollama、无 API 费用、GPU/CPU 双加速**，同时内置 **OpenAI 兼容本地接口**，可零成本驱动沉浸式翻译、PDFMathTranslate、Pot 与 Zotero。

</div>

---

## 🌟 核心亮点

- **🔒 完全离线 · 隐私优先**：本地运行腾讯 `Hy-MT3-1.8B-GGUF`（约 1.26GB），模型下载一次后**断网可用**，所有翻译与 OCR 文本不出本机。
- **⚡ GPU + CPU 双加速 & 自动降级**：支持纯 CPU 稳定推理，也支持 NVIDIA (CUDA/Vulkan)、AMD 与 Intel 核显/独显 (Vulkan) 硬件加速；显存异常自动平滑降级至 CPU，绝不崩溃。
- **📦 零环境依赖 · 开箱即用**：AI 引擎打包为独立 `ai_engine.exe`，**无需安装 Python、CUDA Toolkit 或 Ollama**，解压即用。
- **🚀 划词翻译 + 离线截图 OCR + 实时监控**：全局快捷键一键捕获选中文本、框选截图或**固定区域实时监控翻译**（字幕/游戏/漫画，双阶段画面+文本变化防抖），内置多倍率（1.0× / 1.5× / 2.0×）RapidOCR 识别与重试，并支持 **PDF 智能去换行**（自动合并硬换行与英文连字符断词）；弹窗支持 **Pin 置顶**、**复制原文** 与 **原地切换目标语言重译**。
- **✍️ 文本翻译工作台**：双击托盘打开双卡片工作台，支持 **SSE 流式逐字输出**、宽屏左右对照、拖入或 <kbd>Ctrl+V</kbd> 粘贴图片直接 OCR 翻译、一键去换行、**翻译风格预设（标准/学术/技术/简洁）**、**本地翻译历史与收藏搜索**、翻译耗时展示与一键复制。
- **🌐 38 语种与自定义术语表**：默认中英文智能互译，开放 38 种目标语言切换；内置**自定义术语表**（仅动态注入原文命中的条目），避免专有名词误翻且保护小模型上下文。
- **🔌 OpenAI 兼容本地 API 中枢 & 多模型管理**：监听 `127.0.0.1:<port>`，提供标准 `GET /v1/models` 与 `/v1/chat/completions`（含 SSE 流式、扩展源 CORS 放行），支持自动扫描并切换 `models/` 下任意 `.gguf` 模型；设置页内置一键复制与「测试连接」接入卡片（详见 [第三方工具接入指南](docs/INTEGRATIONS.md)）。
- **🎨 现代原生体验**：Wails 亚克力毛玻璃界面、深浅双主题自适应、UI 单实例极速唤起、开机自启与 UI/AI 空闲自动释放内存。

---

## 🆚 为什么选择 PopTrans？

| 维度 | **PopTrans** | 在线翻译 / 云端 API | Ollama / LM Studio 自建 | 传统离线词典 |
| :--- | :---: | :---: | :---: | :---: |
| **离线与隐私** | ✅ 100% 本地离线 | ❌ 文本上传云端 | ✅ 100% 本地离线 | ✅ 本地离线 |
| **配置门槛** | ✅ 解压即用，免配置 | ✅ 需注册/填 Key | ❌ 需手动拉模型/配客户端 | ✅ 安装即用 |
| **硬件要求** | ✅ 纯 CPU / GPU 通吃 | ✅ 无要求 | ⚠️ 偏重显存/内存 | ✅ 极低 |
| **截图 OCR 翻译** | ✅ 内置 RapidOCR | ⚠️ 多需额外插件 | ❌ 无 | ⚠️ 部分收费 |
| **API 费用** | ✅ 永久免费 | ❌ 按量付费/限额 | ✅ 免费 | ⚠️ 部分订阅 |
| **驱动第三方工具** | ✅ 内置 OpenAI 兼容接口 | ✅ 原生支持 | ✅ 原生支持 | ❌ 不支持 |

---

## 📸 效果预览

| 划词流式翻译（`Ctrl+Alt+Q` + 动态术语表） | 固定区域实时监控字幕（`Ctrl+Alt+W`） |
| :---: | :---: |
| ![划词流式翻译演示](images/demo-select.gif) | ![实时监控字幕翻译演示](images/demo-watch.gif) |

| 划词 / OCR 结果弹窗 | 文本翻译工作台 | 设置界面 |
| :---: | :---: | :---: |
| ![划词翻译结果](images/result.png) | ![文本翻译工作台](images/translate.png) | ![设置界面](images/setting.png) |

---

## 🚀 快速上手

### 运行环境

- **操作系统**：Windows 10 / 11 (x64)
- **依赖运行库**：[WebView2 Runtime](https://developer.microsoft.com/zh-cn/microsoft-edge/webview2/)（Windows 11 通常自带）
- **硬件建议**：
  - **纯 CPU 模式**：建议 8GB 及以上内存，无需独立显卡。
  - **GPU 加速模式**：显存或共享显存 ≥ 2GB 即可全量卸载 `Hy-MT3-1.8B`，速度提升 3~5 倍。

### 安装方式

**方式一：下载 Release 压缩包（推荐）**

前往 [GitHub Releases](https://github.com/ifocus9/PopTrans/releases/latest) 下载 `PopTrans-vX.Y.Z.zip`，解压后双击 `PopTrans.exe` 即可运行。

**方式二：使用 Scoop 安装**

```powershell
scoop bucket add poptrans https://github.com/ifocus9/PopTrans
scoop install poptrans/poptrans
```

> 使用 Scoop 升级版本时，`settings.json` 与已下载的大模型目录会自动保留。

### 首次运行与模型下载

1. 启动 `PopTrans.exe` 后会直接进入翻译工作台，后台自动检测并下载翻译模型（`Hy-MT3-1.8B-Q4_K_M.gguf`，约 **1.26GB**）。
2. 默认从国内速度更快的 **魔搭（ModelScope）** 下载，支持断点续传；如需海外源或自定义源，可在 **设置** 中切换为 **HuggingFace 官网** 或填写自定义镜像/直链。
3. 下载完成后模型保存在 `models/Hy-MT3-1.8B-GGUF/`，后续使用完全离线。

### 快捷操作

| 操作 | 快捷方式 | 说明 |
| :--- | :--- | :--- |
| **打开文本翻译工作台** | `双击托盘图标` | 手动输入或拖入/粘贴图片翻译，右上角直达设置 |
| **翻译选中文本** | `Ctrl+Alt+Q` | 划选任意软件中的文字，光标旁弹出译文 |
| **OCR 截图翻译** | `Ctrl+Alt+E` | 屏幕框选截图，离线识别文字并翻译（需在设置中开启 OCR） |
| **实时监控翻译** | `Ctrl+Alt+W` | 框选固定区域自动监测字幕/游戏文字变化并实时翻译（需开启 OCR，再按一次停止） |
| **立即翻译（工作台内）** | `Ctrl+Enter` | 在原文输入框中快速提交翻译 |
| **粘贴图片识别** | `Ctrl+V` | 在工作台内粘贴剪贴板截图，自动执行 OCR 与翻译 |
| **关闭窗口 / 取消框选** | `Esc` | 收起弹窗或取消截图框选 |

---

## 🔌 作为本地免费翻译引擎接入生态

PopTrans 在 `http://127.0.0.1:<port>` 提供 **OpenAI 兼容接口**，你可以把它当成“免配置的轻量离线翻译服务”，直接接入常用效率工具：

- **沉浸式翻译**（网页双语对照）
- **PDFMathTranslate / BabelDOC**（科研论文 PDF 排版保持翻译）
- **Pot Desktop**（多引擎划词翻译）
- **Zotero (`zotero-pdf-translate`)**（文献阅读翻译）
- **Python `openai` SDK / curl**（二次开发与批处理脚本）

👉 完整配置步骤见 **[第三方工具接入指南 (docs/INTEGRATIONS.md)](docs/INTEGRATIONS.md)** 与 **[本地 HTTP API 文档 (docs/API.md)](docs/API.md)**。

> 💡 接入外部工具时，建议在设置中开启「**AI 引擎常驻内存**」（`ai_idle_minutes: 0`），避免空闲回收导致的首次请求超时。

---

## ⚙️ 配置说明 (`settings.json`)

首次运行会在程序同级目录生成 `settings.json`，推荐直接在设置界面调整；手动编辑保存后也会热加载生效。

| 字段 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `hotkey` | string | `<ctrl>+<alt>+q` | 划词翻译快捷键（修饰键使用 `<ctrl>`/`<alt>`/`<shift>`/`<cmd>`） |
| `hotkey_display` | string | `Ctrl+Alt+Q` | 划词快捷键展示文本（自动派生，请勿手改） |
| `ocr_enabled` | bool | `false` | 是否启用 OCR 截图翻译快捷键 |
| `ocr_hotkey` | string | `<ctrl>+<alt>+e` | OCR 截图翻译快捷键 |
| `ocr_hotkey_display` | string | `Ctrl+Alt+E` | OCR 快捷键展示文本（自动派生，请勿手改） |
| `watch_hotkey` | string | `<ctrl>+<alt>+w` | 实时区域监控翻译快捷键（需启用 OCR） |
| `watch_hotkey_display` | string | `Ctrl+Alt+W` | 实时监控快捷键展示文本（自动派生，请勿手改） |
| `watch_interval_ms` | int | `1200` | 实时监控检测间隔（毫秒），范围 `500`–`5000` |
| `server_port` | int | `8989` | 本地 AI 服务端口，范围 `1024`–`65535` |
| `theme` | string | `system` | 界面主题：`system` / `light` / `dark` |
| `acceleration_device` | string | `auto` | 推理设备：`auto`（自动优先 GPU 并支持降级）/ `gpu` / `cpu` |
| `cpu_threads` | int | `0` | `llama.cpp` 推理线程数，`0` 表示自动检测（上限 `256`） |
| `logging_enabled` | bool | `false` | 是否将各进程日志写入 `translate.log` |
| `ui_idle_minutes` | int | `5` | 窗口隐藏后 UI 进程空闲退出时间（分钟），`0` 表示常驻内存 |
| `ai_idle_minutes` | int | `15` | AI 引擎空闲退出时间（分钟），`0` 表示常驻内存 |
| `launch_at_login` | bool | `false` | 是否写入 `HKCU\...\Run` 实现开机静默自启（无需管理员权限） |
| `target_lang` | string | `""` | 默认目标语言代码（空字符串表示自动中英互译，支持 38 种语言代码如 `ja`/`ko`/`fr`） |
| `translation_style` | string | `"default"` | 默认翻译风格：`default` / `academic` / `technical` / `concise` |
| `glossary` | array | `[]` | 自定义术语表（`[{"source":"...","target":"..."}]`，最多 200 条） |
| `history_enabled` | bool | `true` | 是否在本地 `history.json` 保存翻译历史（最多 500 条未收藏，收藏项永久保留） |
| `smart_line_merge` | bool | `true` | 划词或 OCR 捕获文本后是否自动执行 PDF 智能去换行 |
| `model_download_source` | string | `modelscope` | 模型下载源：`modelscope` / `huggingface` / `custom` |
| `model_download_base_url` | string | `""` | `custom` 模式下填写自定义镜像根地址或 `.gguf` 直链 |
| `active_model_path` | string | `""` | 切换 `models/` 目录下自定义 `.gguf` 模型的相对路径（留空使用默认 `Hy-MT3-1.8B`） |

**环境变量**：
- `POPTRANS_OFFLINE=1`：强制纯离线模式，禁止 AI 引擎联网下载模型。
- `TRANSLATE_SERVER_PORT`：仅在独立调试 `backend/api_server.py` 时用于指定端口（经 `PopTrans.exe` 启动时会以 `settings.json` 的 `server_port` 为准）。

---

## 💻 开发与构建

完整的目录结构、前后端热重载调试、PyInstaller 打包以及 **Vulkan / CUDA GPU 加速版本构建指南** 已迁移至 **[开发与构建指南 (docs/BUILD.md)](docs/BUILD.md)**。

常用命令速览（Windows 10/11 x64）：

```powershell
# 安装 Python 打包依赖并一键构建完整发布目录 dist-go/
python -m pip install -r backend/requirements-build.txt
.\scripts\build_all.bat

# 生成免大模型轻量发布 ZIP（PopTrans-vX.Y.Z.zip）
.\scripts\package_zip.bat
```

---

## 📝 更新日志与反馈

- 历史版本变更请参阅 **[CHANGELOG.md](CHANGELOG.md)**。
- 遇到 Bug 或有功能建议？欢迎提交 [Issues](https://github.com/ifocus9/PopTrans/issues) 或在 [Discussions](https://github.com/ifocus9/PopTrans/discussions) 交流配置与使用技巧。

## 📄 许可证

本项目基于 [MIT License](LICENSE) 开源。

### 友情链接

[![Linux.do](https://img.shields.io/badge/Linux.do-论坛-1c1c1e?style=flat-square)](https://linux.do/)
