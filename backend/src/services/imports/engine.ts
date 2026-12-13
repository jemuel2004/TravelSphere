/**
 * The import engine: staging checked rows, comparing them with what is already stored, and committing them.
 *
 * Everything after staging is set-based SQL over a temporary table, inside one transaction: placing rows on the map
 * (province and municipality from boundary polygons), matching existing records, dropping duplicates, then one
 * UPDATE and one INSERT per import. Tens of thousands of rows take seconds, and an import either completes or
 * changes nothing. A committed import can be undone: the records it created carry its id.
 */
import type pg from 'pg';
import { EVENT_CATEGORY_LABELS, type DestinationCategory } from '../../../../shared/constants.js';
import {
  IMPORT_DATASET_INFO,
  IMPORT_MAX_ISSUES,
  IMPORT_MAX_ROWS,
  importBatchSchema,
  importOptionsSchema,
  importRowSchema,
  type ImportDataset,
  type ImportFormat,
  type ImportMapping,
  type ImportOptions,
  type ImportStatus,
  type MappedRow,
  type RowIssue,
} from '../../../../shared/imports.js';
import { can } from '../../../../shared/permissions.js';
import type { Role } from '../../../../shared/constants.js';
import { maybeOne, one, pool, query, tx, type Db } from '../../db/pool.js';
import { conflict, HttpError, notFound } from '../../utils/http.js';
import { slugify } from '../../utils/sql.js';
import { recomputeAccess } from '../access.js';
import { audit } from '../audit.js';
import { boundaryLayers, PROVINCE_REGION_JSON } from '../boundaries.js';
import { pointInFeatureSql } from '../layer-import.js';
import { removeStoredImages } from '../photos.js';

export interface ImportJobRecord {
  id: number;
  dataset: ImportDataset;
  file_name: string;
  status: ImportStatus;
  options: ImportOptions;
  created_by: number | null;
  rows_staged: number;
}

export interface Actor {
  id: number | null;
  role: Role;
}

// ── Per-dataset SQL ──────────────────────────────────────────────────────────
interface Ctx {
  jobId: number;
  source: string;
  userId: number | null;
  /** May change published records and publish new ones. */
  canPublish: boolean;
  publish: boolean;
}

interface Statement {
  text: string;
  values: unknown[];
}

interface DatasetSql {
  table: 'destinations' | 'facilities' | 'places' | 'events';
  /** jsonb_to_record column list of a staged row. */
  columns: string;
  /** Rows that can be stored – placed in a province (and municipality) where the table needs it. */
  ready: string;
  /** Statements that set match_id, in order of confidence. */
  match: (c: Ctx) => Statement[];
  /** Keys rows are compared by to find duplicates within the file (the last row wins). */
  dupKeys: string[];
  /** Statements run after duplicates are marked (e.g. freeing codes that clash). */
  tidy?: (c: Ctx) => Statement[];
  /** Has slugs (destinations, events). */
  slugs?: boolean;
  update: (c: Ctx) => Statement;
  insert: (c: Ctx) => Statement;
}

const SUMMARY_NOUN: Record<DestinationCategory, string> = {
  beach: 'A beach',
  island: 'An island',
  dive_site: 'A dive and snorkel site',
  mountain: 'A mountain',
  waterfall: 'A waterfall',
  lake_river: 'A lake, river or spring',
  cave: 'A cave',
  nature_park: 'A park and protected area',
  viewpoint: 'A scenic viewpoint',
  heritage: 'A heritage site',
  church: 'A church',
  museum: 'A museum',
  city_landmark: 'A city landmark',
  agri_eco: 'A farm and eco-tourism site',
};
const DESTINATION_NOUNS = JSON.stringify(SUMMARY_NOUN);
const EVENT_NOUNS = JSON.stringify(Object.fromEntries(Object.entries(EVENT_CATEGORY_LABELS).map(([k, v]) => [k, `${/^[aeiou]/i.test(v) ? 'An' : 'A'} ${v.toLowerCase()}`])));

const refMatch = (table: string, alias: string): ((c: Ctx) => Statement) => (c) => ({
  text: `UPDATE import_src s SET match_id = ${alias}.id FROM ${table} ${alias}
          WHERE s."sourceRef" IS NOT NULL AND ${alias}.source = $1 AND ${alias}.source_ref = s."sourceRef"`,
  values: [c.source],
});

