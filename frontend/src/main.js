import "./styles.css"
import {
  createIcons,
  ArrowLeft,
  ArrowRightLeft,
  BookOpen,
  Box,
  Check,
  CheckCheck,
  Clipboard,
  Clock,
  Cloud,
  Copy,
  Cpu,
  Download,
  FileText,
  FolderOpen,
  Globe,
  History,
  ImageUp,
  Keyboard,
  Languages,
  Link,
  Maximize2,
  Minimize2,
  Monitor,
  MonitorUp,
  Moon,
  Network,
  Pause,
  Pin,
  PinOff,
  Play,
  Plug,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Scan,
  Search,
  Sliders,
  Sparkles,
  Square,
  Star,
  Sun,
  Trash2,
  WrapText,
  X,
  Zap,
} from "lucide"
import {
  ClearHistory,
  DeleteHistory,
  HideWindow,
  ListHistory,
  ListLocalModels,
  MergeLineBreaks,
  OCRImage,
  OpenModelsDir,
  SaveConfig,
  SetHotkeyRecording,
  SetResultPinned,
  State,
  TestLocalAPI,
  ToggleHistoryStar,
  Translate,
  TranslateStream,
  TranslateStreamWithOptions,
  WatchControl,
} from "../wailsjs/go/wailsui/App"
import {
  EventsOn,
  WindowCenter,
  WindowIsMaximised,
  WindowSetDarkTheme,
  WindowSetLightTheme,
  WindowSetSize,
  WindowSetSystemDefaultTheme,
  WindowShow,
  WindowToggleMaximise,
} from "../wailsjs/runtime/runtime"

const app = document.querySelector("#app")

const icons = {
  ArrowLeft,
  ArrowRightLeft,
  BookOpen,
  Box,
  Check,
  CheckCheck,
  Clipboard,
  Clock,
  Cloud,
  Copy,
  Cpu,
  Download,
  FileText,
  FolderOpen,
  Globe,
  History,
  ImageUp,
  Keyboard,
  Languages,
  Link,
  Maximize2,
  Minimize2,
  Monitor,
  MonitorUp,
  Moon,
  Network,
  Pause,
  Pin,
  PinOff,
  Play,
  Plug,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Scan,
  Search,
  Sliders,
  Sparkles,
  Square,
  Star,
  Sun,
  Trash2,
  WrapText,
  X,
  Zap,
}
const TRANSLATION_STYLE_OPTIONS = [
  { code: "default", label: "标准" },
  { code: "academic", label: "学术" },
  { code: "technical", label: "技术" },
  { code: "concise", label: "简洁" },
]

function renderStyleOptions(selectedCode = "default") {
  const current = selectedCode || "default"
  return TRANSLATION_STYLE_OPTIONS.map(
    (opt) =>
      `<option value="${escapeHtml(opt.code)}" ${opt.code === current ? "selected" : ""}>${escapeHtml(opt.label)}</option>`,
  ).join("")
}

function effectiveManualStyle() {
  if (state.manualTranslate.style !== null && state.manualTranslate.style !== undefined) {
    return state.manualTranslate.style
  }
  return state.config?.translation_style || "default"
}

function styleLabel(code) {
  const found = TRANSLATION_STYLE_OPTIONS.find((item) => item.code === code)
  return found ? found.label : "标准"
}

function langLabel(code) {
  if (!code) return "自动"
  const found = TARGET_LANGUAGE_OPTIONS.find((item) => item.code === code)
  return found ? found.label : code
}

const MAX_GLOSSARY_ENTRIES = 200
let settingsGlossaryDraft = []
let localModels = []
let apiTestState = { loading: false, result: null }

function formatBytes(bytes) {
  const size = Number(bytes) || 0
  if (size <= 0) return ""
  if (size >= 1024 * 1024 * 1024) {
    return `${(size / (1024 * 1024 * 1024)).toFixed(2)} GB`
  }
  return `${Math.max(1, Math.round(size / (1024 * 1024)))} MB`
}

function activeModelDisplayId() {
  if (state.health?.active_model) return state.health.active_model
  const selected = state.config?.active_model_path || ""
  if (selected) {
    const matched = localModels.find((m) => m.rel_path === selected)
    if (matched?.id) return matched.id
    const base = selected.split("/").pop() || ""
    return base.replace(/\.gguf$/i, "") || "hy-mt3-1.8b"
  }
  return "hy-mt3-1.8b"
}

function renderLocalModelOptionsHTML(selectedPath = "") {
  const opts = [
    `<option value="" ${!selectedPath ? "selected" : ""}>默认模型 (Hy-MT3-1.8B)</option>`,
  ]
  const seen = new Set([""])
  for (const m of localModels) {
    if (!m || m.is_default || seen.has(m.rel_path)) continue
    seen.add(m.rel_path)
    const sizeText = formatBytes(m.size_bytes)
    const label = sizeText ? `${m.filename} (${sizeText})` : m.filename
    opts.push(
      `<option value="${escapeHtml(m.rel_path)}" ${selectedPath === m.rel_path ? "selected" : ""}>${escapeHtml(label)}</option>`,
    )
  }
  if (selectedPath && !seen.has(selectedPath)) {
    opts.push(
      `<option value="${escapeHtml(selectedPath)}" selected>${escapeHtml(selectedPath)} (未找到)</option>`,
    )
  }
  return opts.join("")
}

async function loadLocalModels() {
  try {
    if (window.go?.wailsui?.App?.ListLocalModels) {
      const list = await ListLocalModels()
      localModels = Array.isArray(list) ? list : []
    } else {
      localModels = [
        {
          id: "hy-mt3-1.8b",
          rel_path: "Hy-MT3-1.8B-GGUF/Hy-MT3-1.8B-Q4_K_M.gguf",
          filename: "Hy-MT3-1.8B-Q4_K_M.gguf",
          size_bytes: 1348432160,
          is_default: true,
        },
        {
          id: "Hy-MT3-1.8B-Q8_0",
          rel_path: "Hy-MT3-1.8B-Q8_0.gguf",
          filename: "Hy-MT3-1.8B-Q8_0.gguf",
          size_bytes: 1980000000,
          is_default: false,
        },
      ]
    }
  } catch {
    localModels = []
  }
  const sel = document.querySelector("#activeModelSelect")
  if (sel) {
    const desired = sel.value || state.config?.active_model_path || ""
    sel.innerHTML = renderLocalModelOptionsHTML(desired)
  }
  syncApiHubValues()
}

function syncApiHubValues() {
  const portInput = document.querySelector("#serverPort")
  const rawPort = Number(portInput?.value || state.config?.server_port)
  const port = Number.isInteger(rawPort) && rawPort >= 1024 && rawPort <= 65535 ? rawPort : 8989
  const baseUrl = `http://127.0.0.1:${port}/v1`
  const endpointUrl = `${baseUrl}/chat/completions`
  const modelId = activeModelDisplayId()

  const baseEl = document.querySelector("#apiHubBaseUrl")
  const endEl = document.querySelector("#apiHubEndpoint")
  const modelEl = document.querySelector("#apiHubModelId")
  if (baseEl) baseEl.textContent = baseUrl
  if (endEl) endEl.textContent = endpointUrl
  if (modelEl) modelEl.textContent = modelId

  const residentTip = document.querySelector("#apiHubResidentTip")
  const aiResident = document.querySelector("#aiResidentToggle")?.checked
  if (residentTip) {
    residentTip.classList.toggle("hidden", Boolean(aiResident))
  }
}
const TARGET_LANGUAGE_OPTIONS = [
  { code: "", label: "自动 (中⇄英)" },
  { code: "zh", label: "中文" },
  { code: "en", label: "英语" },
  { code: "ja", label: "日语" },
  { code: "ko", label: "韩语" },
  { code: "zh-hant", label: "繁体中文" },
  { code: "fr", label: "法语" },
  { code: "de", label: "德语" },
  { code: "es", label: "西班牙语" },
  { code: "ru", label: "俄语" },
  { code: "pt", label: "葡萄牙语" },
  { code: "it", label: "意大利语" },
  { code: "vi", label: "越南语" },
  { code: "th", label: "泰语" },
  { code: "ar", label: "阿拉伯语" },
  { code: "yue", label: "粤语" },
  { code: "tr", label: "土耳其语" },
  { code: "id", label: "印度尼西亚语" },
  { code: "ms", label: "马来语" },
  { code: "tl", label: "菲律宾语" },
  { code: "hi", label: "印地语" },
  { code: "pl", label: "波兰语" },
  { code: "cs", label: "捷克语" },
  { code: "nl", label: "荷兰语" },
  { code: "km", label: "高棉语" },
  { code: "my", label: "缅甸语" },
  { code: "fa", label: "波斯语" },
  { code: "gu", label: "古吉拉特语" },
  { code: "ur", label: "乌尔都语" },
  { code: "te", label: "泰卢固语" },
  { code: "mr", label: "马拉地语" },
  { code: "he", label: "希伯来语" },
  { code: "bn", label: "孟加拉语" },
  { code: "ta", label: "泰米尔语" },
  { code: "uk", label: "乌克兰语" },
  { code: "bo", label: "藏语" },
  { code: "kk", label: "哈萨克语" },
  { code: "mn", label: "蒙古语" },
  { code: "ug", label: "维吾尔语" },
]

function renderLangOptions(selectedCode = "") {
  const current = selectedCode || ""
  return TARGET_LANGUAGE_OPTIONS.map(
    (opt) =>
      `<option value="${escapeHtml(opt.code)}" ${opt.code === current ? "selected" : ""}>${escapeHtml(opt.label)}</option>`,
  ).join("")
}

function effectiveManualTargetLang() {
  if (state.manualTranslate.targetLang !== null && state.manualTranslate.targetLang !== undefined) {
    return state.manualTranslate.targetLang
  }
  return state.config?.target_lang || ""
}

const systemTheme = window.matchMedia("(prefers-color-scheme: dark)")
let healthTimer
let resultSignature = ""
let lastResultHeight = 0
let windowShown = false
let windowShowPending = false
let unbindStateEvent = null
let unbindChunkEvent = null
let activeManualReqId = ""
let activeResultReqId = ""
let nextTranslateReqSeq = 0
let activeTheme = "system"
try {
  const cachedTheme = localStorage.getItem("poptrans_theme")
  if (cachedTheme && ["light", "dark", "system"].includes(cachedTheme)) {
    activeTheme = cachedTheme
  }
} catch {
  // ignore
}
applyTheme(activeTheme)

let startupWindowSized = false
let mainWindowSized = false
let startupDismissed = false
let resultShowTimestamp = 0

const MAX_OCR_IMAGE_BYTES = 10 * 1024 * 1024

function emptyManualTranslateState() {
  return {
    sourceText: "",
    translatedText: "",
    isLoading: false,
    ocrLoading: false,
    error: "",
    elapsedText: "",
    notice: "",
    targetLang: null,
    style: null,
  }
}

let state = {
  mode: "translate", // "translate" | "settings" | "result"
  active_tab: "translate", // "translate" | "history" | "settings"
  settings_open: false,
  pinned: false,
  startup_loading: false,
  startup_status: "正在启动本地服务...",
  startup_error: "",
  result: {},
  config: {
    hotkey: "<ctrl>+<alt>+q",
    hotkey_display: "Ctrl+Alt+Q",
    ocr_enabled: false,
    ocr_hotkey: "<ctrl>+<alt>+e",
    ocr_hotkey_display: "Ctrl+Alt+E",
    watch_hotkey: "<ctrl>+<alt>+w",
    watch_hotkey_display: "Ctrl+Alt+W",
    watch_interval_ms: 1200,
    logging_enabled: false,
    server_port: 8989,
    theme: "system",
    acceleration_device: "auto",
    cpu_threads: 0,
    ui_idle_minutes: 5,
    ai_idle_minutes: 15,
    launch_at_login: false,
    target_lang: "",
    translation_style: "default",
    glossary: [],
    history_enabled: true,
    smart_line_merge: true,
    model_download_source: "modelscope",
    model_download_base_url: "",
    active_model_path: "",
  },
  health: {},
  manualTranslate: emptyManualTranslateState(),
  historyView: {
    entries: [],
    query: "",
    starredOnly: false,
    loading: false,
    error: "",
  },
}

function bindStateEvents() {
  if (!unbindChunkEvent && window.runtime?.EventsOn) {
    unbindChunkEvent = EventsOn("translate:chunk", (chunk) => {
      if (!chunk || typeof chunk !== "object") return
      const reqId = String(chunk.request_id || "")
      const fullText = String(chunk.full_text || "")
      if (!reqId || !fullText) return

      if (reqId === activeManualReqId && state.manualTranslate.isLoading) {
        state.manualTranslate.translatedText = fullText
        const streamNode = document.querySelector("#manualStreamText")
        if (streamNode) {
          streamNode.textContent = fullText
        } else {
          updateManualResultBox()
        }
        return
      }

      if (reqId === activeResultReqId && state.mode === "result") {
        state.result = {
          ...state.result,
          result: fullText,
          loading: true,
          streaming: true,
          error: "",
        }
        const streamNode = document.querySelector("#resultStreamText")
        if (streamNode) {
          streamNode.textContent = fullText
          requestAnimationFrame(fitResultWindow)
        } else {
          renderResult()
        }
      }
    })
  }

  if (unbindStateEvent || !window.runtime?.EventsOn) return
  unbindStateEvent = EventsOn("ui:state", (next) => {
    if (!next || typeof next !== "object") return
    const prevMode = state.mode
    const prevSignature = resultSignature
    const prevStartupLoading = Boolean(state.startup_loading)
    const nextMode = next.mode || state.mode
    const isFreshShow = (!windowShown && !windowShowPending) || prevMode !== nextMode

    // When startup finishes or user manually opens settings/translate tab, clear dismissed status
    if (!next.startup_loading || next.settings_open) {
      startupDismissed = false
    }

    // Incoming host result updates supersede any local in-place re-translate stream.
    if (nextMode === "result" && (isFreshShow || next.result?.loading)) {
      activeResultReqId = ""
    }

    state = {
      ...state,
      ...next,
      config: next.config || state.config,
      health: next.health || state.health,
      result: next.result || {},
      mode: nextMode,
      settings_open: Boolean(next.settings_open),
      pinned: next.result?.watching
        ? true
        : isFreshShow
          ? Boolean(next.pinned)
          : state.pinned,
      startup_loading: Boolean(next.startup_loading),
      startup_status: next.startup_status ?? "",
      startup_error: next.startup_error || "",
    }

    if (nextMode !== prevMode && (nextMode === "settings" || nextMode === "translate")) {
      state.active_tab = nextMode
    }

    const nextTheme = state.config?.theme
    if (nextTheme !== activeTheme) {
      applyTheme(nextTheme)
    }

    if (startupDismissed && state.startup_loading) {
      return
    }

    if (isFreshShow) {
      if (!windowShown) {
        state.manualTranslate = emptyManualTranslateState()
      }
      windowShown = false
      lastResultHeight = 0
      startupWindowSized = false
      mainWindowSized = false
      if (
        state.mode === "result" &&
        (prevMode !== nextMode || !document.querySelector(".result-shell"))
      ) {
        app.innerHTML = ""
      }
      render({ forceShow: true })
      return
    }

    if (prevStartupLoading !== state.startup_loading) {
      render({ forceShow: false })
      return
    }

    if (state.mode === "result") {
      const nextSig = JSON.stringify(state.result || {})
      if (nextSig === prevSignature) return
      render({ forceShow: false })
      return
    }

    // Main window (translate/settings) updates status badge & banner in place without wiping inputs
    if (!document.querySelector("#engineState")) {
      render({ forceShow: false })
      return
    }
    updateEngineIndicators()
  })
}

