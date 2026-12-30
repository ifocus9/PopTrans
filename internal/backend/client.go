package backend

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"strings"
	"time"

	"translate-plugin/internal/config"
)

type Client struct {
	baseURL      string
	httpClient   *http.Client
	streamClient *http.Client
}

type Health struct {
	Status           string         `json:"status"`
	TranslatorReady  bool           `json:"translator_ready"`
	TranslatorStatus string         `json:"translator_status"`
	ActiveModel      string         `json:"active_model,omitempty"`
	ActiveModelPath  string         `json:"active_model_path,omitempty"`
	OCRLoaded        bool           `json:"ocr_loaded"`
	DeviceInfo       map[string]any `json:"device_info,omitempty"`
}

type modelsListResponse struct {
	Object string `json:"object"`
	Data   []struct {
		ID string `json:"id"`
	} `json:"data"`
}

// ListModels fetches model IDs from the OpenAI-compatible GET /v1/models endpoint.
func (c *Client) ListModels(ctx context.Context) ([]string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/v1/models", nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("models status: %s body: %s", resp.Status, string(body))
	}
	var decoded modelsListResponse
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(decoded.Data))
	for _, item := range decoded.Data {
		if item.ID != "" {
			ids = append(ids, item.ID)
		}
	}
	return ids, nil
}

// TranslateOptions configures optional target language, style preset, and glossary.
type TranslateOptions struct {
	TargetLang string
	Style      string
	Glossary   []config.GlossaryEntry
}

type chatRequest struct {
	Messages   []chatMessage          `json:"messages"`
	Stream     bool                   `json:"stream"`
	TargetLang string                 `json:"target_lang,omitempty"`
	Style      string                 `json:"style,omitempty"`
	Glossary   []config.GlossaryEntry `json:"glossary,omitempty"`
}

type chatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type chatResponse struct {
	Choices []struct {
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	} `json:"choices"`
}

type ocrResponse struct {
	Text  string   `json:"text"`
	Lines []string `json:"lines"`
	Scale float64  `json:"scale"`
}

type OCRTranslateResult struct {
	SourceText  string   `json:"source_text"`
	Translation string   `json:"translation"`
	Lines       []string `json:"lines"`
	Scale       float64  `json:"scale"`
}

func NewClient(baseURL string) *Client {
	streamTransport := http.DefaultTransport.(*http.Transport).Clone()
	streamTransport.ResponseHeaderTimeout = 35 * time.Second
	return &Client{
		baseURL: baseURL,
		httpClient: &http.Client{
			Timeout: 35 * time.Second,
		},
		streamClient: &http.Client{
			Timeout:   0,
			Transport: streamTransport,
		},
	}
}

func (c *Client) Health(ctx context.Context) (Health, error) {
	var health Health
	startedAt := time.Now()
	log.Printf("backend health request start: %s/health", c.baseURL)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/health", nil)
	if err != nil {
		log.Printf("backend health request build failed: %v", err)
		return health, err
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		log.Printf("backend health request failed after %s: %v", time.Since(startedAt), err)
		return health, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		log.Printf("backend health non-200 after %s: status=%s body=%s", time.Since(startedAt), resp.Status, string(body))
		return health, fmt.Errorf("health status: %s body: %s", resp.Status, string(body))
	}

	if err := json.NewDecoder(resp.Body).Decode(&health); err != nil {
		log.Printf("backend health decode failed after %s: %v", time.Since(startedAt), err)
		return health, err
	}

	log.Printf(
		"backend health ok after %s: status=%s translator_ready=%t translator_status=%q ocr_loaded=%t",
		time.Since(startedAt),
		health.Status,
		health.TranslatorReady,
		health.TranslatorStatus,
		health.OCRLoaded,
	)
	return health, nil
}

func (c *Client) Translate(ctx context.Context, text string) (string, error) {
	return c.TranslateWithOptions(ctx, text, TranslateOptions{})
}

func (c *Client) TranslateWithLang(ctx context.Context, text, targetLang string) (string, error) {
	return c.TranslateWithOptions(ctx, text, TranslateOptions{TargetLang: targetLang})
}

func normalizeRequestStyle(raw string) string {
	s := config.NormalizeTranslationStyle(raw)
	if s == "default" {
		return ""
	}
	return s
}

