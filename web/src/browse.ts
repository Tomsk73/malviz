import { useCallback, useEffect, useState } from 'react'

/**
 * State of the record browser. It narrows the page-wide filters and never widens them, except where a chart
 * counts across them and says so (anyDate, cls).
 *
 * 'reports' lists reports of the MAL-ID database with what the block list has for each; 'blocks' lists entries
 * of the block list; 'removed' lists rows that have left the list since malviz first saw them.
 */
export interface Browse {
  kind: 'reports' | 'blocks' | 'removed'
  status: string       // reports: blocked, partial, open, or unblocked for the last two; '' = any
  timed: string        // reports: 'true' for the ones time to block is measured on, 'false' for the rest; '' = any
  band: string         // reports: one band of time to block
  leadBand: string     // reports and blocks: one band of how far ahead of the report the block came
  age: string          // reports: one band of "not blocked right now"; blocks: one band of how long ago the block was added
  firstKind: string    // reports and blocks: what blocked first (own, reference, takedown, other)
  firstOrigin: string  // reports: the source that reported first
  vendor: string       // reports: a vendor the report names
  credit: string       // reports: part of a name the report credits; CHAINGUARD for the ones that credit Chainguard
  origin: string       // reports: a source that contributed to the report, in place of the page's "reported by"
  ecosystem: string    // one ecosystem, in place of the page's
  database: string     // blocks: listed, beyond, later, already, ahead (beyond and later together) or withdrawn
  cls: string          // blocks: one class, in place of the page's class filter
  by: string           // blocks: 'own_at' files a block under the month of Chainguard's own verdict
  source: string       // blocks: one source of the list's rows
  signal: string       // blocks: one signal
  scope: string        // blocks: 'package' for whole packages, 'version' for versions
  month: string        // one 'YYYY-MM'; '' = the whole range
  anyDate: boolean     // not bound to the date range (what "not blocked right now" and the list as it stands count)
  unserved: boolean    // reports: ecosystems the block list does not cover are in the list too (what "reports published" counts)
  q: string            // package name, or a MAL-ID
  sort: string
  dir: '' | 'asc' | 'desc'
  page: number
}

/** What finds Chainguard among the names and contacts a report credits. */
export const CHAINGUARD = 'chainguard'

export const browseDefaults: Browse = {
  kind: 'reports', status: '', timed: '', band: '', leadBand: '', age: '', firstKind: '', firstOrigin: '', vendor: '', credit: '', origin: '', ecosystem: '', database: '', cls: '',
  by: '', source: '', signal: '', scope: '', month: '', anyDate: false, unserved: false, q: '', sort: '', dir: '', page: 0,
}

/** What a chart hands over when one of its marks is selected. */
export type Drill = (to: Partial<Browse>) => void

const key: Record<keyof Browse, string> = {
  kind: 'b_kind', status: 'b_status', timed: 'b_timed', band: 'b_band', leadBand: 'b_lead', age: 'b_age', firstKind: 'b_first', firstOrigin: 'b_origin',
  vendor: 'b_vendor', credit: 'b_credit', origin: 'b_by_origin', ecosystem: 'b_eco', database: 'b_db', cls: 'b_class', by: 'b_by', source: 'b_source', signal: 'b_signal', scope: 'b_scope', month: 'b_month',
  anyDate: 'b_any', unserved: 'b_all', q: 'b_q', sort: 'b_sort', dir: 'b_dir', page: 'b_page',
}

