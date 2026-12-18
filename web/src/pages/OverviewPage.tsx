import { Meta } from '../api'
import { Filters } from '../filters'
import { useBrowse, useDrill } from '../browse'
import { FilterBar } from '../sections/FilterBar'
import { Hero } from '../sections/Hero'
import { CoverageSection } from '../sections/CoverageSection'
import { LagSection } from '../sections/LagSection'
import { LeadSection } from '../sections/LeadSection'
import { BeyondSection } from '../sections/BeyondSection'
import { UnblockedSection } from '../sections/UnblockedSection'
import { ReportsSection } from '../sections/ReportsSection'
import { BrowseSection } from '../sections/BrowseSection'
import { PackageLookup } from '../sections/PackageLookup'
import { StatusLine } from '../sections/StatusLine'

/**
 * The block list set against the MAL-ID database: how much of what the database reports is blocked, how soon,
 * how often the block came first, and what the list holds that the database does not. Each section says in a
 * line what it shows and links to the explanations page for how it is worked out.
 */
export function OverviewPage({ f, update, meta }: { f: Filters; update: (p: Partial<Filters>) => void; meta: Meta }) {
  const { b, set, replace } = useBrowse('reports')
  const drill = useDrill(replace)
  return (
    <>
      <FilterBar f={f} update={update} meta={meta} show={{ cls: true, reports: true }} />
      <Hero f={f} onDrill={drill} />
      <CoverageSection f={f} onDrill={drill} />
      <LagSection f={f} onDrill={drill} />
      <LeadSection f={f} onDrill={drill} />
      <BeyondSection f={f} onDrill={drill} />
      <UnblockedSection f={f} meta={meta} onDrill={drill} />
      <ReportsSection f={f} meta={meta} onDrill={drill} />
      <BrowseSection f={f} meta={meta} b={b} set={set} replace={replace} kind="reports" />
      <PackageLookup meta={meta} />
      <StatusLine />
    </>
  )
}
