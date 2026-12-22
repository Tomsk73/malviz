package facts

import (
	"strings"
	"testing"
)

func TestLagBand(t *testing.T) {
	for _, c := range []struct {
		hours float64
		want  string
	}{
		{-100, "before"}, {-0.001, "before"},
		{0, "1h"}, {1, "1h"}, {1.01, "1d"}, {24, "1d"}, {24.5, "1w"},
		{168, "1w"}, {200, "30d"}, {720, "30d"}, {721, "later"}, {1e6, "later"},
	} {
		if got := LagBand(c.hours); got != c.want {
			t.Errorf("LagBand(%v) = %s, want %s", c.hours, got, c.want)
		}
	}
}

func TestBands(t *testing.T) {
	// A wait that ends exactly on a boundary belongs to the band it closes.
	for _, c := range []struct {
		hours float64
		want  string
	}{
		{0.5, "1h"}, {1, "1h"}, {12, "1d"}, {24, "1d"}, {100, "1w"}, {168, "1w"},
		{168.5, "2w"}, {336, "2w"}, {336.5, "4w"}, {672, "4w"}, {672.5, "longer"}, {5000, "longer"},
	} {
		if got := LeadBand(c.hours); got != c.want {
			t.Errorf("LeadBand(%v) = %s, want %s", c.hours, got, c.want)
		}
	}
	if got := LeadBandSQL("h"); got != "CASE WHEN h <= 1 THEN '1h' WHEN h <= 24 THEN '1d' WHEN h <= 168 THEN '1w' WHEN h <= 336 THEN '2w' WHEN h <= 672 THEN '4w' ELSE 'longer' END" {
		t.Errorf("LeadBandSQL: %s", got)
	}
	// The time blocked so far goes by the same weeks as the wait.
	for _, c := range []struct {
		hours float64
		want  string
	}{
		{0, "1d"}, {24, "1d"}, {24.5, "1w"}, {168, "1w"}, {168.5, "2w"}, {336, "2w"},
		{336.5, "4w"}, {672, "4w"}, {672.5, "older"}, {5000, "older"},
	} {
		if got := HeldBand(c.hours); got != c.want {
			t.Errorf("HeldBand(%v) = %s, want %s", c.hours, got, c.want)
		}
	}
	if got := HeldBandSQL("h"); got != "CASE WHEN h <= 24 THEN '1d' WHEN h <= 168 THEN '1w' WHEN h <= 336 THEN '2w' WHEN h <= 672 THEN '4w' ELSE 'older' END" {
		t.Errorf("HeldBandSQL: %s", got)
	}
	if got := AgeBand(100); got != "1w" {
		t.Errorf("AgeBand(100) = %s", got)
	}
	if got := AgeBand(3000); got != "older" {
		t.Errorf("AgeBand(3000) = %s", got)
	}
}

// The SQL and the Go must put the same hours in the same band: the SQL names
// every band the Go knows, in the same order.
func TestBandSQL(t *testing.T) {
	sql := LagBandSQL("lag_hours")
	want := "CASE WHEN lag_hours < 0 THEN 'before' WHEN lag_hours <= 1 THEN '1h' WHEN lag_hours <= 24 THEN '1d' " +
		"WHEN lag_hours <= 168 THEN '1w' WHEN lag_hours <= 720 THEN '30d' ELSE 'later' END"
	if sql != want {
		t.Errorf("LagBandSQL:\n got %s\nwant %s", sql, want)
	}
	at := 0
	for _, b := range LagBands {
		i := strings.Index(sql[at:], "'"+b.ID+"'")
		if i < 0 {
			t.Fatalf("band %s missing or out of order in %s", b.ID, sql)
		}
		at += i
	}
	if got := AgeBandSQL("h"); got != "CASE WHEN h <= 24 THEN '1d' WHEN h <= 168 THEN '1w' WHEN h <= 720 THEN '30d' WHEN h <= 2160 THEN '90d' ELSE 'older' END" {
		t.Errorf("AgeBandSQL: %s", got)
	}
}

func TestColumns(t *testing.T) {
	if Table(UnitVersion) != "fact_report_version" || Table(UnitReport) != "fact_report" || Table("") != "fact_report" {
		t.Error("Table")
	}
	if LagColumn(AnchorImported) != "lag_hours_imp" || LagColumn("") != "lag_hours" {
		t.Error("LagColumn")
	}
	if DateColumn(AnchorImported) != "imported" || DateColumn("x") != "published" {
		t.Error("DateColumn")
	}
}