async function loadState() {
  if (!window.go?.wailsui?.App) {
    state = previewState()
    applyTheme(state.config?.theme)
    render()
    return
  }

  try {
    const loaded = await State()
    state = {
      ...state,
      ...loaded,
      config: loaded.config || state.config,
      health: loaded.health || state.health,
      result: loaded.result || {},
      mode: loaded.mode || state.mode,
      active_tab:
        loaded.mode === "settings" || loaded.mode === "translate"
          ? loaded.mode
          : state.active_tab,
    }
  } catch (error) {
    state = {
      ...state,
      result: { error: readableError(error) },
      mode: "result",
    }
  }

  applyTheme(state.config?.theme)
  render()
}

function previewState() {
  const modeParam = new URLSearchParams(window.location.search).get("mode")
  if (modeParam === "watch") {
    return {
      ...state,
      mode: "result",
      pinned: true,
      result: {
        source: "Press E to interact with the terminal.",
        result: "按 E 键与终端交互。",
        watching: true,
        watch_paused: false,
        elapsed_ms: 180,
      },
    }
  }
  if (modeParam === "result") {
    return {
      ...state,
      mode: "result",
      result: {
        source:
          "A good interface gets out of the way and helps people focus on their work.",
        result: "好的界面不会喧宾夺主，而是帮助人们专注于手头的工作。",
      },
    }
  }
  if (modeParam === "settings") {
    return {
      ...state,
      mode: "settings",
      active_tab: "settings",
      health: { translator_ready: true },
    }
  }
  return {
    ...state,
    mode: "translate",
    active_tab: "translate",
    health: { translator_ready: true },
    manualTranslate: {
      sourceText: "PopTrans provides fast and offline translation.",
      translatedText: "PopTrans 提供快速且完全离线的翻译服务。",
      isLoading: false,
      error: "",
    },
  }
}

function render(options = {}) {
  if (startupDismissed && state.startup_loading) {
    return
  }
  const shouldShow =
    options.forceShow === true ||
    (options.forceShow !== false && !windowShown)

  clearInterval(healthTimer)
  document.documentElement.classList.toggle(
    "result-mode",
    state.mode === "result",
  )
  if (state.startup_loading) {
    renderStartup()
  } else if (state.mode === "result") {
    renderResult()
  } else {
    renderMainWindow()
    createIcons({ icons, attrs: { "stroke-width": 1.8 } })
  }
  if (shouldShow) {
    showWindowAfterRender()
  }
}

function showWindowAfterRender() {
  if (startupDismissed && state.startup_loading) return
  if (!window.runtime?.WindowShow) return

  windowShowPending = true
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      windowShowPending = false
      if (startupDismissed && state.startup_loading) return
      WindowShow()
      windowShown = true
      if (state.mode === "result") {
        resultShowTimestamp = Date.now()
        try {
          window.focus()
        } catch {
          // ignore
        }
      }
    })
  })
}

function renderResult() {
  const result = state.result || {}
  const isWatching = Boolean(result.watching)
  const isWatchPaused = Boolean(result.watch_paused)
  const isLoading = Boolean(result.loading)
  const isStreaming = isLoading && Boolean(result.streaming) && Boolean(result.result)
  const hasSource = Boolean((result.source || "").trim())
  const isRecognizing = isLoading && !hasSource && !isWatching
  const hasError = !isLoading && Boolean(result.error)
  const copyText = hasError ? result.error : result.result
  const activeTargetLang =
    result.target_lang !== undefined && result.target_lang !== null
      ? result.target_lang
      : state.config?.target_lang || ""
  const elapsedLabel =
    !isLoading && !hasError && Number(result.elapsed_ms) > 0
      ? formatDuration(Number(result.elapsed_ms))
      : ""
  resultSignature = JSON.stringify(result)

  if (!document.querySelector(".result-shell")) {
    app.innerHTML = `
    <main class="result-shell">
      <header class="app-header result-header">
        <div class="brand-mark" aria-hidden="true"><i data-lucide="languages"></i></div>
        <div class="header-copy">
          <h1 id="resultTitle">选中翻译</h1>
        </div>
        <div class="result-header-actions">
          <select id="resultTargetLang" class="lang-select result-lang-select" title="切换目标语言并重新翻译" aria-label="目标语言">
            ${renderLangOptions(activeTargetLang)}
          </select>
          <span id="resultElapsed" class="elapsed-badge hidden" aria-live="polite"></span>
          <span id="copyStatus" class="result-copy-status" aria-live="polite"></span>
          <button class="icon-button result-pin-button" id="pinBtn" type="button" title="置顶固定 (点击外部不关闭)" aria-label="置顶固定" aria-pressed="false">
            <i data-lucide="pin"></i>
          </button>
          <button class="icon-button result-copy-button" id="copyBtn" type="button" title="复制译文" aria-label="复制译文">
            <i data-lucide="clipboard"></i>
          </button>
          <button class="icon-button close-button" id="closeBtn" type="button" title="关闭窗口" aria-label="关闭窗口">
            <i data-lucide="x"></i>
          </button>
        </div>
      </header>
      <div class="watch-bar hidden" id="watchBar" role="status" aria-live="polite">
        <div class="watch-status">
          <span class="watch-dot" id="watchDot"></span>
          <span id="watchStatusText">实时监控中</span>
        </div>
        <div class="watch-actions">
          <button class="watch-action-btn" id="watchPauseBtn" type="button" title="暂停/继续监控">
            <i data-lucide="pause"></i>
            <span>暂停</span>
          </button>
          <button class="watch-action-btn" id="watchReselectBtn" type="button" title="重新框选监控区域">
            <i data-lucide="scan"></i>
            <span>重选</span>
          </button>
          <button class="watch-action-btn watch-stop-btn" id="watchStopBtn" type="button" title="停止实时监控并关闭">
            <i data-lucide="square"></i>
            <span>停止</span>
          </button>
        </div>
      </div>
      <div class="result-content" id="resultContent"></div>
    </main>
  `
    document.querySelector("#closeBtn").addEventListener("click", closeWindow)
    document.querySelector("#copyBtn").addEventListener("click", () => {
      const textToCopy =
        document.querySelector("#copyBtn")?.dataset?.copyText || ""
      copyResult(textToCopy, "#copyStatus", "#copyBtn", hasError ? "复制错误详情" : "复制译文")
    })
    document.querySelector("#pinBtn")?.addEventListener("click", toggleResultPin)
    document
      .querySelector("#resultTargetLang")
      ?.addEventListener("change", (event) => {
        retranslateResultPopup(event.currentTarget.value)
      })
    document.querySelector("#watchPauseBtn")?.addEventListener("click", () => {
      handleWatchAction("toggle-pause")
    })
    document.querySelector("#watchReselectBtn")?.addEventListener("click", () => {
      handleWatchAction("reselect")
    })
    document.querySelector("#watchStopBtn")?.addEventListener("click", () => {
      handleWatchAction("stop")
    })
    createIcons({ icons, attrs: { "stroke-width": 1.8 } })
  }

  const shell = document.querySelector(".result-shell")
  const title = document.querySelector("#resultTitle")
  const content = document.querySelector("#resultContent")
  const copyBtn = document.querySelector("#copyBtn")
  const pinBtn = document.querySelector("#pinBtn")
  const langSelect = document.querySelector("#resultTargetLang")
  const resultElapsed = document.querySelector("#resultElapsed")
  const watchBar = document.querySelector("#watchBar")
  const watchDot = document.querySelector("#watchDot")
  const watchStatusText = document.querySelector("#watchStatusText")
  const watchPauseBtn = document.querySelector("#watchPauseBtn")
  if (!shell || !title || !content || !copyBtn) return

  if (langSelect && document.activeElement !== langSelect) {
    langSelect.value = activeTargetLang
  }
  if (langSelect) {
    langSelect.disabled = !hasSource || isRecognizing
  }
  if (pinBtn) {
    const pinned = isWatching || Boolean(state.pinned)
    pinBtn.disabled = isWatching
    pinBtn.classList.toggle("is-pinned", pinned)
    pinBtn.setAttribute("aria-pressed", pinned ? "true" : "false")
    pinBtn.title = isWatching
      ? "监控模式下默认置顶"
      : pinned
        ? "取消置顶 (点击外部自动关闭)"
        : "置顶固定 (点击外部不关闭)"
    pinBtn.innerHTML = `<i data-lucide="${pinned ? "pin-off" : "pin"}"></i>`
  }

  if (watchBar) {
    watchBar.classList.toggle("hidden", !isWatching)
  }
  if (watchDot) {
    watchDot.classList.toggle("is-paused", isWatchPaused)
  }
  if (watchStatusText) {
    watchStatusText.textContent = isWatchPaused
      ? "已暂停"
      : isLoading
        ? "正在识别 / 翻译"
        : "实时监控中"
  }
  if (watchPauseBtn) {
    watchPauseBtn.innerHTML = isWatchPaused
      ? '<i data-lucide="play"></i><span>继续</span>'
      : '<i data-lucide="pause"></i><span>暂停</span>'
    watchPauseBtn.title = isWatchPaused ? "继续实时监控" : "暂停实时监控"
  }

  if (resultElapsed) {
    resultElapsed.textContent = elapsedLabel ? `耗时 ${elapsedLabel}` : ""
    resultElapsed.classList.toggle("hidden", !elapsedLabel)
  }

  shell.classList.toggle("is-error", hasError)
  shell.classList.toggle("is-watching", isWatching)
  title.textContent = isWatching
    ? isWatchPaused
      ? "监控已暂停"
      : isLoading
        ? "实时翻译中"
        : "实时监控"
    : isRecognizing
      ? "正在识别"
      : isLoading
        ? "翻译中"
        : hasError
          ? "翻译失败"
          : "选中翻译"

  copyBtn.dataset.copyText = copyText || ""
  copyBtn.disabled = !copyText || isLoading
  copyBtn.title = hasError ? "复制错误详情" : "复制译文"
  copyBtn.setAttribute("aria-label", copyBtn.title)
  if (copyBtn.classList.contains("is-success")) {
    copyBtn.classList.remove("is-success")
    copyBtn.innerHTML = '<i data-lucide="clipboard"></i>'
  }
  const copyStatus = document.querySelector("#copyStatus")
  if (copyStatus) {
    copyStatus.textContent = ""
    copyStatus.className = "result-copy-status"
  }

  if (hasError) {
    content.innerHTML = `
      <section class="error-panel" role="alert">
        <span class="section-label">错误详情</span>
        <div class="result-text error-text">${escapeHtml(result.error || "")}</div>
      </section>
    `
  } else if (isWatching && !isLoading && !hasSource && !(result.result || "").trim()) {
    content.innerHTML = `
      <div class="watch-waiting" role="status">
        <span class="watch-dot ${isWatchPaused ? "is-paused" : ""}"></span>
        <span>${isWatchPaused ? "监控已暂停，点击「继续」恢复检测" : "正在监控选定区域，等待文字出现..."}</span>
      </div>
    `
  } else if (isStreaming && document.querySelector("#resultStreamText")) {
    const streamEl = document.querySelector("#resultStreamText")
    streamEl.textContent = result.result || ""
  } else {
    content.innerHTML = `
      <section class="text-section translation-section">
        <span class="section-label accent-label">译文</span>
        ${
          isStreaming
            ? `
          <div class="result-text translated-text is-streaming"><span id="resultStreamText">${escapeHtml(result.result || "")}</span><span class="stream-cursor" aria-hidden="true"></span></div>
        `
            : isLoading
              ? `
          <div class="translation-loading" role="status" aria-live="polite">
            <span class="loading-spinner" aria-hidden="true"></span>
            <span>${isRecognizing ? "正在识别图片中的文字..." : isWatching && !hasSource ? "正在扫描选定区域..." : "正在翻译..."}</span>
          </div>
        `
              : `
          <div class="result-text translated-text">${escapeHtml(result.result || "")}</div>
        `
        }
      </section>
      ${
        hasSource
          ? `
        <div class="section-rule"></div>
        <section class="text-section">
          <div class="source-section-header">
            <span class="section-label">原文</span>
            <div class="source-section-actions">
              <span id="copySourceStatus" class="result-copy-status" aria-live="polite"></span>
              <button class="icon-button copy-source-btn" id="copySourceBtn" type="button" title="复制原文" aria-label="复制原文">
                <i data-lucide="clipboard"></i>
              </button>
            </div>
          </div>
          <div class="result-text source-text">${escapeHtml(result.source || "")}</div>
        </section>
      `
          : ""
      }
    `
    document.querySelector("#copySourceBtn")?.addEventListener("click", () => {
      copyResult(result.source || "", "#copySourceStatus", "#copySourceBtn", "复制原文")
    })
  }

  createIcons({ icons, attrs: { "stroke-width": 1.8 } })
  requestAnimationFrame(fitResultWindow)
}

async function handleWatchAction(action) {
  if (action === "toggle-pause") {
    if (window.go?.wailsui?.App?.WatchControl) {
      try {
        await WatchControl("toggle-pause")
      } catch {
        // ignore
      }
    } else {
      state.result = {
        ...state.result,
        watch_paused: !Boolean(state.result?.watch_paused),
      }
      renderResult()
    }
    return
  }
  if (action === "reselect") {
    if (window.go?.wailsui?.App?.WatchControl) {
      try {
        await WatchControl("reselect")
      } catch {
        // ignore
      }
    }
    return
  }
  if (action === "stop") {
    if (window.go?.wailsui?.App?.WatchControl) {
      try {
        await WatchControl("stop")
      } catch {
        // ignore
      }
    }
    closeWindow()
  }
}