function read(): Browse {
  const q = new URLSearchParams(location.search)
  const text = (k: keyof Browse) => q.get(key[k]) ?? ''
  const oneOf = <T extends string>(k: keyof Browse, allowed: readonly T[], fallback: T): T => {
    const v = q.get(key[k])
    return allowed.includes(v as T) ? (v as T) : fallback
  }
  const month = text('month')
  return {
    kind: oneOf('kind', ['reports', 'blocks', 'removed'] as const, 'reports'),
    status: oneOf('status', ['', 'blocked', 'partial', 'open', 'unblocked'] as const, ''),
    timed: oneOf('timed', ['', 'true', 'false'] as const, ''),
    band: text('band'), leadBand: text('leadBand'), age: text('age'), firstKind: text('firstKind'), firstOrigin: text('firstOrigin'),
    vendor: text('vendor'), credit: text('credit'), origin: text('origin'), ecosystem: text('ecosystem'),
    database: oneOf('database', ['', 'listed', 'beyond', 'later', 'already', 'ahead', 'withdrawn'] as const, ''),
    cls: oneOf('cls', ['', 'malware', 'greyware', 'unclassified', 'all'] as const, ''),
    by: oneOf('by', ['', 'own_at'] as const, ''),
    source: text('source'), signal: text('signal'),
    scope: oneOf('scope', ['', 'package', 'version'] as const, ''),
    month: /^\d{4}-\d{2}$/.test(month) ? month : '',
    anyDate: q.get(key.anyDate) === '1',
    unserved: q.get(key.unserved) === '1',
    q: text('q'), sort: text('sort'),
    dir: oneOf('dir', ['', 'asc', 'desc'] as const, ''),
    page: Math.max(0, Math.floor(Number(q.get(key.page))) || 0),
  }
}

function write(b: Browse, pageKind: Browse['kind']) {
  // Only this hook's keys are touched; the page-wide filters own the rest.
  const q = new URLSearchParams(location.search)
  for (const k of Object.values(key)) q.delete(k)
  for (const k of Object.keys(key) as (keyof Browse)[]) {
    // The list a page opens on is not written; any other is.
    if (k === 'kind' ? b.kind === pageKind : b[k] === browseDefaults[k]) continue
    q.set(key[k], typeof b[k] === 'boolean' ? '1' : String(b[k]))
  }
  const qs = q.toString()
  if (qs !== location.search.replace(/^\?/, '')) history.replaceState(null, '', qs ? `?${qs}` : location.pathname)
}

export function isDefaultBrowse(b: Browse, kind: Browse['kind']): boolean {
  return (Object.keys(browseDefaults) as (keyof Browse)[]).every(k => (k === 'kind' ? b.kind === kind : b[k] === browseDefaults[k]))
}

/** A chart mark opens the record browser on exactly what the mark counted, and brings it into view. */
export function useDrill(replace: (next: Partial<Browse>) => void): Drill {
  return useCallback((to: Partial<Browse>) => {
    replace(to)
    requestAnimationFrame(() => {
      const heading = document.getElementById('browse-h')
      if (!heading) return
      const bar = document.querySelector<HTMLElement>('.kept:not(.away) .filters')
      const top = heading.getBoundingClientRect().top + window.scrollY - (bar?.offsetHeight ?? 0) - 24
      window.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      heading.focus({ preventScroll: true })
    })
  }, [replace])
}

/**
 * The browser's state lives in the URL next to the filters, so a list can be shared and restored. kind is the
 * list a page opens on: reports on the overview, blocks on the Chainguard page.
 */
export function useBrowse(kind: Browse['kind']): { b: Browse; set: (patch: Partial<Browse>) => void; replace: (next: Partial<Browse>) => void } {
  const start = (): Browse => {
    const b = read()
    return new URLSearchParams(location.search).has(key.kind) ? b : { ...b, kind }
  }
  const [b, setB] = useState<Browse>(start)
  useEffect(() => {
    const onPop = () => setB(start())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => write(b, kind), [b, kind])
  // Any change of selection starts again from the first page.
  const set = useCallback((patch: Partial<Browse>) => setB(prev => ({ ...prev, page: 0, ...patch })), [])
  const replace = useCallback((next: Partial<Browse>) => setB({ ...browseDefaults, kind, ...next }), [kind])
  return { b, set, replace }
}
