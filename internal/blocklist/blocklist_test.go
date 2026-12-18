package blocklist

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

const page = `{"items":[
 {"packageName":"@baipiaodajun/podman_env","scope":"MALWARE_SCOPE_PACKAGE","malid":"MAL-2026-15642","source":"osv",
  "blockedAt":"2026-08-31T18:53:12.764Z","ecosystem":"npm",
  "reason":["Removed by the public registry","No trusted provenance or signed release"],
  "description":"OSV: MAL-2026-15642; Malicious code in @baipiaodajun/podman_env (npm)"},
 {"packageName":"Intent_Flow","version":"1.0.10","scope":"MALWARE_SCOPE_VERSION","malid":"chainguard","source":"chainguard",
  "blockedAt":"2026-12-18T15:04:24.935Z","ecosystem":"PyPI",
  "reason":["Detected as greyware","Suspicious network activity","Suspicious network activity"],
  "description":"decider-authored greyware block via ?upsert_blocklist qualifier"},
 {"packageName":"","version":"1.0.0","ecosystem":"npm"}
],"nextPageToken":"abc","totalCount":"544521","syncedAt":"2026-12-18T15:03:30.755442154Z"}`

func TestParsePage(t *testing.T) {
	p, err := ParsePage([]byte(page))
	if err != nil {
		t.Fatal(err)
	}
	if p.Total != 544521 || p.Next != "abc" || p.Dropped != 1 || len(p.Entries) != 2 {
		t.Fatalf("page = %+v", p)
	}
	if p.Synced.IsZero() {
		t.Error("synced not read")
	}
	a := p.Entries[0]
	if !a.PackageWide || a.Version != "" || a.RefID != "MAL-2026-15642" || a.Source != "osv" || a.Class != "malware" {
		t.Errorf("package-wide row = %+v", a)
	}
	if want := time.Date(2026, 8, 31, 18, 53, 12, 764000000, time.UTC); !a.BlockedAt.Equal(want) {
		t.Errorf("blocked at = %v", a.BlockedAt)
	}
	b := p.Entries[1]
	if b.PackageWide || b.Ecosystem != "PyPI" || b.Key != "intent-flow" || b.Name != "Intent_Flow" || b.RefID != "" || b.Class != "greyware" {
		t.Errorf("version row = %+v", b)
	}
	if want := []string{"Detected as greyware", "Suspicious network activity"}; !reflect.DeepEqual(b.Signals, want) {
		t.Errorf("signals = %v", b.Signals)
	}
}

func TestClassify(t *testing.T) {
	for _, c := range []struct {
		source, ref, desc string
		signals           []string
		want              string
	}{
		{"chainguard", "", "decider-authored greyware block", []string{"Embedded binary in source"}, "greyware"},
		{"chainguard", "", "", []string{"Detected as Grayware"}, "greyware"},
		{"osv", "MAL-2026-1", "", nil, "malware"},
		{"ossf-commits", "", "OSV: ", []string{"Publicly confirmed malware"}, "malware"},
		{"npm-registry-takedown", "", "Taken down by npm (security holder)", nil, "malware"},
		{"chainguard", "", "Blocked by Chainguard Sentinel", []string{"Malicious install script", "Declares install scripts"}, "malware"},
		{"chainguard", "", "operator-initiated block", []string{"Blocked by Chainguard"}, "unclassified"},
		{"chainguard", "", "", []string{"No trusted provenance or signed release"}, "unclassified"},
		{"manual", "", "", nil, "unclassified"},
	} {
		if got := Classify(c.source, c.ref, c.signals, c.desc); got != c.want {
			t.Errorf("Classify(%q, %q, %v, %q) = %q, want %q", c.source, c.ref, c.signals, c.desc, got, c.want)
		}
	}
}

