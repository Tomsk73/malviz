import { Fragment, InputHTMLAttributes, ReactNode, useEffect, useRef, useState } from 'react'
import { BlockRecord, BlockRow, Meta, Page, ReportRecord, useGet } from '../api'
import { Filters, anchorLabel, apiParams, sourceName } from '../filters'
import { Browse, CHAINGUARD, isDefaultBrowse } from '../browse'
import { classLabel, classes, kindLabel, kindShort, kindWords, kinds, statusLabel } from '../palette'
import { dateTime, int, monthLabel } from '../format'
import { ExplainLink } from '../explain'
import { Section } from './Section'
import { MalDetailRow, PackageDetailRow } from './Cards'
import { ReportedBy, StatusMark, lagText, reportedByTitle, untimedTitle, waitText } from './marks'

const PAGE = 50

/** A text input that reports its value once typing pauses, on Enter, or on blur. */
function DebouncedInput({ value, onCommit, ...rest }: { value: string; onCommit: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState(value)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => setDraft(value), [value])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const commit = (v: string) => { window.clearTimeout(timer.current); if (v !== value) onCommit(v) }
  return (
    <input {...rest} value={draft}
      onChange={e => { const v = e.target.value; setDraft(v); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => commit(v), 350) }}
      onKeyDown={e => { if (e.key === 'Enter') commit(draft) }}
      onBlur={() => commit(draft)} />
  )
}

const listName: Record<Browse['kind'], string> = { reports: 'Reports', blocks: 'Block list entries', removed: 'Entries that left the list' }
const databaseLabel: Record<string, string> = {
  ahead: 'Blocked before any MAL-ID', beyond: 'Still no MAL-ID', later: 'MAL-ID assigned after the block',
  already: 'MAL-ID was there first', listed: 'Has a MAL-ID', withdrawn: 'Only a withdrawn MAL-ID',
}
/** The same, as they read inside the line that states what a list holds. */
const databaseWords: Record<string, string> = {
  ahead: 'blocked before any MAL-ID', beyond: 'still no MAL-ID', later: 'MAL-ID assigned after the block',
  already: 'MAL-ID was there first', listed: 'has a MAL-ID', withdrawn: 'only a withdrawn MAL-ID',
}
/** A name looked for among a report's credits, as it reads in a sentence: Chainguard by its name, anything else as typed. */
const creditName = (credit: string) => (credit.toLowerCase() === CHAINGUARD ? 'Chainguard' : `“${credit}”`)
interface Col { key: string; label: string; sort?: string; num?: boolean; title?: string }

/**
 * The records behind the charts: reports of the database with what the block list has for each, entries of
 * the block list, or rows that have left it. kind is the list the page opens on.
 */
