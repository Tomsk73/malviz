package api

import (
	"context"
	"fmt"
	"strings"

	"malviz/internal/facts"
	"malviz/internal/pkgname"
)

// records is the list behind a count: reports of the database with what the
// block list has for each, entries of the block list, or rows that have left
// the list. Every chart's filter has a parameter here, so a count opens the
// list that adds up to it.
func (s *Server) records(ctx context.Context, p params) (any, error) {
	limit, offset, err := p.page(50, 200)
	if err != nil {
		return nil, badRequest(err.Error())
	}
	var q string
	var w *where
	kind := p.get("kind")
	switch kind {
	case "", "reports":
		kind = "reports"
		q, w, err = p.reportRecords()
	case "blocks":
		q, w, err = p.blockRecords()
	case "removed":
		q, w, err = p.removedRecords()
	default:
		err = fmt.Errorf("kind must be reports, blocks or removed")
	}
	if err != nil {
		return nil, badRequest(err.Error())
	}
	total, err := s.one(ctx, `SELECT count(*) AS total FROM (`+q+w.sql()+`) t`, w.args...)
	if err != nil {
		return nil, err
	}
	order, err := p.order()
	if err != nil {
		return nil, badRequest(err.Error())
	}
	rows, err := s.query(ctx, q+w.sql()+order+fmt.Sprintf(" LIMIT %d OFFSET %d", limit, offset), w.args...)
	if err != nil {
		return nil, err
	}
	// The kind is stated with the rows: the three lists have different rows,
	// and whoever holds a page must be able to tell which it is.
	return row{"params": p.echo(), "kind": kind, "rows": rows, "total": total["total"], "limit": limit, "offset": offset}, nil
}

// sorts are the columns a list can be ordered by, per kind, with the default
// direction of each.
var sorts = map[string]map[string]string{
	"reports": {"": "published DESC NULLS LAST", "published": "published DESC NULLS LAST", "blocked_at": "blocked_at DESC NULLS LAST",
		"lag": "lag_hours DESC NULLS LAST", "name": "name"},
	"blocks": {"": "blocked_at DESC NULLS LAST", "blocked_at": "blocked_at DESC NULLS LAST", "wait": "wait_hours DESC NULLS LAST",
		"name": "name"},
	"removed": {"": "removed_at DESC", "removed_at": "removed_at DESC", "blocked_at": "blocked_at DESC NULLS LAST", "name": "name"},
}

func (p params) order() (string, error) {
	kind := p.get("kind")
	if kind == "" {
		kind = "reports"
	}
	o, ok := sorts[kind][p.get("sort")]
	if !ok {
		return "", fmt.Errorf("cannot sort %s by %q", kind, p.get("sort"))
	}
	switch p.get("dir") {
	case "":
	case "asc":
		o = strings.Replace(o, " DESC", " ASC", 1)
	case "desc":
		if !strings.Contains(o, " DESC") {
			o += " DESC"
		}
	default:
		return "", fmt.Errorf("dir must be asc or desc")
	}
	return " ORDER BY " + o + ", ecosystem, name", nil
}

// monthRange narrows the date range to one month when the request names one.
func (p params) monthRange() (params, error) {
	m := p.get("month")
	if m == "" {
		return p, nil
	}
	from, err := parseMonth(m, false)
	if err != nil {
		return p, err
	}
	p.From, p.To = from, from.AddDate(0, 1, 0)
	return p, nil
}

