package api

import (
	"context"
	"fmt"
	"strings"

	"malviz/internal/facts"
)

// Time to block is measured over reports that are blocked and were published
// once their ecosystem's list was live (the timed ones). A block that came
// before the report has a negative time: it is counted as "before" and left
// out of the median, which is over the blocks that followed their report.
const (
	after  = "timed AND %[1]s >= 0"
	before = "timed AND %[1]s < 0"
)

// stats is the SQL for the figures every view of time to block shares.
func stats(lag string) string {
	return fmt.Sprintf(`
       count(*) FILTER (WHERE timed) AS timed,
       count(*) FILTER (WHERE `+before+`) AS before,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY %[1]s) FILTER (WHERE `+after+`) AS median_hours,
       percentile_cont(0.9) WITHIN GROUP (ORDER BY %[1]s) FILTER (WHERE `+after+`) AS p90_hours,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY -%[1]s) FILTER (WHERE `+before+`) AS median_lead_hours`, lag)
}

const statusCounts = `
       count(*) AS total,
       count(*) FILTER (WHERE status = 'blocked') AS blocked,
       count(*) FILTER (WHERE status = 'partial') AS partial,
       count(*) FILTER (WHERE status = 'open') AS open`

// coverageSummary is the headline: how much of the database is blocked, how
// much of it before the report, and the median time to block.
func (s *Server) coverageSummary(ctx context.Context, p params) (any, error) {
	w := p.reportWhere(true)
	lag := facts.LagColumn(p.Anchor)
	total, err := s.one(ctx, `SELECT`+statusCounts+`,`+stats(lag)+`,
       count(*) FILTER (WHERE status = 'blocked' AND NOT timed) AS untimed
FROM `+facts.Table(p.Unit)+w.sql(), w.args...)
	if err != nil {
		return nil, err
	}
	// What the shares leave out: reports for ecosystems the list does not cover.
	q := p
	q.Unserved = true
	wu := q.reportWhere(true)
	wu.add("NOT served")
	unserved, err := s.query(ctx, `SELECT ecosystem, count(*) AS n FROM `+facts.Table(p.Unit)+wu.sql()+` GROUP BY 1 ORDER BY 2 DESC`, wu.args...)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "summary": total, "unserved": unserved}, nil
}

func zeroStatus() row {
	return row{"total": int64(0), "blocked": int64(0), "partial": int64(0), "open": int64(0), "before": int64(0)}
}

// coverageMonthly is the reports of each month by what the list has for them.
func (s *Server) coverageMonthly(ctx context.Context, p params) (any, error) {
	w := p.reportWhere(true)
	lag := facts.LagColumn(p.Anchor)
	rows, err := s.query(ctx, `SELECT `+month(facts.DateColumn(p.Anchor))+` AS month,`+statusCounts+`,
       count(*) FILTER (WHERE `+fmt.Sprintf(before, lag)+`) AS before
FROM `+facts.Table(p.Unit)+w.sql()+` GROUP BY 1 ORDER BY 1`, w.args...)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "rows": byMonth(rows, p.months(), zeroStatus)}, nil
}

// bandCounts is the SQL counting the timed reports in each band of time to
// block, as columns b_<band>.
func bandCounts(lag string) string {
	var b strings.Builder
	for _, band := range facts.LagBands {
		fmt.Fprintf(&b, ",\n       count(*) FILTER (WHERE timed AND %s = '%s') AS \"b_%s\"", facts.LagBandSQL(lag), band.ID, band.ID)
	}
	return b.String()
}

// bands moves a row's b_<band> columns into one object.
func bands(r row) {
	out := map[string]any{}
	for _, band := range facts.LagBands {
		k := "b_" + band.ID
		if v, ok := r[k]; ok {
			out[band.ID] = v
		} else {
			out[band.ID] = int64(0)
		}
		delete(r, k)
	}
	r["bands"] = out
}

// lagMonthly is time to block by the month of the report.
func (s *Server) lagMonthly(ctx context.Context, p params) (any, error) {
	w := p.reportWhere(true)
	lag := facts.LagColumn(p.Anchor)
	rows, err := s.query(ctx, `SELECT `+month(facts.DateColumn(p.Anchor))+` AS month,`+stats(lag)+bandCounts(lag)+`
FROM `+facts.Table(p.Unit)+w.sql()+` GROUP BY 1 ORDER BY 1`, w.args...)
	if err != nil {
		return nil, err
	}
	rows = byMonth(rows, p.months(), func() row {
		return row{"timed": int64(0), "before": int64(0), "median_hours": nil, "p90_hours": nil, "median_lead_hours": nil}
	})
	for _, r := range rows {
		bands(r)
	}
	return row{"params": p.echo(), "rows": rows, "bands": facts.LagBands}, nil
}

