import { useMemo } from 'react'
import { CoverageSummary, LagDistribution, LagMonth, useGet } from '../api'
import { Filters, anchorLabel, anchorWords, apiParams, unitNoun } from '../filters'
import { Drill } from '../browse'
import { kindColor, kindLabel, kinds } from '../palette'
import { days, duration, int, monthLabel, monthsBetween, share } from '../format'
import { ExplainLink } from '../explain'
import { Section } from './Section'
import { HBars } from '../charts/HBars'
import { MultiLine } from '../charts/MultiLine'
import { Legend } from '../charts/Legend'
import { DataTable } from '../charts/DataTable'

/** How long after a report the block list had it: the spread, by what blocked first, and the median by month. */
export function LagSection({ f, onDrill }: { f: Filters; onDrill: Drill }) {
  const params = apiParams(f)
  const dist = useGet<LagDistribution>('/api/v1/lag/distribution', params)
  const monthly = useGet<{ rows: LagMonth[] }>('/api/v1/lag/monthly', params)
  const c = useGet<CoverageSummary>('/api/v1/coverage/summary', params).data?.summary
  const months = useMemo(() => monthsBetween(f.from, f.to), [f.from, f.to])
  const bands = dist.data?.rows ?? []
  const total = dist.data?.total ?? 0
  // Only the kinds that blocked something first are drawn.
  const present = kinds.filter(k => bands.some(b => (b.kinds[k] ?? 0) > 0))
  const groups = present.map(k => ({ key: k, label: kindLabel[k], color: kindColor[k], values: bands.map(b => b.kinds[k] ?? 0) }))
  const rows = monthly.data?.rows ?? []
  // The lines share one unit, so the axis reads in round numbers: days once the largest figure passes two days, hours below.
  const inDays = rows.some(r => (r.p90_hours ?? 0) >= 48)
  const point = (pick: (r: LagMonth) => number | null) => Object.fromEntries(rows.map(r => {
    const v = pick(r)
    return [r.month, v == null ? null : inDays ? v / 24 : v]
  }))
  const counts = Object.fromEntries(rows.map(r => [r.month, r.timed - r.before]))

  return (
    <Section id="lag" title="When the report comes first: time to block" explain="time-to-block"
      lede={<>From {anchorWords(f)} to the first block of what it reports, for {f.unit === 'report' ? 'reports' : 'versions'} published once the list was live. A block that came before the report is counted apart, not as a time of zero.</>}
      table={<DataTable caption="Time to block by month" rows={rows.map(r => ({ ...r, month: monthLabel(r.month), after: r.timed - r.before }))} columns={[
        { key: 'month', label: anchorLabel(f) }, { key: 'timed', label: 'Timed', num: true, format: v => int(v as number) },
        { key: 'before', label: 'Blocked before the report', num: true, format: v => int(v as number) },
        { key: 'after', label: 'Blocked after it', num: true, format: v => int(v as number) },
        { key: 'median_hours', label: 'Median', num: true, format: v => duration(v as number | null) },
        { key: 'p90_hours', label: '90th percentile', num: true, format: v => duration(v as number | null) }]} />}>
      {(dist.error || monthly.error) && <p className="error">Could not load time to block: {dist.error ?? monthly.error}</p>}
      <div className="grid-two">
        <div className={`chart${dist.loading ? ' loading' : ''}`}>
          <p className="chart-title">How soon the block came</p>
          <p className="chart-sub">{int(total)} timed {unitNoun(f, total)}, by what put them on the list first. Select a bar to list them.</p>
          <Legend items={groups.map(g => ({ label: g.label, color: g.color }))} />
          {total === 0 && !dist.loading
            ? <p className="empty-note">No blocked report in this range was published after its ecosystem’s list went live.</p>
            : <HBars title="Timed reports by time to block" mode="stacked" categories={bands.map(b => `${b.label} (${share(b.n, total)})`)} groups={groups}
                selectHint="Select to list these" onSelect={(c, g) => onDrill({ kind: 'reports', timed: 'true', band: bands[c].band, firstKind: g == null ? '' : groups[g].key })} />}
        </div>
        <div className={`chart${monthly.loading ? ' loading' : ''}`}>
          <p className="chart-title">By month</p>
          <p className="chart-sub">Median and 90th percentile, in {inDays ? 'days' : 'hours'}, of the blocks that followed their report.</p>
          <MultiLine title="Median and 90th percentile time to block by month" months={months} unit={inDays ? 'days' : 'hours'} format={v => days(v)} height={Math.max(220, bands.length * 30 + 40)}
            series={[
              { key: 'median', label: 'Median', color: 'var(--s1)', points: point(r => r.median_hours), counts },
              { key: 'p90', label: '90th pct', color: 'var(--sev-low)', points: point(r => r.p90_hours) },
            ]} />
        </div>
      </div>
      {c && (c.before > 0 || c.untimed > 0) && (
        <p className="rank-foot">
          {c.before > 0 && <>
            <button type="button" className="link" onClick={() => onDrill({ kind: 'reports', timed: 'true', band: 'before' })}>{int(c.before)}</button> of
            the {int(c.timed)} timed {unitNoun(f, c.timed)} ({share(c.before, c.timed)}) were already blocked when the report was published, a median of {duration(c.median_lead_hours)} ahead.{' '}
          </>}
          {c.untimed > 0 && <>
            <button type="button" className="link" onClick={() => onDrill({ kind: 'reports', status: 'blocked', timed: 'false' })}>{int(c.untimed)}</button> blocked {unitNoun(f, c.untimed)} are
            not timed: they were published before their ecosystem’s list went live, so the time of their block is the time of an import. <ExplainLink topic="live" />
          </>}
        </p>
      )}
    </Section>
  )
}