func (p params) reportRecords() (string, *where, error) {
	p, err := p.monthRange()
	if err != nil {
		return "", nil, err
	}
	// "Not blocked right now" is not bound to the date range.
	dated := p.get("dated") != "false"
	w := p.reportWhere(dated)
	lag := facts.LagColumn(p.Anchor)
	if v := p.get("status"); v != "" {
		switch v {
		case facts.Blocked, facts.Partial, facts.Open:
			w.add("status = ?", v)
		case "unblocked":
			w.add("status <> 'blocked'")
		default:
			return "", nil, fmt.Errorf("status must be blocked, partial, open or unblocked")
		}
	}
	switch p.get("timed") {
	case "":
	case "true":
		w.add("timed")
	case "false":
		w.add("NOT timed")
	default:
		return "", nil, fmt.Errorf("timed must be true or false")
	}
	if v := p.get("band"); v != "" {
		ok := false
		for _, b := range facts.LagBands {
			ok = ok || b.ID == v
		}
		if !ok {
			return "", nil, fmt.Errorf("unknown band %q", v)
		}
		w.add("timed AND "+facts.LagBandSQL(lag)+" = ?", v)
	}
	if v := p.get("lead_band"); v != "" {
		ok := false
		for _, b := range facts.LeadBands {
			ok = ok || b.ID == v
		}
		if !ok {
			return "", nil, fmt.Errorf("unknown lead band %q", v)
		}
		w.add("timed AND "+lag+" < 0 AND "+facts.LeadBandSQL("-"+lag)+" = ?", v)
	}
	if v := p.get("first_kind"); v != "" {
		w.add("first_kind = ?", v)
	}
	if v := p.get("first_origin"); v != "" {
		if v == "unrecorded" {
			v = ""
		}
		w.add("first_origin = ?", v)
	}
	if v := p.get("age"); v != "" {
		// Bands of "not blocked right now": by age, for what was reported
		// since the list went live, and everything from before then.
		live := "(SELECT live_from FROM ecosystems e WHERE e.ecosystem = f.ecosystem)"
		if v == "pre" {
			w.add("(published IS NULL OR " + live + " IS NULL OR published < " + live + ")")
		} else {
			ok := false
			for _, b := range facts.AgeBands {
				ok = ok || b.ID == v
			}
			if !ok {
				return "", nil, fmt.Errorf("unknown age band %q", v)
			}
			w.add("published >= "+live+" AND "+facts.AgeBandSQL("extract(epoch FROM (now() - published)) / 3600")+" = ?", v)
		}
	}
	if v := p.get("q"); v != "" {
		w.add("(lower(name) LIKE ? OR lower(mal_id) = ?)", contains(v), strings.ToLower(v))
	}
	// What Chainguard's own verdicts record on the entries of the list the
	// report speaks for: every one of them for a report, the one version for
	// a version a report names.
	own := `b.ecosystem = f.ecosystem AND b.pkg_key = f.pkg_key AND b.own_at IS NOT NULL AND f.mal_id = ANY(b.mal_ids)`
	if p.Unit == facts.UnitVersion {
		own += ` AND (f.all_versions OR b.ver_key = f.ver_key)`
	}
	q := `SELECT mal_id, ecosystem, name, version, all_versions, published, imported, status, blocked_at, own_at, ref_at,
       first_kind, timed, ` + lag + ` AS lag_hours, first_origin, origins, vendors,
       ` + across("credits", "ARRAY[f.mal_id]") + ` AS credits, ` + creditedOf("ARRAY[f.mal_id]") + ` AS credited,
       (SELECT coalesce(array_agg(DISTINCT s.v ORDER BY s.v), '{}') FROM fact_block b, unnest(b.signals) AS s(v) WHERE ` + own + `) AS own_signals`
	if p.Unit == facts.UnitReport {
		q += `, versions, versions_blocked`
	}
	return q + ` FROM ` + facts.Table(p.Unit) + ` f`, w, nil
}

func (p params) blockRecords() (string, *where, error) {
	p, err := p.monthRange()
	if err != nil {
		return "", nil, err
	}
	// The month a block is filed under: when it was first on the list, or
	// when Chainguard's own verdict was made.
	col := "blocked_at"
	switch p.get("by") {
	case "", "blocked_at":
	case "own_at":
		col = "own_at"
	default:
		return "", nil, fmt.Errorf("by must be blocked_at or own_at")
	}
	if p.get("dated") == "false" {
		col = ""
	}
	w := p.blockWhere(col, true)
	wait := waitColumn(p.Anchor)
	if v := p.get("database"); v != "" {
		cond, err := databaseCond(p.Anchor, v)
		if err != nil {
			return "", nil, err
		}
		w.add(cond)
	}
	// How long after the block the database's report came.
	if v := p.get("lead_band"); v != "" {
		ok := false
		for _, b := range facts.LeadBands {
			ok = ok || b.ID == v
		}
		if !ok {
			return "", nil, fmt.Errorf("unknown lead band %q", v)
		}
		w.add(mustCond(p.Anchor, "later")+" AND "+facts.LeadBandSQL(wait)+" = ?", v)
	}
	// How long ago the entry was first blocked.
	if v := p.get("age"); v != "" {
		ok := false
		for _, b := range facts.HeldBands {
			ok = ok || b.ID == v
		}
		if !ok {
			return "", nil, fmt.Errorf("unknown age band %q", v)
		}
		w.add(facts.HeldBandSQL(heldHours)+" = ?", v)
	}
	if v := p.get("first_kind"); v != "" {
		w.add("first_kind = ?", v)
	}
	if v := p.get("kind_of"); v != "" {
		w.add("? = ANY(kinds)", v)
	}
	if v := p.get("source"); v != "" {
		w.add("? = ANY(sources)", v)
	}
	if v := p.get("signal"); v != "" {
		w.add("? = ANY(signals)", v)
	}
	switch p.get("scope") {
	case "":
	case "package":
		w.add("ver_key = ''")
	case "version":
		w.add("ver_key <> ''")
	default:
		return "", nil, fmt.Errorf("scope must be package or version")
	}
	if v := p.get("q"); v != "" {
		w.add("lower(name) LIKE ?", contains(v))
	}
	// Who reported it, across the reports that speak for it: the sources that
	// contributed them, the names and contacts they credit, and the vendors
	// they name.
	const ids = "fact_block.mal_ids"
	return `SELECT ecosystem, name, version, package_wide, blocked_at, own_at, ref_at, takedown_at, first_kind, class,
       sources, signals, mal_ids, in_database, on_withdrawn, mal_published, mal_imported, mal_origin,
       round(` + wait + `::numeric, 3) AS wait_hours,
       ` + across("origins", ids) + ` AS mal_origins, ` + across("credits", ids) + ` AS mal_credits,
       ` + across("vendors", ids) + ` AS mal_vendors, ` + creditedOf(ids) + ` AS mal_credited
FROM fact_block`, w, nil
}

