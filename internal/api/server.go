package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Server holds the database handle and a small response cache.
type Server struct {
	db    *sql.DB
	cache struct {
		sync.Mutex
		stamp   time.Time
		checked time.Time
		items   map[string]cached
	}
}

type cached struct {
	body  []byte
	stamp time.Time
}

// New builds a Server.
func New(conn *sql.DB) *Server {
	s := &Server{db: conn}
	s.cache.items = map[string]cached{}
	return s
}

// Handler returns the HTTP mux.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ok")) })
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancel()
		if err := s.db.PingContext(ctx); err != nil {
			http.Error(w, "database unavailable", http.StatusServiceUnavailable)
			return
		}
		w.Write([]byte("ready"))
	})

	// What is loaded and how it is read.
	mux.HandleFunc("GET /api/v1/meta", s.cachedJSON(func(ctx context.Context, r *http.Request) (any, error) { return s.meta(ctx) }))
	mux.HandleFunc("GET /api/v1/status", s.json(func(ctx context.Context, r *http.Request) (any, error) { return s.status(ctx) }))

	// The MAL-ID database against the block list.
	mux.HandleFunc("GET /api/v1/coverage/summary", s.analytics(s.coverageSummary))
	mux.HandleFunc("GET /api/v1/coverage/monthly", s.analytics(s.coverageMonthly))
	mux.HandleFunc("GET /api/v1/lag/monthly", s.analytics(s.lagMonthly))
	mux.HandleFunc("GET /api/v1/lag/distribution", s.analytics(s.lagDistribution))
	mux.HandleFunc("GET /api/v1/lead/monthly", s.analytics(s.leadMonthly))
	mux.HandleFunc("GET /api/v1/unblocked", s.analytics(s.unblocked))
	mux.HandleFunc("GET /api/v1/reports/monthly", s.analytics(func(ctx context.Context, p params) (any, error) {
		return s.reportsMonthly(ctx, p)
	}))
	mux.HandleFunc("GET /api/v1/reporters", s.analytics(s.reporters))

	// The block list on its own.
	mux.HandleFunc("GET /api/v1/beyond/monthly", s.analytics(s.beyondMonthly))
	mux.HandleFunc("GET /api/v1/blocks/summary", s.analytics(s.blocksSummary))
	mux.HandleFunc("GET /api/v1/blocks/monthly", s.analytics(s.blocksMonthly))
	mux.HandleFunc("GET /api/v1/signals/monthly", s.analytics(s.signalsMonthly))
	mux.HandleFunc("GET /api/v1/breakdown", s.analytics(s.breakdown))

	// The records behind a count, and one package or report in full.
	mux.HandleFunc("GET /api/v1/records", s.analytics(s.records))
	mux.HandleFunc("GET /api/v1/packages", s.cachedJSON(func(ctx context.Context, r *http.Request) (any, error) {
		return s.packageSearch(ctx, r.URL.Query().Get("q"), r.URL.Query().Get("ecosystem"))
	}))
	mux.HandleFunc("GET /api/v1/package", s.cachedJSON(func(ctx context.Context, r *http.Request) (any, error) {
		q := r.URL.Query()
		eco, name := strings.TrimSpace(q.Get("ecosystem")), strings.TrimSpace(q.Get("name"))
		if eco == "" || name == "" {
			return nil, badRequest("ecosystem and name are required")
		}
		return s.packageDetail(ctx, eco, name)
	}))
	mux.HandleFunc("GET /api/v1/mal/{id}", s.cachedJSON(func(ctx context.Context, r *http.Request) (any, error) {
		return s.malDetail(ctx, strings.TrimSpace(r.PathValue("id")))
	}))

	// Every figure of a period in one document, for the summary page.
	mux.HandleFunc("GET /api/v1/report", s.analytics(s.report))
	return logging(mux)
}

type httpError struct {
	code int
	msg  string
}

func (e httpError) Error() string { return e.msg }
func badRequest(m string) error   { return httpError{http.StatusBadRequest, m} }
func notFound(m string) error     { return httpError{http.StatusNotFound, m} }

type handlerFn func(ctx context.Context, r *http.Request) (any, error)

func (s *Server) json(fn handlerFn) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
		defer cancel()
		v, err := fn(ctx, r)
		if err != nil {
			writeErr(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"data": v})
	}
}

// analytics parses the shared params and hands them on.
func (s *Server) analytics(fn func(ctx context.Context, p params) (any, error)) http.HandlerFunc {
	return s.cachedJSON(func(ctx context.Context, r *http.Request) (any, error) {
		p, err := parseParams(r)
		if err != nil {
			return nil, badRequest(err.Error())
		}
		return fn(ctx, p)
	})
}

// dataStamp returns the time of the last successful ingest run; the cache is
// invalidated whenever it changes. The lookup itself is rate-limited.
func (s *Server) dataStamp(ctx context.Context) time.Time {
	s.cache.Lock()
	defer s.cache.Unlock()
	if time.Since(s.cache.checked) < 15*time.Second {
		return s.cache.stamp
	}
	var t sql.NullTime
	_ = s.db.QueryRowContext(ctx, `SELECT max(finished_at) FROM ingest_runs WHERE status='ok'`).Scan(&t)
	s.cache.checked = time.Now()
	if t.Valid && !t.Time.Equal(s.cache.stamp) {
		s.cache.stamp = t.Time
		s.cache.items = map[string]cached{}
	}
	return s.cache.stamp
}

func (s *Server) cachedJSON(fn handlerFn) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
		defer cancel()
		key := r.URL.RequestURI()
		stamp := s.dataStamp(ctx)
		s.cache.Lock()
		c, ok := s.cache.items[key]
		s.cache.Unlock()
		if ok && c.stamp.Equal(stamp) {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("X-Cache", "hit")
			w.Write(c.body)
			return
		}
		v, err := fn(ctx, r)
		if err != nil {
			writeErr(w, err)
			return
		}
		body, err := json.Marshal(map[string]any{"data": v, "data_as_of": stamp})
		if err != nil {
			writeErr(w, err)
			return
		}
		s.cache.Lock()
		if len(s.cache.items) > 2000 {
			s.cache.items = map[string]cached{}
		}
		s.cache.items[key] = cached{body: body, stamp: stamp}
		s.cache.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Cache", "miss")
		w.Write(body)
	}
}

func writeErr(w http.ResponseWriter, err error) {
	var he httpError
	if errors.As(err, &he) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(he.code)
		json.NewEncoder(w).Encode(map[string]string{"error": he.msg})
		return
	}
	slog.Error("request failed", "err", err)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusInternalServerError)
	json.NewEncoder(w).Encode(map[string]string{"error": "internal error"})
}

type statusWriter struct {
	http.ResponseWriter
	code int
}

func (w *statusWriter) WriteHeader(c int) { w.code = c; w.ResponseWriter.WriteHeader(c) }

func logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/healthz" || r.URL.Path == "/readyz" {
			next.ServeHTTP(w, r)
			return
		}
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, code: 200}
		next.ServeHTTP(sw, r)
		slog.Info("http", "method", r.Method, "path", r.URL.RequestURI(), "status", sw.code, "took", time.Since(start).Round(time.Millisecond))
	})
}
