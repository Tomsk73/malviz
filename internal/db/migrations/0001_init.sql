-- Reference rows: the block list, the MAL-ID database, its origins, the
-- vendors looked for in reports and the public lists. The dashboard reads
-- their names and notes from here.
CREATE TABLE IF NOT EXISTS sources (
    kind        text NOT NULL,            -- blocklist | block_source | reference | origin | vendor | public_list
    id          text NOT NULL,
    name        text NOT NULL,
    homepage    text,
    notes       text,
    sort_order  int  NOT NULL DEFAULT 0,
    rules       jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, id)
);

-- The MAL-ID database (OpenSSF Malicious Packages) ---------------------------

CREATE TABLE IF NOT EXISTS mal_reports (
    id            text PRIMARY KEY,
    path          text,
    published     timestamptz,             -- the report's own date
    modified      timestamptz,
    withdrawn     timestamptz,             -- taken back as a false positive
    imported      timestamptz,             -- when the database first took it in
    summary       text,
    aliases       text[] NOT NULL DEFAULT '{}',
    origins       text[] NOT NULL DEFAULT '{}',   -- the sources that contributed
    first_origin  text   NOT NULL DEFAULT '',
    credits       text[] NOT NULL DEFAULT '{}',
    ref_hosts     text[] NOT NULL DEFAULT '{}',
    vendors       text[] NOT NULL DEFAULT '{}'    -- vendors the report names
);
CREATE INDEX IF NOT EXISTS mal_reports_published_idx ON mal_reports (published);

CREATE TABLE IF NOT EXISTS mal_packages (
    mal_id        text NOT NULL,
    ecosystem     text NOT NULL,
    name          text NOT NULL,
    pkg_key       text NOT NULL,
    all_versions  boolean NOT NULL,        -- the report lists no versions
    PRIMARY KEY (mal_id, ecosystem, pkg_key)
);
CREATE INDEX IF NOT EXISTS mal_packages_pkg_idx ON mal_packages (ecosystem, pkg_key);

-- One row per version a report names. A report about all versions has one
-- row with an empty ver_key.
CREATE TABLE IF NOT EXISTS mal_versions (
    mal_id     text NOT NULL,
    ecosystem  text NOT NULL,
    pkg_key    text NOT NULL,
    ver_key    text NOT NULL,
    version    text NOT NULL,
    published  timestamptz,                -- when this version was first reported
    imported   timestamptz,
    origin     text NOT NULL DEFAULT '',   -- the source that reported it first
    PRIMARY KEY (mal_id, ecosystem, pkg_key, ver_key)
);
CREATE INDEX IF NOT EXISTS mal_versions_pkg_idx ON mal_versions (ecosystem, pkg_key, ver_key);