const DATASETS: Record<ImportDataset, DatasetSql> = {
  destinations: {
    table: 'destinations',
    slugs: true,
    columns: `name text, category text, summary text, description text, province text, municipality text, address text,
      latitude double precision, longitude double precision, "bestMonths" smallint[], activities text[], "entranceFee" numeric,
      "feeNotes" text, "openingHours" text, "contactPhone" text, website text, "travelTips" text, "sourceRef" text,
      "sourceUrl" text, attribution text, "photoUrl" text, "photoCredit" text, "photoLicense" text, "photoSourceUrl" text,
      _slug text, _slug2 text`,
    ready: 's.region_code IS NOT NULL AND s.municipality IS NOT NULL',
    match: (c) => [
      refMatch('destinations', 'd')(c),
      {
        text: `UPDATE import_src s SET match_id = d.id FROM destinations d
                WHERE s.match_id IS NULL AND lower(d.name) = lower(s.name) AND d.municipality = s.municipality AND d.province = s.province`,
        values: [],
      },
      {
        text: `UPDATE import_src s SET match_id = (
                 SELECT d.id FROM destinations d
                  WHERE lower(d.name) = lower(s.name) AND point(d.longitude, d.latitude) <@ search_box(s.latitude, s.longitude, 1000)
                  LIMIT 1)
                WHERE s.match_id IS NULL`,
        values: [],
      },
    ],
    dupKeys: [
      `coalesce('id:' || s.match_id, 'ref:' || s."sourceRef", 'nm:' || lower(s.name) || '|' || coalesce(s.municipality, '') || '|' || coalesce(s.province, ''))`,
      `lower(s.name) || '|' || coalesce(s.municipality, '') || '|' || coalesce(s.province, '')`,
    ],
    update: (c) => ({
      text: `UPDATE destinations d SET
               name = CASE WHEN EXISTS (SELECT 1 FROM destinations o WHERE o.id <> d.id AND o.name = s.name
                                          AND o.municipality = s.municipality AND o.province = s.province)
                           THEN d.name ELSE s.name END,
               category = s.category,
               summary = coalesce(s.summary, d.summary),
               description = coalesce(s.description, d.description),
               region_code = s.region_code, province = s.province, municipality = s.municipality,
               address = coalesce(s.address, d.address),
               latitude = s.latitude, longitude = s.longitude,
               best_months = coalesce(s."bestMonths", d.best_months),
               activities = CASE WHEN cardinality(s.activities) > 0 THEN s.activities ELSE d.activities END,
               entrance_fee = coalesce(s."entranceFee", d.entrance_fee),
               fee_notes = coalesce(s."feeNotes", d.fee_notes),
               opening_hours = coalesce(s."openingHours", d.opening_hours),
               contact_phone = coalesce(s."contactPhone", d.contact_phone),
               website = coalesce(s.website, d.website),
               travel_tips = coalesce(s."travelTips", d.travel_tips),
               source = CASE WHEN d.source_ref IS NULL AND s."sourceRef" IS NOT NULL THEN $1 ELSE d.source END,
               source_ref = coalesce(d.source_ref, s."sourceRef"),
               source_url = coalesce(s."sourceUrl", d.source_url),
               attribution = coalesce(s.attribution, d.attribution)
             FROM import_src s
            WHERE d.id = s.match_id AND NOT s.dup AND s.region_code IS NOT NULL AND s.municipality IS NOT NULL
              AND ($2 OR d.status <> 'published')
           RETURNING d.id`,
      values: [c.source, c.canPublish],
    }),
    insert: (c) => ({
      text: `INSERT INTO destinations (slug, name, category, summary, description, region_code, province, municipality, address,
               latitude, longitude, best_months, activities, entrance_fee, fee_notes, opening_hours, contact_phone, website,
               travel_tips, status, published_at, published_by, created_by, source, source_ref, source_url, attribution, import_id)
             SELECT g.slug, s.name, s.category,
                    coalesce(s.summary, ($1::jsonb ->> s.category) || ' in ' || s.municipality || ', ' || s.province || '.'),
                    s.description, s.region_code, s.province, s.municipality, s.address, s.latitude, s.longitude,
                    coalesce(s."bestMonths", '{}'), coalesce(s.activities, '{}'), s."entranceFee", s."feeNotes", s."openingHours",
                    s."contactPhone", s.website, s."travelTips",
                    CASE WHEN $2 THEN 'published' ELSE 'draft' END, CASE WHEN $2 THEN now() END, CASE WHEN $2 THEN $3::int END,
                    $3::int, CASE WHEN s."sourceRef" IS NOT NULL THEN $4 END, s."sourceRef", s."sourceUrl", s.attribution, $5::int
               FROM import_src s JOIN import_slugs g ON g.row_no = s.row_no
              WHERE s.match_id IS NULL AND NOT s.dup AND s.region_code IS NOT NULL AND s.municipality IS NOT NULL
             RETURNING id`,
      values: [DESTINATION_NOUNS, c.publish, c.userId, c.source, c.jobId],
    }),
  },

  facilities: {
    table: 'facilities',
    columns: `name text, kind text, code text, latitude double precision, longitude double precision, province text,
      municipality text, notes text, "isActive" boolean, "sourceRef" text`,
    ready: 'true',
    match: (c) => [
      refMatch('facilities', 'f')(c),
      {
        text: `UPDATE import_src s SET match_id = f.id FROM facilities f
                WHERE s.match_id IS NULL AND s.code IS NOT NULL AND f.kind = s.kind AND f.code = s.code`,
        values: [],
      },
      {
        text: `UPDATE import_src s SET match_id = (
                 SELECT f.id FROM facilities f
                  WHERE f.kind = s.kind AND lower(f.name) = lower(s.name)
                    AND point(f.longitude, f.latitude) <@ search_box(s.latitude, s.longitude, 250)
                  LIMIT 1)
                WHERE s.match_id IS NULL`,
        values: [],
      },
    ],
    dupKeys: [
      `coalesce('id:' || s.match_id, 'ref:' || s."sourceRef",
                'nm:' || s.kind || '|' || lower(s.name) || '|' || round(s.latitude::numeric, 3) || '|' || round(s.longitude::numeric, 3))`,
    ],
    // A code may only be used once per kind: later rows and codes already taken by another facility lose theirs.
    tidy: () => [
      {
        text: `UPDATE import_src s SET code = NULL
                 FROM (SELECT row_no, row_number() OVER (PARTITION BY kind, code ORDER BY row_no DESC) AS rn
                         FROM import_src WHERE code IS NOT NULL AND NOT dup) d
                WHERE s.row_no = d.row_no AND d.rn > 1`,
        values: [],
      },
      {
        text: `UPDATE import_src s SET code = NULL
                WHERE s.code IS NOT NULL AND NOT s.dup
                  AND EXISTS (SELECT 1 FROM facilities f WHERE f.kind = s.kind AND f.code = s.code AND f.id IS DISTINCT FROM s.match_id)`,
        values: [],
      },
    ],
    update: (c) => ({
      text: `UPDATE facilities f SET name = s.name, kind = s.kind, code = coalesce(s.code, f.code),
               latitude = s.latitude, longitude = s.longitude,
               province = coalesce(s.province, f.province), municipality = coalesce(s.municipality, f.municipality),
               notes = coalesce(s.notes, f.notes), is_active = coalesce(s."isActive", f.is_active),
               source = CASE WHEN f.source_ref IS NULL AND s."sourceRef" IS NOT NULL THEN $1 ELSE f.source END,
               source_ref = coalesce(f.source_ref, s."sourceRef")
             FROM import_src s
            WHERE f.id = s.match_id AND NOT s.dup
           RETURNING f.id, f.kind`,
      values: [c.source],
    }),
    insert: (c) => ({
      text: `INSERT INTO facilities (name, kind, code, latitude, longitude, province, municipality, notes, is_active, created_by,
               source, source_ref, import_id)
             SELECT s.name, s.kind, s.code, s.latitude, s.longitude, s.province, s.municipality, s.notes,
                    coalesce(s."isActive", true), $1::int, CASE WHEN s."sourceRef" IS NOT NULL THEN $2 END, s."sourceRef", $3::int
               FROM import_src s
              WHERE s.match_id IS NULL AND NOT s.dup
             RETURNING id, kind`,
      values: [c.userId, c.source, c.jobId],
    }),
  },

  places: {
    table: 'places',
    columns: `name text, kind text, latitude double precision, longitude double precision, province text, municipality text,
      address text, "openingHours" text, rooms integer, beds integer, phone text, website text, "sourceRef" text`,
    ready: 'true',
    match: (c) => [
      refMatch('places', 'p')(c),
      {
        text: `UPDATE import_src s SET match_id = (
                 SELECT p.id FROM places p
                  WHERE p.kind = s.kind AND lower(p.name) = lower(s.name)
                    AND point(p.longitude, p.latitude) <@ search_box(s.latitude, s.longitude, 100)
                  LIMIT 1)
                WHERE s.match_id IS NULL`,
        values: [],
      },
    ],
    dupKeys: [
      `coalesce('id:' || s.match_id, 'ref:' || s."sourceRef",
                'nm:' || s.kind || '|' || lower(s.name) || '|' || round(s.latitude::numeric, 4) || '|' || round(s.longitude::numeric, 4))`,
    ],
    update: (c) => ({
      text: `UPDATE places p SET name = s.name, kind = s.kind, latitude = s.latitude, longitude = s.longitude,
               province = coalesce(s.province, p.province), municipality = coalesce(s.municipality, p.municipality),
               address = coalesce(s.address, p.address), opening_hours = coalesce(s."openingHours", p.opening_hours),
               rooms = coalesce(s.rooms, p.rooms), beds = coalesce(s.beds, p.beds), phone = coalesce(s.phone, p.phone),
               website = coalesce(s.website, p.website),
               source = CASE WHEN p.source_ref IS NULL AND s."sourceRef" IS NOT NULL THEN $1 ELSE p.source END,
               source_ref = coalesce(p.source_ref, s."sourceRef")
             FROM import_src s
            WHERE p.id = s.match_id AND NOT s.dup
           RETURNING p.id`,
      values: [c.source],
    }),
    insert: (c) => ({
      text: `INSERT INTO places (name, kind, latitude, longitude, province, municipality, address, opening_hours, rooms, beds,
               phone, website, source, source_ref, import_id)
             SELECT s.name, s.kind, s.latitude, s.longitude, s.province, s.municipality, s.address, s."openingHours", s.rooms,
                    s.beds, s.phone, s.website, CASE WHEN s."sourceRef" IS NOT NULL THEN $1 END, s."sourceRef", $2::int
               FROM import_src s
              WHERE s.match_id IS NULL AND NOT s.dup
             RETURNING id`,
      values: [c.source, c.jobId],
    }),
  },

  events: {
    table: 'events',
    slugs: true,
    columns: `title text, category text, summary text, description text, "startsOn" date, "endsOn" date, "locationName" text,
      province text, municipality text, latitude double precision, longitude double precision, website text, "sourceRef" text,
      _slug text, _slug2 text`,
    ready: 's.region_code IS NOT NULL',
    match: (c) => [
      refMatch('events', 'e')(c),
      {
        text: `UPDATE import_src s SET match_id = e.id FROM events e
                WHERE s.match_id IS NULL AND lower(e.title) = lower(s.title) AND e.starts_on = s."startsOn"`,
        values: [],
      },
    ],
    dupKeys: [`coalesce('id:' || s.match_id, 'ref:' || s."sourceRef", 'nm:' || lower(s.title) || '|' || s."startsOn")`],
    update: (c) => ({
      text: `UPDATE events e SET title = s.title, category = s.category, summary = coalesce(s.summary, e.summary),
               description = coalesce(s.description, e.description), starts_on = s."startsOn",
               ends_on = coalesce(s."endsOn", s."startsOn"), location_name = coalesce(s."locationName", e.location_name),
               province = s.province, region_code = s.region_code, latitude = s.latitude, longitude = s.longitude,
               website = coalesce(s.website, e.website),
               source = CASE WHEN e.source_ref IS NULL AND s."sourceRef" IS NOT NULL THEN $1 ELSE e.source END,
               source_ref = coalesce(e.source_ref, s."sourceRef")
             FROM import_src s
            WHERE e.id = s.match_id AND NOT s.dup AND s.region_code IS NOT NULL AND ($2 OR e.status <> 'published')
           RETURNING e.id`,
      values: [c.source, c.canPublish],
    }),
    insert: (c) => ({
      text: `INSERT INTO events (slug, title, category, summary, description, starts_on, ends_on, location_name, province,
               region_code, latitude, longitude, website, status, published_at, published_by, created_by, source, source_ref, import_id)
             SELECT g.slug, s.title, s.category,
                    coalesce(s.summary, ($1::jsonb ->> s.category) || ' in ' ||
                             coalesce(s."locationName", concat_ws(', ', s.municipality, s.province)) || '.'),
                    s.description, s."startsOn", coalesce(s."endsOn", s."startsOn"),
                    coalesce(s."locationName", concat_ws(', ', s.municipality, s.province)), s.province, s.region_code,
                    s.latitude, s.longitude, s.website,
                    CASE WHEN $2 THEN 'published' ELSE 'draft' END, CASE WHEN $2 THEN now() END, CASE WHEN $2 THEN $3::int END,
                    $3::int, CASE WHEN s."sourceRef" IS NOT NULL THEN $4 END, s."sourceRef", $5::int
               FROM import_src s JOIN import_slugs g ON g.row_no = s.row_no
              WHERE s.match_id IS NULL AND NOT s.dup AND s.region_code IS NOT NULL
             RETURNING id`,
      values: [EVENT_NOUNS, c.publish, c.userId, c.source, c.jobId],
    }),
  },
};

