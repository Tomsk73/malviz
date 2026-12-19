import { BlocksSummary, Loaded, Meta } from '../api'
import { Filters, sourceName } from '../filters'
import { Drill } from '../browse'
import { classLabel, classes, ecosystemColor, kindLabel } from '../palette'
import { date, dateTime, int, share } from '../format'
import { ExplainLink } from '../explain'
import { Section } from './Section'

const liveHow: Record<string, string> = {
  config: 'set in the configuration', bulk: 'the day after the last bulk import', first: 'the day after the first entry',
}

/** The block list as it stands: its size, how much of it is Chainguard's own work, and how much of it the database has. */
export function ListSummary({ f, s, onDrill }: { f: Filters; s: Loaded<BlocksSummary>; onDrill: Drill }) {
  const t = s.data?.summary
  const cls = f.cls === 'all' ? 'of every class' : `counted as ${classLabel[f.cls].toLowerCase()}`
  const byClass = s.data?.by_class ?? []
  const removed = s.data?.removed
  // Everything below is the list as it is now, whatever the date range.
  const all = { anyDate: true } as const
  // An entry that rests only on a report since withdrawn has no report now, but was blocked because it had one.
  const none = t ? t.entries - t.in_database - t.on_withdrawn : 0
  return (
    <section className="summary" aria-labelledby="list-h">
      <h2 id="list-h" className="sr-only" tabIndex={-1}>The list as it stands</h2>
      <p className="lede">
        What Chainguard Libraries refuses to serve{f.ecosystem ? ` for ${f.ecosystem}` : ''}, {cls}, as of the last load. The date range does not apply to these figures. <ExplainLink topic="list" />
      </p>
      {s.error && <p className="error">Could not load the block list: {s.error}</p>}
      <div className="tiles" style={s.loading ? { opacity: 0.55 } : undefined}>
        <div className="tile lead">
          <p className="t-label">On the block list</p>
          <p className="t-value">{t ? int(t.entries) : '–'}</p>
          <p className="t-note">
            {t && <>
              <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', scope: 'version', ...all })}>{int(t.versions)}</button> versions
              and <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', scope: 'package', ...all })}>{int(t.whole_packages)}</button> whole
              packages, of {int(t.packages)} packages. First entry {date(t.first_blocked)}, latest {dateTime(t.last_blocked)}.
            </>}
          </p>
        </div>
        <div className="tile lead">
          <p className="t-label">By Chainguard’s own verdict</p>
          <p className="t-value">{t ? share(t.own, t.entries) : '–'}</p>
          <p className="t-note">
            {t && <>
              {int(t.own)} entries carry a verdict of Chainguard’s own; for{' '}
              <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', firstKind: 'own', ...all })}>{int(t.own_first)}</button> it
              was the first thing to put them on the list. {int(t.reference)} carry an import from the database{t.takedown > 0 && <>, {int(t.takedown)} a registry takedown</>}.
            </>}
          </p>
        </div>
        <div className="tile lead">
          <p className="t-label">With no MAL-ID</p>
          <p className="t-value">{t ? share(none, t.entries) : '–'}</p>
          <p className="t-note">
            {t && <>
              <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', database: 'beyond', ...all })}>{int(none)}</button> entries
              have no report in the MAL-ID database; <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', database: 'listed', ...all })}>{int(t.in_database)}</button> do.
              {t.on_withdrawn > 0 && <>{' '}<button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', database: 'withdrawn', ...all })}>{int(t.on_withdrawn)}</button> rest on a report since withdrawn.</>}
              {' '}<ExplainLink topic="beyond" />
            </>}
          </p>
        </div>
      </div>
      <p className="rank-foot">
        Every class{f.ecosystem ? ` for ${f.ecosystem}` : ''}:{' '}
        {classes.map((c, i) => {
          const row = byClass.find(x => x.class === c)
          return (
            <span key={c}>{i > 0 && ', '}
              <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', cls: c, ...all })}>{int(row?.entries ?? 0)}</button> {classLabel[c].toLowerCase()}
            </span>
          )
        })}. <ExplainLink topic="classes" />
        {removed && removed.rows > 0 && <>
          {' '}<button type="button" className="link" onClick={() => onDrill({ kind: 'removed', cls: 'all' })}>{int(removed.rows)}</button> rows have left the list since malviz first saw them,
          the latest found gone {dateTime(removed.last_removed)}. <ExplainLink topic="removed" />
        </>}
      </p>
    </section>
  )
}

/** The list by ecosystem, with the day from which each one's blocks can be timed. */
export function ListEcosystems({ f, s, meta, update }: { f: Filters; s: Loaded<BlocksSummary>; meta: Meta; update: (p: Partial<Filters>) => void }) {
  const rows = s.data?.by_ecosystem ?? []
  const reports = (eco: string) => meta.ecosystems.find(e => e.ecosystem === eco)?.reports ?? 0
  return (
    <Section id="ecosystems" title="By ecosystem" explain="live"
      lede="What the list holds for each ecosystem, and the day its list went live: time to block is measured for reports published from then on. Select an ecosystem to narrow the whole page to it."
      tools={f.ecosystem ? <button type="button" className="btn" onClick={() => update({ ecosystem: '' })}>Show every ecosystem</button> : undefined}>
      <div className={`table-wrap breakdown${s.loading ? ' loading' : ''}`}>
        <table className="data">
          <caption className="sr-only">The block list by ecosystem</caption>
          <thead>
            <tr>
              <th scope="col">Ecosystem</th><th scope="col" className="num">Entries</th><th scope="col" className="num">Versions</th>
              <th scope="col" className="num">Whole packages</th><th scope="col" className="num">Packages</th>
              <th scope="col" className="num" title="Entries that carry a verdict of Chainguard’s own">Own verdicts</th>
              <th scope="col" className="num" title="Entries a report of the database covers">In the database</th>
              <th scope="col" className="num" title="Reports the database holds for this ecosystem">Reports</th>
              <th scope="col">First entry</th><th scope="col">Live from</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.ecosystem}>
                <td>
                  <span className="dname" style={{ ['--c' as string]: ecosystemColor(r.ecosystem) }}><i />
                    <button type="button" className="link" aria-pressed={f.ecosystem === r.ecosystem} title={`Narrow the page to ${r.ecosystem}`}
                      onClick={() => update({ ecosystem: f.ecosystem === r.ecosystem ? '' : r.ecosystem })}>{r.ecosystem}</button>
                  </span>
                </td>
                <td className="num">{int(r.entries)}</td><td className="num">{int(r.versions)}</td><td className="num">{int(r.whole_packages)}</td>
                <td className="num">{int(r.packages)}</td>
                <td className="num">{int(r.own)} <span className="more">({share(r.own, r.entries)})</span></td>
                <td className="num">{int(r.in_database)} <span className="more">({share(r.in_database, r.entries)})</span></td>
                <td className="num">{int(reports(r.ecosystem))}</td>
                <td>{date(r.first_blocked)}</td>
                <td title={liveHow[r.live_source]}>{r.live_from ? <>{date(r.live_from)} <span className="more">· {liveHow[r.live_source] ?? r.live_source}</span></> : <span className="more">–</span>}</td>
              </tr>
            ))}
            {rows.length === 0 && !s.loading && <tr><td colSpan={10} className="none">The block list holds nothing for this selection.</td></tr>}
            {rows.length === 0 && s.loading && <tr><td colSpan={10} className="none">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

/** The list row by row: one row per source that flagged a version or a package. */
export function ListSources({ s, meta, onDrill }: { s: Loaded<BlocksSummary>; meta: Meta; onDrill: Drill }) {
  const rows = s.data?.by_source ?? []
  const total = rows.reduce((n, r) => n + r.rows, 0)
  return (
    <Section id="sources" title="By source" explain="list"
      lede="The list keeps one row for each source that flagged a version or a package, so something Chainguard caught itself and the database later reported has two. Select a source to list what it flagged.">
      <div className={`table-wrap breakdown${s.loading ? ' loading' : ''}`}>
        <table className="data">
          <caption className="sr-only">Rows of the block list by source</caption>
          <thead>
            <tr>
              <th scope="col">Source</th><th scope="col">What it is</th><th scope="col" className="num">Rows</th><th scope="col" className="num">Share of rows</th>
              <th scope="col">First</th><th scope="col">Latest</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.source}>
                <td><button type="button" className="link" title={`List what ${r.source} flagged`} onClick={() => onDrill({ kind: 'blocks', source: r.source, anyDate: true })}>{sourceName(meta, 'block_source', r.source)}</button></td>
                <td>{kindLabel[r.kind] ?? r.kind}</td>
                <td className="num">{int(r.rows)}</td><td className="num">{share(r.rows, total)}</td>
                <td>{date(r.first_blocked)}</td><td>{dateTime(r.last_blocked)}</td>
              </tr>
            ))}
            {rows.length === 0 && !s.loading && <tr><td colSpan={6} className="none">The block list holds nothing for this selection.</td></tr>}
            {rows.length === 0 && s.loading && <tr><td colSpan={6} className="none">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
    </Section>
  )
}
