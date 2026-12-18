import { useEffect } from 'react'
import { BlocksSummary, Meta, useGet } from '../api'
import { Filters, apiParams } from '../filters'
import { useBrowse, useDrill } from '../browse'
import { date, dateTime } from '../format'
import { FilterBar } from '../sections/FilterBar'
import { ListEcosystems, ListSources, ListSummary } from '../sections/ListSections'
import { BlocksMonthlySection } from '../sections/BlocksMonthlySection'
import { BeyondSection } from '../sections/BeyondSection'
import { SignalsSection } from '../sections/SignalsSection'
import { PackagesSection } from '../sections/PackagesSection'
import { BrowseSection } from '../sections/BrowseSection'
import { StatusLine } from '../sections/StatusLine'

/**
 * The block list on its own: its size, what was added each month and from where, what Chainguard's own
 * verdicts say, and the list by ecosystem, by source and by package. Every count leads to the entries behind it.
 */
export function ChainguardPage({ f, update, meta }: { f: Filters; update: (p: Partial<Filters>) => void; meta: Meta }) {
  const { b, set, replace } = useBrowse('blocks')
  const drill = useDrill(replace)
  const summary = useGet<BlocksSummary>('/api/v1/blocks/summary', apiParams(f))
  useEffect(() => {
    document.title = 'The block list · malviz'
    return () => { document.title = 'malviz' }
  }, [])
  return (
    <>
      <header className="distro-head" style={{ ['--c' as string]: 'var(--s1)' }}>
        <h2><i />The Chainguard Libraries block list</h2>
        <p>
          The global list of versions and packages Chainguard Libraries refuses to serve
          {meta.span.first_block && <>, with entries from {date(meta.span.first_block)} to {dateTime(meta.span.last_block)}</>}. It holds no record of what any
          one organization was refused.
        </p>
      </header>
      <FilterBar f={f} update={update} meta={meta} show={{ cls: true }} />
      <ListSummary f={f} s={summary} onDrill={drill} />
      <BlocksMonthlySection f={f} meta={meta} onDrill={drill} />
      <BeyondSection f={f} onDrill={drill} />
      <SignalsSection f={f} onDrill={drill} />
      <ListEcosystems f={f} s={summary} meta={meta} update={update} />
      <ListSources s={summary} meta={meta} onDrill={drill} />
      <PackagesSection f={f} meta={meta} />
      <BrowseSection f={f} meta={meta} b={b} set={set} replace={replace} kind="blocks" />
      <StatusLine />
    </>
  )
}
