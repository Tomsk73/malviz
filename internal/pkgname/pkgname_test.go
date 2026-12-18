package pkgname

import "testing"

func TestEcosystem(t *testing.T) {
	for in, want := range map[string]string{
		"npm":                         "npm",
		"PyPI":                        "PyPI",
		"pypi":                        "PyPI",
		" Maven ":                     "Maven",
		"crates.io":                   "crates.io",
		"NUGET":                       "NuGet",
		"VSCode:https://open-vsx.org": "VSCode",
		"vscode:open-vsx.org":         "VSCode",
		"JAVASCRIPT":                  "npm",
		"pip":                         "PyPI",
		"vscodeextensions":            "VSCode",
		"Bitnami":                     "Bitnami",
	} {
		if got := Ecosystem(in); got != want {
			t.Errorf("Ecosystem(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestKey(t *testing.T) {
	for _, c := range []struct{ eco, name, want string }{
		{"npm", "@Scope/Name", "@Scope/Name"},
		{"npm", " left-pad ", "left-pad"},
		{"PyPI", "Requests_OAuth.lib", "requests-oauth-lib"},
		{"PyPI", "a--b__c", "a-b-c"},
		{"Maven", "org.example/artifact", "org.example:artifact"},
		{"Maven", "org.example:artifact", "org.example:artifact"},
		{"NuGet", "Newtonsoft.Json", "newtonsoft.json"},
		{"Go", "github.com/Foo/Bar", "github.com/foo/bar"},
		{"crates.io", "Serde", "serde"},
		{"RubyGems", "Rails", "Rails"},
	} {
		if got := Key(c.eco, c.name); got != c.want {
			t.Errorf("Key(%q, %q) = %q, want %q", c.eco, c.name, got, c.want)
		}
	}
}

func TestVersionKey(t *testing.T) {
	for _, c := range []struct{ eco, v, want string }{
		{"Go", "v1.2.3", "1.2.3"},
		{"Go", "1.2.3", "1.2.3"},
		{"PyPI", "1.0RC1", "1.0rc1"},
		{"npm", "1.0.0-RC.1", "1.0.0-RC.1"},
		{"npm", " 2.0.0 ", "2.0.0"},
	} {
		if got := VersionKey(c.eco, c.v); got != c.want {
			t.Errorf("VersionKey(%q, %q) = %q, want %q", c.eco, c.v, got, c.want)
		}
	}
}
