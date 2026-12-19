// Package config loads the sources configuration: where the MAL-ID database
// and Chainguard's block list are read from, what the block list's sources
// mean, and which vendors are looked for in reports.
package config

import (
	"fmt"
	"os"
	"strings"
	"time"

	"gopkg.in/yaml.v3"

	"malviz/internal/pkgname"
)

// Named is what every configured source has: an id and how to show it.
type Named struct {
	ID       string `yaml:"id"`
	Name     string `yaml:"name"`
	Homepage string `yaml:"homepage"`
	Notes    string `yaml:"notes"`
}

// Reference is the MAL-ID database.
type Reference struct {
	Named `yaml:",inline"`
	// URL is a gzipped tarball of the repository, or a local path to one.
	URL string `yaml:"url"`
	// MaliciousPath and WithdrawnPath are the directories of reports in it.
	MaliciousPath string `yaml:"malicious_path"`
	WithdrawnPath string `yaml:"withdrawn_path"`
	// Origins names the sources that contribute reports.
	Origins []Named `yaml:"origins"`
}

// Block list source kinds.
const (
	KindOwn       = "own"
	KindReference = "reference"
	KindTakedown  = "takedown"
	KindOther     = "other"
)

// BlockSource says what one value of a block list row's source means.
type BlockSource struct {
	Named `yaml:",inline"`
	// Kind is "own", "reference", "takedown", or "other" for a source that
	// is listed only to give it a name.
	Kind string `yaml:"kind"`
}

// Blocklist is Chainguard's global block list.
type Blocklist struct {
	Named `yaml:",inline"`
	// API is the platform API's address.
	API string `yaml:"api"`
	// TokenEnv is the environment variable a token is read from.
	TokenEnv string `yaml:"token_env"`
	// Start is a day (YYYY-MM-DD) before the list's first row: where a full
	// load begins reading. A load that finds older rows goes back further.
	Start string `yaml:"start"`
	// Sources says what each source of a row means.
	Sources []BlockSource `yaml:"sources"`
	// LiveFrom sets, per ecosystem, the day (YYYY-MM-DD) from which time to
	// block is measured. Ecosystems without an entry get a derived day.
	LiveFrom map[string]string `yaml:"live_from"`
}

// PublicList is a list of malicious packages a vendor published.
type PublicList struct {
	Named `yaml:",inline"`
	// Type is "jfrog_research".
	Type string `yaml:"type"`
	URL  string `yaml:"url"`
	// Frozen is the last day (YYYY-MM-DD) the list was updated, when it no
	// longer is.
	Frozen  string `yaml:"frozen"`
	Enabled *bool  `yaml:"enabled"`
}

// IsEnabled reports whether a list should be loaded.
func (p PublicList) IsEnabled() bool { return p.Enabled == nil || *p.Enabled }

// Vendor is a company whose name is looked for in reports.
type Vendor struct {
	Named `yaml:",inline"`
	// Credit holds fragments matched against the names a report credits.
	Credit []string `yaml:"credit"`
	// Hosts are matched against the hosts of a report's references.
	Hosts []string `yaml:"hosts"`
}

// Config is the whole file.
type Config struct {
	Reference   Reference    `yaml:"reference"`
	Blocklist   Blocklist    `yaml:"blocklist"`
	PublicLists []PublicList `yaml:"public_lists"`
	Vendors     []Vendor     `yaml:"vendors"`
}

const day = "2006-01-02"

// Load reads and validates a YAML config file.
func Load(path string) (*Config, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	c, err := Parse(b)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return c, nil
}