// lagDistribution is the timed reports by band of time to block, and within
// each band by what blocked first: Chainguard's own verdict, an import from
// the database, a registry takedown.
func (s *Server) lagDistribution(ctx context.Context, p params) (any, error) {
	w := p.reportWhere(true)
	w.add("timed")
	lag := facts.LagColumn(p.Anchor)
	rows, err := s.query(ctx, `SELECT `+facts.LagBandSQL(lag)+` AS band, first_kind AS kind, count(*) AS n
FROM `+facts.Table(p.Unit)+w.sql()+` GROUP BY 1, 2`, w.args...)
	if err != nil {
		return nil, err
	}
	out := make([]row, 0, len(facts.LagBands))
	var total float64
	for _, band := range facts.LagBands {
		kinds := map[string]float64{}
		var n float64
		for _, r := range rows {
			if str(r, "band") == band.ID {
				kinds[str(r, "kind")] += num(r, "n")
				n += num(r, "n")
			}
		}
		total += n
		out = append(out, row{"band": band.ID, "label": band.Label, "n": n, "kinds": kinds})
	}
	return row{"params": p.echo(), "rows": out, "total": total}, nil
}

// leadMonthly is the blocks that came before their report: how many, and how
// far ahead.
func (s *Server) leadMonthly(ctx context.Context, p params) (any, error) {
	w := p.reportWhere(true)
	lag := facts.LagColumn(p.Anchor)
	w.add(fmt.Sprintf(before, lag))
	table := facts.Table(p.Unit)
	rows, err := s.query(ctx, `SELECT `+month(facts.DateColumn(p.Anchor))+` AS month, count(*) AS n,
       count(*) FILTER (WHERE first_kind = 'own') AS own,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY -`+lag+`) AS median_hours,
       percentile_cont(0.9) WITHIN GROUP (ORDER BY -`+lag+`) AS p90_hours
FROM `+table+w.sql()+` GROUP BY 1 ORDER BY 1`, w.args...)
	if err != nil {
		return nil, err
	}
	rows = byMonth(rows, p.months(), func() row {
		return row{"n": int64(0), "own": int64(0), "median_hours": nil, "p90_hours": nil}
	})
	dist, err := s.query(ctx, `SELECT `+facts.LeadBandSQL("-"+lag)+` AS band, first_kind AS kind, count(*) AS n
FROM `+table+w.sql()+` GROUP BY 1, 2`, w.args...)
	if err != nil {
		return nil, err
	}
	out := make([]row, 0, len(facts.LeadBands))
	for _, band := range facts.LeadBands {
		kinds := map[string]float64{}
		var n float64
		for _, r := range dist {
			if str(r, "band") == band.ID {
				kinds[str(r, "kind")] += num(r, "n")
				n += num(r, "n")
			}
		}
		out = append(out, row{"band": band.ID, "label": band.Label, "n": n, "kinds": kinds})
	}
	total, err := s.one(ctx, `SELECT count(*) AS n, count(*) FILTER (WHERE first_kind = 'own') AS own,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY -`+lag+`) AS median_hours,
       percentile_cont(0.9) WITHIN GROUP (ORDER BY -`+lag+`) AS p90_hours
FROM `+table+w.sql(), w.args...)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "rows": rows, "bands": out, "summary": total}, nil
}

// unblocked is what the database reports and the list does not have, as of
// now: the date range does not apply. A report from before its ecosystem's
// list went live is counted apart from the ones the list has had the chance
// to pick up as they came.
func (s *Server) unblocked(ctx context.Context, p params) (any, error) {
	w := p.reportWhere(false)
	w.add("status <> 'blocked'")
	table := facts.Table(p.Unit)
	from := ` FROM ` + table + ` f LEFT JOIN (SELECT ecosystem, live_from FROM ecosystems) e USING (ecosystem)`
	age := `extract(epoch FROM (now() - f.published)) / 3600`
	total, err := s.one(ctx, `SELECT count(*) AS total, count(*) FILTER (WHERE status = 'open') AS open,
       count(*) FILTER (WHERE status = 'partial') AS partial,
       count(*) FILTER (WHERE f.published >= e.live_from) AS since_live`+from+w.sql(), w.args...)
	if err != nil {
		return nil, err
	}
	ages, err := s.query(ctx, `SELECT CASE WHEN f.published IS NULL OR e.live_from IS NULL OR f.published < e.live_from THEN 'pre'
            ELSE `+facts.AgeBandSQL(age)+` END AS band, status, count(*) AS n`+from+w.sql()+` GROUP BY 1, 2`, w.args...)
	if err != nil {
		return nil, err
	}
	labels := append([]facts.Band{}, facts.AgeBands...)
	labels = append(labels, facts.Band{ID: "pre", Label: "Before the list went live"})
	byAge := make([]row, 0, len(labels))
	for _, band := range labels {
		r := row{"band": band.ID, "label": band.Label, "open": float64(0), "partial": float64(0)}
		for _, a := range ages {
			if str(a, "band") == band.ID {
				r[str(a, "status")] = num(a, "n")
			}
		}
		byAge = append(byAge, r)
	}
	byEco, err := s.query(ctx, `SELECT ecosystem, count(*) AS n, count(*) FILTER (WHERE f.published >= e.live_from) AS since_live`+
		from+w.sql()+` GROUP BY 1 ORDER BY 2 DESC`, w.args...)
	if err != nil {
		return nil, err
	}
	byOrigin, err := s.query(ctx, `SELECT first_origin AS origin, count(*) AS n, count(*) FILTER (WHERE f.published >= e.live_from) AS since_live`+
		from+w.sql()+` GROUP BY 1 ORDER BY 2 DESC`, w.args...)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "summary": total, "by_age": byAge, "by_ecosystem": byEco, "by_origin": byOrigin}, nil
}

