// Package ingest loads the MAL-ID database, Chainguard's block list and the
// public lists into PostgreSQL.
package ingest

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// DefaultUserAgent is what the ingest calls itself to the services it reads.
// It names neither the project nor who runs it; set MALVIZ_USER_AGENT to say
// more, for a service that asks automated clients to identify themselves.
const DefaultUserAgent = "package-report-ingest/1.0"

// UserAgent returns the user agent to send: $MALVIZ_USER_AGENT when set.
func UserAgent() string {
	if ua := strings.TrimSpace(os.Getenv("MALVIZ_USER_AGENT")); ua != "" {
		return ua
	}
	return DefaultUserAgent
}

// Client wraps HTTP access with a user agent and retry.
type Client struct {
	HTTP      *http.Client
	UserAgent string
	TempDir   string
}

// NewClient builds a client with sane timeouts.
func NewClient() *Client {
	return &Client{
		HTTP: &http.Client{
			Timeout: 30 * time.Minute,
			Transport: &http.Transport{
				Proxy:               http.ProxyFromEnvironment,
				MaxIdleConns:        64,
				MaxIdleConnsPerHost: 64,
				IdleConnTimeout:     90 * time.Second,
			},
		},
		UserAgent: UserAgent(),
		TempDir:   os.TempDir(),
	}
}

func isRemote(u string) bool {
	return strings.HasPrefix(u, "http://") || strings.HasPrefix(u, "https://")
}

// local turns a path or file:// URL into a path.
func local(u string) string { return strings.TrimPrefix(u, "file://") }

// Get fetches a URL body with retries. Small responses only.
func (c *Client) Get(ctx context.Context, url string) ([]byte, error) {
	var lastErr error
	for attempt := 0; attempt < 4; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(time.Duration(attempt*attempt) * time.Second):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", c.UserAgent)
		req.Header.Set("Accept", "application/json")
		resp, err := c.HTTP.Do(req)
		if err != nil {
			lastErr = err
			continue
		}
		body, err := io.ReadAll(io.LimitReader(resp.Body, 512<<20))
		resp.Body.Close()
		if err != nil {
			lastErr = err
			continue
		}
		if resp.StatusCode >= 500 || resp.StatusCode == http.StatusTooManyRequests {
			lastErr = fmt.Errorf("GET %s: %s", url, resp.Status)
			continue
		}
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("GET %s: %s", url, resp.Status)
		}
		return body, nil
	}
	return nil, lastErr
}

// Read returns the contents of a URL, or of a local path or file:// URL.
func (c *Client) Read(ctx context.Context, url string) ([]byte, error) {
	if isRemote(url) {
		return c.Get(ctx, url)
	}
	return os.ReadFile(local(url))
}

// Download streams a URL to a temp file and returns its path; a local path
// or file:// URL is returned as it is. remove deletes the temp file and does
// nothing for a local one.
func (c *Client) Download(ctx context.Context, url string) (path string, remove func(), err error) {
	if !isRemote(url) {
		p := local(url)
		if _, err := os.Stat(p); err != nil {
			return "", nil, err
		}
		return p, func() {}, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return "", nil, err
	}
	req.Header.Set("User-Agent", c.UserAgent)
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return "", nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", nil, fmt.Errorf("GET %s: %s", url, resp.Status)
	}
	f, err := os.CreateTemp(c.TempDir, "malviz-*"+filepath.Ext(url))
	if err != nil {
		return "", nil, err
	}
	start := time.Now()
	n, err := io.Copy(f, resp.Body)
	f.Close()
	if err != nil {
		os.Remove(f.Name())
		return "", nil, err
	}
	slog.Info("downloaded", "url", url, "bytes", n, "took", time.Since(start).Round(time.Second))
	return f.Name(), func() { os.Remove(f.Name()) }, nil
}