/** Facility kinds the accessibility index is measured against. */
const NETWORK_KINDS = new Set(['airport', 'seaport', 'terminal', 'hospital']);
/** Slugs the destination API reserves for its own paths. */
const RESERVED_SLUGS = new Set(['points', 'options', 'export', 'favorites', 'new', 'nearby']);

// ── Progress ─────────────────────────────────────────────────────────────────
/** Writes what a running job is doing – on its own connection, so it is visible while the transaction runs. */
function progressWriter(jobId: number) {
  let last = 0;
  return async (phase: string, progress: number, force = false) => {
    const now = Date.now();
    if (!force && now - last < 400) return;
    last = now;
    await pool.query('UPDATE import_jobs SET phase = $2, progress = $3 WHERE id = $1', [jobId, phase, Math.max(0, Math.min(1, progress))]);
  };
}
type Progress = ReturnType<typeof progressWriter>;

// ── Creating ─────────────────────────────────────────────────────────────────
export interface NewImport {
  dataset: ImportDataset;
  fileName: string;
  fileBytes: number;
  format: ImportFormat;
  mapping: ImportMapping;
  options: ImportOptions;
}

/** Records a new import, ready to receive rows. */
export async function createJob(input: NewImport, userId: number | null): Promise<number> {
  const row = await one<{ id: number }>(
    `INSERT INTO import_jobs (dataset, file_name, file_bytes, file_format, options, mapping, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [input.dataset, input.fileName, input.fileBytes, input.format, JSON.stringify(input.options), JSON.stringify(input.mapping), userId],
  );
  return row.id;
}

// ── Staging ──────────────────────────────────────────────────────────────────
/** Server-side additions to a checked row: slugs for the tables that have them. */
function withSlugs(dataset: ImportDataset, row: MappedRow): MappedRow {
  if (dataset !== 'destinations' && dataset !== 'events') return row;
  const name = String(dataset === 'destinations' ? row.name : row.title);
  // A second choice of slug: the town for a destination, the year for an event.
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const extra = dataset === 'destinations' ? text(row.municipality) : text(row.startsOn).slice(0, 4);
  let a = slugify(name);
  if (RESERVED_SLUGS.has(a) || /^\d+$/.test(a)) a = `${a}-${dataset === 'destinations' ? 'place' : 'event'}`;
  const b = extra ? slugify(`${name} ${extra}`) : `${a}-2`;
  return { ...row, _slug: a, _slug2: b === a ? `${a}-2` : b };
}

export async function stageBatch(job: ImportJobRecord, body: unknown): Promise<{ staged: number; rejected: number }> {
  if (job.status !== 'uploading') throw conflict('This import is no longer accepting rows.');
  const batch = importBatchSchema.parse(body);
  if (job.rows_staged + batch.rows.length > IMPORT_MAX_ROWS) {
    throw new HttpError(413, `An import can hold at most ${IMPORT_MAX_ROWS.toLocaleString('en-PH')} rows – split the file.`, 'TOO_MANY_ROWS');
  }
  const schema = importRowSchema(job.dataset);
  const fieldLabel = new Map(IMPORT_DATASET_INFO[job.dataset].fields.map((f) => [f.key, f.label]));
  const valid: { n: number; d: MappedRow }[] = [];
  const issues: RowIssue[] = [...batch.issues];
  for (const [n, raw] of batch.rows) {
    const parsed = schema.safeParse(raw);
    if (parsed.success) valid.push({ n, d: withSlugs(job.dataset, parsed.data) });
    else {
      const first = parsed.error.issues[0];
      const key = String(first?.path[0] ?? '');
      issues.push({ row: n, field: fieldLabel.get(key) ?? (key || 'Row'), message: 'was rejected by the server check', level: 'error' });
    }
  }
  const serverRejected = batch.rows.length - valid.length;
  let staged = 0;
  if (valid.length) {
    const res = await pool.query(
      `INSERT INTO import_rows (job_id, row_no, data)
       SELECT $1, x.n, x.d FROM jsonb_to_recordset($2::jsonb) AS x(n integer, d jsonb)
       ON CONFLICT DO NOTHING`,
      [job.id, JSON.stringify(valid)],
    );
    staged = res.rowCount ?? 0;
  }
  const updated = await pool.query(
    `UPDATE import_jobs
        SET rows_read = rows_read + $2, rows_filtered = rows_filtered + $3, rows_rejected = rows_rejected + $4,
            rows_staged = rows_staged + $5,
            errors = CASE WHEN jsonb_array_length(errors) >= $7 THEN errors
                          ELSE (SELECT coalesce(jsonb_agg(e), '[]'::jsonb)
                                  FROM (SELECT e FROM jsonb_array_elements(errors || $6::jsonb) AS e LIMIT $7) x) END
      WHERE id = $1 AND status = 'uploading'`,
    [job.id, batch.read, batch.filtered, batch.rejected + serverRejected, staged, JSON.stringify(issues.slice(0, IMPORT_MAX_ISSUES)), IMPORT_MAX_ISSUES],
  );
  if (!updated.rowCount) throw conflict('This import is no longer accepting rows.');
  return { staged, rejected: batch.rejected + serverRejected };
}

// ── Preparing: the staged rows as a typed table, placed and matched ──────────
async function prepare(client: pg.PoolClient, job: ImportJobRecord, ctx: Ctx, progress: Progress): Promise<DatasetSql> {
  const ds = DATASETS[job.dataset];
  await client.query(`SET LOCAL statement_timeout = '30min'`);
  await progress('Preparing rows', 0.02, true);
  await client.query(
    `CREATE TEMP TABLE import_src ON COMMIT DROP AS
       SELECT r.row_no, x.* FROM import_rows r CROSS JOIN LATERAL jsonb_to_record(r.data) AS x(${ds.columns})
        WHERE r.job_id = $1`,
    [job.id],
  );
  await client.query(`ALTER TABLE import_src ADD COLUMN match_id integer, ADD COLUMN dup boolean NOT NULL DEFAULT false, ADD COLUMN region_code text`);
  await client.query('CREATE UNIQUE INDEX ON import_src (row_no)');
  await client.query('ANALYZE import_src');
  const range = (await client.query<{ lo: number | null; hi: number | null; n: number }>('SELECT min(row_no) AS lo, max(row_no) AS hi, count(*)::int AS n FROM import_src')).rows[0]!;
  if (range.n === 0 && job.rows_staged > 0) {
    throw new HttpError(409, 'The rows of this import are no longer in the staging area (the database restarted). Please read the file again.', 'STAGING_LOST');
  }

  // Place rows without a province or municipality: the boundary polygon they fall in, else the nearest one (coast).
  const layers = await boundaryLayers(client);
  const missing = Number(
    (await client.query<{ n: string }>('SELECT count(*) AS n FROM import_src WHERE province IS NULL OR municipality IS NULL')).rows[0]?.n ?? 0,
  );
  if (missing > 0 && range.lo !== null && range.hi !== null && (layers.municipalities || layers.provinces)) {
    const steps = Math.max(1, Math.min(20, Math.ceil(missing / 5000)));
    const width = Math.ceil((range.hi - range.lo + 1) / steps);
    for (let i = 0; i < steps; i++) {
      const from = range.lo + i * width;
      await progress('Finding province and municipality', 0.05 + (0.35 * i) / steps);
      if (layers.municipalities) {
        await client.query(
          `UPDATE import_src s SET municipality = coalesce(s.municipality, h.name), province = coalesce(s.province, h.province)
             FROM (SELECT s2.row_no, f.name, f.properties->>'province' AS province
                     FROM import_src s2
                     CROSS JOIN LATERAL (
                       SELECT f.name, f.properties FROM layer_features f
                        WHERE f.layer_id = $1
                          AND f.bbox @> box(point(s2.longitude, s2.latitude), point(s2.longitude, s2.latitude))
                          AND ${pointInFeatureSql('s2.longitude', 's2.latitude')}
                        LIMIT 1) f
                    WHERE (s2.province IS NULL OR s2.municipality IS NULL) AND s2.row_no BETWEEN $2 AND $3) h
            WHERE s.row_no = h.row_no`,
          [layers.municipalities, from, from + width - 1],
        );
      }
      if (layers.provinces) {
        await client.query(
          `UPDATE import_src s SET province = $4::jsonb ->> h.name
             FROM (SELECT s2.row_no, f.name FROM import_src s2
                     CROSS JOIN LATERAL (
                       SELECT f.name FROM layer_features f
                        WHERE f.layer_id = $1
                          AND f.bbox @> box(point(s2.longitude, s2.latitude), point(s2.longitude, s2.latitude))
                          AND ${pointInFeatureSql('s2.longitude', 's2.latitude')}
                        LIMIT 1) f
                    WHERE s2.province IS NULL AND s2.row_no BETWEEN $2 AND $3) h
            WHERE s.row_no = h.row_no`,
          [layers.provinces, from, from + width - 1, JSON.stringify(layers.provinceNames)],
        );
      }
    }
    // Points just off the coast (piers, small islands that simplified boundaries leave out): the nearest area within 25 km.
    const nearestLayer = layers.municipalities ?? layers.provinces;
    await progress('Finding province and municipality', 0.4);
    await client.query(
      `UPDATE import_src s
          SET municipality = coalesce(s.municipality, CASE WHEN $3 THEN h.name END),
              province = coalesce(s.province, CASE WHEN $3 THEN h.province ELSE $2::jsonb ->> h.name END)
         FROM (SELECT s2.row_no, n.name, n.province FROM import_src s2
                 CROSS JOIN LATERAL (
                   SELECT f.name, f.properties->>'province' AS province
                     FROM layer_feature_rings r JOIN layer_features f ON f.id = r.feature_id
                    WHERE f.layer_id = $1 AND NOT r.is_hole
                      AND r.bbox && search_box(s2.latitude, s2.longitude, 25000)
                    ORDER BY point(s2.longitude, s2.latitude) <-> r.ring
                    LIMIT 1) n
                WHERE s2.province IS NULL OR s2.municipality IS NULL) h
        WHERE s.row_no = h.row_no`,
      [nearestLayer, JSON.stringify(layers.provinceNames), nearestLayer === layers.municipalities],
    );
  }
  await client.query(
    `UPDATE import_src s SET region_code = m.region FROM jsonb_each_text($1::jsonb) AS m(province, region) WHERE m.province = s.province`,
    [PROVINCE_REGION_JSON],
  );

  await progress('Comparing with records already stored', 0.45, true);
  for (const st of ds.match(ctx)) await client.query(st.text, st.values);
  for (const key of ds.dupKeys) {
    await client.query(
      `UPDATE import_src s SET dup = true
         FROM (SELECT s.row_no, row_number() OVER (PARTITION BY ${key} ORDER BY s.row_no DESC) AS rn FROM import_src s WHERE NOT s.dup) d
        WHERE s.row_no = d.row_no AND d.rn > 1`,
    );
  }
  for (const st of ds.tidy?.(ctx) ?? []) await client.query(st.text, st.values);
  return ds;
}

interface Analysis {
  total: number;
  newRows: number;
  existing: number;
  duplicates: number;
  unplaced: number;
  locked: number;
}

async function analysisCounts(client: pg.PoolClient, ds: DatasetSql, ctx: Ctx): Promise<Analysis> {
  const lockedSql =
    (ds.table === 'destinations' || ds.table === 'events') && !ctx.canPublish
      ? `count(*) FILTER (WHERE NOT s.dup AND ${ds.ready} AND s.match_id IN (SELECT id FROM ${ds.table} WHERE status = 'published'))`
      : '0';
  const row = (
    await client.query<Record<keyof Analysis, number>>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE NOT s.dup AND ${ds.ready} AND s.match_id IS NULL)::int AS "newRows",
              count(*) FILTER (WHERE NOT s.dup AND ${ds.ready} AND s.match_id IS NOT NULL)::int AS existing,
              count(*) FILTER (WHERE s.dup)::int AS duplicates,
              count(*) FILTER (WHERE NOT s.dup AND NOT (${ds.ready}))::int AS unplaced,
              (${lockedSql})::int AS locked
         FROM import_src s`,
    )
  ).rows[0]!;
  return row;
}

