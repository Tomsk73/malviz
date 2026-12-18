package ingest

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"time"

	"malviz/internal/config"
	"malviz/internal/ingestrun"
	"malviz/internal/publiclist"
)

// LoadPublicList replaces the stored copy of one vendor's public list. It
// returns the number of packages stored.
func LoadPublicList(ctx context.Context, conn *sql.DB, client *Client, list config.PublicList) (int64, error) {
	run, err := ingestrun.Start(ctx, conn, list.ID, "full")
	if err != nil {
		return 0, err
	}
	n, err := loadPublicList(ctx, conn, client, list)
	run.Finish(n, err)
	return n, err
}

func loadPublicList(ctx context.Context, conn *sql.DB, client *Client, list config.PublicList) (int64, error) {
	start := time.Now()
	body, err := client.Read(ctx, list.URL)
	if err != nil {
		return 0, fmt.Errorf("%s: %w", list.ID, err)
	}
	var entries []publiclist.Entry
	var skipped int
	switch list.Type {
	case "jfrog_research":
		entries, skipped, err = publiclist.ParseJFrog(body)
	default:
		err = fmt.Errorf("unknown type %q", list.Type)
	}
	if err != nil {
		return 0, fmt.Errorf("%s: %w", list.ID, err)
	}
	var stored int64
	if err := conn.QueryRowContext(ctx, `SELECT count(*) FROM public_list_entries WHERE list = $1`, list.ID).Scan(&stored); err != nil {
		return 0, err
	}
	n := int64(len(entries))
	if n == 0 {
		return 0, fmt.Errorf("%s lists no packages; refusing to replace existing data", list.ID)
	}
	if n*2 < stored {
		return 0, fmt.Errorf("%s lists %d packages where %d are stored; refusing to replace existing data with what looks like part of it", list.ID, n, stored)
	}

	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM public_list_entries WHERE list = $1`, list.ID); err != nil {
		return 0, err
	}
	cp := newCopier(ctx, tx, 20000)
	cp.table("public_list_entries", "list", "ecosystem", "name", "pkg_key", "title", "listed_on")
	for _, e := range entries {
		if err := cp.add("public_list_entries", list.ID, e.Ecosystem, text(e.Name), text(e.Key), cut(text(e.Title), 400), e.Listed.Format("2006-01-02")); err != nil {
			return 0, err
		}
	}
	if err := cp.close(); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	slog.Info("public list: stored", "list", list.ID, "packages", n, "was", stored, "skipped", skipped,
		"took", time.Since(start).Round(time.Millisecond))
	return n, nil
}
