package api

import (
	"context"
	"fmt"

	"malviz/internal/facts"
)

// leadColumn is the hours from Chainguard's own block of a version to the
// database's first report of it, under an anchor: positive when the block
// came first.
func leadColumn(anchor string) string {
	if anchor == facts.AnchorImported {
		return "lead_hours_imp"
	}
	return "lead_hours"
}

// beyondMonthly is what the list holds that the database does not: by month
// and class; and, of Chainguard's own verdicts, how many the database came
// to report later and how long after.
func (s *Server) beyondMonthly(ctx context.Context, p params) (any, error) {
	// Everything on the list with no report behind it, whatever its class:
	// the split by class is the point.
	w := p.blockWhere("blocked_at", false)
	w.add("NOT in_database")
	rows, err := s.query(ctx, `SELECT `+month("blocked_at")+` AS month, class AS key, count(*) AS n
FROM fact_block`+w.sql()+` GROUP BY 1, 2`, w.args...)
	if err != nil {
		return nil, err
	}
	// Chainguard's own verdicts, by the month they were made.
	lead := leadColumn(p.Anchor)
	wo := p.blockWhere("own_at", true)
	const split = `
       count(*) AS own,
       count(*) FILTER (WHERE NOT in_database) AS beyond,
       count(*) FILTER (WHERE in_database AND %[1]s > 0) AS later,
       count(*) FILTER (WHERE in_database AND (%[1]s IS NULL OR %[1]s <= 0)) AS already,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY %[1]s) FILTER (WHERE in_database AND %[1]s > 0) AS median_hours_to_report`
	own, err := s.query(ctx, `SELECT `+month("own_at")+` AS month,`+fmt.Sprintf(split, lead)+`
FROM fact_block`+wo.sql()+` GROUP BY 1 ORDER BY 1`, wo.args...)
	if err != nil {
		return nil, err
	}
	own = byMonth(own, p.months(), func() row {
		return row{"own": int64(0), "beyond": int64(0), "later": int64(0), "already": int64(0), "median_hours_to_report": nil}
	})
	total, err := s.one(ctx, `SELECT`+fmt.Sprintf(split, lead)+` FROM fact_block`+wo.sql(), wo.args...)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "beyond": pivot(rows, p.months(), 0, ""), "own": own, "summary": total}, nil
}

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
		key = "CASE WHEN in_database THEN 'listed' ELSE 'beyond' END"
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
// entry with several signals counts under each.
func (s *Server) signalsMonthly(ctx context.Context, p params) (any, error) {
	w := p.blockWhere("own_at", true)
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
	switch p.get("database") {
	case "":
	case "listed":
		w.add("in_database")
	case "beyond":
		w.add("NOT in_database")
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
