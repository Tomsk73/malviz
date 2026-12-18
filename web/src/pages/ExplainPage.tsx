import { ReactNode, createContext, useContext, useEffect } from 'react'
import { Meta, Source, Status, useGet } from '../api'
import { Topic as TopicId, topics } from '../explain'
import { date, dateTime, day, int } from '../format'
import { kindWords } from '../palette'
import { Left, Route, RouteLink, leftPage } from '../route'

/** The topics in the order they are set out, and the ones set under another. */
const contents: { id: TopicId; sub?: TopicId[] }[] = [
  { id: 'compared' },
  { id: 'counting' },
  { id: 'blocked' },
  { id: 'time-to-block', sub: ['live', 'ahead'] },
  { id: 'beyond', sub: ['classes'] },
  { id: 'unblocked' },
  { id: 'reports' },
  { id: 'list', sub: ['removed'] },
  { id: 'reporters', sub: ['public-lists'] },
  { id: 'records' },
  { id: 'sources' },
  { id: 'limits' },
]

/** Where a topic is shown: the id of its section's heading, on each page that has one. */
type Where = Partial<Record<'overview' | 'chainguard' | 'reporters', string>>
const pageName: Record<string, string> = { overview: 'the overview', chainguard: 'the block list page', reporters: 'the reporters page', report: 'the summary report' }

/** What every entry needs to know: the topic the page is open at, and the page it was opened from. */
const Page = createContext<{ topic?: string; left: Left | null }>({ left: null })

/** The way from an entry to what it explains: on the page the reader came from, as they left it, when it is there; on the first page that has it otherwise. */
function Shown({ where }: { where: Where }) {
  const { left } = useContext(Page)
  const from = left?.route.page as keyof Where | undefined
  const at = from ? where[from] : undefined
  const other = (Object.keys(where) as (keyof Where)[])[0]
  return (
    <p className="shown">
      {left && at
        ? <RouteLink to={left.route} at={at} back={left} className="explain-link">Show on {pageName[left.route.page]}</RouteLink>
        : <RouteLink to={{ page: other }} at={where[other]} className="explain-link">Show on {pageName[other]}</RouteLink>}
    </p>
  )
}

/** One entry: its heading, which a link from the dashboard arrives at, the way back to what it explains, and the explanation. */
function Entry({ id, where, children }: { id: TopicId; where?: Where; children: ReactNode }) {
  const { topic } = useContext(Page)
  return (
    <section className="topic" aria-labelledby={id}>
      <h2 id={id} tabIndex={-1} className={topic === id ? 'here' : undefined}>{topics[id]}</h2>
      {where && <Shown where={where} />}
      {children}
    </section>
  )
}

/** A heading inside an entry that a link from the dashboard arrives at. */
function Part({ id, where }: { id: TopicId; where?: Where }) {
  const { topic } = useContext(Page)
  return (
    <>
      <h3 id={id} tabIndex={-1} className={topic === id ? 'here' : undefined}>{topics[id]}</h3>
      {where && <Shown where={where} />}
    </>
  )
}

/** A reference to another entry, by its name. */
function See({ id }: { id: TopicId }) {
  return <a href={`#${id}`}>{topics[id]}</a>
}

/** One source as the configuration describes it, with when it was last loaded. */
function SourceNote({ s, status, run, children }: { s: Source; status: Status | null; run?: string; children?: ReactNode }) {
  const last = run ? status?.last_ok.find(r => r.source === run) : undefined
  const latest = run ? status?.runs.find(r => r.source === run) : undefined
  return (
    <div className="note">
      <h3>{s.homepage ? <a href={s.homepage} target="_blank" rel="noreferrer">{s.name}</a> : s.name}</h3>
      {s.notes && <p>{s.notes}</p>}
      {children}
      {run && (
        <p>
          {last ? <>Last loaded {dateTime(last.finished_at)}: {int(last.records)} records.</> : 'Not loaded yet.'}
          {latest?.status === 'failed' && <span className="error"> The last attempt, {dateTime(latest.started_at)}, failed: {latest.detail}</span>}
        </p>
      )}
    </div>
  )
}

