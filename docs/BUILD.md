# 开发与构建指南 (Build Guide)

> 返回：[简体中文 README](../README.md) | [English README](../README_EN.md)

PopTrans 采用三进程、三技术栈架构（Go 托盘宿主、Wails/Vite 前端 UI、Python AI 引擎）。开发与构建需要 **Go 1.26 + Node.js 20.19+/22.12+ + Python 3.12**。由于构建脚本为 Windows 批处理并依赖 Windows 原生能力，**打包发行版仅支持在 Windows 10/11 (x64) 上进行**。

---

## 目录结构

```text
PopTrans/
├── assets/               # 图标等静态素材
├── backend/              # Python AI 服务（FastAPI + llama.cpp + RapidOCR）
│   ├── models/           # 模型子目录
│   ├── api_server.py     # FastAPI 服务入口
│   ├── translator.py     # llama.cpp 翻译封装
│   ├── ocr_service.py    # RapidOCR 封装
│   ├── server_config.py  # 服务配置
│   ├── runtime_paths.py  # 运行时路径解析
│   ├── ai_engine.spec    # PyInstaller 打包配置
│   └── requirements*.txt # 运行/打包依赖
├── bucket/               # Scoop bucket 安装清单（poptrans.json）
├── build/                # Wails 构建配置与资源
│   ├── windows/          # Windows 清单 / 图标 / info
│   └── appicon.png       # 应用图标
├── cmd/translate-go/     # Go 托盘宿主程序入口
├── dist-go/              # 构建产物输出目录
├── docs/                 # 文档（API.md / BUILD.md / INTEGRATIONS.md）
├── frontend/             # Wails/Vite 前端界面（HTML/CSS/JS）
│   └── src/              # 前端源码（main.js、styles.css）
├── images/               # README 效果预览图
├── internal/             # Go 核心逻辑
│   ├── app/              # 宿主主流程（托盘、热键、翻译/OCR 调度）
│   ├── backend/          # AI 引擎客户端与进程监管
│   ├── config/           # 配置读写
│   ├── logging/          # 日志
│   ├── platform/windows/ # Windows 原生能力（剪贴板、截图、热键等）
│   ├── uidaemon/         # UI 单实例进程管理与本机 IPC
│   └── wailsui/          # Wails UI 后端绑定
├── models/               # 外部 AI 模型存放路径
├── scripts/              # 构建打包脚本（bat / ps1）
├── tools/                # 辅助工具（winres 图标资源生成）
├── wails_main.go         # Wails UI 进程入口
├── wails.json            # Wails 项目配置
├── go.mod / go.sum       # Go 模块定义
└── settings.json         # 应用配置（运行时生成）
```

---

## 1. 开发环境启动

Go 宿主进程（`cmd/translate-go`，负责托盘/热键/调度）通过 Wails 启动独立的 UI 单实例进程（`translate-ui.exe`，由 `wails_main.go` 构建、内嵌 `frontend/dist`）。开发时有两条路径可选。

### 路径 A：前端热重载（改动 UI 时推荐）

```powershell
# 0. 准备 Python 运行依赖（AI 引擎会被宿主自动拉起）
python -m pip install -r backend/requirements.txt

# 1. 安装 Wails CLI（仅首次；版本须与 go.mod 中的 Wails v2.13.0 一致，且所在目录需在 PATH 中）
go install github.com/wailsapp/wails/v2/cmd/wails@v2.13.0

# 2. 启动开发模式：自动构建前端并监听改动，UI 随热键即时刷新，无需手动重编
wails dev
```

`wails dev` 会按 `wails.json` 的 `frontend:dev:*` 启动 Vite 开发服务器，并自动构建/运行宿主与 UI 进程。

### 路径 B：生产式本地调试（直接 `go run`）

若只改 Go/Python 逻辑、想跑原生宿主进程做集成调试，可跳过开发服务器，复用已构建的前端：

```powershell
# 0. Python 依赖（同上）
python -m pip install -r backend/requirements.txt

# 1. 构建一次前端（生成 frontend/dist 与 build/bin/translate-ui.exe）
./scripts/build_wails.bat

# 2. 直接运行 Go 宿主（自动拉起 Python 后端，并定位 build/bin/translate-ui.exe 作为 UI 进程）
go run ./cmd/translate-go
```

