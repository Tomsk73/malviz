// Package aggregate rebuilds the derived tables the API reads: what the
// block list holds per version or package, and what it has for every report
// of the MAL-ID database.
package aggregate

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"sort"
	"time"

	"malviz/internal/config"
	"malviz/internal/ingestrun"
)

// Rebuild replaces the derived tables from what is stored. Readers see the
// old tables until it commits.
func Rebuild(ctx context.Context, conn *sql.DB, cfg *config.Config) error {
	run, err := ingestrun.Start(ctx, conn, "aggregate", "aggregate")
	if err != nil {
		return err
	}
	n, err := rebuild(ctx, conn, cfg)
	run.Finish(n, err)
	return err
}

// hours is the SQL for the hours from one time to another, to the second.
func hours(from, to string) string {
	return fmt.Sprintf("round((extract(epoch FROM (%s - %s)) / 3600)::numeric, 3)", to, from)
}

type step struct {
	name string
	sql  string
}

// Each table is analysed as soon as it is filled. The steps that follow join
// against it inside the same transaction, where no autovacuum has seen it
// yet: planned as if it were empty, a join of two tables of a few hundred
// thousand rows runs for hours.
var steps = []step{
	{"sources", `ANALYZE block_entries`},
	{"sources", `ANALYZE mal_reports`},
	{"sources", `ANALYZE mal_packages`},
	{"sources", `ANALYZE mal_versions`},
	{"ecosystems", `DELETE FROM ecosystems`},
	// An ecosystem is served when the block list has rows for it. Reports
	// for the others are left out of every share.
	{"ecosystems", `
INSERT INTO ecosystems (ecosystem, served, reports, blocks)
SELECT e.ecosystem, coalesce(b.n, 0) > 0, coalesce(m.n, 0), coalesce(b.n, 0)
FROM (SELECT ecosystem FROM mal_packages UNION SELECT ecosystem FROM block_entries) e
LEFT JOIN (SELECT p.ecosystem, count(DISTINCT p.mal_id) AS n
           FROM mal_packages p JOIN mal_reports r ON r.id = p.mal_id
           WHERE r.withdrawn IS NULL GROUP BY 1) m ON m.ecosystem = e.ecosystem
LEFT JOIN (SELECT ecosystem, count(*) AS n FROM block_entries WHERE removed_at IS NULL GROUP BY 1) b
       ON b.ecosystem = e.ecosystem`},
	// The day an ecosystem's list went live: the day after the last bulk
	// import of old reports. A bulk import is a day on which a twentieth of
	// the ecosystem's imported rows arrived (and at least a hundred), half of
	// them for reports already a week old. Without one, the day after the
	// list's first row.
	{"ecosystems", `
WITH ref AS (
    SELECT b.ecosystem, date_trunc('day', b.blocked_at) AS day, count(*) AS n,
           count(*) FILTER (WHERE r.published < b.blocked_at - interval '7 days') AS old
    FROM block_entries b JOIN mal_reports r ON r.id = b.ref_id
    WHERE b.kind = 'reference' AND b.ref_id <> '' AND b.blocked_at IS NOT NULL AND b.removed_at IS NULL
    GROUP BY 1, 2
), tot AS (
    SELECT ecosystem, sum(n) AS total FROM ref GROUP BY 1
), bulk AS (
    SELECT ref.ecosystem, max(ref.day) AS day
    FROM ref JOIN tot ON tot.ecosystem = ref.ecosystem
    WHERE ref.n >= greatest(100, tot.total * 0.05) AND ref.old * 2 >= ref.n
    GROUP BY 1
), begun AS (
    SELECT ecosystem, date_trunc('day', min(blocked_at)) AS day
    FROM block_entries WHERE blocked_at IS NOT NULL AND removed_at IS NULL GROUP BY 1
)
UPDATE ecosystems e
SET live_from = coalesce(bulk.day, begun.day) + interval '1 day',
    live_source = CASE WHEN bulk.day IS NOT NULL THEN 'bulk' ELSE 'first' END
FROM begun LEFT JOIN bulk ON bulk.ecosystem = begun.ecosystem
WHERE begun.ecosystem = e.ecosystem`},

	{"fact_block", `DELETE FROM fact_block`},
	// One row per version or whole package on the list, with the reports of
	// the database that speak for it. A report speaks for a blocked version
	// when it names that version or covers every version; it speaks for a
	// block on a whole package when it is about that package at all. Where no
	// report matches by name, the one a row names by its MAL-ID is taken.
	{"fact_block", `
WITH live AS (
    SELECT * FROM block_entries WHERE removed_at IS NULL
), agg AS (
    SELECT ecosystem, pkg_key, ver_key,
           (array_agg(name ORDER BY blocked_at NULLS LAST, source))[1] AS name,
           (array_agg(version ORDER BY blocked_at NULLS LAST, source))[1] AS version,
           bool_or(package_wide) AS package_wide,
           min(blocked_at) AS blocked_at,
           min(blocked_at) FILTER (WHERE kind = 'own') AS own_at,
           min(blocked_at) FILTER (WHERE kind = 'reference') AS ref_at,
           min(blocked_at) FILTER (WHERE kind = 'takedown') AS takedown_at,
           min(blocked_at) FILTER (WHERE kind = 'other') AS other_at,
           (array_agg(kind ORDER BY blocked_at NULLS LAST, kind))[1] AS first_kind,
           CASE WHEN bool_or(class = 'malware') THEN 'malware'
                WHEN bool_or(class = 'greyware') THEN 'greyware'
                ELSE 'unclassified' END AS class,
           array_agg(DISTINCT source ORDER BY source) AS sources,
           array_agg(DISTINCT kind ORDER BY kind) AS kinds,
           array_remove(array_agg(DISTINCT ref_id ORDER BY ref_id), '') AS ref_ids
    FROM live GROUP BY ecosystem, pkg_key, ver_key
), sig AS (
    SELECT ecosystem, pkg_key, ver_key, array_agg(DISTINCT s ORDER BY s) AS signals
    FROM live, unnest(signals) AS s GROUP BY ecosystem, pkg_key, ver_key
), mv AS (
    SELECT v.ecosystem, v.pkg_key, v.ver_key, v.mal_id, v.published, v.imported, v.origin,
           r.withdrawn IS NOT NULL AS withdrawn
    FROM mal_versions v JOIN mal_reports r ON r.id = v.mal_id
), hit AS (
    SELECT a.ecosystem, a.pkg_key, a.ver_key, v.mal_id, v.published, v.imported, v.origin, v.withdrawn
    FROM agg a JOIN mv v ON v.ecosystem = a.ecosystem AND v.pkg_key = a.pkg_key AND v.ver_key = a.ver_key
    UNION ALL
    SELECT a.ecosystem, a.pkg_key, a.ver_key, v.mal_id, v.published, v.imported, v.origin, v.withdrawn
    FROM agg a JOIN mv v ON v.ecosystem = a.ecosystem AND v.pkg_key = a.pkg_key AND v.ver_key = ''
    WHERE a.ver_key <> ''
    UNION ALL
    SELECT a.ecosystem, a.pkg_key, a.ver_key, v.mal_id, v.published, v.imported, v.origin, v.withdrawn
    FROM agg a JOIN mv v ON v.ecosystem = a.ecosystem AND v.pkg_key = a.pkg_key AND v.ver_key <> ''
    WHERE a.ver_key = ''
), known AS (
    SELECT ecosystem, pkg_key, ver_key,
           array_agg(DISTINCT mal_id ORDER BY mal_id) FILTER (WHERE NOT withdrawn) AS mal_ids,
           min(published) FILTER (WHERE NOT withdrawn) AS published,
           min(imported) FILTER (WHERE NOT withdrawn) AS imported,
           (array_agg(origin ORDER BY published NULLS LAST) FILTER (WHERE NOT withdrawn))[1] AS origin,
           bool_or(NOT withdrawn) AS live, bool_or(withdrawn) AS withdrawn
    FROM hit GROUP BY ecosystem, pkg_key, ver_key
), named AS (
    SELECT a.ecosystem, a.pkg_key, a.ver_key,
           array_agg(DISTINCT r.id ORDER BY r.id) FILTER (WHERE r.withdrawn IS NULL) AS mal_ids,
           min(r.published) FILTER (WHERE r.withdrawn IS NULL) AS published,
           min(r.imported) FILTER (WHERE r.withdrawn IS NULL) AS imported,
           (array_agg(r.first_origin ORDER BY r.published NULLS LAST) FILTER (WHERE r.withdrawn IS NULL))[1] AS origin,
           bool_or(r.withdrawn IS NULL) AS live, bool_or(r.withdrawn IS NOT NULL) AS withdrawn
    FROM agg a CROSS JOIN LATERAL unnest(a.ref_ids) AS rid JOIN mal_reports r ON r.id = rid
    GROUP BY a.ecosystem, a.pkg_key, a.ver_key
), m AS (
    SELECT a.*, coalesce(s.signals, '{}') AS signals,
           coalesce(k.live, false) AS by_name,
           coalesce(k.live, false) OR coalesce(n.live, false) AS reported,
           coalesce(k.withdrawn, false) OR coalesce(n.withdrawn, false) AS withdrawn,
           CASE WHEN coalesce(k.live, false) THEN k.mal_ids ELSE coalesce(n.mal_ids, '{}') END AS mal_ids,
           CASE WHEN coalesce(k.live, false) THEN k.published ELSE n.published END AS mal_published,
           CASE WHEN coalesce(k.live, false) THEN k.imported ELSE n.imported END AS mal_imported,
           coalesce(CASE WHEN coalesce(k.live, false) THEN k.origin ELSE n.origin END, '') AS mal_origin
    FROM agg a
    LEFT JOIN sig s ON s.ecosystem = a.ecosystem AND s.pkg_key = a.pkg_key AND s.ver_key = a.ver_key
    LEFT JOIN known k ON k.ecosystem = a.ecosystem AND k.pkg_key = a.pkg_key AND k.ver_key = a.ver_key
    LEFT JOIN named n ON n.ecosystem = a.ecosystem AND n.pkg_key = a.pkg_key AND n.ver_key = a.ver_key
)
INSERT INTO fact_block (ecosystem, name, pkg_key, ver_key, version, package_wide, blocked_at, own_at, ref_at, takedown_at,
                        first_kind, class, sources, kinds, signals, mal_ids, in_database, on_withdrawn,
                        mal_published, mal_imported, mal_origin, lead_hours, lead_hours_imp)
SELECT ecosystem, name, pkg_key, ver_key, version, package_wide, blocked_at, own_at, ref_at, takedown_at,
       -- What blocked it first. The rows of several sources for one version
       -- usually carry one time, the version's own, so the times do not say
       -- which source came first. A public source is then taken to have: the
       -- database where its report had arrived by that time, otherwise
       -- another public source or the registry. Chainguard's own verdict is
       -- credited where it stands alone at the earliest time, or beside a
       -- report the database did not yet hold, so its count is a floor.
       CASE WHEN blocked_at IS NULL THEN first_kind
            WHEN ref_at = blocked_at AND (kinds = ARRAY['reference'] OR (mal_imported IS NOT NULL AND blocked_at >= mal_imported)) THEN 'reference'
            WHEN other_at = blocked_at THEN 'other'
            WHEN takedown_at = blocked_at THEN 'takedown'
            WHEN own_at = blocked_at THEN 'own'
            ELSE first_kind END,
       class, sources, kinds, signals, mal_ids,
       -- A row imported from the database is in the database, whether or not
       -- its report could be found, unless that report has been withdrawn.
       reported OR (ref_at IS NOT NULL AND NOT withdrawn),
       NOT reported AND withdrawn AND own_at IS NULL AND takedown_at IS NULL,
       mal_published, mal_imported, mal_origin,
       CASE WHEN own_at IS NOT NULL AND mal_published IS NOT NULL THEN ` + hours("own_at", "mal_published") + ` END,
       CASE WHEN own_at IS NOT NULL AND mal_imported IS NOT NULL THEN ` + hours("own_at", "mal_imported") + ` END
FROM m`},
	{"fact_block", `ANALYZE fact_block`},

	{"fact_report_version", `DELETE FROM fact_report_version`},
	// One row per version a report names. A named version is blocked by its
	// own row or by a block on the whole package, whichever came first. A
	// report about all versions is blocked by a block on the whole package
	// and partly blocked when only versions of the package are on the list;
	// its first block is the first row for the package of either sort, since
	// the report names no version to compare with.
	//
	// The two sets joined here are built as tables of their own and analysed
	// first. Left as subqueries, the planner takes the three-column joins
	// behind them to yield a row or two and nests a scan of every blocked
	// package inside every report.
	{"fact_report_version", `
CREATE TEMP TABLE agg_rv ON COMMIT DROP AS
SELECT v.mal_id, v.ecosystem, p.name, v.pkg_key, v.ver_key, v.version, v.ver_key = '' AS all_versions,
       v.published, v.imported, r.first_origin, r.origins, r.vendors
FROM mal_versions v
JOIN mal_reports r ON r.id = v.mal_id
JOIN mal_packages p ON p.mal_id = v.mal_id AND p.ecosystem = v.ecosystem AND p.pkg_key = v.pkg_key
WHERE r.withdrawn IS NULL`},
	{"fact_report_version", `ANALYZE agg_rv`},
	// The first block of any version of a package.
	{"fact_report_version", `
CREATE TEMP TABLE agg_anyver ON COMMIT DROP AS
SELECT ecosystem, pkg_key, min(blocked_at) AS blocked_at, min(own_at) AS own_at, min(ref_at) AS ref_at,
       (array_agg(first_kind ORDER BY blocked_at NULLS LAST))[1] AS first_kind
FROM fact_block WHERE ver_key <> '' GROUP BY ecosystem, pkg_key`},
	{"fact_report_version", `CREATE UNIQUE INDEX ON agg_anyver (ecosystem, pkg_key)`},
	{"fact_report_version", `ANALYZE agg_anyver`},
	{"fact_report_version", `
WITH x AS (
    SELECT rv.*, coalesce(e.served, false) AS served, e.live_from,
           CASE WHEN w.ecosystem IS NOT NULL OR b.ecosystem IS NOT NULL THEN 'blocked'
                WHEN a.ecosystem IS NOT NULL THEN 'partial'
                ELSE 'open' END AS status,
           least(w.blocked_at, b.blocked_at, a.blocked_at) AS blocked_at,
           least(w.own_at, b.own_at, a.own_at) AS own_at,
           least(w.ref_at, b.ref_at, a.ref_at) AS ref_at,
           CASE WHEN w.blocked_at IS NOT NULL
                     AND w.blocked_at <= coalesce(least(b.blocked_at, a.blocked_at), 'infinity') THEN w.first_kind
                ELSE coalesce(b.first_kind, a.first_kind, w.first_kind, '') END AS first_kind
    FROM agg_rv rv
    LEFT JOIN ecosystems e ON e.ecosystem = rv.ecosystem
    LEFT JOIN fact_block w ON w.ecosystem = rv.ecosystem AND w.pkg_key = rv.pkg_key AND w.ver_key = ''
    LEFT JOIN fact_block b ON NOT rv.all_versions AND b.ecosystem = rv.ecosystem AND b.pkg_key = rv.pkg_key
                          AND b.ver_key = rv.ver_key
    LEFT JOIN agg_anyver a ON rv.all_versions AND a.ecosystem = rv.ecosystem AND a.pkg_key = rv.pkg_key
)
INSERT INTO fact_report_version (mal_id, ecosystem, name, pkg_key, ver_key, version, all_versions, published, imported,
                                 first_origin, origins, vendors, served, status, blocked_at, own_at, ref_at, first_kind,
                                 timed, lag_hours, lag_hours_imp)
SELECT mal_id, ecosystem, name, pkg_key, ver_key, version, all_versions, published, imported,
       first_origin, origins, vendors, served, status, blocked_at, own_at, ref_at, first_kind,
       -- Time to block counts for what was reported once the list was live.
       status = 'blocked' AND served AND blocked_at IS NOT NULL AND published IS NOT NULL
           AND live_from IS NOT NULL AND published >= live_from,
       CASE WHEN blocked_at IS NOT NULL AND published IS NOT NULL THEN ` + hours("published", "blocked_at") + ` END,
       CASE WHEN blocked_at IS NOT NULL AND imported IS NOT NULL THEN ` + hours("imported", "blocked_at") + ` END
FROM x`},
	{"fact_report_version", `ANALYZE fact_report_version`},

	{"fact_report", `DELETE FROM fact_report`},
	// One row per report and package. It is blocked when all of its versions
	// are, partly when some are; its first block is the first of any of them,
	// measured from the report's own date.
	{"fact_report", `
WITH g AS (
    SELECT mal_id, ecosystem, pkg_key, min(name) AS name, bool_or(all_versions) AS all_versions,
           count(*) FILTER (WHERE NOT all_versions) AS versions,
           count(*) FILTER (WHERE NOT all_versions AND status = 'blocked') AS versions_blocked,
           bool_or(served) AS served,
           CASE WHEN bool_and(status = 'blocked') THEN 'blocked'
                WHEN bool_or(status <> 'open') THEN 'partial'
                ELSE 'open' END AS status,
           min(blocked_at) AS blocked_at, min(own_at) AS own_at, min(ref_at) AS ref_at,
           coalesce((array_agg(first_kind ORDER BY blocked_at) FILTER (WHERE blocked_at IS NOT NULL))[1], '') AS first_kind
    FROM fact_report_version GROUP BY mal_id, ecosystem, pkg_key
)
INSERT INTO fact_report (mal_id, ecosystem, name, pkg_key, all_versions, versions, versions_blocked, published, imported,
                         first_origin, origins, vendors, served, status, blocked_at, own_at, ref_at, first_kind,
                         timed, lag_hours, lag_hours_imp)
SELECT g.mal_id, g.ecosystem, g.name, g.pkg_key, g.all_versions, g.versions, g.versions_blocked, r.published, r.imported,
       r.first_origin, r.origins, r.vendors, g.served, g.status, g.blocked_at, g.own_at, g.ref_at, g.first_kind,
       g.status = 'blocked' AND g.served AND g.blocked_at IS NOT NULL AND r.published IS NOT NULL
           AND e.live_from IS NOT NULL AND r.published >= e.live_from,
       CASE WHEN g.blocked_at IS NOT NULL AND r.published IS NOT NULL THEN ` + hours("r.published", "g.blocked_at") + ` END,
       CASE WHEN g.blocked_at IS NOT NULL AND r.imported IS NOT NULL THEN ` + hours("r.imported", "g.blocked_at") + ` END
FROM g
JOIN mal_reports r ON r.id = g.mal_id
LEFT JOIN ecosystems e ON e.ecosystem = g.ecosystem`},
}

