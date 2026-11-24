package backend

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestEnsureRunningReturnsTranslatorInitializationErrorImmediately(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"status":"ok","translator_ready":false,"translator_status":"翻译引擎初始化失败: incompatible dependency","ocr_loaded":false}`)
	}))
	defer server.Close()

	supervisor := NewSupervisor(t.TempDir(), NewClient(server.URL))
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	started := time.Now()
	err := supervisor.EnsureRunning(ctx, func(string) {})
	if err == nil || !strings.Contains(err.Error(), "incompatible dependency") {
		t.Fatalf("expected initialization error, got %v", err)
	}
	if elapsed := time.Since(started); elapsed > time.Second {
		t.Fatalf("initialization error took too long: %s", elapsed)
	}
}

func TestBackendCommandPrefersPackagedEngine(t *testing.T) {
	baseDir := t.TempDir()
	enginePath := filepath.Join(baseDir, "ai_engine.exe")
	if err := os.WriteFile(enginePath, []byte("placeholder"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(baseDir, "backend"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(baseDir, "backend", "api_server.py"), []byte(""), 0o644); err != nil {
		t.Fatal(err)
	}

	supervisor := NewSupervisor(baseDir, NewClient("http://127.0.0.1:0"))
	cmd, name, err := supervisor.backendCommand()
	if err != nil {
		t.Fatal(err)
	}
	if name != "ai_engine.exe" || cmd.Path != enginePath {
		t.Fatalf("expected packaged engine, got name=%q path=%q", name, cmd.Path)
	}
}

func TestBackendCommandUsesPythonForDevelopment(t *testing.T) {
	baseDir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(baseDir, "backend"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(baseDir, "backend", "api_server.py"), []byte(""), 0o644); err != nil {
		t.Fatal(err)
	}

	supervisor := NewSupervisor(baseDir, NewClient("http://127.0.0.1:0"))
	cmd, name, err := supervisor.backendCommand()
	if err != nil {
		t.Fatal(err)
	}
	if name != "python -m backend.api_server" || len(cmd.Args) != 3 || cmd.Args[1] != "-m" || cmd.Args[2] != "backend.api_server" {
		t.Fatalf("expected Python development command, got name=%q args=%q", name, cmd.Args)
	}
}

func TestEnvironmentWithReplacesServerPort(t *testing.T) {
	env := environmentWith(
		[]string{"PATH=C:\\tools", "translate_server_port=8989"},
		serverPortEnv,
		"19090",
	)

	var matches []string
	for _, entry := range env {
		if strings.HasPrefix(strings.ToUpper(entry), serverPortEnv+"=") {
			matches = append(matches, entry)
		}
	}
	if len(matches) != 1 || matches[0] != serverPortEnv+"=19090" {
		t.Fatalf("server port environment = %q", matches)
	}
}

func TestTerminateProcessTreeAllowsNilProcess(t *testing.T) {
	if err := terminateProcessTree(nil); err != nil {
		t.Fatal(err)
	}
}

func TestBackendCommandSkipsDirectoryNamedEngine(t *testing.T) {
	baseDir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(baseDir, "ai_engine.exe"), 0o755); err != nil {
		t.Fatal(err)
	}

	supervisor := NewSupervisor(baseDir, NewClient("http://127.0.0.1:0"))
	if _, _, err := supervisor.backendCommand(); err == nil {
		t.Fatal("expected error when ai_engine.exe is a directory and backend script is absent")
	}
}

func TestHelperProcess(t *testing.T) {
	if os.Getenv("GO_WANT_HELPER_PROCESS") != "1" {
		return
	}
	stopFile := os.Getenv("POPTRANS_HELPER_STOP_FILE")
	for stopFile != "" {
		if _, err := os.Stat(stopFile); err == nil {
			os.Exit(0)
		}
		time.Sleep(10 * time.Millisecond)
	}
	os.Exit(0)
}

func TestEnsureRunningRestartsAfterOwnedProcessExits(t *testing.T) {
	var backendAlive atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !backendAlive.Load() {
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"status":"ok","translator_ready":true,"translator_status":"翻译引擎就绪","ocr_loaded":false}`)
	}))
	defer server.Close()

	baseDir := t.TempDir()
	supervisor := NewSupervisor(baseDir, NewClient(server.URL))

	var spawns atomic.Int32
	stopFiles := make([]string, 0, 2)
	supervisor.commandFactory = func() (*exec.Cmd, string, error) {
		idx := spawns.Add(1)
		stopFile := filepath.Join(baseDir, fmt.Sprintf("stop-%d.flag", idx))
		stopFiles = append(stopFiles, stopFile)

		cmd := exec.Command(os.Args[0], "-test.run=^TestHelperProcess$")
		cmd.Env = append(os.Environ(),
			"GO_WANT_HELPER_PROCESS=1",
			"POPTRANS_HELPER_STOP_FILE="+stopFile,
		)
		backendAlive.Store(true)
		return cmd, "helper-backend", nil
	}
	t.Cleanup(func() {
		for _, f := range stopFiles {
			_ = os.WriteFile(f, []byte("stop"), 0o600)
		}
		supervisor.sweepHook = func() {}
		supervisor.Stop()
	})

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := supervisor.EnsureRunning(ctx, func(string) {}); err != nil {
		t.Fatalf("first EnsureRunning failed: %v", err)
	}
	if spawns.Load() != 1 {
		t.Fatalf("spawn count = %d, want 1", spawns.Load())
	}

	// Simulate the owned backend exiting unexpectedly after becoming ready.
	backendAlive.Store(false)
	if err := os.WriteFile(stopFiles[0], []byte("stop"), 0o600); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		supervisor.mu.Lock()
		cleared := supervisor.cmd == nil
		supervisor.mu.Unlock()
		if cleared {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}

	if err := supervisor.EnsureRunning(ctx, func(string) {}); err != nil {
		t.Fatalf("second EnsureRunning after exit failed: %v", err)
	}
	if spawns.Load() != 2 {
		t.Fatalf("spawn count after restart = %d, want 2", spawns.Load())
	}
}

