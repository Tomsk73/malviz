import { Meta } from '../api'
import { Filters } from '../filters'
import { useBrowse, useDrill } from '../browse'
import { FilterBar } from '../sections/FilterBar'
import { Hero } from '../sections/Hero'
import { NoMalIdSection, WaitSection } from '../sections/AheadSections'
import { SignalsSection } from '../sections/SignalsSection'
import { CreditedSection } from '../sections/CreditedSection'
import { CoverageSection } from '../sections/CoverageSection'
import { LagSection } from '../sections/LagSection'
import { UnblockedSection } from '../sections/UnblockedSection'
import { ReportsSection } from '../sections/ReportsSection'
import { BrowseSection } from '../sections/BrowseSection'
import { PackageLookup } from '../sections/PackageLookup'
import { StatusLine } from '../sections/StatusLine'

/**
 * How well the block list protects, measured against the MAL-ID database. It leads with what the list blocks
 * that the database has no MAL-ID for, and how long a MAL-ID takes to follow where one does; names the MAL-IDs
 * Chainguard itself reported; then turns to what the database does report: how much of it is blocked, how soon,
 * and what is not. Each section says in a line
 * what it shows and links to the explanations page for how it is worked out.
 */
export function OverviewPage({ f, update, meta }: { f: Filters; update: (p: Partial<Filters>) => void; meta: Meta }) {
  const { b, set, replace } = useBrowse('blocks')
  const drill = useDrill(replace)
  return (
    <>
      <FilterBar f={f} update={update} meta={meta} show={{ cls: true, reports: true }} />
      <Hero f={f} onDrill={drill} />
      <NoMalIdSection f={f} onDrill={drill} />
      <WaitSection f={f} onDrill={drill} />
      <SignalsSection f={f} onDrill={drill} ahead />
      <CreditedSection f={f} meta={meta} onDrill={drill} />
      <CoverageSection f={f} onDrill={drill} />
      <LagSection f={f} onDrill={drill} />
      <UnblockedSection f={f} meta={meta} onDrill={drill} />
      <ReportsSection f={f} meta={meta} onDrill={drill} />
      <BrowseSection f={f} meta={meta} b={b} set={set} replace={replace} kind="blocks" />
      <PackageLookup meta={meta} />
      <StatusLine />
    </>
  )
}
