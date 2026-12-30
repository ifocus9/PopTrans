package uidaemon

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestEndpointRoundTrip(t *testing.T) {
	dir := t.TempDir()
	endpoint := Endpoint{
		URL:   "http://127.0.0.1:12345",
		Token: "abc",
		PID:   42,
	}
	if err := WriteEndpoint(dir, endpoint); err != nil {
		t.Fatal(err)
	}
	got, err := ReadEndpoint(dir)
	if err != nil {
		t.Fatal(err)
	}
	if got.URL != endpoint.URL || got.Token != endpoint.Token || got.PID != endpoint.PID {
		t.Fatalf("unexpected endpoint: %+v", got)
	}
	if EndpointPath(dir) != filepath.Join(dir, "translate-ui-endpoint.json") {
		t.Fatal("unexpected endpoint path")
	}
	RemoveEndpoint(dir)
}

func TestResultPayloadStreamingAndTargetLangJSON(t *testing.T) {
	payload := ResultPayload{
		Source:     "hello",
		Result:     "你好",
		Loading:    true,
		Streaming:  true,
		TargetLang: "zh",
	}
	data, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	var decoded ResultPayload
	if err := json.Unmarshal(data, &decoded); err != nil {
		t.Fatal(err)
	}
	if !decoded.Streaming || decoded.TargetLang != "zh" || decoded.Result != "你好" {
		t.Fatalf("unexpected decoded payload: %+v", decoded)
	}
}

func TestResultPayloadWatchFieldsJSON(t *testing.T) {
	payload := ResultPayload{
		Source:      "Press E",
		Result:      "按 E 键",
		Watching:    true,
		WatchPaused: true,
		WatchRect:   &WatchRect{Left: 100, Top: 200, Right: 500, Bottom: 320},
	}
	data, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	var decoded ResultPayload
	if err := json.Unmarshal(data, &decoded); err != nil {
		t.Fatal(err)
	}
	if !decoded.Watching || !decoded.WatchPaused || decoded.WatchRect == nil {
		t.Fatalf("unexpected watch payload: %+v", decoded)
	}
	if decoded.WatchRect.Left != 100 || decoded.WatchRect.Top != 200 || decoded.WatchRect.Right != 500 || decoded.WatchRect.Bottom != 320 {
		t.Fatalf("unexpected watch rect: %+v", decoded.WatchRect)
	}
}
