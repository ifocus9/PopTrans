package history

import (
	"fmt"
	"testing"
)

func TestStoreAddListAndEmptyNoOp(t *testing.T) {
	store := NewStore(t.TempDir())

	if empty, err := store.List("", false, 0); err != nil || len(empty) != 0 || empty == nil {
		t.Fatalf("expected non-nil empty list, got %#v err=%v", empty, err)
	}
	if _, err := store.Add(Entry{Source: "   ", Result: "abc"}); err != nil {
		t.Fatal(err)
	}
	if list, _ := store.List("", false, 0); len(list) != 0 {
		t.Fatalf("expected blank source to be ignored, got %d items", len(list))
	}

	first, err := store.Add(Entry{Source: "hello", Result: "你好", Origin: "workbench", CreatedAt: 100})
	if err != nil {
		t.Fatal(err)
	}
	second, err := store.Add(Entry{Source: "world", Result: "世界", Origin: "ocr", TargetLang: "zh", CreatedAt: 200})
	if err != nil {
		t.Fatal(err)
	}

	list, err := store.List("", false, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 || list[0].ID != second.ID || list[1].ID != first.ID {
		t.Fatalf("expected newest-first order, got %+v", list)
	}
}

func TestStoreDeduplicationPreservesStarred(t *testing.T) {
	store := NewStore(t.TempDir())

	e1, err := store.Add(Entry{Source: "API", Result: "接口", TargetLang: "zh", Style: "technical", Origin: "selection", CreatedAt: 100})
	if err != nil {
		t.Fatal(err)
	}
	if starred, err := store.ToggleStar(e1.ID); err != nil || !starred {
		t.Fatalf("expected starred=true, got %t err=%v", starred, err)
	}
	if _, err := store.Add(Entry{Source: "other", Result: "其他", CreatedAt: 150}); err != nil {
		t.Fatal(err)
	}

	promoted, err := store.Add(Entry{Source: "API", Result: "应用程序接口", TargetLang: "zh", Style: "technical", Origin: "workbench", CreatedAt: 200})
	if err != nil {
		t.Fatal(err)
	}
	if promoted.ID != e1.ID || !promoted.Starred || promoted.Result != "应用程序接口" {
		t.Fatalf("unexpected promoted entry: %+v", promoted)
	}

	list, err := store.List("", false, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 || list[0].ID != e1.ID || list[0].Origin != "workbench" {
		t.Fatalf("expected deduplicated entry promoted to top, got %+v", list)
	}
}

func TestStorePruningKeepsStarredEntries(t *testing.T) {
	store := NewStore(t.TempDir())
	store.maxUnstarred = 3

	starred, err := store.Add(Entry{Source: "keep", Result: "保留"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.ToggleStar(starred.ID); err != nil {
		t.Fatal(err)
	}

	for i := range 5 {
		if _, err := store.Add(Entry{Source: fmt.Sprintf("item-%d", i), Result: fmt.Sprintf("译-%d", i)}); err != nil {
			t.Fatal(err)
		}
	}

	list, err := store.List("", false, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 4 {
		t.Fatalf("expected 1 starred + 3 unstarred = 4 items, got %d: %+v", len(list), list)
	}
	foundStarred := false
	for _, item := range list {
		if item.ID == starred.ID && item.Starred {
			foundStarred = true
		}
	}
	if !foundStarred {
		t.Fatalf("starred entry was pruned unexpectedly: %+v", list)
	}
}

func TestStoreSearchDeleteAndClear(t *testing.T) {
	store := NewStore(t.TempDir())

	a, _ := store.Add(Entry{Source: "OpenAI API", Result: "开放接口"})
	b, _ := store.Add(Entry{Source: "Local LLM", Result: "本地大模型"})
	c, _ := store.Add(Entry{Source: "Privacy First", Result: "隐私优先"})
	_, _ = store.ToggleStar(b.ID)

	res, err := store.List("openai", false, 10)
	if err != nil || len(res) != 1 || res[0].ID != a.ID {
		t.Fatalf("unexpected search result: %+v err=%v", res, err)
	}

	starredRes, err := store.List("本地", true, 10)
	if err != nil || len(starredRes) != 1 || starredRes[0].ID != b.ID {
		t.Fatalf("unexpected starred search result: %+v err=%v", starredRes, err)
	}

	if err := store.Delete(c.ID); err != nil {
		t.Fatal(err)
	}
	if list, _ := store.List("", false, 0); len(list) != 2 {
		t.Fatalf("expected 2 entries after delete, got %d", len(list))
	}

	if err := store.Clear(true); err != nil {
		t.Fatal(err)
	}
	kept, _ := store.List("", false, 0)
	if len(kept) != 1 || kept[0].ID != b.ID {
		t.Fatalf("expected only starred entry kept, got %+v", kept)
	}

	if err := store.Clear(false); err != nil {
		t.Fatal(err)
	}
	all, _ := store.List("", false, 0)
	if len(all) != 0 {
		t.Fatalf("expected empty store after Clear(false), got %+v", all)
	}
}
