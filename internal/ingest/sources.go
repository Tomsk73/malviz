package ingest

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"

	"github.com/lib/pq"

	"malviz/internal/config"
)

// SyncSources stores what the config says about every source, for the
// dashboard to show, and brings the kind of each stored block list row in
// line with what the config now says its source means.
func SyncSources(ctx context.Context, conn *sql.DB, cfg *config.Config) error {
	type row struct {
		kind  string
		n     config.Named
		rules any
	}
	var rows []row
	bl := cfg.Blocklist
	rows = append(rows, row{"blocklist", bl.Named, map[string]any{"api": bl.API, "start": bl.Start, "live_from": bl.LiveFrom}})
	for _, s := range bl.Sources {
		rows = append(rows, row{"block_source", s.Named, map[string]any{"kind": s.Kind}})
	}
	ref := cfg.Reference
	rows = append(rows, row{"reference", ref.Named, map[string]any{"url": ref.URL, "malicious_path": ref.MaliciousPath, "withdrawn_path": ref.WithdrawnPath}})
	for _, o := range ref.Origins {
		rows = append(rows, row{"origin", o, map[string]any{}})
	}
	for _, v := range cfg.Vendors {
		rows = append(rows, row{"vendor", v.Named, map[string]any{"credit": v.Credit, "hosts": v.Hosts}})
	}
	for _, p := range cfg.PublicLists {
		rows = append(rows, row{"public_list", p.Named, map[string]any{"type": p.Type, "url": p.URL, "frozen": p.Frozen, "enabled": p.IsEnabled()}})
	}

	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Whatever the config no longer lists goes.
	if _, err := tx.ExecContext(ctx, `DELETE FROM sources`); err != nil {
		return err
	}
	for i, r := range rows {
		rules, err := json.Marshal(r.rules)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO sources (kind, id, name, homepage, notes, sort_order, rules, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, now())`,
			r.kind, r.n.ID, r.n.Name, r.n.Homepage, r.n.Notes, i, string(rules)); err != nil {
			return fmt.Errorf("source %s %s: %w", r.kind, r.n.ID, err)
		}
	}
	// A row's kind is set when it is loaded. If the config has since changed
	// what a source means, the stored rows follow.
	if _, err := tx.ExecContext(ctx, `
		UPDATE block_entries b SET kind = k.kind
		FROM (SELECT source,
		             CASE WHEN source = ANY($1) THEN 'own'
		                  WHEN source = ANY($2) THEN 'reference'
		                  WHEN source = ANY($3) THEN 'takedown'
		                  ELSE 'other' END AS kind
		      FROM (SELECT DISTINCT source FROM block_entries) s) k
		WHERE b.source = k.source AND b.kind <> k.kind`,
		pq.Array(bl.SourcesOf(config.KindOwn)), pq.Array(bl.SourcesOf(config.KindReference)), pq.Array(bl.SourcesOf(config.KindTakedown))); err != nil {
		return fmt.Errorf("block list kinds: %w", err)
	}
	return tx.Commit()
}
