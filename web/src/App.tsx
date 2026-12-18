import { useState } from 'react'
import { Meta, useGet } from './api'
import { useFilters } from './filters'
import { dateTime } from './format'
import { Route, RouteLink, useArrival, useRoute } from './route'
import { OverviewPage } from './pages/OverviewPage'
import { ChainguardPage } from './pages/ChainguardPage'
import { ReportersPage } from './pages/ReportersPage'
import { ReportPage } from './pages/ReportPage'
import { ExplainPage } from './pages/ExplainPage'
import { PageNav } from './sections/PageNav'

export default function App() {
  const [f, update] = useFilters()
  const route = useRoute()
  const { data: meta, error, asOf } = useGet<Meta>('/api/v1/meta', {})
  // There is something to show once the MAL-ID database is loaded; the block list may still be on its way.
  const ready = !!meta && meta.ecosystems.some(e => e.reports > 0)
  const noBlocks = ready && !meta.ecosystems.some(e => e.served)

  // The explanations are read over the page they were opened from. That page stays as it is, out of sight,
  // so going back to it shows it at once, as it was left, with nothing to load again.
  const explaining = route.page === 'explain'
  const [under, setUnder] = useState<Route | null>(null)
  if (!explaining && under !== route) setUnder(route)
  const shown = explaining ? under : route
  useArrival(route, ready)

  return (
    <main className="page">
      <header className="masthead">
        <h1><RouteLink to={{ page: 'overview' }}>malviz</RouteLink><span>What Chainguard Libraries blocks, against the MAL-ID database</span></h1>
        <div className="asof">{asOf ? <>Data as of <b>{dateTime(asOf)}</b></> : error ? <span className="error">API unavailable: {error}</span> : 'Loading…'}</div>
      </header>
      {ready && <PageNav route={route} />}
      {noBlocks && (
        <p className="kev-notice">
          The block list has not been loaded yet, so no ecosystem counts as covered and every figure that rests on the list is empty.
          Run <code>ingest blocklist</code> with a Chainguard login, then reload this page.
        </p>
      )}
      {ready && shown && (
        <div className={explaining ? 'kept away' : 'kept'} inert={explaining}>
          {shown.page === 'chainguard'
            ? <ChainguardPage f={f} update={update} meta={meta} />
            : shown.page === 'reporters'
              ? <ReportersPage f={f} update={update} meta={meta} />
              : shown.page === 'report'
                ? <ReportPage f={f} update={update} meta={meta} />
                : <OverviewPage f={f} update={update} meta={meta} />}
        </div>
      )}
      {ready && explaining && <ExplainPage route={route} meta={meta} />}
      {meta && !ready && (
        <p className="empty-note">Nothing has been loaded yet. Run the ingest job (<code>ingest all</code>), then reload this page.</p>
      )}
    </main>
  )
}
