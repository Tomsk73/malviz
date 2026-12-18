import { CoverageSummary, useGet } from '../api'
import { Filters, anchorWords, apiParams, unitNoun } from '../filters'
import { Drill } from '../browse'
import { duration, durationParts, int, monthLabel, share } from '../format'
import { ExplainLink } from '../explain'

/** The headline: how much of the database is blocked, how much of it before the report, and how soon the rest. */
export function Hero({ f, onDrill }: { f: Filters; onDrill: Drill }) {
  const { data, loading, error } = useGet<CoverageSummary>('/api/v1/coverage/summary', apiParams(f))
  const s = data?.summary
  const range = `${monthLabel(f.from)} to ${monthLabel(f.to)}`
  const after = s ? s.timed - s.before : 0
  const [median, medianUnit] = durationParts(s?.median_hours)
  const unserved = data?.unserved ?? []
  const left = unserved.reduce((n, u) => n + u.n, 0)

  return (
    <section className="summary" aria-labelledby="hero-h">
      <div className="hero" style={{ paddingTop: 8 }}>
        <h2 id="hero-h" style={{ maxWidth: '30ch' }}>How much of the MAL-ID database Chainguard Libraries blocks, and how soon</h2>
        <p className="lede">
          {s ? <>{int(s.total)} {unitNoun(f, s.total)} of malicious packages</> : 'Reports of malicious packages'} {f.anchor === 'published' ? 'published' : 'entered in the database'} {range}
          {f.ecosystem ? `, ${f.ecosystem}` : ', in the ecosystems the block list covers'}, set against Chainguard’s global block list. <ExplainLink topic="compared" />
        </p>
      </div>
      {error && <p className="error">Could not load the summary: {error}</p>}
      <div className="tiles" style={loading ? { opacity: 0.55 } : undefined}>
        <div className="tile lead">
          <p className="t-label">Blocked</p>
          <p className="t-value">{s ? share(s.blocked, s.total) : '–'}</p>
          <p className="t-note">
            {s && <>
              <button type="button" className="link" onClick={() => onDrill({ status: 'blocked' })}>{int(s.blocked)}</button> of {int(s.total)} {unitNoun(f, s.total)}.{' '}
              <button type="button" className="link" onClick={() => onDrill({ status: 'partial' })}>{int(s.partial)}</button> more partly blocked,{' '}
              <button type="button" className="link" onClick={() => onDrill({ status: 'open' })}>{int(s.open)}</button> not blocked.
            </>}
          </p>
        </div>
        <div className="tile lead">
          <p className="t-label">Blocked before the report</p>
          <p className="t-value">{s ? share(s.before, s.timed) : '–'}</p>
          <p className="t-note">
            {s && <>
              <button type="button" className="link" onClick={() => onDrill({ timed: 'true', band: 'before' })}>{int(s.before)}</button> of the {int(s.timed)} blocked {unitNoun(f, s.timed)} that
              can be timed{s.before > 0 && <>, a median of {duration(s.median_lead_hours)} ahead</>}. <ExplainLink topic="ahead" />
            </>}
          </p>
        </div>
        <div className="tile lead">
          <p className="t-label">Median time to block</p>
          <p className="t-value">{median}{medianUnit && <small> {medianUnit}</small>}</p>
          <p className="t-note">
            {s && <>
              From {anchorWords(f)}, for the {int(after)} blocked after it; 90% within {duration(s.p90_hours)}. <ExplainLink topic="time-to-block" />
            </>}
          </p>
        </div>
      </div>
      {s && (s.untimed > 0 || left > 0) && (
        <p className="rank-foot">
          {s.untimed > 0 && <>
            <button type="button" className="link" onClick={() => onDrill({ status: 'blocked', timed: 'false' })}>{int(s.untimed)}</button> blocked {unitNoun(f, s.untimed)} are
            not timed: they were published before their ecosystem’s list went live, so the time of their block is the time of an import. <ExplainLink topic="live" />{' '}
          </>}
          {left > 0 && <>
            Left out of every figure: {unserved.map(u => `${int(u.n)} for ${u.ecosystem}`).join(', ')}, which the block list does not cover.
          </>}
        </p>
      )}
    </section>
  )
}
