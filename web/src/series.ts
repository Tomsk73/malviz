import { Series } from './api'

/** A series from the API as the stacked column chart takes it: the counts of each key, by month. */
export function seriesValues(s: Series | undefined): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {}
  if (!s) return out
  s.months.forEach((m, i) => { out[m] = s.rows[i] ?? {} })
  return out
}

/** The sum of every key of a series. */
export function seriesTotal(s: Series | undefined): number {
  return (s?.keys ?? []).reduce((n, k) => n + k.total, 0)
}
