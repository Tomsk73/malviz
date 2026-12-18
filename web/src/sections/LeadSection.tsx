import { useMemo } from 'react'
import { LeadMonthly, useGet } from '../api'
import { Filters, anchorLabel, apiParams, unitNoun } from '../filters'
import { Drill } from '../browse'
import { kindColor, kindLabel, kinds } from '../palette'
import { duration, int, monthLabel, monthsBetween, share } from '../format'
import { Section } from './Section'
import { HBars } from '../charts/HBars'
import { StackedColumns } from '../charts/StackedColumns'
import { Legend } from '../charts/Legend'
import { DataTable } from '../charts/DataTable'

const series = [
  { key: 'own', label: kindLabel.own, color: kindColor.own },
  { key: 'other', label: 'Another source, dated before the report', color: kindColor.reference },
]

/** The blocks that were on the list before the database reported the package: how many, and how far ahead. */
export function LeadSection({ f, onDrill }: { f: Filters; onDrill: Drill }) {
  const { data, loading, error } = useGet<LeadMonthly>('/api/v1/lead/monthly', apiParams(f))
  const months = useMemo(() => monthsBetween(f.from, f.to), [f.from, f.to])
  const rows = data?.rows ?? []
  const values = useMemo(() => Object.fromEntries(rows.map(r => [r.month, { own: r.own, other: r.n - r.own }])), [rows])
  const s = data?.summary
  const bands = data?.bands ?? []
  const present = kinds.filter(k => bands.some(b => (b.kinds[k] ?? 0) > 0))
  const groups = present.map(k => ({ key: k, label: kindLabel[k], color: kindColor[k], values: bands.map(b => b.kinds[k] ?? 0) }))
  const n = s?.n ?? 0

  return (
    <Section id="lead" title="Ahead of the database" explain="ahead"
      lede="Reports whose package was already on the block list when the report was published, by the month of the report, and how long the block had been there."
      table={<DataTable caption="Blocks ahead of the report by month" rows={rows.map(r => ({ ...r, month: monthLabel(r.month) }))} columns={[
        { key: 'month', label: anchorLabel(f) }, { key: 'n', label: 'Blocked before the report', num: true, format: v => int(v as number) },
        { key: 'own', label: 'By Chainguard’s own verdict', num: true, format: v => int(v as number) },
        { key: 'median_hours', label: 'Median lead', num: true, format: v => duration(v as number | null) },
        { key: 'p90_hours', label: '90th percentile', num: true, format: v => duration(v as number | null) }]} />}>
      {error && <p className="error">Could not load the early blocks: {error}</p>}
      <div className="grid-two">
        <div className={`chart${loading ? ' loading' : ''}`}>
          <p className="chart-title">Blocked before the report, by month</p>
          <p className="chart-sub">
            {int(n)} {unitNoun(f, n)}{s && n > 0 && <>, {int(s.own)} ({share(s.own, n)}) by Chainguard’s own verdict; median lead {duration(s.median_hours)}.</>} Select a month to list them.
          </p>
          <Legend items={series.map(x => ({ label: x.label, color: x.color }))} />
          {n === 0 && !loading
            ? <p className="empty-note">No report in this range was blocked before it was published.</p>
            : <StackedColumns title="Reports blocked before publication, by month" months={months} series={series} values={values}
                selectHint="Select to list this month" onSelect={month => onDrill({ timed: 'true', band: 'before', month })} />}
        </div>
        <div className={`chart${loading ? ' loading' : ''}`}>
          <p className="chart-title">How far ahead</p>
          <p className="chart-sub">From the first block to the report. Select a bar to list them.</p>
          <Legend items={groups.map(g => ({ label: g.label, color: g.color }))} />
          {n === 0 && !loading
            ? <p className="empty-note">Nothing to show.</p>
            : <HBars title="Early blocks by how far ahead of the report they came" mode="stacked" categories={bands.map(b => b.label)} groups={groups}
                selectHint="Select to list these" onSelect={(c, g) => onDrill({ timed: 'true', leadBand: bands[c].band, firstKind: g == null ? '' : groups[g].key })} />}
        </div>
      </div>
    </Section>
  )
}
