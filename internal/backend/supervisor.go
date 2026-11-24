package backend

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"translate-plugin/internal/config"
	win "translate-plugin/internal/platform/windows"
)

// createNoWindow 对应 Windows 的 CREATE_NO_WINDOW 进程创建标志。
// 让后端拥有独立控制台、不继承前端控制台，从而不与前端处于同一控制台进程组。
const createNoWindow = 0x08000000
const serverPortEnv = "TRANSLATE_SERVER_PORT"

// StartupReadyTimeout 是等待本地后端（含首次模型的下载）就绪的最大等待时长。
// 首次运行需下载约 1.13GB 的 GGUF 模型，在较慢网络下可能耗时数分钟甚至更久，
// 因此给足余量；模型下载进度会通过 /health 的 translator_status 实时回传并显示在托盘。
// 仅当发生真正的初始化错误（如下载彻底失败）或后端进程退出时，才会提前返回错误。
const StartupReadyTimeout = 30 * time.Minute

var errOwnedProcessExited = errors.New("api server exited before ready")

type Supervisor struct {
	baseDir string
	client  *Client

	mu             sync.Mutex
	cmd            *exec.Cmd
	owned          bool
	waitCh         chan error
	stopCtx        context.Context
	stopCancel     context.CancelFunc
	stopping       bool
	stopDone       chan struct{}
	commandFactory func() (*exec.Cmd, string, error)
	sweepHook      func()
}

func NewSupervisor(baseDir string, client *Client) *Supervisor {
	stopCtx, stopCancel := context.WithCancel(context.Background())
	return &Supervisor{
		baseDir:    baseDir,
		client:     client,
		stopCtx:    stopCtx,
		stopCancel: stopCancel,
	}
}

func (s *Supervisor) waitWhileStoppingLocked(ctx context.Context) error {
	for s.stopping {
		done := s.stopDone
		s.mu.Unlock()
		select {
		case <-done:
		case <-ctx.Done():
			return ctx.Err()
		}
		s.mu.Lock()
	}
	return nil
}

func isWaitChannelClosed(waitCh <-chan error) bool {
	if waitCh == nil {
		return true
	}
	select {
	case <-waitCh:
		return true
	default:
		return false
	}
}

func (s *Supervisor) EnsureRunning(ctx context.Context, onStatus func(string)) error {
	for attempt := 0; attempt < 2; attempt++ {
		err := s.ensureRunningOnce(ctx, onStatus)
		if err == nil {
			return nil
		}
		if errors.Is(err, errOwnedProcessExited) && attempt == 0 {
			log.Printf("supervisor attached process exited, retrying fresh start: %v", err)
			continue
		}
		return err
	}
	return nil
}

