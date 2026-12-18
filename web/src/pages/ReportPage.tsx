import { ReactNode, useEffect } from 'react'
import { Meta, Report, useGet } from '../api'
import { Filters, anchorLabel, anchorWords, apiParams, sourceName, unitNoun } from '../filters'
import { classLabel } from '../palette'
import { dateTime, duration, int, monthLabel, share } from '../format'
import { ExplainLink } from '../explain'
import { FilterBar } from '../sections/FilterBar'

interface Measure { label: string; value: ReactNode; note?: string }

/** The measures of a period, in the order the dashboard sets them out. Each is the figure the dashboard shows. */
function measures(r: Report, f: Filters): { group: string; rows: Measure[] }[] {
  const c = r.coverage.summary
  const lead = r.lead.summary
  const own = r.beyond.summary
  const list = r.blocks.summary
  const open = r.unblocked.summary
  const beyond = r.beyond.beyond.keys.reduce((n, k) => n + k.total, 0)
  const units = unitNoun(f, 2)
  return [
    {
      group: `The MAL-ID database, ${units} of the period`,
      rows: [
        { label: `${units[0].toUpperCase()}${units.slice(1)} in the ecosystems the block list covers`, value: int(c.total) },
        { label: 'Blocked', value: <>{int(c.blocked)} ({share(c.blocked, c.total)})</> },
        { label: 'Partly blocked', value: <>{int(c.partial)} ({share(c.partial, c.total)})</> },
        { label: 'Not blocked', value: <>{int(c.open)} ({share(c.open, c.total)})</> },
      ],
    },
    {
      group: 'Time to block',
      rows: [
        { label: 'Blocked and timed', value: int(c.timed), note: 'Published after the ecosystem’s list went live' },
        { label: 'Blocked before the report', value: <>{int(c.before)} ({share(c.before, c.timed)})</> },
        { label: 'Median lead of those', value: duration(c.median_lead_hours) },
        { label: 'Of those, by Chainguard’s own verdict', value: <>{int(lead.own)} ({share(lead.own, lead.n)})</> },
        { label: 'Median time to block, of the rest', value: duration(c.median_hours), note: `From ${anchorWords(f)}` },
        { label: '90th percentile', value: duration(c.p90_hours) },
        { label: 'Blocked but not timed', value: int(c.untimed), note: 'Published before the list went live' },
      ],
    },
    {
      group: `Chainguard’s own verdicts made in the period${f.cls === 'all' ? '' : `, ${classLabel[f.cls].toLowerCase()}`}`,
      rows: [
        { label: 'Verdicts', value: int(own.own) },
        { label: 'Never reported in the database', value: <>{int(own.beyond)} ({share(own.beyond, own.own)})</> },
        { label: 'Reported there afterwards', value: <>{int(own.later)} ({share(own.later, own.own)})</>, note: own.later > 0 ? `A median of ${duration(own.median_hours_to_report)} after` : undefined },
        { label: 'Already reported there', value: <>{int(own.already)} ({share(own.already, own.own)})</> },
        { label: 'Added to the list with no report behind it, every class', value: int(beyond) },
      ],
    },
    {
      group: `The block list as it stands${f.cls === 'all' ? '' : `, ${classLabel[f.cls].toLowerCase()}`}`,
      rows: [
        { label: 'Versions and whole packages on the list', value: int(list.entries), note: `${int(list.versions)} versions, ${int(list.whole_packages)} whole packages` },
        { label: 'With a verdict of Chainguard’s own', value: <>{int(list.own)} ({share(list.own, list.entries)})</> },
        { label: 'Not in the MAL-ID database', value: <>{int(list.entries - list.in_database)} ({share(list.entries - list.in_database, list.entries)})</> },
      ],
    },
    {
      group: 'Not blocked right now, whatever the period',
      rows: [
        { label: `${units[0].toUpperCase()}${units.slice(1)} not fully blocked`, value: int(open.total), note: `${int(open.open)} not blocked, ${int(open.partial)} partly` },
        { label: 'Of those, published after the list went live', value: <>{int(open.since_live)} ({share(open.since_live, open.total)})</> },
      ],
    },
  ]
}

