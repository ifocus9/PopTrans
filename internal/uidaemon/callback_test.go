package uidaemon

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestCallbackServerHotkeyHoldEvents(t *testing.T) {
	events := make(chan int, 4)
	server := NewCallbackServer(func(event int) {
		events <- event
	})
	url, token, err := server.Start()
	if err != nil {
		t.Fatalf("start callback server: %v", err)
	}
	defer server.Stop()

	client := NewNotifyClient(url, token)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	if err := client.HotkeyHold(ctx, true); err != nil {
		t.Fatalf("hotkey pause: %v", err)
	}
	select {
	case event := <-events:
		if event != EventHotkeyPause {
			t.Fatalf("event = %d, want %d", event, EventHotkeyPause)
		}
	case <-time.After(time.Second):
		t.Fatal("hotkey pause event not delivered")
	}

	if err := client.HotkeyHold(ctx, false); err != nil {
		t.Fatalf("hotkey resume: %v", err)
	}
	select {
	case event := <-events:
		if event != EventHotkeyResume {
			t.Fatalf("event = %d, want %d", event, EventHotkeyResume)
		}
	case <-time.After(time.Second):
		t.Fatal("hotkey resume event not delivered")
	}
}

func TestCallbackServerRejectsInvalidHotkeyHoldPayload(t *testing.T) {
	server := NewCallbackServer(nil)
	url, token, err := server.Start()
	if err != nil {
		t.Fatalf("start callback server: %v", err)
	}
	defer server.Stop()

	req, err := http.NewRequest(http.MethodPost, url+EndpointNotifyHotkeyHold, strings.NewReader("{bad json"))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(TokenHeader(), token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", resp.StatusCode)
	}
}

func TestCallbackServerWakeBackendEvent(t *testing.T) {
	events := make(chan int, 2)
	server := NewCallbackServer(func(event int) {
		events <- event
	})
	url, token, err := server.Start()
	if err != nil {
		t.Fatalf("start callback server: %v", err)
	}
	defer server.Stop()

	client := NewNotifyClient(url, token)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	if err := client.WakeBackend(ctx); err != nil {
		t.Fatalf("wake backend: %v", err)
	}
	select {
	case event := <-events:
		if event != EventWakeBackend {
			t.Fatalf("event = %d, want %d", event, EventWakeBackend)
		}
	case <-time.After(time.Second):
		t.Fatal("wake backend event not delivered")
	}
}

func TestCallbackServerWatchActions(t *testing.T) {
	events := make(chan int, 4)
	server := NewCallbackServer(func(event int) {
		events <- event
	})
	url, token, err := server.Start()
	if err != nil {
		t.Fatalf("start callback server: %v", err)
	}
	defer server.Stop()

	client := NewNotifyClient(url, token)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	cases := []struct {
		action string
		want   int
	}{
		{"toggle-pause", EventWatchTogglePause},
		{"reselect", EventWatchReselect},
		{"stop", EventWatchStop},
	}
	for _, tc := range cases {
		if err := client.WatchAction(ctx, tc.action); err != nil {
			t.Fatalf("watch action %q failed: %v", tc.action, err)
		}
		select {
		case got := <-events:
			if got != tc.want {
				t.Fatalf("action %q event = %d, want %d", tc.action, got, tc.want)
			}
		case <-time.After(time.Second):
			t.Fatalf("action %q event not delivered", tc.action)
		}
	}

	req, err := http.NewRequest(http.MethodPost, url+EndpointNotifyWatchAction, strings.NewReader(`{"action":"unknown"}`))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(TokenHeader(), token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("invalid watch action status = %d, want 400", resp.StatusCode)
	}
}

