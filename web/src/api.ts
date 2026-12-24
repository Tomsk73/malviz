import { useEffect, useRef, useState } from 'react'

/** A source as the config describes it: the block list, one of its sources, the database, one of its origins, a vendor or a public list. */
export interface Source { kind: string; id: string; name: string; homepage: string; notes: string; rules: Record<string, unknown> }
/** served: the block list has entries for it. live_from: time to block is measured for reports published from then on. */
export interface EcosystemInfo { ecosystem: string; served: boolean; live_from: string | null; live_source: string; reports: number; blocks: number }
export interface Band { id: string; label: string }
export interface Meta {
  sources: Source[]; ecosystems: EcosystemInfo[]; origins: { id: string; reports: number }[]
  span: { first_block: string | null; last_block: string | null; last_report: string | null }
  lag_bands: Band[]; lead_bands: Band[]; age_bands: Band[]; held_bands: Band[]; statuses: string[]
}
export interface Run { source: string; mode: string; started_at: string; finished_at: string | null; status: string; records: number; detail: string }
export interface Status {
  runs: Run[]; last_ok: { source: string; mode: string; finished_at: string; records: number }[]
  counts: {
    reports: number; withdrawn: number; last_report: string | null; block_rows: number; removed_rows: number
    last_block: string | null; block_entries: number; public_list_packages: number
  }
}

/**
 * Time to block. timed counts the reports it is measured on: blocked, and published once their ecosystem's list was
 * live. before of them were blocked before the report; the median and 90th percentile describe the rest, and
 * median_lead_hours how far ahead the early ones were.
 */
export interface LagStats { timed: number; before: number; median_hours: number | null; p90_hours: number | null; median_lead_hours: number | null }
export interface StatusCounts { total: number; blocked: number; partial: number; open: number }
export interface CoverageSummary { summary: StatusCounts & LagStats & { untimed: number }; unserved: { ecosystem: string; n: number }[] }
export interface CoverageMonth extends StatusCounts { month: string; before: number }
export interface LagMonth extends LagStats { month: string; bands: Record<string, number> }
/** One band of a distribution, with its count split by what blocked first. */
export interface BandRow { band: string; label: string; n: number; kinds: Record<string, number> }
export interface LagDistribution { rows: BandRow[]; total: number }
export interface LeadMonthly {
  rows: { month: string; n: number; own: number; median_hours: number | null; p90_hours: number | null }[]
  bands: BandRow[]; summary: { n: number; own: number; median_hours: number | null; p90_hours: number | null }
}
/** Monthly counts split by a key: keys largest first, and one row of counts per month. */
export interface Series { months: string[]; keys: { key: string; total: number }[]; rows: Record<string, number>[] }
/**
 * What was added to the block list, by what the database had for it. none: no report to this day. later: a report
 * that came after the block, the median and 90th percentile saying how long after. already: the report was there
 * first. withdrawn: only a report since withdrawn. They add up to added.
 */
