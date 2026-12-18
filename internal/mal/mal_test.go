package mal

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"os"
	"reflect"
	"testing"
	"time"
)

func read(t *testing.T, name string) []byte {
	t.Helper()
	b, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func ts(t *testing.T, s string) time.Time {
	t.Helper()
	v, err := time.Parse(time.RFC3339Nano, s)
	if err != nil {
		t.Fatal(err)
	}
	return v.UTC()
}

// A report with a range from 0 and no versions is about every version.
func TestParseAllVersions(t *testing.T) {
	r, err := Parse("osv/malicious/npm/@baipiaodajun/podman_env/MAL-2026-15642.json", read(t, "MAL-2026-15642.json"))
	if err != nil {
		t.Fatal(err)
	}
	if r.ID != "MAL-2026-15642" {
		t.Errorf("id = %q", r.ID)
	}
	if !r.Published.Equal(ts(t, "2026-08-31T17:28:09Z")) {
		t.Errorf("published = %v", r.Published)
	}
	if !r.Imported.Equal(ts(t, "2026-08-31T18:30:38.165628194Z")) {
		t.Errorf("imported = %v", r.Imported)
	}
	if !r.Withdrawn.IsZero() {
		t.Errorf("withdrawn = %v", r.Withdrawn)
	}
	if r.FirstOrigin != "ghsa-malware" {
		t.Errorf("first origin = %q", r.FirstOrigin)
	}
	if len(r.Packages) != 1 {
		t.Fatalf("packages = %d", len(r.Packages))
	}
	p := r.Packages[0]
	if p.Ecosystem != "npm" || p.Key != "@baipiaodajun/podman_env" || !p.AllVersions || len(p.Versions) != 0 {
		t.Errorf("package = %+v", p)
	}
	if !reflect.DeepEqual(r.RefHosts, []string{"github.com"}) {
		t.Errorf("ref hosts = %v", r.RefHosts)
	}
}

// A report that lists versions is about those versions, and each is dated by
// the origin that reported it first, not by the report.
func TestParseVersions(t *testing.T) {
	r, err := Parse("osv/malicious/npm/imgdecode/MAL-2026-18196.json", read(t, "MAL-2026-18196.json"))
	if err != nil {
		t.Fatal(err)
	}
	p := r.Packages[0]
	if p.AllVersions {
		t.Fatal("a report listing versions must not count as all versions")
	}
	if len(p.Versions) != 4 {
		t.Fatalf("versions = %+v", p.Versions)
	}
	got := map[string]Version{}
	for _, v := range p.Versions {
		got[v.Key] = v
	}
	// 1.0.1 came with the first contribution; the report's own date is a
	// second earlier than the source's and is the one kept.
	if v := got["1.0.1"]; !v.Published.Equal(ts(t, "2026-10-22T19:24:45Z")) || !v.Imported.Equal(ts(t, "2026-10-22T20:25:48.910471642Z")) || v.Origin != "ghsa-malware" {
		t.Errorf("1.0.1 = %+v", v)
	}
	// 1.0.0 was added by the source an hour later.
	if v := got["1.0.0"]; !v.Published.Equal(ts(t, "2026-10-22T20:42:07Z")) || v.Origin != "ghsa-malware" {
		t.Errorf("1.0.0 = %+v", v)
	}
	// 1.0.3 was only reported a week on, by another source.
	if v := got["1.0.3"]; !v.Published.Equal(ts(t, "2026-10-29T13:27:58Z")) || !v.Imported.Equal(ts(t, "2026-10-29T13:37:17.414520997Z")) || v.Origin != "amazon-inspector" {
		t.Errorf("1.0.3 = %+v", v)
	}
	if want := []string{"ghsa-malware", "amazon-inspector"}; !reflect.DeepEqual(r.Sources(), want) {
		t.Errorf("sources = %v, want %v", r.Sources(), want)
	}
}

func TestMentions(t *testing.T) {
	r, err := Parse("x/MAL-2026-18196.json", read(t, "MAL-2026-18196.json"))
	if err != nil {
		t.Fatal(err)
	}
	vendors := []Vendor{
		{ID: "socket", Credit: []string{"socket"}, Hosts: []string{"socket.dev"}},
		{ID: "sonatype", Credit: []string{"sonatype"}, Hosts: []string{"sonatype.com"}},
		{ID: "amazon", Credit: []string{"Amazon Inspector"}},
	}
	want := []Mention{{"socket", "credit"}, {"socket", "reference"}, {"amazon", "credit"}}
	if got := r.Mentions(vendors); !reflect.DeepEqual(got, want) {
		t.Errorf("mentions = %v, want %v", got, want)
	}
}

func TestHostMatchesSubdomainsOnly(t *testing.T) {
	if !matchHost([]string{"research.jfrog.com"}, []string{"jfrog.com"}) {
		t.Error("a subdomain should match")
	}
	if matchHost([]string{"notjfrog.com"}, []string{"jfrog.com"}) {
		t.Error("another domain ending the same way must not match")
	}
}

// A report with ranges that end and no list of versions is about the
// versions the ranges begin at.
func TestParseBoundedRange(t *testing.T) {
	data := []byte(`{"id":"MAL-1","published":"2026-01-02T03:04:05Z","affected":[{"package":{"name":"Left_Pad","ecosystem":"PyPI"},
		"ranges":[{"type":"ECOSYSTEM","events":[{"introduced":"1.2.3"},{"fixed":"1.2.4"}]}]}]}`)
	r, err := Parse("osv/malicious/pypi/left-pad/MAL-1.json", data)
	if err != nil {
		t.Fatal(err)
	}
	p := r.Packages[0]
	if p.Key != "left-pad" || p.AllVersions || len(p.Versions) != 1 || p.Versions[0].Key != "1.2.3" {
		t.Errorf("package = %+v", p)
	}
	if !p.Versions[0].Published.Equal(r.Published) {
		t.Errorf("a version no origin speaks for takes the report's date, got %v", p.Versions[0].Published)
	}
}

func TestParseProvisionalID(t *testing.T) {
	data := []byte(`{"affected":[{"package":{"name":"x","ecosystem":"npm"}}]}`)
	r, err := Parse("osv/malicious/npm/x/MAL-0000-ghsa-malware-10d9c18776bd891a.json", data)
	if err != nil {
		t.Fatal(err)
	}
	if r.ID != "MAL-0000-ghsa-malware-10d9c18776bd891a" {
		t.Errorf("id = %q", r.ID)
	}
}

func TestWalk(t *testing.T) {
	var buf bytes.Buffer
	zw := gzip.NewWriter(&buf)
	tw := tar.NewWriter(zw)
	add := func(name string, data []byte) {
		if err := tw.WriteHeader(&tar.Header{Name: name, Mode: 0o644, Size: int64(len(data)), Typeflag: tar.TypeReg}); err != nil {
			t.Fatal(err)
		}
		if _, err := tw.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	add("malicious-packages-main/README.md", []byte("hello"))
	add("malicious-packages-main/osv/malicious/npm/imgdecode/MAL-2026-18196.json", read(t, "MAL-2026-18196.json"))
	add("malicious-packages-main/osv/withdrawn/npm/@baipiaodajun/podman_env/MAL-2026-15642.json", read(t, "MAL-2026-15642.json"))
	add("malicious-packages-main/osv/malicious/npm/broken/MAL-9.json", []byte("{not json"))
	add("malicious-packages-main/osv/unmergable/npm/x/MAL-8.json", read(t, "MAL-2026-18196.json"))
	tw.Close()
	zw.Close()

	withdrawn := map[string]bool{}
	n, skipped, err := Walk(&buf, "osv/malicious/", "osv/withdrawn/", func(r *Report) error {
		withdrawn[r.ID] = !r.Withdrawn.IsZero()
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if n != 2 || skipped != 1 {
		t.Errorf("reports = %d, skipped = %d", n, skipped)
	}
	if want := map[string]bool{"MAL-2026-18196": false, "MAL-2026-15642": true}; !reflect.DeepEqual(withdrawn, want) {
		t.Errorf("withdrawn = %v, want %v", withdrawn, want)
	}
}
