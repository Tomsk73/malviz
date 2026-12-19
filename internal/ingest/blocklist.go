package ingest

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"os"
	"sync"
	"time"

	"github.com/lib/pq"

	"malviz/internal/blocklist"
	"malviz/internal/config"
	"malviz/internal/ingestrun"
)

// BlocklistOptions says how the block list is loaded.
type BlocklistOptions struct {
	// Full reads the whole list and marks what is no longer on it as removed.
	// Otherwise only rows added since the last load are read; the first load
	// is always full.
	Full bool
	// File reads rows from a saved copy of API responses in place of the API.
	// Nothing is marked as removed: a file need not be the whole list.
	File string
	// Overlap is how far before the newest stored row an incremental load
	// starts, to catch rows the API listed late.
	Overlap time.Duration
}

// listFloor is where a full load starts when the list turns out to hold rows
// older than blocklist.start: long before Chainguard Libraries existed.
var listFloor = time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)

// blockColumns are the columns a load writes, in the order it gives them.
var blockColumns = []string{"ecosystem", "name", "pkg_key", "ver_key", "version", "package_wide", "source", "ref_id",
	"kind", "class", "blocked_at", "signals", "description"}

// LoadBlocklist loads Chainguard's block list. It returns the number of rows
// read.
func LoadBlocklist(ctx context.Context, conn *sql.DB, api *blocklist.Client, cfg *config.Config, opts BlocklistOptions) (int64, error) {
	mode := "incremental"
	var since time.Time
	switch {
	case opts.File != "":
		mode = "file"
	case opts.Full:
		mode = "full"
	default:
		var newest sql.NullTime
		if err := conn.QueryRowContext(ctx, `SELECT max(blocked_at) FROM block_entries WHERE removed_at IS NULL`).Scan(&newest); err != nil {
			return 0, err
		}
		if !newest.Valid {
			slog.Info("blocklist: nothing stored yet; loading the whole list")
			mode = "full"
			break
		}
		overlap := opts.Overlap
		if overlap <= 0 {
			overlap = 24 * time.Hour
		}
		since = newest.Time.Add(-overlap)
	}
	run, err := ingestrun.Start(ctx, conn, "blocklist", mode)
	if err != nil {
		return 0, err
	}
	n, err := loadBlocklist(ctx, conn, api, cfg, mode, since, opts.File)
	run.Finish(n, err)
	return n, err
}

