import { useCallback, useEffect, useState } from 'react'
import { Meta, Source } from './api'
import { thisMonth, ymAdd } from './format'

/**
 * The page-wide filters. The date range is read against the reports of the
 * MAL-ID database by the date the anchor names, and against the block list by
 * the time an entry was added.
 */
export interface Filters {
  from: string; to: string
  ecosystem: string                   // '' = every ecosystem the block list covers
  cls: 'malware' | 'greyware' | 'unclassified' | 'all'   // figures about the block list itself; reports are all malware
  unit: 'report' | 'version'          // count each report once per package, or each version a report names
  anchor: 'published' | 'imported'    // time to block from the report's own date, or from when the database took it in
  origin: string                      // '' = any; only reports this source contributed to
}

export const presets = [
  { id: '3m', label: 'Last 3 months', months: 3 },
  { id: '6m', label: 'Last 6 months', months: 6 },
  { id: '12m', label: 'Last 12 months', months: 12 },
  { id: '24m', label: 'Last 24 months', months: 24 },
]

const classesAllowed = ['malware', 'greyware', 'unclassified', 'all'] as const
const owned = ['from', 'to', 'ecosystem', 'class', 'unit', 'anchor', 'origin']

function read(): Filters {
  const q = new URLSearchParams(location.search)
  const now = thisMonth()
  const cls = q.get('class') as Filters['cls']
  return {
    from: q.get('from') ?? ymAdd(now, -11),
    to: q.get('to') ?? now,
    ecosystem: q.get('ecosystem') ?? '',
    cls: classesAllowed.includes(cls) ? cls : 'malware',
    unit: q.get('unit') === 'version' ? 'version' : 'report',
    anchor: q.get('anchor') === 'imported' ? 'imported' : 'published',
    origin: q.get('origin') ?? '',
  }
}

/** Filters live in the URL so a view can be shared and restored. */
export function useFilters(): [Filters, (patch: Partial<Filters>) => void] {
  const [f, setF] = useState<Filters>(read)
  useEffect(() => {
    const onPop = () => setF(read())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const update = useCallback((patch: Partial<Filters>) => {
    setF(prev => {
      const next = { ...prev, ...patch }
      // Keep parameters this hook does not own (the record browser's state).
      const q = new URLSearchParams(location.search)
      for (const k of owned) q.delete(k)
      q.set('from', next.from); q.set('to', next.to)
      if (next.ecosystem) q.set('ecosystem', next.ecosystem)
      if (next.cls !== 'malware') q.set('class', next.cls)
      if (next.unit !== 'report') q.set('unit', next.unit)
      if (next.anchor !== 'published') q.set('anchor', next.anchor)
      if (next.origin) q.set('origin', next.origin)
      history.replaceState(null, '', `?${q}`)
      return next
    })
  }, [])
  return [f, update]
}

/** Query parameters shared by every analytics request. */
export function apiParams(f: Filters): Record<string, string | undefined> {
  return {
    from: f.from, to: f.to,
    ecosystem: f.ecosystem || undefined,
    class: f.cls === 'malware' ? undefined : f.cls,
    unit: f.unit === 'report' ? undefined : f.unit,
    anchor: f.anchor === 'published' ? undefined : f.anchor,
    origin: f.origin || undefined,
  }
}

/** How the unit being counted is named: "1,204 reports", "one reported version". */
export function unitNoun(f: Filters, n: number): string {
  if (f.unit === 'report') return n === 1 ? 'report' : 'reports'
  return n === 1 ? 'reported version' : 'reported versions'
}

/** The moment time to block is measured from, in words. */
export function anchorWords(f: Filters): string {
  return f.anchor === 'published' ? 'the report’s publication' : 'the report’s arrival in the database'
}

/** The date a report is filed under, as a column heading. */
export function anchorLabel(f: Filters): string {
  return f.anchor === 'published' ? 'Published' : 'In the database'
}

/** The name the config gives a source, or its id where the config does not describe it. */
export function sourceName(meta: Meta | null, kind: string, id: string): string {
  if (id === '' || id === 'unrecorded') return 'Origin not recorded'
  return meta?.sources.find(s => s.kind === kind && s.id === id)?.name ?? id
}

export function sourcesOf(meta: Meta | null, kind: string): Source[] {
  return (meta?.sources ?? []).filter(s => s.kind === kind)
}

/** The ecosystems the block list covers, largest first. */
export function servedEcosystems(meta: Meta | null): string[] {
  return (meta?.ecosystems ?? []).filter(e => e.served).map(e => e.ecosystem)
}
