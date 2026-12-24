import { ReactNode } from 'react'
import { RouteLink } from './route'

/**
 * The topics of the explanations page, by the id each one's heading has there, in the order they are set out.
 * The dashboard keeps one line under each section and links to the topic that explains it.
 */
export const topics = {
  compared: 'What is compared',
  counting: 'What is counted',
  beyond: 'Blocked with no MAL-ID',
  wait: 'How long until a MAL-ID follows',
  signals: 'Signals of a verdict',
  credited: 'MAL-IDs reported by Chainguard',
  classes: 'Malware and greyware',
  blocked: 'Blocked, partly blocked, not blocked',
  'time-to-block': 'Time to block',
  live: 'When a list went live',
  ahead: 'Blocked before the report',
  unblocked: 'Not blocked right now',
  reports: 'Reports published per month',
  list: 'The block list',
  removed: 'Entries that left the list',
  reporters: 'Who reported, and who is named',
  'public-lists': 'Public lists',
  records: 'The record list',
  sources: 'How each source is read',
  limits: 'What this cannot show',
} as const
export type Topic = keyof typeof topics

/**
 * A link to one topic of the explanations page. It reads "Explanation" unless given words of its own, and names
 * its topic to a screen reader, since a page has many of them.
 */
export function ExplainLink({ topic, children }: { topic: Topic; children?: ReactNode }) {
  const name = `Explanation: ${topics[topic]}`
  return (
    <RouteLink to={{ page: 'explain', topic }} className="explain-link" title={name} aria-label={children ? undefined : name}>
      {children ?? 'Explanation'}
    </RouteLink>
  )
}