async function toggleResultPin() {
  const nextPinned = !state.pinned
  state.pinned = nextPinned
  try {
    if (window.go?.wailsui?.App?.SetResultPinned) {
      state.pinned = Boolean(await SetResultPinned(nextPinned))
    }
  } catch {
    state.pinned = nextPinned
  }
  const pinBtn = document.querySelector("#pinBtn")
  if (pinBtn) {
    pinBtn.classList.toggle("is-pinned", state.pinned)
    pinBtn.setAttribute("aria-pressed", state.pinned ? "true" : "false")
    pinBtn.title = state.pinned
      ? "取消置顶 (点击外部自动关闭)"
      : "置顶固定 (点击外部不关闭)"
    pinBtn.innerHTML = `<i data-lucide="${state.pinned ? "pin-off" : "pin"}"></i>`
    createIcons({ icons, attrs: { "stroke-width": 1.8 } })
  }
}

async function retranslateResultPopup(targetLang) {
  const source = (state.result?.source || "").trim()
  if (!source) return
  const reqId = `res-${++nextTranslateReqSeq}`
  activeResultReqId = reqId

  state.result = {
    ...state.result,
    source,
    result: "",
    error: "",
    loading: true,
    streaming: false,
    target_lang: targetLang,
    elapsed_ms: 0,
  }
  renderResult()

  try {
    if (window.go?.wailsui?.App?.TranslateStream) {
      const res = await TranslateStream(reqId, source, targetLang)
      if (activeResultReqId !== reqId) return
      activeResultReqId = ""
      state.result = {
        ...state.result,
        source,
        result: (res?.result || "").trim(),
        error: "",
        loading: false,
        streaming: false,
        target_lang: targetLang,
        elapsed_ms: Number(res?.elapsed_ms) || 0,
      }
    } else if (window.go?.wailsui?.App?.Translate) {
      const res = await Translate(source)
      if (activeResultReqId !== reqId) return
      activeResultReqId = ""
      state.result = {
        ...state.result,
        source,
        result: (res?.result || "").trim(),
        error: "",
        loading: false,
        streaming: false,
        target_lang: targetLang,
        elapsed_ms: Number(res?.elapsed_ms) || 0,
      }
    } else {
      await new Promise((resolve) => setTimeout(resolve, 260))
      if (activeResultReqId !== reqId) return
      activeResultReqId = ""
      state.result = {
        ...state.result,
        source,
        result: `（模拟重译 → ${targetLang || "自动"}）${source}`,
        error: "",
        loading: false,
        streaming: false,
        target_lang: targetLang,
        elapsed_ms: 260,
      }
    }
  } catch (error) {
    if (activeResultReqId !== reqId) return
    activeResultReqId = ""
    state.result = {
      ...state.result,
      source,
      result: "",
      error: readableError(error),
      loading: false,
      streaming: false,
      target_lang: targetLang,
      elapsed_ms: 0,
    }
  }
  renderResult()
}

function isFailureStatusText(text) {
  if (!text || text.includes("正在重试") || text.includes("断点续传")) {
    return false
  }
  const lower = text.toLowerCase()
  return (
    text.includes("失败") ||
    text.includes("拒绝") ||
    text.includes("未找到") ||
    text.includes("超时") ||
    lower.includes("error") ||
    lower.includes("failed")
  )
}

function engineStatusInfo() {
  const ready = Boolean(state.health?.translator_ready)
  if (ready) {
    return {
      ready: true,
      isError: false,
      badgeClass: "is-ready",
      badgeText: "引擎就绪",
      bannerText: "",
    }
  }

  const healthStatus = (state.health?.translator_status || "").trim()
  const errText = (state.startup_error || "").trim()
  const rawStartupStatus = (state.startup_status || "").trim()
  const startupStatus = rawStartupStatus === "引擎就绪" ? "" : rawStartupStatus
  const statusText = (
    healthStatus ||
    startupStatus ||
    "正在后台准备翻译模型..."
  ).trim()

  if (errText || isFailureStatusText(healthStatus)) {
    return {
      ready: false,
      isError: true,
      badgeClass: "is-error",
      badgeText: "启动异常",
      bannerText: errText || healthStatus,
    }
  }

  return {
    ready: false,
    isError: false,
    badgeClass: "is-loading",
    badgeText: "正在启动",
    bannerText: statusText || "正在后台下载或加载翻译模型...",
  }
}

function updateEngineIndicators() {
  const info = engineStatusInfo()
  const node = document.querySelector("#engineState")
  const textNode = document.querySelector("#engineText")
  if (node && textNode) {
    node.classList.toggle("is-ready", info.ready)
    node.classList.toggle("is-loading", !info.ready && !info.isError)
    node.classList.toggle("is-error", !info.ready && info.isError)
    textNode.textContent = info.badgeText
  }

  const banner = document.querySelector("#engineBanner")
  const bannerText = document.querySelector("#engineBannerText")
  const bannerAction = document.querySelector("#engineBannerActionBtn")
  if (banner && bannerText) {
    banner.classList.toggle("hidden", info.ready)
    banner.classList.toggle("is-loading", !info.ready && !info.isError)
    banner.classList.toggle("is-error", !info.ready && info.isError)
    bannerText.textContent = info.bannerText
    if (bannerAction) {
      bannerAction.textContent = info.isError ? "切换下载源" : "下载源"
      bannerAction.classList.toggle("hidden", state.active_tab !== "translate")
    }
  }
}

function renderMainWindow() {
  const isTranslateTab = state.active_tab === "translate"
  const isHistoryTab = state.active_tab === "history"
  const isSettingsTab = state.active_tab === "settings"
  const info = engineStatusInfo()
  const titleText = isHistoryTab ? "翻译历史" : isSettingsTab ? "设置" : "文本翻译"

  app.innerHTML = `
    <main class="settings-shell main-window-shell">
      <header class="app-header main-header">
        ${
          isSettingsTab || isHistoryTab
            ? `
          <button
            class="icon-button header-back-btn"
            id="headerBackBtn"
            type="button"
            title="返回文本翻译"
            aria-label="返回文本翻译"
          >
            <i data-lucide="arrow-left"></i>
          </button>
        `
            : `
          <div class="brand-mark" aria-hidden="true"><i data-lucide="languages"></i></div>
        `
        }
        <div class="header-copy">
          <h1 id="mainTitle">${titleText}</h1>
        </div>
        <div class="engine-state ${info.badgeClass}" id="engineState" title="AI 引擎状态">
          <span class="state-dot"></span>
          <span id="engineText">${info.badgeText}</span>
        </div>
        <div class="main-header-actions">
          ${
            isTranslateTab
              ? `
            <button
              class="icon-button header-tool-button"
              id="openHistoryBtn"
              type="button"
              title="翻译历史"
              aria-label="翻译历史"
            >
              <i data-lucide="history"></i>
            </button>
            <button
              class="icon-button header-tool-button"
              id="openSettingsBtn"
              type="button"
              title="设置"
              aria-label="设置"
            >
              <i data-lucide="sliders"></i>
            </button>
          `
              : ""
          }
          <button
            class="icon-button header-tool-button"
            id="mainMaxBtn"
            type="button"
            title="最大化 / 还原"
            aria-label="最大化 / 还原"
          >
            <i data-lucide="maximize-2"></i>
          </button>
          <button class="icon-button close-button" id="mainCloseBtn" type="button" title="关闭窗口" aria-label="关闭窗口">
            <i data-lucide="x"></i>
          </button>
        </div>
      </header>

      <div class="engine-banner ${info.ready ? "hidden" : info.isError ? "is-error" : "is-loading"}" id="engineBanner" role="status">
        <span class="engine-banner-dot"></span>
        <span class="engine-banner-text" id="engineBannerText">${escapeHtml(info.bannerText)}</span>
        <button class="engine-banner-action ${isTranslateTab ? "" : "hidden"}" id="engineBannerActionBtn" type="button">${info.isError ? "切换下载源" : "下载源"}</button>
      </div>

      <div class="main-body">
        ${
          isTranslateTab
            ? renderTranslateViewHTML()
            : isHistoryTab
              ? renderHistoryViewHTML()
              : renderSettingsViewHTML()
        }
      </div>

      ${isSettingsTab ? renderSettingsFooterHTML() : ""}
    </main>
  `

  document.querySelector("#headerBackBtn")?.addEventListener("click", () => {
    state.active_tab = "translate"
    render()
  })
  document.querySelector("#openHistoryBtn")?.addEventListener("click", () => {
    state.active_tab = "history"
    render()
    loadHistoryEntries()
  })
  document.querySelector("#openSettingsBtn")?.addEventListener("click", () => {
    settingsGlossaryDraft = cloneGlossary(state.config?.glossary)
    state.active_tab = "settings"
    render()
    loadLocalModels()
  })
  document
    .querySelector("#engineBannerActionBtn")
    ?.addEventListener("click", () => {
      settingsGlossaryDraft = cloneGlossary(state.config?.glossary)
      state.active_tab = "settings"
      render()
      loadLocalModels()
      requestAnimationFrame(() => {
        document
          .querySelector("#modelDownloadSection")
          ?.scrollIntoView({ behavior: "smooth", block: "start" })
      })
    })
  const maxBtn = document.querySelector("#mainMaxBtn")
  const syncMaxIcon = async () => {
    if (!maxBtn || !window.runtime?.WindowIsMaximised) return
    try {
      const maximised = await WindowIsMaximised()
      maxBtn.innerHTML = `<i data-lucide="${maximised ? "minimize-2" : "maximize-2"}"></i>`
      maxBtn.title = maximised ? "还原窗口" : "最大化"
      createIcons({ icons, attrs: { "stroke-width": 1.8 } })
    } catch {
      // ignore
    }
  }
  maxBtn?.addEventListener("click", () => {
    if (!window.runtime?.WindowToggleMaximise) return
    WindowToggleMaximise()
    setTimeout(syncMaxIcon, 80)
  })
  syncMaxIcon()
  document
    .querySelector("#mainCloseBtn")
    ?.addEventListener("click", closeWindow)

  // Bind specific view events
  if (isTranslateTab) {
    bindTranslateViewEvents()
  } else if (isHistoryTab) {
    bindHistoryViewEvents()
  } else {
    bindSettingsViewEvents()
  }

  if (healthTimer) clearInterval(healthTimer)
  healthTimer = setInterval(refreshHealth, 1200)
}

function renderTranslateViewHTML() {
  const source = state.manualTranslate.sourceText || ""
  const hasText = Boolean(source.trim())
  const charCount = source.length
  const isBusy =
    state.manualTranslate.isLoading || state.manualTranslate.ocrLoading
  const elapsedText = state.manualTranslate.elapsedText || ""
  const targetLang = effectiveManualTargetLang()

  return `
    <div class="translate-workbench">
      <section class="workbench-card source-card" id="sourceCard" aria-labelledby="sourceHeading">
        <div class="card-toolbar">
          <div class="card-title" id="sourceHeading">
            <i data-lucide="sparkles"></i>
            <span>原文 <span class="card-subtitle">(支持多语种文本及图片 OCR)</span></span>
          </div>
          <div class="card-actions">
            <button
              class="card-action-btn"
              id="mergeLinesBtn"
              type="button"
              title="智能合并 PDF / OCR 断行并修复英文连字符"
              ${hasText && !isBusy ? "" : "disabled"}
            >
              <i data-lucide="wrap-text"></i>
              <span>去换行</span>
            </button>
            <button
              class="card-action-btn"
              id="importImageBtn"
              type="button"
              title="导入图片并识别文字（支持粘贴 / 拖拽图片）"
              ${isBusy ? "disabled" : ""}
            >
              <i data-lucide="image-up"></i>
              <span>图片 OCR</span>
            </button>
            <input
              id="imageFileInput"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/bmp,image/gif,image/*"
              class="hidden"
            />
            <button class="card-action-btn" id="clearBtn" type="button" title="清空内容" ${hasText && !isBusy ? "" : "disabled"}>
              <i data-lucide="trash-2"></i>
              <span>清空</span>
            </button>
            <span class="char-count" id="charCount">${charCount} 字符</span>
          </div>
        </div>
        <div class="input-wrapper">
          <textarea
            id="sourceInput"
            class="source-textarea"
            placeholder="输入需要翻译的文本，或直接粘贴 (Ctrl+V) / 拖拽图片到此处识别..."
            spellcheck="false"
          >${escapeHtml(source)}</textarea>
          <div class="source-drop-overlay" aria-hidden="true">
            <i data-lucide="image-up"></i>
            <span>松开即可识别图片文字并翻译</span>
          </div>
        </div>
        <div class="source-bottom-bar">
          <div class="shortcut-hint">
            <span class="kbd-badge">Ctrl</span> + <span class="kbd-badge">Enter</span> 翻译 · 可粘贴/拖拽图片
          </div>
          <button
            id="doTranslateBtn"
            class="primary-button translate-submit-button"
            type="button"
            ${isBusy || !hasText ? "disabled" : ""}
          >
            ${
              state.manualTranslate.isLoading
                ? '<span class="loading-spinner"></span><span>翻译中...</span>'
                : state.manualTranslate.ocrLoading
                  ? '<span class="loading-spinner"></span><span>识别中...</span>'
                  : '<i data-lucide="arrow-right-left"></i><span>立即翻译</span>'
            }
          </button>
        </div>
      </section>

      <div class="workbench-divider">
        <div class="divider-line"></div>
        <div class="divider-badge" title="双向互译">
          <i data-lucide="arrow-right-left"></i>
        </div>
        <div class="divider-line"></div>
      </div>

      <section class="workbench-card target-card" aria-labelledby="targetHeading">
        <div class="card-toolbar">
          <div class="card-title accent-title" id="targetHeading">
            <i data-lucide="languages"></i>
            <span>译文</span>
          </div>
          <div class="card-actions">
            <select id="manualTargetLang" class="lang-select" title="选择目标语言" aria-label="目标语言">
              ${renderLangOptions(targetLang)}
            </select>
            <select id="manualStyle" class="lang-select style-select" title="选择翻译风格" aria-label="翻译风格">
              ${renderStyleOptions(effectiveManualStyle())}
            </select>
            <span id="manualElapsed" class="elapsed-badge ${elapsedText ? "" : "hidden"}" aria-live="polite">
              <i data-lucide="clock"></i>
              <span>${escapeHtml(elapsedText)}</span>
            </span>
            <span id="manualCopyStatus" class="result-copy-status" aria-live="polite"></span>
            <button
              class="icon-button result-copy-button"
              id="manualCopyBtn"
              type="button"
              title="复制译文"
              aria-label="复制译文"
              ${!state.manualTranslate.translatedText ? "disabled" : ""}
            >
              <i data-lucide="clipboard"></i>
            </button>
          </div>
        </div>
        <div class="result-box" id="manualResultBox">${renderResultBoxContent()}</div>
      </section>
    </div>
  `
}

