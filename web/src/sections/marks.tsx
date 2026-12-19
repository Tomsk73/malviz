import { statusLabel } from '../palette'
import { duration } from '../format'

// The status marks reuse the ramp the charts draw the statuses in: the darker the mark, the worse the outcome.
const statusStep: Record<string, string> = { blocked: 'low', partial: 'high', open: 'critical' }

/** What the block list has for a report, as a mark that names it. */
export function StatusMark({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="more" title="The block list does not cover this ecosystem, or the report is withdrawn">not compared</span>
  return <span className={`sev ${statusStep[status] ?? ''}`}>{statusLabel[status] ?? status}</span>
}

/**
 * A time to block in words: "3.2 hours", or "2.1 days before" when the block came first. A block that cannot be
 * timed, because the report is older than its ecosystem's list, has none.
 */
export function lagText(hours: number | null | undefined, timed: boolean | null | undefined): string {
  if (hours == null || !timed) return '–'
  return hours < 0 ? `${duration(-hours)} before` : duration(hours)
}

/**
 * When the database's first report of a blocked entry came, measured from the block: after it, or before. An entry
 * put on the list by an import from the database had its report first, whatever date the report now carries.
 */
export function waitText(hours: number | null | undefined, inDatabase: boolean, firstKind: string): string {
  if (!inDatabase) return 'no MAL-ID'
  if (firstKind === 'reference') return 'report first'
  if (hours == null) return '–'
  return hours > 0 ? `${duration(hours)} after` : `${duration(-hours)} before`
}

/** Why a blocked report has no time to block. */
export const untimedTitle = 'Published before this ecosystem’s list went live, so the time of the block is the time of an import and is not counted'