function contextFor(job: ImportJobRecord, actor: Actor): Ctx {
  const options = importOptionsSchema.parse(job.options);
  const canPublish = can(actor.role, 'content.publish');
  return { jobId: job.id, source: options.source, userId: actor.id, canPublish, publish: options.publish && canPublish };
}

// ── Background work ──────────────────────────────────────────────────────────
const running = new Map<number, Promise<void>>();

function inBackground(jobId: number, work: () => Promise<void>): void {
  if (running.has(jobId)) return;
  const p = work()
    .catch(async (err: unknown) => {
      const message = err instanceof HttpError ? err.message : 'The import stopped because of an unexpected error. Nothing was changed.';
      if (!(err instanceof HttpError)) console.error(`[import ${jobId}]`, err);
      await pool
        .query(`UPDATE import_jobs SET status = 'failed', message = $2, phase = NULL, finished_at = now() WHERE id = $1 AND status IN ('analyzing', 'committing')`, [jobId, message])
        .catch(() => undefined);
    })
    .finally(() => running.delete(jobId));
  running.set(jobId, p);
}

/** Waits for a job's background work (tests and the command line). */
export async function settled(jobId: number): Promise<void> {
  await running.get(jobId);
}

export async function loadJobRecord(id: number, db: Db = pool): Promise<ImportJobRecord> {
  const job = await maybeOne<ImportJobRecord>(
    'SELECT id, dataset, file_name, status, options, created_by, rows_staged FROM import_jobs WHERE id = $1',
    [id],
    db,
  );
  if (!job) throw notFound('Import');
  return job;
}

