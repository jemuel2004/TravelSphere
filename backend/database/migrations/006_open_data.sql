-- TravelSphere · 006 · Bulk data import, where records come from, and places to stay, eat and get cash.
--
-- An import job takes a file (CSV, Excel, GeoJSON, KML …) that is read and checked in the browser – or by
-- `npm run db:import` – and sent in batches to a staging area. Nothing changes until the import is committed, which
-- happens in one transaction; a committed import can be undone (the records it created are removed).
-- Imported records remember their source (OpenStreetMap, OurAirports, Wikidata …) and their id there, so importing a
-- newer copy of the same data updates them instead of adding duplicates.

CREATE TABLE import_jobs (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dataset        text        NOT NULL,
  file_name      text        NOT NULL,
  file_bytes     bigint      NOT NULL DEFAULT 0,
  file_format    text        NOT NULL,
  options        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  mapping        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  status         text        NOT NULL DEFAULT 'uploading',
  -- What the server is doing while it analyses or commits, and how far it got (0–1).
  phase          text,
  progress       real        NOT NULL DEFAULT 0,
  rows_read      integer     NOT NULL DEFAULT 0,
  rows_filtered  integer     NOT NULL DEFAULT 0,
  rows_staged    integer     NOT NULL DEFAULT 0,
  rows_rejected  integer     NOT NULL DEFAULT 0,
  -- Analysis: staged rows that match a record already in the database.
  matched        integer,
  inserted       integer     NOT NULL DEFAULT 0,
  updated        integer     NOT NULL DEFAULT 0,
  skipped        integer     NOT NULL DEFAULT 0,
  removed        integer     NOT NULL DEFAULT 0,
  -- The first rejected rows and unreadable values with the reason, for the report: [{ row, field, message, level }].
  errors         jsonb       NOT NULL DEFAULT '[]'::jsonb,
  -- What the check found and what the import did, in detail (new, existing, duplicates in the file, not placed …).
  stats          jsonb       NOT NULL DEFAULT '{}'::jsonb,
  message        text,
  read_ms        integer,
  merge_ms       integer,
  created_by     integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  committed_at   timestamptz,
  finished_at    timestamptz,
  undone_at      timestamptz,
  undone_by      integer     REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT import_jobs_dataset_check   CHECK (dataset IN ('destinations', 'facilities', 'places', 'events')),
  CONSTRAINT import_jobs_status_check    CHECK (status IN ('uploading', 'analyzing', 'ready', 'committing', 'completed', 'failed', 'cancelled', 'undone')),
  CONSTRAINT import_jobs_progress_check  CHECK (progress BETWEEN 0 AND 1)
);
COMMENT ON TABLE import_jobs IS 'Bulk imports: the file, its column mapping, the counts and what the import changed.';
CREATE TRIGGER import_jobs_set_updated_at BEFORE UPDATE ON import_jobs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX import_jobs_created_idx ON import_jobs (created_at DESC);

-- Rows waiting to be committed, already checked and normalised. Unlogged: staging data is cheap to write and is only
-- needed until the import is committed or discarded (it is lost if the database restarts – the import then has to be
-- read again).
CREATE UNLOGGED TABLE import_rows (
  job_id  integer NOT NULL REFERENCES import_jobs (id) ON DELETE CASCADE,
  row_no  integer NOT NULL,
  data    jsonb   NOT NULL,
  PRIMARY KEY (job_id, row_no)
);

-- ── Where records come from ──────────────────────────────────────────────────
-- source: 'osm', 'ourairports', 'wikidata', … · source_ref: the id there (node/123, RPLL, Q12345).
ALTER TABLE destinations
  ADD COLUMN source      text,
  ADD COLUMN source_ref  text,
  ADD COLUMN source_url  text,
  ADD COLUMN attribution text,
  ADD COLUMN import_id   integer REFERENCES import_jobs (id) ON DELETE SET NULL,
  ADD CONSTRAINT destinations_source_url_check CHECK (source_url IS NULL OR source_url ~ '^https?://');