/**
 * How every figure on the dashboard is worked out: one entry per topic in the dashboard's order, how each source
 * is read, and what none of it can show. The dashboard's sections link to their entries here, and each entry
 * links back to the section it explains.
 */
export function ExplainPage({ route, meta }: { route: Extract<Route, { page: 'explain' }>; meta: Meta }) {
  const left = leftPage()
  const { data: status } = useGet<Status>('/api/v1/status', {})
  useEffect(() => {
    // The page underneath keeps its own title for when it comes back.
    const before = document.title
    document.title = 'Explanations · malviz'
    return () => { document.title = before }
  }, [])

  const of = (kind: string) => meta.sources.filter(s => s.kind === kind)
  const served = meta.ecosystems.filter(e => e.served)
  const unserved = meta.ecosystems.filter(e => !e.served && e.reports > 0)
  const liveHow: Record<string, string> = { config: 'set in the configuration', bulk: 'derived from the last bulk import', first: 'derived from the first entry' }

  return (
    <Page.Provider value={{ topic: route.topic, left }}>
      <section className="hero explain-head" aria-labelledby="explain-h">
        <h2 id="explain-h">Explanations</h2>
        <p className="lede">
          What each figure on the dashboard counts, how it is worked out and what it leaves out. Every section of the dashboard links to its entry here.
        </p>
        {left && <p className="explain-back"><RouteLink to={left.route} back={left} className="explain-link">‹ Back to where you were on {pageName[left.route.page]}</RouteLink></p>}
      </section>

      <div className="explain">
        <nav className="explain-toc" aria-label="Topics">
          <ol>
            {contents.map(t => (
              <li key={t.id}>
                <a href={`#${t.id}`} aria-current={route.topic === t.id ? 'true' : undefined}>{topics[t.id]}</a>
                {t.sub && <ol>{t.sub.map(s => <li key={s}><a href={`#${s}`} aria-current={route.topic === s ? 'true' : undefined}>{topics[s]}</a></li>)}</ol>}
              </li>
            ))}
          </ol>
        </nav>

        <div className="explain-body">
          <Entry id="compared" where={{ overview: 'hero-h' }}>
            <p>
              Two public records of malicious packages are set side by side. The <b>MAL-ID database</b> is the OpenSSF Malicious Packages repository: reports with
              MAL- identifiers, contributed by several sources, each saying which package and which versions are malicious. The <b>block list</b> is the global
              list of versions and packages that Chainguard Libraries refuses to serve to anyone.
            </p>
            <p>
              The overview starts from the database and asks, of every report, whether the block list has what it reports, and when it first did. The block list
              page starts from the list and asks where its entries came from and whether the database has them.
            </p>
            <p>
              No vendor’s product is measured. Socket, Sonatype and JFrog appear only where a report of the database names them, and through one list JFrog
              published itself. See <See id="reporters" /> and <See id="limits" />.
            </p>
          </Entry>

          <Entry id="counting">
            <p>Everything is counted from two kinds of fact, rebuilt after every load.</p>
            <dl>
              <dt>A report</dt>
              <dd>
                One report of the database for one package. A report that covers several packages counts once for each. Withdrawn reports are loaded and left
                out of every figure.
              </dd>
              <dt>An entry of the block list</dt>
              <dd>
                One version of a package, or one whole package, that the list blocks. The list keeps a row for each source that flagged it; an entry is the
                version or package once, with the earliest of those rows as the time it was first blocked.
              </dd>
            </dl>
            <p>
              A package is matched by ecosystem and name, with names made comparable the way each registry compares them: PyPI names by the registry’s own
              rule (case, hyphens, underscores and dots are the same), NuGet, Go and crates.io names without regard to case, Maven names as group and artifact.
              A row of the list that names a MAL-ID is also matched to that report directly.
            </p>
            <h3>The filters at the top of the page</h3>
            <dl>
              <dt>Date range</dt>
              <dd>
                Read against a report by its date (see “From publication” below), and against the block list by the time an entry was added. Figures that
                describe the present state, such as <See id="unblocked" /> and the size of the list, say that the range does not apply to them.
              </dd>
              <dt>Ecosystem</dt>
              <dd>
                One ecosystem, in place of every ecosystem the block list covers{served.length > 0 && <>: {served.map(e => e.ecosystem).join(', ')}</>}.
                {unserved.length > 0 && <> The database also has reports for {unserved.map(e => `${e.ecosystem} (${int(e.reports)})`).join(', ')}, where the list has no entry at all.
                  They are left out of every share, since nothing there can be blocked; <See id="reports" /> counts them.</>}
              </dd>
              <dt>Reported by</dt>
              <dd>Only the reports a source contributed to. A report several sources contributed is kept under each of them.</dd>
              <dt>Class of block</dt>
              <dd>For figures about the block list itself: malware, greyware, unclassified, or every class. Reports of the database are all malware. See <See id="classes" />.</dd>
              <dt>Reports or Versions</dt>
              <dd>
                What is counted. By report, each report counts once per package, and is blocked only when everything it names is. By version, each version a
                report names counts on its own, at the time it was first reported; a report about all versions counts once.
              </dd>
              <dt>From publication or From database entry</dt>
              <dd>
                The moment a report is dated by, and that time to block is measured from. Publication is the date the report itself carries, which for a report
                taken over from another source is that source’s date and can be earlier than its arrival in the database. Database entry is when the database first
                took the report in. Publication is the default and the stricter of the two: it gives the block list less time.
              </dd>
            </dl>
          </Entry>

          <Entry id="blocked" where={{ overview: 'coverage-h' }}>
            <p>What the block list has today for a report, whenever the block was added.</p>
            <dl>
              <dt>Blocked</dt>
              <dd>
                Every version the report names is on the list, either as that version or under a block on the whole package. A report about all versions of a
                package is blocked when the whole package is.
              </dd>
              <dt>Partly blocked</dt>
              <dd>Some of the versions the report names are on the list and some are not; or the report is about all versions, and the list has versions of the package but not the package as a whole.</dd>
              <dt>Not blocked</dt>
              <dd>Nothing the report names is on the list.</dd>
            </dl>
            <p>
              The chart files each report under the month of its date and shows its status as of the last load, so a column for an old month can still change
              as blocks are added. Counting by version, a version is blocked or not, and “partly” is used only for a report about all versions.
            </p>
          </Entry>

          <Entry id="time-to-block" where={{ overview: 'lag-h' }}>
            <p>
              Time to block is the time from a report to the first block of what it reports: the earliest row of the list, from any source, for a version the
              report names or for the whole package. It is measured in hours and shown in whichever unit reads best.
            </p>
            <p>
              It is measured only on reports that are blocked and that were published after their ecosystem’s list went live. These are the <b>timed</b> reports.
              A block that was already on the list when the report was published is counted as <b>before the report</b> and takes no part in the median: a
              negative time would only flatter it. The median and the 90th percentile describe the blocks that followed their report.
            </p>
            <p>
              The bars split each band by what put the package on the list first: a verdict of Chainguard’s own, an import from the database, or a registry
              takedown. An import normally follows the report it was imported from. It can precede it where the report carries a publication date later than
              its arrival, or where the row came from the source that reads the database’s repository before a report is given its ID.
            </p>

            <Part id="live" where={{ chainguard: 'ecosystems-h' }} />
            <p>
              The block list began in May 2026, and each ecosystem’s list was first filled by importing the reports the database already had. Those rows carry
              the time of the import. Measured against a report from 2023, that would read as a time to block of three years, and against a report from the
              week before, as a week; neither is a detection time.
            </p>
            <p>
              So each ecosystem has a day from which its blocks can be timed. It is set in the configuration where the history is known, and derived otherwise:
              the day after the last day on which a twentieth or more of the ecosystem’s imported rows arrived at once (and at least a hundred), at least half
              of them for reports already more than a week old; or, where no such day exists, the day after the list’s first entry.
            </p>
            {served.length > 0 && (
              <ul>
                {served.map(e => <li key={e.ecosystem}><b>{e.ecosystem}</b>: {e.live_from ? <>live from {date(e.live_from)}, {liveHow[e.live_source] ?? e.live_source}</> : 'no day set'}.</li>)}
              </ul>
            )}
            <p>Reports published before that day still count as blocked or not. They are only left out of the timing, and the headline says how many.</p>

            <Part id="ahead" where={{ overview: 'lead-h' }} />
            <p>
              A timed report whose package was on the list before the report was published. The lead is the time from that first block to the report. The
              chart says how many of these blocks were verdicts of Chainguard’s own. One that is not comes from a row dated before the report’s own
              publication date, which happens when a report is published with a later date than its arrival.
            </p>
            <p>
              Measured from publication, a lead can be overstated where a reporter dates a report later than it was known; measured from database entry, it is
              the lead over the moment anyone could have imported it.
            </p>
          </Entry>

          <Entry id="beyond" where={{ overview: 'beyond-h', chainguard: 'beyond-h' }}>
            <p>
              An entry of the block list is <b>in the database</b> when a report that is not withdrawn covers that version or package, by name and version or
              by the MAL-ID its row names, or when a row imported from the database is there for it. Everything else is beyond the database: Chainguard blocks
              it and no public report says why.
            </p>
            <p>
              The first chart counts those entries by the month they were added, split by class, whatever the class filter says. The second follows Chainguard’s
              own verdicts by the month they were made:
            </p>
            <dl>
              <dt>Never reported</dt>
              <dd>The database has no report for it.</dd>
              <dt>Reported later</dt>
              <dd>The database reported it after Chainguard’s verdict. The median says how long after.</dd>
              <dt>Already reported</dt>
              <dd>The database had it first, or at the same moment.</dd>
            </dl>

            <Part id="classes" where={{ chainguard: 'signals-h' }} />
            <p>
              The list does not say what an entry is, so malviz reads it from the row. An entry is <b>greyware</b> when its description or one of its signals
              says so: unwanted but not harmful, such as spam packages. It is <b>malware</b> when its row names a report, when a signal says so, when it came
              from the database or a registry takedown, or when it carries any specific signal. A row of Chainguard’s own with only generic signals is
              <b> unclassified</b>. An entry flagged by several rows takes the gravest class among them.
            </p>
            <p>
              The class filter applies to figures about the block list. The comparison with the database is not affected: its reports are all malware, and
              greyware has no public counterpart to compare with. Signals are the reasons Chainguard’s analysis gives for a verdict; an entry with several
              counts under each.
            </p>
          </Entry>

          <Entry id="unblocked" where={{ overview: 'unblocked-h' }}>
            <p>
              Every report the database holds that is not blocked or only partly blocked, as of the last load. The date range does not apply. The ecosystem
              and “reported by” filters do.
            </p>
            <p>
              Reports are grouped by how long ago they were published. Those published before their ecosystem’s list went live are grouped apart: an import of
              old reports had the chance to pick them up once, where newer ones are picked up as they come. The second chart splits the same reports by the
              source whose report reached the database first, or by ecosystem.
            </p>
            <p>
              A report can be not blocked for reasons that are not a miss, for example when the registry has removed the package and there is nothing left to
              serve, or when the report writes a version differently from the list. Open one to see what the list has for its package.
            </p>
          </Entry>

          <Entry id="reports" where={{ overview: 'reports-h' }}>
            <p>
              What the database took in each month, by ecosystem or by the source that reported first. This is the volume every share above is a share of,
              and it counts every ecosystem, including those the block list does not cover. A month’s count is of reports dated in that month, so a source
              that back-dates its reports adds to months already past.
            </p>
          </Entry>

          <Entry id="list" where={{ chainguard: 'added-h' }}>
            <p>
              The block list is read from the Chainguard platform API as rows: a package, a version or the whole package, the source that flagged it, the time
              it was added, the MAL-ID it rests on if any, and the signals behind it. A version that Chainguard caught itself and that the database later
              reported has two rows, each with its own time.
            </p>
            <dl>
              {of('block_source').map(s => (
                <Frag key={s.id}><dt>{s.name}</dt><dd>{s.notes} Counted as {kindWords[String(s.rules.kind)] ?? String(s.rules.kind)}.</dd></Frag>
              ))}
            </dl>
            <p>
              The figures at the top of the block list page describe the list as it stands and ignore the date range. “Added per month” files each entry under
              the month it was first on the list, by any source. The tables by ecosystem, by source and by package also describe the list as it stands. The
              table by source counts rows, so its total is larger than the number of entries.
            </p>

            <Part id="removed" where={{ chainguard: 'browse-h' }} />
            <p>
              The API has no history of removals. malviz notices one by its absence: a row that was on the list at one full load and is gone at the next is
              marked as having left, with the time of the load that found it gone. It then stops counting anywhere, and the reports it covered go back to
              not blocked. Rows that came and went between two loads are never seen. Updates between full loads only add rows.
            </p>
          </Entry>

          <Entry id="reporters" where={{ reporters: 'origins-h' }}>
            <p>
              Each report of the database records the sources that contributed it and when each did. The first table groups the period’s reports by
              contributing source, with what the block list has for them and how soon. “First to report” counts the reports a source contributed before any other.
            </p>
            <p>
              The second table groups the reports that name a vendor: in the credits, as finder, or among the sites the report’s references point to. The words
              and sites looked for are in the configuration.
            </p>
            <p>
              <b>Neither table is a product’s block list.</b> A vendor named in a report found the package or wrote about it. Whether its product blocked the
              package, and when, is not public, and nothing here says anything about it. The figures show how the block list does on the reports a group of
              researchers produced, which is a statement about the block list.
            </p>

            <Part id="public-lists" where={{ reporters: 'lists-h' }} />
            <p>
              A list of malicious packages a vendor published itself is the nearest public thing to a product’s own view. One is loaded:
            </p>
            {of('public_list').map(s => (
              <p key={s.id}><b>{s.name}.</b> {s.notes}{typeof s.rules.frozen === 'string' && s.rules.frozen && <> Last entry: {day(s.rules.frozen)}.</>}</p>
            ))}
            <p>
              It names packages without versions, so a package counts as in the database when any report covers it, and as on the block list when anything
              of it is blocked. It ends before the block list began, so no time can be compared; and it holds only what that vendor’s researchers disclosed,
              which is far less than what a product blocks.
            </p>
          </Entry>

          <Entry id="records" where={{ overview: 'browse-h', chainguard: 'browse-h', reporters: 'browse-h' }}>
            <p>
              Every count on a chart opens the list of what it counted: select a bar, a column or a linked figure. The list states its filters in a line above
              the table and adds up to the count it was opened from. It narrows the filters at the top of the page and does not widen them, except where the
              chart itself counts across them, which the line says.
            </p>
            <dl>
              <dt>Reports</dt>
              <dd>Reports of the database with what the block list has for each. Open one for the report in full: who contributed it and when, each package it covers, and every row of the list for those packages.</dd>
              <dt>Block list entries</dt>
              <dd>Each version or whole package on the list once, with the sources that flagged it and the report behind it, if any. Open one for the package in full.</dd>
              <dt>Entries that left the list</dt>
              <dd>Rows found gone at a full load. See <See id="removed" />.</dd>
            </dl>
            <p>
              The lookup takes a package name or a MAL-ID. A package is shown with every report that covers it, every row the list has or had for it, and all of
              it in order of time, which is the quickest way to see whether a block came before or after a report.
            </p>
          </Entry>

          <Entry id="sources">
            <p>What is loaded, from where, and when it last was. The names and notes are the configuration’s.</p>
            <div className="notes">
              {of('reference').map(s => (
                <SourceNote key={s.id} s={s} status={status} run="mal">
                  <p>
                    {status && <>{int(status.counts.reports)} reports, {int(status.counts.withdrawn)} more withdrawn; the latest published {dateTime(status.counts.last_report)}. </>}
                    The whole repository is fetched and replaces what was stored. A report’s publication date is the one it carries; its arrival is the earliest
                    import time among its contributing sources.
                  </p>
                </SourceNote>
              ))}
              {of('blocklist').map(s => (
                <SourceNote key={s.id} s={s} status={status} run="blocklist">
                  <p>
                    {status && <>{int(status.counts.block_rows)} rows for {int(status.counts.block_entries)} versions and packages; the latest added {dateTime(status.counts.last_block)}. </>}
                    A full load reads the whole list and checks its count against the list’s own total; an update reads what was added since the last load, with
                    a day’s overlap. A load that comes back with under half of what is stored is refused.
                  </p>
                </SourceNote>
              ))}
              {of('public_list').map(s => <SourceNote key={s.id} s={s} status={status} run={s.id} />)}
              <div className="note">
                <h3>Sources that report to the database</h3>
                <dl>
                  {meta.origins.map(o => {
                    const s = of('origin').find(x => x.id === o.id)
                    return <Frag key={o.id}><dt>{s?.homepage ? <a href={s.homepage} target="_blank" rel="noreferrer">{s.name}</a> : s?.name ?? o.id}</dt><dd>{int(o.reports)} reports{s?.notes && <>. {s.notes}</>}</dd></Frag>
                  })}
                </dl>
              </div>
              <div className="note">
                <h3>Vendors looked for in the reports</h3>
                <dl>
                  {of('vendor').map(s => (
                    <Frag key={s.id}>
                      <dt>{s.name}</dt>
                      <dd>
                        Credits containing {(s.rules.credit as string[] | undefined ?? []).map(c => `“${c}”`).join(', ') || 'nothing'};
                        references to {(s.rules.hosts as string[] | undefined ?? []).join(', ') || 'no site'}
                      </dd>
                    </Frag>
                  ))}
                </dl>
              </div>
            </div>
          </Entry>

          <Entry id="limits">
            <ul>
              <li>
                <b>The block list has history from May 2026 only.</b> Nothing about earlier detection can be read from it, and what was imported in bulk
                since then carries the time of the import. Time to block leaves those out, which also means it rests on the recent months alone.
              </li>
              <li>
                <b>A block is a row on a list, not a refusal.</b> malviz reads the global list. It holds nothing about what any organization tried to install
                or was refused.
              </li>
              <li>
                <b>Greyware has no public counterpart.</b> Much of what Chainguard adds on its own verdict is greyware, which the database does not collect, so
                “beyond the database” is not a measure of what others miss. The block list page shows the split.
              </li>
              <li>
                <b>A vendor named in a report is not that vendor’s product.</b> It says who found or wrote about a package. What Socket, Sonatype Nexus or JFrog
                Artifactory block, and when, is not public, and comparing them would need their data and their consent.
              </li>
              <li>
                <b>JFrog’s public list is narrow and closed.</b> It names packages without versions, holds only what JFrog’s researchers disclosed, and ends
                before the block list began.
              </li>
              <li>
                <b>The database’s dates are its reporters’ dates.</b> A report can be dated before it reached the database or after the package was known.
                The two anchors bracket this; neither is the moment the package became dangerous, which would need the registry’s own publication time.
              </li>
              <li>
                <b>Removals are seen late.</b> A row removed from the list is noticed only at the next full load, and what came and went between two loads is never seen.
              </li>
              <li>
                <b>The classes are malviz’s reading.</b> The list does not label its entries; the split into malware, greyware and unclassified is worked out
                from signals and descriptions and can be wrong for a given entry.
              </li>
            </ul>
          </Entry>
        </div>
      </div>
    </Page.Provider>
  )
}

/** A term and its description as one keyed item of a list. */
function Frag({ children }: { children: ReactNode }) {
  return <>{children}</>
}