func TestStopSerializesWithConcurrentEnsureRunning(t *testing.T) {
	var backendAlive atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !backendAlive.Load() {
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"status":"ok","translator_ready":true,"translator_status":"翻译引擎就绪","ocr_loaded":false}`)
	}))
	defer server.Close()

	baseDir := t.TempDir()
	supervisor := NewSupervisor(baseDir, NewClient(server.URL))

	sweepStarted := make(chan struct{})
	allowSweepFinish := make(chan struct{})
	factoryCalled := make(chan struct{}, 1)
	stopFile := filepath.Join(baseDir, "stop.flag")

	supervisor.sweepHook = func() {
		close(sweepStarted)
		<-allowSweepFinish
	}
	supervisor.commandFactory = func() (*exec.Cmd, string, error) {
		select {
		case factoryCalled <- struct{}{}:
		default:
		}
		cmd := exec.Command(os.Args[0], "-test.run=^TestHelperProcess$")
		cmd.Env = append(os.Environ(),
			"GO_WANT_HELPER_PROCESS=1",
			"POPTRANS_HELPER_STOP_FILE="+stopFile,
		)
		backendAlive.Store(true)
		return cmd, "helper-backend", nil
	}
	t.Cleanup(func() {
		_ = os.WriteFile(stopFile, []byte("stop"), 0o600)
		supervisor.sweepHook = func() {}
		supervisor.Stop()
	})

	stopDone := make(chan struct{})
	go func() {
		supervisor.Stop()
		close(stopDone)
	}()
	<-sweepStarted

	ensureErrCh := make(chan error, 1)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		ensureErrCh <- supervisor.EnsureRunning(ctx, func(string) {})
	}()

	select {
	case <-factoryCalled:
		t.Fatal("EnsureRunning spawned backend before Stop finished sweeping")
	case <-time.After(100 * time.Millisecond):
	}

	close(allowSweepFinish)
	<-stopDone

	if err := <-ensureErrCh; err != nil {
		t.Fatalf("EnsureRunning after Stop failed: %v", err)
	}
	select {
	case <-factoryCalled:
	default:
		t.Fatal("expected EnsureRunning to spawn backend after Stop finished")
	}
}
