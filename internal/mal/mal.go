// Package mal reads the reports of the OpenSSF Malicious Packages database:
// OSV records with MAL- identifiers, one per malicious package, as the
// repository github.com/ossf/malicious-packages stores them.
//
// A report says which package is malicious and in which versions, when it
// was published, and which sources reported it to the database and when
// (database_specific."malicious-packages-origins").
package mal

import (
	"archive/tar"
	"compress/gzip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/url"
	"path"
	"sort"
	"strings"
	"time"

	"malviz/internal/pkgname"
)

// Report is one MAL record.
type Report struct {
	ID string
	// Path is the record's file in the repository.
	Path string
	// Published is the record's own publication time: for a report that came
	// from another source, that source's date, which can be before the report
	// reached the database.
	Published time.Time
	Modified  time.Time
	// Withdrawn is set for a report the database has taken back as a false
	// positive.
	Withdrawn time.Time
	// Imported is when the database first took the report in: the earliest
	// import time among its origins. Zero when no origin gives one.
	Imported time.Time
	Summary  string
	Aliases  []string
	Packages []Package
	Origins  []Origin
	// FirstOrigin is the source of the origin imported first.
	FirstOrigin string
	// Credits are the names and contacts the report credits.
	Credits []string
	// RefHosts are the distinct hosts its references point to.
	RefHosts []string
}

// Package is one package a report covers.
type Package struct {
	Ecosystem string // canonical
	Name      string // as the report writes it
	Key       string // canonical, see pkgname.Key
	// AllVersions is true when the report names no versions: every version
	// of the package is malicious. A report that lists versions is read as
	// being about those versions, even where it also carries a range that
	// starts at 0, because the list is what was found to be malicious.
	AllVersions bool
	Versions    []Version
}

// Version is one version a report names.
type Version struct {
	Raw string
	Key string // see pkgname.VersionKey
	// Published and Imported are when this version was first reported: the
	// earliest origin that lists it, by the origin's own date and by the
	// database's import time. A report grows as sources add versions, so a
	// version can be days younger than its report.
	Published time.Time
	Imported  time.Time
	// Origin is the source that reported the version first.
	Origin string
}

// Origin is one contribution of a source to a report.
type Origin struct {
	Source string
	ID     string
	// Imported is when the database took this contribution in, Modified the
	// source's own date for it.
	Imported time.Time
	Modified time.Time
	// AllVersions is true when the contribution names no versions.
	AllVersions bool
	Versions    []string
}

type osvEvent struct {
	Introduced   string `json:"introduced"`
	Fixed        string `json:"fixed"`
	LastAffected string `json:"last_affected"`
	Limit        string `json:"limit"`
}

type osvRange struct {
	Type   string     `json:"type"`
	Events []osvEvent `json:"events"`
}

