// Package api serves the malviz REST API.
package api

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/lib/pq"

	"malviz/internal/facts"
	"malviz/internal/pkgname"
)

// params are the query parameters the analytics endpoints share.
//
// The date range is read against the reports of the MAL-ID database by the
// date the anchor names, and against the block list by the time a block was
// added.
type params struct {
	From, To   time.Time // month boundaries: From inclusive, To exclusive
	Ecosystems []string  // canonical names; empty means every ecosystem
	// Class limits figures about the block list itself: malware, greyware,
	// unclassified or all. Reports of the database are all malware.
	Class string
	Unit  string // report | version
	// Anchor is the moment a time to block is measured from, and the date a
	// report is filed under: published | imported.
	Anchor string
	// Origin keeps the reports a source contributed to, Vendor the reports
	// that name a vendor.
	Origin string
	Vendor string
	// Credit keeps the reports that credit a name: a fragment of it, looked
	// for among the names and contacts a report credits, whatever the case.
	Credit string
	// Unserved includes reports for ecosystems the block list does not cover.
	Unserved bool
	q        map[string][]string
}

func parseMonth(s string, end bool) (time.Time, error) {
	for _, layout := range []string{"2006-01", "2006-01-02"} {
		if t, err := time.Parse(layout, s); err == nil {
			t = time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC)
			if end {
				t = t.AddDate(0, 1, 0)
			}
			return t, nil
		}
	}
	return time.Time{}, fmt.Errorf("bad month %q (use YYYY-MM)", s)
}

func parseParams(r *http.Request) (params, error) {
	q := r.URL.Query()
	p := params{Class: "malware", Unit: facts.UnitReport, Anchor: facts.AnchorPublished, q: q}
	now := time.Now().UTC()
	thisMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	p.From = thisMonth.AddDate(0, -11, 0)
	p.To = thisMonth.AddDate(0, 1, 0)
	var err error
	if v := q.Get("from"); v != "" {
		if p.From, err = parseMonth(v, false); err != nil {
			return p, err
		}
	}
	if v := q.Get("to"); v != "" {
		if p.To, err = parseMonth(v, true); err != nil {
			return p, err
		}
	}
	if !p.To.After(p.From) {
		return p, fmt.Errorf("to must not be before from")
	}
	for _, e := range strings.Split(q.Get("ecosystem"), ",") {
		if e = pkgname.Ecosystem(e); e != "" {
			p.Ecosystems = append(p.Ecosystems, e)
		}
	}
	if v := q.Get("class"); v != "" {
		switch v {
		case "malware", "greyware", "unclassified", "all":
			p.Class = v
		default:
			return p, fmt.Errorf("class must be malware, greyware, unclassified or all")
		}
	}
	if v := q.Get("unit"); v != "" {
		if v != facts.UnitReport && v != facts.UnitVersion {
			return p, fmt.Errorf("unit must be report or version")
		}
		p.Unit = v
	}
	if v := q.Get("anchor"); v != "" {
		if v != facts.AnchorPublished && v != facts.AnchorImported {
			return p, fmt.Errorf("anchor must be published or imported")
		}
		p.Anchor = v
	}
	p.Origin = strings.TrimSpace(q.Get("origin"))
	p.Vendor = strings.TrimSpace(q.Get("vendor"))
	p.Credit = strings.TrimSpace(q.Get("credit"))
	switch q.Get("unserved") {
	case "", "false", "0":
	case "true", "1":
		p.Unserved = true
	default:
		return p, fmt.Errorf("unserved must be true or false")
	}
	return p, nil
}

// get returns one of the request's other parameters.
func (p params) get(name string) string {
	if v := p.q[name]; len(v) > 0 {
		return strings.TrimSpace(v[0])
	}
	return ""
}

// page reads the paging parameters: a page from 1 and a size up to max.
func (p params) page(def, max int) (limit, offset int, err error) {
	limit, page := def, 1
	if v := p.get("limit"); v != "" {
		if limit, err = strconv.Atoi(v); err != nil || limit < 1 {
			return 0, 0, fmt.Errorf("bad limit %q", v)
		}
	}
	if limit > max {
		limit = max
	}
	if v := p.get("page"); v != "" {
		if page, err = strconv.Atoi(v); err != nil || page < 1 {
			return 0, 0, fmt.Errorf("bad page %q", v)
		}
	}
	return limit, (page - 1) * limit, nil
}