export function BrowseSection({ f, meta, b, set, replace, kind }: {
  f: Filters; meta: Meta; b: Browse; set: (patch: Partial<Browse>) => void; replace: (next: Partial<Browse>) => void; kind: Browse['kind']
}) {
  const reports = b.kind === 'reports'
  const blocks = b.kind === 'blocks'
  const base = apiParams(f)
  // A list of blocks opened from a chart that counts every class holds every class, whatever the page's filter says.
  const cls = b.cls || f.cls
  const own = blocks && b.by === 'own_at'
  const anyDate = b.anyDate && !b.month

  const ecosystem = b.ecosystem || f.ecosystem
  const params: Record<string, string | undefined> = {
    ...base, kind: b.kind, ecosystem: ecosystem || undefined,
    ...(reports ? {
      status: b.status || undefined, timed: b.timed || undefined, band: b.band || undefined, lead_band: b.leadBand || undefined,
      age: b.age || undefined, first_kind: b.firstKind || undefined, first_origin: b.firstOrigin || undefined, vendor: b.vendor || undefined,
      credit: b.credit || undefined, unserved: b.unserved ? 'true' : undefined, origin: b.origin || base.origin,
    } : {
      class: cls === 'malware' ? undefined : cls,
    }),
    ...(blocks ? {
      database: b.database || undefined, by: b.by || undefined, source: b.source || undefined, signal: b.signal || undefined,
      scope: b.scope || undefined, first_kind: b.firstKind || undefined, lead_band: b.leadBand || undefined, age: b.age || undefined,
    } : {}),
    month: b.kind === 'removed' ? undefined : b.month || undefined,
    dated: b.kind !== 'removed' && anyDate ? 'false' : undefined,
    q: b.q.trim() || undefined,
    sort: b.sort || undefined, dir: b.dir || undefined,
    page: String(b.page + 1), limit: String(PAGE),
  }
  const got = useGet<Page<unknown>>('/api/v1/records', params)
  const { data, error } = got
  // While another list loads, the page still held is of the list before. Its rows are of another shape, so they are
  // not drawn as this one's, and the list counts as loading until its own page is here.
  const held = !error && data?.kind === b.kind ? data : null
  const loading = got.loading || (!error && data != null && !held)
  const rows = held?.rows ?? []
  const total = held?.total ?? 0
  // A filter changed elsewhere can leave the page index past the end of the list.
  useEffect(() => {
    if (data && !loading && b.page > 0 && data.offset >= data.total) set({ page: 0 })
  }, [data, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  const [openKey, setOpenKey] = useState<string | null>(null)
  // Every column sorts latest or largest first, except a name.
  const dirOf = (k: string) => b.dir || (k === 'name' ? 'asc' : 'desc')
  const sorted = b.sort || (reports ? 'published' : blocks ? 'blocked_at' : 'removed_at')
  const sortBy = (k: string) => set(sorted === k ? { sort: k, dir: dirOf(k) === 'desc' ? 'asc' : 'desc' } : { sort: k, dir: '' })
  const byReport = f.unit === 'report'

  const cols: Col[] = reports ? [
    { key: 'mal', label: 'Report' }, { key: 'eco', label: 'Ecosystem' }, { key: 'name', label: 'Package', sort: 'name' },
    { key: 'version', label: byReport ? 'Covers' : 'Version' },
    { key: 'published', label: anchorLabel(f), sort: f.anchor === 'published' ? 'published' : undefined },
    { key: 'status', label: 'Block list' }, { key: 'blocked', label: 'First blocked', sort: 'blocked_at' }, { key: 'by', label: 'By' },
    { key: 'lag', label: 'Time to block', sort: 'lag', num: true, title: 'From the report to the first block. “Before” when the block came first.' },
    { key: 'origin', label: 'Reported by', title: reportedByTitle },
  ] : blocks ? [
    { key: 'eco', label: 'Ecosystem' }, { key: 'name', label: 'Package', sort: 'name' }, { key: 'version', label: 'Version' },
    { key: 'blocked', label: 'First blocked', sort: 'blocked_at' }, { key: 'by', label: 'By' }, { key: 'database', label: 'MAL-ID' },
    { key: 'wait', label: 'Report came', sort: 'wait', num: true, title: `How long after the first block the database’s first report ${f.anchor === 'published' ? 'was published' : 'arrived'}, or how long before it` },
    { key: 'reported', label: 'Reported by', title: reportedByTitle },
    { key: 'class', label: 'Counted as' }, { key: 'signals', label: 'Signals' },
  ] : [
    { key: 'eco', label: 'Ecosystem' }, { key: 'name', label: 'Package', sort: 'name' }, { key: 'version', label: 'Version' },
    { key: 'source', label: 'Source' }, { key: 'class', label: 'Counted as' }, { key: 'blocked', label: 'Blocked', sort: 'blocked_at' },
    { key: 'seen', label: 'Last seen on the list' }, { key: 'removed', label: 'Found gone', sort: 'removed_at' },
  ]

  // A plain-language statement of what the list holds, page-wide filters included.
  const one = total === 1
  const noun = reports
    ? (byReport ? (one ? 'report' : 'reports') : (one ? 'reported version' : 'reported versions'))
    : blocks ? (one ? 'entry of the block list' : 'entries of the block list') : (one ? 'row that left the list' : 'rows that left the list')
  const range = `${monthLabel(f.from)} to ${monthLabel(f.to)}`
  const scope: string[] = [ecosystem || (reports && !b.unserved ? 'ecosystems the block list covers' : 'every ecosystem')]
  if (reports) {
    if (b.status) scope.push(b.status === 'unblocked' ? 'not fully blocked' : statusLabel[b.status].toLowerCase())
    if (b.timed) scope.push(b.timed === 'true' ? 'timed' : 'not timed')
    if (b.band) scope.push(`time to block: ${(meta.lag_bands.find(x => x.id === b.band)?.label ?? b.band).toLowerCase()}`)
    if (b.leadBand) scope.push(`blocked ${(meta.lead_bands.find(x => x.id === b.leadBand)?.label ?? b.leadBand).toLowerCase()} ahead of the report`)
    if (b.age) scope.push(b.age === 'pre' ? 'published before the list went live' : `published ${(meta.age_bands.find(x => x.id === b.age)?.label ?? b.age).toLowerCase()} ago, since the list went live`)
    if (b.firstKind) scope.push(`first blocked by ${kindWords[b.firstKind] ?? b.firstKind}`)
    if (b.firstOrigin) scope.push(`first reported by ${sourceName(meta, 'origin', b.firstOrigin)}`)
    if (b.origin || f.origin) scope.push(`reported by ${sourceName(meta, 'origin', b.origin || f.origin)}`)
    if (b.vendor) scope.push(`names ${sourceName(meta, 'vendor', b.vendor)}`)
    if (b.credit) scope.push(`credits ${creditName(b.credit)}`)
    const verb = f.anchor === 'published' ? 'published' : 'entered in the database'
    scope.push(b.month ? `${verb} in ${monthLabel(b.month)}` : anyDate ? `${verb} at any time` : `${verb} ${range}`)
  } else {
    scope.push(cls === 'all' ? 'every class' : `counted as ${classLabel[cls].toLowerCase()}`)
    if (blocks) {
      if (b.database) scope.push(databaseWords[b.database])
      if (b.leadBand) scope.push(`report came ${(meta.lead_bands.find(x => x.id === b.leadBand)?.label ?? b.leadBand).toLowerCase()} after the block`)
      if (b.age) scope.push(`first blocked ${(meta.held_bands.find(x => x.id === b.age)?.label ?? b.age).toLowerCase()} ago`)
      if (b.scope) scope.push(b.scope === 'package' ? 'whole packages' : 'single versions')
      if (b.firstKind) scope.push(`first on the list by ${kindWords[b.firstKind] ?? b.firstKind}`)
      if (b.source) scope.push(`flagged by ${sourceName(meta, 'block_source', b.source)}`)
      if (b.signal) scope.push(`signal “${b.signal}”`)
      const verb = own ? 'Chainguard’s verdict made' : 'added'
      scope.push(b.month ? `${verb} in ${monthLabel(b.month)}` : anyDate ? `${verb} at any time` : `${verb} ${range}`)
    } else {
      scope.push('whenever they were blocked')
    }
  }
  if (b.q.trim()) scope.push(`matching “${b.q.trim()}”`)

  const first = b.page * PAGE + 1
  const last = Math.min(total, b.page * PAGE + rows.length)
  const tag = (label: ReactNode, clear: Partial<Browse>) => (
    <button type="button" className="tag" onClick={() => set(clear)} title="Remove this filter">{label}<span aria-hidden>×</span></button>
  )
  const more = <span className="more">–</span>

  const reportRow = (r: ReportRecord) => {
    const k = [r.mal_id, r.ecosystem, r.name, r.version].join('|')
    const expanded = openKey === k
    return (
      <Fragment key={k}>
        <tr className={expanded ? 'expanded' : undefined}>
          <td><button type="button" className="link" aria-expanded={expanded} onClick={() => setOpenKey(expanded ? null : k)} title="Show this report in full">{r.mal_id}</button></td>
          <td>{r.ecosystem}</td>
          <td><span className="clip" title={r.name}>{r.name}</span></td>
          <td>
            {r.all_versions ? 'all versions'
              : byReport ? <span title="Versions the report names, and how many of them are on the list">{int(r.versions_blocked ?? 0)} of {int(r.versions ?? 0)} blocked</span>
                : <span className="clip" title={r.version}>{r.version}</span>}
          </td>
          <td>{dateTime(f.anchor === 'published' ? r.published : r.imported)}</td>
          <td><StatusMark status={r.status} /></td>
          <td>{r.blocked_at ? dateTime(r.blocked_at) : more}</td>
          <td>{r.first_kind ? kindShort[r.first_kind] ?? r.first_kind : more}</td>
          <td className="num" title={r.status === 'blocked' && !r.timed ? untimedTitle : undefined}>
            {r.status === 'blocked' && !r.timed ? <span className="more">not timed</span> : lagText(r.lag_hours, r.timed)}
          </td>
          <td><ReportedBy meta={meta} first={r.first_origin} origins={r.origins} credits={r.credits} vendors={r.vendors} credited={r.credited} /></td>
        </tr>
        {expanded && <tr className="detail-row"><td colSpan={cols.length}><MalDetailRow id={r.mal_id} meta={meta} /></td></tr>}
      </Fragment>
    )
  }

  const packageCell = (k: string, expanded: boolean, name: string) => (
    <td><button type="button" className="link" aria-expanded={expanded} onClick={() => setOpenKey(expanded ? null : k)} title="Show everything known about this package"><span className="clip">{name}</span></button></td>
  )

  const blockRow = (r: BlockRecord) => {
    const k = [r.ecosystem, r.name, r.version].join('|')
    const expanded = openKey === k
    const others = r.sources.length - 1
    return (
      <Fragment key={k}>
        <tr className={expanded ? 'expanded' : undefined}>
          <td>{r.ecosystem}</td>
          {packageCell(k, expanded, r.name)}
          <td>{r.package_wide ? <span className="more">whole package</span> : <span className="clip" title={r.version}>{r.version}</span>}</td>
          <td>{dateTime(r.blocked_at)}</td>
          <td title={r.sources.map(s => sourceName(meta, 'block_source', s)).join(', ')}>{kindShort[r.first_kind] ?? r.first_kind}{others > 0 && <span className="more"> +{others}</span>}</td>
          <td>
            {r.in_database
              ? <>{r.mal_ids[0] ?? 'Reported'}{r.mal_ids.length > 1 && <span className="more"> +{r.mal_ids.length - 1}</span>}</>
              : r.on_withdrawn ? <span className="more">withdrawn only</span> : <span className="more">none</span>}
          </td>
          <td className="num">{r.in_database ? waitText(r.wait_hours, r.in_database, r.first_kind) : more}</td>
          <td>{r.mal_ids.length > 0 ? <ReportedBy meta={meta} first={r.mal_origin} origins={r.mal_origins} credits={r.mal_credits} vendors={r.mal_vendors} credited={r.mal_credited} /> : more}</td>
          <td>{classLabel[r.class] ?? r.class}</td>
          <td><span className="clip" title={r.signals.join(', ')}>{r.signals.join(', ') || more}</span></td>
        </tr>
        {expanded && <tr className="detail-row"><td colSpan={cols.length}><PackageDetailRow ecosystem={r.ecosystem} name={r.name} meta={meta} /></td></tr>}
      </Fragment>
    )
  }

  const removedRow = (r: BlockRow) => {
    const k = [r.ecosystem, r.name, r.version, r.source, r.ref_id].join('|')
    const expanded = openKey === k
    return (
      <Fragment key={k}>
        <tr className={expanded ? 'expanded' : undefined}>
          <td>{r.ecosystem}</td>
          {packageCell(k, expanded, r.name)}
          <td>{r.package_wide ? <span className="more">whole package</span> : <span className="clip" title={r.version}>{r.version}</span>}</td>
          <td>{sourceName(meta, 'block_source', r.source)}{r.ref_id && <span className="more"> · {r.ref_id}</span>}</td>
          <td>{classLabel[r.class] ?? r.class}</td>
          <td>{dateTime(r.blocked_at)}</td>
          <td>{dateTime(r.last_seen_at)}</td>
          <td>{dateTime(r.removed_at)}</td>
        </tr>
        {expanded && <tr className="detail-row"><td colSpan={cols.length}><PackageDetailRow ecosystem={r.ecosystem ?? ''} name={r.name} meta={meta} /></td></tr>}
      </Fragment>
    )
  }

  return (
    <Section id="browse" title="Browse the records behind the charts" explain="records"
      lede="Select a bar in a chart above to list what it counted, or filter here. The filters at the top of the page apply too."
      tools={!isDefaultBrowse(b, kind) ? <button type="button" className="btn" onClick={() => replace({})}>Reset list filters</button> : undefined}>
      <div className="browse-controls" role="group" aria-label="List filters">
        <span className="seg" role="group" aria-label="List">
          {(['reports', 'blocks', 'removed'] as const).map(k => (
            <button key={k} type="button" aria-pressed={b.kind === k} onClick={() => { if (b.kind !== k) { setOpenKey(null); replace({ kind: k, q: b.q }) } }}
              title={k === 'reports' ? 'Reports of the MAL-ID database, with what the block list has for each'
                : k === 'blocks' ? 'What is on the block list: each version or whole package once, whichever sources flagged it'
                  : 'Rows that were on the list at one load and gone at a later one'}>{listName[k]}</button>
          ))}
        </span>
        {reports && (
          <>
            <label>
              <span className="sr-only">What the block list has</span>
              <select className="select" value={b.status} onChange={e => set({ status: e.target.value, ...(e.target.value === 'blocked' || e.target.value === '' ? {} : { timed: '', band: '', leadBand: '' }) })}>
                <option value="">Blocked or not</option>
                <option value="blocked">Blocked</option>
                <option value="partial">Partly blocked</option>
                <option value="open">Not blocked</option>
                <option value="unblocked">Not fully blocked</option>
              </select>
            </label>
            <label title="Time to block is measured only for reports published after their ecosystem’s list went live">
              <span className="sr-only">Timed</span>
              <select className="select" value={b.timed} onChange={e => set({ timed: e.target.value, ...(e.target.value === 'true' ? {} : { band: '', leadBand: '' }) })}>
                <option value="">Timed or not</option>
                <option value="true">Timed blocks</option>
                <option value="false">Not timed</option>
              </select>
            </label>
            <label>
              <span className="sr-only">Time to block</span>
              <select className="select" value={b.band} onChange={e => set({ band: e.target.value, leadBand: '', ...(e.target.value ? { timed: 'true' } : {}) })}>
                <option value="">Any time to block</option>
                {meta.lag_bands.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </label>
          </>
        )}
        {blocks && (
          <>
            <label>
              <span className="sr-only">MAL-ID</span>
              <select className="select" value={b.database} onChange={e => set({ database: e.target.value, ...(e.target.value === 'later' ? {} : { leadBand: '' }) })}>
                <option value="">With a MAL-ID or without</option>
                {Object.entries(databaseLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>
              <span className="sr-only">Scope of the block</span>
              <select className="select" value={b.scope} onChange={e => set({ scope: e.target.value })}>
                <option value="">Versions and whole packages</option>
                <option value="version">Single versions</option>
                <option value="package">Whole packages</option>
              </select>
            </label>
          </>
        )}
        {b.kind !== 'removed' && (
          <label>
            <span className="sr-only">{reports ? 'First blocked by' : 'First on the list by'}</span>
            <select className="select" value={b.firstKind} onChange={e => set({ firstKind: e.target.value })}>
              <option value="">{reports ? 'First blocked by anything' : 'First on the list by anything'}</option>
              {kinds.map(k => <option key={k} value={k}>{kindLabel[k]}</option>)}
            </select>
          </label>
        )}
        {!reports && (
          <label title="What the list’s own signals say an entry is. Left alone, the list follows the class filter at the top of the page.">
            <span className="sr-only">Class of block</span>
            <select className="select" value={b.cls} onChange={e => set({ cls: e.target.value })}>
              <option value="">{f.cls === 'all' ? 'Every class' : `${classLabel[f.cls]} (page filter)`}</option>
              {classes.map(c => <option key={c} value={c}>{classLabel[c]}</option>)}
              <option value="all">Every class</option>
            </select>
          </label>
        )}
        {b.kind !== 'removed' && !b.month && (
          <label>
            <span className="sr-only">Dates</span>
            <select className="select" value={anyDate ? 'any' : 'range'} onChange={e => set({ anyDate: e.target.value === 'any' })}>
              <option value="range">{reports ? 'Reported' : own ? 'Verdict made' : 'Added'} in the date range</option>
              <option value="any">{reports ? 'Reported' : own ? 'Verdict made' : 'Added'} at any time</option>
            </select>
          </label>
        )}
        {b.kind !== 'removed' && b.month && tag(<>{reports ? anchorLabel(f) : own ? 'Verdict made' : 'Added'} in {monthLabel(b.month)}</>, { month: '' })}
        {b.ecosystem && tag(<>{b.ecosystem}</>, { ecosystem: '' })}
        {reports && b.leadBand && tag(<>Ahead of the report: {(meta.lead_bands.find(x => x.id === b.leadBand)?.label ?? b.leadBand).toLowerCase()}</>, { leadBand: '' })}
        {reports && b.age && tag(<>{b.age === 'pre' ? 'Published before the list went live' : `Published ${(meta.age_bands.find(x => x.id === b.age)?.label ?? b.age).toLowerCase()} ago`}</>, { age: '' })}
        {blocks && b.leadBand && tag(<>Report came {(meta.lead_bands.find(x => x.id === b.leadBand)?.label ?? b.leadBand).toLowerCase()} after the block</>, { leadBand: '' })}
        {blocks && b.age && tag(<>First blocked {(meta.held_bands.find(x => x.id === b.age)?.label ?? b.age).toLowerCase()} ago</>, { age: '' })}
        {reports && b.firstOrigin && tag(<>First reported by {sourceName(meta, 'origin', b.firstOrigin)}</>, { firstOrigin: '' })}
        {reports && b.origin && tag(<>Reported by {sourceName(meta, 'origin', b.origin)}</>, { origin: '' })}
        {reports && b.vendor && tag(<>Names {sourceName(meta, 'vendor', b.vendor)}</>, { vendor: '' })}
        {reports && b.credit && tag(<>Credits {creditName(b.credit)}</>, { credit: '' })}
        {reports && b.unserved && tag(<>Every ecosystem in the database</>, { unserved: false })}
        {blocks && own && tag(<>By the date of Chainguard’s verdict</>, { by: '' })}
        {blocks && b.source && tag(<>Flagged by {sourceName(meta, 'block_source', b.source)}</>, { source: '' })}
        {blocks && b.signal && tag(<>Signal: {b.signal}</>, { signal: '' })}
        <label className="grow">
          <span className="sr-only">Search by package name{reports && ' or MAL-ID'}</span>
          <DebouncedInput type="search" className="input" value={b.q} onCommit={v => set({ q: v })} placeholder={reports ? 'Package name or MAL-ID' : 'Package name'} />
        </label>
      </div>

      {error && <p className="error">Could not load the list: {error}</p>}
      <p className="browse-summary" aria-live="polite">
        <b>{int(total)}</b> {noun}<span> · {scope.join(' · ')}</span>
      </p>

      <div className={`table-wrap browse-table with-status${loading ? ' loading' : ''}`}>
        <table className="data">
          <caption className="sr-only">{noun}, {scope.join(', ')}</caption>
          <thead>
            <tr>
              {cols.map(c => (
                <th key={c.key} scope="col" className={c.num ? 'num' : ''} title={c.title}
                  aria-sort={c.sort ? (sorted === c.sort ? (dirOf(c.sort) === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}>
                  {c.sort
                    ? <button type="button" className="th-sort" onClick={() => sortBy(c.sort!)} title={`Sort by ${c.label.toLowerCase()}`}>{c.label}<span aria-hidden>{sorted === c.sort ? (dirOf(c.sort) === 'asc' ? '▲' : '▼') : ''}</span></button>
                    : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {reports ? (rows as ReportRecord[]).map(reportRow) : blocks ? (rows as BlockRecord[]).map(blockRow) : (rows as BlockRow[]).map(removedRow)}
            {rows.length === 0 && !loading && !error && (
              <tr><td colSpan={cols.length} className="none">
                Nothing matches these filters.
                {reports && b.timed === 'true' && ' Only reports published after their ecosystem’s list went live are timed.'}
                {b.kind === 'removed' && ' A row is found gone only when a full load of the list no longer has it, so there is nothing here until a second full load.'}
                {' '}<ExplainLink topic={b.kind === 'removed' ? 'removed' : 'records'} />
              </td></tr>
            )}
            {rows.length === 0 && loading && <tr><td colSpan={cols.length} className="none">Loading…</td></tr>}
          </tbody>
        </table>
      </div>

      {total > 0 && (
        <div className="pager">
          <span>{int(first)} to {int(last)} of {int(total)}</span>
          <span className="spacer" />
          <button type="button" className="btn" disabled={b.page === 0 || loading} onClick={() => set({ page: b.page - 1 })}>Previous</button>
          <button type="button" className="btn" disabled={last >= total || loading} onClick={() => set({ page: b.page + 1 })}>Next</button>
        </div>
      )}
    </Section>
  )
}