function renderResultBoxContent() {
  const { isLoading, ocrLoading, error, translatedText, notice } =
    state.manualTranslate

  if (ocrLoading) {
    return `
      <div class="translation-loading manual-loading" role="status" aria-live="polite">
        <span class="loading-spinner" aria-hidden="true"></span>
        <span>正在识别图片中的文字...</span>
      </div>
    `
  }

  if (isLoading && translatedText) {
    return `<div class="result-text translated-text manual-translated-text is-streaming" tabindex="0"><span id="manualStreamText">${escapeHtml(translatedText)}</span><span class="stream-cursor" aria-hidden="true"></span></div>`
  }

  if (isLoading) {
    return `
      <div class="translation-loading manual-loading" role="status" aria-live="polite">
        <span class="loading-spinner" aria-hidden="true"></span>
        <span>正在进行离线大模型推理翻译...</span>
      </div>
    `
  }

  if (error) {
    return `
      <div class="error-panel" role="alert">
        <span class="section-label">处理失败</span>
        <div class="result-text error-text">${escapeHtml(error.trim())}</div>
        ${
          state.manualTranslate.sourceText.trim()
            ? `<button class="retry-button" id="manualRetryBtn" type="button">
                <i data-lucide="rotate-ccw"></i>
                <span>重试</span>
              </button>`
            : ""
        }
      </div>
    `
  }

  if (translatedText && translatedText.trim()) {
    return `<div class="result-text translated-text manual-translated-text" tabindex="0">${escapeHtml(translatedText.trim())}</div>`
  }

  if (notice) {
    return `
      <div class="manual-placeholder manual-notice">
        <div class="placeholder-icon"><i data-lucide="image-up"></i></div>
        <p>${escapeHtml(notice)}</p>
      </div>
    `
  }

  return `
    <div class="manual-placeholder">
      <div class="placeholder-icon"><i data-lucide="languages"></i></div>
      <p>输入文本后按 <span class="kbd-badge">Ctrl + Enter</span>，或粘贴/拖拽/导入图片进行 OCR 翻译</p>
    </div>
  `
}

function bindTranslateViewEvents() {
  const sourceCard = document.querySelector("#sourceCard")
  const textarea = document.querySelector("#sourceInput")
  const charCount = document.querySelector("#charCount")
  const mergeLinesBtn = document.querySelector("#mergeLinesBtn")
  const clearBtn = document.querySelector("#clearBtn")
  const importImageBtn = document.querySelector("#importImageBtn")
  const imageFileInput = document.querySelector("#imageFileInput")
  const targetLangSelect = document.querySelector("#manualTargetLang")
  const styleSelect = document.querySelector("#manualStyle")
  const translateBtn = document.querySelector("#doTranslateBtn")
  const copyBtn = document.querySelector("#manualCopyBtn")

  const syncInputUI = () => {
    const value = textarea?.value || ""
    state.manualTranslate.sourceText = value
    const hasText = Boolean(value.trim())
    const isBusy =
      state.manualTranslate.isLoading || state.manualTranslate.ocrLoading
    if (charCount) charCount.textContent = `${value.length} 字符`
    if (mergeLinesBtn) mergeLinesBtn.disabled = !hasText || isBusy
    if (clearBtn) clearBtn.disabled = !hasText || isBusy
    if (translateBtn) translateBtn.disabled = !hasText || isBusy
    if (importImageBtn) importImageBtn.disabled = isBusy
  }

  mergeLinesBtn?.addEventListener("click", async () => {
    const raw = textarea?.value || state.manualTranslate.sourceText || ""
    if (!raw.trim()) return
    let merged = raw
    if (window.go?.wailsui?.App?.MergeLineBreaks) {
      merged = await MergeLineBreaks(raw)
    } else {
      merged = raw
        .replace(/([A-Za-z])-\r?\n([a-z])/g, "$1$2")
        .replace(/([^\n])\r?\n([^\n])/g, "$1 $2")
    }
    state.manualTranslate.sourceText = merged
    if (textarea) {
      textarea.value = merged
      textarea.focus()
    }
    syncInputUI()
  })

  targetLangSelect?.addEventListener("change", () => {
    state.manualTranslate.targetLang = targetLangSelect.value
    if (
      state.manualTranslate.translatedText &&
      state.manualTranslate.sourceText.trim() &&
      !state.manualTranslate.isLoading &&
      !state.manualTranslate.ocrLoading
    ) {
      handleManualTranslate()
    }
  })

  styleSelect?.addEventListener("change", () => {
    state.manualTranslate.style = styleSelect.value
    if (
      state.manualTranslate.translatedText &&
      state.manualTranslate.sourceText.trim() &&
      !state.manualTranslate.isLoading &&
      !state.manualTranslate.ocrLoading
    ) {
      handleManualTranslate()
    }
  })

  if (textarea) {
    textarea.addEventListener("input", syncInputUI)

    textarea.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault()
        handleManualTranslate()
      }
    })
  }

  const handlePaste = (event) => {
    const items = Array.from(event.clipboardData?.items || [])
    const imageItem = items.find(
      (item) => item.kind === "file" && item.type?.startsWith("image/"),
    )
    const file =
      imageItem?.getAsFile() ||
      Array.from(event.clipboardData?.files || []).find(isSupportedImageFile)
    if (!file) return
    event.preventDefault()
    handleImageOCRFile(file)
  }

  sourceCard?.addEventListener("paste", handlePaste)

  if (sourceCard) {
    let dragDepth = 0
    sourceCard.addEventListener("dragenter", (event) => {
      if (!hasDraggedFiles(event.dataTransfer)) return
      event.preventDefault()
      dragDepth += 1
      sourceCard.classList.add("is-drag-over")
    })
    sourceCard.addEventListener("dragover", (event) => {
      if (!hasDraggedFiles(event.dataTransfer)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"
    })
    sourceCard.addEventListener("dragleave", (event) => {
      if (!hasDraggedFiles(event.dataTransfer)) return
      dragDepth = Math.max(0, dragDepth - 1)
      if (dragDepth === 0 || !sourceCard.contains(event.relatedTarget)) {
        dragDepth = 0
        sourceCard.classList.remove("is-drag-over")
      }
    })
    sourceCard.addEventListener("drop", (event) => {
      event.preventDefault()
      dragDepth = 0
      sourceCard.classList.remove("is-drag-over")
      const files = Array.from(event.dataTransfer?.files || [])
      if (!files.length) return
      const imageFile = files.find(isSupportedImageFile)
      if (!imageFile) {
        state.manualTranslate.error =
          "请拖入 PNG、JPG、WebP、BMP 或 GIF 格式的图片文件"
        updateManualResultBox()
        return
      }
      handleImageOCRFile(imageFile)
    })
  }

  importImageBtn?.addEventListener("click", () => {
    if (!imageFileInput || state.manualTranslate.ocrLoading || state.manualTranslate.isLoading)
      return
    imageFileInput.value = ""
    imageFileInput.click()
  })

  imageFileInput?.addEventListener("change", () => {
    const file = imageFileInput.files?.[0]
    if (file) {
      handleImageOCRFile(file)
    }
    imageFileInput.value = ""
  })

  translateBtn?.addEventListener("click", () => handleManualTranslate())

  clearBtn?.addEventListener("click", () => {
    if (textarea) {
      textarea.value = ""
      textarea.focus()
    }
    state.manualTranslate = emptyManualTranslateState()
    syncInputUI()
    updateManualResultBox()
  })

  copyBtn?.addEventListener("click", () => {
    copyResult(
      state.manualTranslate.translatedText,
      "#manualCopyStatus",
      "#manualCopyBtn",
    )
  })

  document
    .querySelector("#manualRetryBtn")
    ?.addEventListener("click", () => handleManualTranslate())
}

function hasDraggedFiles(dataTransfer) {
  if (!dataTransfer) return false
  if (dataTransfer.files?.length) return true
  return Array.from(dataTransfer.types || []).includes("Files")
}

function isSupportedImageFile(file) {
  if (!file) return false
  if (file.type && file.type.startsWith("image/")) return true
  return /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name || "")
}

