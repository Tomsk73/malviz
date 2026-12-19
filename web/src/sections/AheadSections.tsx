import { useMemo } from 'react'
import { Beyond, useGet } from '../api'
import { Filters, apiParams } from '../filters'
import { Drill } from '../browse'
import { aheadColor, aheadSeries, classLabel, classes } from '../palette'
import { duration, int, monthLabel, monthsBetween, share } from '../format'
import { ExplainLink } from '../explain'
import { Section } from './Section'
import { StackedColumns } from '../charts/StackedColumns'
import { HBars } from '../charts/HBars'
import { Legend } from '../charts/Legend'
import { DataTable } from '../charts/DataTable'

const count = (v: unknown) => int((v as number) ?? 0)
const hours = (v: unknown) => duration(v as number | null)

/** How the class filter reads inside a sentence about entries of the list. */
export const classWords = (f: Filters) => (f.cls === 'all' ? 'of every class' : `counted as ${classLabel[f.cls].toLowerCase()}`)

/**
 * What Chainguard blocked before the database had any report for it: how much of it still has no MAL-ID and how
 * much was given one since, by the month of the block and by ecosystem.
 */
export function NoMalIdSection({ f, onDrill }: { f: Filters; onDrill: Drill }) {
  const { data, loading, error } = useGet<Beyond>('/api/v1/beyond/monthly', apiParams(f))
  const months = useMemo(() => monthsBetween(f.from, f.to), [f.from, f.to])
  const rows = data?.rows ?? []
  const values = useMemo(() => Object.fromEntries(rows.map(r => [r.month, { none: r.none, later: r.later }])), [rows])
  const s = data?.summary
  const ahead = s ? s.none + s.later : 0
  const ecosystems = (data?.by_ecosystem ?? []).filter(e => e.none + e.later > 0)
  const groups = aheadSeries.map(x => ({ ...x, values: ecosystems.map(e => e[x.key as 'none' | 'later']) }))
  const byClass = data?.by_class ?? []

  return (
    <Section id="beyond" title="Blocked with no MAL-ID" explain="beyond"
      lede="Versions and packages Chainguard Libraries began blocking before the MAL-ID database had any report for them, by the month of the block: the ones that still have no MAL-ID, and the ones given one since."
      table={<DataTable caption="Blocked before any MAL-ID existed, by month" rows={rows.map(r => ({ ...r, month: monthLabel(r.month), ahead: r.none + r.later }))} columns={[
        { key: 'month', label: 'Blocked' }, { key: 'ahead', label: 'Before any MAL-ID', num: true, format: count },
        { key: 'none', label: 'Still no MAL-ID', num: true, format: count }, { key: 'later', label: 'MAL-ID assigned later', num: true, format: count },
        { key: 'median_hours', label: 'Median wait for it', num: true, format: hours }, { key: 'p90_hours', label: '90th percentile', num: true, format: hours },
        { key: 'already', label: 'MAL-ID was there first', num: true, format: count }]} />}>
      {error && <p className="error">Could not load what was blocked ahead of the database: {error}</p>}
      <Legend items={aheadSeries.map(x => ({ label: x.label, color: x.color }))} />
      <div className="grid-two">
        <div className={`chart${loading ? ' loading' : ''}`}>
          <p className="chart-title">By the month Chainguard began blocking</p>
          <p className="chart-sub">
            {s && <>
              {int(ahead)} entries {classWords(f)}: <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', database: 'beyond' })}>{int(s.none)}</button> still
              have no MAL-ID, <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', database: 'later' })}>{int(s.later)}</button> were given one after the block.{' '}
            </>}
            Select a month to list them.
          </p>
          {ahead === 0 && !loading
            ? <p className="empty-note">Nothing was blocked in this range before the database reported it.</p>
            : <StackedColumns title="Entries blocked before any MAL-ID existed, by month and by whether one has followed" months={months} series={aheadSeries} values={values} height={260}
                selectHint="Select to list this month" onSelect={month => onDrill({ kind: 'blocks', database: 'ahead', month })} />}
        </div>
        <div className={`chart${loading ? ' loading' : ''}`}>
          <p className="chart-title">By ecosystem</p>
          <p className="chart-sub">
            {s && <>Across {int(s.none_packages)} packages with no MAL-ID and {int(s.later_packages)} given one since. </>}Select a bar to list them.
          </p>
          {ahead === 0 && !loading
            ? <p className="empty-note">Nothing to show.</p>
            : <HBars title="Entries blocked before any MAL-ID existed, by ecosystem" mode="stacked" categories={ecosystems.map(e => e.ecosystem)} groups={groups}
                selectHint="Select to list these"
                onSelect={(c, g) => onDrill({ kind: 'blocks', database: g == null ? 'ahead' : g === 0 ? 'beyond' : 'later', ecosystem: ecosystems[c].ecosystem })} />}
        </div>
      </div>
      {s && (
        <p className="rank-foot">
          {int(s.already)} more entries added in this range followed a report the database already had
          {s.withdrawn > 0 && <>, and <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', database: 'withdrawn' })}>{int(s.withdrawn)}</button> rest only on a report since withdrawn</>}.
          {' '}With no MAL-ID, class by class:{' '}
          {classes.map((c, i) => {
            const n = byClass.find(x => x.class === c)?.none ?? 0
            return (
              <span key={c}>{i > 0 && ', '}
                <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', database: 'beyond', cls: c })}>{int(n)}</button> {classLabel[c].toLowerCase()}
              </span>
            )
          })}.
          {' '}{f.cls === 'all' ? 'All of them are counted above.' : `Only ${classLabel[f.cls].toLowerCase()} is counted above.`} The database collects malware alone, so greyware has no MAL-ID to wait for. <ExplainLink topic="classes" />
        </p>
      )}
    </Section>
  )
}

/**
 * How long it takes for a MAL-ID to follow a block: the spread of the waits that have ended, and how long the
 * entries still without one have been blocked.
 */
export function WaitSection({ f, onDrill }: { f: Filters; onDrill: Drill }) {
  const params = apiParams(f)
  const { data, loading, error } = useGet<Beyond>('/api/v1/beyond/monthly', params)
  // The same figures with a report dated the other way, to say how much the choice of date matters.
  const other = useGet<Beyond>('/api/v1/beyond/monthly', { ...params, anchor: f.anchor === 'published' ? 'imported' : undefined })
  const s = data?.summary
  const o = other.data?.summary
  const waits = data?.waits ?? []
  const held = data?.held ?? []
  const rows = data?.rows ?? []
  const later = s?.later ?? 0
  const none = s?.none ?? 0
  // Held for more than 30 days: the last two bands.
  const long = held.filter(b => b.band === '90d' || b.band === 'older').reduce((n, b) => n + b.n, 0)

  return (
    <Section id="wait" title="How long until a MAL-ID follows" explain="wait"
      lede={<>From the moment Chainguard began blocking to the database’s first report, dated by {f.anchor === 'published' ? 'its publication' : 'its arrival in the database'}: the waits that have ended, and how long the rest have been blocked with no MAL-ID so far.</>}
      table={<DataTable caption="Wait for a MAL-ID, by the month of the block" rows={rows.map(r => ({ ...r, month: monthLabel(r.month) }))} columns={[
        { key: 'month', label: 'Blocked' }, { key: 'later', label: 'MAL-ID assigned later', num: true, format: count },
        { key: 'median_hours', label: 'Median wait', num: true, format: hours }, { key: 'p90_hours', label: '90th percentile', num: true, format: hours },
        { key: 'none', label: 'Still no MAL-ID', num: true, format: count }]} />}>
      {error && <p className="error">Could not load the waits: {error}</p>}
      <div className="grid-two">
        <div className={`chart${loading ? ' loading' : ''}`}>
          <p className="chart-title">When a MAL-ID followed: time from the block to the report</p>
          <p className="chart-sub">
            {s && later > 0 && <>
              {int(later)} entries. Half were reported within {duration(s.median_hours)} of the block; one in ten waited more than {duration(s.p90_hours)}.{' '}
              {int(s.later_own)} were on the list by Chainguard’s own verdict{later > s.later_own && <>, {int(later - s.later_own)} by another source</>}.{' '}
            </>}
            Select a bar to list them.
          </p>
          {later === 0 && !loading
            ? <p className="empty-note">No entry blocked in this range was reported afterwards.</p>
            : <HBars title="Entries reported after they were blocked, by how long after" mode="stacked"
                categories={waits.map(b => `${b.label} (${share(b.n, later)})`)}
                groups={[{ key: 'later', label: 'MAL-ID assigned after the block', color: aheadColor.later, values: waits.map(b => b.n) }]}
                selectHint="Select to list these" onSelect={c => onDrill({ kind: 'blocks', database: 'later', leadBand: waits[c].band })} />}
        </div>
        <div className={`chart${loading ? ' loading' : ''}`}>
          <p className="chart-title">Still no MAL-ID: how long blocked so far</p>
          <p className="chart-sub">
            {s && none > 0 && <>{int(none)} entries, by how long ago Chainguard began blocking them. {int(long)} ({share(long, none)}) have been blocked for more than 30 days. </>}
            Select a bar to list them.
          </p>
          {none === 0 && !loading
            ? <p className="empty-note">Everything blocked in this range has a MAL-ID.</p>
            : <HBars title="Entries with no MAL-ID, by how long they have been blocked" mode="stacked"
                categories={held.map(b => `${b.label} (${share(b.n, none)})`)}
                groups={[{ key: 'none', label: 'Still no MAL-ID', color: aheadColor.none, values: held.map(b => b.n) }]}
                selectHint="Select to list these" onSelect={c => onDrill({ kind: 'blocks', database: 'beyond', age: held[c].band })} />}
        </div>
      </div>
      {s && o && (
        <p className="rank-foot">
          {f.anchor === 'published'
            ? <>A report is dated here by its own publication date, the earliest date the public record gives it. Dated by the day the database took it in, which is when its MAL-ID came to exist,
                {' '}{int(o.later)} entries were blocked first, by a median of {duration(o.median_hours)}.</>
            : <>A report is dated here by the day the database took it in, which is when its MAL-ID came to exist. Dated by its own publication date, the earliest date the public record gives it,
                {' '}{int(o.later)} entries were blocked first, by a median of {duration(o.median_hours)}.</>}
          {' '}The waits that have ended are the short ones first: an entry blocked last week can only have a short one yet. <ExplainLink topic="wait" />
        </p>
      )}
    </Section>
  )
}
