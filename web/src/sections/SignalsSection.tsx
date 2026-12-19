import { useMemo } from 'react'
import { Series, useGet } from '../api'
import { Filters, apiParams } from '../filters'
import { Drill } from '../browse'
import { classLabel } from '../palette'
import { int, monthLabel, monthsBetween, share } from '../format'
import { seriesValues } from '../series'
import { Section } from './Section'
import { HBars } from '../charts/HBars'
import { DataTable } from '../charts/DataTable'

/**
 * The reasons Chainguard's own verdicts give. A verdict with several signals counts under each. With ahead, only
 * the verdicts on what had no MAL-ID when it was blocked.
 */
export function SignalsSection({ f, onDrill, ahead }: { f: Filters; onDrill: Drill; ahead?: boolean }) {
  const { data, loading, error } = useGet<{ series: Series; summary: { entries: number } }>('/api/v1/signals/monthly', { ...apiParams(f), database: ahead ? 'ahead' : undefined })
  const months = useMemo(() => monthsBetween(f.from, f.to), [f.from, f.to])
  const values = useMemo(() => seriesValues(data?.series), [data])
  const keys = data?.series.keys ?? []
  const entries = data?.summary.entries ?? 0
  const cls = f.cls === 'all' ? '' : `, counted as ${classLabel[f.cls].toLowerCase()}`

  return (
    <Section id="signals" title={ahead ? 'What Chainguard’s analysis saw in them' : 'Signals of Chainguard’s own verdicts'} explain="signals"
      lede={ahead
        ? <>The signals Chainguard’s analysis recorded in its own verdicts on what was blocked before any MAL-ID existed{cls}. A verdict with several signals counts under each.</>
        : <>What Chainguard’s analysis said of the versions it blocked on its own verdict in the date range{cls}. A verdict with several signals counts under each.</>}
      table={<DataTable caption="Signals by month" rows={months.map(m => ({ month: monthLabel(m), ...values[m] }))} columns={[
        { key: 'month', label: 'Verdict made' },
        ...keys.map(k => ({ key: k.key, label: k.key, num: true, format: (v: unknown) => int((v as number) ?? 0) }))]} />}>
      {error && <p className="error">Could not load the signals: {error}</p>}
      <div className={`chart${loading ? ' loading' : ''}`}>
        <p className="chart-sub">{int(entries)} verdicts in the range. The share is of those verdicts. Select a bar to list them.</p>
        {keys.length === 0 && !loading
          ? <p className="empty-note">No verdict of Chainguard’s own in this range carries a signal.</p>
          : <HBars title="Chainguard's own verdicts by signal" mode="stacked"
              categories={keys.map(k => `${k.key}${k.key === 'Other' ? '' : ` (${share(k.total, entries)})`}`)}
              groups={[{ key: 'n', label: 'Verdicts', color: 'var(--s1)', values: keys.map(k => k.total) }]}
              selectHint="Select to list these"
              onSelect={c => { if (keys[c].key !== 'Other') onDrill({ kind: 'blocks', by: 'own_at', signal: keys[c].key, database: ahead ? 'ahead' : '' }) }} />}
      </div>
    </Section>
  )
}