async function fileToBase64(file) {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  let binary = ""
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return ""
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

function syncManualControlStates() {
  const textarea = document.querySelector("#sourceInput")
  const charCount = document.querySelector("#charCount")
  const mergeLinesBtn = document.querySelector("#mergeLinesBtn")
  const clearBtn = document.querySelector("#clearBtn")
  const importImageBtn = document.querySelector("#importImageBtn")
  const translateBtn = document.querySelector("#doTranslateBtn")
  const text = state.manualTranslate.sourceText || ""
  const hasText = Boolean(text.trim())
  const isBusy =
    state.manualTranslate.isLoading || state.manualTranslate.ocrLoading

  if (textarea && textarea.value !== text) {
    textarea.value = text
  }
  if (charCount) charCount.textContent = `${text.length} 字符`
  if (mergeLinesBtn) mergeLinesBtn.disabled = !hasText || isBusy
  if (clearBtn) clearBtn.disabled = !hasText || isBusy
  if (importImageBtn) importImageBtn.disabled = isBusy
  if (translateBtn) {
    translateBtn.disabled = !hasText || isBusy
    translateBtn.innerHTML = state.manualTranslate.isLoading
      ? '<span class="loading-spinner"></span><span>翻译中...</span>'
      : state.manualTranslate.ocrLoading
        ? '<span class="loading-spinner"></span><span>识别中...</span>'
        : '<i data-lucide="arrow-right-left"></i><span>立即翻译</span>'
    createIcons({ icons, attrs: { "stroke-width": 1.8 } })
  }
}

async function handleImageOCRFile(file) {
  if (state.manualTranslate.ocrLoading || state.manualTranslate.isLoading) return
  if (!isSupportedImageFile(file)) {
    state.manualTranslate.error =
      "不支持的文件类型，请选择 PNG、JPG、WebP、BMP 或 GIF 图片"
    updateManualResultBox()
    return
  }
  if (file.size > MAX_OCR_IMAGE_BYTES) {
    state.manualTranslate.error = "图片大小超过 10MB 限制，请压缩后重试"
    updateManualResultBox()
    return
  }

  state.manualTranslate.ocrLoading = true
  state.manualTranslate.error = ""
  state.manualTranslate.notice = ""
  state.manualTranslate.translatedText = ""
  state.manualTranslate.elapsedText = ""
  syncManualControlStates()
  updateManualResultBox()

  let recognizedText = ""
  let ocrElapsedMs = 0
  try {
    if (window.go?.wailsui?.App?.OCRImage) {
      const base64 = await fileToBase64(file)
      const res = await OCRImage(base64)
      recognizedText = (res?.text || "").trim()
      ocrElapsedMs = Number(res?.elapsed_ms) || 0
    } else {
      await new Promise((resolve) => setTimeout(resolve, 450))
      recognizedText = `Recognized text from ${file.name || "clipboard image"}`
      ocrElapsedMs = 450
    }
  } catch (error) {
    state.manualTranslate.ocrLoading = false
    state.manualTranslate.error = `图片文字识别失败: ${readableError(error)}`
    syncManualControlStates()
    updateManualResultBox()
    return
  }

  state.manualTranslate.ocrLoading = false
  if (!recognizedText) {
    state.manualTranslate.notice = "未从图片中识别到文字，可换张更清晰的截图试试"
    syncManualControlStates()
    updateManualResultBox()
    return
  }

  state.manualTranslate.sourceText = recognizedText
  const engineReady =
    Boolean(state.health?.translator_ready) || !window.go?.wailsui?.App?.Translate
  if (!engineReady) {
    const ocrLabel = formatDuration(ocrElapsedMs)
    state.manualTranslate.elapsedText = ocrLabel ? `OCR ${ocrLabel}` : ""
    state.manualTranslate.notice =
      "已识别图片文字并填入原文区，AI 引擎仍在加载中，就绪后点击“立即翻译”即可"
    syncManualControlStates()
    updateManualResultBox()
    return
  }

  syncManualControlStates()
  await handleManualTranslate({ ocrElapsedMs })
}

async function handleManualTranslate({ ocrElapsedMs = null } = {}) {
  const text = (state.manualTranslate.sourceText || "").trim()
  if (!text || state.manualTranslate.isLoading || state.manualTranslate.ocrLoading)
    return

  const targetLang = effectiveManualTargetLang()
  const style = effectiveManualStyle()
  const reqId = `man-${++nextTranslateReqSeq}`
  activeManualReqId = reqId

  state.manualTranslate.isLoading = true
  state.manualTranslate.translatedText = ""
  state.manualTranslate.error = ""
  state.manualTranslate.notice = ""
  state.manualTranslate.elapsedText = ""
  syncManualControlStates()
  updateManualResultBox()

  const startedAt = performance.now()
  try {
    let resultText = ""
    let elapsedMs = 0
    if (window.go?.wailsui?.App?.TranslateStreamWithOptions) {
      const res = await TranslateStreamWithOptions(reqId, text, targetLang, style)
      resultText = (res?.result || "").trim()
      elapsedMs = Number(res?.elapsed_ms) || Math.round(performance.now() - startedAt)
    } else if (window.go?.wailsui?.App?.TranslateStream) {
      const res = await TranslateStream(reqId, text, targetLang)
      resultText = (res?.result || "").trim()
      elapsedMs = Number(res?.elapsed_ms) || Math.round(performance.now() - startedAt)
    } else if (window.go?.wailsui?.App?.Translate) {
      const res = await Translate(text)
      resultText = (res?.result || "").trim()
      elapsedMs = Number(res?.elapsed_ms) || Math.round(performance.now() - startedAt)
    } else {
      // Mock streaming for Vite local preview
      const mock = `好的设计让工具退居幕后，专注于创造价值。（模拟译文：${text}）`
      for (let i = 4; i <= mock.length; i += 4) {
        await new Promise((resolve) => setTimeout(resolve, 40))
        if (activeManualReqId !== reqId) return
        state.manualTranslate.translatedText = mock.slice(0, i)
        updateManualResultBox()
      }
      resultText = mock
      elapsedMs = Math.round(performance.now() - startedAt)
    }
    if (activeManualReqId !== reqId) return
    state.manualTranslate.translatedText = resultText.trim()
    const trLabel = formatDuration(elapsedMs)
    const ocrLabel =
      Number.isFinite(ocrElapsedMs) && ocrElapsedMs > 0
        ? formatDuration(ocrElapsedMs)
        : ""
    if (ocrLabel && trLabel) {
      state.manualTranslate.elapsedText = `OCR ${ocrLabel} · 翻译 ${trLabel}`
    } else if (trLabel) {
      state.manualTranslate.elapsedText = `耗时 ${trLabel}`
    }
  } catch (error) {
    if (activeManualReqId !== reqId) return
    state.manualTranslate.error = readableError(error)
  } finally {
    if (activeManualReqId === reqId) {
      activeManualReqId = ""
      state.manualTranslate.isLoading = false
      syncManualControlStates()
      updateManualResultBox()
    }
  }
}

function updateManualResultBox() {
  const box = document.querySelector("#manualResultBox")
  if (box) {
    box.innerHTML = renderResultBoxContent()
    createIcons({ icons, attrs: { "stroke-width": 1.8 } })
    document
      .querySelector("#manualRetryBtn")
      ?.addEventListener("click", () => handleManualTranslate())
  }

  const elapsedBadge = document.querySelector("#manualElapsed")
  if (elapsedBadge) {
    const label = state.manualTranslate.elapsedText || ""
    elapsedBadge.classList.toggle("hidden", !label)
    const textSpan = elapsedBadge.querySelector("span")
    if (textSpan) textSpan.textContent = label
  }

  const copyBtn = document.querySelector("#manualCopyBtn")
  if (copyBtn) {
    copyBtn.disabled = !state.manualTranslate.translatedText
    if (copyBtn.classList.contains("is-success")) {
      copyBtn.classList.remove("is-success")
      copyBtn.innerHTML = '<i data-lucide="clipboard"></i>'
      createIcons({ icons, attrs: { "stroke-width": 1.8 } })
    }
  }
}

function cloneGlossary(list) {
  if (!Array.isArray(list)) return []
  return list
    .filter((item) => item && typeof item.source === "string" && typeof item.target === "string")
    .map((item) => ({ source: item.source, target: item.target }))
}

function originLabel(origin) {
  if (origin === "selection") return "划词"
  if (origin === "ocr") return "OCR"
  if (origin === "watch") return "监控"
  return "工作台"
}

function formatHistoryTime(ts) {
  if (!ts) return ""
  const diff = Date.now() - Number(ts)
  if (diff < 60 * 1000) return "刚刚"
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`
  const d = new Date(Number(ts))
  const pad = (n) => String(n).padStart(2, "0")
  const now = new Date()
  if (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  ) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`
  }
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function renderHistoryViewHTML() {
  const { query, starredOnly } = state.historyView
  return `
    <div class="history-view">
      <div class="history-toolbar">
        <div class="history-search">
          <i data-lucide="search"></i>
          <input
            id="historySearchInput"
            type="search"
            placeholder="搜索原文或译文..."
            value="${escapeHtml(query || "")}"
            autocomplete="off"
          />
        </div>
        <div class="history-filter-tabs" role="tablist" aria-label="历史筛选">
          <button
            type="button"
            class="history-filter-btn ${!starredOnly ? "is-active" : ""}"
            data-starred-filter="all"
            role="tab"
            aria-selected="${!starredOnly ? "true" : "false"}"
          >全部</button>
          <button
            type="button"
            class="history-filter-btn ${starredOnly ? "is-active" : ""}"
            data-starred-filter="starred"
            role="tab"
            aria-selected="${starredOnly ? "true" : "false"}"
          >收藏</button>
        </div>
        <div class="history-clear-actions">
          <button class="card-action-btn" id="clearUnstarredBtn" type="button" title="仅保留收藏，清空其他记录">清空未收藏</button>
          <button class="card-action-btn danger-action" id="clearAllHistoryBtn" type="button" title="清空所有历史与收藏">清空全部</button>
        </div>
      </div>
      <div class="history-list" id="historyList">${renderHistoryListHTML()}</div>
    </div>
  `
}

function renderHistoryListHTML() {
  const { entries, loading, error, query, starredOnly } = state.historyView
  if (loading) {
    return `
      <div class="manual-placeholder">
        <span class="loading-spinner" aria-hidden="true"></span>
        <p>正在加载历史记录...</p>
      </div>
    `
  }
  if (error) {
    return `
      <div class="error-panel" role="alert">
        <span class="section-label">加载失败</span>
        <div class="result-text error-text">${escapeHtml(error)}</div>
      </div>
    `
  }
  if (!entries || entries.length === 0) {
    const emptyMsg = query
      ? "未找到匹配的翻译记录"
      : starredOnly
        ? "还没有收藏任何翻译记录"
        : "暂无翻译历史，完成翻译后会自动记录在此"
    return `
      <div class="manual-placeholder">
        <div class="placeholder-icon"><i data-lucide="history"></i></div>
        <p>${emptyMsg}</p>
      </div>
    `
  }
  return entries
    .map((item) => {
      const styleTag =
        item.style && item.style !== "default"
          ? `<span class="history-meta-tag">${escapeHtml(styleLabel(item.style))}</span>`
          : ""
      return `
        <article class="history-item" data-id="${escapeHtml(item.id)}">
          <div class="history-item-meta">
            <span class="history-meta-tag origin-tag">${escapeHtml(originLabel(item.origin))}</span>
            <span class="history-meta-tag">${escapeHtml(langLabel(item.target_lang))}</span>
            ${styleTag}
            <span class="history-time">${escapeHtml(formatHistoryTime(item.created_at))}</span>
            <div class="history-item-actions">
              <button
                class="icon-button history-star-btn ${item.starred ? "is-starred" : ""}"
                type="button"
                data-action="star"
                data-id="${escapeHtml(item.id)}"
                title="${item.starred ? "取消收藏" : "收藏"}"
                aria-label="${item.starred ? "取消收藏" : "收藏"}"
              ><i data-lucide="star"></i></button>
              <button
                class="icon-button history-tool-btn"
                type="button"
                data-action="copy"
                data-id="${escapeHtml(item.id)}"
                title="复制译文"
                aria-label="复制译文"
              ><i data-lucide="clipboard"></i></button>
              <button
                class="icon-button history-tool-btn danger-hover"
                type="button"
                data-action="delete"
                data-id="${escapeHtml(item.id)}"
                title="删除记录"
                aria-label="删除记录"
              ><i data-lucide="trash-2"></i></button>
            </div>
          </div>
          <div class="history-item-body" data-action="restore" data-id="${escapeHtml(item.id)}" title="点击回填到工作台">
            <div class="history-source">${escapeHtml(item.source || "")}</div>
            <div class="history-result">${escapeHtml(item.result || "")}</div>
          </div>
        </article>
      `
    })
    .join("")
}

async function loadHistoryEntries() {
  state.historyView.loading = true
  state.historyView.error = ""
  updateHistoryListDOM()

  try {
    if (window.go?.wailsui?.App?.ListHistory) {
      const list = await ListHistory(
        state.historyView.query || "",
        Boolean(state.historyView.starredOnly),
        200,
      )
      state.historyView.entries = Array.isArray(list) ? list : []
    } else {
      const mock = [
        {
          id: "mock-1",
          source: "PopTrans provides fast and offline translation.",
          result: "PopTrans 提供快速且完全离线的翻译服务。",
          target_lang: "zh",
          style: "technical",
          origin: "workbench",
          starred: true,
          created_at: Date.now() - 120000,
        },
        {
          id: "mock-2",
          source: "Privacy-first local inference",
          result: "隐私优先的本地推理",
          target_lang: "zh",
          style: "default",
          origin: "selection",
          starred: false,
          created_at: Date.now() - 600000,
        },
      ]
      const q = (state.historyView.query || "").trim().toLowerCase()
      state.historyView.entries = mock.filter((item) => {
        if (state.historyView.starredOnly && !item.starred) return false
        if (!q) return true
        return (
          item.source.toLowerCase().includes(q) ||
          item.result.toLowerCase().includes(q)
        )
      })
    }
  } catch (error) {
    state.historyView.error = readableError(error)
    state.historyView.entries = []
  } finally {
    state.historyView.loading = false
    updateHistoryListDOM()
  }
}

function updateHistoryListDOM() {
  const listEl = document.querySelector("#historyList")
  if (!listEl) return
  listEl.innerHTML = renderHistoryListHTML()
  createIcons({ icons, attrs: { "stroke-width": 1.8 } })
  listEl.querySelectorAll("[data-action]").forEach((el) => {
    el.addEventListener("click", async (event) => {
      const action = el.dataset.action
      const id = el.dataset.id
      if (!id) return
      const entry = state.historyView.entries.find((item) => item.id === id)
      if (!entry) return

      if (action === "restore") {
        state.manualTranslate = {
          ...emptyManualTranslateState(),
          sourceText: entry.source || "",
          translatedText: entry.result || "",
          targetLang: entry.target_lang || "",
          style: entry.style || "default",
        }
        state.active_tab = "translate"
        render()
        return
      }
      event.stopPropagation()
      if (action === "copy") {
        try {
          await navigator.clipboard.writeText(entry.result || "")
          el.classList.add("is-success")
          el.innerHTML = '<i data-lucide="check"></i>'
          createIcons({ icons, attrs: { "stroke-width": 1.8 } })
          setTimeout(() => {
            el.classList.remove("is-success")
            el.innerHTML = '<i data-lucide="clipboard"></i>'
            createIcons({ icons, attrs: { "stroke-width": 1.8 } })
          }, 1200)
        } catch {
          // ignore
        }
        return
      }
      if (action === "star") {
        try {
          if (window.go?.wailsui?.App?.ToggleHistoryStar) {
            entry.starred = Boolean(await ToggleHistoryStar(id))
          } else {
            entry.starred = !entry.starred
          }
          if (state.historyView.starredOnly && !entry.starred) {
            state.historyView.entries = state.historyView.entries.filter((i) => i.id !== id)
          }
          updateHistoryListDOM()
        } catch {
          // ignore
        }
        return
      }
      if (action === "delete") {
        try {
          if (window.go?.wailsui?.App?.DeleteHistory) {
            await DeleteHistory(id)
          }
          state.historyView.entries = state.historyView.entries.filter((i) => i.id !== id)
          updateHistoryListDOM()
        } catch {
          // ignore
        }
      }
    })
  })
}

let historySearchTimer = null
function bindHistoryViewEvents() {
  const searchInput = document.querySelector("#historySearchInput")
  searchInput?.addEventListener("input", () => {
    state.historyView.query = searchInput.value
    clearTimeout(historySearchTimer)
    historySearchTimer = setTimeout(() => loadHistoryEntries(), 160)
  })
  document.querySelectorAll(".history-filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextStarred = btn.dataset.starredFilter === "starred"
      if (state.historyView.starredOnly === nextStarred) return
      state.historyView.starredOnly = nextStarred
      document.querySelectorAll(".history-filter-btn").forEach((b) => {
        const active = b === btn
        b.classList.toggle("is-active", active)
        b.setAttribute("aria-selected", active ? "true" : "false")
      })
      loadHistoryEntries()
    })
  })
  document.querySelector("#clearUnstarredBtn")?.addEventListener("click", async () => {
    if (window.go?.wailsui?.App?.ClearHistory) {
      await ClearHistory(true)
    }
    loadHistoryEntries()
  })
  document.querySelector("#clearAllHistoryBtn")?.addEventListener("click", async () => {
    if (window.go?.wailsui?.App?.ClearHistory) {
      await ClearHistory(false)
    }
    loadHistoryEntries()
  })
  updateHistoryListDOM()
}

function renderGlossaryListHTML() {
  if (!settingsGlossaryDraft.length) {
    return `<p class="glossary-empty">暂未添加术语，添加后仅在原文命中时自动注入提示词。</p>`
  }
  return settingsGlossaryDraft
    .map(
      (item, idx) => `
      <div class="glossary-row">
        <span class="glossary-term">${escapeHtml(item.source)}</span>
        <span class="glossary-arrow">→</span>
        <span class="glossary-term glossary-target">${escapeHtml(item.target)}</span>
        <button class="icon-button glossary-remove-btn" type="button" data-glossary-remove="${idx}" title="移除术语" aria-label="移除术语">
          <i data-lucide="x"></i>
        </button>
      </div>
    `,
    )
    .join("")
}

function refreshGlossaryEditor() {
  const listEl = document.querySelector("#glossaryList")
  const countEl = document.querySelector("#glossaryCount")
  if (countEl) countEl.textContent = `${settingsGlossaryDraft.length} / ${MAX_GLOSSARY_ENTRIES}`
  if (!listEl) return
  listEl.innerHTML = renderGlossaryListHTML()
  createIcons({ icons, attrs: { "stroke-width": 1.8 } })
  listEl.querySelectorAll("[data-glossary-remove]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.glossaryRemove)
      if (Number.isInteger(idx) && idx >= 0 && idx < settingsGlossaryDraft.length) {
        settingsGlossaryDraft.splice(idx, 1)
        refreshGlossaryEditor()
      }
    })
  })
}