> 路径 B 依赖步骤 1 生成的 `build/bin/translate-ui.exe`；此后若再改前端，需重新执行 `build_wails.bat` 才能让改动生效。

### 通用说明

- 首次启动 AI 引擎时，若本地无翻译模型会**自动联网下载**（默认从魔搭 **ModelScope** 下载，约 **1.26GB**；可在设置中切换为 HuggingFace 或自定义镜像源/直链）。离线环境请预先放置模型或设置 `POPTRANS_OFFLINE=1`。
- 仅改 Go/Python 时无需重编前端；仅改前端时路径 A 的热重载最省事。

---

## 2. 构建环境与要求

构建发行版需要以下工具链（均仅限 **Windows 10 / 11 (x64)** 环境）：

- **Go** `1.26`（见 `go.mod`）。`build_wails.bat` 会自动执行 `go install` 拉取 Wails CLI，无需手动预装。
- **Node.js** `20.19+` 或 `22.12+`（Vite 7 要求）。`wails build` 内部会执行 `npm install` 与 `npm run build` 来构建前端。
- **Python** `3.12` + pip。用于通过 PyInstaller 打包 AI 引擎。
- **WebView2 Runtime**：仅运行时需要，构建期不依赖。

---

## 3. 测试与校验

与 CI（`.github/workflows/ci.yml`）对齐，提交改动前按涉及范围执行：

```powershell
# 1. 前端构建（Go 编译内嵌 frontend/dist 的前置条件）
Push-Location frontend; npm run build; Pop-Location

# 2. Python 后端单元测试（使用 unittest，不依赖真实大模型或外网）
python -m unittest discover -s backend -p "test_*.py" -v

# 3. Go 测试与编译检查
go test -count=1 ./...
go build ./...
```

---

## 4. 构建与打包发行版

### 4.1 安装打包依赖

打包 AI 引擎额外需要 PyInstaller：

```powershell
python -m pip install -r backend/requirements-build.txt
```

> `requirements-build.txt` 在运行依赖（`requirements.txt`）基础上额外引入 `pyinstaller`。开发调试用不到它，只有打包 `ai_engine.exe` 时才需要。

### 4.2 一键完整构建

在仓库根目录执行：

```powershell
.\scripts\build_all.bat
```

脚本按以下顺序自动完成，最终在 `dist-go/` 组装出可发布的完整应用：

1. **`build_wails.bat`** — 安装/调用 Wails CLI，执行 `wails build -clean`，将前端（Vite）编译为 `build/bin/translate-ui.exe`。
2. **`build_ai_engine.bat`** — 用 PyInstaller（`backend/ai_engine.spec`）将 Python AI 服务打包为 `dist-ai/ai_engine.exe`，并复制 RapidOCR 所需的 3 个 ONNX 模型到 `dist-go/models/rapidocr/`，最后把 `ai_engine.exe` 搬入 `dist-go/`。
3. **`build_go.bat`** — 生成 Windows 图标资源（`translate-go-res.syso`），再以 `go build -ldflags "-H windowsgui"` 编译出无控制台窗口的主程序 `dist-go/PopTrans.exe`。
4. **组装** — 把 `build/bin/translate-ui.exe` 复制到 `dist-go/translate-ui.exe`、复制 `assets/icon.ico`，并清理临时产物。若本地 `models/` 已存在翻译模型，会以**硬链接**（失败则回退为复制）方式纳入 `dist-go/models/`，避免重复占用磁盘空间。

### 4.3 单独构建某个模块

只想重打单个部分时，可直接调用对应脚本：

| 脚本 | 作用 | 主要产物 |
| --- | --- | --- |
| `scripts/build_wails.bat` | 构建前端 UI | `build/bin/translate-ui.exe` |
| `scripts/build_ai_engine.bat` | 打包 AI 引擎 (CPU) | `dist-go/ai_engine.exe` + `dist-go/models/rapidocr/*` |
| `scripts/build_ai_engine_gpu.bat` | 打包 AI 引擎 (GPU) | `dist-go/ai_engine.exe`（支持显卡硬件加速） |
| `scripts/build_go.bat` | 编译 Go 主程序 | `dist-go/PopTrans.exe` |
| `scripts/package_zip.bat` | 打包为 Release ZIP | `PopTrans-vX.Y.Z.zip`（自动按 CHANGELOG 最新版本命名） |