func rebuild(ctx context.Context, conn *sql.DB, cfg *config.Config) (int64, error) {
	start := time.Now()
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	// Days are UTC days whatever the server's time zone.
	if _, err := tx.ExecContext(ctx, `SET LOCAL TIME ZONE 'UTC'`); err != nil {
		return 0, err
	}
	run := func(s step) error {
		t := time.Now()
		res, err := tx.ExecContext(ctx, s.sql)
		if err != nil {
			return fmt.Errorf("rebuild %s: %w", s.name, err)
		}
		n, _ := res.RowsAffected()
		slog.Debug("aggregate: step", "table", s.name, "rows", n, "took", time.Since(t).Round(time.Millisecond))
		return nil
	}
	for i, s := range steps {
		if err := run(s); err != nil {
			return 0, err
		}
		// The config's own days for going live replace the derived ones,
		// before anything is measured against them.
		if s.name == "ecosystems" && i+1 < len(steps) && steps[i+1].name != "ecosystems" {
			ecos := make([]string, 0, len(cfg.Blocklist.LiveFrom))
			for eco := range cfg.Blocklist.LiveFrom {
				ecos = append(ecos, eco)
			}
			sort.Strings(ecos)
			for _, eco := range ecos {
				if _, err := tx.ExecContext(ctx, `UPDATE ecosystems SET live_from = $2::date, live_source = 'config' WHERE ecosystem = $1`,
					eco, cfg.Blocklist.LiveFrom[eco]); err != nil {
					return 0, fmt.Errorf("rebuild ecosystems: %w", err)
				}
			}
		}
	}
	for _, t := range []string{"ecosystems", "fact_report"} {
		if _, err := tx.ExecContext(ctx, `ANALYZE `+t); err != nil {
			return 0, err
		}
	}

	var blocks, inDB, reports, blocked, partial, timed, versions int64
	if err := tx.QueryRowContext(ctx, `SELECT count(*), count(*) FILTER (WHERE in_database) FROM fact_block`).Scan(&blocks, &inDB); err != nil {
		return 0, err
	}
	if err := tx.QueryRowContext(ctx, `
		SELECT count(*), count(*) FILTER (WHERE status = 'blocked'), count(*) FILTER (WHERE status = 'partial'),
		       count(*) FILTER (WHERE timed)
		FROM fact_report WHERE served`).Scan(&reports, &blocked, &partial, &timed); err != nil {
		return 0, err
	}
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM fact_report_version`).Scan(&versions); err != nil {
		return 0, err
	}
	// Rows that name a report the database does not have, and rows whose
	// report is there but under another package name: both are worth a look
	// when they are many.
	var unknownRef, nameMiss int64
	if err := tx.QueryRowContext(ctx, `
		SELECT count(*) FILTER (WHERE r.id IS NULL),
		       count(*) FILTER (WHERE r.id IS NOT NULL AND NOT EXISTS (
		           SELECT 1 FROM mal_packages p
		           WHERE p.mal_id = b.ref_id AND p.ecosystem = b.ecosystem AND p.pkg_key = b.pkg_key))
		FROM block_entries b LEFT JOIN mal_reports r ON r.id = b.ref_id
		WHERE b.ref_id <> '' AND b.removed_at IS NULL`).Scan(&unknownRef, &nameMiss); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	slog.Info("aggregate: rebuilt", "blocked_coordinates", blocks, "in_database", inDB, "reports", reports, "blocked", blocked,
		"partly", partial, "timed", timed, "report_versions", versions, "rows_naming_unknown_report", unknownRef,
		"rows_under_another_name", nameMiss, "took", time.Since(start).Round(time.Millisecond))
	return blocks + reports + versions, nil
}