func (c *Client) TranslateWithOptions(ctx context.Context, text string, opts TranslateOptions) (string, error) {
	startedAt := time.Now()
	style := normalizeRequestStyle(opts.Style)
	glossary := config.NormalizeGlossary(opts.Glossary)
	log.Printf("backend translate request start: chars=%d target_lang=%q style=%q glossary=%d preview=%q", len(text), opts.TargetLang, style, len(glossary), previewText(text, 120))
	payload := chatRequest{
		Messages: []chatMessage{{
			Role:    "user",
			Content: text,
		}},
		Stream:     false,
		TargetLang: strings.TrimSpace(opts.TargetLang),
		Style:      style,
		Glossary:   glossary,
	}

	body, err := json.Marshal(payload)
	if err != nil {
		log.Printf("backend translate marshal failed: %v", err)
		return "", err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/v1/chat/completions", bytes.NewReader(body))
	if err != nil {
		log.Printf("backend translate request build failed: %v", err)
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		log.Printf("backend translate request failed after %s: %v", time.Since(startedAt), err)
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		log.Printf("backend translate non-200 after %s: status=%s body=%s", time.Since(startedAt), resp.Status, string(body))
		return "", fmt.Errorf("translate status: %s body: %s", resp.Status, string(body))
	}

	var decoded chatResponse
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		log.Printf("backend translate decode failed after %s: %v", time.Since(startedAt), err)
		return "", err
	}

	if len(decoded.Choices) == 0 {
		log.Printf("backend translate empty choices after %s", time.Since(startedAt))
		return "", errors.New("translate response missing choices")
	}

	result := strings.TrimSpace(decoded.Choices[0].Message.Content)
	log.Printf("backend translate success after %s: result_chars=%d preview=%q", time.Since(startedAt), len(result), previewText(result, 120))
	return result, nil
}

type chatStreamChunk struct {
	Choices []struct {
		Delta struct {
			Content string `json:"content"`
		} `json:"delta"`
	} `json:"choices"`
}

// TranslateStream streams translation deltas via the SSE /v1/chat/completions
// endpoint. Total request duration is bounded by ctx rather than a fixed client timeout.
func (c *Client) TranslateStream(ctx context.Context, text, targetLang string, onChunk func(delta string)) (string, error) {
	return c.TranslateStreamWithOptions(ctx, text, TranslateOptions{TargetLang: targetLang}, onChunk)
}

// TranslateStreamWithOptions streams translation deltas with optional style and glossary.
func (c *Client) TranslateStreamWithOptions(ctx context.Context, text string, opts TranslateOptions, onChunk func(delta string)) (string, error) {
	startedAt := time.Now()
	style := normalizeRequestStyle(opts.Style)
	glossary := config.NormalizeGlossary(opts.Glossary)
	log.Printf("backend translate stream start: chars=%d target_lang=%q style=%q glossary=%d preview=%q", len(text), opts.TargetLang, style, len(glossary), previewText(text, 120))
	payload := chatRequest{
		Messages: []chatMessage{{
			Role:    "user",
			Content: text,
		}},
		Stream:     true,
		TargetLang: strings.TrimSpace(opts.TargetLang),
		Style:      style,
		Glossary:   glossary,
	}

	body, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/v1/chat/completions", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")

	client := c.streamClient
	if client == nil {
		client = c.httpClient
	}
	resp, err := client.Do(req)
	if err != nil {
		log.Printf("backend translate stream request failed after %s: %v", time.Since(startedAt), err)
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		errBody, _ := io.ReadAll(resp.Body)
		log.Printf("backend translate stream non-200 after %s: status=%s body=%s", time.Since(startedAt), resp.Status, string(errBody))
		return "", fmt.Errorf("translate stream status: %s body: %s", resp.Status, string(errBody))
	}

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	var builder strings.Builder
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "" {
			continue
		}
		if data == "[DONE]" {
			break
		}
		var chunk chatStreamChunk
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			continue
		}
		if len(chunk.Choices) == 0 {
			continue
		}
		delta := chunk.Choices[0].Delta.Content
		if delta == "" {
			continue
		}
		builder.WriteString(delta)
		if onChunk != nil {
			onChunk(delta)
		}
	}
	if err := scanner.Err(); err != nil {
		log.Printf("backend translate stream scan failed after %s: %v", time.Since(startedAt), err)
		return "", err
	}

	result := strings.TrimSpace(builder.String())
	if result == "" {
		return "", errors.New("translate stream returned empty result")
	}
	log.Printf("backend translate stream success after %s: result_chars=%d preview=%q", time.Since(startedAt), len(result), previewText(result, 120))
	return result, nil
}

