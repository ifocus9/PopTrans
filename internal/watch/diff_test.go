package watch

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"testing"
)

func makeSolidPNG(t *testing.T, w, h int, c color.RGBA, block *image.Rectangle, blockColor color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			if block != nil && image.Pt(x, y).In(*block) {
				img.SetRGBA(x, y, blockColor)
			} else {
				img.SetRGBA(x, y, c)
			}
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestFrameChanged(t *testing.T) {
	base := makeSolidPNG(t, 64, 32, color.RGBA{R: 20, G: 20, B: 20, A: 255}, nil, color.RGBA{})

	// Empty current frame returns error.
	if _, err := FrameChanged(base, nil, DefaultFrameDiffThreshold); err == nil {
		t.Fatal("expected error for empty current frame")
	}

	// First frame always triggers.
	if changed, err := FrameChanged(nil, base, DefaultFrameDiffThreshold); err != nil || !changed {
		t.Fatalf("first frame = (%t, %v), want (true, nil)", changed, err)
	}

	// Byte-identical frames return false.
	if changed, err := FrameChanged(base, append([]byte(nil), base...), DefaultFrameDiffThreshold); err != nil || changed {
		t.Fatalf("identical frame = (%t, %v), want (false, nil)", changed, err)
	}

	// Tiny luminance shift below threshold returns false.
	slight := makeSolidPNG(t, 64, 32, color.RGBA{R: 22, G: 22, B: 22, A: 255}, nil, color.RGBA{})
	if changed, err := FrameChanged(base, slight, DefaultFrameDiffThreshold); err != nil || changed {
		t.Fatalf("tiny noise frame = (%t, %v), want (false, nil)", changed, err)
	}

	// Clear subtitle/block change returns true.
	block := image.Rect(10, 10, 50, 26)
	updated := makeSolidPNG(t, 64, 32, color.RGBA{R: 20, G: 20, B: 20, A: 255}, &block, color.RGBA{R: 245, G: 245, B: 245, A: 255})
	if changed, err := FrameChanged(base, updated, DefaultFrameDiffThreshold); err != nil || !changed {
		t.Fatalf("changed block frame = (%t, %v), want (true, nil)", changed, err)
	}

	// Different dimensions return true.
	resized := makeSolidPNG(t, 32, 32, color.RGBA{R: 20, G: 20, B: 20, A: 255}, nil, color.RGBA{})
	if changed, err := FrameChanged(base, resized, DefaultFrameDiffThreshold); err != nil || !changed {
		t.Fatalf("resized frame = (%t, %v), want (true, nil)", changed, err)
	}

	// Invalid PNG returns error.
	if _, err := FrameChanged(base, []byte("not-a-png"), DefaultFrameDiffThreshold); err == nil {
		t.Fatal("expected error for invalid PNG")
	}
}

func TestTextMeaningfullyChanged(t *testing.T) {
	cases := []struct {
		name string
		prev string
		curr string
		want bool
	}{
		{"empty curr ignored", "hello", "   \n ", false},
		{"first text triggers", "", "Hello world", true},
		{"identical", "Hello world", "Hello world", false},
		{"whitespace and quote jitter", "“Hello”   world\n!", "\"Hello\" world!", false},
		{"punctuation jitter", "Wait a second...", "Wait a second..", false},
		{"cjk punctuation jitter", "你好，世界。", "你好世界!", false},
		{"real word change", "Press E to open", "Press F to close", true},
		{"single digit change", "Score: 100", "Score: 200", true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := TextMeaningfullyChanged(tc.prev, tc.curr); got != tc.want {
				t.Fatalf("TextMeaningfullyChanged(%q, %q) = %t, want %t", tc.prev, tc.curr, got, tc.want)
			}
		})
	}
}
