package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	DefaultServerPort      = 8989
	MinServerPort          = 1024
	MaxServerPort          = 65535
	DefaultUIIdleMinutes   = 5
	DefaultAIIdleMinutes   = 15
	DefaultWatchIntervalMS = 1200
	MinWatchIntervalMS     = 500
	MaxWatchIntervalMS     = 5000
	MaxCpuThreads          = 256
	MaxGlossaryEntries     = 200
	MaxGlossaryFieldLen    = 120
	ModelSourceModelScope  = "modelscope"
	ModelSourceHuggingFace = "huggingface"
	ModelSourceCustom      = "custom"
	DefaultModelDirName    = "Hy-MT3-1.8B-GGUF"
	DefaultModelFilename   = "Hy-MT3-1.8B-Q4_K_M.gguf"
)

// GlossaryEntry defines a user-supplied source -> target terminology mapping.
type GlossaryEntry struct {
	Source string `json:"source"`
	Target string `json:"target"`
}

type Config struct {
	Hotkey           string `json:"hotkey"`
	HotkeyDisplay    string `json:"hotkey_display"`
	OcrEnabled         bool   `json:"ocr_enabled"`
	OcrHotkey          string `json:"ocr_hotkey"`
	OcrHotkeyDisplay   string `json:"ocr_hotkey_display"`
	WatchHotkey        string `json:"watch_hotkey"`
	WatchHotkeyDisplay string `json:"watch_hotkey_display"`
	WatchIntervalMS    int    `json:"watch_interval_ms"`
	LoggingEnabled     bool   `json:"logging_enabled"`
	ServerPort       int    `json:"server_port"`
	Theme            string `json:"theme"`
	// AccelerationDevice: "auto" | "gpu" | "cpu"
	AccelerationDevice string `json:"acceleration_device"`
	// CpuThreads limits llama.cpp worker threads; 0 lets backend auto-detect.
	CpuThreads int `json:"cpu_threads"`
	// UIIdleMinutes is how long the UI process stays alive after the window is hidden.
	// 0 means never auto-exit. Missing values fall back to DefaultUIIdleMinutes.
	UIIdleMinutes int `json:"ui_idle_minutes"`
	// AIIdleMinutes is how long the AI backend stays alive after its last request.
	// 0 means never auto-exit. Missing values fall back to DefaultAIIdleMinutes.
	AIIdleMinutes int `json:"ai_idle_minutes"`
	// LaunchAtLogin enables starting the app automatically when the user logs in.
	// The host process writes its own executable path to the HKCU Run key.
	LaunchAtLogin bool `json:"launch_at_login"`
	// TargetLang specifies the default target language code ("" = auto ZH<->EN).
	TargetLang string `json:"target_lang"`
	// TranslationStyle selects prompt tone: "default" | "academic" | "technical" | "concise".
	TranslationStyle string `json:"translation_style"`
	// Glossary holds custom terminology pairs injected dynamically when matched.
	Glossary []GlossaryEntry `json:"glossary,omitempty"`
	// HistoryEnabled controls whether completed translations are written to history.json.
	HistoryEnabled bool `json:"history_enabled"`
	// SmartLineMerge merges PDF/OCR hard line breaks before translating.
	SmartLineMerge bool `json:"smart_line_merge"`
	// ModelDownloadSource selects where the translation model is downloaded from:
	// "modelscope" (default), "huggingface", or "custom".
	ModelDownloadSource string `json:"model_download_source"`
	// ModelDownloadBaseURL specifies the mirror root or direct .gguf URL when
	// ModelDownloadSource is "custom".
	ModelDownloadBaseURL string `json:"model_download_base_url"`
	// ActiveModelPath selects a custom .gguf file relative to models/ ("" = default Hy-MT3-1.8B).
	ActiveModelPath string `json:"active_model_path,omitempty"`
}

// SupportedTargetLangs lists all 38 target language codes supported by Hy-MT3-1.8B.
var SupportedTargetLangs = map[string]struct{}{
	"zh": {}, "en": {}, "vi": {}, "ja": {}, "tr": {}, "ko": {}, "th": {}, "it": {},
	"id": {}, "ms": {}, "tl": {}, "hi": {}, "zh-hant": {}, "fr": {}, "es": {}, "de": {},
	"pt": {}, "ru": {}, "ar": {}, "pl": {}, "cs": {}, "nl": {}, "km": {}, "my": {},
	"fa": {}, "gu": {}, "ur": {}, "te": {}, "mr": {}, "he": {}, "bn": {}, "ta": {},
	"uk": {}, "bo": {}, "kk": {}, "mn": {}, "ug": {}, "yue": {},
}