// Parse reads and validates a config.
func Parse(b []byte) (*Config, error) {
	var c Config
	if err := yaml.Unmarshal(b, &c); err != nil {
		return nil, err
	}

	r := &c.Reference
	if r.ID == "" {
		r.ID = "ossf-malicious-packages"
	}
	if r.Name == "" {
		r.Name = r.ID
	}
	if r.URL == "" {
		return nil, fmt.Errorf("reference needs a url")
	}
	if r.MaliciousPath == "" {
		r.MaliciousPath = "osv/malicious"
	}
	if r.WithdrawnPath == "" {
		r.WithdrawnPath = "osv/withdrawn"
	}
	if err := named("reference origin", r.Origins); err != nil {
		return nil, err
	}

	bl := &c.Blocklist
	if bl.ID == "" {
		bl.ID = "chainguard"
	}
	if bl.Name == "" {
		bl.Name = bl.ID
	}
	if bl.API == "" {
		return nil, fmt.Errorf("blocklist needs an api address")
	}
	if bl.TokenEnv == "" {
		bl.TokenEnv = "CHAINGUARD_TOKEN"
	}
	if bl.Start == "" {
		return nil, fmt.Errorf("blocklist needs a start day")
	}
	if _, err := time.Parse(day, bl.Start); err != nil {
		return nil, fmt.Errorf("blocklist start %q is not a day (YYYY-MM-DD)", bl.Start)
	}
	seen := map[string]bool{}
	for i := range bl.Sources {
		s := &bl.Sources[i]
		if s.ID == "" {
			return nil, fmt.Errorf("blocklist source %d has no id", i)
		}
		if seen[s.ID] {
			return nil, fmt.Errorf("duplicate blocklist source %q", s.ID)
		}
		seen[s.ID] = true
		if s.Name == "" {
			s.Name = s.ID
		}
		switch s.Kind {
		case KindOwn, KindReference, KindTakedown, KindOther:
		default:
			return nil, fmt.Errorf("blocklist source %s: kind %q is not own, reference, takedown or other", s.ID, s.Kind)
		}
	}
	if len(bl.Sources) == 0 {
		return nil, fmt.Errorf("blocklist lists no sources: nothing would count as Chainguard's own or as imported")
	}
	live := map[string]string{}
	for eco, d := range bl.LiveFrom {
		canon := pkgname.Ecosystem(eco)
		if canon == "" {
			return nil, fmt.Errorf("blocklist live_from: empty ecosystem")
		}
		if _, err := time.Parse(day, d); err != nil {
			return nil, fmt.Errorf("blocklist live_from %s: %q is not a day (YYYY-MM-DD)", eco, d)
		}
		live[canon] = d
	}
	bl.LiveFrom = live

	seen = map[string]bool{}
	for i := range c.PublicLists {
		p := &c.PublicLists[i]
		if p.ID == "" {
			return nil, fmt.Errorf("public list %d has no id", i)
		}
		if seen[p.ID] {
			return nil, fmt.Errorf("duplicate public list %q", p.ID)
		}
		seen[p.ID] = true
		if p.Name == "" {
			p.Name = p.ID
		}
		if p.Type != "jfrog_research" {
			return nil, fmt.Errorf("public list %s: unknown type %q", p.ID, p.Type)
		}
		if p.URL == "" {
			return nil, fmt.Errorf("public list %s needs a url", p.ID)
		}
		if p.Frozen != "" {
			if _, err := time.Parse(day, p.Frozen); err != nil {
				return nil, fmt.Errorf("public list %s: frozen %q is not a day (YYYY-MM-DD)", p.ID, p.Frozen)
			}
		}
	}

	seen = map[string]bool{}
	for i := range c.Vendors {
		v := &c.Vendors[i]
		if v.ID == "" {
			return nil, fmt.Errorf("vendor %d has no id", i)
		}
		if seen[v.ID] {
			return nil, fmt.Errorf("duplicate vendor %q", v.ID)
		}
		seen[v.ID] = true
		if v.Name == "" {
			v.Name = v.ID
		}
		if len(clean(v.Credit)) == 0 && len(clean(v.Hosts)) == 0 {
			return nil, fmt.Errorf("vendor %s needs a credit fragment or a host to look for", v.ID)
		}
		v.Credit, v.Hosts = clean(v.Credit), clean(v.Hosts)
	}
	return &c, nil
}

func named(what string, list []Named) error {
	seen := map[string]bool{}
	for i := range list {
		n := &list[i]
		if n.ID == "" {
			return fmt.Errorf("%s %d has no id", what, i)
		}
		if seen[n.ID] {
			return fmt.Errorf("duplicate %s %q", what, n.ID)
		}
		seen[n.ID] = true
		if n.Name == "" {
			n.Name = n.ID
		}
	}
	return nil
}

func clean(list []string) []string {
	var out []string
	for _, s := range list {
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	return out
}

// Kind returns what a block list row's source means: "own", "reference",
// "takedown", or "other" for one the config does not list.
func (b Blocklist) Kind(source string) string {
	for _, s := range b.Sources {
		if s.ID == source {
			return s.Kind
		}
	}
	return KindOther
}

// SourcesOf returns the ids of the block list sources of one kind.
func (b Blocklist) SourcesOf(kind string) []string {
	out := []string{}
	for _, s := range b.Sources {
		if s.Kind == kind {
			out = append(out, s.ID)
		}
	}
	return out
}

// StartTime is the block list's start day as a time.
func (b Blocklist) StartTime() time.Time {
	t, _ := time.Parse(day, b.Start)
	return t.UTC()
}

// FindList returns a public list by id.
func (c *Config) FindList(id string) (*PublicList, bool) {
	for i := range c.PublicLists {
		if c.PublicLists[i].ID == id {
			return &c.PublicLists[i], true
		}
	}
	return nil, false
}