> 单独构建 AI 引擎前，请先确保已安装 `requirements-build.txt`，否则脚本会检测到缺少 `PyInstaller` 等依赖并中止。

### 4.4 关于翻译模型

构建过程**不会**联网下载翻译模型：

- 若仓库根目录 `models/Hy-MT3-1.8B-GGUF/Hy-MT3-1.8B-Q4_K_M.gguf` 已存在，构建会将其链接/复制进 `dist-go/models/`，发布后即完全离线。
- 若该模型不存在，构建脚本会跳过模型步骤，`dist-go/` 不含翻译模型。用户首次运行 `PopTrans.exe` 时会**自动联网下载**（默认魔搭 ModelScope，约 1.26GB，可切换 HuggingFace 或自定义源）并缓存到 `models/`，无需手动准备。

### 4.5 发布与运行

`dist-go/` 目录即为可分发的完整应用，直接整体打包压缩后即可发布：

- `PopTrans.exe` — 主程序（双击启动）
- `translate-ui.exe` — 内嵌的 Wails UI 进程（由主程序调用，**勿单独运行**）
- `ai_engine.exe` — 内嵌的 Python AI 引擎（已打包解释器与依赖，**用户无需安装 Python**）
- `models/` — AI 模型目录（翻译模型 + RapidOCR 模型）
- `icon.ico` — 应用图标

运行 `.\scripts\package_zip.bat`，脚本会自动读取 `CHANGELOG.md` 中最新的版本号，默认**排除 1.26GB 本地翻译大模型**，将核心程序（Go 宿主、UI 进程、AI 引擎及 RapidOCR）打包为轻量发布包 `PopTrans-vX.Y.Z.zip`（若需带大模型的完整离线包，可执行 `.\scripts\package_zip.bat -IncludeModel`）。

---

## 5. 显卡硬件加速 (GPU) 全面指南与构建

PopTrans 基于 `llama.cpp` 底层推理引擎，支持利用显卡将整个大模型完整卸载（Offload）至显存进行推理，从而带来极低的延迟与 3~5 倍的速度飞跃。

### 5.1 支持哪些显卡

系统支持 **Vulkan** 与 **CUDA** 两种显卡加速后端，覆盖市面上绝大部分消费级显卡、核显以及专业计算卡：

| 加速后端 | 适用显卡品牌 / 架构 | 典型显卡型号示例 | 特性与优势 |
| :--- | :--- | :--- | :--- |
| **Vulkan 后端**<br>*(推荐通用版)* | **NVIDIA / AMD / Intel 全兼容** | • **NVIDIA**: GTX 900/10/16 系列、RTX 20/30/40/50 系列<br>• **AMD**: Radeon RX 400~8000 系列、各代 Ryzen APU 核显<br>• **Intel**: UHD 600+、Iris Xe 核显、Arc A/B 系列独显 | **跨厂商全兼容**，几乎所有现代 Windows 显卡驱动均自带 Vulkan 运行时，终端用户无需安装庞大的 CUDA Toolkit，最适合作为通用发布版本。 |
| **CUDA 后端**<br>*(N卡高性能版)* | **NVIDIA 独立显卡专享**<br>(Maxwell / Pascal / Turing / Ampere / Ada Lovelace / Blackwell) | • **消费级**: GTX 10/16 系列、RTX 2060/3060/4060/4090/5090 等<br>• **专业/数据中心**: Tesla / Quadro / RTX A系列 / A100 / H100 等 | 针对 NVIDIA 架构深度优化，支持 Flash-Attention，在处理长文本或大批量连续翻译时具有更高的吞吐量与极低延迟。 |

> **显存与硬件要求**：
> - 本地大模型采用 4-bit 量化的腾讯 Hy-MT3-1.8B（`Hy-MT3-1.8B-Q4_K_M.gguf`），模型本体体积仅约 **1.26GB**。
> - **显存或共享显存 ≥ 2GB** 即可实现模型全部网络层（`n_gpu_layers=-1`）完整卸载至 GPU。

### 5.2 如何打包显卡支持版本

打包显卡加速版本的关键在于：**在构建环境中安装支持 GPU 后端的 `llama-cpp-python` 运行库**。PyInstaller 打包配置（`ai_engine.spec`）会自动通过 `collect_dynamic_libs` 将对应的 GPU 加速动态链接库（`ggml-vulkan.dll`、`ggml-cuda.dll` 等）打包进独立的 `ai_engine.exe` 中，终端用户**无需安装 Python 或任何编译工具**。

