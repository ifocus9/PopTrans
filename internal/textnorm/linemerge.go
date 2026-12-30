package textnorm

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

var (
	headingLineRe  = regexp.MustCompile(`^#{1,6}\s+`)
	numberedItemRe = regexp.MustCompile(`^(?:\d+[.)]\s+|\([a-zA-Z0-9]+\)\s+)`)
	bulletPrefixes = []string{"- ", "* ", "• ", "· ", "– ", "— "}
)

// MergeLineBreaks merges hard line wraps commonly produced when copying text
// from PDFs or OCR results while keeping paragraph breaks, headings, list items,
// indented code-like lines, and colon/semicolon-terminated lines intact.
func MergeLineBreaks(text string) string {
	normalized := strings.ReplaceAll(text, "\r\n", "\n")
	normalized = strings.ReplaceAll(normalized, "\r", "\n")
	if !strings.Contains(normalized, "\n") {
		return text
	}

	rawLines := strings.Split(normalized, "\n")
	var paragraphs []string
	var current []string

	flush := func() {
		if len(current) == 0 {
			return
		}
		paragraphs = append(paragraphs, mergeParagraph(current))
		current = current[:0]
	}

	for _, line := range rawLines {
		if strings.TrimSpace(line) == "" {
			flush()
			continue
		}
		current = append(current, strings.TrimRight(line, " \t"))
	}
	flush()

	if len(paragraphs) == 0 {
		return normalized
	}
	return strings.Join(paragraphs, "\n\n")
}

func mergeParagraph(lines []string) string {
	if len(lines) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString(lines[0])
	prev := lines[0]

	for _, next := range lines[1:] {
		prevTrim := strings.TrimSpace(prev)
		nextTrim := strings.TrimSpace(next)

		if shouldPreserveBreak(prevTrim, next) {
			b.WriteByte('\n')
			b.WriteString(next)
			prev = next
			continue
		}

		if shouldJoinHyphenated(prevTrim, nextTrim) {
			cur := b.String()
			cur = strings.TrimSuffix(cur, "-")
			b.Reset()
			b.WriteString(cur)
			b.WriteString(nextTrim)
			prev = nextTrim
			continue
		}

		lastRune, _ := utf8.DecodeLastRuneInString(prevTrim)
		firstRune, _ := utf8.DecodeRuneInString(nextTrim)
		if isCJKOrFullwidth(lastRune) || isCJKOrFullwidth(firstRune) {
			b.WriteString(nextTrim)
		} else {
			b.WriteByte(' ')
			b.WriteString(nextTrim)
		}
		prev = nextTrim
	}

	return b.String()
}

func shouldPreserveBreak(prevTrim, nextRaw string) bool {
	if prevTrim == "" {
		return true
	}
	if strings.HasPrefix(nextRaw, "\t") || strings.HasPrefix(nextRaw, "    ") {
		return true
	}
	nextTrim := strings.TrimSpace(nextRaw)
	if headingLineRe.MatchString(prevTrim) || headingLineRe.MatchString(nextTrim) || numberedItemRe.MatchString(nextTrim) {
		return true
	}
	for _, prefix := range bulletPrefixes {
		if strings.HasPrefix(nextTrim, prefix) {
			return true
		}
	}
	lastRune, _ := utf8.DecodeLastRuneInString(prevTrim)
	switch lastRune {
	case ':', '：', ';', '；':
		return true
	}
	return false
}

func shouldJoinHyphenated(prevTrim, nextTrim string) bool {
	if !strings.HasSuffix(prevTrim, "-") || strings.HasSuffix(prevTrim, "--") {
		return false
	}
	withoutHyphen := strings.TrimSuffix(prevTrim, "-")
	if withoutHyphen == "" {
		return false
	}
	beforeHyphen, _ := utf8.DecodeLastRuneInString(withoutHyphen)
	firstNext, _ := utf8.DecodeRuneInString(nextTrim)
	return isASCIILetter(beforeHyphen) && firstNext >= 'a' && firstNext <= 'z'
}

func isASCIILetter(r rune) bool {
	return (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z')
}

func isCJKOrFullwidth(r rune) bool {
	if r == utf8.RuneError {
		return false
	}
	if unicode.Is(unicode.Han, r) ||
		unicode.Is(unicode.Hiragana, r) ||
		unicode.Is(unicode.Katakana, r) ||
		unicode.Is(unicode.Hangul, r) {
		return true
	}
	return (r >= 0x3000 && r <= 0x303F) || (r >= 0xFF00 && r <= 0xFFEF)
}
