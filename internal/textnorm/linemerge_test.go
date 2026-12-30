package textnorm

import "testing"

func TestMergeLineBreaksSingleLineUnchanged(t *testing.T) {
	in := "Hello world without newlines."
	if got := MergeLineBreaks(in); got != in {
		t.Fatalf("got %q, want %q", got, in)
	}
}

func TestMergeLineBreaksEnglishParagraph(t *testing.T) {
	in := "Large language models\ncan run completely offline\non consumer hardware."
	want := "Large language models can run completely offline on consumer hardware."
	if got := MergeLineBreaks(in); got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestMergeLineBreaksHyphenatedWords(t *testing.T) {
	in := "This is an inter-\nnational standard for trans-\nlation."
	want := "This is an international standard for translation."
	if got := MergeLineBreaks(in); got != want {
		t.Fatalf("got %q, want %q", got, want)
	}

	doubleDash := "foo --\nbar"
	wantDouble := "foo -- bar"
	if got := MergeLineBreaks(doubleDash); got != wantDouble {
		t.Fatalf("got %q, want %q", got, wantDouble)
	}
}

func TestMergeLineBreaksChineseParagraph(t *testing.T) {
	in := "本地离线翻译\n无需联网即可\n保护隐私安全。"
	want := "本地离线翻译无需联网即可保护隐私安全。"
	if got := MergeLineBreaks(in); got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestMergeLineBreaksPreservesParagraphsAndLists(t *testing.T) {
	in := "# Title\nFirst line\nsecond line.\r\n\r\nNote:\n- item one\n- item two\n1. step one\n2) step two"
	want := "# Title\nFirst line second line.\n\nNote:\n- item one\n- item two\n1. step one\n2) step two"
	if got := MergeLineBreaks(in); got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestMergeLineBreaksPreservesIndentedCode(t *testing.T) {
	in := "Example:\n    fmt.Println(1)\n    fmt.Println(2)"
	want := "Example:\n    fmt.Println(1)\n    fmt.Println(2)"
	if got := MergeLineBreaks(in); got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}