/** The reader has sent every row: check them against the database (in the background). */
export async function finishUpload(job: ImportJobRecord, actor: Actor, readMs: number): Promise<void> {
  const res = await pool.query(`UPDATE import_jobs SET status = 'analyzing', read_ms = $2, phase = 'Checking', progress = 0 WHERE id = $1 AND status = 'uploading'`, [
    job.id,
    readMs,
  ]);
  if (!res.rowCount) throw conflict('This import has already been sent.');
  inBackground(job.id, () => analyze(job, actor));
}

async function analyze(job: ImportJobRecord, actor: Actor): Promise<void> {
  const progress = progressWriter(job.id);
  const ctx = contextFor(job, actor);
  const client = await pool.connect();
  let counts: Analysis;
  try {
    await client.query('BEGIN');
    const ds = await prepare(client, job, ctx, progress);
    await progress('Counting', 0.9, true);
    counts = await analysisCounts(client, ds, ctx);
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
  await pool.query(
    `UPDATE import_jobs SET status = 'ready', matched = $2, stats = $3, phase = NULL, progress = 1 WHERE id = $1 AND status = 'analyzing'`,
    [job.id, counts.existing, JSON.stringify({ analysis: counts })],
  );
}

/** Commits a checked import (in the background). */
export async function startCommit(job: ImportJobRecord, actor: Actor): Promise<void> {
  const res = await pool.query(`UPDATE import_jobs SET status = 'committing', phase = 'Starting', progress = 0, message = NULL WHERE id = $1 AND status = 'ready'`, [job.id]);
  if (!res.rowCount) throw conflict('Only a checked import can be committed.');
  inBackground(job.id, () => commit(job, actor));
}

interface PhotoTask {
  destinationId: number;
  url: string;
  credit: string | null;
  license: string | null;
  sourceUrl: string | null;
}

async function commit(job: ImportJobRecord, actor: Actor): Promise<void> {
  const started = Date.now();
  const progress = progressWriter(job.id);
  const ctx = contextFor(job, actor);
  const options = importOptionsSchema.parse(job.options);
  const info = IMPORT_DATASET_INFO[job.dataset];
  const photos: PhotoTask[] = [];

  await tx(async (client) => {
    // One import per table at a time, so two imports cannot both add the same new record.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`import:${job.dataset}`]);
    const ds = await prepare(client, job, ctx, progress);
    const counts = await analysisCounts(client, ds, ctx);

    await progress(`Saving ${info.many}`, 0.6, true);
    let updatedRows: { id: number; kind?: string }[] = [];
    if (options.onDuplicate === 'update') {
      const st = ds.update(ctx);
      updatedRows = (await client.query<{ id: number; kind?: string }>(st.text, st.values)).rows;
    }
    if (ds.slugs) {
      await client.query(
        `CREATE TEMP TABLE import_slugs ON COMMIT DROP AS
         WITH c AS (
           SELECT s.row_no, s._slug AS a, s._slug2 AS b,
                  row_number() OVER (PARTITION BY s._slug ORDER BY s.row_no) AS na,
                  row_number() OVER (PARTITION BY s._slug2 ORDER BY s.row_no) AS nb
             FROM import_src s WHERE s.match_id IS NULL AND NOT s.dup AND ${ds.ready})
         SELECT c.row_no,
                CASE WHEN c.na = 1 AND NOT EXISTS (SELECT 1 FROM ${ds.table} t WHERE t.slug = c.a) THEN c.a
                     WHEN c.nb = 1 AND NOT EXISTS (SELECT 1 FROM ${ds.table} t WHERE t.slug = c.b)
                          AND NOT EXISTS (SELECT 1 FROM c c2 WHERE c2.a = c.b AND c2.na = 1) THEN c.b
                     ELSE left(c.b, 60) || '-' || $1::int || '-' || c.row_no END AS slug
           FROM c`,
        [job.id],
      );
    }
    await progress(`Saving ${info.many}`, 0.75, true);
    const st = ds.insert(ctx);
    const insertedRows = (await client.query<{ id: number; kind?: string }>(st.text, st.values)).rows;

    // Derived data.
    let rescored = 0;
    if (job.dataset === 'destinations') {
      await progress('Computing accessibility scores', 0.88, true);
      rescored = await recomputeAccess(client, [...insertedRows, ...updatedRows].map((r) => r.id));
      if (options.fetchPhotos) {
        const tasks = await client.query<PhotoTask>(
          `SELECT d.id AS "destinationId", s."photoUrl" AS url, s."photoCredit" AS credit, s."photoLicense" AS license,
                  s."photoSourceUrl" AS "sourceUrl"
             FROM import_src s
             JOIN destinations d ON d.id = s.match_id OR (s.match_id IS NULL AND d.import_id = $1 AND d.name = s.name
                                                         AND d.municipality = s.municipality AND d.province = s.province)
            WHERE s."photoUrl" IS NOT NULL AND NOT s.dup AND NOT EXISTS (SELECT 1 FROM photos p WHERE p.destination_id = d.id)`,
          [job.id],
        );
        photos.push(...tasks.rows);
      }
    } else if (job.dataset === 'facilities' && [...insertedRows, ...updatedRows].some((r) => NETWORK_KINDS.has(r.kind ?? ''))) {
      await progress('Recomputing accessibility scores', 0.88, true);
      rescored = await recomputeAccess(client);
    }

    const inserted = insertedRows.length;
    const updated = updatedRows.length;
    const skipped = counts.existing - updated + counts.duplicates;
    const stats = { analysis: counts, rescored, photos: photos.length ? { queued: photos.length, stored: 0, failed: 0 } : undefined };
    await audit(client, null, {
      actorId: actor.id,
      action: 'imports.commit',
      entity: 'import',
      entityId: job.id,
      summary: `Imported ${inserted.toLocaleString('en-PH')} new and updated ${updated.toLocaleString('en-PH')} ${info.many} from “${job.file_name}”`,
      meta: { dataset: job.dataset, inserted, updated, skipped, unplaced: counts.unplaced, source: options.source },
    });
    await client.query('DELETE FROM import_rows WHERE job_id = $1', [job.id]);
    await client.query(
      `UPDATE import_jobs SET status = 'completed', inserted = $2, updated = $3, skipped = $4, stats = $5, merge_ms = $6,
              phase = $7, progress = 1, committed_at = now(), finished_at = now()
        WHERE id = $1`,
      [job.id, inserted, updated, skipped, JSON.stringify(stats), Date.now() - started, photos.length ? 'Downloading photos' : null],
    );
  });

  if (photos.length) await fetchPhotos(job.id, photos, actor.id);
}

// ── Photos given by address (destinations) ───────────────────────────────────
async function fetchPhotos(jobId: number, tasks: PhotoTask[], userId: number | null): Promise<void> {
  const { fetchRemoteImage } = await import('./remote-image.js');
  const { storeImage } = await import('../photos.js');
  let stored = 0;
  let failed = 0;
  let next = 0;
  // A server that limits the rate of requests (HTTP 429/503, as Wikimedia does for thumbnails it has to render)
  // pauses every worker – as long as it asks, or 10, 20, 40 … s – before the photo is tried again (up to 6 times).
  let pauseUntil = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const task = tasks[next++]!;
      for (let attempt = 0; ; attempt++) {
        // Another worker may lengthen the pause while this one waits.
        while (pauseUntil > Date.now()) await new Promise((resolve) => setTimeout(resolve, pauseUntil - Date.now()));
        try {
          const image = await storeImage(await fetchRemoteImage(task.url));
          await query(
            `INSERT INTO photos (destination_id, file_key, thumb_key, width, height, bytes, credit, license, source_url, position, uploaded_by)
             SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10 WHERE EXISTS (SELECT 1 FROM destinations WHERE id = $1)`,
            [task.destinationId, image.fileKey, image.thumbKey, image.width, image.height, image.bytes, task.credit, task.license, task.sourceUrl, userId],
          );
          stored++;
        } catch (err) {
          const { status, retryAfterS } = err as { status?: number; retryAfterS?: number | null };
          if ((status === 429 || status === 503) && attempt < 6) {
            pauseUntil = Math.max(pauseUntil, Date.now() + Math.min(120, retryAfterS ?? 10 * 2 ** attempt) * 1000);
            continue;
          }
          failed++;
        }
        break;
      }
      await pool
        .query(`UPDATE import_jobs SET phase = $2, stats = jsonb_set(stats, '{photos}', $3::jsonb) WHERE id = $1`, [
          jobId,
          `Downloading photos (${stored + failed} of ${tasks.length})`,
          JSON.stringify({ queued: tasks.length, stored, failed }),
        ])
        .catch(() => undefined);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, tasks.length) }, worker));
  await pool.query('UPDATE import_jobs SET phase = NULL WHERE id = $1', [jobId]).catch(() => undefined);
}