// across is the values of one list column of mal_reports over a set of
// reports: each value once, in the order the reports give them. ids is an
// expression for the reports' ids.
func across(col, ids string) string {
	return `(SELECT coalesce(array_agg(x.v ORDER BY x.n, x.v), '{}') FROM (
            SELECT u.v, min(u.n) AS n FROM mal_reports r, unnest(r.` + col + `) WITH ORDINALITY AS u(v, n)
            WHERE r.id = ANY(` + ids + `) GROUP BY u.v) x)`
}

// creditedOf is the vendors that a set of reports credit, as against those
// the reports only cite. ids is an expression for the reports' ids.
func creditedOf(ids string) string {
	return `(SELECT coalesce(array_agg(DISTINCT m.vendor ORDER BY m.vendor), '{}') FROM mal_mentions m
        WHERE m.mal_id = ANY(` + ids + `) AND m.how = 'credit')`
}

func (p params) removedRecords() (string, *where, error) {
	w := &where{}
	w.add("removed_at IS NOT NULL")
	if len(p.Ecosystems) > 0 {
		w.add("ecosystem = ANY(?)", pqArray(p.Ecosystems))
	}
	if p.Class != "all" {
		w.add("class = ?", p.Class)
	}
	if v := p.get("q"); v != "" {
		w.add("lower(name) LIKE ?", contains(v))
	}
	return `SELECT ecosystem, name, version, package_wide, source, kind, class, ref_id, blocked_at, signals,
       first_seen_at, last_seen_at, removed_at
FROM block_entries`, w, nil
}

// packageSearch finds packages by part of their name, among everything the
// database reports and the list blocks.
func (s *Server) packageSearch(ctx context.Context, q, eco string) (any, error) {
	q = strings.TrimSpace(q)
	if len(q) < 2 {
		return []row{}, nil
	}
	w := &where{}
	w.add("lower(name) LIKE ?", contains(q))
	if e := pkgname.Ecosystem(eco); e != "" {
		w.add("ecosystem = ?", e)
	}
	exact := w.arg(strings.ToLower(q))
	return s.query(ctx, `
SELECT ecosystem, name, bool_or(reported) AS reported, bool_or(blocked) AS blocked
FROM (SELECT ecosystem, pkg_key, name, true AS reported, false AS blocked FROM fact_report`+w.sql()+`
      UNION ALL
      SELECT ecosystem, pkg_key, name, false, true FROM fact_block`+w.sql()+`) t
GROUP BY ecosystem, pkg_key, name
ORDER BY (lower(name) = `+exact+`) DESC, length(name), name LIMIT 20`, w.args...)
}