type osvRecord struct {
	ID        string   `json:"id"`
	Summary   string   `json:"summary"`
	Aliases   []string `json:"aliases"`
	Published string   `json:"published"`
	Modified  string   `json:"modified"`
	Withdrawn string   `json:"withdrawn"`
	Affected  []struct {
		Package struct {
			Name      string `json:"name"`
			Ecosystem string `json:"ecosystem"`
		} `json:"package"`
		Ranges   []osvRange `json:"ranges"`
		Versions []string   `json:"versions"`
	} `json:"affected"`
	References []struct {
		URL string `json:"url"`
	} `json:"references"`
	Credits []struct {
		Name    string   `json:"name"`
		Contact []string `json:"contact"`
	} `json:"credits"`
	DatabaseSpecific struct {
		Origins []struct {
			Source       string     `json:"source"`
			ID           string     `json:"id"`
			ImportTime   string     `json:"import_time"`
			ModifiedTime string     `json:"modified_time"`
			Versions     []string   `json:"versions"`
			Ranges       []osvRange `json:"ranges"`
		} `json:"malicious-packages-origins"`
	} `json:"database_specific"`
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

// open reports whether a list of ranges covers every version: a range that
// starts at 0 and is never closed.
func open(ranges []osvRange) bool {
	for _, r := range ranges {
		start, closed := false, false
		for _, e := range r.Events {
			if e.Introduced == "0" {
				start = true
			}
			if e.Fixed != "" || e.LastAffected != "" || e.Limit != "" {
				closed = true
			}
		}
		if start && !closed {
			return true
		}
	}
	return false
}

// bounds returns the versions at which bounded ranges begin, for a report
// that gives ranges and no list of versions.
func bounds(ranges []osvRange) []string {
	var out []string
	for _, r := range ranges {
		for _, e := range r.Events {
			if e.Introduced != "" && e.Introduced != "0" {
				out = append(out, e.Introduced)
			}
		}
	}
	return out
}

// Parse reads one record. file is its path in the repository, which names
// the report when the record has no id yet.
func Parse(file string, data []byte) (*Report, error) {
	var rec osvRecord
	if err := json.Unmarshal(data, &rec); err != nil {
		return nil, fmt.Errorf("%s: %w", file, err)
	}
	r := &Report{
		ID:        strings.TrimSpace(rec.ID),
		Path:      file,
		Published: parseTime(rec.Published),
		Modified:  parseTime(rec.Modified),
		Withdrawn: parseTime(rec.Withdrawn),
		Summary:   strings.TrimSpace(rec.Summary),
		Aliases:   rec.Aliases,
	}
	if r.ID == "" {
		// A report waiting for its number is stored under a provisional name.
		r.ID = strings.TrimSuffix(path.Base(file), ".json")
	}
	if r.ID == "" {
		return nil, fmt.Errorf("%s: no id", file)
	}
	for _, o := range rec.DatabaseSpecific.Origins {
		r.Origins = append(r.Origins, Origin{
			Source:      strings.TrimSpace(o.Source),
			ID:          o.ID,
			Imported:    parseTime(o.ImportTime),
			Modified:    parseTime(o.ModifiedTime),
			AllVersions: len(o.Versions) == 0,
			Versions:    o.Versions,
		})
	}
	// The origin the database imported first, and when.
	for _, o := range r.Origins {
		if o.Imported.IsZero() {
			continue
		}
		if r.Imported.IsZero() || o.Imported.Before(r.Imported) {
			r.Imported = o.Imported
			r.FirstOrigin = o.Source
		}
	}
	if r.FirstOrigin == "" && len(r.Origins) > 0 {
		r.FirstOrigin = r.Origins[0].Source
	}

	seen := map[string]bool{}
	for _, a := range rec.Affected {
		eco := pkgname.Ecosystem(a.Package.Ecosystem)
		name := strings.TrimSpace(a.Package.Name)
		if eco == "" || name == "" {
			continue
		}
		p := Package{Ecosystem: eco, Name: name, Key: pkgname.Key(eco, name)}
		if seen[eco+"\x00"+p.Key] {
			continue
		}
		seen[eco+"\x00"+p.Key] = true
		versions := a.Versions
		if len(versions) == 0 && !open(a.Ranges) {
			versions = bounds(a.Ranges)
		}
		if len(versions) == 0 {
			p.AllVersions = true
		}
		dup := map[string]bool{}
		for _, v := range versions {
			k := pkgname.VersionKey(eco, v)
			if k == "" || dup[k] {
				continue
			}
			dup[k] = true
			ver := Version{Raw: strings.TrimSpace(v), Key: k}
			ver.Published, ver.Imported, ver.Origin = r.firstReported(eco, k)
			p.Versions = append(p.Versions, ver)
		}
		sort.Slice(p.Versions, func(i, j int) bool { return p.Versions[i].Key < p.Versions[j].Key })
		r.Packages = append(r.Packages, p)
	}

	credits := map[string]bool{}
	for _, c := range rec.Credits {
		for _, s := range append([]string{c.Name}, c.Contact...) {
			if s = strings.TrimSpace(s); s != "" && !credits[s] {
				credits[s] = true
				r.Credits = append(r.Credits, s)
			}
		}
	}
	hosts := map[string]bool{}
	for _, ref := range rec.References {
		u, err := url.Parse(strings.TrimSpace(ref.URL))
		if err != nil || u.Hostname() == "" {
			continue
		}
		h := strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
		if !hosts[h] {
			hosts[h] = true
			r.RefHosts = append(r.RefHosts, h)
		}
	}
	sort.Strings(r.RefHosts)
	return r, nil
}

// firstReported says when a version was first reported and by which source.
// An origin speaks for a version when it lists it, or when it lists none and
// so speaks for all of them. A version no origin speaks for takes the
// report's own dates.
func (r *Report) firstReported(eco, key string) (published, imported time.Time, source string) {
	for _, o := range r.Origins {
		covers := o.AllVersions
		for _, v := range o.Versions {
			if pkgname.VersionKey(eco, v) == key {
				covers = true
				break
			}
		}
		if !covers {
			continue
		}
		if !o.Modified.IsZero() && (published.IsZero() || o.Modified.Before(published)) {
			published = o.Modified
		}
		if !o.Imported.IsZero() && (imported.IsZero() || o.Imported.Before(imported)) {
			imported = o.Imported
			source = o.Source
		}
	}
	// A version that came with the report's first contribution is as old as
	// the report: the source's date for it is the report's own, give or take
	// a second, and the report's is the one kept so that a report of one
	// version reads the same counted either way. No version is older than
	// its report.
	var first time.Time
	for _, o := range r.Origins {
		if !o.Modified.IsZero() && (first.IsZero() || o.Modified.Before(first)) {
			first = o.Modified
		}
	}
	if published.IsZero() || (!r.Published.IsZero() && (published.Equal(first) || published.Before(r.Published))) {
		published = r.Published
	}
	if imported.IsZero() {
		imported = r.Imported
	}
	if source == "" {
		source = r.FirstOrigin
	}
	return published, imported, source
}

// Sources returns the distinct sources among the report's origins, in order
// of first appearance.
func (r *Report) Sources() []string {
	var out []string
	seen := map[string]bool{}
	for _, o := range r.Origins {
		if o.Source != "" && !seen[o.Source] {
			seen[o.Source] = true
			out = append(out, o.Source)
		}
	}
	return out
}

// Vendor is a company whose name is looked for in reports: among the
// credits, and among the hosts the references point to.
type Vendor struct {
	ID string
	// Credit holds fragments matched, case-insensitively, against the names
	// and contacts a report credits.
	Credit []string
	// Hosts are matched against the references' hosts: the host itself or any
	// subdomain of it.
	Hosts []string
}

// Mention is one way a report names a vendor.
type Mention struct {
	Vendor string
	// How is "credit" when the report credits the vendor, "reference" when
	// it links to the vendor's site.
	How string
}

// Mentions returns how the report names each of the vendors. Being named in
// a report says who found or wrote about a package. It says nothing about
// what that vendor's product blocks.
func (r *Report) Mentions(vendors []Vendor) []Mention {
	var out []Mention
	for _, v := range vendors {
		if matchCredit(r.Credits, v.Credit) {
			out = append(out, Mention{Vendor: v.ID, How: "credit"})
		}
		if matchHost(r.RefHosts, v.Hosts) {
			out = append(out, Mention{Vendor: v.ID, How: "reference"})
		}
	}
	return out
}

func matchCredit(credits, fragments []string) bool {
	for _, c := range credits {
		c = strings.ToLower(c)
		for _, f := range fragments {
			if f = strings.ToLower(strings.TrimSpace(f)); f != "" && strings.Contains(c, f) {
				return true
			}
		}
	}
	return false
}

func matchHost(hosts, want []string) bool {
	for _, h := range hosts {
		for _, w := range want {
			w = strings.TrimPrefix(strings.ToLower(strings.TrimSpace(w)), "www.")
			if w != "" && (h == w || strings.HasSuffix(h, "."+w)) {
				return true
			}
		}
	}
	return false
}

// Walk reads a gzipped tar archive of the repository and calls handle for
// every report under the two directories: the malicious ones and the
// withdrawn ones. The archive's top directory, whatever its name, is
// ignored. A file that cannot be parsed, or that names no package, is
// logged, counted and skipped; handle's error stops the walk.
func Walk(r io.Reader, maliciousPath, withdrawnPath string, handle func(*Report) error) (reports, skipped int, err error) {
	zr, err := gzip.NewReader(r)
	if err != nil {
		return 0, 0, fmt.Errorf("archive: %w", err)
	}
	defer zr.Close()
	malicious := "/" + strings.Trim(maliciousPath, "/") + "/"
	withdrawn := "/" + strings.Trim(withdrawnPath, "/") + "/"
	tr := tar.NewReader(zr)
	for {
		h, err := tr.Next()
		if errors.Is(err, io.EOF) {
			return reports, skipped, nil
		}
		if err != nil {
			return reports, skipped, fmt.Errorf("archive: %w", err)
		}
		if h.Typeflag != tar.TypeReg || !strings.HasSuffix(h.Name, ".json") {
			continue
		}
		// "malicious-packages-main/osv/malicious/npm/x/MAL-1.json" without
		// its top directory.
		name := h.Name
		if i := strings.IndexByte(name, '/'); i >= 0 {
			name = name[i+1:]
		}
		rooted := "/" + name
		if !strings.HasPrefix(rooted, malicious) && !strings.HasPrefix(rooted, withdrawn) {
			continue
		}
		data, err := io.ReadAll(io.LimitReader(tr, 64<<20))
		if err != nil {
			return reports, skipped, fmt.Errorf("%s: %w", h.Name, err)
		}
		rep, err := Parse(name, data)
		if err != nil || len(rep.Packages) == 0 {
			// Named, so that a report the load leaves out can be found.
			reason := "it names no package"
			if err != nil {
				reason = err.Error()
			}
			slog.Warn("mal: report left out", "file", name, "reason", reason)
			skipped++
			continue
		}
		// A report in the withdrawn directory is withdrawn whether or not it
		// says when.
		if strings.HasPrefix(rooted, withdrawn) && rep.Withdrawn.IsZero() {
			switch {
			case !rep.Modified.IsZero():
				rep.Withdrawn = rep.Modified
			case !rep.Published.IsZero():
				rep.Withdrawn = rep.Published
			default:
				rep.Withdrawn = time.Unix(0, 0).UTC()
			}
		}
		if err := handle(rep); err != nil {
			return reports, skipped, err
		}
		reports++
	}
}