// ── Discarding and undoing ───────────────────────────────────────────────────
export async function discard(job: ImportJobRecord): Promise<void> {
  const res = await pool.query(
    `UPDATE import_jobs SET status = 'cancelled', phase = NULL, finished_at = now() WHERE id = $1 AND status IN ('uploading', 'ready', 'failed')`,
    [job.id],
  );
  if (!res.rowCount) throw conflict('This import cannot be discarded now.');
  await pool.query('DELETE FROM import_rows WHERE job_id = $1', [job.id]);
}

/** Removes the records an import created (records it updated keep their new values). */
export async function undo(job: ImportJobRecord, actor: Actor): Promise<number> {
  const ds = DATASETS[job.dataset];
  const info = IMPORT_DATASET_INFO[job.dataset];
  const files: { fileKey: string; thumbKey: string }[] = [];
  const removed = await tx(async (client) => {
    await client.query(`SET LOCAL statement_timeout = '10min'`);
    const locked = await maybeOne<{ status: ImportStatus }>('SELECT status FROM import_jobs WHERE id = $1 FOR UPDATE', [job.id], client);
    if (locked?.status !== 'completed') throw conflict('Only a completed import can be undone.');
    if (job.dataset === 'destinations') {
      files.push(
        ...(await query<{ fileKey: string; thumbKey: string }>(
          `SELECT p.file_key AS "fileKey", p.thumb_key AS "thumbKey" FROM photos p JOIN destinations d ON d.id = p.destination_id WHERE d.import_id = $1`,
          [job.id],
          client,
        )),
      );
    }
    const deleted = await client.query<{ kind?: string }>(
      `DELETE FROM ${ds.table} WHERE import_id = $1 RETURNING ${job.dataset === 'facilities' ? 'kind' : 'id'}`,
      [job.id],
    );
    const count = deleted.rowCount ?? 0;
    if (job.dataset === 'facilities' && deleted.rows.some((r) => NETWORK_KINDS.has(r.kind ?? ''))) await recomputeAccess(client);
    await client.query(`UPDATE import_jobs SET status = 'undone', removed = $2, undone_at = now(), undone_by = $3 WHERE id = $1`, [job.id, count, actor.id]);
    await audit(client, null, {
      actorId: actor.id,
      action: 'imports.undo',
      entity: 'import',
      entityId: job.id,
      summary: `Undid the import of “${job.file_name}”: removed ${count.toLocaleString('en-PH')} ${count === 1 ? info.one : info.many}`,
      meta: { dataset: job.dataset, removed: count },
    });
    return count;
  });
  await removeStoredImages(files);
  return removed;
}

