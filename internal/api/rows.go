package api

import (
	"context"
	"encoding/json"
	"sort"
	"strconv"

	"github.com/lib/pq"
)

// row is one result row, by column name.
type row = map[string]any

// query runs a statement and returns its rows by column name, with values
// ready for JSON: numerics as numbers, text arrays as lists, JSON as it is.
func (s *Server) query(ctx context.Context, q string, args ...any) ([]row, error) {
	rs, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	types, err := rs.ColumnTypes()
	if err != nil {
		return nil, err
	}
	out := []row{}
	for rs.Next() {
		vals := make([]any, len(types))
		ptrs := make([]any, len(types))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rs.Scan(ptrs...); err != nil {
			return nil, err
		}
		r := make(row, len(types))
		for i, t := range types {
			r[t.Name()] = value(t.DatabaseTypeName(), vals[i])
		}
		out = append(out, r)
	}
	return out, rs.Err()
}

// one runs a statement that returns a single row.
func (s *Server) one(ctx context.Context, q string, args ...any) (row, error) {
	rows, err := s.query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return row{}, nil
	}
	return rows[0], nil
}

func value(typ string, v any) any {
	b, ok := v.([]byte)
	if !ok {
		return v
	}
	switch typ {
	case "NUMERIC":
		if f, err := strconv.ParseFloat(string(b), 64); err == nil {
			return f
		}
	case "JSON", "JSONB":
		return json.RawMessage(append([]byte(nil), b...))
	case "_TEXT", "_VARCHAR":
		var a pq.StringArray
		if err := a.Scan(b); err == nil {
			if a == nil {
				return []string{}
			}
			return []string(a)
		}
	}
	return string(b)
}

// num reads a count or a number from a row.
func num(r row, key string) float64 {
	switch v := r[key].(type) {
	case int64:
		return float64(v)
	case float64:
		return v
	case int:
		return float64(v)
	}
	return 0
}

func str(r row, key string) string {
	s, _ := r[key].(string)
	return s
}

// byMonth lays rows out over the months of the range: one row per month, in
// order, with zero standing in for a month the query returned nothing for.
// Each row must carry its month under "month".
func byMonth(rows []row, months []string, zero func() row) []row {
	at := map[string]row{}
	for _, r := range rows {
		at[str(r, "month")] = r
	}
	out := make([]row, 0, len(months))
	for _, m := range months {
		r, ok := at[m]
		if !ok {
			r = zero()
			r["month"] = m
		}
		out = append(out, r)
	}
	return out
}

// series is a set of monthly counts split by a key: what a stacked chart of
// months draws.
type series struct {
	Months []string `json:"months"`
	// Keys are the values of the key, largest total first.
	Keys []seriesKey `json:"keys"`
	// Rows has one entry per month: the count for each key.
	Rows []map[string]float64 `json:"rows"`
}

type seriesKey struct {
	Key   string  `json:"key"`
	Total float64 `json:"total"`
}

// pivot turns rows of (month, key, n) into a series. With top > 0 only the
// largest keys are kept and the rest are added up under other.
func pivot(rows []row, months []string, top int, other string) series {
	totals := map[string]float64{}
	for _, r := range rows {
		totals[str(r, "key")] += num(r, "n")
	}
	keys := make([]seriesKey, 0, len(totals))
	for k, t := range totals {
		keys = append(keys, seriesKey{k, t})
	}
	sort.Slice(keys, func(i, j int) bool {
		if keys[i].Total != keys[j].Total {
			return keys[i].Total > keys[j].Total
		}
		return keys[i].Key < keys[j].Key
	})
	fold := map[string]bool{}
	if top > 0 && len(keys) > top {
		var rest float64
		for _, k := range keys[top:] {
			fold[k.Key] = true
			rest += k.Total
		}
		keys = append(keys[:top:top], seriesKey{other, rest})
	}
	idx := map[string]int{}
	out := series{Months: months, Keys: keys, Rows: make([]map[string]float64, len(months))}
	for i, m := range months {
		idx[m] = i
		out.Rows[i] = map[string]float64{}
	}
	for _, r := range rows {
		i, ok := idx[str(r, "month")]
		if !ok {
			continue
		}
		k := str(r, "key")
		if fold[k] {
			k = other
		}
		out.Rows[i][k] += num(r, "n")
	}
	return out
}
