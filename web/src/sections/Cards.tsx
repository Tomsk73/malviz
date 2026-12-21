import { BlockRow, MalDetail, Meta, PackageDetail, useGet } from '../api'
import { sourceName } from '../filters'
import { classLabel, kindShort } from '../palette'
import { date, dateTime, day, int } from '../format'
import { ReportedBy, StatusMark, isContact, lagText, reportedByTitle, untimedTitle } from './marks'

const capped = { maxHeight: 340, overflowY: 'auto' as const }

/** Where the database's own page for a report is. */
const osvPage = (id: string) => `https://osv.dev/vulnerability/${encodeURIComponent(id)}`

/** The rows of the block list for a report or a package: one per source that flagged a version or the whole package. */
function BlockRows({ rows, meta, withPackage }: { rows: BlockRow[]; meta: Meta; withPackage?: boolean }) {
  return (
    <div className="table-wrap" style={capped}>
      <table className="data">
        <caption className="sr-only">Rows of the block list</caption>
        <thead>
          <tr>
            {withPackage && <th scope="col">Package</th>}
            <th scope="col">Version</th><th scope="col">Blocked</th><th scope="col">Source</th><th scope="col">Counted as</th>
            <th scope="col">Names report</th><th scope="col">Signals</th><th scope="col">On the list</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} style={r.removed_at ? { color: 'var(--ink-3)' } : undefined}>
              {withPackage && <td>{r.ecosystem ? `${r.ecosystem} · ` : ''}{r.name}</td>}
              <td>{r.package_wide ? <span className="more">whole package</span> : r.version}</td>
              <td>{dateTime(r.blocked_at)}</td>
              <td title={kindShort[r.kind]}>{sourceName(meta, 'block_source', r.source)}</td>
              <td>{classLabel[r.class] ?? r.class}</td>
              <td>{r.ref_id || <span className="more">–</span>}</td>
              <td><span className="clip" title={r.signals.join(', ')}>{r.signals.join(', ') || <span className="more">–</span>}</span></td>
              <td>{r.removed_at ? `removed ${date(r.removed_at)}` : 'yes'}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={withPackage ? 8 : 7} className="none">The block list has no row for this.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

/** One report of the database: who reported it and when, the packages it covers, and what the block list has for each. */
export function MalCard({ detail, meta, embedded }: { detail: MalDetail; meta: Meta; embedded?: boolean }) {
  const r = detail.report
  // The sources in the order they contributed, each with the time it did; then the vendors the report names.
  const sources = [...new Set(detail.origins.map(o => o.source))]
  const contributed = (source: string) => { const at = detail.origins.find(o => o.source === source)?.imported; return at ? dateTime(at) : null }
  const vendors = [...new Set(detail.mentions.map(m => m.vendor))]
  const credited = detail.mentions.filter(m => m.how === 'credit').map(m => m.vendor)
  // The credits list names and how to reach them together. The names go with who reported; the rest are contacts.
  const contacts = r.credits.filter(isContact)
  const anyone = sources.length > 0 || vendors.length > 0 || contacts.length < r.credits.length
  return (
    <div className={`cve-card${embedded ? ' embedded' : ''}`}>
      <h3>{r.id} {r.withdrawn && <span className="sev">Withdrawn {date(r.withdrawn)}</span>}</h3>
      <div className="meta">
        <span>Published {dateTime(r.published)}</span>
        {r.imported && <span>In the database {dateTime(r.imported)}</span>}
        <span>{anyone && 'Reported by '}<ReportedBy meta={meta} first={sources[0] ?? ''} origins={sources} credits={r.credits} vendors={vendors} credited={credited} when={contributed} /></span>
        {contacts.length > 0 && <span>Contact {contacts.join(', ')}</span>}
        {r.aliases.length > 0 && <span>Also {r.aliases.join(', ')}</span>}
        <span><a href={osvPage(r.id)} target="_blank" rel="noreferrer">Open at osv.dev</a></span>
      </div>
      {r.summary && <p><b>{r.summary}</b></p>}
      <div className="table-wrap" style={embedded ? capped : undefined}>
        <table className="data">
          <caption className="sr-only">Packages this report covers</caption>
          <thead>
            <tr>
              <th scope="col">Ecosystem</th><th scope="col">Package</th><th scope="col">Covers</th><th scope="col">Block list</th>
              <th scope="col">First blocked</th><th scope="col">By</th><th scope="col" className="num">Time to block</th>
            </tr>
          </thead>
          <tbody>
            {detail.packages.map((p, i) => (
              <tr key={i}>
                <td>{p.ecosystem}</td><td>{p.name}</td>
                <td>{p.all_versions ? 'all versions' : p.versions != null ? `${int(p.versions)} ${p.versions === 1 ? 'version' : 'versions'}, ${int(p.versions_blocked ?? 0)} blocked` : 'named versions'}</td>
                <td><StatusMark status={p.status} /></td>
                <td>{p.blocked_at ? dateTime(p.blocked_at) : <span className="more">–</span>}</td>
                <td>{p.first_kind ? kindShort[p.first_kind] ?? p.first_kind : <span className="more">–</span>}</td>
                <td className="num" title={p.status === 'blocked' && !p.timed ? untimedTitle : undefined}>{lagText(p.lag_hours, p.timed)}</td>
              </tr>
            ))}
            {detail.packages.length === 0 && <tr><td colSpan={7} className="none">This report names no package.</td></tr>}
          </tbody>
        </table>
      </div>
      <p style={{ margin: '14px 0 8px' }}><b>Rows of the block list for these packages</b></p>
      <BlockRows rows={detail.blocks} meta={meta} withPackage={detail.packages.length > 1} />
    </div>
  )
}

interface Event { at: string; what: string; detail: string; dayOnly?: boolean }

/** Everything dated that is known about a package, oldest first. */
function timeline(d: PackageDetail, meta: Meta): Event[] {
  const out: Event[] = []
  for (const r of d.reports) {
    const by = r.first_origin ? ` by ${sourceName(meta, 'origin', r.first_origin)}` : ''
    if (r.published) out.push({ at: r.published, what: 'Reported', detail: `${r.mal_id}${by}, ${r.all_versions ? 'all versions' : 'named versions'}` })
    if (r.imported) out.push({ at: r.imported, what: 'Report entered the database', detail: r.mal_id })
    if (r.withdrawn) out.push({ at: r.withdrawn, what: 'Report withdrawn', detail: r.mal_id })
  }
  for (const b of d.blocks) {
    const what = b.package_wide ? 'whole package' : b.version
    if (b.blocked_at) out.push({ at: b.blocked_at, what: 'Blocked', detail: `${what}, by ${sourceName(meta, 'block_source', b.source)}${b.ref_id ? ` (${b.ref_id})` : ''}` })
    if (b.removed_at) out.push({ at: b.removed_at, what: 'Left the block list', detail: `${what}, ${sourceName(meta, 'block_source', b.source)}` })
  }
  for (const l of d.lists) if (l.listed_on) out.push({ at: `${l.listed_on}T00:00:00Z`, what: 'Listed publicly', detail: sourceName(meta, 'public_list', l.list), dayOnly: true })
  return out.sort((a, b) => a.at.localeCompare(b.at))
}

const SHOWN = 200

/** One package: the reports that cover it, what the block list has and had for it, and the order it all happened in. */
export function PackageCard({ detail, meta, embedded }: { detail: PackageDetail; meta: Meta; embedded?: boolean }) {
  const events = timeline(detail, meta)
  const eco = detail.ecosystem_state
  const live = detail.blocks.filter(b => !b.removed_at)
  return (
    <div className={`cve-card${embedded ? ' embedded' : ''}`}>
      <h3>{detail.name} <span className="sev">{detail.ecosystem}</span></h3>
      <div className="meta">
        <span>{int(detail.reports.length)} {detail.reports.length === 1 ? 'report' : 'reports'} in the database</span>
        <span>{int(live.length)} {live.length === 1 ? 'row' : 'rows'} on the block list{live.some(b => b.package_wide) && ', one of them for the whole package'}</span>
        {eco.served === false && <span>The block list does not cover {detail.ecosystem}</span>}
        {eco.live_from && <span title="Time to block is measured for reports published from this day on">List live from {date(eco.live_from)}</span>}
        {detail.lists.map(l => <span key={l.list}>On {sourceName(meta, 'public_list', l.list)}{l.listed_on && ` since ${day(l.listed_on)}`}</span>)}
      </div>
      {detail.reports.length > 0 && (
        <div className="table-wrap" style={capped}>
          <table className="data">
            <caption className="sr-only">Reports that cover this package</caption>
            <thead>
              <tr>
                <th scope="col">Report</th><th scope="col">Published</th><th scope="col">In the database</th><th scope="col">Covers</th>
                <th scope="col">Block list</th><th scope="col">First blocked</th><th scope="col" className="num">Time to block</th><th scope="col" title={reportedByTitle}>Reported by</th>
              </tr>
            </thead>
            <tbody>
              {detail.reports.map(r => (
                <tr key={r.mal_id} style={r.withdrawn ? { color: 'var(--ink-3)' } : undefined}>
                  <td><a href={osvPage(r.mal_id)} target="_blank" rel="noreferrer">{r.mal_id}</a>{r.withdrawn && <span className="more"> · withdrawn</span>}</td>
                  <td>{dateTime(r.published)}</td><td>{dateTime(r.imported)}</td>
                  <td>{r.all_versions ? 'all versions' : r.versions != null ? `${int(r.versions)} ${r.versions === 1 ? 'version' : 'versions'}, ${int(r.versions_blocked ?? 0)} blocked` : 'named versions'}</td>
                  <td><StatusMark status={r.status} /></td>
                  <td>{r.blocked_at ? dateTime(r.blocked_at) : <span className="more">–</span>}</td>
                  <td className="num" title={r.status === 'blocked' && !r.timed ? untimedTitle : undefined}>{lagText(r.lag_hours, r.timed)}</td>
                  <td><ReportedBy meta={meta} first={r.first_origin} origins={r.origins} credits={r.credits} vendors={r.vendors} credited={r.credited} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p style={{ margin: '14px 0 8px' }}><b>In order of time</b>{events.length > SHOWN && <span className="more"> · the first {SHOWN} of {int(events.length)} events</span>}</p>
      <div className="table-wrap" style={capped}>
        <table className="data">
          <caption className="sr-only">Everything dated that is known about this package, oldest first</caption>
          <thead><tr><th scope="col">When</th><th scope="col">What</th><th scope="col">Detail</th></tr></thead>
          <tbody>
            {events.slice(0, SHOWN).map((e, i) => (
              <tr key={i}><td>{e.dayOnly ? day(e.at.slice(0, 10)) : dateTime(e.at)}</td><td>{e.what}</td><td>{e.detail}</td></tr>
            ))}
            {events.length === 0 && <tr><td colSpan={3} className="none">Nothing dated is known about this package.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** A report in full, loaded when a row of a table is opened. */
export function MalDetailRow({ id, meta }: { id: string; meta: Meta }) {
  const { data, error } = useGet<MalDetail>(`/api/v1/mal/${encodeURIComponent(id)}`, {})
  if (error) return <p className="error">Could not load {id}: {error}</p>
  if (!data) return <p className="chart-sub">Loading {id}…</p>
  return <MalCard detail={data} meta={meta} embedded />
}

/** A package in full, loaded when a row of a table is opened. */
export function PackageDetailRow({ ecosystem, name, meta }: { ecosystem: string; name: string; meta: Meta }) {
  const { data, error } = useGet<PackageDetail>('/api/v1/package', { ecosystem, name })
  if (error) return <p className="error">Could not load {name}: {error}</p>
  if (!data) return <p className="chart-sub">Loading {name}…</p>
  return <PackageCard detail={data} meta={meta} embedded />
}
