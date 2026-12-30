package watch

import (
	"bytes"
	"errors"
	"image/png"
	"math"
	"strings"
	"unicode"
)

// DefaultFrameDiffThreshold is the mean absolute luminance difference (0..1)
// across the sampled grid required to treat a frame as changed.
const DefaultFrameDiffThreshold = 0.015

// FrameChanged reports whether currPNG differs visually from prevPNG enough to
// justify running OCR. Byte-identical frames return false without decoding.
func FrameChanged(prevPNG, currPNG []byte, threshold float64) (bool, error) {
	if len(currPNG) == 0 {
		return false, errors.New("empty current frame")
	}
	if len(prevPNG) == 0 {
		return true, nil
	}
	if bytes.Equal(prevPNG, currPNG) {
		return false, nil
	}

	prevImg, err := png.Decode(bytes.NewReader(prevPNG))
	if err != nil {
		return false, err
	}
	currImg, err := png.Decode(bytes.NewReader(currPNG))
	if err != nil {
		return false, err
	}

	pb := prevImg.Bounds()
	cb := currImg.Bounds()
	w, h := pb.Dx(), pb.Dy()
	if w <= 0 || h <= 0 || cb.Dx() != w || cb.Dy() != h {
		return true, nil
	}

	if threshold <= 0 {
		threshold = DefaultFrameDiffThreshold
	}

	cols := min(32, w)
	rows := min(16, h)

	var totalDiff float64
	samples := cols * rows
	for row := range rows {
		sy := (row*h + h/2) / rows
		if sy >= h {
			sy = h - 1
		}
		for col := range cols {
			sx := (col*w + w/2) / cols
			if sx >= w {
				sx = w - 1
			}
			pr, pg, pbVal, _ := prevImg.At(pb.Min.X+sx, pb.Min.Y+sy).RGBA()
			cr, cg, cbVal, _ := currImg.At(cb.Min.X+sx, cb.Min.Y+sy).RGBA()
			pl := (0.299*float64(pr) + 0.587*float64(pg) + 0.114*float64(pbVal)) / 65535.0
			cl := (0.299*float64(cr) + 0.587*float64(cg) + 0.114*float64(cbVal)) / 65535.0
			totalDiff += math.Abs(pl - cl)
		}
	}

	mad := totalDiff / float64(samples)
	return mad >= threshold, nil
}

// TextMeaningfullyChanged reports whether OCR output changed enough to warrant
// re-running translation, ignoring whitespace and pure punctuation jitter.
func TextMeaningfullyChanged(prev, curr string) bool {
	normPrev := normalizeWatchText(prev)
	normCurr := normalizeWatchText(curr)
	if normCurr == "" {
		return false
	}
	if normPrev == "" {
		return true
	}
	if normPrev == normCurr {
		return false
	}

	prevSkel := alphanumericSkeleton(normPrev)
	currSkel := alphanumericSkeleton(normCurr)
	if currSkel != "" && prevSkel == currSkel {
		return false
	}
	return true
}

func normalizeWatchText(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	var b strings.Builder
	b.Grow(len(s))
	lastSpace := false
	for _, r := range s {
		switch r {
		case '“', '”':
			r = '"'
		case '‘', '’':
			r = '\''
		case '—', '–':
			r = '-'
		}
		if unicode.IsSpace(r) {
			if !lastSpace {
				b.WriteByte(' ')
				lastSpace = true
			}
			continue
		}
		lastSpace = false
		b.WriteRune(r)
	}
	return strings.TrimSpace(b.String())
}

func alphanumericSkeleton(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			b.WriteRune(unicode.ToLower(r))
		}
	}
	return b.String()
}
