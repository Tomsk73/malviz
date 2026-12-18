// Package blocklist reads Chainguard's global malware and greyware block
// list: every package version, or whole package, that Chainguard Libraries
// withholds from all organizations.
//
// The list is served by the platform API's Malware.ListBlockList
// (chainguard.dev/sdk, proto/platform/libraries/v1), over REST at
// /libraries/v1/malware/blocklist. Without deduplicate_results it has one
// row per source that flagged a coordinate, each with its own time: a
// version Chainguard caught itself and that the MAL-ID database listed later
// has a row for each.
package blocklist

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"strings"
	"time"

	"malviz/internal/pkgname"
)

// Entry is one row of the block list.
type Entry struct {
	Ecosystem string // canonical
	Name      string // as the list writes it
	Key       string // canonical, see pkgname.Key
	// Version is the blocked version, empty for a block on the whole package.
	Version     string
	VersionKey  string
	PackageWide bool
	// Source is where the row came from: "chainguard" for its own verdicts,
	// "osv" for a report of the MAL-ID database, and so on.
	Source string
	// RefID is the MAL-ID the row names, or empty.
	RefID string
	// BlockedAt is when the row was added to the list.
	BlockedAt time.Time
	// Signals are the reasons given, from a fixed vocabulary ("Malicious
	// install script", "Detected as greyware").
	Signals     []string
	Description string
	// Class is "malware", "greyware" or "unclassified": see Classify.
	Class string
}

// item is a row as the API returns it.
type item struct {
	PackageName string   `json:"packageName"`
	Version     string   `json:"version"`
	Scope       string   `json:"scope"`
	MalID       string   `json:"malid"`
	Source      string   `json:"source"`
	BlockedAt   string   `json:"blockedAt"`
	Ecosystem   string   `json:"ecosystem"`
	Reason      []string `json:"reason"`
	Description string   `json:"description"`
}

// Page is one response of the API.
type Page struct {
	Entries []Entry
	// Next is the token for the following page, empty on the last.
	Next string
	// Total is how many rows match the request across all pages.
	Total int64
	// Synced is when the list this page was drawn from was current.
	Synced time.Time
	// Stale says the server answered from a list it knows to be out of date.
	Stale bool
	// Dropped counts rows left out because they name no package.
	Dropped int
}

type pageDoc struct {
	Items         []item          `json:"items"`
	NextPageToken string          `json:"nextPageToken"`
	TotalCount    json.RawMessage `json:"totalCount"`
	SyncedAt      string          `json:"syncedAt"`
	Stale         bool            `json:"stale"`
}

// int64 fields arrive as JSON strings ("544386"), as protobuf's JSON mapping
// writes them; a number is accepted too.
func parseCount(raw json.RawMessage) int64 {
	s := strings.Trim(strings.TrimSpace(string(raw)), `"`)
	n, _ := strconv.ParseInt(s, 10, 64)
	return n
}

func parseTime(s string) time.Time {
	if s == "" {
		return time.Time{}
	}
	t, err := time.Parse(time.RFC3339Nano, s)
	if err != nil {
		return time.Time{}
	}
	return t.UTC()
}

// ParsePage reads one response.
func ParsePage(data []byte) (*Page, error) {
	var doc pageDoc
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("block list page: %w", err)
	}
	p := &Page{Next: doc.NextPageToken, Total: parseCount(doc.TotalCount), Synced: parseTime(doc.SyncedAt), Stale: doc.Stale}
	for _, it := range doc.Items {
		e, ok := it.entry()
		if !ok {
			p.Dropped++
			continue
		}
		p.Entries = append(p.Entries, e)
	}
	return p, nil
}

