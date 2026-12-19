import { Meta } from '../api'
import { Filters, presets, servedEcosystems, sourceName } from '../filters'
import { classLabel } from '../palette'
import { thisMonth, ymAdd } from '../format'

/**
 * The page-wide filters. `show` names the ones a page uses: the class of a block applies to figures about the
 * block list, the unit, the anchor and the reporting source to figures about reports.
 */
export function FilterBar({ f, update, meta, show }: {
  f: Filters; update: (p: Partial<Filters>) => void; meta: Meta; show: { cls?: boolean; reports?: boolean }
}) {
  const now = thisMonth()
  const preset = presets.find(p => f.to === now && f.from === ymAdd(now, -(p.months - 1)))?.id ?? 'custom'
  const ecosystems = servedEcosystems(meta)
  // An ecosystem the list does not cover can still be picked from a shared link; it stays in the list so it can be seen and cleared.
  if (f.ecosystem && !ecosystems.includes(f.ecosystem)) ecosystems.push(f.ecosystem)

  return (
    <div className="filters" role="region" aria-label="Filters">
      <label>
        <span className="sr-only">Date range</span>
        <select className="select" value={preset} onChange={e => {
          const p = presets.find(x => x.id === e.target.value)
          if (p) update({ from: ymAdd(now, -(p.months - 1)), to: now })
        }}>
          {presets.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          <option value="custom">Custom range</option>
        </select>
      </label>
      <label>from <input type="month" className="select" style={{ paddingRight: 10, backgroundImage: 'none' }} value={f.from} max={f.to} onChange={e => e.target.value && update({ from: e.target.value })} /></label>
      <label>to <input type="month" className="select" style={{ paddingRight: 10, backgroundImage: 'none' }} value={f.to} min={f.from} max={now} onChange={e => e.target.value && update({ to: e.target.value })} /></label>
      <span className="divider" />
      <label>
        <span className="sr-only">Ecosystem</span>
        <select className="select" value={f.ecosystem} onChange={e => update({ ecosystem: e.target.value })}>
          <option value="">Every ecosystem</option>
          {ecosystems.map(e => <option key={e} value={e}>{e}</option>)}
        </select>
      </label>
      {show.reports && (
        <label title="Only the reports this source contributed to">
          <span className="sr-only">Reported by</span>
          <select className="select" value={f.origin} onChange={e => update({ origin: e.target.value })}>
            <option value="">Reported by anyone</option>
            {meta.origins.map(o => <option key={o.id} value={o.id}>{sourceName(meta, 'origin', o.id)}</option>)}
            <option value="unrecorded">Origin not recorded</option>
          </select>
        </label>
      )}
      {show.cls && (
        <label title="What the block list's own entries are counted as. Reports of the database are all malware.">
          <span className="sr-only">Class of block</span>
          <select className="select" value={f.cls} onChange={e => update({ cls: e.target.value as Filters['cls'] })}>
            {(['malware', 'greyware', 'unclassified', 'all'] as const).map(c => <option key={c} value={c}>{c === 'all' ? 'Blocks of every class' : `${classLabel[c]} blocks`}</option>)}
          </select>
        </label>
      )}
      <span className="spacer" />
      {show.reports && (
        <>
          <span className="seg" role="group" aria-label="Count by">
            <button type="button" aria-pressed={f.unit === 'report'} onClick={() => update({ unit: 'report' })} title="Each report once per package it covers: blocked when every version it names is">Reports</button>
            <button type="button" aria-pressed={f.unit === 'version'} onClick={() => update({ unit: 'version' })} title="Each version a report names, dated by when it was first reported">Versions</button>
          </span>
          <span className="seg" role="group" aria-label="Date a report">
            <button type="button" aria-pressed={f.anchor === 'published'} onClick={() => update({ anchor: 'published' })} title="Date a report by its own publication date, which can be before it reached the database. The wait for a MAL-ID ends there and time to block starts there.">By publication date</button>
            <button type="button" aria-pressed={f.anchor === 'imported'} onClick={() => update({ anchor: 'imported' })} title="Date a report by when the database first took it in, which is when its MAL-ID came to exist">By database entry</button>
          </span>
        </>
      )}
    </div>
  )
}