func loadBlocklist(ctx context.Context, conn *sql.DB, api *blocklist.Client, cfg *config.Config, mode string, since time.Time, file string) (int64, error) {
	start := time.Now()
	// Rows added while the load runs are left for the next one.
	before := start.UTC().Truncate(time.Second)
	seenAt := before
	if mode == "full" {
		since = cfg.Blocklist.StartTime()
	}

	// What the list itself says it holds, to check the load against.
	var expected int64
	if mode != "file" {
		all, err := api.Count(ctx, time.Time{}, before)
		if err != nil {
			return 0, fmt.Errorf("block list: %w", err)
		}
		if expected, err = api.Count(ctx, since, before); err != nil {
			return 0, fmt.Errorf("block list: %w", err)
		}
		if mode == "full" && all > expected {
			// The list holds rows dated before blocklist.start. They are on
			// the list all the same, so the load goes back far enough to take
			// them in; it costs a few requests for the empty years.
			slog.Warn("blocklist: rows dated before blocklist.start; reading from the beginning", "rows", all-expected, "start", cfg.Blocklist.Start)
			since = listFloor
			if expected, err = api.Count(ctx, since, before); err != nil {
				return 0, fmt.Errorf("block list: %w", err)
			}
			if all-expected > slack(all) {
				return 0, fmt.Errorf("the block list holds %d rows, of which only %d carry a date a load can read them by", all, expected)
			}
		}
		slog.Info("blocklist: reading", "mode", mode, "since", since.Format(time.RFC3339), "before", before.Format(time.RFC3339), "rows", expected, "list_total", all)
	}

	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `CREATE TEMP TABLE stage_block (LIKE block_entries INCLUDING DEFAULTS) ON COMMIT DROP`); err != nil {
		return 0, err
	}
	st, err := tx.PrepareContext(ctx, pq.CopyIn("stage_block", blockColumns...))
	if err != nil {
		return 0, err
	}
	// Pages arrive from several requests at once; the COPY takes one row at a
	// time.
	var mu sync.Mutex
	var staged int64
	lastLog := time.Now()
	emit := func(entries []blocklist.Entry) error {
		mu.Lock()
		defer mu.Unlock()
		for _, e := range entries {
			if _, err := st.ExecContext(ctx, e.Ecosystem, text(e.Name), text(e.Key), text(e.VersionKey), text(e.Version), e.PackageWide,
				text(e.Source), e.RefID, cfg.Blocklist.Kind(e.Source), e.Class, ts(e.BlockedAt), texts(e.Signals), cut(text(e.Description), 2000)); err != nil {
				return err
			}
		}
		staged += int64(len(entries))
		if time.Since(lastLog) > 30*time.Second {
			lastLog = time.Now()
			slog.Info("blocklist: reading", "rows", staged, "of", expected, "elapsed", time.Since(start).Round(time.Second))
		}
		return nil
	}

	var stats blocklist.Stats
	if mode == "file" {
		f, err := os.Open(file)
		if err != nil {
			st.Close()
			return 0, err
		}
		_, err = blocklist.Decode(f, emit)
		f.Close()
		if err != nil {
			st.Close()
			return 0, err
		}
		stats.Rows = staged
	} else {
		if stats, err = api.Fetch(ctx, since, before, emit); err != nil {
			st.Close()
			return 0, fmt.Errorf("block list: %w", err)
		}
	}
	if _, err := st.ExecContext(ctx); err != nil {
		st.Close()
		return 0, err
	}
	if err := st.Close(); err != nil {
		return 0, err
	}

	// A load that came up short must not be taken for the list: on a full
	// load, what it missed would be marked as removed.
	if mode != "file" && expected-stats.Rows > slack(expected) {
		return 0, fmt.Errorf("read %d of the %d rows the block list reports for the period; nothing stored", stats.Rows, expected)
	}
	var stored int64
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM block_entries WHERE removed_at IS NULL`).Scan(&stored); err != nil {
		return 0, err
	}
	if mode == "full" {
		if stats.Rows == 0 {
			return 0, fmt.Errorf("the block list came back empty; refusing to mark every stored row as removed")
		}
		if stats.Rows*2 < stored {
			return 0, fmt.Errorf("the block list came back with %d rows where %d are stored; refusing to treat what looks like part of it as the whole", stats.Rows, stored)
		}
	}

	// The same row can arrive twice (two pages either side of a change); the
	// earliest time is kept.
	res, err := tx.ExecContext(ctx, `
		INSERT INTO block_entries (ecosystem, name, pkg_key, ver_key, version, package_wide, source, ref_id,
		                           kind, class, blocked_at, signals, description, first_seen_at, last_seen_at, removed_at)
		SELECT DISTINCT ON (ecosystem, pkg_key, ver_key, source, ref_id)
		       ecosystem, name, pkg_key, ver_key, version, package_wide, source, ref_id,
		       kind, class, blocked_at, signals, description, $1::timestamptz, $1::timestamptz, NULL
		FROM stage_block
		ORDER BY ecosystem, pkg_key, ver_key, source, ref_id, blocked_at NULLS LAST
		ON CONFLICT (ecosystem, pkg_key, ver_key, source, ref_id) DO UPDATE SET
		       name = EXCLUDED.name, version = EXCLUDED.version, package_wide = EXCLUDED.package_wide,
		       kind = EXCLUDED.kind, class = EXCLUDED.class, blocked_at = EXCLUDED.blocked_at,
		       signals = EXCLUDED.signals, description = EXCLUDED.description,
		       last_seen_at = EXCLUDED.last_seen_at, removed_at = NULL`, seenAt)
	if err != nil {
		return 0, fmt.Errorf("block list merge: %w", err)
	}
	merged, _ := res.RowsAffected()
	var added int64
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM block_entries WHERE first_seen_at = $1`, seenAt).Scan(&added); err != nil {
		return 0, err
	}
	var removed int64
	if mode == "full" {
		// Every row on the list has just been seen. What was not is no longer
		// on it: kept, with the time its absence was noticed.
		res, err := tx.ExecContext(ctx, `
			UPDATE block_entries SET removed_at = $1
			WHERE removed_at IS NULL AND last_seen_at < $1 AND (blocked_at IS NULL OR blocked_at < $2)`, seenAt, before)
		if err != nil {
			return 0, err
		}
		removed, _ = res.RowsAffected()
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	slog.Info("blocklist: stored", "mode", mode, "read", stats.Rows, "expected", expected, "distinct", merged, "new", added,
		"removed", removed, "was", stored, "requests", stats.Requests, "unnamed", stats.Dropped,
		"synced", stats.Synced.Format(time.RFC3339), "stale", stats.Stale, "took", time.Since(start).Round(time.Second))
	if stats.Stale {
		slog.Warn("blocklist: the API answered from a copy of the list it knows to be out of date")
	}
	return stats.Rows, nil
}

// slack is how far a count may fall short of the list's own before the load
// is taken to be incomplete: rows can leave the list while it is being read.
func slack(n int64) int64 {
	s := n / 1000
	if s < 20 {
		s = 20
	}
	return s
}

// Reclassify reads every stored row's class again from what the row says, for when
// the rules in blocklist.Classify have changed. It returns how many rows
// changed class.
func Reclassify(ctx context.Context, conn *sql.DB) (int64, error) {
	rows, err := conn.QueryContext(ctx, `SELECT ecosystem, pkg_key, ver_key, source, ref_id, signals, coalesce(description, ''), class FROM block_entries`)
	if err != nil {
		return 0, err
	}
	type change struct{ eco, pkg, ver, source, ref, class string }
	var changes []change
	for rows.Next() {
		var c change
		var signals []string
		var description, was string
		if err := rows.Scan(&c.eco, &c.pkg, &c.ver, &c.source, &c.ref, pq.Array(&signals), &description, &was); err != nil {
			rows.Close()
			return 0, err
		}
		if c.class = blocklist.Classify(c.source, c.ref, signals, description); c.class != was {
			changes = append(changes, c)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	if len(changes) == 0 {
		return 0, nil
	}
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `CREATE TEMP TABLE stage_class (ecosystem text, pkg_key text, ver_key text, source text, ref_id text, class text) ON COMMIT DROP`); err != nil {
		return 0, err
	}
	cp := newCopier(ctx, tx, 20000)
	cp.table("stage_class", "ecosystem", "pkg_key", "ver_key", "source", "ref_id", "class")
	for _, c := range changes {
		if err := cp.add("stage_class", c.eco, c.pkg, c.ver, c.source, c.ref, c.class); err != nil {
			return 0, err
		}
	}
	if err := cp.close(); err != nil {
		return 0, err
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE block_entries b SET class = s.class FROM stage_class s
		WHERE b.ecosystem = s.ecosystem AND b.pkg_key = s.pkg_key AND b.ver_key = s.ver_key
		  AND b.source = s.source AND b.ref_id = s.ref_id`)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, tx.Commit()
}
