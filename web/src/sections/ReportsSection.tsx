import { useMemo, useState } from 'react'
import { Meta, Series, useGet } from '../api'
import { Filters, anchorLabel, apiParams, sourceName, unitNoun } from '../filters'
import { Drill } from '../browse'
import { ecosystemColor, slotColors } from '../palette'
import { int, monthLabel, monthsBetween } from '../format'
import { seriesTotal, seriesValues } from '../series'
import { Section } from './Section'
import { StackedColumns } from '../charts/StackedColumns'
import { Legend } from '../charts/Legend'
import { DataTable } from '../charts/DataTable'

/** What the database published each month: the volume everything above is a share of. */
export function ReportsSection({ f, meta, onDrill }: { f: Filters; meta: Meta; onDrill: Drill }) {
  const [by, setBy] = useState<'ecosystem' | 'origin'>('ecosystem')
  const { data, loading, error } = useGet<{ series: Series }>('/api/v1/reports/monthly', { ...apiParams(f), by })
  const months = useMemo(() => monthsBetween(f.from, f.to), [f.from, f.to])
  const values = useMemo(() => seriesValues(data?.series), [data])
  const total = seriesTotal(data?.series)
  const keys = data?.series.keys ?? []
  // A source keeps its colour whatever the filters: its place comes from the whole database, not from this range.
  const originColors = useMemo(() => slotColors([...meta.origins.map(o => o.id), 'unrecorded', 'Other']), [meta])
  const series = keys.map(k => ({
    key: k.key,
    label: by === 'origin' ? (k.key === 'Other' ? 'Other sources' : sourceName(meta, 'origin', k.key)) : k.key,
    color: by === 'origin' ? originColors[k.key] ?? 'var(--sev-unknown)' : k.key === 'Other' ? 'var(--sev-unknown)' : ecosystemColor(k.key),
  }))
  const unserved = meta.ecosystems.filter(e => !e.served && e.reports > 0).map(e => e.ecosystem)

  return (
    <Section id="reports" title="Reports published per month" explain="reports"
      lede={<>What the MAL-ID database took in, by the month each report was {f.anchor === 'published' ? 'published' : 'entered'}. Every ecosystem is counted here, whether or not the block list covers it.</>}
      tools={
        <span className="seg" role="group" aria-label="Split by">
          <button type="button" aria-pressed={by === 'ecosystem'} onClick={() => setBy('ecosystem')}>By ecosystem</button>
          <button type="button" aria-pressed={by === 'origin'} onClick={() => setBy('origin')}>By first reporter</button>
        </span>
      }
      table={<DataTable caption="Reports per month" rows={months.map(m => ({ month: monthLabel(m), ...values[m], total: keys.reduce((n, k) => n + (values[m]?.[k.key] ?? 0), 0) }))} columns={[
        { key: 'month', label: anchorLabel(f) }, { key: 'total', label: 'All', num: true, format: v => int(v as number) },
        ...series.map(s => ({ key: s.key, label: s.label, num: true, format: (v: unknown) => int((v as number) ?? 0) }))]} />}>
      {error && <p className="error">Could not load the reports per month: {error}</p>}
      <Legend items={series.map(s => ({ label: s.label, color: s.color }))} />
      <div className={`chart${loading ? ' loading' : ''}`}>
        <p className="chart-sub">
          {int(total)} {unitNoun(f, total)}.{unserved.length > 0 && !f.ecosystem && ` Not covered by the block list: ${unserved.join(', ')}.`} Select a month to list them.
        </p>
        {total === 0 && !loading
          ? <p className="empty-note">The database has no report in this range.</p>
          : <StackedColumns title={`Reports per month by ${by === 'origin' ? 'first reporter' : 'ecosystem'}`} months={months} series={series} values={values} height={240}
              selectHint="Select to list this month" onSelect={month => onDrill({ kind: 'reports', month, unserved: true })} />}
      </div>
    </Section>
  )
}
