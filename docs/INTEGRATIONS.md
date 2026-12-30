# 第三方工具接入指南 (Integrations Guide)

> 返回：[简体中文 README](../README.md) | [English README](../README_EN.md) | [本地 API 文档](API.md)

PopTrans 在本机回环地址提供 **OpenAI 兼容的本地 HTTP API**（默认 `http://127.0.0.1:8989`），无需安装 Ollama、LM Studio 或 Python 环境，即可直接作为 **沉浸式翻译、PDFMathTranslate / BabelDOC、Pot、Zotero** 等工具的**免费、100% 离线翻译后端**。

---

## 0. 通用前置配置 (Prerequisites)

1. **保持 PopTrans 运行**，并确认模型已加载完成（工作台不再提示下载/加载中）。
2. **推荐直接从设置页复制**：在 PopTrans **设置 → 第三方工具接入 (OpenAI 兼容)** 卡片中，可直接一键复制 Base URL / Endpoint / Model ID / API Key，并点击 **「测试连接」** 实测 `/health` 与 `/v1/models` 延迟。
3. **内置 CORS 放行**：本地服务已放行 `127.0.0.1` / `localhost` 与浏览器扩展源（`chrome-extension://`、`moz-extension://`、`edge-extension://`），同时拒绝外网网页跨域访问。
4. **建议开启「AI 引擎常驻内存」**：
   - 打开 PopTrans 设置，开启「AI 引擎常驻内存」（对应 `settings.json` 中的 `"ai_idle_minutes": 0`）。
   - 否则 AI 引擎空闲 15 分钟后会自动回收内存，外部工具再次调用时可能因冷启动耗时而触发超时。
3. **通用连接参数**：

| 参数 | 推荐值 | 说明 |
| --- | --- | --- |
| **Base URL** | `http://127.0.0.1:8989/v1` | 端口以设置中的 `server_port` 为准 |
| **Full Endpoint** | `http://127.0.0.1:8989/v1/chat/completions` | 需要填写完整接口 URL 的工具使用此项 |
| **API Key** | `poptrans`（任意非空字符串） | 服务仅绑定 `127.0.0.1`，不校验鉴权密钥 |
| **Model** | `hy-mt3-1.8b`（任意非空字符串） | 服务固定使用当前已加载的本地模型 |

> 验证服务是否可用：
> ```powershell
> curl http://127.0.0.1:8989/health
> ```
> 当返回 `"translator_ready": true` 时即可接入。

---

## 1. 沉浸式翻译 (Immersive Translate)

浏览器插件 **沉浸式翻译** 支持接入自定义 OpenAI 兼容服务：

1. 打开插件 **设置** → **翻译服务** → 开启开发者模式/选择 **OpenAI (自定义兼容服务)**。
2. 填入以下参数：
   - **自定义 API 地址 (API URL)**：`http://127.0.0.1:8989/v1/chat/completions`
   - **API Key**：`poptrans`
   - **模型 (Model)**：`hy-mt3-1.8b`
3. **关键调优（防止本地并发过载）**：
   - 将 **每秒最大请求数 (Rate Limit)** 调低为 `1` ~ `2`；
   - 关闭或降低并发批量大小，避免整页同时发起大量请求导致本地排队超时。

> 💡 提示：目前 PopTrans 默认将最后一条 `role=user` 消息内容直接送入 Hy-MT3 翻译模型（忽略 `system` prompt）。建议在沉浸式翻译中将发送模板保持简洁，只传递待翻译正文，以免模板指令文字被当作原文一并翻译。

---

## 2. PDFMathTranslate / BabelDOC

科研论文 PDF 排版保持翻译工具 **PDFMathTranslate**（`pdf2zh`）原生支持 OpenAI 兼容环境变量：

```powershell
$env:OPENAI_BASE_URL = "http://127.0.0.1:8989/v1"
$env:OPENAI_API_KEY  = "poptrans"
$env:OPENAI_MODEL    = "hy-mt3-1.8b"

# 运行翻译（使用单一线程避免本地队列超时）
pdf2zh paper.pdf -s openai -t 1
```

如果使用 `config.json` 或图形界面版，同样将 `base_url` / `api_key` / `model` 替换为上表中的值即可。

---

## 3. Pot Desktop

在 **Pot** 中添加本地离线 OpenAI 翻译服务：

1. 打开 Pot **设置** → **服务设置** → **翻译** → **添加服务** → 选择 **OpenAI**。
2. 填写：
   - **请求地址 (API URL)**：`http://127.0.0.1:8989/v1/chat/completions`
   - **API Key**：`poptrans`
   - **模型 (Model)**：`hy-mt3-1.8b`
3. 如需稳定支持流式输出，按实际体验开启或关闭 `stream`。

---

## 4. Zotero (zotero-pdf-translate)

在 Zotero 文献翻译插件 **zotero-pdf-translate** 中：

1. 打开 **编辑** → **设置** → **Translate** → 选择 **OpenAI / Custom OpenAI**。
2. 填写：
   - **Endpoint / Base URL**：`http://127.0.0.1:8989/v1/chat/completions`（若插件要求 Base URL，则填 `http://127.0.0.1:8989/v1`）
   - **Secret / API Key**：`poptrans`
   - **Model**：`hy-mt3-1.8b`
3. 建议将插件内的自定义 Prompt 设为仅包含正文变量（如 `${sourceText}`），避免额外提示词影响译文纯净度。

---

## 5. 直接调用：curl 与 Python `openai` SDK

### curl

```bash
curl -X POST http://127.0.0.1:8989/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "hy-mt3-1.8b",
    "messages": [{"role": "user", "content": "Offline local translation protects your privacy."}],
    "target_lang": "zh"
  }'
```

### Python (`openai` SDK)

```python
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:8989/v1",
    api_key="poptrans",
)

resp = client.chat.completions.create(
    model="hy-mt3-1.8b",
    messages=[{"role": "user", "content": "你好，欢迎使用本地离线翻译服务。"}],
    extra_body={"target_lang": "ja"},  # 可选：不传时默认自动中英互译
)
print(resp.choices[0].message.content)
```

---

## 已知限制与注意事项 (Limitations & Tips)

- **仅限本机访问**：服务固定监听 `127.0.0.1`，不对外网或局域网暴露，保障隐私安全。
- **单模型推理**：当前版本一次只加载一个本地 `Hy-MT3-1.8B` 模型，传入的 `model` 字段仅作兼容用途，不会切换模型。
- **目标语言参数**：不传 `target_lang` 时默认进行**中英文自动互译**；如需翻译为日、韩、法、德、西等 20+ 种语言，请在请求体中附加 `"target_lang"`（详见 [本地 API 文档](API.md)）。
- **System Prompt 行为**：当前 `/v1/chat/completions` 仅提取最后一条 `role=user` 消息的内容进行翻译，`system` 消息暂不参与处理。
- **并发建议**：纯 CPU 模式下建议将第三方工具并发限制为 `1`；GPU 加速模式下可适当放宽至 `1~2`。
