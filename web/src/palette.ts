// Colour follows the thing, never its position in the current filter.
// Slots are the validated categorical order (see README, "Design notes").

/** What the block list has for a report. Drawn on one hue: the darker the mark, the worse the outcome. */
export const statuses = ['blocked', 'partial', 'open'] as const
export type Status = typeof statuses[number]
export const statusLabel: Record<string, string> = { blocked: 'Blocked', partial: 'Partly blocked', open: 'Not blocked' }
export const statusColor: Record<string, string> = { blocked: 'var(--sev-low)', partial: 'var(--sev-high)', open: 'var(--sev-critical)' }
export const statusSeries = statuses.map(s => ({ key: s, label: statusLabel[s], color: statusColor[s] }))

/** Where an entry of the block list came from. Chainguard's own verdicts take its violet. */
export const kinds = ['own', 'reference', 'takedown', 'other'] as const
export const kindLabel: Record<string, string> = {
  own: 'Chainguard’s own verdict', reference: 'Imported from the database', takedown: 'Registry takedown', other: 'Other source',
}
/** The same, as it reads inside a sentence. */
export const kindWords: Record<string, string> = {
  own: 'Chainguard’s own verdict', reference: 'an import from the database', takedown: 'a registry takedown', other: 'another source',
}
export const kindShort: Record<string, string> = { own: 'Chainguard', reference: 'Database import', takedown: 'Takedown', other: 'Other' }
export const kindColor: Record<string, string> = { own: 'var(--s1)', reference: 'var(--s7)', takedown: 'var(--s4)', other: 'var(--sev-unknown)' }
export const kindSeries = kinds.map(k => ({ key: k, label: kindLabel[k], color: kindColor[k] }))

/** What an entry of the block list is, as malviz reads its signals. */
export const classes = ['malware', 'greyware', 'unclassified'] as const
export const classLabel: Record<string, string> = { malware: 'Malware', greyware: 'Greyware', unclassified: 'Unclassified', all: 'All classes' }
export const classColor: Record<string, string> = { malware: 'var(--s8)', greyware: 'var(--s4)', unclassified: 'var(--sev-unknown)' }
export const classSeries = classes.map(c => ({ key: c, label: classLabel[c], color: classColor[c] }))

/** Whether the database has what the list blocks. */
export const databaseSeries = [
  { key: 'listed', label: 'Has a MAL-ID', color: 'var(--s7)' },
  { key: 'beyond', label: 'No MAL-ID', color: 'var(--s1)' },
  { key: 'withdrawn', label: 'Only a withdrawn MAL-ID', color: 'var(--sev-unknown)' },
]

/**
 * What was blocked before the database reported it: still without a report, in Chainguard's violet, or reported
 * since. The two are neighbours in every stack they share, and are the first two slots of the validated order.
 */
export const aheadColor = { none: 'var(--s1)', later: 'var(--s2)' }
export const aheadSeries = [
  { key: 'none', label: 'Still no MAL-ID', color: aheadColor.none },
  { key: 'later', label: 'MAL-ID assigned after the block', color: aheadColor.later },
]

const ecosystemSlot: Record<string, number> = { npm: 2, PyPI: 7, Go: 3, Maven: 4, NuGet: 5, 'crates.io': 6, RubyGems: 8 }
export function ecosystemColor(eco: string): string {
  const slot = ecosystemSlot[eco]
  return slot ? `var(--s${slot})` : 'var(--sev-unknown)'
}

/**
 * A colour for each of a list of keys with no colour of their own (the sources that report to the database, the
 * signals of a verdict), by their place in the list. The list must be in a fixed order, not the order of the
 * current counts, so that a key keeps its colour when the filters change. What is folded under "Other" is grey.
 */
export function slotColors(keys: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  keys.forEach((k, i) => { out[k] = k === 'Other' || k === 'unrecorded' ? 'var(--sev-unknown)' : `var(--s${(i % 8) + 1})` })
  return out
}
