export function compact(n: number): string {
  if (!isFinite(n)) return '–'
  const a = Math.abs(n)
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M'
  if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'K'
  return String(Math.round(n))
}
export function int(n: number): string { return n.toLocaleString() }
export function days(d: number | null | undefined, digits = 1): string {
  if (d == null || !isFinite(d)) return '–'
  if (Math.abs(d) >= 100) return Math.round(d).toLocaleString()
  return d.toFixed(digits)
}
/** A share of a whole as a percentage: "18%", "<1%" for a non-zero share that rounds to nothing, and never "100%" unless it is all of it. */
export function share(part: number, whole: number): string {
  if (!whole) return '–'
  const p = (part / whole) * 100
  if (part > 0 && p < 1) return '<1%'
  if (part < whole && p > 99) return '>99%'
  return `${Math.round(p)}%`
}
export function monthLabel(ym: string, short = false): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1, 1))
  return d.toLocaleDateString(undefined, short ? { month: 'short', year: '2-digit', timeZone: 'UTC' } : { month: 'short', year: 'numeric', timeZone: 'UTC' })
}
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  let [y, m] = from.split('-').map(Number)
  const [ty, tm] = to.split('-').map(Number)
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m++; if (m > 12) { m = 1; y++ }
  }
  return out
}
export function ymAdd(ym: string, months: number): string {
  let [y, m] = ym.split('-').map(Number)
  m += months
  while (m > 12) { m -= 12; y++ }
  while (m < 1) { m += 12; y-- }
  return `${y}-${String(m).padStart(2, '0')}`
}
export function thisMonth(): string {
  const d = new Date()
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
export function dateTime(s: string | null | undefined): string {
  if (!s) return '–'
  return new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
export function date(s: string | null | undefined): string {
  if (!s) return '–'
  return new Date(s).toLocaleDateString(undefined, { dateStyle: 'medium' })
}
/** A length of time given in hours, in the unit that reads best: "12 min", "3.5 hours", "4.2 days". */
export function duration(hours: number | null | undefined): string {
  if (hours == null || !isFinite(hours)) return '–'
  const h = Math.abs(hours)
  if (h < 1) { const m = Math.round(h * 60); return m < 1 ? 'under a minute' : `${m} min` }
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)} ${h.toFixed(h < 10 ? 1 : 0) === '1.0' ? 'hour' : 'hours'}`
  const d = h / 24
  return `${d >= 100 ? Math.round(d).toLocaleString() : d.toFixed(1)} days`
}
/** The number and the unit of a duration apart, for a figure set large with its unit small beside it. */
export function durationParts(hours: number | null | undefined): [string, string] {
  const s = duration(hours)
  if (s === '–' || s === 'under a minute') return [s === '–' ? '–' : '<1', s === '–' ? '' : 'min']
  const at = s.indexOf(' ')
  return [s.slice(0, at), s.slice(at + 1)]
}
/** A calendar day given as YYYY-MM-DD. It is not a moment, so it reads the same in every timezone. */
export function day(s: string | null | undefined): string {
  if (!s) return '–'
  return new Date(`${s}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
}
