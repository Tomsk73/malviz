import { useMemo, useState } from 'react'
import { Meta, Series, useGet } from '../api'
import { Filters, apiParams } from '../filters'
import { Drill } from '../browse'
import { classColor, classLabel, databaseSeries, ecosystemColor, kindColor, kindLabel } from '../palette'
import { date, int, monthLabel, monthsBetween } from '../format'
import { seriesTotal, seriesValues } from '../series'
import { Section } from './Section'
import { StackedColumns } from '../charts/StackedColumns'
import { Legend } from '../charts/Legend'
import { DataTable } from '../charts/DataTable'

type By = 'kind' | 'class' | 'ecosystem' | 'database'
const splits: { id: By; label: string }[] = [
  { id: 'kind', label: 'By what blocked first' }, { id: 'database', label: 'With a MAL-ID or without' },
  { id: 'class', label: 'By class' }, { id: 'ecosystem', label: 'By ecosystem' },
]
const databaseLabels = Object.fromEntries(databaseSeries.map(s => [s.key, s]))

/** What was added to the list each month. A version counts once, in the month it was first on the list. */
export function BlocksMonthlySection({ f, meta, onDrill }: { f: Filters; meta: Meta; onDrill: Drill }) {
  const [by, setBy] = useState<By>('kind')
  const { data, loading, error } = useGet<{ series: Series }>('/api/v1/blocks/monthly', { ...apiParams(f), by })
  const months = useMemo(() => monthsBetween(f.from, f.to), [f.from, f.to])
  const values = useMemo(() => seriesValues(data?.series), [data])
  const total = seriesTotal(data?.series)
  const series = (data?.series.keys ?? []).map(k => ({
    key: k.key,
    label: by === 'kind' ? kindLabel[k.key] ?? k.key : by === 'class' ? classLabel[k.key] ?? k.key : by === 'database' ? databaseLabels[k.key]?.label ?? k.key : k.key,
    color: by === 'kind' ? kindColor[k.key] ?? 'var(--sev-unknown)' : by === 'class' ? classColor[k.key] ?? 'var(--sev-unknown)'
      : by === 'database' ? databaseLabels[k.key]?.color ?? 'var(--sev-unknown)' : k.key === 'Other' ? 'var(--sev-unknown)' : ecosystemColor(k.key),
  }))
  // The months in which a list was filled from an import say nothing of when anything was detected.
  const imports = meta.ecosystems.filter(e => e.served && e.live_from && (!f.ecosystem || e.ecosystem === f.ecosystem))
  // Split by class, the chart shows every class side by side, whatever the class filter says.
  const everyClass = by === 'class'

  return (
    <Section id="added" title="Added to the list per month" explain="list"
      lede={<>Versions and whole packages by the month they were first on the list{everyClass ? ', every class side by side' : f.cls === 'all' ? '' : `, counted as ${classLabel[f.cls].toLowerCase()}`}.</>}
      tools={
        <label>
          <span className="sr-only">Split by</span>
          <select className="select" value={by} onChange={e => setBy(e.target.value as By)}>
            {splits.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
      }
      table={<DataTable caption="Added to the block list per month" rows={months.map(m => ({ month: monthLabel(m), ...values[m], total: series.reduce((n, s) => n + (values[m]?.[s.key] ?? 0), 0) }))} columns={[
        { key: 'month', label: 'Added' }, { key: 'total', label: 'All', num: true, format: v => int(v as number) },
        ...series.map(s => ({ key: s.key, label: s.label, num: true, format: (v: unknown) => int((v as number) ?? 0) }))]} />}>
      {error && <p className="error">Could not load what was added: {error}</p>}
      <Legend items={series.map(s => ({ label: s.label, color: s.color }))} />
      <div className={`chart${loading ? ' loading' : ''}`}>
        <p className="chart-sub">
          {int(total)} entries added. {imports.length > 0 && <>What was added before a list went live came from imports, which are not detections. Live from: {imports.map(e => `${e.ecosystem} ${date(e.live_from)}`).join(', ')}. </>}
          Select a month to list them.
        </p>
        {total === 0 && !loading
          ? <p className="empty-note">Nothing was added to the list in this range.</p>
          : <StackedColumns title="Entries added to the block list per month" months={months} series={series} values={values} height={260}
              selectHint="Select to list this month" onSelect={month => onDrill({ kind: 'blocks', month, ...(everyClass ? { cls: 'all' } : {}) })} />}
      </div>
    </Section>
  )
}