COMMENT ON COLUMN destinations.source_url IS 'Where to read more, e.g. the Wikipedia article the description was adapted from.';
COMMENT ON COLUMN destinations.attribution IS 'Credit for adapted text, e.g. "Description adapted from Wikipedia (CC BY-SA 4.0)".';
CREATE UNIQUE INDEX destinations_source_key ON destinations (source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX destinations_import_idx ON destinations (import_id) WHERE import_id IS NOT NULL;

-- Facilities from open data share names ("Municipal Police Station"), so the name no longer has to be unique.
ALTER TABLE facilities
  DROP CONSTRAINT facilities_kind_name_key,
  ADD COLUMN source     text,
  ADD COLUMN source_ref text,
  ADD COLUMN import_id  integer REFERENCES import_jobs (id) ON DELETE SET NULL;
CREATE UNIQUE INDEX facilities_source_key ON facilities (source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX facilities_import_idx ON facilities (import_id) WHERE import_id IS NOT NULL;
CREATE INDEX facilities_name_trgm ON facilities USING gin (name gin_trgm_ops);

ALTER TABLE events
  ADD COLUMN source     text,
  ADD COLUMN source_ref text,
  ADD COLUMN import_id  integer REFERENCES import_jobs (id) ON DELETE SET NULL;
CREATE UNIQUE INDEX events_source_key ON events (source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX events_import_idx ON events (import_id) WHERE import_id IS NOT NULL;

ALTER TABLE photos
  ADD COLUMN source_url text,
  ADD COLUMN license    text,
  ADD CONSTRAINT photos_source_url_check CHECK (source_url IS NULL OR source_url ~ '^https?://');
COMMENT ON COLUMN photos.source_url IS 'The page of the original picture (e.g. on Wikimedia Commons), for the credit line.';

-- ── Places to stay, eat and get cash ─────────────────────────────────────────
CREATE TABLE places (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind           text        NOT NULL,
  name           text        NOT NULL,
  latitude       double precision NOT NULL,
  longitude      double precision NOT NULL,
  province       text,
  municipality   text,
  address        text,
  opening_hours  text,
  rooms          integer,
  beds           integer,
  phone          text,
  website        text,
  source         text,
  source_ref     text,
  import_id      integer     REFERENCES import_jobs (id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT places_kind_check      CHECK (kind IN ('hotel', 'resort', 'guest_house', 'hostel', 'apartment', 'camp_site',
                                                    'restaurant', 'cafe', 'fast_food', 'bank', 'atm')),
  CONSTRAINT places_name_check      CHECK (char_length(name) BETWEEN 1 AND 200),
  CONSTRAINT places_latitude_check  CHECK (latitude BETWEEN 4 AND 21.5),
  CONSTRAINT places_longitude_check CHECK (longitude BETWEEN 114 AND 127),
  CONSTRAINT places_rooms_check     CHECK (rooms IS NULL OR rooms BETWEEN 0 AND 10000),
  CONSTRAINT places_beds_check      CHECK (beds IS NULL OR beds BETWEEN 0 AND 20000),
  CONSTRAINT places_website_check   CHECK (website IS NULL OR website ~ '^https?://')
);
COMMENT ON TABLE places IS 'Places to stay, eat and get cash near destinations – imported from open data such as OpenStreetMap.';
CREATE TRIGGER places_set_updated_at BEFORE UPDATE ON places FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX places_location_gist ON places USING gist (point(longitude, latitude));
CREATE INDEX places_kind_idx      ON places (kind);
CREATE INDEX places_name_trgm     ON places USING gin (name gin_trgm_ops);
CREATE UNIQUE INDEX places_source_key ON places (source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX places_import_idx    ON places (import_id) WHERE import_id IS NOT NULL;
