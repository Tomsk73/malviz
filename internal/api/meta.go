package api

import (
	"context"

	"github.com/lib/pq"

	"malviz/internal/facts"
)

func pqArray(s []string) any { return pq.Array(s) }

// meta is what the dashboard needs to label what it shows: the sources and
// what the config says of them, the ecosystems, and the bands.
func (s *Server) meta(ctx context.Context) (any, error) {
	sources, err := s.query(ctx, `SELECT kind, id, name, coalesce(homepage, '') AS homepage, coalesce(notes, '') AS notes, rules
FROM sources ORDER BY sort_order`)
	if err != nil {
		return nil, err
	}
	ecosystems, err := s.query(ctx, `SELECT ecosystem, served, live_from, live_source, reports, blocks FROM ecosystems
ORDER BY served DESC, reports DESC`)
	if err != nil {
		return nil, err
	}
	// Origins the reports name, whether or not the config describes them.
	origins, err := s.query(ctx, `SELECT o AS id, count(*) AS reports FROM mal_reports, unnest(origins) AS o
WHERE withdrawn IS NULL GROUP BY 1 ORDER BY 2 DESC`)
	if err != nil {
		return nil, err
	}
	span, err := s.one(ctx, `SELECT (SELECT min(blocked_at) FROM fact_block) AS first_block,
       (SELECT max(blocked_at) FROM fact_block) AS last_block,
       (SELECT max(published) FROM mal_reports) AS last_report`)
	if err != nil {
		return nil, err
	}
	return row{
		"sources": sources, "ecosystems": ecosystems, "origins": origins, "span": span,
		"lag_bands": facts.LagBands, "lead_bands": facts.LeadBands, "age_bands": facts.AgeBands, "held_bands": facts.HeldBands,
		"statuses": facts.Statuses,
	}, nil
}

// status is what is loaded and when it last was. It is not cached: it is how
// a load in progress is watched.
func (s *Server) status(ctx context.Context) (any, error) {
	runs, err := s.query(ctx, `
SELECT DISTINCT ON (source) source, mode, started_at, finished_at, status, records, coalesce(detail, '') AS detail
FROM ingest_runs ORDER BY source, started_at DESC`)
	if err != nil {
		return nil, err
	}
	ok, err := s.query(ctx, `
SELECT DISTINCT ON (source) source, mode, finished_at, records
FROM ingest_runs WHERE status = 'ok' ORDER BY source, finished_at DESC`)
	if err != nil {
		return nil, err
	}
	counts, err := s.one(ctx, `
SELECT (SELECT count(*) FROM mal_reports WHERE withdrawn IS NULL) AS reports,
       (SELECT count(*) FROM mal_reports WHERE withdrawn IS NOT NULL) AS withdrawn,
       (SELECT max(published) FROM mal_reports) AS last_report,
       (SELECT count(*) FROM block_entries WHERE removed_at IS NULL) AS block_rows,
       (SELECT count(*) FROM block_entries WHERE removed_at IS NOT NULL) AS removed_rows,
       (SELECT max(blocked_at) FROM block_entries WHERE removed_at IS NULL) AS last_block,
       (SELECT count(*) FROM fact_block) AS block_entries,
       (SELECT count(*) FROM public_list_entries) AS public_list_packages`)
	if err != nil {
		return nil, err
	}
	return row{"runs": runs, "last_ok": ok, "counts": counts}, nil
}
