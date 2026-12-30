package app

import (
	"context"
	"log"
	"strings"
	"time"

	"translate-plugin/internal/backend"
	"translate-plugin/internal/config"
	"translate-plugin/internal/history"
	win "translate-plugin/internal/platform/windows"
	"translate-plugin/internal/textnorm"
	"translate-plugin/internal/uidaemon"
	"translate-plugin/internal/watch"
)

func toUIDaemonRect(rect win.Rect) *uidaemon.WatchRect {
	return &uidaemon.WatchRect{
		Left:   rect.Left,
		Top:    rect.Top,
		Right:  rect.Right,
		Bottom: rect.Bottom,
	}
}

func (a *App) isWatchActive() bool {
	a.watchMu.Lock()
	defer a.watchMu.Unlock()
	return a.watchActive
}

func (a *App) isWatchPaused() bool {
	a.watchMu.Lock()
	defer a.watchMu.Unlock()
	return a.watchPaused
}

func (a *App) isCurrentWatchGen(ctx context.Context, gen uint64) bool {
	if ctx.Err() != nil {
		return false
	}
	a.watchMu.Lock()
	defer a.watchMu.Unlock()
	return a.watchActive && a.watchGen == gen
}

func (a *App) handleWatchTrigger() {
	if !a.cfg.OcrEnabled {
		log.Printf("app handle watch ignored: ocr disabled")
		a.pushError("", "请先在设置中启用截图翻译 (OCR)")
		return
	}
	if a.isWatchActive() {
		log.Printf("app handle watch trigger: stopping active watch")
		a.stopWatch(true)
		return
	}
	if a.overlay != nil {
		return
	}
	a.resultMu.Lock()
	busy := a.busy
	a.resultMu.Unlock()
	if busy {
		return
	}

	log.Printf("app handle watch start: opening region selection")
	a.setStatus("框选实时监控区域...")
	a.overlay = NewSelectionOverlay(a.handleWatchSelection, a.handleWatchCancel)
	if err := a.overlay.Show(a.hwnd); err != nil {
		log.Printf("app show watch overlay failed: %v", err)
		a.overlay = nil
		a.setStatus("实时监控启动失败")
		a.pushError("", err.Error())
	}
}

func (a *App) handleWatchReselect() {
	a.stopWatch(false)
	if a.overlay != nil {
		return
	}
	log.Printf("app handle watch reselect: opening region selection")
	a.setStatus("重新框选监控区域...")
	a.overlay = NewSelectionOverlay(a.handleWatchSelection, a.handleWatchCancel)
	if err := a.overlay.Show(a.hwnd); err != nil {
		log.Printf("app show watch reselect overlay failed: %v", err)
		a.overlay = nil
		a.setStatus("实时监控启动失败")
		a.pushError("", err.Error())
	}
}

func (a *App) handleWatchCancel() {
	a.overlay = nil
	a.setStatus("就绪")
}

func (a *App) handleWatchSelection(rect win.Rect) {
	a.overlay = nil
	a.startWatch(rect)
}

func (a *App) startWatch(rect win.Rect) {
	a.stopWatch(false)

	ctx, cancel := context.WithCancel(context.Background())
	a.watchMu.Lock()
	a.watchGen++
	gen := a.watchGen
	a.watchActive = true
	a.watchPaused = false
	a.watchRect = rect
	a.watchCancel = cancel
	a.watchMu.Unlock()

	log.Printf("app watch started: gen=%d rect=%+v", gen, rect)
	a.setStatus("实时监控翻译中")
	go a.runWatchLoop(ctx, gen, rect)
}

func (a *App) stopWatch(hidePopup bool) {
	a.watchMu.Lock()
	if !a.watchActive {
		a.watchMu.Unlock()
		return
	}
	a.watchActive = false
	a.watchPaused = false
	a.watchGen++
	cancel := a.watchCancel
	a.watchCancel = nil
	a.watchMu.Unlock()

	if cancel != nil {
		cancel()
	}
	a.resultMu.Lock()
	a.resultWatching = false
	a.resultWatchPaused = false
	a.resultWatchRect = nil
	a.resultMu.Unlock()

	log.Printf("app watch stopped: hide_popup=%t", hidePopup)
	a.setStatus("就绪")

	if hidePopup && a.ui != nil {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			if err := a.ui.Hide(ctx); err != nil {
				log.Printf("app hide watch popup failed: %v", err)
			}
		}()
	}
}