export interface AheadCounts { added: number; none: number; later: number; already: number; withdrawn: number; median_hours: number | null; p90_hours: number | null }
export interface Beyond {
  /** none_own and later_own are the ones Chainguard's own verdict put on the list first. */
  summary: AheadCounts & { none_packages: number; later_packages: number; none_own: number; later_own: number }
  rows: (AheadCounts & { month: string })[]
  by_ecosystem: (AheadCounts & { ecosystem: string })[]
  /** Every class side by side, whatever the class filter says. */
  by_class: (AheadCounts & { class: string })[]
  /** How long after the block the report came, for the later ones. */
  waits: BandRow[]
  /** How long the ones with no report have been blocked. */
  held: BandRow[]
}
export interface Unblocked {
  summary: { total: number; open: number; partial: number; since_live: number }
  by_age: { band: string; label: string; open: number; partial: number }[]
  by_ecosystem: { ecosystem: string; n: number; since_live: number }[]
  by_origin: { origin: string; n: number; since_live: number }[]
}
export interface ReporterRow extends StatusCounts, LagStats { id: string; how?: string; first?: number }
export interface ListRow {
  id: string; ecosystem: string; packages: number; first_listed: string | null; last_listed: string | null
  in_database: number; on_list: number; both: number; served: boolean
}
export interface Reporters { origins: ReporterRow[]; vendors: ReporterRow[]; lists: ListRow[] }
export interface BlockCounts {
  entries: number; packages: number; versions: number; whole_packages: number; own: number; reference: number; takedown: number
  own_first: number; in_database: number; on_withdrawn: number; first_blocked: string | null; last_blocked: string | null
}
export interface BlocksSummary {
  summary: BlockCounts
  by_ecosystem: (BlockCounts & { ecosystem: string; live_from: string | null; live_source: string })[]
  by_class: { class: string; entries: number; in_database: number; own: number }[]
  by_source: { source: string; kind: string; rows: number; first_blocked: string | null; last_blocked: string | null }[]
  removed: { rows: number; last_removed: string | null }
}
export interface PackageRow {
  ecosystem: string; name: string; versions: number; whole_package: boolean; first_blocked: string | null; last_blocked: string | null
  class: string; in_database: boolean; own: boolean; reference: boolean; takedown: boolean
}
/** One page of a list. For a list of records, kind says which list the rows are of: reports, blocks or removed. */
export interface Page<T> { kind?: string; rows: T[]; total: number; limit: number; offset: number }
/**
 * A report of the database (or one version it names) with what the block list has for it. lag_hours is negative
 * when the block came first. origins are the sources that contributed the report, in the order they did; credits
 * the names and contacts it credits; vendors the configured vendors it names, and credited those of them it credits.
 * own_signals are the signals of Chainguard's own verdicts on what the report covers.
 */
export interface ReportRecord {
  mal_id: string; ecosystem: string; name: string; version: string; all_versions: boolean; published: string | null; imported: string | null
  status: string; blocked_at: string | null; own_at: string | null; ref_at: string | null; first_kind: string; timed: boolean
  lag_hours: number | null; first_origin: string; origins: string[]; credits: string[]; vendors: string[]; credited: string[]
  own_signals: string[]; versions?: number; versions_blocked?: number
}
/**
 * One entry of the block list: a version, or a whole package. wait_hours runs from its first block to the
 * database's first report of it: positive when the block came first. mal_origins, mal_credits, mal_vendors and
 * mal_credited say who reported it, across the reports in mal_ids.
 */
