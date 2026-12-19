import { useEffect } from 'react'
import { Meta, ReporterRow, Reporters, useGet } from '../api'
import { Filters, apiParams, sourceName, unitNoun } from '../filters'
import { Drill, useBrowse, useDrill } from '../browse'
import { statusSeries } from '../palette'
import { day, duration, int, monthLabel, share } from '../format'
import { ExplainLink } from '../explain'
import { FilterBar } from '../sections/FilterBar'
import { Section } from '../sections/Section'
import { BrowseSection } from '../sections/BrowseSection'
import { StatusLine } from '../sections/StatusLine'

/** Blocked, partly and not blocked as a thin three-part bar, with the blocked share beside it. */
function Coverage({ r }: { r: ReporterRow }) {
  if (r.total === 0) return <span className="more">–</span>
  const parts = [r.blocked, r.partial, r.open]
  return (
    <span className="open-share" title={`${int(r.blocked)} blocked, ${int(r.partial)} partly, ${int(r.open)} not blocked`}>
      <span className="meter" aria-hidden>
        {parts.map((n, i) => n > 0 && <i key={i} style={{ flex: `${n} 1 0`, background: statusSeries[i].color }} />)}
      </span>
      {share(r.blocked, r.total)}
    </span>
  )
}

const howLabel: Record<string, string> = { credit: 'Credited as finder', reference: 'Cited in the references' }

/** The columns every row of reporters shares: what the block list has for its reports, and how soon. */
function Outcome({ r, drill }: { r: ReporterRow; drill?: (status: string) => void }) {
  const count = (n: number, status: string) => (drill && n > 0 ? <button type="button" className="link" onClick={() => drill(status)}>{int(n)}</button> : int(n))
  return (
    <>
      <td className="num">{count(r.total, '')}</td>
      <td><Coverage r={r} /></td>
      <td className="num">{count(r.open + r.partial, 'unblocked')}</td>
      <td className="num" title="Blocked reports published after their ecosystem’s list went live">{int(r.timed)}</td>
      <td className="num">{r.timed > 0 ? <>{int(r.before)} <span className="more">({share(r.before, r.timed)})</span></> : <span className="more">–</span>}</td>
      <td className="num">{r.median_hours != null ? duration(r.median_hours) : <span className="more">–</span>}</td>
      <td className="num">{r.p90_hours != null ? duration(r.p90_hours) : <span className="more">–</span>}</td>
    </>
  )
}

const outcomeHead = (
  <>
    <th scope="col" className="num">Reports</th><th scope="col">Blocked</th><th scope="col" className="num">Not fully blocked</th>
    <th scope="col" className="num">Timed</th><th scope="col" className="num">Blocked before the report</th>
    <th scope="col" className="num">Median time to block</th><th scope="col" className="num">90th percentile</th>
  </>
)