func (s *Supervisor) ensureRunningOnce(ctx context.Context, onStatus func(string)) error {
	s.mu.Lock()
	if err := s.waitWhileStoppingLocked(ctx); err != nil {
		return err
	}
	stopCtx := s.stopCtx
	if stopCtx.Err() != nil {
		s.mu.Unlock()
		return errors.New("backend supervisor is stopped")
	}

	// 若已有由 supervisor 管理且活着的进程，直接等待就绪；若已退出则清理后重建
	if s.cmd != nil && s.owned && s.cmd.Process != nil {
		if isWaitChannelClosed(s.waitCh) {
			s.cmd = nil
			s.owned = false
			s.waitCh = nil
		} else {
			waitCh := s.waitCh
			s.mu.Unlock()
			return s.waitForReady(ctx, stopCtx, waitCh, onStatus)
		}
	}
	s.mu.Unlock()

	log.Printf("supervisor ensure running: base_dir=%s", s.baseDir)

	health, err := s.client.Health(ctx)
	shouldStart := true
	if err == nil && health.Status == "ok" {
		log.Printf(
			"supervisor found existing backend: translator_ready=%t translator_status=%q ocr_loaded=%t",
			health.TranslatorReady,
			health.TranslatorStatus,
			health.OCRLoaded,
		)
		if health.TranslatorStatus != "" {
			onStatus(health.TranslatorStatus)
		}
		if initErr := translatorInitializationError(health); initErr != nil {
			return initErr
		}
		if health.TranslatorReady {
			return nil
		}
		shouldStart = false
		log.Printf("supervisor existing backend reachable but translator is still loading")
	} else {
		log.Printf("supervisor initial health unavailable: %v", err)
	}

	if shouldStart {
		s.mu.Lock()
		if err := s.waitWhileStoppingLocked(ctx); err != nil {
			return err
		}
		stopCtx = s.stopCtx
		if stopCtx.Err() != nil {
			s.mu.Unlock()
			return errors.New("backend supervisor is stopped")
		}
		if s.cmd != nil && s.owned && s.cmd.Process != nil {
			if isWaitChannelClosed(s.waitCh) {
				s.cmd = nil
				s.owned = false
				s.waitCh = nil
			} else {
				waitCh := s.waitCh
				s.mu.Unlock()
				return s.waitForReady(ctx, stopCtx, waitCh, onStatus)
			}
		}

		onStatus("starting local api service...")

		factory := s.commandFactory
		if factory == nil {
			factory = s.backendCommand
		}
		cmd, backendName, err := factory()
		if err != nil {
			s.mu.Unlock()
			return err
		}
		if cmd.Dir == "" {
			cmd.Dir = s.baseDir
		}
		// 捕获选中文本时前端会模拟发送 Ctrl+C。若后端与前端共享控制台进程组，
		// 该 Ctrl+C 会被控制台解释为 CTRL_C_EVENT 广播给整个进程组，
		// 使后端被终止（退出码 0xC000013A / STATUS_CONTROL_C_EXIT）。
		// 用 CREATE_NO_WINDOW 让后端脱离前端控制台，彻底隔离该信号。
		if cmd.SysProcAttr == nil {
			cmd.SysProcAttr = &syscall.SysProcAttr{
				HideWindow:    true,
				CreationFlags: createNoWindow,
			}
		}

		var backendLogFile *os.File
		cfg, cfgErr := config.Load(s.baseDir)
		loggingEnabled := cfgErr == nil && cfg.LoggingEnabled
		serverPort := config.DefaultServerPort
		if cfgErr == nil {
			serverPort = cfg.ServerPort
		}
		baseEnv := cmd.Env
		if baseEnv == nil {
			baseEnv = os.Environ()
		}
		cmd.Env = environmentWith(baseEnv, serverPortEnv, strconv.Itoa(serverPort))
		cmd.Env = environmentWith(cmd.Env, "POPTRANS_BASE_DIR", s.baseDir)
		if loggingEnabled {
			backendLogPath := filepath.Join(s.baseDir, "translate.log")
			backendLogFile, err = os.OpenFile(backendLogPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
			if err != nil {
				log.Printf("supervisor open backend log failed: %v", err)
				backendLogFile = nil
				cmd.Stdout = io.Discard
				cmd.Stderr = io.Discard
			} else {
				cmd.Stdout = backendLogFile
				cmd.Stderr = backendLogFile
				log.Printf("supervisor redirecting backend stdout/stderr to %s", backendLogPath)
			}
		} else {
			cmd.Stdout = io.Discard
			cmd.Stderr = io.Discard
		}

		if err := cmd.Start(); err != nil {
			s.mu.Unlock()
			if backendLogFile != nil {
				_ = backendLogFile.Close()
			}
			log.Printf("supervisor failed to start %s: %v", backendName, err)
			return fmt.Errorf("start %s: %w", backendName, err)
		}

		s.cmd = cmd
		s.owned = true
		waitCh := make(chan error, 1)
		s.waitCh = waitCh
		log.Printf("supervisor started backend process: pid=%d", cmd.Process.Pid)

		go func() {
			waitErr := cmd.Wait()
			if backendLogFile != nil {
				_ = backendLogFile.Close()
			}
			if waitErr != nil {
				log.Printf("supervisor backend process exited with error: pid=%d err=%v", cmd.Process.Pid, waitErr)
			} else {
				log.Printf("supervisor backend process exited cleanly: pid=%d", cmd.Process.Pid)
			}
			s.mu.Lock()
			if s.cmd == cmd {
				s.cmd = nil
				s.owned = false
				s.waitCh = nil
			}
			s.mu.Unlock()
			waitCh <- waitErr
			close(waitCh)
		}()
		s.mu.Unlock()
		return s.waitForReady(ctx, stopCtx, waitCh, onStatus)
	}

	return s.waitForReady(ctx, stopCtx, nil, onStatus)
}

func (s *Supervisor) waitForReady(ctx, stopCtx context.Context, waitCh <-chan error, onStatus func(string)) error {
	deadline := time.Now().Add(StartupReadyTimeout)
	attempt := 0
	for time.Now().Before(deadline) {
		attempt++

		select {
		case <-stopCtx.Done():
			log.Printf("supervisor stopped while waiting for backend ready")
			return errors.New("backend supervisor stopped")
		case <-ctx.Done():
			log.Printf("supervisor context done while waiting for backend: %v", ctx.Err())
			return ctx.Err()
		default:
		}

		if waitCh != nil {
			select {
			case waitErr, ok := <-waitCh:
				if ok && waitErr != nil {
					log.Printf("supervisor detected backend exit before ready on attempt %d: %v", attempt, waitErr)
					return fmt.Errorf("%w: %v", errOwnedProcessExited, waitErr)
				}
				log.Printf("supervisor detected backend exit before ready on attempt %d", attempt)
				return errOwnedProcessExited
			default:
			}
		}

		health, err := s.client.Health(ctx)
		if err == nil && health.Status == "ok" {
			log.Printf(
				"supervisor health check success on attempt %d: translator_ready=%t translator_status=%q ocr_loaded=%t",
				attempt,
				health.TranslatorReady,
				health.TranslatorStatus,
				health.OCRLoaded,
			)
			if health.TranslatorStatus != "" {
				onStatus(health.TranslatorStatus)
			}
			if initErr := translatorInitializationError(health); initErr != nil {
				s.Stop()
				return initErr
			}
			if health.TranslatorReady {
				log.Printf("supervisor backend ready on attempt %d", attempt)
				return nil
			}
			log.Printf("supervisor backend reachable but translator not ready on attempt %d", attempt)
		} else {
			log.Printf("supervisor health check attempt %d failed: %v", attempt, err)
		}

		select {
		case <-stopCtx.Done():
			log.Printf("supervisor stopped while waiting for backend: stopped")
			return errors.New("backend supervisor stopped")
		case <-ctx.Done():
			log.Printf("supervisor context done while waiting for backend: %v", ctx.Err())
			return ctx.Err()
		case <-time.After(1 * time.Second):
		}
	}

	log.Printf("supervisor backend start timed out after %d attempts", attempt)
	return fmt.Errorf("wait for ai engine ready timed out")
}

func (s *Supervisor) backendCommand() (*exec.Cmd, string, error) {
	enginePath := filepath.Join(s.baseDir, "ai_engine.exe")
	if trustedPath, err := win.TrustedExecutable(enginePath, "ai_engine.exe"); err == nil {
		// Launch the validated absolute path directly without PATH resolution.
		return &exec.Cmd{Path: trustedPath, Args: []string{trustedPath}}, "ai_engine.exe", nil
	}

	scriptPath := filepath.Join(s.baseDir, "backend", "api_server.py")
	if _, err := os.Stat(scriptPath); err == nil {
		return exec.Command("python", "-m", "backend.api_server"), "python -m backend.api_server", nil
	}

	return nil, "", fmt.Errorf("ai backend not found: expected %s", enginePath)
}

func environmentWith(environ []string, key, value string) []string {
	return config.EnvironmentWith(environ, key, value)
}

func translatorInitializationError(health Health) error {
	if strings.HasPrefix(health.TranslatorStatus, "翻译引擎初始化失败") {
		return errors.New(health.TranslatorStatus)
	}
	return nil
}

func (s *Supervisor) Stop() {
	s.mu.Lock()
	for s.stopping {
		done := s.stopDone
		s.mu.Unlock()
		<-done
		s.mu.Lock()
	}
	s.stopping = true
	done := make(chan struct{})
	s.stopDone = done

	if s.stopCancel != nil {
		s.stopCancel()
	}
	cmd := s.cmd
	owned := s.owned
	waitCh := s.waitCh
	s.cmd = nil
	s.owned = false
	s.waitCh = nil
	sweep := s.sweepHook
	s.mu.Unlock()

	if cmd != nil && owned && cmd.Process != nil {
		log.Printf("supervisor stopping owned backend process: pid=%d", cmd.Process.Pid)
		if err := terminateProcessTree(cmd.Process); err != nil {
			log.Printf("supervisor process tree termination failed, using direct kill: pid=%d err=%v", cmd.Process.Pid, err)
			_ = cmd.Process.Kill()
		}
		if waitCh != nil {
			select {
			case waitErr := <-waitCh:
				log.Printf("supervisor backend process wait finished during stop: err=%v", waitErr)
			case <-time.After(3 * time.Second):
				log.Printf("supervisor timed out waiting for backend process to exit during stop")
			}
		}
		log.Printf("supervisor owned backend process stopped")
	}

	// 兜底清理：启动时若发现已有后端在运行（来自上一次未干净退出的遗留进程），
	// EnsureRunning 会直接复用而不会接管其生命周期，导致本次退出时无法回收。
	// 这里按可执行文件路径扫一遍 baseDir 下的 ai_engine.exe，确保退出后无残留。
	if sweep != nil {
		sweep()
	} else {
		s.killEngineByPath()
	}

	s.mu.Lock()
	s.stopCtx, s.stopCancel = context.WithCancel(context.Background())
	s.stopping = false
	s.stopDone = nil
	close(done)
	s.mu.Unlock()
}

func (s *Supervisor) waitForOwnedExit() {
	s.mu.Lock()
	waitCh := s.waitCh
	s.mu.Unlock()

	if waitCh == nil {
		return
	}
	select {
	case waitErr := <-waitCh:
		log.Printf("supervisor backend process wait finished during stop: err=%v", waitErr)
	case <-time.After(5 * time.Second):
		log.Printf("supervisor timed out waiting for backend process to exit during stop")
	}
}

// killEngineByPath 按可执行文件路径强制结束 baseDir 下残留的 ai_engine.exe，
// 包括 PyInstaller 解压出的子进程树。仅在路径精确匹配时动手，避免误伤其他安装。
func (s *Supervisor) killEngineByPath() {
	target := filepath.Join(s.baseDir, "ai_engine.exe")
	log.Printf("supervisor sweeping leftover engine at %s", target)
	killed, err := win.KillProcessesByImagePath(target)
	if err != nil {
		log.Printf("supervisor engine sweep failed: %v", err)
		return
	}
	log.Printf("supervisor engine sweep finished: killed=%d", killed)
}

func (s *Supervisor) Restart(ctx context.Context, onStatus func(string)) error {
	s.Stop()
	return s.EnsureRunning(ctx, onStatus)
}

func terminateProcessTree(process *os.Process) error {
	if process == nil {
		return nil
	}

	cmd := exec.Command("taskkill", "/PID", strconv.Itoa(process.Pid), "/T", "/F")
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: createNoWindow,
	}
	if output, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("taskkill: %w: %s", err, strings.TrimSpace(string(output)))
	}
	return nil
}
