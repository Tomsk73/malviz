// Package pkgname gives ecosystems, packages and versions the canonical forms
// they are compared in. The MAL-ID database, the block list and a public list
// can each spell the same package differently; two spellings name the same
// package when their keys are equal.
package pkgname

import (
	"regexp"
	"strings"
)

// ecosystems maps a lower-case ecosystem name to the spelling OSV uses, which
// is also the one the block list stores.
var ecosystems = map[string]string{
	"npm":        "npm",
	"pypi":       "PyPI",
	"maven":      "Maven",
	"go":         "Go",
	"golang":     "Go",
	"nuget":      "NuGet",
	"crates.io":  "crates.io",
	"cargo":      "crates.io",
	"rubygems":   "RubyGems",
	"gem":        "RubyGems",
	"packagist":  "Packagist",
	"composer":   "Packagist",
	"vscode":     "VSCode",
	"hex":        "Hex",
	"pub":        "Pub",
	"git":        "GIT",
	"javascript": "npm",
	"python":     "PyPI",
	"java":       "Maven",
	"dotnet":     "NuGet",
	// Spellings of JFrog's public list.
	"pip":              "PyPI",
	"vscodeextensions": "VSCode",
}

// Ecosystem returns the canonical name of an ecosystem. OSV lets a name carry
// a qualifier after a colon ("VSCode:https://open-vsx.org"); it is dropped,
// because the registry is the same kind of package either way. A name that is
// not known is returned as given, without the qualifier.
func Ecosystem(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, ':'); i >= 0 {
		s = s[:i]
	}
	if c, ok := ecosystems[strings.ToLower(s)]; ok {
		return c
	}
	return s
}

var pep503 = regexp.MustCompile(`[-_.]+`)

// Key returns the form a package name is compared in within its ecosystem
// (which must already be canonical):
//
//   - PyPI names in PEP 503 normalized form: lower case, runs of "-", "_" and
//     "." as one "-".
//   - Maven as "group:artifact"; "group/artifact" names the same package.
//   - NuGet, Go, crates.io and Packagist names in lower case.
//   - npm and everything else exactly as written.
func Key(ecosystem, name string) string {
	name = strings.TrimSpace(name)
	switch ecosystem {
	case "PyPI":
		return pep503.ReplaceAllString(strings.ToLower(name), "-")
	case "Maven":
		if !strings.Contains(name, ":") {
			if i := strings.IndexByte(name, '/'); i >= 0 {
				return name[:i] + ":" + name[i+1:]
			}
		}
		return name
	case "NuGet", "Go", "crates.io", "Packagist":
		return strings.ToLower(name)
	}
	return name
}

// VersionKey returns the form a version is compared in. Go versions are
// written with and without the leading "v", and PyPI versions in either case;
// everything else is compared as written.
func VersionKey(ecosystem, version string) string {
	version = strings.TrimSpace(version)
	switch ecosystem {
	case "Go":
		return strings.TrimPrefix(version, "v")
	case "PyPI":
		return strings.TrimPrefix(strings.ToLower(version), "v")
	}
	return version
}