// NormalizeTargetLang normalizes a target language code. Empty, "auto", or
// unsupported values return "" (automatic ZH<->EN detection).
func NormalizeTargetLang(raw string) string {
	normalized := strings.ReplaceAll(strings.ToLower(strings.TrimSpace(raw)), "_", "-")
	if normalized == "" || normalized == "auto" {
		return ""
	}
	if _, ok := SupportedTargetLangs[normalized]; ok {
		return normalized
	}
	return ""
}

var Default = Config{
	Hotkey:               "<ctrl>+<alt>+q",
	HotkeyDisplay:        "Ctrl+Alt+Q",
	OcrEnabled:           false,
	OcrHotkey:            "<ctrl>+<alt>+e",
	OcrHotkeyDisplay:     "Ctrl+Alt+E",
	WatchHotkey:          "<ctrl>+<alt>+w",
	WatchHotkeyDisplay:   "Ctrl+Alt+W",
	WatchIntervalMS:      DefaultWatchIntervalMS,
	LoggingEnabled:       false,
	ServerPort:           DefaultServerPort,
	Theme:                "system",
	AccelerationDevice:   "auto",
	CpuThreads:           0,
	UIIdleMinutes:        DefaultUIIdleMinutes,
	AIIdleMinutes:        DefaultAIIdleMinutes,
	LaunchAtLogin:        false,
	TargetLang:           "",
	TranslationStyle:     "default",
	HistoryEnabled:       true,
	SmartLineMerge:       true,
	ModelDownloadSource:  ModelSourceModelScope,
	ModelDownloadBaseURL: "",
	ActiveModelPath:      "",
}

// NormalizeTranslationStyle normalizes a translation style key to one of
// "default", "academic", "technical", or "concise".
func NormalizeTranslationStyle(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "academic":
		return "academic"
	case "technical":
		return "technical"
	case "concise":
		return "concise"
	default:
		return "default"
	}
}

// NormalizeGlossary trims, deduplicates, truncates, and caps glossary entries.
func NormalizeGlossary(entries []GlossaryEntry) []GlossaryEntry {
	if len(entries) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(entries))
	out := make([]GlossaryEntry, 0, len(entries))
	for _, item := range entries {
		src := truncateRunes(strings.TrimSpace(item.Source), MaxGlossaryFieldLen)
		tgt := truncateRunes(strings.TrimSpace(item.Target), MaxGlossaryFieldLen)
		if src == "" || tgt == "" {
			continue
		}
		key := strings.ToLower(src)
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, GlossaryEntry{Source: src, Target: tgt})
		if len(out) >= MaxGlossaryEntries {
			break
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func truncateRunes(s string, max int) string {
	runes := []rune(s)
	if len(runes) <= max {
		return s
	}
	return string(runes[:max])
}

func ResolveBaseDir() string {
	exePath, exeErr := os.Executable()
	if exeErr == nil {
		exeDir := filepath.Dir(exePath)
		if isPackagedRoot(exeDir) {
			return exeDir
		}
	}

	if cwd, err := os.Getwd(); err == nil {
		if dir := findProjectRoot(cwd); dir != "" {
			return dir
		}
	}

	if exeErr != nil {
		return "."
	}

	exeDir := filepath.Dir(exePath)
	if dir := findProjectRoot(exeDir); dir != "" {
		return dir
	}
	return exeDir
}

func Load(baseDir string) (Config, error) {
	cfg := Default
	path := filepath.Join(baseDir, "settings.json")

	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return cfg, nil
	}
	if err != nil {
		return cfg, err
	}

	rawKeys := map[string]json.RawMessage{}
	_ = json.Unmarshal(data, &rawKeys)

	if err := json.Unmarshal(data, &cfg); err != nil {
		return Default, err
	}

	mergeLoadedDefaults(&cfg, rawKeys)
	return cfg, nil
}

func Save(baseDir string, cfg Config) error {
	mergeDefaults(&cfg)
	if err := ValidateServerPort(cfg.ServerPort); err != nil {
		return err
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(baseDir, "settings.json"), data, 0o644)
}

func BackendURL(port int) string {
	if ValidateServerPort(port) != nil {
		port = DefaultServerPort
	}
	return fmt.Sprintf("http://127.0.0.1:%d", port)
}