function Origins({ f, meta, data, loading, onDrill }: { f: Filters; meta: Meta; data: Reporters | null; loading: boolean; onDrill: Drill }) {
  const rows = data?.origins ?? []
  return (
    <Section id="origins" title="By the source that reported" explain="reporters"
      lede={<>The {unitNoun(f, 2)} of {monthLabel(f.from)} to {monthLabel(f.to)} by each source that contributed them to the database, with what the block list has for them. A report several sources contributed counts under each.</>}>
      <div className={`table-wrap breakdown${loading ? ' loading' : ''}`}>
        <table className="data">
          <caption className="sr-only">Reports by contributing source</caption>
          <thead><tr><th scope="col">Source</th><th scope="col" className="num" title="Reports this source was the first to contribute">First to report</th>{outcomeHead}</tr></thead>
          <tbody>
            {rows.map(r => {
              const src = meta.sources.find(s => s.kind === 'origin' && s.id === r.id)
              return (
                <tr key={r.id}>
                  <td title={src?.notes || undefined}>{sourceName(meta, 'origin', r.id)}{src?.homepage && <> <a href={src.homepage} target="_blank" rel="noreferrer" className="more" aria-label={`${src.name} website`}>↗</a></>}</td>
                  <td className="num">{int(r.first ?? 0)}</td>
                  <Outcome r={r} drill={status => onDrill({ origin: r.id, status })} />
                </tr>
              )
            })}
            {rows.length === 0 && !loading && <tr><td colSpan={9} className="none">The database has no report in this range.</td></tr>}
            {rows.length === 0 && loading && <tr><td colSpan={9} className="none">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function Vendors({ meta, data, loading, onDrill }: { meta: Meta; data: Reporters | null; loading: boolean; onDrill: Drill }) {
  const rows = data?.vendors ?? []
  const configured = meta.sources.filter(s => s.kind === 'vendor')
  return (
    <Section id="vendors" title="Vendors the reports name" explain="reporters"
      lede="Reports that credit a vendor’s researchers as finder, or cite the vendor’s site. This is who found or wrote about a package. It is not what the vendor’s product blocks, and no figure here measures a product.">
      <div className={`table-wrap breakdown${loading ? ' loading' : ''}`}>
        <table className="data">
          <caption className="sr-only">Reports that name a vendor</caption>
          <thead><tr><th scope="col">Vendor</th><th scope="col">How it is named</th>{outcomeHead}</tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={`${r.id}|${r.how}`}>
                <td><button type="button" className="link" title={`List every report that names ${sourceName(meta, 'vendor', r.id)}, either way`} onClick={() => onDrill({ vendor: r.id })}>{sourceName(meta, 'vendor', r.id)}</button></td>
                <td>{howLabel[r.how ?? ''] ?? r.how}</td>
                <Outcome r={r} />
              </tr>
            ))}
            {rows.length === 0 && !loading && <tr><td colSpan={9} className="none">No report in this range names {configured.map(s => s.name).join(', ') || 'a configured vendor'}.</td></tr>}
            {rows.length === 0 && loading && <tr><td colSpan={9} className="none">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="rank-foot">
        malviz reads no vendor’s product data, so nothing here compares products. The vendors looked for, and the words and sites that count as naming them, are set
        in the configuration: {configured.map(s => s.name).join(', ')}.
      </p>
    </Section>
  )
}

function Lists({ meta, data, loading }: { meta: Meta; data: Reporters | null; loading: boolean }) {
  const rows = data?.lists ?? []
  const sources = meta.sources.filter(s => s.kind === 'public_list')
  return (
    <Section id="lists" title="Public lists" explain="public-lists"
      lede="Lists of malicious packages a vendor published itself, set against the database and the block list as they stand. They name packages without versions, and the date range does not apply.">
      <div className={`table-wrap breakdown${loading ? ' loading' : ''}`}>
        <table className="data">
          <caption className="sr-only">Public lists against the database and the block list</caption>
          <thead>
            <tr>
              <th scope="col">List</th><th scope="col">Ecosystem</th><th scope="col" className="num">Packages</th><th scope="col">Listed</th>
              <th scope="col" className="num" title="Packages a report of the database covers">In the MAL-ID database</th>
              <th scope="col" className="num" title="Packages with anything on the block list">On Chainguard’s list</th>
              <th scope="col" className="num">In both</th><th scope="col" className="num" title="On the public list, and neither reported nor blocked">In neither</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={`${r.id}|${r.ecosystem}`}>
                <td>{sourceName(meta, 'public_list', r.id)}</td>
                <td>{r.ecosystem}{!r.served && <span className="more"> · not covered by the block list</span>}</td>
                <td className="num">{int(r.packages)}</td>
                <td>{day(r.first_listed)} to {day(r.last_listed)}</td>
                <td className="num">{int(r.in_database)} <span className="more">({share(r.in_database, r.packages)})</span></td>
                <td className="num">{r.served ? <>{int(r.on_list)} <span className="more">({share(r.on_list, r.packages)})</span></> : <span className="more">–</span>}</td>
                <td className="num">{int(r.both)}</td>
                <td className="num">{int(r.packages - r.in_database - r.on_list + r.both)}</td>
              </tr>
            ))}
            {rows.length === 0 && !loading && <tr><td colSpan={8} className="none">No public list is loaded. Run <code>ingest public</code>.</td></tr>}
            {rows.length === 0 && loading && <tr><td colSpan={8} className="none">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
      {sources.map(s => (
        <p key={s.id} className="rank-foot">
          <b>{s.name}.</b> {s.notes}{typeof s.rules.frozen === 'string' && s.rules.frozen && <> Its last entry is from {day(s.rules.frozen)}, before any ecosystem’s block list went live, so there is no time to compare: only whether a package it names is reported and blocked today.</>}
        </p>
      ))}
    </Section>
  )
}

/**
 * The database by who reported: each contributing source, the vendors the reports name, and the lists vendors
 * published themselves. Everything here is public attribution. None of it is a vendor product's block list.
 */
export function ReportersPage({ f, update, meta }: { f: Filters; update: (p: Partial<Filters>) => void; meta: Meta }) {
  const { b, set, replace } = useBrowse('reports')
  const drill = useDrill(replace)
  const { data, loading, error } = useGet<Reporters>('/api/v1/reporters', apiParams(f))
  useEffect(() => {
    document.title = 'Reporters and vendors · malviz'
    return () => { document.title = 'malviz' }
  }, [])
  return (
    <>
      <header className="distro-head" style={{ ['--c' as string]: 'var(--s7)' }}>
        <h2><i />Reporters and vendors</h2>
        <p>
          Who contributes reports to the MAL-ID database, which vendors those reports name, and how the block list does on each group.
          It shows who reported and who is named, from public records only. <ExplainLink topic="limits">What this cannot show</ExplainLink>
        </p>
      </header>
      <FilterBar f={f} update={update} meta={meta} show={{ reports: true }} />
      {error && <p className="error">Could not load the reporters: {error}</p>}
      <Origins f={f} meta={meta} data={data} loading={loading} onDrill={drill} />
      <Vendors meta={meta} data={data} loading={loading} onDrill={drill} />
      <Lists meta={meta} data={data} loading={loading} />
      <BrowseSection f={f} meta={meta} b={b} set={set} replace={replace} kind="reports" />
      <StatusLine />
    </>
  )
}