#### 方案 A：打包通用 Vulkan 显卡加速版（推荐首选，兼顾 N卡 / A卡 / Intel）

1. **安装 Vulkan 版 llama-cpp-python**（需本地已配置 CMake 及 C++ 编译环境，如 Visual Studio Build Tools）：
   ```powershell
   # 启用 Vulkan 编译参数
   $env:CMAKE_ARGS = "-DGGML_VULKAN=on"
   python -m pip install llama-cpp-python --force-reinstall --no-cache-dir
   ```
2. **验证 GPU 支持状态**：
   ```powershell
   python -c "import llama_cpp; print('GPU 卸载支持:', llama_cpp.llama_supports_gpu_offload())"
   ```
   > 若输出 `GPU 卸载支持: True`，即代表环境已就绪。
3. **打包 GPU AI 引擎**：
   ```powershell
   .\scripts\build_ai_engine_gpu.bat
   ```
4. **组装并生成分发包**：
   ```powershell
   .\scripts\build_wails.bat
   .\scripts\build_go.bat
   .\scripts\package_zip.bat
   ```

#### 方案 B：打包 NVIDIA CUDA 专属高性能版

若专门为使用 NVIDIA 独立显卡的用户制作极致性能发布包，可直接通过预编译 Wheel 安装（无需本地编译）：

1. **从预编译源直接安装 CUDA 版 llama-cpp-python**（以 CUDA 12.4 为例，支持 RTX 20/30/40 及更新显卡）：
   ```powershell
   python -m pip install llama-cpp-python --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cu124 --force-reinstall --no-cache-dir
   ```
2. **执行打包**：
   ```powershell
   .\scripts\build_ai_engine_gpu.bat
   .\scripts\package_zip.bat
   ```

### 5.3 如何支持更高级别的显卡与深度性能调优

针对配备更高算力、更大显存的高端显卡（如 RTX 4080 / 4090 / 50 系列、专业工作站卡），可通过以下方式进一步提升性能与翻译质量：

1. **启用 Flash-Attention (全量注意力计算加速)**
   高端显卡（计算能力 Compute Capability ≥ 8.0，如 RTX 30/40/50 系列）原生支持 Flash-Attention 特性，可大幅削减长文本注意力矩阵计算耗时与显存带宽压力。编译时指定：
   ```powershell
   $env:CMAKE_ARGS = "-DGGML_CUDA=on -DGGML_CUDA_FA_ALL=on"
   python -m pip install llama-cpp-python --force-reinstall --no-cache-dir
   ```
2. **显式指定最新微架构的 CUDA 算力 (Compute Capability)**
   针对最新发布的新架构显卡（例如 Ada Lovelace 对应 `89`，Blackwell 对应 `100/120`），若通用预编译 wheel 未覆盖该算力代码，可显式指定算力编译：
   ```powershell
   $env:CMAKE_ARGS = "-DGGML_CUDA=on -DCMAKE_CUDA_ARCHITECTURES=89;90"
   python -m pip install llama-cpp-python --force-reinstall --no-cache-dir
   ```
3. **更换更高精度的翻译大模型**
   对于拥有 8GB / 16GB / 24GB 及以上显存的高端显卡，可将默认的 4-bit 量化模型替换为 **Q8_0 (8-bit)** 或 **FP16 (半精度浮点)** 的 GGUF 模型文件，放置于 `models/Hy-MT3-1.8B-GGUF/` 目录（文件名需与配置一致或按需调整 `translator.py`）。

### 5.4 硬件调度策略与自动降级保障

- **用户硬件偏好设置**：在设置界面或 `settings.json` 中通过 `acceleration_device` 自由切换推理设备：
  - `auto`（默认推荐）：启动时自动探测，检测到 GPU 卸载支持则优先启用显卡加速；
  - `gpu`：强制优先走显卡加速；
  - `cpu`：强制仅使用纯 CPU 推理，不占用任何显存与显卡算力。
- **自动安全降级保障**：尝试使用显卡加速加载模型时，若由于显存不足、驱动异常或 Vulkan/CUDA 运行库缺失导致加载失败，后台引擎会自动捕获异常并平滑降级至纯 CPU 模式（`n_gpu_layers=0`），并输出警告日志，**绝不会导致软件崩溃或无法启动**。
