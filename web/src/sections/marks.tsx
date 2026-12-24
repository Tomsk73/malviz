import { Fragment, ReactNode } from 'react'
import { Meta } from '../api'
import { sourceName } from '../filters'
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

/** What the “Reported by” field holds, for a column heading's hint and the field's own. */
export const reportedByTitle = 'Everyone the report is attributed to. First the sources that contributed it to the MAL-ID database, in the order they did. ' +
  'Then everyone else the report credits, marked “credited”, and any vendor that one of its references points to, marked “cited”. ' +
  'None of it says what a vendor’s product blocks.'

/** A contact among a report's credits, which lists names and how to reach them together: a link or an address. */
export const isContact = (s: string) => /^(https?:|mailto:)/i.test(s) || /^\S+@\S+$/.test(s)

/** A name with case, accents, spaces and punctuation set aside, to tell one party under two spellings. */
const bare = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Whether two names are one party: the same once bared, or one inside the other ("kam193" in "Kamil Mańkowski (kam193)"). */
function sameParty(a: string, b: string): boolean {
  const x = bare(a), y = bare(b)
  if (!x || !y) return false
  return x === y || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x)))
}

/**
 * Everyone a report is attributed to, by name. First the sources that contributed it to the database, the first to
 * do so first. Then every other name the report credits, marked as credited, and the vendors its references point
 * to, marked as cited. A party named twice, as a source and in the credits, is named once.
 * `when` adds a note after a contributing source, such as the time it contributed. `except` leaves one credited
 * party out, where the list is of everyone else, and `none` is what to say when the list is then empty.
 */
export function ReportedBy({ meta, first, origins, credits, vendors, credited, when, except, none = 'Origin not recorded' }: {
  meta: Meta | null; first: string; origins: string[]; credits: string[]; vendors: string[]; credited: string[]; when?: (origin: string) => ReactNode
  except?: string; none?: string
}) {
  const sources = [...new Set([...(first && origins.includes(first) ? [first] : []), ...origins])]
  const parts: { key: string; name: string; note?: ReactNode }[] = sources.map(o => ({ key: `o:${o}`, name: sourceName(meta, 'origin', o), note: when?.(o) }))
  for (const name of credits) {
    if (isContact(name) || (except && sameParty(except, name))) continue
    if (parts.some(p => (p.key.startsWith('o:') ? sameParty(p.name, name) : bare(p.name) === bare(name)))) continue
    parts.push({ key: `c:${name}`, name, note: 'credited' })
  }
  for (const v of vendors) {
    const name = sourceName(meta, 'vendor', v)
    if (parts.some(p => sameParty(p.name, name))) continue
    parts.push({ key: `v:${v}`, name, note: credited.includes(v) ? 'credited' : 'cited' })
  }
  if (parts.length === 0) return <span className="more">{none}</span>
  // A name can hold a comma of its own ("InvisiRisk, Inc."), so the list is then set apart with semicolons.
  const sep = parts.some(p => p.name.includes(',')) ? '; ' : ', '
  return (
    <span className="reported-by" title={reportedByTitle}>
      {parts.map((p, i) => <Fragment key={p.key}>{i > 0 && sep}{p.name}{p.note && <span className="more">{' '}({p.note})</span>}</Fragment>)}
    </span>
  )
}

/** Why a blocked report has no time to block. */
export const untimedTitle = 'Published before this ecosystem’s list went live, so the time of the block is the time of an import and is not counted'