func (c *Client) OCRImage(ctx context.Context, imageBytes []byte) (string, error) {
	startedAt := time.Now()
	log.Printf("backend ocr request start: bytes=%d", len(imageBytes))

	body, contentType, err := multipartImageBody(imageBytes)
	if err != nil {
		return "", err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/api/v1/ocr", body)
	if err != nil {
		log.Printf("backend ocr request build failed: %v", err)
		return "", err
	}
	req.Header.Set("Content-Type", contentType)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		log.Printf("backend ocr request failed after %s: %v", time.Since(startedAt), err)
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		log.Printf("backend ocr non-200 after %s: status=%s body=%s", time.Since(startedAt), resp.Status, string(body))
		return "", fmt.Errorf("ocr status: %s body: %s", resp.Status, string(body))
	}

	var decoded ocrResponse
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		log.Printf("backend ocr decode failed after %s: %v", time.Since(startedAt), err)
		return "", err
	}

	log.Printf("backend ocr success after %s: chars=%d preview=%q", time.Since(startedAt), len(decoded.Text), previewText(decoded.Text, 120))
	return decoded.Text, nil
}

func (c *Client) OCRTranslateImage(ctx context.Context, imageBytes []byte) (OCRTranslateResult, error) {
	var decoded OCRTranslateResult
	startedAt := time.Now()
	log.Printf("backend ocr_translate request start: bytes=%d", len(imageBytes))

	body, contentType, err := multipartImageBody(imageBytes)
	if err != nil {
		return decoded, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/api/v1/ocr_translate", body)
	if err != nil {
		log.Printf("backend ocr_translate request build failed: %v", err)
		return decoded, err
	}
	req.Header.Set("Content-Type", contentType)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		log.Printf("backend ocr_translate request failed after %s: %v", time.Since(startedAt), err)
		return decoded, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		log.Printf("backend ocr_translate non-200 after %s: status=%s body=%s", time.Since(startedAt), resp.Status, string(body))
		return decoded, fmt.Errorf("ocr translate status: %s body: %s", resp.Status, string(body))
	}

	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		log.Printf("backend ocr_translate decode failed after %s: %v", time.Since(startedAt), err)
		return decoded, err
	}

	log.Printf(
		"backend ocr_translate success after %s: source_chars=%d result_chars=%d source_preview=%q result_preview=%q",
		time.Since(startedAt),
		len(decoded.SourceText),
		len(decoded.Translation),
		previewText(decoded.SourceText, 80),
		previewText(decoded.Translation, 80),
	)
	return decoded, nil
}

func detectImageFormat(data []byte) (mimeType, ext string) {
	if len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP" {
		return "image/webp", ".webp"
	}
	if len(data) >= 2 && data[0] == 'B' && data[1] == 'M' {
		return "image/bmp", ".bmp"
	}
	detected := http.DetectContentType(data)
	switch detected {
	case "image/jpeg":
		return "image/jpeg", ".jpg"
	case "image/gif":
		return "image/gif", ".gif"
	case "image/png":
		return "image/png", ".png"
	case "image/webp":
		return "image/webp", ".webp"
	case "image/bmp":
		return "image/bmp", ".bmp"
	default:
		if strings.HasPrefix(detected, "image/") {
			return detected, ".img"
		}
		return "image/png", ".png"
	}
}

func multipartImageBody(imgBytes []byte) (*bytes.Buffer, string, error) {
	mimeType, ext := detectImageFormat(imgBytes)
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	header := make(textproto.MIMEHeader)
	header.Set("Content-Disposition", fmt.Sprintf(`form-data; name="file"; filename="image%s"`, ext))
	header.Set("Content-Type", mimeType)
	part, err := writer.CreatePart(header)
	if err != nil {
		return nil, "", err
	}
	if _, err := part.Write(imgBytes); err != nil {
		return nil, "", err
	}
	if err := writer.Close(); err != nil {
		return nil, "", err
	}
	return &body, writer.FormDataContentType(), nil
}

func previewText(text string, limit int) string {
	text = bytes.NewBufferString(text).String()
	if len(text) <= limit {
		return text
	}
	return text[:limit] + "..."
}