function renderSettingsViewHTML() {
  return `
    <div class="settings-content">
      <section class="settings-section" aria-labelledby="themeHeading">
        <div class="section-heading">
          <div class="section-icon"><i data-lucide="sun"></i></div>
          <div>
            <h2 id="themeHeading">外观</h2>
            <p>选择应用界面的显示主题</p>
          </div>
        </div>
        <div class="theme-options" role="radiogroup" aria-labelledby="themeHeading">
          ${themeOption("light", "sun", "浅色")}
          ${themeOption("dark", "moon", "深色")}
          ${themeOption("system", "monitor", "跟随系统")}
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" aria-labelledby="deviceHeading">
        <div class="section-heading">
          <div class="section-icon"><i data-lucide="zap"></i></div>
          <div>
            <h2 id="deviceHeading">推理硬件加速</h2>
            <p>选择翻译模型运行设备（保存后自动重启 AI 服务生效）</p>
          </div>
        </div>
        <div class="theme-options" role="radiogroup" aria-labelledby="deviceHeading">
          ${deviceOption("auto", "sparkles", "自动检测")}
          ${deviceOption("gpu", "zap", "GPU 显卡加速")}
          ${deviceOption("cpu", "cpu", "仅使用 CPU")}
        </div>
        ${renderCurrentDeviceBadge()}
        <div class="port-field source-sub-field">
          <label class="field-label" for="cpuThreads">线程</label>
          <input
            class="number-input"
            id="cpuThreads"
            type="number"
            inputmode="numeric"
            min="0"
            max="256"
            step="1"
            value="${Number.isInteger(Number(state.config.cpu_threads)) ? Math.max(0, Number(state.config.cpu_threads)) : 0}"
            aria-describedby="cpuThreadsHelp"
          />
          <p class="field-help" id="cpuThreadsHelp">CPU 推理线程数（0 表示自动检测核心数）</p>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" id="localModelSection" aria-labelledby="localModelHeading">
        <div class="section-heading">
          <div class="section-icon"><i data-lucide="box"></i></div>
          <div>
            <h2 id="localModelHeading">本地翻译模型</h2>
            <p>自动扫描 models/ 下的 .gguf 模型，保存后重启 AI 引擎生效</p>
          </div>
        </div>
        <div class="model-manager-row">
          <select id="activeModelSelect" class="lang-select settings-model-select" aria-label="选择本地模型">
            ${renderLocalModelOptionsHTML(state.config.active_model_path || "")}
          </select>
          <button id="refreshModelsBtn" class="model-action-btn" type="button" title="重新扫描 models/ 目录">
            <i data-lucide="refresh-cw"></i>
            <span>刷新</span>
          </button>
          <button id="openModelsDirBtn" class="model-action-btn" type="button" title="打开模型目录拖入新 .gguf">
            <i data-lucide="folder-open"></i>
            <span>目录</span>
          </button>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" id="modelDownloadSection" aria-labelledby="downloadHeading">
        <div class="section-heading">
          <div class="section-icon"><i data-lucide="download"></i></div>
          <div>
            <h2 id="downloadHeading">模型下载源</h2>
            <p>首次下载 Hy-MT3 模型时的下载通道</p>
          </div>
        </div>
        <div class="theme-options" role="radiogroup" aria-labelledby="downloadHeading">
          ${modelSourceOption("modelscope", "globe", "魔搭 ModelScope")}
          ${modelSourceOption("huggingface", "cloud", "HuggingFace")}
          ${modelSourceOption("custom", "link", "自定义镜像")}
        </div>
        <div class="source-field ${(state.config.model_download_source || "modelscope") === "custom" ? "" : "hidden"}" id="customSourceField">
          <label class="field-label" for="modelDownloadBaseUrl">镜像根地址或 .gguf 直链</label>
          <input
            class="text-input"
            id="modelDownloadBaseUrl"
            type="url"
            placeholder="https://hf-mirror.com 或完整 .gguf 链接"
            value="${escapeHtml(state.config.model_download_base_url || "")}"
          />
          <p class="field-help">支持 HF 镜像根地址或直接指向 .gguf 文件的 URL</p>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" aria-labelledby="keyboardHeading">
        <div class="section-heading">
          <div class="section-icon"><i data-lucide="keyboard"></i></div>
          <div>
            <h2 id="keyboardHeading">文本翻译</h2>
            <p>选中文字后按下快捷键</p>
          </div>
        </div>
        <label class="field-label" for="hotkeyDisplay">触发快捷键</label>
        <input class="hotkey-input" id="hotkeyDisplay" value="${escapeHtml(state.config.hotkey_display || "")}" readonly aria-describedby="hotkeyHelp" />
        <p class="field-help" id="hotkeyHelp">点击输入框，然后按下新的组合键</p>
        <div class="source-sub-field lang-setting-row">
          <label class="field-label" for="defaultTargetLang">默认目标语言</label>
          <select id="defaultTargetLang" class="lang-select settings-lang-select">
            ${renderLangOptions(state.config.target_lang || "")}
          </select>
        </div>
        <div class="source-sub-field lang-setting-row">
          <label class="field-label" for="defaultTranslationStyle">默认翻译风格</label>
          <select id="defaultTranslationStyle" class="lang-select settings-lang-select">
            ${renderStyleOptions(state.config.translation_style || "default")}
          </select>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" id="glossarySection" aria-labelledby="glossaryHeading">
        <div class="section-heading">
          <div class="section-icon"><i data-lucide="book-open"></i></div>
          <div class="section-heading-grow">
            <h2 id="glossaryHeading">自定义术语表</h2>
            <p>仅在原文命中对应词汇时动态注入（点击底部「保存」生效）</p>
          </div>
          <span class="glossary-count-badge" id="glossaryCount">${settingsGlossaryDraft.length} / ${MAX_GLOSSARY_ENTRIES}</span>
        </div>
        <div class="glossary-editor">
          <div class="glossary-add-row">
            <input id="glossarySourceInput" class="text-input glossary-input" type="text" placeholder="原文术语（如 PopTrans）" maxlength="120" />
            <span class="glossary-arrow">→</span>
            <input id="glossaryTargetInput" class="text-input glossary-input" type="text" placeholder="指定译文" maxlength="120" />
            <button id="addGlossaryBtn" class="secondary-button glossary-add-btn" type="button">
              <i data-lucide="plus"></i>
              <span>添加</span>
            </button>
          </div>
          <div class="glossary-list" id="glossaryList">${renderGlossaryListHTML()}</div>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" aria-labelledby="historySettingHeading">
        <div class="section-heading with-toggle">
          <div class="section-icon"><i data-lucide="history"></i></div>
          <div>
            <h2 id="historySettingHeading">翻译历史记录</h2>
            <p>自动在本地保存翻译记录（最多保留 500 条未收藏，收藏项永久保留）</p>
          </div>
          <label class="switch" title="翻译历史记录">
            <input id="historyEnabled" type="checkbox" ${state.config.history_enabled !== false ? "checked" : ""} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
            <span class="sr-only">翻译历史记录</span>
          </label>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" aria-labelledby="lineMergeHeading">
        <div class="section-heading with-toggle">
          <div class="section-icon"><i data-lucide="wrap-text"></i></div>
          <div>
            <h2 id="lineMergeHeading">PDF 智能去换行</h2>
            <p>划词或截图识别时自动合并段落硬换行并修复英文连字符断词</p>
          </div>
          <label class="switch" title="PDF 智能去换行">
            <input id="smartLineMerge" type="checkbox" ${state.config.smart_line_merge !== false ? "checked" : ""} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
            <span class="sr-only">PDF 智能去换行</span>
          </label>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" aria-labelledby="ocrHeading">
        <div class="section-heading with-toggle">
          <div class="section-icon"><i data-lucide="monitor-up"></i></div>
          <div>
            <h2 id="ocrHeading">截图翻译</h2>
            <p>框选屏幕区域并识别文字</p>
          </div>
          <label class="switch" title="启用截图翻译">
            <input id="ocrEnabled" type="checkbox" ${state.config.ocr_enabled ? "checked" : ""} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
            <span class="sr-only">启用截图翻译</span>
          </label>
        </div>
        <div id="ocrHotkeyField" class="ocr-field ${state.config.ocr_enabled ? "" : "is-disabled"}">
          <label class="field-label" for="ocrHotkeyDisplay">触发快捷键</label>
          <input class="hotkey-input" id="ocrHotkeyDisplay" value="${escapeHtml(state.config.ocr_hotkey_display || "")}" readonly ${state.config.ocr_enabled ? "" : "disabled"} />
        </div>
        <div id="watchHotkeyField" class="ocr-field source-sub-field ${state.config.ocr_enabled ? "" : "is-disabled"}">
          <label class="field-label" for="watchHotkeyDisplay">实时监控快捷键</label>
          <input class="hotkey-input" id="watchHotkeyDisplay" value="${escapeHtml(state.config.watch_hotkey_display || "Ctrl+Alt+W")}" readonly ${state.config.ocr_enabled ? "" : "disabled"} />
        </div>
        <div id="watchIntervalField" class="port-field ocr-field source-sub-field ${state.config.ocr_enabled ? "" : "is-disabled"}">
          <label class="field-label" for="watchIntervalMs">间隔</label>
          <input
            class="number-input"
            id="watchIntervalMs"
            type="number"
            inputmode="numeric"
            min="500"
            max="5000"
            step="100"
            ${state.config.ocr_enabled ? "" : "disabled"}
            value="${Number(state.config.watch_interval_ms) >= 500 ? Number(state.config.watch_interval_ms) : 1200}"
            aria-describedby="watchIntervalHelp"
          />
          <p class="field-help" id="watchIntervalHelp">检测间隔 500–5000 ms，画面无变化时自动跳过 OCR</p>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" aria-labelledby="loggingHeading">
        <div class="section-heading with-toggle">
          <div class="section-icon"><i data-lucide="file-text"></i></div>
          <div>
            <h2 id="loggingHeading">运行日志</h2>
            <p>仅在排查问题时记录应用运行信息</p>
          </div>
          <label class="switch" title="启用运行日志">
            <input id="loggingEnabled" type="checkbox" ${state.config.logging_enabled ? "checked" : ""} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
            <span class="sr-only">启用运行日志</span>
          </label>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" aria-labelledby="launchHeading">
        <div class="section-heading with-toggle">
          <div class="section-icon"><i data-lucide="power"></i></div>
          <div>
            <h2 id="launchHeading">开机启动</h2>
            <p>登录 Windows 后自动在后台启动</p>
          </div>
          <label class="switch" title="开机启动">
            <input id="launchAtLogin" type="checkbox" ${state.config.launch_at_login ? "checked" : ""} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
            <span class="sr-only">开机启动</span>
          </label>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" aria-labelledby="uiResidentHeading">
        <div class="section-heading with-toggle">
          <div class="section-icon"><i data-lucide="monitor"></i></div>
          <div>
            <h2 id="uiResidentHeading">界面常驻内存</h2>
            <p>关闭窗口后保留托盘与界面进程，再次唤醒零等待</p>
          </div>
          <label class="switch" title="界面常驻内存">
            <input
              id="uiResidentToggle"
              type="checkbox"
              data-last-minutes="${Number(state.config.ui_idle_minutes) > 0 ? Number(state.config.ui_idle_minutes) : 5}"
              ${(Number.isInteger(Number(state.config.ui_idle_minutes)) ? Number(state.config.ui_idle_minutes) : 5) === 0 ? "checked" : ""}
            />
            <span class="switch-track"><span class="switch-thumb"></span></span>
            <span class="sr-only">界面常驻内存</span>
          </label>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" aria-labelledby="aiIdleHeading">
        <div class="section-heading with-toggle">
          <div class="section-icon"><i data-lucide="cpu"></i></div>
          <div>
            <h2 id="aiIdleHeading">AI 引擎常驻内存</h2>
            <p>开启后模型常驻后台；关闭则按空闲时间自动回收</p>
          </div>
          <label class="switch" title="AI 引擎常驻内存">
            <input
              id="aiResidentToggle"
              type="checkbox"
              data-last-minutes="${Number(state.config.ai_idle_minutes) > 0 ? Number(state.config.ai_idle_minutes) : 15}"
              ${(Number.isInteger(Number(state.config.ai_idle_minutes)) ? Number(state.config.ai_idle_minutes) : 15) === 0 ? "checked" : ""}
            />
            <span class="switch-track"><span class="switch-thumb"></span></span>
            <span class="sr-only">AI 引擎常驻内存</span>
          </label>
        </div>
        <div id="aiIdleField" class="port-field ocr-field ${(Number.isInteger(Number(state.config.ai_idle_minutes)) ? Number(state.config.ai_idle_minutes) : 15) === 0 ? "is-disabled" : ""}">
          <label class="field-label" for="aiIdleMinutes">分钟</label>
          <input
            class="number-input"
            id="aiIdleMinutes"
            type="number"
            inputmode="numeric"
            min="0"
            step="1"
            ${(Number.isInteger(Number(state.config.ai_idle_minutes)) ? Number(state.config.ai_idle_minutes) : 15) === 0 ? "disabled" : ""}
            value="${Number.isInteger(Number(state.config.ai_idle_minutes)) ? Number(state.config.ai_idle_minutes) : 15}"
            aria-describedby="aiIdleHelp"
          />
          <p class="field-help" id="aiIdleHelp">关闭常驻后的自动休眠等待分钟数（0 等同常驻）</p>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" aria-labelledby="serverHeading">
        <div class="section-heading">
          <div class="section-icon"><i data-lucide="network"></i></div>
          <div>
            <h2 id="serverHeading">本地服务端口</h2>
            <p>修改后将自动重启本地 AI 服务</p>
          </div>
        </div>
        <div class="port-field">
          <label class="field-label" for="serverPort">端口</label>
          <input
            class="number-input"
            id="serverPort"
            type="number"
            inputmode="numeric"
            min="1024"
            max="65535"
            step="1"
            value="${Number(state.config.server_port) || 8989}"
            aria-describedby="serverPortHelp"
          />
          <p class="field-help" id="serverPortHelp">可用范围 1024-65535</p>
        </div>
      </section>

      <div class="section-rule"></div>

      <section class="settings-section" id="apiHubSection" aria-labelledby="apiHubHeading">
        <div class="section-heading">
          <div class="section-icon"><i data-lucide="plug"></i></div>
          <div>
            <h2 id="apiHubHeading">第三方工具接入 (OpenAI 兼容)</h2>
            <p>免费离线驱动沉浸式翻译 / PDFMathTranslate / Pot / Zotero</p>
          </div>
        </div>
        <div class="api-hub-card">
          <div class="api-hub-row">
            <span class="api-hub-label">Base URL</span>
            <code class="api-hub-value" id="apiHubBaseUrl">http://127.0.0.1:${Number(state.config.server_port) || 8989}/v1</code>
            <button class="icon-button api-hub-copy-btn" type="button" data-copy-target="#apiHubBaseUrl" title="复制 Base URL" aria-label="复制 Base URL"><i data-lucide="copy"></i></button>
          </div>
          <div class="api-hub-row">
            <span class="api-hub-label">Chat 接口</span>
            <code class="api-hub-value" id="apiHubEndpoint">http://127.0.0.1:${Number(state.config.server_port) || 8989}/v1/chat/completions</code>
            <button class="icon-button api-hub-copy-btn" type="button" data-copy-target="#apiHubEndpoint" title="复制 Chat 接口地址" aria-label="复制 Chat 接口地址"><i data-lucide="copy"></i></button>
          </div>
          <div class="api-hub-row">
            <span class="api-hub-label">Model ID</span>
            <code class="api-hub-value" id="apiHubModelId">${escapeHtml(activeModelDisplayId())}</code>
            <button class="icon-button api-hub-copy-btn" type="button" data-copy-target="#apiHubModelId" title="复制 Model ID" aria-label="复制 Model ID"><i data-lucide="copy"></i></button>
          </div>
          <div class="api-hub-row">
            <span class="api-hub-label">API Key</span>
            <code class="api-hub-value" id="apiHubKey">poptrans</code>
            <button class="icon-button api-hub-copy-btn" type="button" data-copy-target="#apiHubKey" title="复制 API Key" aria-label="复制 API Key"><i data-lucide="copy"></i></button>
          </div>
          <div class="api-hub-resident-tip ${(Number.isInteger(Number(state.config.ai_idle_minutes)) ? Number(state.config.ai_idle_minutes) : 15) === 0 ? "hidden" : ""}" id="apiHubResidentTip">
            <span>接入外部工具建议开启「AI 引擎常驻内存」，防止空闲休眠导致请求超时</span>
            <button class="api-hub-resident-btn" id="enableResidentQuickBtn" type="button">一键开启常驻</button>
          </div>
          <div class="api-hub-footer">
            <button class="model-action-btn" id="testApiBtn" type="button">
              <i data-lucide="zap"></i>
              <span>测试连接</span>
            </button>
            <span class="api-hub-test-status" id="apiTestStatus" aria-live="polite"></span>
          </div>
        </div>
      </section>
    </div>
  `
}

