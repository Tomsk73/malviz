import { Fragment, useState } from 'react'
import { CoverageSummary, Meta, Page, ReportRecord, useGet } from '../api'
import { Filters, anchorLabel, anchorWords, apiParams, unitNoun } from '../filters'
import { CHAINGUARD, Drill } from '../browse'
import { kindShort } from '../palette'
import { dateTime, duration, durationParts, int, monthLabel } from '../format'
import { ExplainLink } from '../explain'
import { Section } from './Section'
import { MalDetailRow } from './Cards'
import { ReportedBy, StatusMark, lagText, untimedTitle } from './marks'

/** How many of the latest the section lists before it is asked for all of them, and the most it lists at all. */
const FIRST = 10
const MOST = 200

/**
 * The reports of the MAL-ID database that credit Chainguard: how many there are, how many Chainguard was already
 * blocking when the report came, and each one in detail. A row opens the report in full.
 */
export function CreditedSection({ f, meta, onDrill }: { f: Filters; meta: Meta; onDrill: Drill }) {
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const params = { ...apiParams(f), credit: CHAINGUARD }
  const summary = useGet<CoverageSummary>('/api/v1/coverage/summary', params)
  const list = useGet<Page<ReportRecord>>('/api/v1/records', { ...params, kind: 'reports', limit: String(all ? MOST : FIRST) })
  const s = summary.data?.summary
  const rows = list.error ? [] : list.data?.rows ?? []
  const total = list.data?.total ?? s?.total ?? 0
  const loading = summary.loading || list.loading
  const error = summary.error ?? list.error
  const byReport = f.unit === 'report'
  const dated = f.anchor === 'published' ? 'published' : 'entered in the database'
  const range = `${monthLabel(f.from)} to ${monthLabel(f.to)}`
  const [lead, leadUnit] = durationParts(s?.median_lead_hours)
  const after = s ? s.timed - s.before : 0
  const cols = 8
  const listAll = () => onDrill({ kind: 'reports', credit: CHAINGUARD })

  return (
    <Section id="credited" title="MAL-IDs reported by Chainguard" explain="credited"
      lede={<>Reports in the MAL-ID database that credit Chainguard, {dated} {range}: what each one covers, when the block list first had it, and how that compares with the date of the report.</>}>
      {error && <p className="error">Could not load the reports that credit Chainguard: {error}</p>}
      <div className="tiles" style={loading ? { opacity: 0.55 } : undefined}>
        <div className="tile">
          <p className="t-label">{byReport ? 'MAL-IDs' : 'Reported versions'} that credit Chainguard</p>
          <p className="t-value">{s ? int(s.total) : '–'}</p>
          <p className="t-note">
            {s && (s.total > 0
              ? <>
                  <button type="button" className="link" onClick={listAll}>{int(s.total)}</button> {unitNoun(f, s.total)} {dated} in the period{f.ecosystem ? `, ${f.ecosystem}` : ''}:{' '}
                  {int(s.blocked)} blocked{s.partial > 0 && <>, {int(s.partial)} partly blocked</>}{s.open > 0 && <>, {int(s.open)} not blocked</>}.
                </>
              : <>No report {dated} in the period{f.ecosystem ? ` for ${f.ecosystem}` : ''} credits Chainguard.</>)}
          </p>
        </div>
        <div className="tile">
          <p className="t-label">Already blocked when the report came</p>
          <p className="t-value">{s ? int(s.before) : '–'}{s && <small> of {int(s.timed)}</small>}</p>
          <p className="t-note">
            {s && <>
              Of the {int(s.timed)} whose block can be timed, the ones on the block list before {anchorWords(f)}.
              {after > 0 && <> The other {int(after)} followed the report in a median of {duration(s.median_hours)}.</>}
              {s.total > s.timed && <> {int(s.total - s.timed)} cannot be timed.</>}
            </>}
          </p>
        </div>
        <div className="tile">
          <p className="t-label">Median head start over the report</p>
          <p className="t-value">{lead}{leadUnit && <small> {leadUnit}</small>}</p>
          <p className="t-note">
            {s && (s.before > 0
              ? <>From the first block to {anchorWords(f)}, for the {int(s.before)} blocked first.</>
              : <>None of them was blocked before the report.</>)}
          </p>
        </div>
      </div>

      {total > 0 && (
        <>
          <p className="browse-summary" style={{ marginTop: 18 }}>
            {rows.length < total
              ? <>The {int(rows.length)} latest of {int(total)}. </>
              : <>{total === 1 ? 'The one' : `All ${int(total)}`}, latest first. </>}
            Select a MAL-ID to see the report in full.
            {!all && total > FIRST && <> <button type="button" className="link" onClick={() => setAll(true)}>Show {total > MOST ? `the latest ${int(MOST)}` : `all ${int(total)}`}</button></>}
            {all && total > FIRST && <> <button type="button" className="link" onClick={() => setAll(false)}>Show the latest {int(FIRST)}</button></>}
            {all && total > MOST && <> · <button type="button" className="link" onClick={listAll}>List every one</button></>}
          </p>
          <div className={`table-wrap listing${list.loading ? ' loading' : ''}`}>
            <table className="data">
              <caption className="sr-only">Reports that credit Chainguard, latest first, with what the block list has for each</caption>
              <thead>
                <tr>
                  <th scope="col">Report</th><th scope="col">Ecosystem</th><th scope="col">Package</th><th scope="col">{byReport ? 'Covers' : 'Version'}</th>
                  <th scope="col">Block list</th><th scope="col">First blocked</th><th scope="col">{anchorLabel(f)}</th>
                  <th scope="col" className="num" title="From the report to the first block. “Before” when the block came first.">Time to block</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const k = [r.mal_id, r.ecosystem, r.name, r.version].join('|')
                  const expanded = open === k
                  return (
                    <Fragment key={k}>
                      <tr className={`with-sub${expanded ? ' expanded' : ''}`}>
                        <td><button type="button" className="link" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : k)} title="Show this report in full">{r.mal_id}</button></td>
                        <td>{r.ecosystem}</td>
                        <td><span className="clip" title={r.name}>{r.name}</span></td>
                        <td>
                          {r.all_versions ? 'all versions'
                            : byReport ? <span title="Versions the report names, and how many of them are on the list">{int(r.versions_blocked ?? 0)} of {int(r.versions ?? 0)} blocked</span>
                              : <span className="clip" title={r.version}>{r.version}</span>}
                        </td>
                        <td><StatusMark status={r.status} /></td>
                        <td>
                          {r.blocked_at ? dateTime(r.blocked_at) : <span className="more">–</span>}
                          {r.first_kind && r.first_kind !== 'own' && <span className="more" title="What put it on the block list first"> · {kindShort[r.first_kind] ?? r.first_kind}</span>}
                        </td>
                        <td>{dateTime(f.anchor === 'published' ? r.published : r.imported)}</td>
                        <td className="num" title={r.status === 'blocked' && !r.timed ? untimedTitle : undefined}>
                          {r.status === 'blocked' && !r.timed ? <span className="more">not timed</span> : lagText(r.lag_hours, r.timed)}
                        </td>
                      </tr>
                      <tr className={`sub-row${expanded ? ' expanded' : ''}`}>
                        <td colSpan={cols}>
                          <div className="sub">
                            <span><b>Also reported by</b> <ReportedBy meta={meta} first={r.first_origin} origins={r.origins} credits={r.credits} vendors={r.vendors} credited={r.credited} except="Chainguard" none="no one else" /></span>
                            <span><b>Chainguard’s verdict</b> {r.own_signals.length > 0 ? r.own_signals.join(', ') : <span className="more">none of its own on the block list</span>}</span>
                          </div>
                        </td>
                      </tr>
                      {expanded && <tr className="detail-row"><td colSpan={cols}><MalDetailRow id={r.mal_id} meta={meta} /></td></tr>}
                    </Fragment>
                  )
                })}
                {rows.length === 0 && list.loading && <tr><td colSpan={cols} className="none">Loading…</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="rank-foot">
        A report is counted here when Chainguard is among the names it credits, alone or beside others.
        {f.anchor === 'imported' && <> A report that reached the database with no source recorded has no entry date, so it is not placed in a period here; “By publication date” shows it.</>}
        {' '}<ExplainLink topic="credited" />
      </p>
    </Section>
  )
}
