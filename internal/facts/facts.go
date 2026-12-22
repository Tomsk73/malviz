// Package facts holds the definitions the fact rebuild and the API share:
// what a report's status is called, which table and columns stand for a unit
// of counting and a time anchor, and how a time to block is put in a band.
package facts

import (
	"fmt"
	"math"
	"strings"
)

// The status of a report, or of one version a report names, against the
// block list.
const (
	// Blocked: every version the report names is on the list, as itself or
	// under a block on the whole package. A report about all versions is
	// blocked by a block on the whole package.
	Blocked = "blocked"
	// Partial: some of the named versions are on the list; or, for a report
	// about all versions, versions of the package are but the package is not.
	Partial = "partial"
	// Open: nothing of the report is on the list.
	Open = "open"
)

// Statuses in the order they are shown.
var Statuses = []string{Blocked, Partial, Open}

// Units of counting.
const (
	// UnitReport counts a report once per package it covers.
	UnitReport = "report"
	// UnitVersion counts every version a report names; a report about all
	// versions counts once.
	UnitVersion = "version"
)

// Anchors: the moment a time to block is measured from.
const (
	// AnchorPublished is the report's own publication date, which for a
	// report that came from another source is that source's date.
	AnchorPublished = "published"
	// AnchorImported is when the database first took the report in.
	AnchorImported = "imported"
)

// Table is the fact table for a unit.
func Table(unit string) string {
	if unit == UnitVersion {
		return "fact_report_version"
	}
	return "fact_report"
}

// DateColumn is the column a report is dated by under an anchor.
func DateColumn(anchor string) string {
	if anchor == AnchorImported {
		return "imported"
	}
	return "published"
}

// LagColumn is the column holding the hours from the anchor to the first
// block: negative when the block came first.
func LagColumn(anchor string) string {
	if anchor == AnchorImported {
		return "lag_hours_imp"
	}
	return "lag_hours"
}

// Band is a range of hours.
type Band struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	// Max is the upper bound in hours, inclusive.
	Max float64 `json:"-"`
}

// LagBands are the bands a time to block falls in. The first holds blocks
// that came before the report.
var LagBands = []Band{
	{"before", "Before the report", 0},
	{"1h", "Within 1 hour", 1},
	{"1d", "Within 1 day", 24},
	{"1w", "Within 1 week", 168},
	{"30d", "Within 30 days", 720},
	{"later", "Later", math.Inf(1)},
}

// LeadBands are the bands for how far ahead of a report a block came, which
// is the wait for a MAL-ID seen from the block. Past the first week they go
// by weeks, so that the long waits can be told apart.
var LeadBands = []Band{
	{"1h", "Under 1 hour", 1},
	{"1d", "1 hour to 1 day", 24},
	{"1w", "1 day to 1 week", 168},
	{"2w", "1 to 2 weeks", 336},
	{"4w", "2 to 4 weeks", 672},
	{"longer", "Over 4 weeks", math.Inf(1)},
}

// AgeBands are the bands for how long ago an unblocked report was published.
var AgeBands = []Band{
	{"1d", "Under 1 day", 24},
	{"1w", "1 day to 1 week", 168},
	{"30d", "1 week to 30 days", 720},
	{"90d", "30 to 90 days", 2160},
	{"older", "Over 90 days", math.Inf(1)},
}

// HeldBands are the bands for how long an entry of the list has been blocked
// with no report in the database. They go by the same weeks as LeadBands, so
// that the waits still running can be read against the waits that ended.
var HeldBands = []Band{
	{"1d", "Under 1 day", 24},
	{"1w", "1 day to 1 week", 168},
	{"2w", "1 to 2 weeks", 336},
	{"4w", "2 to 4 weeks", 672},
	{"older", "Over 4 weeks", math.Inf(1)},
}

// LagBand is the band a time to block of the given hours falls in. A block
// at the very moment of the report counts as within the hour, not before.
func LagBand(hours float64) string {
	if hours < 0 {
		return LagBands[0].ID
	}
	return band(LagBands[1:], hours)
}

// LeadBand is the band for a lead of the given hours, AgeBand for an age and
// HeldBand for a time blocked so far.
func LeadBand(hours float64) string { return band(LeadBands, hours) }
func AgeBand(hours float64) string  { return band(AgeBands, hours) }
func HeldBand(hours float64) string { return band(HeldBands, hours) }

func band(bands []Band, hours float64) string {
	for _, b := range bands {
		if hours <= b.Max {
			return b.ID
		}
	}
	return bands[len(bands)-1].ID
}

// LagBandSQL is LagBand as an SQL expression over a column of hours.
func LagBandSQL(col string) string {
	return fmt.Sprintf("CASE WHEN %s < 0 THEN '%s' %s END", col, LagBands[0].ID, bandSQL(LagBands[1:], col))
}

// LeadBandSQL, AgeBandSQL and HeldBandSQL are LeadBand, AgeBand and HeldBand
// as SQL expressions.
func LeadBandSQL(col string) string { return "CASE " + bandSQL(LeadBands, col) + " END" }
func AgeBandSQL(col string) string  { return "CASE " + bandSQL(AgeBands, col) + " END" }
func HeldBandSQL(col string) string { return "CASE " + bandSQL(HeldBands, col) + " END" }

func bandSQL(bands []Band, col string) string {
	var b strings.Builder
	for i, bd := range bands {
		if i == len(bands)-1 {
			fmt.Fprintf(&b, "ELSE '%s'", bd.ID)
			break
		}
		fmt.Fprintf(&b, "WHEN %s <= %g THEN '%s' ", col, bd.Max, bd.ID)
	}
	return b.String()
}
