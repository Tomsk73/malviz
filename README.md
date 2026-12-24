# malviz

malviz shows how effective the malware blocking of Chainguard Libraries is, by
setting what it blocks against the public record of malicious packages. It
leads with two questions: how much Chainguard blocks that has no MAL-ID, and
how long a MAL-ID takes to follow once Chainguard has begun blocking. Behind
those it shows how much of what is publicly reported Chainguard blocks, and
how soon after the report.

It follows the pattern of [vulnviz](https://github.com/Tomsk73/vulnviz): a Go
ingest job, a Go REST API over PostgreSQL, and a React dashboard with
hand-rolled SVG charts, each in its own image on a Chainguard base.

**The dashboard is written to be shown to customers.** The loads behind it
are not: the ingest reads Chainguard's block list with the login of whoever
runs it. The Reporters and vendors page names other vendors, from public
records only; read [Known limitations](#known-limitations) before showing
that page outside Chainguard.

Two records are compared:

- **The MAL-ID database**: the [OpenSSF Malicious Packages](https://github.com/ossf/malicious-packages)
  repository. Its reports are OSV records with `MAL-` identifiers, the same
  identifiers Chainguard's block list names. About 243,000 reports when malviz
  was built (December 2026), nine in ten of them for npm.
- **The block list**: the global list of versions and whole packages that
  Chainguard Libraries refuses to serve, read from the Chainguard platform API.

No vendor's product is measured. Socket, Sonatype (Nexus) and JFrog
(Artifactory) publish no list of what their products block, so they appear
only through public records: reports of the database that credit or cite them,
and one list of disclosures JFrog published itself. See
[Known limitations](#known-limitations).

## What it shows

Every section says in one line what it shows and links to the explanations
page, which says how the figure is worked out. Every count on a chart opens
the list of records behind it, and the list adds up to the count.

**Ahead of the MAL-ID database** (`/`)

| Section | Question |
| --- | --- |
| Headline | Entries blocked that still have no MAL-ID; the median head start over the MAL-ID where one followed; the share of the database's reports that is blocked |
| Blocked with no MAL-ID | What was blocked before the database had any report, by the month of the block and by ecosystem: still no MAL-ID, or given one since |
| How long until a MAL-ID follows | From the block to the database's first report, in bands; and how long the entries still without a MAL-ID have been blocked |
| What Chainguard's analysis saw in them | The signals of Chainguard's own verdicts on what had no MAL-ID when it was blocked |
| MAL-IDs reported by Chainguard | The reports that credit Chainguard: how many, how many the block list had before the report and by how long; then each one with what it covers, when it was first blocked, the date of the report, who else reported it and the signals of Chainguard's verdict |
| What the database reports | Reports by month: blocked, partly blocked, not blocked |
| When the report comes first: time to block | From the report to the first block, in bands, split by what blocked first; median and 90th percentile by month; how many reports were already blocked when published |
| Not blocked right now | Reports the list does not fully cover today, by age, first reporter and ecosystem |
| Reports published per month | The database's own volume, by ecosystem or first reporter |
| Browse, and look up | The records behind any count, opening on the block list's entries; one package or one report in full, in order of time |

**The block list** (`/chainguard`): its size as it stands, what was added each
month (by what blocked first, by class, by ecosystem, with a MAL-ID or without),
the signals of Chainguard's own verdicts, and the list by ecosystem, by source
and by package. Rows that have left the list are listed too.

**Reporters and vendors** (`/reporters`): the period's reports by the source
that contributed them, and the reports that name Socket, Sonatype or JFrog,
each with what the block list has for them; and JFrog's public list against
the database and the block list. All of it is public attribution. None of it
is a product's block list.

**Summary report** (`/report`): the figures of one period on one page, to
print or save as a PDF from the browser.

**Explanations** (`/explanations`): how every figure is worked out, how each
source is read, and what none of it can show.

The filters live in the URL, so a view can be shared: date range, ecosystem,
reporting source, class of block, unit (reports or versions) and anchor (a
report dated by its publication or by its entry in the database).

## How it counts

- **No MAL-ID, and the wait for one.** Every entry added to the list in the
  date range is one of four things. *Still no MAL-ID*: the database has no
  report for it to this day. *MAL-ID assigned after the block*: its first
  report is dated after the first block from any source. *MAL-ID was there
  first*: the report is dated before the block or at the same moment; an entry
  first put on the list by an import from the database counts here whatever
  date its report now carries, since the import shows the report existed.
  *Only a withdrawn MAL-ID*: counted apart. The wait is the time from the
  first block to the first report, known only for the second group; the
  median is of the reports that have come and is not a forecast for the
  entries still waiting. The waits are shown in bands: under an hour, up to a
  day, up to a week, one to two weeks, two to four weeks, over four weeks.
  The time the entries with no MAL-ID have been blocked so far is shown in the
  same bands from one day up.
  The headline counts malware alone (the class filter's
  default), because the database does not collect greyware.
- **Unit.** A report, counted once per package it covers (the default); or
  each version a report names. A report about all versions counts once either way.
- **Blocked.** A report is blocked when every version it names is on the list,
  as that version or under a block on the whole package. It is partly blocked
  when some are. A report about all versions is blocked by a block on the
  whole package, and partly blocked when the list has only versions of it.
- **Matching.** By ecosystem and package name, made comparable the way each
  registry compares names (PEP 503 for PyPI; case-insensitive for NuGet, Go,
  crates.io and Packagist; `group:artifact` for Maven), and by version. A row
  of the list that names a MAL-ID is also matched to that report directly.
- **Served ecosystems.** Those with any entry on the block list. Reports for
  the others (RubyGems, VS Code, Packagist when malviz was built) are left out
  of every share, and the headline says how many.
- **Time to block.** From the report to the earliest row of the list for what
  it reports. It is measured only for blocked reports published on or after
  the day their ecosystem's list went live (see below). A block that came
  first is counted as "before the report" and is not averaged in as zero or as
  a negative time; the median and the 90th percentile describe the blocks that
  followed their report.
- **What blocked first.** Chainguard's own verdict, an import from the
  database, a registry takedown, or another source. When several sources flag
  one version their rows nearly always carry the same time (the time it was
  first blocked), so the times do not say which was there first. A public
  source is then taken to have been: the database where its report had arrived
  by that time, otherwise another public source or the registry. Chainguard's
  own verdict is counted as first where it stands alone at the earliest time,
  or beside a report the database did not yet hold, so its share is a floor.
- **When a list went live.** The block list began in late April 2026 (its
  first rows are for PyPI, on 22 April; npm followed on 12 May), and each
  ecosystem's list was first filled by importing what the database already
  had. Those rows carry the time of the import, which is not a detection time.
  `live_from` in `configs/sources.yaml` sets the day per ecosystem (npm:
  29 May 2026, after its two bulk imports). Where it is not set the day is
  derived: the day after the last day on which a twentieth or more of the
  ecosystem's imported rows arrived at once (and at least a hundred), at least
  half of them for reports more than a week old; failing that, the day after
  the list's first entry. Check the derived days on the block list page before
  relying on a time to block for those ecosystems.
- **Anchor.** A report's own publication date (the default, and the stricter
  one: it can precede the report's arrival in the database, so it gives
  Chainguard the shorter head start and the block list less time), or the time
  the database first took it in, which is when its MAL-ID came to exist. The
  overview gives the wait for a MAL-ID both ways.
- **Class.** A row of the list does not state its class, so malviz reads it:
  greyware when the description or a signal says so; malware when the row
  names a report or is publicly confirmed (what was imported from the database
  and from other public sources). A row of Chainguard's own is malware when
  its description records a decision to block (by Chainguard's decider, by an
  operator, or by hand) and unclassified otherwise, whatever its signals. A
  registry's takedown or quarantine with nothing more is unclassified. This
  reading reproduces the package counts of the API's own statistics (npm,
  18 December 2026: within 6 packages of 252,628). An entry flagged by several
  rows takes the gravest class. Reports of the database are all malware.
- **Has a MAL-ID.** An entry of the list has a MAL-ID when a report that is
  not withdrawn covers it, by name and version or by the MAL-ID its row names.
  Withdrawn reports are loaded and left out; an entry resting only on one is
  marked, and is not counted as having no MAL-ID.
- **Reported by.** Wherever a report is listed, and for each entry of the
  block list that has a MAL-ID, the field names everyone the report is
  attributed to: the sources that contributed it to the database, in the order
  they did; then everyone else it credits, marked "credited"; then any of the
  configured vendors that one of its references points to, marked "cited". A
  party that is both a source and credited is named once. Contacts among the
  credits (links and addresses) are left out of the field.
- **Reported by Chainguard.** A report counts as reported by Chainguard when
  "chainguard" is found, whatever the case, in one of the names or contacts it
  credits, alone or beside others. The database records who contributed a
  report apart from whom it credits, so such a report can name another source
  as well. Its figures are the ones every report has (blocked or not, timed,
  blocked before the report, median head start), taken over these reports
  alone. A report that reached the database with no source recorded has a
  publication date and no date of entry, so the "By database entry" anchor
  leaves it out.
- **Removed rows.** The API keeps no history. A row present at one full load
  and absent at the next is marked as having left the list at the time of that
  load, and stops counting.

## Data sources

| Source | How it is read | Size (Dec 2026) |
| --- | --- | --- |
| MAL-ID database | One tarball of the repository's main branch from `codeload.github.com` (Apache-2.0); `osv/malicious` and `osv/withdrawn`. Replaced whole at every load. | 49 MB, 243,000 reports |
| Chainguard block list | `GET /libraries/v1/malware/blocklist` on `console-api.enforce.dev` with a bearer token; 500 rows a page, read in parallel windows of time. One row per source that flagged a version or package. | about 545,000 rows |
| JFrog public list | One JSON file from a pinned commit of `github.com/jfrog/research`. It has no licence, so it is fetched at load time and never copied into this repository. Packages without versions; frozen at 10 May 2026. | 6,093 packages |

What each value of a block list row's `source` means (Chainguard's own
verdict, an import from the database, a registry takedown), the sources that
contribute to the database, and the vendors looked for in reports are all in
[configs/sources.yaml](configs/sources.yaml).

A load that comes back empty, or with under half of what is stored, is refused
and the stored data kept. A full load of the block list also checks its row
count against the total the API reports.

The ingest identifies itself to the servers it reads with a generic
`User-Agent` (`package-report-ingest/1.0`). Set `MALVIZ_USER_AGENT` to change it.

## Repository layout

```text
cmd/api            REST API server
cmd/ingest         ingestion CLI (mal | blocklist | sync | public | reclassify | aggregate | all | migrate)
internal/mal       MAL-ID reports: OSV parsing, origins, credits, vendor mentions, the tarball walk
internal/blocklist the block list: API client (paging, parallel windows, retries), row parsing, classification
internal/publiclist JFrog's public list
internal/pkgname   canonical ecosystem, package and version keys
internal/facts     what the fact rebuild and the API share: statuses, units, anchors, bands
internal/aggregate fact table rebuild        internal/api     handlers, queries, response cache
internal/ingest    fetch, COPY loaders, the three loads
internal/config    configs/sources.yaml       internal/db      connection + embedded SQL migrations
configs/sources.yaml   sources and how they are read (copied into deploy/k8s/base for kustomize)
web/               Vite + React + TypeScript dashboard (hand-rolled SVG charts)
build/             Dockerfiles (Chainguard base images) and nginx.conf
deploy/compose.yaml    local stack;  deploy/k8s   kustomize base + kind/prod overlays
```

## Running locally

Prerequisites: Go 1.25+, Node 20.19+ or 22.12+ (required by Vite 8), Docker,
`chainctl`, and for the cluster path kind and kubectl.

### Dependencies

The repository configures no package registry; each kind of dependency comes
from where your own setup points.

- **npm packages come from Chainguard Libraries.** Run
  `chainctl auth configure-npm` in `web/`, as documented at
  <https://edu.chainguard.dev/chainguard/libraries/>. It writes `web/.npmrc`
  with the token of your Chainguard login. The file is ignored by git and by
  the Docker build context, and is handed to the web image build as a secret.
  That token lasts an hour at most, after which npm fails with `E401`. The
  make targets that install from the registry (`test`, `run-web`, `images`,
  `kind-load`, `kind-redeploy`) renew it first when the registry refuses it;
  `make npm-auth` does only that, and is what to run before a build that does
  not go through make, such as Compose. For a credential that lasts up to 30
  days, run `chainctl auth configure-npm --pull-token` in `web/` instead.
- **Go modules come from upstream**, through whatever `GOPROXY` your Go
  environment names. There are two: `github.com/lib/pq` and
  `gopkg.in/yaml.v3`. `make images` passes `GOPROXY`, `GONOSUMDB` and a netrc
  file (`NETRC=path`) through to the image builds when they are set.

```bash
make test                       # installs the frontend toolchain from the lockfile; go test, go vet, type-check
```

**The lockfile holds no tarball addresses.** `web/package-lock.json` pins
versions and integrity hashes but has no `resolved` entries, so npm asks the
configured registry where each package is. This is deliberate: Chainguard
Libraries serves the packages it passes on from upstream under a second path
(`/javascript-upstream/`), and npm 12, which the web image builds with,
refuses a lockfile address outside the registry's own path (`EALLOWREMOTE`).
The Makefile sets `npm_config_omit_lockfile_registry_resolved` for every npm
command it runs. If you add or update a package with npm yourself, pass
`--omit-lockfile-registry-resolved`; to repair a lockfile that has addresses
in it, run `npm install --package-lock-only --omit-lockfile-registry-resolved`
in `web/`.

### Load and run

```bash
chainctl auth login             # the block list is read with your own login
make db-up                      # PostgreSQL on localhost:5434 (cgr.dev/chainguard/postgres)
make ingest-all                 # MAL-ID database, the whole block list, the public list, then the rebuild
make run-api                    # :8081
make run-web                    # :5174, proxies /api to :8081
```

`ingest all` downloads 49 MB and makes about 1,100 requests to the block list
API, eight at a time and 7 to 9 seconds each: expect about 20 minutes. The
MAL-ID database alone loads in under 30 seconds, and the rebuild of the
derived tables takes about 20 seconds.

- `ingest mal` reloads the MAL-ID database.
- `ingest blocklist` reads the whole block list and marks what has left it.
- `ingest sync` reloads the MAL-ID database and reads the block list rows
  added since the last load, with a day's overlap (`-overlap`). It only adds
  rows. The first `sync` on an empty database is a full load.
- `ingest public` loads the public lists; `ingest aggregate` rebuilds the
  derived tables without fetching; `ingest reclassify` reads every stored
  row's class again after a change to the classification rules.
- `-blocklist-file` loads the block list from a saved copy (API responses one
  after another, or one row per line) in place of the API.

**The token.** The ingest takes a Chainguard token from `$CHAINGUARD_TOKEN`,
or runs `chainctl auth token` when that is not set. The token is sent only to
the API address in the config and is never stored or logged. A token from
`chainctl` lasts about an hour, which is enough for one full load; when a
token from the environment is refused, the load stops and says so.

With Compose: `docker compose -f deploy/compose.yaml up --build`, then
`CHAINGUARD_TOKEN=$(chainctl auth token) docker compose -f deploy/compose.yaml run --rm ingest all`;
the UI is on <http://localhost:8001>. The web image needs `web/.npmrc` with a
token that is still good: run `make npm-auth` first (above).

The ports differ from vulnviz's, so both can run side by side: database 5434,
API 8081, Vite 5174, web 8001.

## Deploying to Kubernetes

```bash
make images                     # malviz-api:dev, malviz-ingest:dev, malviz-web:dev
make kind-up kind-load          # local cluster "malviz", port 30081 → localhost:8001
make kind-token                 # your current Chainguard token, into the Secret malviz-chainguard
make kind-deploy                # applies deploy/k8s/overlays/kind; the bootstrap job starts the full load
kubectl --context kind-malviz -n malviz logs -f job/malviz-ingest-bootstrap
```

Every `make kind-*` target names the cluster's own kubectl context
(`kind-malviz`), so the current context does not matter.

To put a change to the API or the web front end onto a running cluster without
touching the database: `make kind-redeploy` (or `kind-redeploy-api`,
`kind-redeploy-web`). To load what is new: `make kind-sync`, which refreshes
the token and runs the hourly sync once.

The base kustomization creates:

- `malviz-db` StatefulSet (Chainguard PostgreSQL, 10 Gi PVC, 512 Mi of shared memory for parallel queries) and headless Service
- `malviz-api` Deployment (2 replicas, `/readyz` pings the database, applies migrations on start)
- `malviz-web` Deployment (nginx serving the SPA, proxying `/api/` to the API Service) and an Ingress
- `malviz-ingest-bootstrap` Job (full load) and two CronJobs: an hourly `sync` and a daily full read of the block list at 03:40
- a ConfigMap with `sources.yaml` and a Secret with the database credentials (replace the generated secret in your overlay)

The Chainguard token is **not** in the manifests. The jobs read it from the
Secret `malviz-chainguard`, key `token`, which is optional: a job without it
still loads the MAL-ID database and rebuilds the figures, then fails saying
the block list could not be read.

### Running the loads unattended

A token from `chainctl auth token` lasts about an hour, so on kind the two
CronJobs are suspended and loads are started by hand (`make kind-sync`). A
cluster that is to load on its own needs the Secret kept fresh by something
that can sign in without a person: an assumable identity for the cluster's
workload, exchanged for a token before each run. The ingest does not do that
exchange itself, and the prod overlay does not set it up.

All pods run as non-root with a read-only root filesystem and dropped
capabilities; the namespace enforces the `restricted` Pod Security Standard.
The jobs must reach `codeload.github.com`, `console-api.enforce.dev` and
`raw.githubusercontent.com`. `deploy/k8s/overlays/prod` is the template for a
real cluster: set the registry, tags, ingress host and secret sources, and
keep the ingress private.

## API

All under `/api/v1`, JSON, `{"data": …, "data_as_of": …}`. Responses are cached
until the next ingest run finishes.

Shared parameters: `from`, `to` (`YYYY-MM`), `ecosystem` (comma-separated),
`class` (`malware` default, `greyware`, `unclassified`, `all`), `unit`
(`report` default, `version`), `anchor` (`published` default, `imported`),
`origin`, `vendor`, `credit` (part of a name or contact a report credits,
case ignored: `credit=chainguard` is what the dashboard uses), `unserved=true`.

| Endpoint | What it returns |
| --- | --- |
| `meta` | Sources as configured, ecosystems with their live days, origins, bands |
| `status` | Last run of each load, and what is stored (not cached) |
| `coverage/summary`, `coverage/monthly` | Blocked, partly, not blocked; timed, before the report, median and 90th percentile |
| `lag/distribution`, `lag/monthly` | Time to block in bands split by what blocked first; by month |
| `lead/monthly` | Blocks that came before the report: by month, and how far ahead |
| `unblocked` | Not blocked right now, by age, ecosystem and first reporter (no date range) |
| `reports/monthly?by=ecosystem\|origin\|status` | The database's volume by month |
| `reporters` | Reports by contributing source and by vendor named; public lists against the database and the list |
| `beyond/monthly` | What was added to the list by what the database had for it (no MAL-ID, MAL-ID after the block, MAL-ID first, withdrawn only): totals with the median and 90th percentile wait, by month, by ecosystem, by class, and the waits and the time blocked so far in bands |
| `blocks/summary` | The list as it stands: totals, by ecosystem, by class, by source, removed rows |
| `blocks/monthly?by=kind\|class\|ecosystem\|database` | What was added each month |
| `signals/monthly?database=` | Signals of Chainguard's own verdicts by month; with `database=ahead`, only on what had no MAL-ID when it was blocked |
| `breakdown?q=&sort=&database=&page=` | The list by package |
| `records?kind=reports\|blocks\|removed` | The records behind a count; every chart's filter has a parameter (`status`, `timed`, `band`, `lead_band`, `age`, `first_kind`, `first_origin`, `database`, `by`, `source`, `signal`, `scope`, `month`, `dated=false`, `q`, `sort`, `dir`, `page`, `limit`) |
| `packages?q=&ecosystem=` | Package names matching a fragment |
| `package?ecosystem=&name=` | One package: its reports, every row of the list for it, the public lists that name it |
| `mal/{id}` | One report in full, with what the list has for it |
| `report` | Every figure of a period in one document, composed from the endpoints above |

`database` on `records` and `signals/monthly` takes `listed` (has a MAL-ID),
`beyond` (none), `later` (assigned after the block), `already` (there first),
`ahead` (`beyond` and `later` together) or `withdrawn`; `breakdown` takes
`listed` or `beyond`. On `records?kind=blocks`, `lead_band` narrows `later` to
one band of the wait (`1h`, `1d`, `1w`, `2w`, `4w` or `longer`), `age` narrows
to how long ago the entry was first blocked (`1d`, `1w`, `2w`, `4w` or
`older`), and `sort=wait` orders by the wait. A page of `records` states its
`kind`. A report's row carries `own_signals`: the signals of Chainguard's own
verdicts on what the report covers.

`/healthz` and `/readyz` are for probes.

## Design notes

- **Facts, not aggregates.** The data is small (about a quarter of a million
  reports and half a million rows of the list), so there are no
  pre-aggregated tables: the ingest rebuilds three fact tables
  (`fact_report`, `fact_report_version`, `fact_block`) and the API groups them
  on request and caches the answer until the next run.
- **One definition, two users.** Statuses, units, anchors and bands are in
  `internal/facts`, used by both the rebuild and the API, so a chart and the
  list behind it cannot disagree about what "blocked" or "within a day" means.
- **Colour follows the thing.** Chainguard's own verdicts always take the same
  colour, imports from the database another; a source keeps its colour when
  the filters change.
- **The summary report is the dashboard's own data.** `/api/v1/report` calls
  the same functions as the other endpoints, and the page is printed by the
  browser, so there is no second rendering to keep in step.

## Known limitations

- **The block list has history from late April 2026 only**, and what was imported in
  bulk since then carries the time of the import, not of a detection. Time to
  block leaves those out, so it rests on the recent months alone.
- **A block is a row on a list, not a refusal.** malviz reads the global list.
  It holds nothing about what any organization tried to install or was refused.
- **No MAL-ID does not mean unknown to everyone.** The MAL-ID database is one
  public record. A package it has no report for can still be known to its
  registry, in a vendor's own feed or in a researcher's post. The figures say
  what the database lacks, not what every other tool misses.
- **The wait for a MAL-ID is known only where one has come.** The median
  describes the reports that followed a block. The entries still waiting are
  shown beside it and are not in it.
- **Greyware has no public counterpart.** Much of what Chainguard adds on its
  own verdict is greyware, which the database does not collect, so the
  headline counts malware alone and gives the other classes side by side.
- **Chainguard's verdicts before September 2026 record no decision** in the
  list, so what they blocked is unclassified unless a public source confirmed
  it, and is left out while the class filter is on malware. The malware
  figures for those months are low for that reason.
- **A vendor named in a report is not that vendor's product.** It says who
  found or wrote about a package. What Socket, Sonatype Nexus or JFrog
  Artifactory block, and when, is not public; comparing products would need
  their data and their consent.
- **"Reported by Chainguard" is read from the credits.** The database does
  not say who filed a report, only whom it credits and which sources carried
  it. A report that credits Chainguard beside another party is counted, and
  one Chainguard reported that does not credit it would not be.
- **JFrog's public list is narrow and closed**: packages without versions,
  only what JFrog's researchers disclosed, and frozen at 10 May 2026, before
  any ecosystem's block list went live. There is no time to compare.
- **The database's dates are its reporters' dates.** Neither anchor is the
  moment a package became dangerous. That would need each registry's own
  publication time (npm keeps it after a takedown), which malviz does not load.
- **A report that names no package is left out.** The database has begun to
  hold reports about a git repository alone (one when malviz was built). The
  load names each one it leaves out in its log.
- **Removals are seen late.** A row removed from the list is noticed only at
  the next full load, and one that came and went between two loads is never seen.
- **The classes are malviz's reading** of each row, made to agree with the
  API's statistics (`/libraries/v1/malware/blocklist/statistics?ecosystem=npm`),
  which count packages: malware first, then unclassified, then greyware. Only
  npm was compared. The rows of Chainguard's earlier pipeline (the last is
  from 2 September 2026) record no decision, so what it found is unclassified
  unless a public source confirmed it, and is left out while the class filter
  is on malware. After changing the rule, compare again and run
  `ingest reclassify`.
- **Unattended loads need an identity** that malviz does not set up (see
  [Running the loads unattended](#running-the-loads-unattended)).