// reportsMonthly is what the database published each month, by ecosystem,
// by the source that reported first, or by status. It counts every ecosystem,
// served or not: it is the database's own volume.
func (s *Server) reportsMonthly(ctx context.Context, p params) (any, error) {
	key := "ecosystem"
	switch by := p.get("by"); by {
	case "", "ecosystem":
	case "origin":
		key = "CASE WHEN first_origin = '' THEN 'unrecorded' ELSE first_origin END"
	case "status":
		key = "status"
	default:
		return nil, badRequest("by must be ecosystem, origin or status")
	}
	q := p
	q.Unserved = true
	w := q.reportWhere(true)
	rows, err := s.query(ctx, `SELECT `+month(facts.DateColumn(p.Anchor))+` AS month, `+key+` AS key, count(*) AS n
FROM `+facts.Table(p.Unit)+w.sql()+` GROUP BY 1, 2`, w.args...)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "series": pivot(rows, p.months(), 8, "Other")}, nil
}

// reporters is the reports by who contributed them and by which vendor they
// name, with what the list has for each group; and the public lists against
// the database and the block list.
//
// A vendor being named in a report says who found or wrote about a package.
// None of these rows is what that vendor's product blocks.
func (s *Server) reporters(ctx context.Context, p params) (any, error) {
	w := p.reportWhere(true)
	lag := facts.LagColumn(p.Anchor)
	table := facts.Table(p.Unit)
	origins, err := s.query(ctx, `SELECT o AS id,`+statusCounts+`,
       count(*) FILTER (WHERE first_origin = o) AS first,`+stats(lag)+`
FROM `+table+` f CROSS JOIN LATERAL unnest(CASE WHEN cardinality(origins) = 0 THEN ARRAY['unrecorded'] ELSE origins END) AS o`+
		w.sql()+` GROUP BY 1 ORDER BY 2 DESC`, w.args...)
	if err != nil {
		return nil, err
	}
	vendors, err := s.query(ctx, `SELECT m.vendor AS id, m.how,`+statusCounts+`,`+stats(lag)+`
FROM `+table+` f JOIN mal_mentions m ON m.mal_id = f.mal_id`+w.sql()+` GROUP BY 1, 2 ORDER BY 1, 2`, w.args...)
	if err != nil {
		return nil, err
	}
	// The lists are package names without versions: a package counts as in
	// the database when any report covers it, and as blocked when anything of
	// it is on the list.
	lists, err := s.query(ctx, `
SELECT l.list AS id, l.ecosystem, count(*) AS packages, min(l.listed_on)::text AS first_listed, max(l.listed_on)::text AS last_listed,
       count(*) FILTER (WHERE d.pkg_key IS NOT NULL) AS in_database,
       count(*) FILTER (WHERE b.pkg_key IS NOT NULL) AS on_list,
       count(*) FILTER (WHERE d.pkg_key IS NOT NULL AND b.pkg_key IS NOT NULL) AS both,
       coalesce(bool_or(e.served), false) AS served
FROM public_list_entries l
LEFT JOIN ecosystems e ON e.ecosystem = l.ecosystem
LEFT JOIN (SELECT DISTINCT ecosystem, pkg_key FROM fact_report) d ON d.ecosystem = l.ecosystem AND d.pkg_key = l.pkg_key
LEFT JOIN (SELECT DISTINCT ecosystem, pkg_key FROM fact_block) b ON b.ecosystem = l.ecosystem AND b.pkg_key = l.pkg_key
GROUP BY 1, 2 ORDER BY 1, 3 DESC`)
	if err != nil {
		return nil, err
	}
	return row{"params": p.echo(), "origins": origins, "vendors": vendors, "lists": lists}, nil
}
