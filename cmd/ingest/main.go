// Command ingest loads the MAL-ID database, Chainguard's block list and the
// public lists into the malviz database and rebuilds the derived tables.
//
//	ingest mal              load the MAL-ID database (always whole: it is one archive)
//	ingest blocklist        load the whole block list, and mark what has left it as removed
//	ingest sync             the MAL-ID database, and the block list rows added since the last load
//	ingest public [ids...]  load every (or the named) public list
//	ingest reclassify       read every stored block's class again from what its row says
//	ingest aggregate        rebuild the derived tables
//	ingest all              mal + blocklist + public + aggregate
//	ingest migrate          apply schema migrations only
//
// The block list is read with a Chainguard token: the one in the environment
// variable the config names (CHAINGUARD_TOKEN), or else the output of
// "chainctl auth token".
package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"malviz/internal/aggregate"
	"malviz/internal/blocklist"
	"malviz/internal/config"
	"malviz/internal/db"
	"malviz/internal/ingest"
)

func main() {
	cfgPath := flag.String("config", envOr("MALVIZ_CONFIG", "configs/sources.yaml"), "path to sources.yaml")
	dsn := flag.String("database-url", "", "PostgreSQL DSN (default $DATABASE_URL)")
	tempDir := flag.String("temp-dir", envOr("MALVIZ_TEMP", os.TempDir()), "scratch directory for downloads")
	skipAgg := flag.Bool("no-aggregate", false, "do not rebuild derived tables after loading")
	workers := flag.Int("blocklist-workers", 8, "requests to the block list API in flight at once")
	overlap := flag.Duration("overlap", 24*time.Hour, "how far before the newest stored block an incremental load starts")
	file := flag.String("blocklist-file", "", "read block list rows from a saved copy of API responses instead of the API")
	chainctl := flag.String("chainctl", "chainctl", "chainctl binary to ask for a token when the environment holds none")
	verbose := flag.Bool("v", false, "log each step")
	flag.Usage = func() {
		fmt.Fprintln(os.Stderr, "usage: ingest [flags] <mal|blocklist|sync|public|reclassify|aggregate|all|migrate> [public list ids...]")
		flag.PrintDefaults()
	}
	flag.Parse()
	if flag.NArg() < 1 {
		flag.Usage()
		os.Exit(2)
	}
	level := slog.LevelInfo
	if *verbose {
		level = slog.LevelDebug
	}
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: level})))

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	cfg, err := config.Load(*cfgPath)
	if err != nil {
		fatal(err)
	}
	conn, err := db.Open(ctx, *dsn, 2*time.Minute)
	if err != nil {
		fatal(err)
	}
	defer conn.Close()
	if err := db.Migrate(ctx, conn); err != nil {
		fatal(fmt.Errorf("migrate: %w", err))
	}
	if err := ingest.SyncSources(ctx, conn, cfg); err != nil {
		fatal(err)
	}
	client := ingest.NewClient()
	client.TempDir = *tempDir
	api := &blocklist.Client{
		API:       cfg.Blocklist.API,
		Token:     blocklist.Tokens(cfg.Blocklist.TokenEnv, *chainctl),
		UserAgent: client.UserAgent,
		Workers:   *workers,
	}

	cmd, args := flag.Arg(0), flag.Args()[1:]
	var failed bool
	loadMAL := func() {
		if _, err := ingest.LoadMAL(ctx, conn, client, cfg); err != nil {
			slog.Error("MAL-ID database load failed", "err", err)
			failed = true
		}
	}
	loadBlocklist := func(full bool) {
		opts := ingest.BlocklistOptions{Full: full, File: *file, Overlap: *overlap}
		if _, err := ingest.LoadBlocklist(ctx, conn, api, cfg, opts); err != nil {
			slog.Error("block list load failed", "err", err)
			failed = true
		}
	}
	loadPublic := func() {
		for _, a := range args {
			if _, ok := cfg.FindList(a); !ok {
				fatal(fmt.Errorf("unknown public list %q", a))
			}
		}
		for _, p := range cfg.PublicLists {
			if len(args) == 0 && !p.IsEnabled() {
				continue
			}
			if len(args) > 0 && !contains(args, p.ID) {
				continue
			}
			if _, err := ingest.LoadPublicList(ctx, conn, client, p); err != nil {
				slog.Error("public list load failed", "list", p.ID, "err", err)
				failed = true
			}
		}
	}

	switch cmd {
	case "migrate":
		slog.Info("migrations applied")
		return
	case "mal":
		loadMAL()
	case "blocklist":
		loadBlocklist(true)
	case "sync":
		loadMAL()
		loadBlocklist(false)
	case "public":
		// The API reads the lists as stored: nothing derived depends on them.
		loadPublic()
		*skipAgg = true
	case "reclassify":
		n, err := ingest.Reclassify(ctx, conn)
		if err != nil {
			fatal(err)
		}
		slog.Info("reclassified", "changed", n)
	case "aggregate":
		*skipAgg = false
	case "all":
		loadMAL()
		loadBlocklist(true)
		args = nil
		loadPublic()
	default:
		flag.Usage()
		os.Exit(2)
	}
	if !*skipAgg {
		if err := aggregate.Rebuild(ctx, conn, cfg); err != nil {
			fatal(err)
		}
	}
	if failed {
		os.Exit(1)
	}
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func fatal(err error) {
	slog.Error(err.Error())
	os.Exit(1)
}
