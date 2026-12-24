package api

import (
	"context"
	"time"
)

// report gathers the figures of a period into one document: what the summary
// page shows and prints. Every part is the answer of the endpoint of the
// same name, so the report cannot disagree with the dashboard.
func (s *Server) report(ctx context.Context, p params) (any, error) {
	parts := []struct {
		name string
		fn   func(context.Context, params) (any, error)
	}{
		{"coverage", s.coverageSummary},
		{"coverage_monthly", s.coverageMonthly},
		{"lag", s.lagDistribution},
		{"lag_monthly", s.lagMonthly},
		{"lead", s.leadMonthly},
		{"beyond", s.beyondMonthly},
		{"unblocked", s.unblocked},
		{"blocks", s.blocksSummary},
		{"reporters", s.reporters},
		// The same headline over the reports that credit Chainguard.
		{"credited", func(ctx context.Context, p params) (any, error) {
			p.Credit = selfCredit
			return s.coverageSummary(ctx, p)
		}},
	}
	out := row{"params": p.echo(), "generated_at": time.Now().UTC()}
	for _, part := range parts {
		v, err := part.fn(ctx, p)
		if err != nil {
			return nil, err
		}
		out[part.name] = v
	}
	meta, err := s.meta(ctx)
	if err != nil {
		return nil, err
	}
	out["meta"] = meta
	status, err := s.status(ctx)
	if err != nil {
		return nil, err
	}
	out["status"] = status
	return out, nil
}
