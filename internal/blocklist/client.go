package blocklist

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Path is the REST path of Malware.ListBlockList.
const Path = "/libraries/v1/malware/blocklist"

// TokenFunc returns a bearer token for the platform API. With refresh set it
// must return a new one: the last was refused.
type TokenFunc func(ctx context.Context, refresh bool) (string, error)

// Tokens returns the usual source of tokens: the environment variable named
// by env when it is set, otherwise the output of "chainctl auth token", which
// uses the login already on the machine. The first is for jobs that are
// handed a token, the second for a developer's own shell.
func Tokens(env, chainctl string) TokenFunc {
	var mu sync.Mutex
	var cached string
	return func(ctx context.Context, refresh bool) (string, error) {
		mu.Lock()
		defer mu.Unlock()
		if t := strings.TrimSpace(os.Getenv(env)); t != "" {
			if refresh {
				return "", fmt.Errorf("the token in $%s was refused; it has probably expired", env)
			}
			return t, nil
		}
		if cached != "" && !refresh {
			return cached, nil
		}
		if chainctl == "" {
			chainctl = "chainctl"
		}
		out, err := exec.CommandContext(ctx, chainctl, "auth", "token").Output()
		if err != nil {
			var ee *exec.ExitError
			if errors.As(err, &ee) {
				return "", fmt.Errorf("%s auth token: %s", chainctl, strings.TrimSpace(string(ee.Stderr)))
			}
			return "", fmt.Errorf("no token: set $%s, or log in with chainctl (%w)", env, err)
		}
		cached = strings.TrimSpace(string(out))
		if cached == "" {
			return "", fmt.Errorf("%s auth token printed nothing", chainctl)
		}
		return cached, nil
	}
}

// Client reads the block list from the platform API.
type Client struct {
	// API is the platform API's address, e.g. https://console-api.enforce.dev.
	API       string
	HTTP      *http.Client
	Token     TokenFunc
	UserAgent string
	// Workers is how many requests run at once. The API takes several seconds
	// to answer whatever the size of the page, so a load is as fast as the
	// number of requests in flight.
	Workers int
	// PageSize is the rows asked for per request; the API caps it at 500.
	PageSize int
	// SplitAbove is the size above which a window of time is divided into
	// smaller ones read side by side, and SplitTarget the size aimed for.
	SplitAbove  int64
	SplitTarget int64
}

// Stats describes one fetch.
type Stats struct {
	Requests int64
	Rows     int64
	Dropped  int64
	// Synced is the oldest "current as of" time among the pages read.
	Synced time.Time
	// Stale is true when any page came from a list the server knew to be out
	// of date.
	Stale bool
}

func (c *Client) defaults() {
	if c.HTTP == nil {
		c.HTTP = &http.Client{Timeout: 2 * time.Minute}
	}
	if c.Workers <= 0 {
		c.Workers = 8
	}
	if c.PageSize <= 0 || c.PageSize > 500 {
		c.PageSize = 500
	}
	if c.SplitAbove <= 0 {
		c.SplitAbove = 3000
	}
	if c.SplitTarget <= 0 {
		c.SplitTarget = 2000
	}
}

// errStatus is an HTTP status the API answered with.
type errStatus struct {
	code int
	body string
}

func (e errStatus) Error() string { return fmt.Sprintf("block list API: HTTP %d: %s", e.code, e.body) }

// get fetches one page, retrying what may pass: network errors, 5xx and 429.
// A 401 or 403 is retried once with a new token.
func (c *Client) get(ctx context.Context, q url.Values) (*Page, error) {
	u := strings.TrimRight(c.API, "/") + Path + "?" + q.Encode()
	var lastErr error
	refreshed := false
	for attempt := 0; attempt < 5; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(time.Duration(attempt*attempt) * 2 * time.Second):
			}
		}
		token, err := c.Token(ctx, false)
		if err != nil {
			return nil, err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Accept", "application/json")
		if c.UserAgent != "" {
			req.Header.Set("User-Agent", c.UserAgent)
		}
		resp, err := c.HTTP.Do(req)
		if err != nil {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			lastErr = err
			continue
		}
		body, err := io.ReadAll(io.LimitReader(resp.Body, 64<<20))
		resp.Body.Close()
		if err != nil {
			lastErr = err
			continue
		}
		switch {
		case resp.StatusCode == http.StatusOK:
			return ParsePage(body)
		case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden:
			lastErr = errStatus{resp.StatusCode, snippet(body)}
			if refreshed {
				return nil, lastErr
			}
			refreshed = true
			if _, err := c.Token(ctx, true); err != nil {
				return nil, fmt.Errorf("%w (%v)", lastErr, err)
			}
			attempt-- // the new token has not been tried yet
		case resp.StatusCode >= 500 || resp.StatusCode == http.StatusTooManyRequests:
			lastErr = errStatus{resp.StatusCode, snippet(body)}
		default:
			return nil, errStatus{resp.StatusCode, snippet(body)}
		}
	}
	return nil, lastErr
}

