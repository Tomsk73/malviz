import { FormEvent, useEffect, useState } from 'react'
import { MalDetail, Meta, PackageDetail, PackageHit, get } from '../api'
import { ExplainLink } from '../explain'
import { MalCard, PackageCard } from './Cards'

const malId = /^MAL-\d{4}-\d+$/i

/** One package or one report in full: every report that covers a package, every row the block list has or had for it, in order of time. */
export function PackageLookup({ meta }: { meta: Meta }) {
  const [q, setQ] = useState('')
  const [ecosystem, setEcosystem] = useState('')
  const [hits, setHits] = useState<PackageHit[] | null>(null)
  const [pkg, setPkg] = useState<PackageDetail | null>(null)
  const [mal, setMal] = useState<MalDetail | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Names are suggested as they are typed; a MAL-ID is looked up as it stands.
  useEffect(() => {
    const text = q.trim()
    if (text.length < 2 || malId.test(text)) { setHits(null); return }
    let stale = false
    const t = window.setTimeout(() => {
      get<PackageHit[]>('/api/v1/packages', { q: text, ecosystem: ecosystem || undefined })
        .then(env => { if (!stale) setHits(env.data) })
        .catch(() => { if (!stale) setHits(null) })
    }, 300)
    return () => { stale = true; window.clearTimeout(t) }
  }, [q, ecosystem])

  const open = async (load: () => Promise<void>) => {
    setBusy(true); setErr(null); setPkg(null); setMal(null)
    try { await load() } catch (ex) { setErr((ex as Error).message) } finally { setBusy(false) }
  }
  const openPackage = (eco: string, name: string) => open(async () => { setPkg((await get<PackageDetail>('/api/v1/package', { ecosystem: eco, name })).data) })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = q.trim()
    if (!text) { setErr('Enter a package name or a MAL-ID such as MAL-2026-15642.'); return }
    if (malId.test(text)) { void open(async () => { setMal((await get<MalDetail>(`/api/v1/mal/${encodeURIComponent(text.toUpperCase())}`)).data) }); return }
    const exact = hits?.find(h => h.name.toLowerCase() === text.toLowerCase()) ?? (hits?.length === 1 ? hits[0] : undefined)
    if (exact) { void openPackage(exact.ecosystem, exact.name); return }
    if (ecosystem) { void openPackage(ecosystem, text); return }
    setErr(hits?.length ? 'Choose one of the packages below.' : 'No package by that name is reported or blocked. Choose an ecosystem to look up an exact name.')
  }

  return (
    <section className="section lookup" aria-labelledby="lookup-h">
      <div className="section-head">
        <div>
          <h2 id="lookup-h" tabIndex={-1}>Look up one package or report</h2>
          <p>Every report that covers a package and every row the block list has or had for it, in the order it happened. <ExplainLink topic="records" /></p>
        </div>
      </div>
      <form onSubmit={submit}>
        <select className="select" value={ecosystem} onChange={e => setEcosystem(e.target.value)} aria-label="Ecosystem">
          <option value="">Any ecosystem</option>
          {meta.ecosystems.map(e => <option key={e.ecosystem} value={e.ecosystem}>{e.ecosystem}</option>)}
        </select>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Package name or MAL-2026-15642" aria-label="Package name or MAL-ID" style={{ minWidth: 300 }} />
        <button type="submit" className="btn primary" disabled={busy}>Look up</button>
        {err && <span className="error">{err}</span>}
      </form>
      {hits && hits.length > 0 && !pkg && !mal && (
        <p className="chart-sub" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 8px', alignItems: 'center' }}>
          {hits.map(h => (
            <button key={`${h.ecosystem}|${h.name}`} type="button" className="chip" onClick={() => { setQ(h.name); void openPackage(h.ecosystem, h.name) }}
              title={`${h.reported ? 'Reported in the database' : 'Not in the database'}; ${h.blocked ? 'on the block list' : 'not on the block list'}`}>
              {h.name}<span style={{ color: 'var(--ink-3)' }}>{h.ecosystem}</span>
            </button>
          ))}
        </p>
      )}
      {hits && hits.length === 0 && !pkg && !mal && !busy && <p className="chart-sub">No package matching “{q.trim()}” is reported or blocked.</p>}
      {pkg && <PackageCard detail={pkg} meta={meta} />}
      {mal && <MalCard detail={mal} meta={meta} />}
    </section>
  )
}
