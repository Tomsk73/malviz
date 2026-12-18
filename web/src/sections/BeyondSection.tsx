import { useMemo } from 'react'
import { Beyond, useGet } from '../api'
import { Filters, apiParams } from '../filters'
import { Drill } from '../browse'
import { classLabel, classSeries } from '../palette'
import { duration, int, monthLabel, monthsBetween, share } from '../format'
import { seriesTotal, seriesValues } from '../series'
import { Section } from './Section'
import { StackedColumns } from '../charts/StackedColumns'
import { Legend } from '../charts/Legend'
import { DataTable } from '../charts/DataTable'

// What became of Chainguard's own verdicts in the database, from the least to the most its own.
const ownSeries = [
  { key: 'already', label: 'Already reported', color: 'var(--sev-unknown)' },
  { key: 'later', label: 'Reported later', color: 'var(--s7)' },
  { key: 'beyond', label: 'Never reported', color: 'var(--s1)' },
]

/** What the list blocks that the database does not report, and how much of Chainguard's own work the database later confirmed. */
export function BeyondSection({ f, onDrill }: { f: Filters; onDrill: Drill }) {
  const { data, loading, error } = useGet<Beyond>('/api/v1/beyond/monthly', apiParams(f))
  const months = useMemo(() => monthsBetween(f.from, f.to), [f.from, f.to])
  const beyond = useMemo(() => seriesValues(data?.beyond), [data])
  const own = data?.own ?? []
  const ownValues = useMemo(() => Object.fromEntries(own.map(r => [r.month, { already: r.already, later: r.later, beyond: r.beyond }])), [own])
  const total = seriesTotal(data?.beyond)
  const s = data?.summary
  const cls = f.cls === 'all' ? 'of every class' : `counted as ${classLabel[f.cls].toLowerCase()}`

  return (
    <Section id="beyond" title="Beyond the database" explain="beyond"
      lede="Versions and packages on the block list that no report of the database covers, by the month they were blocked; and what the database came to say of the ones Chainguard blocked on its own verdict."
      table={<DataTable caption="Chainguard's own verdicts by month" rows={own.map(r => ({ ...r, month: monthLabel(r.month) }))} columns={[
        { key: 'month', label: 'Verdict made' }, { key: 'own', label: 'Own verdicts', num: true, format: v => int(v as number) },
        { key: 'beyond', label: 'Never reported', num: true, format: v => int(v as number) },
        { key: 'later', label: 'Reported later', num: true, format: v => int(v as number) },
        { key: 'already', label: 'Already reported', num: true, format: v => int(v as number) },
        { key: 'median_hours_to_report', label: 'Median time until reported', num: true, format: v => duration(v as number | null) }]} />}>
      {error && <p className="error">Could not load the blocks beyond the database: {error}</p>}
      <div className="grid-two">
        <div className={`chart${loading ? ' loading' : ''}`}>
          <p className="chart-title">On the list, not in the database</p>
          <p className="chart-sub">{int(total)} entries of every class, by what malviz reads them as. Select a month to list them.</p>
          <Legend items={classSeries.map(c => ({ label: c.label, color: c.color }))} />
          {total === 0 && !loading
            ? <p className="empty-note">Nothing was blocked in this range that the database does not report.</p>
            : <StackedColumns title="Blocks with no report in the database, by month and class" months={months} series={classSeries} values={beyond}
                selectHint="Select to list this month" onSelect={month => onDrill({ kind: 'blocks', database: 'beyond', cls: 'all', month })} />}
        </div>
        <div className={`chart${loading ? ' loading' : ''}`}>
          <p className="chart-title">Chainguard’s own verdicts, and the database</p>
          <p className="chart-sub">
            {s && <>{int(s.own)} verdicts {cls}: {int(s.beyond)} ({share(s.beyond, s.own)}) never reported, {int(s.later)} reported later
              {s.later > 0 && <>, a median of {duration(s.median_hours_to_report)} after</>}.</>} Select a month to list them.
          </p>
          <Legend items={ownSeries.map(x => ({ label: x.label, color: x.color }))} />
          {(s?.own ?? 0) === 0 && !loading
            ? <p className="empty-note">Chainguard made no verdict of this class in this range.</p>
            : <StackedColumns title="Chainguard's own verdicts by month and by what the database says of them" months={months} series={ownSeries} values={ownValues}
                selectHint="Select to list this month" onSelect={month => onDrill({ kind: 'blocks', by: 'own_at', month })} />}
        </div>
      </div>
    </Section>
  )
}