func (it item) entry() (Entry, bool) {
	eco := pkgname.Ecosystem(it.Ecosystem)
	name := strings.TrimSpace(it.PackageName)
	if eco == "" || name == "" {
		return Entry{}, false
	}
	e := Entry{
		Ecosystem:   eco,
		Name:        name,
		Key:         pkgname.Key(eco, name),
		Version:     strings.TrimSpace(it.Version),
		Source:      strings.TrimSpace(it.Source),
		BlockedAt:   parseTime(it.BlockedAt),
		Description: strings.TrimSpace(it.Description),
	}
	// A package-wide row has no version; the scope says so too.
	e.PackageWide = it.Scope == "MALWARE_SCOPE_PACKAGE" || e.Version == ""
	if e.PackageWide {
		e.Version = ""
	}
	e.VersionKey = pkgname.VersionKey(eco, e.Version)
	e.RefID = refID(it.MalID)
	seen := map[string]bool{}
	for _, s := range it.Reason {
		if s = strings.TrimSpace(s); s != "" && !seen[s] {
			seen[s] = true
			e.Signals = append(e.Signals, s)
		}
	}
	e.Class = Classify(e.Source, e.RefID, e.Signals, e.Description)
	return e, true
}

var malID = regexp.MustCompile(`MAL-\d{4}-\d+`)

// refID returns the MAL-ID a row names. Rows that are not from the database
// carry a placeholder there ("chainguard", "manual").
func refID(s string) string {
	return malID.FindString(s)
}

var (
	greyware = regexp.MustCompile(`(?i)gr[ae]yware`)
	malware  = regexp.MustCompile(`(?i)malware`)
)

// generic are signals that say a row exists or describe how the package was
// published, without saying what it does.
var generic = map[string]bool{
	"Blocked by Chainguard":                    true,
	"No trusted provenance or signed release":  true,
	"Published with a legacy token (not OIDC)": true,
	"Declares install scripts":                 true,
}

// Classify reads a row's class from what the API returns for it. The list
// API does not state the class, so this is malviz's reading:
//
//   - greyware, when a signal or the description says so;
//   - malware, when the row names a MAL-ID, a signal says malware, the row
//     came from outside Chainguard's own analysis (a database import, a
//     registry takedown), or it carries a signal about what the package does;
//   - unclassified otherwise: a row of Chainguard's own with nothing but
//     generic signals.
func Classify(source, ref string, signals []string, description string) string {
	if greyware.MatchString(description) {
		return "greyware"
	}
	for _, s := range signals {
		if greyware.MatchString(s) {
			return "greyware"
		}
	}
	if ref != "" {
		return "malware"
	}
	for _, s := range signals {
		if malware.MatchString(s) {
			return "malware"
		}
	}
	if source != "chainguard" && source != "manual" && source != "" {
		return "malware"
	}
	for _, s := range signals {
		if !generic[s] {
			return "malware"
		}
	}
	return "unclassified"
}

// Decode reads rows from a file: API responses one after another, or rows
// one per line, in the API's JSON. It is how a saved copy of the list is
// loaded without the API.
func Decode(r io.Reader, emit func([]Entry) error) (rows int64, err error) {
	dec := json.NewDecoder(r)
	for {
		var raw json.RawMessage
		if err := dec.Decode(&raw); err != nil {
			if errors.Is(err, io.EOF) {
				return rows, nil
			}
			return rows, fmt.Errorf("block list file: %w", err)
		}
		var probe struct {
			Items       *json.RawMessage `json:"items"`
			PackageName string           `json:"packageName"`
		}
		if err := json.Unmarshal(raw, &probe); err != nil {
			return rows, fmt.Errorf("block list file: %w", err)
		}
		var entries []Entry
		if probe.Items != nil {
			p, err := ParsePage(raw)
			if err != nil {
				return rows, err
			}
			entries = p.Entries
		} else {
			var it item
			if err := json.Unmarshal(raw, &it); err != nil {
				return rows, fmt.Errorf("block list file: %w", err)
			}
			if e, ok := it.entry(); ok {
				entries = []Entry{e}
			}
		}
		if len(entries) == 0 {
			continue
		}
		if err := emit(entries); err != nil {
			return rows, err
		}
		rows += int64(len(entries))
	}
}
