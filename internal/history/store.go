package history

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	HistoryFilename     = "history.json"
	DefaultMaxUnstarred = 500
)

// Entry represents a single persisted translation history record.
type Entry struct {
	ID         string `json:"id"`
	Source     string `json:"source"`
	Result     string `json:"result"`
	TargetLang string `json:"target_lang,omitempty"`
	Style      string `json:"style,omitempty"`
	Origin     string `json:"origin,omitempty"` // "workbench" | "selection" | "ocr"
	Starred    bool   `json:"starred"`
	CreatedAt  int64  `json:"created_at"` // Unix milliseconds
}

// Store persists translation history atomically to history.json inside baseDir.
// Entries are reloaded on every mutation so the Go host and Wails UI processes
// share the same file without stale in-memory copies.
type Store struct {
	baseDir      string
	maxUnstarred int
	mu           sync.Mutex
}

// NewStore returns a history store rooted at baseDir with DefaultMaxUnstarred.
func NewStore(baseDir string) *Store {
	return &Store{
		baseDir:      baseDir,
		maxUnstarred: DefaultMaxUnstarred,
	}
}

// Path returns the full path to history.json.
func (s *Store) Path() string {
	return filepath.Join(s.baseDir, HistoryFilename)
}

func (s *Store) loadLocked() ([]Entry, error) {
	data, err := os.ReadFile(s.Path())
	if errors.Is(err, os.ErrNotExist) {
		return []Entry{}, nil
	}
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(string(data)) == "" {
		return []Entry{}, nil
	}
	var entries []Entry
	if err := json.Unmarshal(data, &entries); err != nil {
		return nil, err
	}
	if entries == nil {
		return []Entry{}, nil
	}
	return entries, nil
}

func (s *Store) saveLocked(entries []Entry) error {
	if entries == nil {
		entries = []Entry{}
	}
	if err := os.MkdirAll(s.baseDir, 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(entries, "", "  ")
	if err != nil {
		return err
	}
	tmpPath := s.Path() + ".tmp"
	if err := os.WriteFile(tmpPath, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmpPath, s.Path())
}

// Add inserts or promotes a translation entry. Duplicate entries sharing the
// same (Source, TargetLang, Style) are moved to the top while preserving Starred.
// Pruning keeps all starred entries and at most maxUnstarred unstarred entries.
func (s *Store) Add(entry Entry) (Entry, error) {
	entry.Source = strings.TrimSpace(entry.Source)
	entry.Result = strings.TrimSpace(entry.Result)
	entry.TargetLang = strings.TrimSpace(entry.TargetLang)
	entry.Style = strings.TrimSpace(entry.Style)
	if entry.Style == "default" {
		entry.Style = ""
	}
	entry.Origin = strings.TrimSpace(entry.Origin)
	if entry.Source == "" || entry.Result == "" {
		return Entry{}, nil
	}
	if entry.CreatedAt <= 0 {
		entry.CreatedAt = time.Now().UnixMilli()
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	entries, err := s.loadLocked()
	if err != nil {
		return Entry{}, err
	}

	matchIdx := -1
	for i, existing := range entries {
		if existing.Source == entry.Source &&
			existing.TargetLang == entry.TargetLang &&
			normalizeStoredStyle(existing.Style) == entry.Style {
			matchIdx = i
			break
		}
	}

	if matchIdx >= 0 {
		existing := entries[matchIdx]
		entry.ID = existing.ID
		entry.Starred = existing.Starred
		if entry.Origin == "" {
			entry.Origin = existing.Origin
		}
		entries = append(entries[:matchIdx], entries[matchIdx+1:]...)
	} else {
		entry.ID = newEntryID()
	}

	updated := make([]Entry, 0, len(entries)+1)
	updated = append(updated, entry)
	unstarredCount := 0
	if !entry.Starred {
		unstarredCount = 1
	}
	for _, item := range entries {
		if item.Starred {
			updated = append(updated, item)
			continue
		}
		if s.maxUnstarred > 0 && unstarredCount >= s.maxUnstarred {
			continue
		}
		unstarredCount++
		updated = append(updated, item)
	}

	if err := s.saveLocked(updated); err != nil {
		return Entry{}, err
	}
	return entry, nil
}

// List returns matching entries ordered newest first. Never returns nil.
func (s *Store) List(query string, starredOnly bool, limit int) ([]Entry, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	entries, err := s.loadLocked()
	if err != nil {
		return nil, err
	}

	q := strings.ToLower(strings.TrimSpace(query))
	filtered := make([]Entry, 0, len(entries))
	for _, item := range entries {
		if starredOnly && !item.Starred {
			continue
		}
		if q != "" {
			if !strings.Contains(strings.ToLower(item.Source), q) &&
				!strings.Contains(strings.ToLower(item.Result), q) {
				continue
			}
		}
		filtered = append(filtered, item)
		if limit > 0 && len(filtered) >= limit {
			break
		}
	}
	return filtered, nil
}

// ToggleStar flips the starred state for the entry with the given id.
func (s *Store) ToggleStar(id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	entries, err := s.loadLocked()
	if err != nil {
		return false, err
	}
	for i := range entries {
		if entries[i].ID == id {
			entries[i].Starred = !entries[i].Starred
			if err := s.saveLocked(entries); err != nil {
				return false, err
			}
			return entries[i].Starred, nil
		}
	}
	return false, fmt.Errorf("history entry not found: %s", id)
}

// Delete removes the entry with the given id if present.
func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	entries, err := s.loadLocked()
	if err != nil {
		return err
	}
	filtered := make([]Entry, 0, len(entries))
	for _, item := range entries {
		if item.ID == id {
			continue
		}
		filtered = append(filtered, item)
	}
	return s.saveLocked(filtered)
}

// Clear removes history records, keeping starred entries when keepStarred is true.
func (s *Store) Clear(keepStarred bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if !keepStarred {
		return s.saveLocked([]Entry{})
	}
	entries, err := s.loadLocked()
	if err != nil {
		return err
	}
	kept := make([]Entry, 0, len(entries))
	for _, item := range entries {
		if item.Starred {
			kept = append(kept, item)
		}
	}
	return s.saveLocked(kept)
}

func normalizeStoredStyle(style string) string {
	s := strings.TrimSpace(style)
	if s == "default" {
		return ""
	}
	return s
}

func newEntryID() string {
	var buf [8]byte
	if _, err := rand.Read(buf[:]); err == nil {
		return hex.EncodeToString(buf[:])
	}
	return fmt.Sprintf("%d", time.Now().UnixNano())
}
