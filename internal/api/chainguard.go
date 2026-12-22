package api

import (
	"context"
	"fmt"

	"malviz/internal/facts"
)

// waitColumn is the SQL for the hours from an entry's first block, by any
// source, to the database's first report of it under an anchor: positive
// when the block came first, null when the database has no dated report.
func waitColumn(anchor string) string {
	col := "mal_published"
	if anchor == facts.AnchorImported {
		col = "mal_imported"
	}
	return "(extract(epoch FROM (" + col + " - blocked_at)) / 3600)"
}

// What the database has for an entry of the list. Every entry is exactly one
// of none, later, already and withdrawn; ahead is none and later together,
// the entries that had no report when they were blocked.
//
// An entry that rests only on a report since withdrawn is kept apart: it has
// no report today, but it was blocked because it had one.
//
// An entry first put on the list by an import from the database had its
// report when it was blocked, whatever the dates say: the import is the
// proof. Its report can still carry a later date, where the database dated
// it again after the import, and that is not a block that came first.
func databaseCond(anchor, v string) (string, error) {
	wait := waitColumn(anchor)
	const none = "NOT in_database AND NOT on_withdrawn"
	later := "in_database AND first_kind <> 'reference' AND " + wait + " > 0"
	switch v {
	case "listed":
		return "in_database", nil
	case "beyond":
		return none, nil
	case "later":
		return later, nil
	case "already":
		return "in_database AND (first_kind = 'reference' OR " + wait + " IS NULL OR " + wait + " <= 0)", nil
	case "ahead":
		return "((" + none + ") OR (" + later + "))", nil
	case "withdrawn":
		return "on_withdrawn", nil
	}
	return "", fmt.Errorf("database must be listed, beyond, later, already, ahead or withdrawn")
}

// mustCond is databaseCond for a value written in this package.
func mustCond(anchor, v string) string {
	c, err := databaseCond(anchor, v)
	if err != nil {
		panic(err)
	}
	return c
}

// bandRows lays counts by band and by what blocked first out over the bands,
// in their order.
func bandRows(bands []facts.Band, rows []row) []row {
	out := make([]row, 0, len(bands))
	for _, band := range bands {
		kinds := map[string]float64{}
		var n float64
		for _, r := range rows {
			if str(r, "band") == band.ID {
				kinds[str(r, "kind")] += num(r, "n")
				n += num(r, "n")
			}
		}
		out = append(out, row{"band": band.ID, "label": band.Label, "n": n, "kinds": kinds})
	}
	return out
}

// beyondMonthly is what was added to the list in the range, by what the
// database had for it: no report to this day, a report that came after the
// block, or a report that was there first. For the reports that came after,
// how long after; for the entries still without one, how long they have
// been blocked.
func (s *Server) beyondMonthly(ctx context.Context, p params) (any, error) {
	wait := waitColumn(p.Anchor)
	none, later := mustCond(p.Anchor, "beyond"), mustCond(p.Anchor, "later")
	counts := `
       count(*) AS added,
       count(*) FILTER (WHERE ` + none + `) AS none,
       count(*) FILTER (WHERE ` + later + `) AS later,
       count(*) FILTER (WHERE ` + mustCond(p.Anchor, "already") + `) AS already,
       count(*) FILTER (WHERE on_withdrawn) AS withdrawn,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY ` + wait + `) FILTER (WHERE ` + later + `) AS median_hours,
       percentile_cont(0.9) WITHIN GROUP (ORDER BY ` + wait + `) FILTER (WHERE ` + later + `) AS p90_hours`
	w := p.blockWhere("blocked_at", true)
	total, err := s.one(ctx, `SELECT`+counts+`,
       count(DISTINCT (ecosystem, pkg_key)) FILTER (WHERE `+none+`) AS none_packages,
       count(DISTINCT (ecosystem, pkg_key)) FILTER (WHERE `+later+`) AS later_packages,
       count(*) FILTER (WHERE `+none+` AND first_kind = 'own') AS none_own,
       count(*) FILTER (WHERE `+later+` AND first_kind = 'own') AS later_own
FROM fact_block`+w.sql(), w.args...)
	if err != nil {
		return nil, err
	}
	rows, err := s.query(ctx, `SELECT `+month("blocked_at")+` AS month,`+counts+`
FROM fact_block`+w.sql()+` GROUP BY 1 ORDER BY 1`, w.args...)
	if err != nil {
		return nil, err
	}
	rows = byMonth(rows, p.months(), func() row {
		return row{"added": int64(0), "none": int64(0), "later": int64(0), "already": int64(0), "withdrawn": int64(0),
			"median_hours": nil, "p90_hours": nil}
	})
	byEco, err := s.query(ctx, `SELECT ecosystem,`+counts+`
FROM fact_block`+w.sql()+` GROUP BY 1 ORDER BY (count(*) FILTER (WHERE `+none+`) + count(*) FILTER (WHERE `+later+`)) DESC, 1`, w.args...)
	if err != nil {
		return nil, err
	}
	// How long after the block the report came.
	wl := p.blockWhere("blocked_at", true)
	wl.add(later)
	waits, err := s.query(ctx, `SELECT `+facts.LeadBandSQL(wait)+` AS band, first_kind AS kind, count(*) AS n
FROM fact_block`+wl.sql()+` GROUP BY 1, 2`, wl.args...)
	if err != nil {
		return nil, err
	}
	// How long the entries still without a report have been blocked.
	wn := p.blockWhere("blocked_at", true)
	wn.add(none)
	held, err := s.query(ctx, `SELECT `+facts.HeldBandSQL(heldHours)+` AS band, first_kind AS kind, count(*) AS n
FROM fact_block`+wn.sql()+` GROUP BY 1, 2`, wn.args...)
	if err != nil {
		return nil, err
	}
	// The classes side by side, whatever the class filter says: the database
	// collects malware only, so the split says how much of the rest is
	// something it would never report.
	wc := p.blockWhere("blocked_at", false)
	byClass, err := s.query(ctx, `SELECT class,`+counts+` FROM fact_block`+wc.sql()+` GROUP BY 1 ORDER BY 2 DESC`, wc.args...)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "summary": total, "rows": rows, "by_ecosystem": byEco, "by_class": byClass,
		"waits": bandRows(facts.LeadBands, waits), "held": bandRows(facts.HeldBands, held)}, nil
}