// ── Housekeeping ─────────────────────────────────────────────────────────────
/**
 * At start-up: imports that were being checked or committed when the server stopped did not finish (a commit is one
 * transaction, so nothing was changed). Unfinished uploads are discarded after a day.
 */
export async function recoverImports(): Promise<void> {
  await pool.query(
    `UPDATE import_jobs SET status = 'failed', phase = NULL, finished_at = now(),
            message = 'The server restarted while this import was running. Nothing was changed – read the file again.'
      WHERE status IN ('analyzing', 'committing') AND id <> ALL($1::int[])`,
    [[...running.keys()]],
  );
  await cleanupImports();
}

export async function cleanupImports(): Promise<void> {
  const stale = await pool.query<{ id: number }>(
    `UPDATE import_jobs SET status = 'cancelled', phase = NULL, finished_at = now(),
            message = 'Not finished – discarded automatically.'
      WHERE (status = 'uploading' AND updated_at < now() - interval '1 day')
         OR (status IN ('ready', 'failed') AND updated_at < now() - interval '3 days' AND EXISTS (SELECT 1 FROM import_rows r WHERE r.job_id = import_jobs.id))
     RETURNING id`,
  );
  if (stale.rowCount) await pool.query('DELETE FROM import_rows WHERE job_id = ANY($1::int[])', [stale.rows.map((r) => r.id)]);
}
