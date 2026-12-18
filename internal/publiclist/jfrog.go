// Package publiclist reads lists of malicious packages that vendors have
// published themselves.
package publiclist

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"malviz/internal/pkgname"
)

// Entry is one package on a public list.
type Entry struct {
	Ecosystem string // canonical
	Name      string
	Key       string // canonical, see pkgname.Key
	// Title is the entry as the list words it.
	Title string
	// Listed is the day the list gives for the entry.
	Listed time.Time
}

// ParseJFrog reads the list JFrog Security Research published on
// research.jfrog.com: src/malicious/malicious-data.json in
// github.com/jfrog/research, an array of {title, platform, date_published}.
// It names packages, not versions, and only the ones JFrog disclosed itself.
// A title is the package name, sometimes followed by a description
// ("log-status - a PII stealer"). A package listed twice keeps its earliest
// day. Entries without a name or a known day are counted as skipped.
func ParseJFrog(data []byte) (entries []Entry, skipped int, err error) {
	var raw []struct {
		Title    string `json:"title"`
		Platform string `json:"platform"`
		Date     string `json:"date_published"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, 0, fmt.Errorf("JFrog list: %w", err)
	}
	at := map[string]int{}
	for _, r := range raw {
		name := titleName(r.Title)
		eco := pkgname.Ecosystem(r.Platform)
		day, derr := time.Parse("2006-01-02", strings.TrimSpace(r.Date))
		if name == "" || eco == "" || derr != nil {
			skipped++
			continue
		}
		e := Entry{Ecosystem: eco, Name: name, Key: pkgname.Key(eco, name), Title: strings.TrimSpace(r.Title), Listed: day}
		id := eco + "\x00" + e.Key
		if i, ok := at[id]; ok {
			if day.Before(entries[i].Listed) {
				entries[i] = e
			}
			continue
		}
		at[id] = len(entries)
		entries = append(entries, e)
	}
	return entries, skipped, nil
}

// titleName takes the package name from a title: what precedes " - ", or
// the first word when the title is a phrase.
func titleName(title string) string {
	t := strings.TrimSpace(title)
	if i := strings.Index(t, " - "); i >= 0 {
		t = strings.TrimSpace(t[:i])
	}
	if f := strings.Fields(t); len(f) > 0 {
		return f[0]
	}
	return ""
}