func TestDecode(t *testing.T) {
	in := page + "\n" + `{"packageName":"left-pad","version":"9.9.9","scope":"MALWARE_SCOPE_VERSION","source":"manual","ecosystem":"npm"}` + "\n"
	var got []string
	n, err := Decode(strings.NewReader(in), func(es []Entry) error {
		for _, e := range es {
			got = append(got, e.Key+"@"+e.Version)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"@baipiaodajun/podman_env@", "intent-flow@1.0.10", "left-pad@9.9.9"}
	if n != 3 || !reflect.DeepEqual(got, want) {
		t.Errorf("decoded %d: %v", n, got)
	}
}

// fakeAPI serves a list the way the platform API does: rows in [since,
// before), newest first, a page at a time, with the count of all that match.
type fakeAPI struct {
	rows     []item // sorted newest first
	requests atomic.Int64
	refuse   atomic.Int64 // answer this many requests with 401 first
}

func (f *fakeAPI) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.requests.Add(1)
	if r.Header.Get("Authorization") == "Bearer stale" {
		http.Error(w, "token expired", http.StatusUnauthorized)
		return
	}
	q := r.URL.Query()
	since, _ := time.Parse(time.RFC3339Nano, q.Get("since"))
	before, _ := time.Parse(time.RFC3339Nano, q.Get("before"))
	size, _ := strconv.Atoi(q.Get("page_size"))
	if size <= 0 || size > 500 {
		size = 500
	}
	offset, _ := strconv.Atoi(q.Get("page_token"))
	var match []item
	for _, it := range f.rows {
		at, _ := time.Parse(time.RFC3339Nano, it.BlockedAt)
		if !at.Before(since) && at.Before(before) {
			match = append(match, it)
		}
	}
	doc := map[string]any{"totalCount": strconv.Itoa(len(match)), "syncedAt": "2026-12-18T00:00:00Z"}
	end := offset + size
	if end < len(match) {
		doc["nextPageToken"] = strconv.Itoa(end)
	} else {
		end = len(match)
	}
	if offset > len(match) {
		offset = len(match)
	}
	doc["items"] = match[offset:end]
	json.NewEncoder(w).Encode(doc)
}

// A list with a quiet stretch, a burst over ten seconds and a bulk import
// stamped in one instant is read whole, each row once.
func TestFetchReadsEveryRowOnce(t *testing.T) {
	start := time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC)
	var rows []item
	add := func(i int, at time.Time) {
		rows = append(rows, item{PackageName: fmt.Sprintf("pkg-%05d", i), Version: "1.0.0", Scope: "MALWARE_SCOPE_VERSION",
			MalID: "chainguard", Source: "chainguard", BlockedAt: at.Format(time.RFC3339Nano), Ecosystem: "npm", Reason: []string{"Data exfiltration"}})
	}
	n := 0
	for ; n < 3000; n++ { // spread over 125 days
		add(n, start.Add(time.Duration(n)*time.Hour))
	}
	burst := start.Add(40 * 24 * time.Hour)
	for ; n < 7000; n++ { // 4,000 rows over ten seconds
		add(n, burst.Add(time.Duration(n-3000)*2500*time.Microsecond))
	}
	bulk := start.Add(60*24*time.Hour + 500*time.Millisecond)
	for ; n < 12000; n++ { // 5,000 rows in one instant
		add(n, bulk)
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].BlockedAt > rows[j].BlockedAt })

	api := &fakeAPI{rows: rows}
	srv := httptest.NewServer(api)
	defer srv.Close()

	c := &Client{API: srv.URL, Workers: 6, Token: func(context.Context, bool) (string, error) { return "ok", nil }}
	var mu sync.Mutex
	seen := map[string]int{}
	st, err := c.Fetch(context.Background(), start.Add(-time.Hour), start.Add(200*24*time.Hour), func(es []Entry) error {
		mu.Lock()
		defer mu.Unlock()
		for _, e := range es {
			seen[e.Key]++
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if st.Rows != 12000 || len(seen) != 12000 {
		t.Fatalf("rows = %d, distinct = %d, want 12000", st.Rows, len(seen))
	}
	for k, v := range seen {
		if v != 1 {
			t.Fatalf("%s read %d times", k, v)
		}
	}
	// 12,000 rows are 24 pages; dividing windows costs some requests on top.
	if st.Requests < 24 || st.Requests > 150 {
		t.Errorf("requests = %d", st.Requests)
	}
	if st.Synced.IsZero() {
		t.Error("synced not kept")
	}
}

func TestFetchRefreshesARefusedToken(t *testing.T) {
	api := &fakeAPI{rows: []item{{PackageName: "x", Version: "1", Ecosystem: "npm", Source: "chainguard", BlockedAt: "2026-06-01T00:00:00Z"}}}
	srv := httptest.NewServer(api)
	defer srv.Close()

	var refreshes atomic.Int64
	token := "stale"
	var mu sync.Mutex
	c := &Client{API: srv.URL, Token: func(_ context.Context, refresh bool) (string, error) {
		mu.Lock()
		defer mu.Unlock()
		if refresh {
			refreshes.Add(1)
			token = "fresh"
		}
		return token, nil
	}}
	n, err := c.Count(context.Background(), time.Time{}, time.Time{})
	if err != nil {
		t.Fatal(err)
	}
	if n != 0 { // no bounds given: the fake reads them as an empty range
		t.Logf("count = %d", n)
	}
	if refreshes.Load() != 1 {
		t.Errorf("refreshes = %d, want 1", refreshes.Load())
	}
}

func TestFetchStopsOnARefusedTokenThatCannotBeRenewed(t *testing.T) {
	srv := httptest.NewServer(&fakeAPI{})
	defer srv.Close()
	c := &Client{API: srv.URL, Token: func(_ context.Context, refresh bool) (string, error) {
		if refresh {
			return "", fmt.Errorf("the token was refused")
		}
		return "stale", nil
	}}
	_, err := c.Fetch(context.Background(), time.Unix(0, 0), time.Now(), func([]Entry) error { return nil })
	if err == nil || !strings.Contains(err.Error(), "401") {
		t.Fatalf("err = %v, want the 401", err)
	}
}