/** What the page prints: the headline figures, every measure, the months, the reporters, and what none of it can show. */
function Sheet({ r, f, meta }: { r: Report; f: Filters; meta: Meta }) {
  const c = r.coverage.summary
  const months = r.coverage_monthly.rows
  const lag = Object.fromEntries(r.lag_monthly.rows.map(m => [m.month, m]))
  const unserved = r.coverage.unserved
  const scope = [
    `${monthLabel(f.from)} to ${monthLabel(f.to)}`,
    f.ecosystem || 'every ecosystem the block list covers',
    f.unit === 'report' ? 'counted by report' : 'counted by reported version',
    `time to block from ${anchorWords(f)}`,
    ...(f.origin ? [`reports from ${sourceName(meta, 'origin', f.origin)}`] : []),
  ]
  return (
    <>
      <p className="report-kicker">malviz · internal</p>
      <h3>Chainguard Libraries against the MAL-ID database</h3>
      <p className="report-sub">{scope.join(' · ')}. Generated {dateTime(r.generated_at)}.</p>
      <p className="report-label">Headlines</p>
      <div className="tiles">
        <div className="tile" style={{ ['--c' as string]: 'var(--s1)' }}>
          <p className="t-value">{share(c.blocked, c.total)}</p>
          <p className="t-label">of {int(c.total)} {unitNoun(f, c.total)} blocked</p>
          <p className="t-note">{int(c.partial)} more partly, {int(c.open)} not blocked</p>
        </div>
        <div className="tile" style={{ ['--c' as string]: 'var(--s1)' }}>
          <p className="t-value">{share(c.before, c.timed)}</p>
          <p className="t-label">blocked before the report</p>
          <p className="t-note">{int(c.before)} of {int(c.timed)} timed{c.before > 0 && `, a median of ${duration(c.median_lead_hours)} ahead`}</p>
        </div>
        <div className="tile" style={{ ['--c' as string]: 'var(--s1)' }}>
          <p className="t-value">{duration(c.median_hours)}</p>
          <p className="t-label">median time to block</p>
          <p className="t-note">For the {int(c.timed - c.before)} blocked after the report; 90% within {duration(c.p90_hours)}</p>
        </div>
        <div className="tile" style={{ ['--c' as string]: 'var(--s1)' }}>
          <p className="t-value">{share(r.beyond.summary.beyond, r.beyond.summary.own)}</p>
          <p className="t-label">of Chainguard’s own verdicts never reported</p>
          <p className="t-note">{int(r.beyond.summary.beyond)} of {int(r.beyond.summary.own)} verdicts made in the period</p>
        </div>
      </div>

      <p className="report-label">Every measure</p>
      <div className="table-wrap">
        <table className="data report-table plain">
          <caption className="sr-only">Every measure of the period</caption>
          <tbody>
            {measures(r, f).map(g => [
              <tr key={g.group} className="group"><th scope="colgroup" colSpan={3}>{g.group}</th></tr>,
              ...g.rows.map(m => (
                <tr key={g.group + m.label}><th scope="row">{m.label}</th><td className="num best">{m.value}</td><td>{m.note}</td></tr>
              )),
            ])}
          </tbody>
        </table>
      </div>

      <p className="report-label">By month</p>
      <div className="table-wrap">
        <table className="data report-table plain">
          <caption className="sr-only">The period by month</caption>
          <thead>
            <tr>
              <th scope="col">{anchorLabel(f)}</th><th scope="col" className="num">{f.unit === 'report' ? 'Reports' : 'Versions'}</th>
              <th scope="col" className="num">Blocked</th><th scope="col" className="num">Not fully blocked</th>
              <th scope="col" className="num">Timed</th><th scope="col" className="num">Before the report</th>
              <th scope="col" className="num">Median time to block</th><th scope="col" className="num">90th percentile</th>
            </tr>
          </thead>
          <tbody>
            {months.map(m => {
              const l = lag[m.month]
              return (
                <tr key={m.month}>
                  <th scope="row">{monthLabel(m.month)}</th><td className="num">{int(m.total)}</td>
                  <td className="num">{int(m.blocked)} ({share(m.blocked, m.total)})</td><td className="num">{int(m.partial + m.open)}</td>
                  <td className="num">{l ? int(l.timed) : '–'}</td><td className="num">{l ? int(l.before) : '–'}</td>
                  <td className="num">{duration(l?.median_hours)}</td><td className="num">{duration(l?.p90_hours)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <p className="report-label">By the source that reported</p>
      <div className="table-wrap">
        <table className="data report-table plain">
          <caption className="sr-only">The period by contributing source</caption>
          <thead>
            <tr>
              <th scope="col">Source</th><th scope="col" className="num">Reports</th><th scope="col" className="num">Blocked</th>
              <th scope="col" className="num">Timed</th><th scope="col" className="num">Before the report</th><th scope="col" className="num">Median time to block</th>
            </tr>
          </thead>
          <tbody>
            {r.reporters.origins.map(o => (
              <tr key={o.id}>
                <th scope="row">{sourceName(meta, 'origin', o.id)}</th><td className="num">{int(o.total)}</td>
                <td className="num">{int(o.blocked)} ({share(o.blocked, o.total)})</td><td className="num">{int(o.timed)}</td>
                <td className="num">{int(o.before)}</td><td className="num">{duration(o.median_hours)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="rank-foot derived-note report-notes">
        <p><b>How to read this.</b> A report is blocked when every version it names is on the block list, or the whole package is. Time to block runs from {anchorWords(f)} to
          the first block, and is measured only for reports published after their ecosystem’s list went live; a block that came first is counted as before the report, not as zero.</p>
        <p><b>What it cannot show.</b> The block list has history from May 2026 only, and what was imported in bulk carries the time of the import, not of a detection.
          Greyware has no public counterpart to compare with. The sources are those that contributed a report to the database: none of them is a vendor product’s block list.
          A row removed from the block list is noticed only from the next full load on.</p>
        {unserved.length > 0 && <p><b>Left out.</b> {unserved.map(u => `${int(u.n)} for ${u.ecosystem}`).join(', ')}: ecosystems the block list does not cover.</p>}
      </div>
    </>
  )
}

/**
 * A period on one page, to print or save as a PDF from the browser. It is composed of the dashboard's own
 * figures for the filters in view, so it cannot disagree with the dashboard.
 */
export function ReportPage({ f, update, meta }: { f: Filters; update: (p: Partial<Filters>) => void; meta: Meta }) {
  const { data, loading, error } = useGet<Report>('/api/v1/report', apiParams(f))
  useEffect(() => {
    document.title = `malviz summary ${f.from} to ${f.to}`
    return () => { document.title = 'malviz' }
  }, [f.from, f.to])
  return (
    <>
      <section className="hero report-head" aria-labelledby="report-h">
        <h2 id="report-h" tabIndex={-1}>Summary report</h2>
        <p className="lede">
          The figures of the dashboard for one period on one page. Set the period and the filters, then print it or save it as a PDF from the print dialog.{' '}
          <ExplainLink topic="limits">What this cannot show</ExplainLink>
        </p>
        <div className="report-form" role="group" aria-label="Report options">
          <button type="button" className="btn primary" disabled={!data} onClick={() => window.print()}>Print or save as PDF</button>
        </div>
      </section>
      <FilterBar f={f} update={update} meta={meta} show={{ cls: true, reports: true }} />
      <section className={`report-preview${loading ? ' loading' : ''}`} aria-label="Report" aria-busy={loading}>
        {error && <p className="error">Could not build the report: {error}</p>}
        {data && <Sheet r={data} f={f} meta={meta} />}
        {!data && !error && <p className="chart-sub">Building the report…</p>}
      </section>
    </>
  )
}