// heldHours is the SQL for how long ago an entry was first blocked.
const heldHours = "(extract(epoch FROM (now() - blocked_at)) / 3600)"

// blocksSummary is the block list as it stands: its size by class, by where
// its entries came from, and per ecosystem. The date range does not apply.
func (s *Server) blocksSummary(ctx context.Context, p params) (any, error) {
	w := p.blockWhere("", true)
	const counts = `
       count(*) AS entries,
       count(DISTINCT (ecosystem, pkg_key)) AS packages,
       count(*) FILTER (WHERE ver_key <> '') AS versions,
       count(*) FILTER (WHERE ver_key = '') AS whole_packages,
       count(*) FILTER (WHERE own_at IS NOT NULL) AS own,
       count(*) FILTER (WHERE ref_at IS NOT NULL) AS reference,
       count(*) FILTER (WHERE takedown_at IS NOT NULL) AS takedown,
       count(*) FILTER (WHERE first_kind = 'own') AS own_first,
       count(*) FILTER (WHERE in_database) AS in_database,
       count(*) FILTER (WHERE on_withdrawn) AS on_withdrawn,
       min(blocked_at) AS first_blocked, max(blocked_at) AS last_blocked`
	total, err := s.one(ctx, `SELECT`+counts+` FROM fact_block`+w.sql(), w.args...)
	if err != nil {
		return nil, err
	}
	byEco, err := s.query(ctx, `SELECT ecosystem,`+counts+`,
       (SELECT live_from FROM ecosystems e WHERE e.ecosystem = f.ecosystem) AS live_from,
       (SELECT live_source FROM ecosystems e WHERE e.ecosystem = f.ecosystem) AS live_source
FROM fact_block f`+w.sql()+` GROUP BY ecosystem ORDER BY 2 DESC`, w.args...)
	if err != nil {
		return nil, err
	}
	// The classes side by side, whatever the class filter says.
	wc := p.blockWhere("", false)
	byClass, err := s.query(ctx, `SELECT class, count(*) AS entries, count(*) FILTER (WHERE in_database) AS in_database,
       count(*) FILTER (WHERE own_at IS NOT NULL) AS own
FROM fact_block`+wc.sql()+` GROUP BY 1 ORDER BY 2 DESC`, wc.args...)
	if err != nil {
		return nil, err
	}
	// The list row by row: one per source that flagged an entry.
	ws := &where{}
	ws.add("removed_at IS NULL")
	if len(p.Ecosystems) > 0 {
		ws.add("ecosystem = ANY(?)", pqArray(p.Ecosystems))
	}
	if p.Class != "all" {
		ws.add("class = ?", p.Class)
	}
	bySource, err := s.query(ctx, `SELECT source, kind, count(*) AS rows, min(blocked_at) AS first_blocked, max(blocked_at) AS last_blocked
FROM block_entries`+ws.sql()+` GROUP BY 1, 2 ORDER BY 3 DESC`, ws.args...)
	if err != nil {
		return nil, err
	}
	wr := &where{}
	wr.add("removed_at IS NOT NULL")
	if len(p.Ecosystems) > 0 {
		wr.add("ecosystem = ANY(?)", pqArray(p.Ecosystems))
	}
	removed, err := s.one(ctx, `SELECT count(*) AS rows, max(removed_at) AS last_removed FROM block_entries`+wr.sql(), wr.args...)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "summary": total, "by_ecosystem": byEco, "by_class": byClass, "by_source": bySource, "removed": removed}, nil
}

