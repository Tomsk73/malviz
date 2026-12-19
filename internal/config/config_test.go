package config

import (
	"strings"
	"testing"
)

// The config the images ship with must load, and say what the rest of the
// code relies on it to say.
func TestShippedConfig(t *testing.T) {
	cfg, err := Load("../../configs/sources.yaml")
	if err != nil {
		t.Fatal(err)
	}
	for source, want := range map[string]string{
		"chainguard":            KindOwn,
		"manual":                KindOwn,
		"osv":                   KindReference,
		"ossf-commits":          KindReference,
		"npm-registry-takedown": KindTakedown,
		"pypi-quarantine":       KindTakedown,
		// Named, and neither Chainguard's own nor the MAL-ID database.
		"Datadog":             KindOther,
		"ghsa":                KindOther,
		"a-source-not-listed": KindOther,
	} {
		if got := cfg.Blocklist.Kind(source); got != want {
			t.Errorf("Kind(%q) = %q, want %q", source, got, want)
		}
	}
	if cfg.Blocklist.StartTime().IsZero() {
		t.Error("the block list has no start date")
	}
	// The list's first rows are from 22 April 2026: a later start would leave them to the fallback.
	if first := "2026-04-22"; cfg.Blocklist.Start > first {
		t.Errorf("blocklist.start is %s, after the list's first rows (%s)", cfg.Blocklist.Start, first)
	}
	if got := cfg.Blocklist.LiveFrom["npm"]; got != "2026-05-29" {
		t.Errorf("live_from for npm = %q, want 2026-05-29", got)
	}
	origins := map[string]bool{}
	for _, o := range cfg.Reference.Origins {
		origins[o.ID] = true
	}
	for _, id := range []string{"ghsa-malware", "amazon-inspector", "reversing-labs", "checkmarx", "ossf-package-analysis", "kam193"} {
		if !origins[id] {
			t.Errorf("origin %q is not described", id)
		}
	}
	list, ok := cfg.FindList("jfrog-research")
	if !ok || !list.IsEnabled() {
		t.Fatal("the JFrog list is missing or disabled")
	}
	// The list has no licence, so it is fetched from a pinned commit and never copied here.
	if !strings.HasPrefix(list.URL, "https://raw.githubusercontent.com/jfrog/research/") || strings.Contains(list.URL, "/main/") {
		t.Errorf("the JFrog list is not read from a pinned commit: %s", list.URL)
	}
	vendors := map[string]bool{}
	for _, v := range cfg.Vendors {
		vendors[v.ID] = true
		if len(v.Credit) == 0 && len(v.Hosts) == 0 {
			t.Errorf("vendor %q has nothing to be recognised by", v.ID)
		}
	}
	for _, id := range []string{"socket", "sonatype", "jfrog"} {
		if !vendors[id] {
			t.Errorf("vendor %q is not configured", id)
		}
	}
}

func TestParseRejects(t *testing.T) {
	for name, doc := range map[string]string{
		"no block list api": "reference: {id: r, name: R, url: u, malicious_path: a, withdrawn_path: b}\nblocklist: {id: c, name: C}\n",
		"unknown source kind": "reference: {id: r, name: R, url: u, malicious_path: a, withdrawn_path: b}\n" +
			"blocklist: {id: c, name: C, api: https://example.invalid, start: \"2026-05-01\", sources: [{id: s, name: S, kind: nonsense}]}\n",
		"a start that is not a day": "reference: {id: r, name: R, url: u}\n" +
			"blocklist: {id: c, name: C, api: https://example.invalid, start: May, sources: [{id: s, name: S, kind: own}]}\n",
	} {
		if _, err := Parse([]byte(doc)); err == nil {
			t.Errorf("%s: parsed without an error", name)
		}
	}
	// The same document with nothing wrong in it parses, so the cases above fail for the reason they name.
	ok := "reference: {id: r, name: R, url: u}\n" +
		"blocklist: {id: c, name: C, api: https://example.invalid, start: \"2026-05-01\", sources: [{id: s, name: S, kind: own}]}\n"
	if _, err := Parse([]byte(ok)); err != nil {
		t.Errorf("a minimal config did not parse: %v", err)
	}
}