func ValidateServerPort(port int) error {
	if port < MinServerPort || port > MaxServerPort {
		return fmt.Errorf("server port must be between %d and %d", MinServerPort, MaxServerPort)
	}
	return nil
}

func mergeDefaults(cfg *Config) {
	if cfg.Hotkey == "" {
		cfg.Hotkey = Default.Hotkey
	}
	if cfg.HotkeyDisplay == "" {
		cfg.HotkeyDisplay = Default.HotkeyDisplay
	}
	if cfg.OcrHotkey == "" {
		cfg.OcrHotkey = Default.OcrHotkey
	}
	if cfg.OcrHotkeyDisplay == "" {
		cfg.OcrHotkeyDisplay = Default.OcrHotkeyDisplay
	}
	if cfg.WatchHotkey == "" {
		cfg.WatchHotkey = Default.WatchHotkey
	}
	if cfg.WatchHotkeyDisplay == "" {
		cfg.WatchHotkeyDisplay = Default.WatchHotkeyDisplay
	}
	cfg.WatchIntervalMS = ClampWatchIntervalMS(cfg.WatchIntervalMS)
	if cfg.ServerPort == 0 {
		cfg.ServerPort = Default.ServerPort
	}
	if cfg.Theme != "light" && cfg.Theme != "dark" && cfg.Theme != "system" {
		cfg.Theme = Default.Theme
	}
	if cfg.AccelerationDevice != "auto" && cfg.AccelerationDevice != "gpu" && cfg.AccelerationDevice != "cpu" {
		cfg.AccelerationDevice = Default.AccelerationDevice
	}
	if cfg.UIIdleMinutes < 0 {
		cfg.UIIdleMinutes = Default.UIIdleMinutes
	}
	if cfg.AIIdleMinutes < 0 {
		cfg.AIIdleMinutes = Default.AIIdleMinutes
	}
	cfg.CpuThreads = clampCpuThreads(cfg.CpuThreads)
	cfg.TargetLang = NormalizeTargetLang(cfg.TargetLang)
	cfg.TranslationStyle = NormalizeTranslationStyle(cfg.TranslationStyle)
	cfg.Glossary = NormalizeGlossary(cfg.Glossary)
	cfg.ActiveModelPath = NormalizeActiveModelPath(cfg.ActiveModelPath)
	normalizeDownloadSettings(cfg)
}

func mergeLoadedDefaults(cfg *Config, rawKeys map[string]json.RawMessage) {
	mergeDefaults(cfg)
	if ValidateServerPort(cfg.ServerPort) != nil {
		cfg.ServerPort = Default.ServerPort
	}
	if _, ok := rawKeys["acceleration_device"]; !ok {
		cfg.AccelerationDevice = Default.AccelerationDevice
	}
	if _, ok := rawKeys["ui_idle_minutes"]; !ok {
		cfg.UIIdleMinutes = Default.UIIdleMinutes
	}
	if _, ok := rawKeys["ai_idle_minutes"]; !ok {
		cfg.AIIdleMinutes = Default.AIIdleMinutes
	}
	if _, ok := rawKeys["smart_line_merge"]; !ok {
		cfg.SmartLineMerge = Default.SmartLineMerge
	}
	if _, ok := rawKeys["history_enabled"]; !ok {
		cfg.HistoryEnabled = Default.HistoryEnabled
	}
	if cfg.UIIdleMinutes < 0 {
		cfg.UIIdleMinutes = Default.UIIdleMinutes
	}
	if cfg.AIIdleMinutes < 0 {
		cfg.AIIdleMinutes = Default.AIIdleMinutes
	}
	cfg.CpuThreads = clampCpuThreads(cfg.CpuThreads)
	cfg.TargetLang = NormalizeTargetLang(cfg.TargetLang)
	cfg.TranslationStyle = NormalizeTranslationStyle(cfg.TranslationStyle)
	cfg.Glossary = NormalizeGlossary(cfg.Glossary)
	cfg.ActiveModelPath = NormalizeActiveModelPath(cfg.ActiveModelPath)
	normalizeDownloadSettings(cfg)
}