func snippet(b []byte) string {
	s := strings.TrimSpace(string(b))
	if len(s) > 300 {
		s = s[:300] + "…"
	}
	return s
}

func stamp(t time.Time) string { return t.UTC().Format(time.RFC3339Nano) }

// Count returns how many rows the list holds in [since, before). A zero time
// leaves that side open.
func (c *Client) Count(ctx context.Context, since, before time.Time) (int64, error) {
	c.defaults()
	q := url.Values{"page_size": {"1"}}
	if !since.IsZero() {
		q.Set("since", stamp(since))
	}
	if !before.IsZero() {
		q.Set("before", stamp(before))
	}
	p, err := c.get(ctx, q)
	if err != nil {
		return 0, err
	}
	return p.Total, nil
}

// Fetch reads every row blocked in [since, before) and hands them to emit a
// page at a time. emit is called from several goroutines at once and must
// allow for it.
//
// The API orders rows by time and lets a request be bound on both sides, so
// the range is read as windows side by side. A window that turns out to hold
// more than SplitAbove rows is divided into equal spans of time and each is
// read on its own; one that cannot usefully be divided further (a bulk import
// stamped within two seconds) is paged through in sequence.
func (c *Client) Fetch(ctx context.Context, since, before time.Time, emit func([]Entry) error) (Stats, error) {
	c.defaults()
	if !before.After(since) {
		return Stats{}, fmt.Errorf("block list: empty range %s to %s", stamp(since), stamp(before))
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	f := &fetch{c: c, ctx: ctx, cancel: cancel, emit: emit, slots: make(chan struct{}, c.Workers)}
	f.wg.Add(1)
	go f.window(since, before)
	f.wg.Wait()

	st := Stats{Requests: f.requests.Load(), Rows: f.rows.Load(), Dropped: f.dropped.Load(), Synced: f.synced, Stale: f.stale}
	return st, f.err
}

type fetch struct {
	c      *Client
	ctx    context.Context
	cancel context.CancelFunc
	emit   func([]Entry) error
	slots  chan struct{}
	wg     sync.WaitGroup

	requests, rows, dropped atomic.Int64

	mu     sync.Mutex
	err    error
	synced time.Time
	stale  bool
}

func (f *fetch) fail(err error) {
	f.mu.Lock()
	if f.err == nil && !errors.Is(err, context.Canceled) {
		f.err = err
	}
	f.mu.Unlock()
	f.cancel()
}

// request fetches one page, holding one of the slots while it does.
func (f *fetch) request(since, before time.Time, token string) (*Page, error) {
	select {
	case f.slots <- struct{}{}:
	case <-f.ctx.Done():
		return nil, f.ctx.Err()
	}
	defer func() { <-f.slots }()
	q := url.Values{
		"page_size": {strconv.Itoa(f.c.PageSize)},
		"since":     {stamp(since)},
		"before":    {stamp(before)},
	}
	if token != "" {
		q.Set("page_token", token)
	}
	p, err := f.c.get(f.ctx, q)
	if err != nil {
		return nil, err
	}
	f.requests.Add(1)
	f.mu.Lock()
	if !p.Synced.IsZero() && (f.synced.IsZero() || p.Synced.Before(f.synced)) {
		f.synced = p.Synced
	}
	f.stale = f.stale || p.Stale
	f.mu.Unlock()
	return p, nil
}

// minSpan is the narrowest window worth dividing.
const minSpan = 2 * time.Second

func (f *fetch) window(since, before time.Time) {
	defer f.wg.Done()
	p, err := f.request(since, before, "")
	if err != nil {
		f.fail(err)
		return
	}
	span := before.Sub(since)
	if p.Total > f.c.SplitAbove && span > minSpan {
		parts := (p.Total + f.c.SplitTarget - 1) / f.c.SplitTarget
		if parts > 32 {
			parts = 32
		}
		if max := int64(span / time.Second); parts > max {
			parts = max
		}
		step := span / time.Duration(parts)
		slog.Debug("block list: dividing a window", "since", stamp(since), "before", stamp(before), "rows", p.Total, "parts", parts)
		for i := int64(0); i < parts; i++ {
			from := since.Add(time.Duration(i) * step)
			to := from.Add(step)
			if i == parts-1 {
				to = before
			}
			f.wg.Add(1)
			go f.window(from, to)
		}
		return
	}
	for {
		f.dropped.Add(int64(p.Dropped))
		if len(p.Entries) > 0 {
			if err := f.emit(p.Entries); err != nil {
				f.fail(err)
				return
			}
			f.rows.Add(int64(len(p.Entries)))
		}
		if p.Next == "" {
			return
		}
		if p, err = f.request(since, before, p.Next); err != nil {
			f.fail(err)
			return
		}
	}
}
