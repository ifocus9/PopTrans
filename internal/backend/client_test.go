package backend

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"translate-plugin/internal/config"
)

func TestTranslateWithLangPayload(t *testing.T) {
	var payloads []map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		payloads = append(payloads, req)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"こんにちは"}}]}`))
	}))
	defer srv.Close()

	client := NewClient(srv.URL)
	if _, err := client.TranslateWithLang(context.Background(), "你好", ""); err != nil {
		t.Fatal(err)
	}
	if _, ok := payloads[0]["target_lang"]; ok {
		t.Fatalf("expected target_lang to be omitted when empty, got %+v", payloads[0])
	}

	res, err := client.TranslateWithLang(context.Background(), "你好", "ja")
	if err != nil {
		t.Fatal(err)
	}
	if res != "こんにちは" {
		t.Fatalf("result = %q, want こんにちは", res)
	}
	if payloads[1]["target_lang"] != "ja" {
		t.Fatalf("target_lang = %v, want ja", payloads[1]["target_lang"])
	}
}

func TestTranslateStreamParsesSSE(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req chatRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if !req.Stream || req.TargetLang != "ja" {
			http.Error(w, "unexpected request", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher, _ := w.(http.Flusher)
		chunks := []string{"こん", "にち", "は"}
		for _, c := range chunks {
			fmt.Fprintf(w, "data: {\"choices\":[{\"delta\":{\"content\":\"%s\"}}]}\n\n", c)
			flusher.Flush()
		}
		fmt.Fprint(w, "data: [DONE]\n\n")
		flusher.Flush()
	}))
	defer srv.Close()

	client := NewClient(srv.URL)
	var got []string
	full, err := client.TranslateStream(context.Background(), "你好", "ja", func(delta string) {
		got = append(got, delta)
	})
	if err != nil {
		t.Fatal(err)
	}
	if full != "こんにちは" {
		t.Fatalf("full = %q, want こんにちは", full)
	}
	if strings.Join(got, "|") != "こん|にち|は" {
		t.Fatalf("chunks = %v, want [こん にち は]", got)
	}
}

func TestTranslateStreamHandlesNon200(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, `{"detail":"not ready"}`, http.StatusServiceUnavailable)
	}))
	defer srv.Close()

	client := NewClient(srv.URL)
	_, err := client.TranslateStream(context.Background(), "hello", "", nil)
	if err == nil || !strings.Contains(err.Error(), "503") {
		t.Fatalf("expected 503 error, got %v", err)
	}
}

func TestTranslateWithOptionsSerializesStyleAndGlossary(t *testing.T) {
	var payloads []map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		payloads = append(payloads, req)
		if req["stream"] == true {
			w.Header().Set("Content-Type", "text/event-stream")
			flusher, _ := w.(http.Flusher)
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"ok\"}}]}\n\n")
			fmt.Fprint(w, "data: [DONE]\n\n")
			flusher.Flush()
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"ok"}}]}`))
	}))
	defer srv.Close()

	client := NewClient(srv.URL)
	opts := TranslateOptions{
		TargetLang: "zh",
		Style:      "academic",
		Glossary:   []config.GlossaryEntry{{Source: "LLM", Target: "大语言模型"}},
	}
	if _, err := client.TranslateWithOptions(context.Background(), "LLM", opts); err != nil {
		t.Fatal(err)
	}
	if payloads[0]["style"] != "academic" {
		t.Fatalf("style = %v, want academic", payloads[0]["style"])
	}
	if _, ok := payloads[0]["glossary"]; !ok {
		t.Fatalf("expected glossary in payload: %+v", payloads[0])
	}

	if _, err := client.TranslateStreamWithOptions(context.Background(), "LLM", TranslateOptions{Style: "default"}, nil); err != nil {
		t.Fatal(err)
	}
	if _, ok := payloads[1]["style"]; ok {
		t.Fatalf("expected default style omitted, got %+v", payloads[1])
	}
	if _, ok := payloads[1]["glossary"]; ok {
		t.Fatalf("expected empty glossary omitted, got %+v", payloads[1])
	}
}

func TestListModelsAndHealthActiveModel(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/health":
			_, _ = w.Write([]byte(`{"status":"ok","translator_ready":true,"active_model":"hy-mt3-1.8b","active_model_path":"Hy-MT3-1.8B-GGUF/Hy-MT3-1.8B-Q4_K_M.gguf"}`))
		case "/v1/models":
			_, _ = w.Write([]byte(`{"object":"list","data":[{"id":"hy-mt3-1.8b","object":"model"},{"id":"custom-q8","object":"model"}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client := NewClient(srv.URL)
	h, err := client.Health(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if h.ActiveModel != "hy-mt3-1.8b" {
		t.Fatalf("ActiveModel = %q, want hy-mt3-1.8b", h.ActiveModel)
	}
	models, err := client.ListModels(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(models, ",") != "hy-mt3-1.8b,custom-q8" {
		t.Fatalf("models = %v, want [hy-mt3-1.8b custom-q8]", models)
	}
}