// NormalizeActiveModelPath normalizes a relative .gguf path inside models/.
// Absolute paths, traversal segments, and non-.gguf extensions return "".
func NormalizeActiveModelPath(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || filepath.IsAbs(trimmed) {
		return ""
	}
	normalized := strings.ReplaceAll(trimmed, "\\", "/")
	if strings.HasPrefix(normalized, "/") || strings.Contains(normalized, ":") {
		return ""
	}
	if !strings.HasSuffix(strings.ToLower(normalized), ".gguf") {
		return ""
	}
	parts := strings.Split(normalized, "/")
	clean := make([]string, 0, len(parts))
	for _, p := range parts {
		if p == "" {
			continue
		}
		if p == "." || p == ".." {
			return ""
		}
		clean = append(clean, p)
	}
	if len(clean) == 0 {
		return ""
	}
	return strings.Join(clean, "/")
}

// ClampWatchIntervalMS keeps the real-time OCR watch interval within safe bounds.
func ClampWatchIntervalMS(ms int) int {
	if ms <= 0 {
		return DefaultWatchIntervalMS
	}
	if ms < MinWatchIntervalMS {
		return MinWatchIntervalMS
	}
	if ms > MaxWatchIntervalMS {
		return MaxWatchIntervalMS
	}
	return ms
}

func clampCpuThreads(threads int) int {
	if threads < 0 {
		return 0
	}
	if threads > MaxCpuThreads {
		return MaxCpuThreads
	}
	return threads
}

func normalizeDownloadSettings(cfg *Config) {
	cfg.ModelDownloadSource = NormalizeModelDownloadSource(cfg.ModelDownloadSource)
	cfg.ModelDownloadBaseURL = NormalizeModelDownloadBaseURL(cfg.ModelDownloadBaseURL)
	if cfg.ModelDownloadSource == ModelSourceCustom && cfg.ModelDownloadBaseURL == "" {
		cfg.ModelDownloadSource = ModelSourceModelScope
	}
}

// NormalizeModelDownloadSource normalizes a model download source identifier.
func NormalizeModelDownloadSource(source string) string {
	switch strings.ToLower(strings.TrimSpace(source)) {
	case "", ModelSourceModelScope:
		return ModelSourceModelScope
	case ModelSourceHuggingFace:
		return ModelSourceHuggingFace
	case ModelSourceCustom:
		return ModelSourceCustom
	default:
		return ModelSourceModelScope
	}
}

// NormalizeModelDownloadBaseURL normalizes an HTTP(S) mirror or direct model URL.
func NormalizeModelDownloadBaseURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return ""
	}
	return strings.TrimRight(trimmed, "/")
}

// ModelInstalled reports whether the default GGUF model file exists under baseDir.
func ModelInstalled(baseDir string) bool {
	info, err := os.Stat(filepath.Join(baseDir, "models", DefaultModelDirName, DefaultModelFilename))
	return err == nil && !info.IsDir() && info.Size() > 0
}

// UIIdleTimeout returns how long the UI should stay alive after hide.
// A zero duration means the UI should not auto-exit.
func (c Config) UIIdleTimeout() time.Duration {
	if c.UIIdleMinutes < 0 {
		return time.Duration(DefaultUIIdleMinutes) * time.Minute
	}
	if c.UIIdleMinutes == 0 {
		return 0
	}
	return time.Duration(c.UIIdleMinutes) * time.Minute
}

// AIIdleTimeout returns how long the backend should stay alive after its last request.
// A zero duration means the backend should not auto-exit.
func (c Config) AIIdleTimeout() time.Duration {
	if c.AIIdleMinutes < 0 {
		return time.Duration(DefaultAIIdleMinutes) * time.Minute
	}
	if c.AIIdleMinutes == 0 {
		return 0
	}
	return time.Duration(c.AIIdleMinutes) * time.Minute
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

func findProjectRoot(start string) string {
	dir := filepath.Clean(start)
	for range 6 {
		if isProjectRoot(dir) {
			return dir
		}

		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}
	return ""
}

func isProjectRoot(dir string) bool {
	return isPackagedRoot(dir) ||
		(exists(filepath.Join(dir, "backend", "api_server.py")) &&
			exists(filepath.Join(dir, "backend", "requirements.txt")))
}

func isPackagedRoot(dir string) bool {
	return exists(filepath.Join(dir, "ai_engine.exe")) &&
		exists(filepath.Join(dir, "translate-ui.exe"))
}

// EnvironmentWith returns environ with key set to value, replacing any existing
// case-insensitive match for key.
func EnvironmentWith(environ []string, key, value string) []string {
	prefix := key + "="
	result := make([]string, 0, len(environ)+1)
	for _, entry := range environ {
		if strings.HasPrefix(strings.ToUpper(entry), strings.ToUpper(prefix)) {
			continue
		}
		result = append(result, entry)
	}
	return append(result, prefix+value)
}
