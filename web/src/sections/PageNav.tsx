import { Route, RouteLink, leftPage } from '../route'

const pages: { to: Route; label: string }[] = [
  { to: { page: 'overview' }, label: 'Ahead of the MAL-ID database' },
  { to: { page: 'chainguard' }, label: 'The block list' },
  { to: { page: 'reporters' }, label: 'Reporters and vendors' },
]

/** The links between the pages, at the top of every page. */
export function PageNav({ route }: { route: Route }) {
  const left = route.page === 'explain' ? leftPage() : null
  return (
    <nav className="distro-nav" aria-label="Pages">
      {left && <RouteLink to={left.route} back={left} className="back">‹ Back</RouteLink>}
      {pages.map(p => (
        <RouteLink key={p.to.page} to={p.to} className="chip" aria-current={route.page === p.to.page ? 'page' : undefined}>{p.label}</RouteLink>
      ))}
      <RouteLink to={{ page: 'report' }} className="chip aside-link" aria-current={route.page === 'report' ? 'page' : undefined}>Summary report</RouteLink>
      <RouteLink to={{ page: 'explain' }} className="chip" aria-current={route.page === 'explain' ? 'page' : undefined}>Explanations</RouteLink>
    </nav>
  )
}
