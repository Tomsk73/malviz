package publiclist

import "testing"

func TestParseJFrog(t *testing.T) {
	data := []byte(`[
	 {"title":"noon-contracts","description":"","date_published":"2026-05-10","platform":"npm","downloads_text":"<1k total downloads","type":"malicious"},
	 {"title":"log-status - a PII stealer","description":"","date_published":"2020-11-30","platform":"npm","type":"malicious"},
	 {"title":"Requests_Darwin.Lite","date_published":"2024-05-20","platform":"pypi","type":"malicious"},
	 {"title":"noon-contracts","date_published":"2026-05-01","platform":"npm","type":"malicious"},
	 {"title":"","date_published":"2026-05-01","platform":"npm"},
	 {"title":"undated","date_published":"soon","platform":"npm"}
	]`)
	entries, skipped, err := ParseJFrog(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 3 || skipped != 2 {
		t.Fatalf("entries = %d, skipped = %d: %+v", len(entries), skipped, entries)
	}
	if e := entries[0]; e.Name != "noon-contracts" || e.Ecosystem != "npm" || e.Listed.Format("2006-01-02") != "2026-05-01" {
		t.Errorf("a package listed twice keeps its earliest day: %+v", e)
	}
	if e := entries[1]; e.Name != "log-status" || e.Title != "log-status - a PII stealer" {
		t.Errorf("name from a title with a description: %+v", e)
	}
	if e := entries[2]; e.Ecosystem != "PyPI" || e.Key != "requests-darwin-lite" {
		t.Errorf("PyPI entry: %+v", e)
	}
}
