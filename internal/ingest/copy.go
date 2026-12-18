package ingest

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/lib/pq"
)

// copier gathers rows for several tables and writes each table's rows with
// COPY once enough have gathered. A transaction can have one COPY open at a
// time, so rows for different tables cannot be streamed side by side.
type copier struct {
	ctx    context.Context
	tx     *sql.Tx
	max    int
	tables map[string]*copyTable
	order  []string
}

type copyTable struct {
	cols  []string
	rows  [][]any
	total int64
}

func newCopier(ctx context.Context, tx *sql.Tx, max int) *copier {
	return &copier{ctx: ctx, tx: tx, max: max, tables: map[string]*copyTable{}}
}

// table declares a table and the columns its rows give, in order.
func (c *copier) table(name string, cols ...string) {
	c.tables[name] = &copyTable{cols: cols}
	c.order = append(c.order, name)
}

// add queues one row, writing the table's queue out when it is full.
func (c *copier) add(name string, vals ...any) error {
	t := c.tables[name]
	if t == nil {
		return fmt.Errorf("copy: undeclared table %s", name)
	}
	if len(vals) != len(t.cols) {
		return fmt.Errorf("copy %s: %d values for %d columns", name, len(vals), len(t.cols))
	}
	t.rows = append(t.rows, vals)
	if len(t.rows) >= c.max {
		return c.flush(name)
	}
	return nil
}

func (c *copier) flush(name string) error {
	t := c.tables[name]
	if len(t.rows) == 0 {
		return nil
	}
	st, err := c.tx.PrepareContext(c.ctx, pq.CopyIn(name, t.cols...))
	if err != nil {
		return fmt.Errorf("copy %s: %w", name, err)
	}
	for _, row := range t.rows {
		if _, err := st.ExecContext(c.ctx, row...); err != nil {
			st.Close()
			return fmt.Errorf("copy %s: %w", name, err)
		}
	}
	if _, err := st.ExecContext(c.ctx); err != nil {
		st.Close()
		return fmt.Errorf("copy %s: %w", name, err)
	}
	if err := st.Close(); err != nil {
		return fmt.Errorf("copy %s: %w", name, err)
	}
	t.total += int64(len(t.rows))
	t.rows = t.rows[:0]
	return nil
}

// close writes out whatever is still queued.
func (c *copier) close() error {
	for _, name := range c.order {
		if err := c.flush(name); err != nil {
			return err
		}
	}
	return nil
}

// total is how many rows have been written to a table.
func (c *copier) total(name string) int64 { return c.tables[name].total }

// ts is a time as a column value: NULL when it is not set.
func ts(t time.Time) any {
	if t.IsZero() {
		return nil
	}
	return t.UTC()
}

// text makes a string safe to store: valid UTF-8 without NUL bytes, which
// PostgreSQL's text type does not take.
func text(s string) string {
	if !utf8.ValidString(s) {
		s = strings.ToValidUTF8(s, "�")
	}
	if strings.IndexByte(s, 0) >= 0 {
		s = strings.ReplaceAll(s, "\x00", "")
	}
	return s
}

// texts is text for a list, as an array column value.
func texts(list []string) any {
	out := make([]string, 0, len(list))
	for _, s := range list {
		out = append(out, text(s))
	}
	return pq.Array(out)
}

// cut shortens a string to at most n characters.
func cut(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	r := []rune(s)
	return string(r[:n-1]) + "…"
}
