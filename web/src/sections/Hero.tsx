import { Beyond, CoverageSummary, useGet } from '../api'
import { Filters, apiParams, unitNoun } from '../filters'
import { Drill } from '../browse'
import { duration, durationParts, int, monthLabel, share } from '../format'
import { ExplainLink } from '../explain'
import { classWords } from './AheadSections'

/**
 * The headline: how much Chainguard blocks that has no MAL-ID, how long a MAL-ID takes to follow where one does,
 * and how much of what the database does report is blocked.
 */
export function Hero({ f, onDrill }: { f: Filters; onDrill: Drill }) {
  const params = apiParams(f)
  const ahead = useGet<Beyond>('/api/v1/beyond/monthly', params)
  const coverage = useGet<CoverageSummary>('/api/v1/coverage/summary', params)
  const a = ahead.data?.summary
  const c = coverage.data?.summary
  const range = `${monthLabel(f.from)} to ${monthLabel(f.to)}`
  const first = a ? a.none + a.later : 0
  const [median, medianUnit] = durationParts(a?.median_hours)
  const error = ahead.error ?? coverage.error

  return (
    <section className="summary" aria-labelledby="hero-h">
      <div className="hero" style={{ paddingTop: 8 }}>
        <h2 id="hero-h" style={{ maxWidth: '26ch' }}>What Chainguard Libraries blocks before it has a MAL-ID</h2>
        <p className="lede">
          Versions and packages added to Chainguard’s block list {range}{f.ecosystem ? `, ${f.ecosystem}` : ''}, {classWords(f)}, set against the OpenSSF Malicious
          Packages database, the public record that gives malicious packages their MAL-IDs.
          {a && first > 0 && <> {int(first)} of them had no MAL-ID when Chainguard began blocking them, and {share(a.none, first)} of those still have none.</>}
          {' '}<ExplainLink topic="compared" />
        </p>
      </div>
      {error && <p className="error">Could not load the summary: {error}</p>}
      <div className="tiles">
        <div className="tile lead" style={ahead.loading ? { opacity: 0.55 } : undefined}>
          <p className="t-label">Blocked, and still no MAL-ID</p>
          <p className="t-value">{a ? int(a.none) : '–'}</p>
          <p className="t-note">
            {a && <>
              <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', database: 'beyond' })}>{int(a.none)}</button> versions and whole packages,
              of {int(a.none_packages)} packages, that the database has no report for today.
              {a.none > 0 && <> {share(a.none_own, a.none)} are on the list by Chainguard’s own verdict.</>} <ExplainLink topic="beyond" />
            </>}
          </p>
        </div>
        <div className="tile lead" style={ahead.loading ? { opacity: 0.55 } : undefined}>
          <p className="t-label">Median head start over the MAL-ID</p>
          <p className="t-value">{median}{medianUnit && <small> {medianUnit}</small>}</p>
          <p className="t-note">
            {a && (a.later > 0
              ? <>
                  <button type="button" className="link" onClick={() => onDrill({ kind: 'blocks', database: 'later' })}>{int(a.later)}</button> more were blocked before the database
                  reported them. Half of the reports followed within {duration(a.median_hours)}; one in ten took more than {duration(a.p90_hours)}. <ExplainLink topic="wait" />
                </>
              : <>Nothing blocked in this period was reported in the database afterwards. <ExplainLink topic="wait" /></>)}
          </p>
        </div>
        <div className="tile lead" style={coverage.loading ? { opacity: 0.55 } : undefined}>
          <p className="t-label">Of the database’s {unitNoun(f, 2)}, blocked</p>
          <p className="t-value">{c ? share(c.blocked, c.total) : '–'}</p>
          <p className="t-note">
            {c && <>
              <button type="button" className="link" onClick={() => onDrill({ kind: 'reports', status: 'blocked' })}>{int(c.blocked)}</button> of {int(c.total)} {unitNoun(f, c.total)}{' '}
              {f.anchor === 'published' ? 'published' : 'entered in the database'} in the period;{' '}
              <button type="button" className="link" onClick={() => onDrill({ kind: 'reports', status: 'unblocked' })}>{int(c.partial + c.open)}</button> not fully blocked.
              {c.median_hours != null && <> Where the report came first, the block followed in a median of {duration(c.median_hours)}.</>} <ExplainLink topic="blocked" />
            </>}
          </p>
        </div>
      </div>
    </section>
  )
}