// packageDetail is everything known about one package: the reports that
// cover it, every row the block list has or had for it, and the public lists
// that name it.
func (s *Server) packageDetail(ctx context.Context, eco, name string) (any, error) {
	eco = pkgname.Ecosystem(eco)
	key := pkgname.Key(eco, name)
	reports, err := s.query(ctx, `
SELECT r.id AS mal_id, p.name, p.all_versions, r.published, r.modified, r.imported, r.withdrawn, r.summary, r.origins,
       r.first_origin, r.vendors, r.credits, `+creditedOf("ARRAY[r.id]")+` AS credited,
       f.status, f.blocked_at, f.own_at, f.ref_at, f.first_kind, f.timed, f.lag_hours, f.lag_hours_imp, f.versions, f.versions_blocked
FROM mal_packages p
JOIN mal_reports r ON r.id = p.mal_id
LEFT JOIN fact_report f ON f.mal_id = p.mal_id AND f.ecosystem = p.ecosystem AND f.pkg_key = p.pkg_key
WHERE p.ecosystem = $1 AND p.pkg_key = $2
ORDER BY r.published NULLS LAST, r.id`, eco, key)
	if err != nil {
		return nil, err
	}
	versions, err := s.query(ctx, `
SELECT mal_id, version, all_versions, published, imported, status, blocked_at, own_at, ref_at, first_kind, timed, lag_hours, lag_hours_imp
FROM fact_report_version WHERE ecosystem = $1 AND pkg_key = $2
ORDER BY published NULLS LAST, version LIMIT 2000`, eco, key)
	if err != nil {
		return nil, err
	}
	blocks, err := s.query(ctx, `
SELECT name, version, package_wide, source, kind, class, ref_id, blocked_at, signals, description, first_seen_at, removed_at
FROM block_entries WHERE ecosystem = $1 AND pkg_key = $2
ORDER BY blocked_at NULLS LAST, version, source LIMIT 2000`, eco, key)
	if err != nil {
		return nil, err
	}
	lists, err := s.query(ctx, `SELECT list, name, title, listed_on::text AS listed_on FROM public_list_entries
WHERE ecosystem = $1 AND pkg_key = $2 ORDER BY listed_on`, eco, key)
	if err != nil {
		return nil, err
	}
	if len(reports) == 0 && len(blocks) == 0 && len(lists) == 0 {
		return nil, notFound("nothing is known about this package: no report covers it and the block list has never held it")
	}
	served, err := s.one(ctx, `SELECT served, live_from, live_source FROM ecosystems WHERE ecosystem = $1`, eco)
	if err != nil {
		return nil, err
	}
	shown := name
	if len(blocks) > 0 {
		shown = str(blocks[0], "name")
	} else if len(reports) > 0 {
		shown = str(reports[0], "name")
	}
	return row{"ecosystem": eco, "name": shown, "ecosystem_state": served, "reports": reports, "versions": versions, "blocks": blocks, "lists": lists}, nil
}

// malDetail is one report in full, with what the block list has for it.
func (s *Server) malDetail(ctx context.Context, id string) (any, error) {
	rep, err := s.one(ctx, `SELECT id, path, published, modified, withdrawn, imported, summary, aliases, origins, first_origin,
       credits, ref_hosts, vendors FROM mal_reports WHERE upper(id) = upper($1)`, id)
	if err != nil {
		return nil, err
	}
	if len(rep) == 0 {
		return nil, notFound("no such report")
	}
	id = str(rep, "id")
	origins, err := s.query(ctx, `SELECT source, origin_id, imported, modified, all_versions, versions FROM mal_origins
WHERE mal_id = $1 ORDER BY imported NULLS LAST`, id)
	if err != nil {
		return nil, err
	}
	packages, err := s.query(ctx, `
SELECT p.ecosystem, p.name, p.all_versions, f.served, f.status, f.blocked_at, f.own_at, f.ref_at, f.first_kind, f.timed,
       f.lag_hours, f.lag_hours_imp, f.versions, f.versions_blocked
FROM mal_packages p LEFT JOIN fact_report f ON f.mal_id = p.mal_id AND f.ecosystem = p.ecosystem AND f.pkg_key = p.pkg_key
WHERE p.mal_id = $1 ORDER BY p.ecosystem, p.name`, id)
	if err != nil {
		return nil, err
	}
	versions, err := s.query(ctx, `
SELECT v.ecosystem, p.name, v.version, v.ver_key = '' AS all_versions, v.published, v.imported, v.origin,
       f.status, f.blocked_at, f.own_at, f.ref_at, f.first_kind, f.timed, f.lag_hours, f.lag_hours_imp
FROM mal_versions v
JOIN mal_packages p ON p.mal_id = v.mal_id AND p.ecosystem = v.ecosystem AND p.pkg_key = v.pkg_key
LEFT JOIN fact_report_version f ON f.mal_id = v.mal_id AND f.ecosystem = v.ecosystem AND f.pkg_key = v.pkg_key AND f.ver_key = v.ver_key
WHERE v.mal_id = $1 ORDER BY v.ecosystem, p.name, v.published NULLS LAST, v.version LIMIT 2000`, id)
	if err != nil {
		return nil, err
	}
	// The rows of the list that name the report, and every row for the
	// packages it covers.
	blocks, err := s.query(ctx, `
SELECT b.ecosystem, b.name, b.version, b.package_wide, b.source, b.kind, b.class, b.ref_id, b.blocked_at, b.signals, b.removed_at
FROM block_entries b
WHERE b.ref_id = $1 OR EXISTS (SELECT 1 FROM mal_packages p WHERE p.mal_id = $1 AND p.ecosystem = b.ecosystem AND p.pkg_key = b.pkg_key)
ORDER BY b.blocked_at NULLS LAST, b.version, b.source LIMIT 2000`, id)
	if err != nil {
		return nil, err
	}
	mentions, err := s.query(ctx, `SELECT vendor, how FROM mal_mentions WHERE mal_id = $1 ORDER BY 1, 2`, id)
	if err != nil {
		return nil, err
	}
	return row{"report": rep, "origins": origins, "packages": packages, "versions": versions, "blocks": blocks, "mentions": mentions}, nil
}
