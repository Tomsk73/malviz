import { useMemo } from 'react'
import { CoverageMonth, CoverageSummary, useGet } from '../api'
import { Filters, anchorLabel, apiParams, unitNoun } from '../filters'
import { Drill } from '../browse'
import { statusSeries } from '../palette'
import { int, monthLabel, monthsBetween, share } from '../format'
import { Section } from './Section'
import { StackedColumns } from '../charts/StackedColumns'
import { Legend } from '../charts/Legend'
import { DataTable } from '../charts/DataTable'

/** What the block list has for the reports of each month. */
export function CoverageSection({ f, onDrill }: { f: Filters; onDrill: Drill }) {
  const { data, loading, error } = useGet<{ rows: CoverageMonth[] }>('/api/v1/coverage/monthly', apiParams(f))
  const months = useMemo(() => monthsBetween(f.from, f.to), [f.from, f.to])
  const rows = data?.rows ?? []
  const values = useMemo(() => {
    const out: Record<string, Record<string, number>> = {}
    for (const r of rows) out[r.month] = { blocked: r.blocked, partial: r.partial, open: r.open }
    return out
  }, [rows])
  const total = rows.reduce((n, r) => n + r.total, 0)
  const blocked = rows.reduce((n, r) => n + r.blocked, 0)
  const byReport = f.unit === 'report'
  // What the shares leave out: reports for ecosystems the block list has nothing for.
  const summary = useGet<CoverageSummary>('/api/v1/coverage/summary', apiParams(f))
  const unserved = summary.data?.unserved ?? []
  const left = unserved.reduce((n, u) => n + u.n, 0)

  return (
    <Section id="coverage" title={`What the database reports: ${byReport ? 'reports' : 'reported versions'} blocked, by the month ${f.anchor === 'published' ? 'they were published' : 'they entered the database'}`}
      explain="blocked"
      lede={byReport
        ? 'What the block list has today for the MAL-ID reports of each month: blocked when every version a report names is on the list, partly when only some are.'
        : 'What the block list has today for each version the MAL-ID reports of a month name; a report about all versions counts once.'}
      table={<DataTable caption="Blocked and not blocked by month" rows={rows.map(r => ({ ...r, month: monthLabel(r.month), share: share(r.blocked, r.total) }))} columns={[
        { key: 'month', label: anchorLabel(f) }, { key: 'total', label: byReport ? 'Reports' : 'Versions', num: true, format: v => int(v as number) },
        { key: 'blocked', label: 'Blocked', num: true, format: v => int(v as number) }, { key: 'partial', label: 'Partly blocked', num: true, format: v => int(v as number) },
        { key: 'open', label: 'Not blocked', num: true, format: v => int(v as number) }, { key: 'share', label: 'Share blocked', num: true },
        { key: 'before', label: 'Blocked before the report', num: true, format: v => int(v as number) }]} />}>
      {error && <p className="error">Could not load the monthly counts: {error}</p>}
      <Legend items={statusSeries.map(s => ({ label: s.label, color: s.color }))} />
      <div className={`chart${loading ? ' loading' : ''}`}>
        <p className="chart-sub">{int(total)} {unitNoun(f, total)}{total > 0 && <>: {int(blocked)} blocked ({share(blocked, total)}). Select a month to list them.</>}</p>
        {total === 0 && !loading
          ? <p className="empty-note">The database has no report in this range for the ecosystems in view.</p>
          : <StackedColumns title="Reports by month and by what the block list has for them" months={months} series={statusSeries} values={values} height={260}
              selectHint="Select to list this month" onSelect={month => onDrill({ kind: 'reports', month })} />}
      </div>
      {left > 0 && (
        <p className="rank-foot">
          Left out of every figure: {unserved.map(u => `${int(u.n)} for ${u.ecosystem}`).join(', ')}, which the block list does not cover.
        </p>
      )}
    </Section>
  )
}
