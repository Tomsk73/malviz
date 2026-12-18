package ingest

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"os"
	"time"

	"malviz/internal/config"
	"malviz/internal/ingestrun"
	"malviz/internal/mal"
)

// LoadMAL replaces the stored MAL-ID database with the repository's current
// state. It returns the number of reports stored.
func LoadMAL(ctx context.Context, conn *sql.DB, client *Client, cfg *config.Config) (int64, error) {
	run, err := ingestrun.Start(ctx, conn, "mal", "full")
	if err != nil {
		return 0, err
	}
	n, err := loadMAL(ctx, conn, client, cfg)
	run.Finish(n, err)
	return n, err
}

func loadMAL(ctx context.Context, conn *sql.DB, client *Client, cfg *config.Config) (int64, error) {
	start := time.Now()
	ref := cfg.Reference
	path, remove, err := client.Download(ctx, ref.URL)
	if err != nil {
		return 0, fmt.Errorf("MAL-ID database: %w", err)
	}
	defer remove()
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()

	vendors := make([]mal.Vendor, 0, len(cfg.Vendors))
	for _, v := range cfg.Vendors {
		vendors = append(vendors, mal.Vendor{ID: v.ID, Credit: v.Credit, Hosts: v.Hosts})
	}

	var stored int64
	if err := conn.QueryRowContext(ctx, `SELECT count(*) FROM mal_reports`).Scan(&stored); err != nil {
		return 0, err
	}

	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	// The database is small enough to replace whole, and a report can change
	// in any part: versions are added, it can be withdrawn. Readers see the
	// old rows until the commit.
	for _, t := range []string{"mal_mentions", "mal_origins", "mal_versions", "mal_packages", "mal_reports"} {
		if _, err := tx.ExecContext(ctx, `DELETE FROM `+t); err != nil {
			return 0, err
		}
	}
	cp := newCopier(ctx, tx, 20000)
	cp.table("mal_reports", "id", "path", "published", "modified", "withdrawn", "imported", "summary",
		"aliases", "origins", "first_origin", "credits", "ref_hosts", "vendors")
	cp.table("mal_packages", "mal_id", "ecosystem", "name", "pkg_key", "all_versions")
	cp.table("mal_versions", "mal_id", "ecosystem", "pkg_key", "ver_key", "version", "published", "imported", "origin")
	cp.table("mal_origins", "mal_id", "source", "origin_id", "imported", "modified", "all_versions", "versions")
	cp.table("mal_mentions", "mal_id", "vendor", "how")

	seen := map[string]bool{}
	var duplicates, withdrawn int
	reports, skipped, err := mal.Walk(f, ref.MaliciousPath, ref.WithdrawnPath, func(r *mal.Report) error {
		if seen[r.ID] {
			duplicates++
			return nil
		}
		seen[r.ID] = true
		if !r.Withdrawn.IsZero() {
			withdrawn++
		}
		mentions := r.Mentions(vendors)
		var named []string
		for _, m := range mentions {
			if len(named) == 0 || named[len(named)-1] != m.Vendor {
				named = append(named, m.Vendor)
			}
			if err := cp.add("mal_mentions", r.ID, m.Vendor, m.How); err != nil {
				return err
			}
		}
		if err := cp.add("mal_reports", r.ID, r.Path, ts(r.Published), ts(r.Modified), ts(r.Withdrawn), ts(r.Imported),
			cut(text(r.Summary), 400), texts(r.Aliases), texts(r.Sources()), r.FirstOrigin, texts(r.Credits), texts(r.RefHosts), texts(named)); err != nil {
			return err
		}
		for _, o := range r.Origins {
			if err := cp.add("mal_origins", r.ID, o.Source, text(o.ID), ts(o.Imported), ts(o.Modified), o.AllVersions, len(o.Versions)); err != nil {
				return err
			}
		}
		for _, p := range r.Packages {
			all := p.AllVersions || len(p.Versions) == 0
			if err := cp.add("mal_packages", r.ID, p.Ecosystem, text(p.Name), text(p.Key), all); err != nil {
				return err
			}
			if all {
				// One row with no version stands for every version.
				if err := cp.add("mal_versions", r.ID, p.Ecosystem, text(p.Key), "", "", ts(r.Published), ts(r.Imported), r.FirstOrigin); err != nil {
					return err
				}
				continue
			}
			for _, v := range p.Versions {
				if err := cp.add("mal_versions", r.ID, p.Ecosystem, text(p.Key), text(v.Key), text(v.Raw), ts(v.Published), ts(v.Imported), v.Origin); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return 0, fmt.Errorf("MAL-ID database: %w", err)
	}
	if err := cp.close(); err != nil {
		return 0, err
	}
	n := cp.total("mal_reports")
	// The database only grows. An empty archive, or one with a fraction of
	// what is stored, is a broken download and must not replace it.
	if n == 0 {
		return 0, fmt.Errorf("the MAL-ID database archive holds no reports under %s or %s; refusing to replace existing data", ref.MaliciousPath, ref.WithdrawnPath)
	}
	if n*2 < stored {
		return 0, fmt.Errorf("the MAL-ID database archive holds %d reports where %d are stored; refusing to replace existing data with what looks like part of it", n, stored)
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	slog.Info("mal: stored", "reports", n, "was", stored, "withdrawn", withdrawn, "packages", cp.total("mal_packages"),
		"versions", cp.total("mal_versions"), "mentions", cp.total("mal_mentions"), "unreadable", skipped,
		"duplicates", duplicates, "read", reports, "took", time.Since(start).Round(time.Second))
	return n, nil
}