func (a *App) toggleWatchPause() {
	a.watchMu.Lock()
	if !a.watchActive {
		a.watchMu.Unlock()
		return
	}
	a.watchPaused = !a.watchPaused
	paused := a.watchPaused
	rect := a.watchRect
	gen := a.watchGen
	a.watchMu.Unlock()

	log.Printf("app watch pause toggled: gen=%d paused=%t", gen, paused)
	if paused {
		a.setStatus("实时监控已暂停")
	} else {
		a.setStatus("实时监控翻译中")
	}
	a.pushWatchSnapshot(gen, paused, rect)
}

func (a *App) pushWatchSnapshot(gen uint64, paused bool, rect win.Rect) {
	a.watchMu.Lock()
	if !a.watchActive || a.watchGen != gen {
		a.watchMu.Unlock()
		return
	}
	a.watchMu.Unlock()

	a.resultMu.Lock()
	a.resultWatching = true
	a.resultWatchPaused = paused
	a.resultWatchRect = toUIDaemonRect(rect)
	a.resultMu.Unlock()
	win.PostMessage(a.hwnd, wmTranslateDone, 0, 0)
}

func (a *App) pushWatchLoading(gen uint64, source, targetLang string, rect win.Rect) {
	a.watchMu.Lock()
	if !a.watchActive || a.watchGen != gen {
		a.watchMu.Unlock()
		return
	}
	paused := a.watchPaused
	a.watchMu.Unlock()

	a.resultMu.Lock()
	a.source = source
	a.result = ""
	a.lastErr = ""
	a.elapsedMS = 0
	a.resultTargetLang = targetLang
	a.resultWatching = true
	a.resultWatchPaused = paused
	a.resultWatchRect = toUIDaemonRect(rect)
	a.streamPending = false
	a.resultMu.Unlock()
	win.PostMessage(a.hwnd, wmTranslateLoad, 0, 0)
}

func (a *App) pushWatchStream(gen uint64, source, partial, targetLang string, rect win.Rect) {
	a.watchMu.Lock()
	if !a.watchActive || a.watchGen != gen {
		a.watchMu.Unlock()
		return
	}
	paused := a.watchPaused
	a.watchMu.Unlock()

	a.resultMu.Lock()
	a.source = source
	a.result = partial
	a.lastErr = ""
	a.elapsedMS = 0
	a.resultTargetLang = targetLang
	a.resultWatching = true
	a.resultWatchPaused = paused
	a.resultWatchRect = toUIDaemonRect(rect)
	shouldPost := !a.streamPending
	a.streamPending = true
	a.resultMu.Unlock()
	if shouldPost {
		win.PostMessage(a.hwnd, wmTranslateStream, 0, 0)
	}
}

func (a *App) pushWatchResult(gen uint64, source, result string, elapsedMS int64, targetLang string, rect win.Rect) {
	a.watchMu.Lock()
	if !a.watchActive || a.watchGen != gen {
		a.watchMu.Unlock()
		return
	}
	paused := a.watchPaused
	a.watchMu.Unlock()

	a.resultMu.Lock()
	a.source = source
	a.result = result
	a.lastErr = ""
	a.elapsedMS = elapsedMS
	a.resultTargetLang = targetLang
	a.resultWatching = true
	a.resultWatchPaused = paused
	a.resultWatchRect = toUIDaemonRect(rect)
	a.streamPending = false
	a.resultMu.Unlock()
	win.PostMessage(a.hwnd, wmTranslateDone, 0, 0)
}