export interface BlockRecord {
  ecosystem: string; name: string; version: string; package_wide: boolean; blocked_at: string | null; own_at: string | null
  ref_at: string | null; takedown_at: string | null; first_kind: string; class: string; sources: string[]; signals: string[]
  mal_ids: string[]; in_database: boolean; on_withdrawn: boolean; mal_published: string | null; mal_imported: string | null
  mal_origin: string; wait_hours: number | null; mal_origins: string[]; mal_credits: string[]; mal_vendors: string[]; mal_credited: string[]
}
/** One row of the block list as the API lists it: one source's flag on a version or package. */
export interface BlockRow {
  ecosystem?: string; name: string; version: string; package_wide: boolean; source: string; kind: string; class: string; ref_id: string
  blocked_at: string | null; signals: string[]; description?: string; first_seen_at?: string; last_seen_at?: string; removed_at: string | null
}
export interface PackageHit { ecosystem: string; name: string; reported: boolean; blocked: boolean }
export interface PackageReport {
  mal_id: string; name: string; all_versions: boolean; published: string | null; modified: string | null; imported: string | null
  withdrawn: string | null; summary: string; origins: string[]; first_origin: string; vendors: string[]; credited: string[]; credits: string[]
  status: string | null; blocked_at: string | null; own_at: string | null; ref_at: string | null; first_kind: string | null; timed: boolean | null
  lag_hours: number | null; lag_hours_imp: number | null; versions: number | null; versions_blocked: number | null
}
export interface PackageVersion {
  mal_id: string; version: string; all_versions: boolean; published: string | null; imported: string | null; status: string
  blocked_at: string | null; own_at: string | null; ref_at: string | null; first_kind: string; timed: boolean
  lag_hours: number | null; lag_hours_imp: number | null
}
export interface PackageDetail {
  ecosystem: string; name: string; ecosystem_state: { served?: boolean; live_from?: string | null; live_source?: string }
  reports: PackageReport[]; versions: PackageVersion[]; blocks: BlockRow[]
  lists: { list: string; name: string; title: string; listed_on: string | null }[]
}
export interface MalDetail {
  report: {
    id: string; path: string; published: string | null; modified: string | null; withdrawn: string | null; imported: string | null
    summary: string; aliases: string[]; origins: string[]; first_origin: string; credits: string[]; ref_hosts: string[]; vendors: string[]
  }
  origins: { source: string; origin_id: string; imported: string | null; modified: string | null; all_versions: boolean; versions: number }[]
  packages: {
    ecosystem: string; name: string; all_versions: boolean; served: boolean | null; status: string | null; blocked_at: string | null
    own_at: string | null; ref_at: string | null; first_kind: string | null; timed: boolean | null; lag_hours: number | null
    lag_hours_imp: number | null; versions: number | null; versions_blocked: number | null
  }[]
  versions: (PackageVersion & { ecosystem: string; name: string; origin: string })[]
  blocks: BlockRow[]
  mentions: { vendor: string; how: string }[]
}
/** Every figure of a period, each part as its own endpoint answers it. credited is coverage over the reports that credit Chainguard. */
export interface Report {
  generated_at: string; coverage: CoverageSummary; coverage_monthly: { rows: CoverageMonth[] }; lag: LagDistribution
  lag_monthly: { rows: LagMonth[] }; lead: LeadMonthly; beyond: Beyond; unblocked: Unblocked; blocks: BlocksSummary
  reporters: Reporters; credited: CoverageSummary; meta: Meta; status: Status
}

export interface Envelope<T> { data: T; data_as_of?: string }

// Sections on one page often ask for the same thing; identical requests in flight share one fetch.
const inflight = new Map<string, Promise<unknown>>()

export function get<T>(path: string, params?: Record<string, string | undefined>): Promise<Envelope<T>> {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params ?? {})) if (v) q.set(k, v)
  const url = q.toString() ? `${path}?${q}` : path
  const pending = inflight.get(url)
  if (pending) return pending as Promise<Envelope<T>>
  const request = (async () => {
    const res = await fetch(url, { headers: { Accept: 'application/json' } })
    if (!res.ok) {
      let msg = res.statusText
      try { msg = (await res.json()).error ?? msg } catch { /* ignore */ }
      throw new Error(msg)
    }
    return res.json() as Promise<Envelope<T>>
  })()
  inflight.set(url, request)
  const done = () => { inflight.delete(url) }
  request.then(done, done)
  return request
}

export interface Loaded<T> { data: T | null; loading: boolean; error: string | null; asOf?: string }

/** Fetches whenever the key changes, keeping the previous data visible while loading. */
export function useGet<T>(path: string, params: Record<string, string | undefined>, enabled = true): Loaded<T> {
  const key = path + JSON.stringify(params) + enabled
  const [state, setState] = useState<Loaded<T>>({ data: null, loading: enabled, error: null })
  const latest = useRef(key)
  useEffect(() => {
    latest.current = key
    if (!enabled) { setState(s => ({ ...s, loading: false })); return }
    setState(s => ({ ...s, loading: true, error: null }))
    get<T>(path, params).then(env => {
      if (latest.current !== key) return
      setState({ data: env.data, loading: false, error: null, asOf: env.data_as_of })
    }).catch(err => {
      if (latest.current !== key) return
      setState(s => ({ ...s, loading: false, error: err.message || 'request failed' }))
    })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}