// blocksMonthly is what was added to the list each month, split by where it
// came from first, by class, by ecosystem or by whether the database has it.
func (s *Server) blocksMonthly(ctx context.Context, p params) (any, error) {
	key, class := "first_kind", true
	switch by := p.get("by"); by {
	case "", "kind":
	case "class":
		key, class = "class", false
	case "ecosystem":
		key = "ecosystem"
	case "database":
		key = "CASE WHEN in_database THEN 'listed' WHEN on_withdrawn THEN 'withdrawn' ELSE 'beyond' END"
	default:
		return nil, badRequest("by must be kind, class, ecosystem or database")
	}
	w := p.blockWhere("blocked_at", class)
	rows, err := s.query(ctx, `SELECT `+month("blocked_at")+` AS month, `+key+` AS key, count(*) AS n
FROM fact_block`+w.sql()+` GROUP BY 1, 2`, w.args...)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "series": pivot(rows, p.months(), 8, "Other")}, nil
}

// signalsMonthly is the reasons Chainguard's own verdicts give, by month. An
// entry with several signals counts under each. The database parameter keeps
// the verdicts the database has, lacks, or came to report later.
func (s *Server) signalsMonthly(ctx context.Context, p params) (any, error) {
	w := p.blockWhere("own_at", true)
	if v := p.get("database"); v != "" {
		cond, err := databaseCond(p.Anchor, v)
		if err != nil {
			return nil, badRequest(err.Error())
		}
		w.add(cond)
	}
	rows, err := s.query(ctx, `SELECT `+month("own_at")+` AS month, sig AS key, count(*) AS n
FROM fact_block CROSS JOIN LATERAL unnest(signals) AS sig`+w.sql()+` GROUP BY 1, 2`, w.args...)
	if err != nil {
		return nil, err
	}
	total, err := s.one(ctx, `SELECT count(*) AS entries FROM fact_block`+w.sql(), w.args...)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "series": pivot(rows, p.months(), 10, "Other"), "summary": total}, nil
}

// breakdown is the list by package: how much of each is blocked, since when,
// and whether the database has it. The date range does not apply.
func (s *Server) breakdown(ctx context.Context, p params) (any, error) {
	limit, offset, err := p.page(25, 200)
	if err != nil {
		return nil, badRequest(err.Error())
	}
	w := p.blockWhere("", true)
	if q := p.get("q"); q != "" {
		w.add("lower(name) LIKE ?", contains(q))
	}
	switch v := p.get("database"); v {
	case "":
	case "listed", "beyond":
		w.add(mustCond(p.Anchor, v))
	default:
		return nil, badRequest("database must be listed or beyond")
	}
	order := map[string]string{
		"": "last_blocked DESC", "last_blocked": "last_blocked DESC", "first_blocked": "first_blocked",
		"versions": "versions DESC", "name": "name",
	}[p.get("sort")]
	if order == "" {
		return nil, badRequest("sort must be last_blocked, first_blocked, versions or name")
	}
	rows, err := s.query(ctx, `
SELECT ecosystem, min(name) AS name, count(*) FILTER (WHERE ver_key <> '') AS versions, bool_or(ver_key = '') AS whole_package,
       min(blocked_at) AS first_blocked, max(blocked_at) AS last_blocked,
       CASE WHEN bool_or(class = 'malware') THEN 'malware' WHEN bool_or(class = 'greyware') THEN 'greyware' ELSE 'unclassified' END AS class,
       bool_or(in_database) AS in_database, bool_or(own_at IS NOT NULL) AS own, bool_or(ref_at IS NOT NULL) AS reference,
       bool_or(takedown_at IS NOT NULL) AS takedown, count(*) OVER () AS total
FROM fact_block`+w.sql()+` GROUP BY ecosystem, pkg_key ORDER BY `+order+`, ecosystem, pkg_key
LIMIT `+fmt.Sprint(limit)+` OFFSET `+fmt.Sprint(offset), w.args...)
	if err != nil {
		return nil, err
	}
	var total any = int64(0)
	for _, r := range rows {
		total = r["total"]
		delete(r, "total")
	}
	if len(rows) == 0 && offset > 0 {
		// Past the last page: the count is still wanted.
		t, err := s.one(ctx, `SELECT count(DISTINCT (ecosystem, pkg_key)) AS total FROM fact_block`+w.sql(), w.args...)
		if err != nil {
			return nil, err
		}
		total = t["total"]
	}
	return row{"params": p.echo(), "rows": rows, "total": total, "limit": limit, "offset": offset}, nil
}