// echo is the parameters as the response states them.
func (p params) echo() map[string]any {
	return map[string]any{
		"from": p.From.Format("2006-01"), "to": p.To.AddDate(0, -1, 0).Format("2006-01"),
		"ecosystem": p.Ecosystems, "class": p.Class, "unit": p.Unit, "anchor": p.Anchor,
		"origin": p.Origin, "vendor": p.Vendor, "credit": p.Credit, "unserved": p.Unserved,
	}
}

// months lists the months of the range, as YYYY-MM.
func (p params) months() []string {
	var out []string
	for t := p.From; t.Before(p.To); t = t.AddDate(0, 1, 0) {
		out = append(out, t.Format("2006-01"))
	}
	return out
}

// where gathers the conditions of a query and their arguments.
type where struct {
	conds []string
	args  []any
}

// add appends a condition. Each "?" in it stands for the next argument.
func (w *where) add(cond string, args ...any) {
	for _, a := range args {
		w.args = append(w.args, a)
		cond = strings.Replace(cond, "?", "$"+strconv.Itoa(len(w.args)), 1)
	}
	w.conds = append(w.conds, cond)
}

// arg registers an argument on its own and returns its placeholder.
func (w *where) arg(a any) string {
	w.args = append(w.args, a)
	return "$" + strconv.Itoa(len(w.args))
}

func (w *where) sql() string {
	if len(w.conds) == 0 {
		return ""
	}
	return " WHERE " + strings.Join(w.conds, " AND ")
}

// month is the SQL for the month a time falls in, as YYYY-MM in UTC.
func month(col string) string {
	return "to_char(" + col + " AT TIME ZONE 'UTC', 'YYYY-MM')"
}

// reportWhere is the conditions the shared parameters put on a fact table of
// reports. dated says whether the date range applies.
func (p params) reportWhere(dated bool) *where {
	w := &where{}
	if !p.Unserved {
		w.add("served")
	}
	if dated {
		col := facts.DateColumn(p.Anchor)
		w.add(col+" >= ? AND "+col+" < ?", p.From, p.To)
	}
	if len(p.Ecosystems) > 0 {
		w.add("ecosystem = ANY(?)", pq.Array(p.Ecosystems))
	}
	if p.Origin != "" {
		if p.Origin == "unrecorded" {
			w.add("cardinality(origins) = 0")
		} else {
			w.add("? = ANY(origins)", p.Origin)
		}
	}
	if p.Vendor != "" {
		w.add("? = ANY(vendors)", p.Vendor)
	}
	if p.Credit != "" {
		w.add(creditCond, contains(p.Credit))
	}
	return w
}

// selfCredit is the fragment that finds Chainguard among the names and
// contacts a report credits.
const selfCredit = "chainguard"

// creditCond keeps the reports that credit a name. Its argument is a LIKE
// pattern, matched against each name and contact a report credits in lower
// case: the way a vendor's fragments are matched when the database is loaded.
// A query that joins another table holding a mal_id must join it with USING.
const creditCond = `mal_id IN (SELECT r.id FROM mal_reports r
        WHERE EXISTS (SELECT 1 FROM unnest(r.credits) AS c(name) WHERE lower(c.name) LIKE ?))`

// blockWhere is the conditions the shared parameters put on fact_block. col
// is the time the date range is read against, empty for none; class says
// whether the class filter applies.
func (p params) blockWhere(col string, class bool) *where {
	w := &where{}
	if col != "" {
		w.add(col+" >= ? AND "+col+" < ?", p.From, p.To)
	}
	if len(p.Ecosystems) > 0 {
		w.add("ecosystem = ANY(?)", pq.Array(p.Ecosystems))
	}
	if class && p.Class != "all" {
		w.add("class = ?", p.Class)
	}
	return w
}

// likeEscape makes user text literal inside a LIKE pattern.
var likeEscape = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// contains is a LIKE pattern matching text anywhere in a value.
func contains(text string) string { return "%" + likeEscape.Replace(strings.ToLower(text)) + "%" }
