import { ReactNode, useEffect } from 'react'
import { Meta, Report, useGet } from '../api'
import { Filters, anchorLabel, anchorWords, apiParams, sourceName, unitNoun } from '../filters'
import { aheadColor, classLabel } from '../palette'
import { dateTime, duration, int, monthLabel, share } from '../format'
import { ExplainLink } from '../explain'
import { FilterBar } from '../sections/FilterBar'

interface Measure { label: string; value: ReactNode; note?: string }

/** The measures of a period, in the order the dashboard sets them out. Each is the figure the dashboard shows. */
function measures(r: Report, f: Filters): { group: string; rows: Measure[] }[] {
  const c = r.coverage.summary
  const lead = r.lead.summary
  const cr = r.credited.summary
  const a = r.beyond.summary
  const list = r.blocks.summary
  const open = r.unblocked.summary
  const ahead = a.none + a.later
  const none = list.entries - list.in_database - list.on_withdrawn
  const units = unitNoun(f, 2)
  const cls = f.cls === 'all' ? '' : `, ${classLabel[f.cls].toLowerCase()}`
  return [
    {
      group: `Added to the block list in the period${cls}`,
      rows: [
        { label: 'Versions and whole packages added', value: int(a.added) },
        { label: 'Blocked before the database had any report', value: <>{int(ahead)} ({share(ahead, a.added)})</>, note: `${int(a.none_own + a.later_own)} of them by Chainguard’s own verdict` },
        { label: 'Still no MAL-ID', value: <>{int(a.none)} ({share(a.none, a.added)})</>, note: `Across ${int(a.none_packages)} packages` },
        { label: 'MAL-ID assigned after the block', value: <>{int(a.later)} ({share(a.later, a.added)})</>, note: `Across ${int(a.later_packages)} packages` },
        { label: 'Median wait for the MAL-ID', value: duration(a.median_hours), note: `From the block to ${anchorWords(f)}` },
        { label: '90th percentile of the wait', value: duration(a.p90_hours) },
        { label: 'The database’s report was there first', value: <>{int(a.already)} ({share(a.already, a.added)})</> },
        ...(a.withdrawn > 0 ? [{ label: 'Only a report since withdrawn', value: int(a.withdrawn) }] : []),
      ],
    },
    {
      group: `MAL-IDs reported by Chainguard, ${units} of the period`,
      rows: [
        { label: `${units[0].toUpperCase()}${units.slice(1)} that credit Chainguard`, value: int(cr.total), note: `${int(cr.blocked)} blocked, ${int(cr.partial)} partly, ${int(cr.open)} not blocked` },
        { label: 'On the block list before the report', value: <>{int(cr.before)} of {int(cr.timed)}</>, note: 'Of the ones whose block can be timed' },
        { label: 'Median head start of those', value: duration(cr.median_lead_hours), note: `From the first block to ${anchorWords(f)}` },
      ],
    },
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
      group: 'When the report comes first: time to block',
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
      group: `The block list as it stands${cls}`,
      rows: [
        { label: 'Versions and whole packages on the list', value: int(list.entries), note: `${int(list.versions)} versions, ${int(list.whole_packages)} whole packages` },
        { label: 'With a verdict of Chainguard’s own', value: <>{int(list.own)} ({share(list.own, list.entries)})</> },
        { label: 'With no MAL-ID', value: <>{int(none)} ({share(none, list.entries)})</> },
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
  const a = r.beyond.summary
  const months = r.coverage_monthly.rows
  const lag = Object.fromEntries(r.lag_monthly.rows.map(m => [m.month, m]))
  const unserved = r.coverage.unserved
  const scope = [
    `${monthLabel(f.from)} to ${monthLabel(f.to)}`,
    f.ecosystem || 'every ecosystem the block list covers',
    f.cls === 'all' ? 'blocks of every class' : `${classLabel[f.cls].toLowerCase()} blocks`,
    f.unit === 'report' ? 'reports counted once each' : 'reports counted by version',
    `a report dated by ${f.anchor === 'published' ? 'its publication' : 'its arrival in the database'}`,
    ...(f.origin ? [`reports from ${sourceName(meta, 'origin', f.origin)}`] : []),
  ]
  return (
    <>
      <p className="report-kicker">Chainguard Libraries</p>
      <h3>What Chainguard Libraries blocks before it has a MAL-ID</h3>
      <p className="report-sub">{scope.join(' · ')}. Generated {dateTime(r.generated_at)}.</p>
      <p className="report-label">Headlines</p>
      <div className="tiles">
        <div className="tile" style={{ ['--c' as string]: aheadColor.none }}>
          <p className="t-value">{int(a.none)}</p>
          <p className="t-label">blocked, and still no MAL-ID</p>
          <p className="t-note">Versions and whole packages across {int(a.none_packages)} packages</p>
        </div>
        <div className="tile" style={{ ['--c' as string]: aheadColor.later }}>
          <p className="t-value">{duration(a.median_hours)}</p>
          <p className="t-label">median head start over the MAL-ID</p>
          <p className="t-note">For {int(a.later)} given a MAL-ID after the block; one in ten waited more than {duration(a.p90_hours)}</p>
        </div>
        <div className="tile" style={{ ['--c' as string]: 'var(--s1)' }}>
          <p className="t-value">{share(c.blocked, c.total)}</p>
          <p className="t-label">of {int(c.total)} {unitNoun(f, c.total)} blocked</p>
          <p className="t-note">{int(c.partial)} more partly, {int(c.open)} not blocked</p>
        </div>
        <div className="tile" style={{ ['--c' as string]: 'var(--s1)' }}>
          <p className="t-value">{duration(c.median_hours)}</p>
          <p className="t-label">median time to block</p>
          <p className="t-note">When the report came first: {int(c.timed - c.before)} {unitNoun(f, c.timed - c.before)}; 90% within {duration(c.p90_hours)}</p>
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

      <p className="report-label">Blocked before any MAL-ID existed, by the month of the block</p>
      <div className="table-wrap">
        <table className="data report-table plain">
          <caption className="sr-only">What was added to the block list, by month and by what the database had for it</caption>
          <thead>
            <tr>
              <th scope="col">Blocked</th><th scope="col" className="num">Added</th>
              <th scope="col" className="num">Still no MAL-ID</th><th scope="col" className="num">MAL-ID after the block</th>
              <th scope="col" className="num">Median wait</th><th scope="col" className="num">90th percentile</th>
              <th scope="col" className="num">Report was there first</th>
            </tr>
          </thead>
          <tbody>
            {r.beyond.rows.map(m => (
              <tr key={m.month}>
                <th scope="row">{monthLabel(m.month)}</th><td className="num">{int(m.added)}</td>
                <td className="num">{int(m.none)} ({share(m.none, m.added)})</td><td className="num">{int(m.later)}</td>
                <td className="num">{duration(m.median_hours)}</td><td className="num">{duration(m.p90_hours)}</td>
                <td className="num">{int(m.already)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="report-label">The database’s reports, by month</p>
      <div className="table-wrap">
        <table className="data report-table plain">
          <caption className="sr-only">The reports of the period by month</caption>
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
        <p><b>How to read this.</b> An entry of the block list is one version of a package, or a whole package. It has no MAL-ID when the MAL-ID database, the public record of
          malicious packages kept by the OpenSSF, holds no report that covers it. The wait for a MAL-ID runs from Chainguard’s first block to {anchorWords(f)}, and an entry
          the list took from the database itself is never counted as blocked first. A report is reported by Chainguard when Chainguard is among the names it credits.
          A report is blocked when every version it names is on the block list, or the whole package is.
          Time to block is measured only for reports published after their ecosystem’s list went live.</p>
        <p><b>What it cannot show.</b> No MAL-ID does not mean unknown to everyone: the comparison is with the one public database, not with any vendor’s product.
          The wait is known only where a MAL-ID has come, so the median leaves out the entries still waiting. The block list has history from late April 2026 only, and what
          was imported in bulk carries the time of the import, not of a detection. Greyware has no public counterpart to compare with.</p>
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
    const was = document.title
    document.title = `Chainguard Libraries malware blocking ${f.from} to ${f.to}`
    return () => { document.title = was }
  }, [f.from, f.to])
  return (
    <>
      <section className="hero report-head" aria-labelledby="report-h">
        <h2 id="report-h" tabIndex={-1}>Summary report</h2>
        <p className="lede">
          The figures for one period on one page: what was blocked with no MAL-ID, how long a MAL-ID took to follow, and how the database’s own reports are covered.
          Set the period and the filters, then print it or save it as a PDF from the print dialog.{' '}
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