function renderSettingsFooterHTML() {
  return `
    <footer class="settings-footer">
      <span id="saveStatus" class="action-status" aria-live="polite">保存后立即应用设置</span>
      <div class="settings-footer-actions">
        <button id="cancelSettingsBtn" class="secondary-button" type="button">
          <span>返回</span>
        </button>
        <button id="saveBtn" class="primary-button" type="button">
          <span>保存</span>
        </button>
      </div>
    </footer>
  `
}

function bindSettingsViewEvents() {
  bindHotkeyInput(document.querySelector("#hotkeyDisplay"))
  bindHotkeyInput(document.querySelector("#ocrHotkeyDisplay"))
  bindHotkeyInput(document.querySelector("#watchHotkeyDisplay"))
  const glossarySrcInput = document.querySelector("#glossarySourceInput")
  const glossaryTgtInput = document.querySelector("#glossaryTargetInput")
  const addGlossaryEntry = () => {
    const src = (glossarySrcInput?.value || "").trim()
    const tgt = (glossaryTgtInput?.value || "").trim()
    const status = document.querySelector("#saveStatus")
    if (!src || !tgt) {
      if (status) showStatus(status, "请同时填写原文术语和指定译文", "error")
      return
    }
    if (settingsGlossaryDraft.length >= MAX_GLOSSARY_ENTRIES) {
      if (status) showStatus(status, `术语表最多支持 ${MAX_GLOSSARY_ENTRIES} 条`, "error")
      return
    }
    const existingIdx = settingsGlossaryDraft.findIndex(
      (item) => item.source.toLowerCase() === src.toLowerCase(),
    )
    if (existingIdx >= 0) {
      settingsGlossaryDraft[existingIdx] = { source: src, target: tgt }
    } else {
      settingsGlossaryDraft.push({ source: src, target: tgt })
    }
    if (glossarySrcInput) glossarySrcInput.value = ""
    if (glossaryTgtInput) glossaryTgtInput.value = ""
    glossarySrcInput?.focus()
    refreshGlossaryEditor()
    if (status) showStatus(status, "已添加到草稿，点击「保存」生效", "pending")
  }
  document.querySelector("#addGlossaryBtn")?.addEventListener("click", addGlossaryEntry)
  glossaryTgtInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault()
      addGlossaryEntry()
    }
  })
  refreshGlossaryEditor()
  document
    .querySelectorAll('input[name="theme"]')
    .forEach((input) => input.addEventListener("change", previewTheme))
  document
    .querySelector("#ocrEnabled")
    ?.addEventListener("change", toggleOcrField)
  const aiResidentToggle = document.querySelector("#aiResidentToggle")
  const aiIdleField = document.querySelector("#aiIdleField")
  const aiIdleInput = document.querySelector("#aiIdleMinutes")
  aiResidentToggle?.addEventListener("change", () => {
    const resident = Boolean(aiResidentToggle.checked)
    if (aiIdleField) aiIdleField.classList.toggle("is-disabled", resident)
    if (aiIdleInput) {
      if (resident) {
        const cur = Number(aiIdleInput.value)
        if (Number.isInteger(cur) && cur > 0) {
          aiResidentToggle.dataset.lastMinutes = String(cur)
        }
        aiIdleInput.value = "0"
        aiIdleInput.disabled = true
      } else {
        aiIdleInput.disabled = false
        aiIdleInput.value = aiResidentToggle.dataset.lastMinutes || "15"
      }
    }
  })
  aiIdleInput?.addEventListener("change", () => {
    const val = Number(aiIdleInput.value)
    if (Number.isInteger(val) && val > 0 && aiResidentToggle) {
      aiResidentToggle.dataset.lastMinutes = String(val)
    } else if (val === 0 && aiResidentToggle) {
      aiResidentToggle.checked = true
      aiIdleInput.disabled = true
      aiIdleField?.classList.add("is-disabled")
    }
  })
  document
    .querySelectorAll('input[name="model_download_source"]')
    .forEach((input) =>
      input.addEventListener("change", () => applyDownloadSourceChange(true)),
    )
  document
    .querySelector("#modelDownloadBaseUrl")
    ?.addEventListener("change", () => applyDownloadSourceChange(false))
  document.querySelector("#cancelSettingsBtn")?.addEventListener("click", () => {
    setHotkeyRecording(false)
    state.active_tab = "translate"
    render()
  })
  document.querySelector("#saveBtn")?.addEventListener("click", saveSettings)
  document.querySelector("#refreshModelsBtn")?.addEventListener("click", async () => {
    await loadLocalModels()
    const status = document.querySelector("#saveStatus")
    if (status) showStatus(status, "已刷新本地模型列表", "success")
  })
  document.querySelector("#openModelsDirBtn")?.addEventListener("click", () => {
    if (window.go?.wailsui?.App?.OpenModelsDir) {
      OpenModelsDir().catch(() => {})
    }
  })
  document.querySelector("#activeModelSelect")?.addEventListener("change", () => {
    syncApiHubValues()
  })
  document.querySelector("#serverPort")?.addEventListener("input", () => {
    syncApiHubValues()
  })
  aiResidentToggle?.addEventListener("change", () => {
    syncApiHubValues()
  })
  document.querySelector("#enableResidentQuickBtn")?.addEventListener("click", () => {
    if (aiResidentToggle) {
      aiResidentToggle.checked = true
      aiResidentToggle.dispatchEvent(new Event("change"))
    }
    const status = document.querySelector("#saveStatus")
    if (status) showStatus(status, "已切换为常驻内存，点击「保存」生效", "pending")
  })
  document.querySelectorAll(".api-hub-copy-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetSel = btn.dataset.copyTarget
      const targetEl = targetSel ? document.querySelector(targetSel) : null
      const text = targetEl?.textContent?.trim() || ""
      if (!text) return
      try {
        await navigator.clipboard.writeText(text)
        btn.classList.add("is-success")
        btn.innerHTML = '<i data-lucide="check"></i>'
        createIcons({ icons, attrs: { "stroke-width": 1.8 } })
        setTimeout(() => {
          btn.classList.remove("is-success")
          btn.innerHTML = '<i data-lucide="copy"></i>'
          createIcons({ icons, attrs: { "stroke-width": 1.8 } })
        }, 1200)
      } catch {
        // ignore
      }
    })
  })
  document.querySelector("#testApiBtn")?.addEventListener("click", async () => {
    const btn = document.querySelector("#testApiBtn")
    const statusEl = document.querySelector("#apiTestStatus")
    if (!statusEl) return
    if (btn) btn.disabled = true
    statusEl.className = "api-hub-test-status"
    statusEl.textContent = "正在检测 /health 与 /v1/models..."
    try {
      let res
      if (window.go?.wailsui?.App?.TestLocalAPI) {
        res = await TestLocalAPI()
      } else {
        await new Promise((resolve) => setTimeout(resolve, 260))
        res = {
          ok: true,
          latency_ms: 14,
          active_model: activeModelDisplayId(),
          models: [activeModelDisplayId()],
          device: "gpu",
        }
      }
      if (res?.ok) {
        const dev = String(res.device || "cpu").toUpperCase()
        statusEl.className = "api-hub-test-status is-ok"
        statusEl.textContent = `已连通 · ${res.latency_ms} ms · 模型 ${res.active_model} (${dev})`
      } else {
        statusEl.className = "api-hub-test-status is-error"
        statusEl.textContent = `连接失败：${res?.error || "服务未就绪"}`
      }
    } catch (error) {
      statusEl.className = "api-hub-test-status is-error"
      statusEl.textContent = `连接失败：${readableError(error)}`
    } finally {
      if (btn) btn.disabled = false
    }
  })
  syncApiHubValues()
  if (!localModels.length) {
    loadLocalModels()
  }
}

function isHttpUrl(raw) {
  return /^https?:\/\/[^/\s]+/i.test((raw || "").trim())
}

async function applyDownloadSourceChange(fromRadio) {
  const source =
    document.querySelector('input[name="model_download_source"]:checked')
      ?.value || "modelscope"
  const customField = document.querySelector("#customSourceField")
  const urlInput = document.querySelector("#modelDownloadBaseUrl")
  const status = document.querySelector("#saveStatus")
  if (customField) {
    customField.classList.toggle("hidden", source !== "custom")
  }

  const baseUrl = (urlInput?.value || "").trim().replace(/\/+$/, "")
  if (source === "custom" && !baseUrl) {
    if (fromRadio) {
      urlInput?.focus()
      if (status) showStatus(status, "请输入自定义镜像地址或 .gguf 直链", "pending")
    }
    return
  }
  if (source === "custom" && !isHttpUrl(baseUrl)) {
    if (status)
      showStatus(status, "自定义地址需要以 http:// 或 https:// 开头", "error")
    urlInput?.focus()
    return
  }

  const next = {
    ...state.config,
    model_download_source: source,
    model_download_base_url: baseUrl,
  }
  if (!window.go?.wailsui?.App) {
    state.config = next
    return
  }

  try {
    await SaveConfig(next)
    const synced = await State()
    state.config = synced.config || next
    if (synced.health) state.health = synced.health
    if (urlInput) {
      urlInput.value = state.config.model_download_base_url || ""
    }
    updateEngineIndicators()
    if (status) {
      showStatus(status, "下载源已切换，如模型未完成将自动重试", "success")
    }
  } catch (error) {
    if (status) showStatus(status, `切换下载源失败: ${readableError(error)}`, "error")
  }
}

function setHotkeyRecording(recording) {
  try {
    if (window.go?.wailsui?.App?.SetHotkeyRecording) {
      SetHotkeyRecording(recording).catch(() => {})
    }
  } catch {
    // ignore
  }
}

function radioCardOption(name, selectedValue, value, icon, label) {
  const selected = selectedValue === value
  return `
    <label class="theme-option">
      <input type="radio" name="${name}" value="${value}" ${selected ? "checked" : ""} />
      <span class="theme-option-content">
        <i data-lucide="${icon}"></i>
        <span>${label}</span>
      </span>
    </label>
  `
}

function themeOption(value, icon, label) {
  return radioCardOption("theme", state.config.theme || "system", value, icon, label)
}

function deviceOption(value, icon, label) {
  return radioCardOption(
    "acceleration_device",
    state.config.acceleration_device || "auto",
    value,
    icon,
    label,
  )
}

function modelSourceOption(value, icon, label) {
  return radioCardOption(
    "model_download_source",
    state.config.model_download_source || "modelscope",
    value,
    icon,
    label,
  )
}

function renderCurrentDeviceBadge() {
  const info = state.health?.device_info
  if (!info) return ""
  const actual = String(info.actual || "cpu")
  const isGpu = actual.toLowerCase().includes("gpu")
  const threads = Number(info.threads) > 0 ? ` · ${Number(info.threads)} 线程` : ""
  const label = `${isGpu ? "当前已生效：显卡 (GPU) 加速" : "当前运行模式：纯 CPU 推理"}${threads}`
  return `
    <div class="device-status-badge ${isGpu ? "is-gpu" : "is-cpu"}">
      <i data-lucide="${isGpu ? "zap" : "cpu"}"></i>
      <span>${label}</span>
    </div>
  `
}

function previewTheme(event) {
  applyTheme(event.currentTarget.value)
}

function applyTheme(theme = "system") {
  const selected = ["light", "dark", "system"].includes(theme)
    ? theme
    : "system"
  activeTheme = selected
  const resolved =
    selected === "system" ? (systemTheme.matches ? "dark" : "light") : selected

  document.documentElement.dataset.theme = resolved
  document.documentElement.style.colorScheme = resolved

  try {
    localStorage.setItem("poptrans_theme", selected)
  } catch {
    // ignore
  }

  if (!window.runtime) return
  if (selected === "light") WindowSetLightTheme()
  else if (selected === "dark") WindowSetDarkTheme()
  else WindowSetSystemDefaultTheme()
}

function bindHotkeyInput(input) {
  if (!input) return
  input.addEventListener("focus", () => {
    setHotkeyRecording(true)
    input.dataset.previous = input.value
    input.value = "请按下组合键"
    input.classList.add("is-recording")
  })

  input.addEventListener("blur", () => {
    setHotkeyRecording(false)
    if (input.classList.contains("is-recording"))
      input.value = input.dataset.previous || ""
    input.classList.remove("is-recording")
  })

  input.addEventListener("keydown", (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (event.key === "Escape") {
      input.value = input.dataset.previous || ""
      input.blur()
      return
    }
    if (["Control", "Alt", "Shift", "Meta"].includes(event.key)) return

    const parts = []
    if (event.ctrlKey) parts.push("Ctrl")
    if (event.altKey) parts.push("Alt")
    if (event.shiftKey) parts.push("Shift")
    if (event.metaKey) parts.push("Win")
    const key = normalizeKey(event.key)
    if (!parts.length || !key) return
    parts.push(key)
    input.value = parts.join("+")
    input.dataset.previous = input.value
    input.classList.remove("is-recording")
    input.blur()
  })
}

function toggleOcrField(event) {
  const enabled = event.currentTarget.checked
  const field = document.querySelector("#ocrHotkeyField")
  const input = document.querySelector("#ocrHotkeyDisplay")
  const watchField = document.querySelector("#watchHotkeyField")
  const watchInput = document.querySelector("#watchHotkeyDisplay")
  const watchIntervalField = document.querySelector("#watchIntervalField")
  const watchIntervalInput = document.querySelector("#watchIntervalMs")
  field?.classList.toggle("is-disabled", !enabled)
  if (input) input.disabled = !enabled
  watchField?.classList.toggle("is-disabled", !enabled)
  if (watchInput) watchInput.disabled = !enabled
  watchIntervalField?.classList.toggle("is-disabled", !enabled)
  if (watchIntervalInput) watchIntervalInput.disabled = !enabled
}