CREATE TABLE IF NOT EXISTS mal_origins (
    mal_id        text NOT NULL,
    source        text NOT NULL,
    origin_id     text,
    imported      timestamptz,
    modified      timestamptz,
    all_versions  boolean NOT NULL,
    versions      int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS mal_origins_mal_idx ON mal_origins (mal_id);

CREATE TABLE IF NOT EXISTS mal_mentions (
    mal_id  text NOT NULL,
    vendor  text NOT NULL,
    how     text NOT NULL,                 -- credit | reference
    PRIMARY KEY (mal_id, vendor, how)
);
CREATE INDEX IF NOT EXISTS mal_mentions_vendor_idx ON mal_mentions (vendor);

-- Chainguard's block list ----------------------------------------------------

-- One row per source that flagged a coordinate, as the API lists them. A row
-- that a later load no longer finds is kept and marked removed.
CREATE TABLE IF NOT EXISTS block_entries (
    ecosystem      text NOT NULL,
    name           text NOT NULL,
    pkg_key        text NOT NULL,
    ver_key        text NOT NULL DEFAULT '',   -- empty for a block on the whole package
    version        text NOT NULL DEFAULT '',
    package_wide   boolean NOT NULL,
    source         text NOT NULL,
    ref_id         text NOT NULL DEFAULT '',   -- the MAL-ID the row names
    kind           text NOT NULL,              -- own | reference | takedown | other
    class          text NOT NULL,              -- malware | greyware | unclassified
    blocked_at     timestamptz,
    signals        text[] NOT NULL DEFAULT '{}',
    description    text,
    first_seen_at  timestamptz NOT NULL DEFAULT now(),
    last_seen_at   timestamptz NOT NULL DEFAULT now(),
    removed_at     timestamptz,
    PRIMARY KEY (ecosystem, pkg_key, ver_key, source, ref_id)
);
CREATE INDEX IF NOT EXISTS block_entries_blocked_idx ON block_entries (blocked_at);
CREATE INDEX IF NOT EXISTS block_entries_ref_idx ON block_entries (ref_id) WHERE ref_id <> '';
CREATE INDEX IF NOT EXISTS block_entries_removed_idx ON block_entries (removed_at) WHERE removed_at IS NOT NULL;

-- Public lists ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public_list_entries (
    list       text NOT NULL,
    ecosystem  text NOT NULL,
    name       text NOT NULL,
    pkg_key    text NOT NULL,
    title      text,
    listed_on  date,
    PRIMARY KEY (list, ecosystem, pkg_key)
);

-- Ingest bookkeeping ---------------------------------------------------------

CREATE TABLE IF NOT EXISTS ingest_runs (
    id           bigserial PRIMARY KEY,
    source       text NOT NULL,            -- mal | blocklist | a public list's id | aggregate
    mode         text NOT NULL,            -- full | incremental | aggregate
    started_at   timestamptz NOT NULL DEFAULT now(),
    finished_at  timestamptz,
    status       text NOT NULL DEFAULT 'running',
    records      bigint NOT NULL DEFAULT 0,
    detail       text
);
CREATE INDEX IF NOT EXISTS ingest_runs_source_idx ON ingest_runs (source, started_at DESC);

-- Derived tables (rebuilt by `ingest aggregate`) -----------------------------

CREATE TABLE IF NOT EXISTS ecosystems (
    ecosystem    text PRIMARY KEY,
    served       boolean NOT NULL,          -- the block list has rows for it
    live_from    timestamptz,               -- time to block is measured for what was reported from here on
    live_source  text NOT NULL DEFAULT '',  -- config | bulk | first
    reports      bigint NOT NULL DEFAULT 0,
    blocks       bigint NOT NULL DEFAULT 0
);

-- One row per coordinate on the block list: a version, or a whole package.
CREATE TABLE IF NOT EXISTS fact_block (
    ecosystem       text NOT NULL,
    name            text NOT NULL,
    pkg_key         text NOT NULL,
    ver_key         text NOT NULL,
    version         text NOT NULL,
    package_wide    boolean NOT NULL,
    blocked_at      timestamptz,            -- the earliest row of any source
    own_at          timestamptz,            -- the earliest row of Chainguard's own
    ref_at          timestamptz,            -- the earliest row imported from the database
    takedown_at     timestamptz,
    first_kind      text NOT NULL,          -- the kind of the earliest row
    class           text NOT NULL,
    sources         text[] NOT NULL DEFAULT '{}',
    kinds           text[] NOT NULL DEFAULT '{}',
    signals         text[] NOT NULL DEFAULT '{}',
    mal_ids         text[] NOT NULL DEFAULT '{}',   -- the reports that speak for it
    in_database     boolean NOT NULL,
    on_withdrawn    boolean NOT NULL DEFAULT false, -- rests only on a report since withdrawn
    mal_published   timestamptz,            -- when the database first reported it
    mal_imported    timestamptz,
    mal_origin      text NOT NULL DEFAULT '',
    lead_hours      numeric(12,3),          -- mal_published - own_at: positive when Chainguard was first
    lead_hours_imp  numeric(12,3),          -- the same from mal_imported
    PRIMARY KEY (ecosystem, pkg_key, ver_key)
);
CREATE INDEX IF NOT EXISTS fact_block_blocked_idx ON fact_block (blocked_at);
CREATE INDEX IF NOT EXISTS fact_block_own_idx ON fact_block (own_at) WHERE own_at IS NOT NULL;

-- One row per version a report names, with what the block list has for it.
CREATE TABLE IF NOT EXISTS fact_report_version (
    mal_id         text NOT NULL,
    ecosystem      text NOT NULL,
    name           text NOT NULL,
    pkg_key        text NOT NULL,
    ver_key        text NOT NULL,
    version        text NOT NULL,
    all_versions   boolean NOT NULL,
    published      timestamptz,
    imported       timestamptz,
    first_origin   text   NOT NULL DEFAULT '',
    origins        text[] NOT NULL DEFAULT '{}',
    vendors        text[] NOT NULL DEFAULT '{}',
    served         boolean NOT NULL,
    status         text NOT NULL,           -- blocked | partial | open
    blocked_at     timestamptz,
    own_at         timestamptz,
    ref_at         timestamptz,
    first_kind     text NOT NULL DEFAULT '',
    timed          boolean NOT NULL,        -- blocked, and reported since the list went live
    lag_hours      numeric(12,3),           -- blocked_at - published: negative when blocked first
    lag_hours_imp  numeric(12,3),           -- the same from imported
    PRIMARY KEY (mal_id, ecosystem, pkg_key, ver_key)
);
CREATE INDEX IF NOT EXISTS fact_report_version_published_idx ON fact_report_version (published);
CREATE INDEX IF NOT EXISTS fact_report_version_pkg_idx ON fact_report_version (ecosystem, pkg_key);

-- One row per report and package: the versions rolled up.
CREATE TABLE IF NOT EXISTS fact_report (
    mal_id            text NOT NULL,
    ecosystem         text NOT NULL,
    name              text NOT NULL,
    pkg_key           text NOT NULL,
    ver_key           text NOT NULL DEFAULT '',   -- always empty: lets the two fact tables be read alike
    version           text NOT NULL DEFAULT '',
    all_versions      boolean NOT NULL,
    versions          int NOT NULL,               -- versions the report names
    versions_blocked  int NOT NULL,
    published         timestamptz,
    imported          timestamptz,
    first_origin      text   NOT NULL DEFAULT '',
    origins           text[] NOT NULL DEFAULT '{}',
    vendors           text[] NOT NULL DEFAULT '{}',
    served            boolean NOT NULL,
    status            text NOT NULL,              -- blocked | partial | open
    blocked_at        timestamptz,                -- the first block of any of its versions
    own_at            timestamptz,
    ref_at            timestamptz,
    first_kind        text NOT NULL DEFAULT '',
    timed             boolean NOT NULL,
    lag_hours         numeric(12,3),
    lag_hours_imp     numeric(12,3),
    PRIMARY KEY (mal_id, ecosystem, pkg_key)
);
CREATE INDEX IF NOT EXISTS fact_report_published_idx ON fact_report (published);
CREATE INDEX IF NOT EXISTS fact_report_pkg_idx ON fact_report (ecosystem, pkg_key);
