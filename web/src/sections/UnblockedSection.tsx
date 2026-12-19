import { useState } from 'react'
import { Meta, Unblocked, useGet } from '../api'
import { Filters, apiParams, sourceName, unitNoun } from '../filters'
import { Drill } from '../browse'
import { ecosystemColor, statusColor, statusLabel } from '../palette'
import { int, share } from '../format'
import { Section } from './Section'
import { HBars } from '../charts/HBars'
import { Legend } from '../charts/Legend'
import { DataTable } from '../charts/DataTable'

const groupsOf = ['partial', 'open'] as const

/**
 * What the database reports and the block list does not have, as of now. The date range does not apply: a
 * report from last year that is still not blocked is as open as one from this morning.
 */
export function UnblockedSection({ f, meta, onDrill }: { f: Filters; meta: Meta; onDrill: Drill }) {
  const [by, setBy] = useState<'origin' | 'ecosystem'>('origin')
  const { data, loading, error } = useGet<Unblocked>('/api/v1/unblocked', apiParams(f))
  const s = data?.summary
  const ages = data?.by_age ?? []
  const ageGroups = groupsOf.map(k => ({ key: k, label: statusLabel[k], color: statusColor[k], values: ages.map(a => a[k]) }))
  const total = s?.total ?? 0
  // The longest list first; a long tail of small sources is folded so the chart stays readable.
  const rows = by === 'origin'
    ? (data?.by_origin ?? []).map(r => ({ key: r.origin || 'unrecorded', label: sourceName(meta, 'origin', r.origin), n: r.n, since: r.since_live, color: 'var(--s7)' }))
    : (data?.by_ecosystem ?? []).map(r => ({ key: r.ecosystem, label: r.ecosystem, n: r.n, since: r.since_live, color: ecosystemColor(r.ecosystem) }))
  const shown = rows.slice(0, 10)
  const folded = rows.length - shown.length

  return (
    <Section id="unblocked" title="Not blocked right now" explain="unblocked"
      lede={<>Every {f.unit === 'report' ? 'report' : 'reported version'} the database holds that the block list does not fully cover today, whatever the date range, by how long ago it was published.</>}
      tools={
        <span className="seg" role="group" aria-label="Split by">
          <button type="button" aria-pressed={by === 'origin'} onClick={() => setBy('origin')}>By first reporter</button>
          <button type="button" aria-pressed={by === 'ecosystem'} onClick={() => setBy('ecosystem')}>By ecosystem</button>
        </span>
      }
      table={<DataTable caption="Not blocked right now, by age" rows={ages.map(a => ({ ...a, total: a.open + a.partial }))} columns={[
        { key: 'label', label: 'Published' }, { key: 'total', label: 'Not fully blocked', num: true, format: v => int(v as number) },
        { key: 'open', label: 'Not blocked', num: true, format: v => int(v as number) },
        { key: 'partial', label: 'Partly blocked', num: true, format: v => int(v as number) }]} />}>
      {error && <p className="error">Could not load what is not blocked: {error}</p>}
      <div className="grid-two">
        <div className={`chart${loading ? ' loading' : ''}`}>
          <p className="chart-title">By age of the report</p>
          <p className="chart-sub">
            {s && <>{int(total)} {unitNoun(f, total)}: {int(s.open)} not blocked, {int(s.partial)} partly. {int(s.since_live)} ({share(s.since_live, total)}) were published
              after their ecosystem’s list went live.</>} Select a bar to list them.
          </p>
          <Legend items={ageGroups.map(g => ({ label: g.label, color: g.color }))} />
          {total === 0 && !loading
            ? <p className="empty-note">Nothing the database reports for the ecosystems in view is left unblocked.</p>
            : <HBars title="Reports not blocked, by how long ago they were published" mode="stacked" categories={ages.map(a => a.label)} groups={ageGroups}
                selectHint="Select to list these"
                onSelect={(c, g) => onDrill({ kind: 'reports', status: g == null ? 'unblocked' : ageGroups[g].key, anyDate: true, age: ages[c].band })} />}
        </div>
        <div className={`chart${loading ? ' loading' : ''}`}>
          <p className="chart-title">{by === 'origin' ? 'By the source that reported first' : 'By ecosystem'}</p>
          <p className="chart-sub">
            {by === 'origin' ? 'The source whose report reached the database first.' : 'The ecosystems the block list covers.'}
            {folded > 0 && ` The ${shown.length} largest of ${rows.length}.`}{by === 'origin' && ' Select a bar to list them.'}
          </p>
          {total === 0 && !loading
            ? <p className="empty-note">Nothing to show.</p>
            : <HBars title={`Reports not blocked, by ${by === 'origin' ? 'first reporter' : 'ecosystem'}`} mode="stacked" categories={shown.map(r => r.label)}
                groups={[{ key: 'n', label: 'Not fully blocked', color: by === 'origin' ? 'var(--s7)' : 'var(--s2)', values: shown.map(r => r.n) }]}
                selectHint={by === 'origin' ? 'Select to list these' : undefined}
                onSelect={by === 'origin' ? c => onDrill({ kind: 'reports', status: 'unblocked', anyDate: true, firstOrigin: shown[c].key }) : undefined} />}
        </div>
      </div>
    </Section>
  )
}