async function saveSettings() {
  const status = document.querySelector("#saveStatus")
  const button = document.querySelector("#saveBtn")
  const hotkeyDisplay =
    document.querySelector("#hotkeyDisplay")?.value.trim() || ""
  const ocrHotkeyDisplay =
    document.querySelector("#ocrHotkeyDisplay")?.value.trim() || ""
  const watchHotkeyDisplay =
    document.querySelector("#watchHotkeyDisplay")?.value.trim() || ""
  const watchIntervalMs = Number(document.querySelector("#watchIntervalMs")?.value)
  const serverPort = Number(document.querySelector("#serverPort")?.value)
  const cpuThreads = Number(document.querySelector("#cpuThreads")?.value)
  const uiResidentToggle = document.querySelector("#uiResidentToggle")
  const aiResident = Boolean(document.querySelector("#aiResidentToggle")?.checked)
  const aiIdleMinutes = aiResident
    ? 0
    : Number(document.querySelector("#aiIdleMinutes")?.value)
  const uiIdleMinutes = uiResidentToggle?.checked
    ? 0
    : Number(uiResidentToggle?.dataset.lastMinutes) > 0
      ? Number(uiResidentToggle.dataset.lastMinutes)
      : 5
  const modelDownloadSource =
    document.querySelector('input[name="model_download_source"]:checked')
      ?.value || "modelscope"
  const modelDownloadBaseUrl = (
    document.querySelector("#modelDownloadBaseUrl")?.value || ""
  )
    .trim()
    .replace(/\/+$/, "")

  if (
    !isValidHotkey(hotkeyDisplay) ||
    !isValidHotkey(ocrHotkeyDisplay) ||
    !isValidHotkey(watchHotkeyDisplay)
  ) {
    if (status) showStatus(status, "快捷键需要包含修饰键和普通按键", "error")
    return
  }
  if (
    !Number.isInteger(watchIntervalMs) ||
    watchIntervalMs < 500 ||
    watchIntervalMs > 5000
  ) {
    if (status)
      showStatus(status, "实时监控间隔必须是 500 到 5000 之间的整数 (ms)", "error")
    document.querySelector("#watchIntervalMs")?.focus()
    return
  }
  if (modelDownloadSource === "custom" && !isHttpUrl(modelDownloadBaseUrl)) {
    if (status)
      showStatus(status, "自定义下载地址需要以 http:// 或 https:// 开头", "error")
    document.querySelector("#modelDownloadBaseUrl")?.focus()
    return
  }
  if (
    !Number.isInteger(serverPort) ||
    serverPort < 1024 ||
    serverPort > 65535
  ) {
    if (status)
      showStatus(status, "端口必须是 1024 到 65535 之间的整数", "error")
    document.querySelector("#serverPort")?.focus()
    return
  }
  if (
    !Number.isInteger(cpuThreads) ||
    cpuThreads < 0 ||
    cpuThreads > 256
  ) {
    if (status)
      showStatus(status, "CPU 线程数必须是 0 到 256 之间的整数", "error")
    document.querySelector("#cpuThreads")?.focus()
    return
  }
  if (!Number.isInteger(aiIdleMinutes) || aiIdleMinutes < 0) {
    if (status)
      showStatus(status, "AI 空闲时间必须是大于等于 0 的整数", "error")
    document.querySelector("#aiIdleMinutes")?.focus()
    return
  }

  const next = {
    ...state.config,
    hotkey: displayHotkeyToExpr(hotkeyDisplay),
    hotkey_display: normalizeDisplay(hotkeyDisplay),
    ocr_enabled: Boolean(document.querySelector("#ocrEnabled")?.checked),
    ocr_hotkey: displayHotkeyToExpr(ocrHotkeyDisplay),
    ocr_hotkey_display: normalizeDisplay(ocrHotkeyDisplay),
    watch_hotkey: displayHotkeyToExpr(watchHotkeyDisplay),
    watch_hotkey_display: normalizeDisplay(watchHotkeyDisplay),
    watch_interval_ms: watchIntervalMs,
    logging_enabled: Boolean(
      document.querySelector("#loggingEnabled")?.checked,
    ),
    launch_at_login: Boolean(
      document.querySelector("#launchAtLogin")?.checked,
    ),
    target_lang: document.querySelector("#defaultTargetLang")?.value || "",
    translation_style:
      document.querySelector("#defaultTranslationStyle")?.value || "default",
    glossary: cloneGlossary(settingsGlossaryDraft),
    history_enabled: Boolean(
      document.querySelector("#historyEnabled")?.checked,
    ),
    smart_line_merge: Boolean(
      document.querySelector("#smartLineMerge")?.checked,
    ),
    server_port: serverPort,
    cpu_threads: cpuThreads,
    ui_idle_minutes: uiIdleMinutes,
    ai_idle_minutes: aiIdleMinutes,
    acceleration_device:
      document.querySelector('input[name="acceleration_device"]:checked')?.value || "auto",
    theme:
      document.querySelector('input[name="theme"]:checked')?.value || "system",
    model_download_source: modelDownloadSource,
    model_download_base_url: modelDownloadBaseUrl,
    active_model_path: document.querySelector("#activeModelSelect")?.value || "",
  }

  if (button) button.disabled = true
  if (status) showStatus(status, "正在保存...", "pending")
  try {
    await SaveConfig(next)
    const synced = await State()
    state.config = synced.config || next
    if (synced.health) state.health = synced.health
    updateEngineIndicators()
    if (status) {
      showStatus(status, "设置已保存", "success")
      setTimeout(() => {
        if (status.textContent === "设置已保存") {
          showStatus(status, "保存后立即应用设置", "")
        }
      }, 2500)
    }
  } catch (error) {
    if (status) showStatus(status, readableError(error), "error")
  } finally {
    if (button) button.disabled = false
  }
}

function parseProgress(status) {
  if (!status) return null
  const match = status.match(/(\d+(?:\.\d+)?)%/)
  if (match) {
    const val = parseFloat(match[1])
    if (!isNaN(val) && val >= 0 && val <= 100) return val
  }
  return null
}

function isDownloadingModel(status) {
  if (!status || typeof status !== "string") return false
  if (status.includes("下载完成")) return false
  return (
    status.includes("下载") ||
    status.includes("官网") ||
    parseProgress(status) !== null
  )
}

function renderStartup() {
  const isMain =
    (state.mode === "settings" || state.mode === "translate") &&
    state.settings_open
  if (window.runtime?.WindowSetSize) {
    if (isMain) {
      if (!mainWindowSized) {
        WindowSetSize(458, 640)
        if (window.runtime?.WindowCenter) WindowCenter()
        mainWindowSized = true
      }
    } else if (!startupWindowSized) {
      WindowSetSize(360, 220)
      if (window.runtime?.WindowCenter) WindowCenter()
      startupWindowSized = true
    }
  }
  const status = state.startup_status || "正在加载翻译模型..."
  const error = state.startup_error
  const progress = parseProgress(status)
  const isDownloading = isDownloadingModel(status)

  app.innerHTML = `
    <main class="startup-shell" role="status" aria-live="polite">
      <header class="startup-header" style="--wails-draggable: drag;">
        <div class="startup-brand">
          <div class="brand-mark" aria-hidden="true"><i data-lucide="languages"></i></div>
          <span class="startup-title">${isDownloading ? "PopTrans · 模型准备" : "PopTrans · 正在启动"}</span>
        </div>
        <button class="startup-close-btn" id="startupDismissBtn" type="button" title="${isDownloading ? "最小化到托盘后台下载" : "最小化到托盘"}" aria-label="${isDownloading ? "最小化到托盘后台下载" : "最小化到托盘"}">
          <i data-lucide="x"></i>
        </button>
      </header>
      <div class="startup-body">
        <p class="startup-status">${escapeHtml(status)}</p>
        ${error ? `<p class="startup-error">${escapeHtml(error)}</p>` : ""}
        <div class="startup-progress" aria-hidden="true">
          <span ${progress !== null ? `style="width: ${progress}%; animation: none;"` : ""}></span>
        </div>
        ${
          isDownloading
            ? `
        <div class="startup-actions">
          <button class="startup-bg-btn" id="startupBgBtn" type="button" title="转入后台静默下载">
            <i data-lucide="sparkles"></i>
            <span>转入后台静默下载</span>
          </button>
          <p class="startup-hint">首次启动需下载模型，可隐藏窗口后台运行</p>
        </div>
        `
            : ""
        }
      </div>
    </main>
  `

  document
    .querySelector("#startupDismissBtn")
    ?.addEventListener("click", dismissStartup)
  document
    .querySelector("#startupBgBtn")
    ?.addEventListener("click", dismissStartup)
  createIcons({ icons, attrs: { "stroke-width": 1.8 } })
}

function dismissStartup() {
  startupDismissed = true
  windowShown = false
  windowShowPending = false
  try {
    if (window.go?.wailsui?.App?.HideWindow) {
      HideWindow()
      return
    }
  } catch {
    // fall through
  }
  try {
    window.close()
  } catch {
    // ignore
  }
}

async function refreshHealth() {
  if (!window.go?.wailsui?.App) return
  try {
    const next = await State()
    state.health = next.health || {}
    state.startup_status = next.startup_status ?? ""
    state.startup_error = next.startup_error ?? ""
    updateEngineIndicators()
  } catch {
    // The next interval retries
  }
}

async function copyResult(
  text,
  statusSelector = "#copyStatus",
  btnSelector = "#copyBtn",
  defaultTitle = "复制译文",
) {
  const status = document.querySelector(statusSelector)
  const button = document.querySelector(btnSelector)
  try {
    await navigator.clipboard.writeText(text || "")
    if (status) {
      status.textContent = "已复制"
      status.className = "result-copy-status success"
    }
    if (button) {
      button.innerHTML = '<i data-lucide="check"></i>'
      button.classList.add("is-success")
      button.title = "已复制"
      createIcons({ icons, attrs: { "stroke-width": 1.8 } })
      setTimeout(() => {
        if (button.classList.contains("is-success")) {
          button.classList.remove("is-success")
          button.innerHTML = '<i data-lucide="clipboard"></i>'
          button.title = defaultTitle
          createIcons({ icons, attrs: { "stroke-width": 1.8 } })
        }
        if (status) {
          status.textContent = ""
          status.className = "result-copy-status"
        }
      }, 1800)
    }
  } catch {
    if (status) {
      status.textContent = "复制失败"
      status.className = "result-copy-status error"
    }
  }
}

function closeWindow() {
  if (state.startup_loading) {
    startupDismissed = true
  }
  activeResultReqId = ""
  activeManualReqId = ""
  state.pinned = false
  resultShowTimestamp = 0
  windowShown = false
  windowShowPending = false
  lastResultHeight = 0
  resultSignature = ""
  state.manualTranslate = emptyManualTranslateState()
  if (document.querySelector(".result-shell")) {
    app.innerHTML = ""
  }
  try {
    if (window.go?.wailsui?.App?.HideWindow) {
      HideWindow()
      return
    }
  } catch {
    // fall through
  }
  try {
    window.close()
  } catch {
    // ignore
  }
}

function handleWindowKeydown(event) {
  if (event.key === "Escape" && !event.repeat) {
    if (state.startup_loading) {
      event.preventDefault()
      dismissStartup()
      return
    }
    if (state.mode === "result") {
      event.preventDefault()
      closeWindow()
      return
    }
  }
}

function fitResultWindow() {
  if (!window.runtime?.WindowSetSize) return

  const header = document.querySelector(".result-header")
  const watchBar = document.querySelector("#watchBar")
  const watchBarHeight =
    watchBar && !watchBar.classList.contains("hidden")
      ? watchBar.offsetHeight
      : 0
  const content = document.querySelector(".result-content")
  const shell = document.querySelector(".result-shell")
  if (!header || !content || !shell) return

  const contentStyle = getComputedStyle(content)
  const contentPadding =
    parseFloat(contentStyle.paddingTop) + parseFloat(contentStyle.paddingBottom)
  const shellStyle = getComputedStyle(shell)
  const shellSpacing =
    parseFloat(shellStyle.marginTop) +
    parseFloat(shellStyle.marginBottom) +
    parseFloat(shellStyle.borderTopWidth) +
    parseFloat(shellStyle.borderBottomWidth)
  const childrenHeight = Array.from(content.children).reduce((total, child) => {
    const style = getComputedStyle(child)
    return (
      total +
      child.scrollHeight +
      parseFloat(style.marginTop) +
      parseFloat(style.marginBottom)
    )
  }, 0)
  const contentHeight = Math.max(
    180,
    Math.min(
      440,
      Math.ceil(
        shellSpacing +
          header.offsetHeight +
          watchBarHeight +
          contentPadding +
          childrenHeight +
          2,
      ),
    ),
  )

  if (Math.abs(contentHeight - lastResultHeight) < 2) return
  lastResultHeight = contentHeight
  WindowSetSize(425, contentHeight)
}

function showStatus(node, message, type) {
  node.textContent = message
  node.className = `action-status ${type}`
}

function isValidHotkey(value) {
  const parts = value
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
  return (
    parts.length >= 2 &&
    parts.slice(0, -1).some((part) => /^(ctrl|alt|shift|win)$/i.test(part))
  )
}

function displayHotkeyToExpr(value) {
  return normalizeDisplay(value)
    .split("+")
    .map((part) => {
      const p = part.toLowerCase()
      if (p === "ctrl") return "<ctrl>"
      if (p === "alt") return "<alt>"
      if (p === "shift") return "<shift>"
      if (p === "win") return "<cmd>"
      return p
    })
    .join("+")
}

function normalizeDisplay(value) {
  return value
    .split("+")
    .map((part) => {
      const p = part.trim().toLowerCase()
      if (p === "ctrl" || p === "control") return "Ctrl"
      if (p === "alt") return "Alt"
      if (p === "shift") return "Shift"
      if (p === "win" || p === "cmd" || p === "meta") return "Win"
      return p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)
    })
    .join("+")
}

function normalizeKey(key) {
  if (key === " ") return "Space"
  if (key === "+") return "Plus"
  return key.length === 1
    ? key.toUpperCase()
    : key[0].toUpperCase() + key.slice(1)
}

function readableError(error) {
  return String(error?.message || error || "未知错误").replace(/^Error:\s*/, "")
}

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[char],
  )
}

window.addEventListener("dragover", (event) => {
  event.preventDefault()
})
window.addEventListener("drop", (event) => {
  if (!event.target?.closest?.("#sourceCard")) {
    event.preventDefault()
  }
})
window.addEventListener("keydown", handleWindowKeydown)
systemTheme.addEventListener("change", () => {
  if (activeTheme === "system") applyTheme("system")
})
bindStateEvents()
loadState()
