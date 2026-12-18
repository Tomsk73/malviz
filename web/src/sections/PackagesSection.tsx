import { Fragment, useEffect, useState } from 'react'
import { Meta, PackageRow, Page, useGet } from '../api'
import { Filters, apiParams } from '../filters'
import { classLabel } from '../palette'
import { date, int } from '../format'
import { Section } from './Section'
import { PackageDetailRow } from './Cards'

type SortKey = 'last_blocked' | 'first_blocked' | 'versions' | 'name'
const PAGE = 25
// The direction each column sorts in. The API fixes it, so a column is either sorted this way or not at all.
const dirOf: Record<SortKey, 'asc' | 'desc'> = { last_blocked: 'desc', first_blocked: 'asc', versions: 'desc', name: 'asc' }

/** The list by package: how much of each is blocked, since when, and whether the database has it. */
export function PackagesSection({ f, meta }: { f: Filters; meta: Meta }) {
  const [sort, setSort] = useState<SortKey>('last_blocked')
  const [database, setDatabase] = useState('')
  const [page, setPage] = useState(0)
  const [q, setQ] = useState('')
  const [draft, setDraft] = useState('')
  const [openKey, setOpenKey] = useState<string | null>(null)
  const base = apiParams(f)
  const scope = JSON.stringify([base.ecosystem, base.class, sort, database, q])
  // Any change of selection or order starts again from the first page.
  useEffect(() => setPage(0), [scope])
  useEffect(() => { const t = window.setTimeout(() => setQ(draft.trim()), 350); return () => window.clearTimeout(t) }, [draft])

  const { data, loading, error } = useGet<Page<PackageRow>>('/api/v1/breakdown', {
    ...base, sort, database: database || undefined, q: q || undefined, limit: String(PAGE), page: String(page + 1),
  })
  const rows = error ? [] : data?.rows ?? []
  const total = error ? 0 : data?.total ?? 0
  const first = page * PAGE + 1
  const last = Math.min(total, page * PAGE + rows.length)
  const cols: { key: string; label: string; sort?: SortKey; num?: boolean; title?: string }[] = [
    { key: 'eco', label: 'Ecosystem' }, { key: 'name', label: 'Package', sort: 'name' },
    { key: 'versions', label: 'Versions blocked', sort: 'versions', num: true },
    { key: 'whole', label: 'Whole package' }, { key: 'class', label: 'Counted as' },
    { key: 'by', label: 'Flagged by', title: 'Where the package’s entries came from: Chainguard’s own verdicts, imports from the database, registry takedowns' },
    { key: 'db', label: 'MAL-ID database' },
    { key: 'first', label: 'First blocked', sort: 'first_blocked' }, { key: 'last', label: 'Latest block', sort: 'last_blocked' },
  ]

  return (
    <Section id="packages" title="By package" explain="list"
      lede={<>Each package with anything on the list{f.cls === 'all' ? '' : ` counted as ${classLabel[f.cls].toLowerCase()}`}, whatever the date range. Select a package to see its reports and its blocks in order of time.</>}
      tools={
        <>
          <label>
            <span className="sr-only">In the MAL-ID database</span>
            <select className="select" value={database} onChange={e => setDatabase(e.target.value)}>
              <option value="">In the database or not</option>
              <option value="listed">In the database</option>
              <option value="beyond">Not in the database</option>
            </select>
          </label>
          <label><span className="sr-only">Find a package</span>
            <input type="search" className="input" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Find a package" />
          </label>
        </>
      }>
      {error && <p className="error">Could not load the packages: {error}</p>}
      <div className={`table-wrap breakdown${loading ? ' loading' : ''}`}>
        <table className="data">
          <caption className="sr-only">The block list by package</caption>
          <thead>
            <tr>
              {cols.map(c => (
                <th key={c.key} scope="col" className={c.num ? 'num' : ''} title={c.title}
                  aria-sort={c.sort ? (sort === c.sort ? (dirOf[c.sort] === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}>
                  {c.sort
                    ? <button type="button" className="th-sort" onClick={() => setSort(c.sort!)} title={`Sort by ${c.label.toLowerCase()}`}>{c.label}<span aria-hidden>{sort === c.sort ? (dirOf[c.sort] === 'asc' ? '▲' : '▼') : ''}</span></button>
                    : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const k = `${r.ecosystem}|${r.name}`
              const expanded = openKey === k
              const by = [r.own && 'Chainguard', r.reference && 'database import', r.takedown && 'takedown'].filter(Boolean).join(', ')
              return (
                <Fragment key={k}>
                  <tr className={expanded ? 'expanded' : undefined}>
                    <td>{r.ecosystem}</td>
                    <td><button type="button" className="link" aria-expanded={expanded} onClick={() => setOpenKey(expanded ? null : k)} title="Show everything known about this package"><span className="clip">{r.name}</span></button></td>
                    <td className="num">{int(r.versions)}</td>
                    <td>{r.whole_package ? 'yes' : <span className="more">–</span>}</td>
                    <td>{classLabel[r.class] ?? r.class}</td>
                    <td>{by || <span className="more">–</span>}</td>
                    <td>{r.in_database ? 'reported' : <span className="more">not reported</span>}</td>
                    <td>{date(r.first_blocked)}</td><td>{date(r.last_blocked)}</td>
                  </tr>
                  {expanded && <tr className="detail-row"><td colSpan={cols.length}><PackageDetailRow ecosystem={r.ecosystem} name={r.name} meta={meta} /></td></tr>}
                </Fragment>
              )
            })}
            {rows.length === 0 && !loading && !error && <tr><td colSpan={cols.length} className="none">{q ? `No package on the list matches “${q}”.` : 'The block list holds nothing for this selection.'}</td></tr>}
            {rows.length === 0 && loading && <tr><td colSpan={cols.length} className="none">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <span>{total > 0 ? `${int(first)} to ${int(last)} of ${int(total)} ${total === 1 ? 'package' : 'packages'}` : ''}</span>
        <span className="spacer" />
        {total > PAGE && (
          <>
            <button type="button" className="btn" disabled={page === 0 || loading} onClick={() => setPage(page - 1)}>Previous</button>
            <button type="button" className="btn" disabled={last >= total || loading} onClick={() => setPage(page + 1)}>Next</button>
          </>
        )}
      </div>
    </Section>
  )
}
