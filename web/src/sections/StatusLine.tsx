import { Status, useGet } from '../api'
import { dateTime, int } from '../format'
import { ExplainLink } from '../explain'

const loadName: Record<string, string> = { mal: 'MAL-ID database', blocklist: 'block list', aggregate: 'figures rebuilt' }

/** What is loaded and when it last was, at the foot of a page. */
export function StatusLine() {
  const { data } = useGet<Status>('/api/v1/status', {})
  if (!data) return null
  const c = data.counts
  const ok = (source: string) => data.last_ok.find(r => r.source === source)
  const failed = data.runs.filter(r => r.status === 'failed')
  const mal = ok('mal'), list = ok('blocklist')
  return (
    <p className="status-line">
      MAL-ID database: {int(c.reports)} reports{c.withdrawn > 0 && `, ${int(c.withdrawn)} more withdrawn`}{mal && `, loaded ${dateTime(mal.finished_at)}`}.{' '}
      Block list: {int(c.block_rows)} rows for {int(c.block_entries)} versions and packages{list ? `, ${list.mode === 'incremental' ? 'updated' : list.mode === 'file' ? 'loaded from a file' : 'loaded in full'} ${dateTime(list.finished_at)}` : ', not loaded yet'}
      {c.removed_rows > 0 && `; ${int(c.removed_rows)} rows have left it`}.{' '}
      {failed.map(r => <span key={r.source} className="error">The last load of the {loadName[r.source] ?? r.source} failed ({dateTime(r.started_at)}). </span>)}
      <ExplainLink topic="sources">How each source is read</ExplainLink>
    </p>
  )
}