func (a *App) runWatchLoop(ctx context.Context, gen uint64, rect win.Rect) {
	// Wait briefly so the selection overlay disappears completely before first capture.
	select {
	case <-ctx.Done():
		return
	case <-time.After(80 * time.Millisecond):
	}
	if !a.isCurrentWatchGen(ctx, gen) {
		return
	}

	initLang := a.cfg.TargetLang
	a.pushWatchLoading(gen, "", initLang, rect)

	var prevPNG []byte
	var prevSource string
	hasShownText := false
	consecutiveCaptureErrs := 0

	interval := time.Duration(config.ClampWatchIntervalMS(a.cfg.WatchIntervalMS)) * time.Millisecond
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	tickOnce := func() {
		if !a.isCurrentWatchGen(ctx, gen) || a.isWatchPaused() {
			return
		}
		pngBytes, err := win.CaptureScreenPNG(rect)
		if err != nil {
			consecutiveCaptureErrs++
			if consecutiveCaptureErrs == 3 || consecutiveCaptureErrs%10 == 0 {
				log.Printf("app watch capture failed (%d consecutive): %v", consecutiveCaptureErrs, err)
			}
			return
		}
		consecutiveCaptureErrs = 0
		changed, err := watch.FrameChanged(prevPNG, pngBytes, watch.DefaultFrameDiffThreshold)
		if err == nil && !changed {
			return
		}
		if err != nil {
			log.Printf("app watch frame diff failed: %v", err)
		}
		prevPNG = pngBytes

		cfg := a.cfg
		opts := backend.TranslateOptions{
			TargetLang: cfg.TargetLang,
			Style:      cfg.TranslationStyle,
			Glossary:   cfg.Glossary,
		}
		smartMerge := cfg.SmartLineMerge
		saveHistory := cfg.HistoryEnabled

		startedAt := time.Now()
		var text string
		var translation string
		err = a.withBackend(ctx, func(status string) {
			if status != "" && !strings.Contains(status, "就绪") && a.isCurrentWatchGen(ctx, gen) {
				a.setStatus(status)
			}
		}, func(reqCtx context.Context) error {
			ocrCtx, ocrCancel := context.WithTimeout(reqCtx, 25*time.Second)
			var ocrErr error
			text, ocrErr = a.client.OCRImage(ocrCtx, pngBytes)
			ocrCancel()
			if ocrErr != nil {
				return ocrErr
			}
			if !a.isCurrentWatchGen(ctx, gen) {
				return context.Canceled
			}

			text = strings.TrimSpace(text)
			if text == "" {
				if !hasShownText {
					a.pushWatchResult(gen, "", "", 0, opts.TargetLang, rect)
				}
				return nil
			}
			if smartMerge {
				text = textnorm.MergeLineBreaks(text)
			}
			if !watch.TextMeaningfullyChanged(prevSource, text) {
				return nil
			}
			prevSource = text
			hasShownText = true

			a.pushWatchLoading(gen, text, opts.TargetLang, rect)

			var partial strings.Builder
			var lastEmit time.Time
			translation, ocrErr = a.client.TranslateStreamWithOptions(reqCtx, text, opts, func(delta string) {
				if !a.isCurrentWatchGen(ctx, gen) {
					return
				}
				partial.WriteString(delta)
				now := time.Now()
				if lastEmit.IsZero() || now.Sub(lastEmit) >= 60*time.Millisecond {
					lastEmit = now
					a.pushWatchStream(gen, text, partial.String(), opts.TargetLang, rect)
				}
			})
			if ocrErr != nil {
				return ocrErr
			}
			translation = strings.TrimSpace(translation)
			return nil
		})
		if err != nil {
			if a.isCurrentWatchGen(ctx, gen) {
				log.Printf("app watch iteration failed: %v", err)
			}
			return
		}
		if !a.isCurrentWatchGen(ctx, gen) || translation == "" {
			return
		}

		elapsedMS := time.Since(startedAt).Milliseconds()
		if saveHistory && a.historyStore != nil {
			if _, histErr := a.historyStore.Add(history.Entry{
				Source:     text,
				Result:     translation,
				TargetLang: opts.TargetLang,
				Style:      opts.Style,
				Origin:     "watch",
			}); histErr != nil {
				log.Printf("app record watch history failed: %v", histErr)
			}
		}
		a.setStatus("实时监控翻译中")
		a.pushWatchResult(gen, text, translation, elapsedMS, opts.TargetLang, rect)
	}

	tickOnce()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			nextInterval := time.Duration(config.ClampWatchIntervalMS(a.cfg.WatchIntervalMS)) * time.Millisecond
			if nextInterval != interval {
				interval = nextInterval
				ticker.Reset(interval)
			}
			tickOnce()
		}
	}
}
