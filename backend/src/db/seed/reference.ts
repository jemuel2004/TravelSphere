/**
 * Starter data for a new installation: the first administrator, the boundary layers, the open data in data/open-data
 * (airports, the facility network, destinations with their photos, places to stay, eat and get cash – imported
 * through the same engine as Admin Panel → Import data), travel guides and festivals. Every step skips what already
 * exists, so the seed can be run again safely.
 */
import fs from 'node:fs';
import path from 'node:path';
import type pg from 'pg';
import { PROVINCE_REGION } from '../../../../shared/constants.js';
import { IMPORT_DATASET_INFO, type ImportDataset, type ImportMapping } from '../../../../shared/imports.js';
import { eventInputSchema, layerMetaSchema, type LayerMetaInput } from '../../../../shared/schemas.js';
import { BACKEND_ROOT, config } from '../../config/env.js';
import { recomputeAccess } from '../../services/access.js';
import { MUNICIPALITY_LAYER_NAME, PROVINCE_LAYER_NAME } from '../../services/boundaries.js';
import { importFile } from '../../services/imports/run-file.js';
import { insertLayer, parseGeoJson } from '../../services/layer-import.js';
import { removeStoredImages, storeImage } from '../../services/photos.js';
import { revokeUserSessions } from '../../services/session.js';
import { readStoredFile } from '../../services/storage.js';
import { generatePassword, hashPassword } from '../../utils/security.js';
import { slugify } from '../../utils/sql.js';
import { maybeOne, pool, query, tx } from '../pool.js';
import { SEED_ARTICLES, SEED_EVENTS } from './content-data.js';

type Log = (msg: string) => void;

/** The open-data folder at the repository root (shipped with the backend's deploy). */
export const OPEN_DATA_DIR = path.resolve(BACKEND_ROOT, '..', 'data', 'open-data');

/** Creates the first administrator when none exists. Returns its id. */
export async function ensureAdmin(log: Log = console.info): Promise<number> {
  const existing = await maybeOne<{ id: number }>(`SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`);
  if (existing) {
    log('  → administrator account already exists');
    return existing.id;
  }
  const email = config.seed.email.trim().toLowerCase();
  const generated = !config.seed.password;
  const password = config.seed.password || generatePassword(16);
  if (password.length < 10) throw new Error('SEED_ADMIN_PASSWORD must be at least 10 characters long.');
  const row = await maybeOne<{ id: number }>(
    `INSERT INTO users (email, password_hash, full_name, role, privacy_consent_at)
     VALUES ($1, $2, $3, 'admin', now())
     ON CONFLICT (email) DO UPDATE SET role = 'admin', is_active = true
     RETURNING id`,
    [email, await hashPassword(password), config.seed.name],
  );
  log(`  → administrator created: ${email}`);
  if (generated) {
    log(`    generated password: ${password}`);
    log('    (shown only once – sign in and change it under Admin Panel → Settings → Password)');
  }
  return row!.id;
}

/**
 * Recovery for a lost administrator password: sets a new one for SEED_ADMIN_EMAIL (or the first administrator),
 * re-activates the account and signs it out everywhere. Uses SEED_ADMIN_PASSWORD when set, otherwise generates one.
 */
export async function resetAdminPassword(log: Log = console.info): Promise<void> {
  const email = config.seed.email.trim().toLowerCase();
  const admin =
    (await maybeOne<{ id: number; email: string }>(`SELECT id, email FROM users WHERE email = $1 AND role = 'admin'`, [email])) ??
    (await maybeOne<{ id: number; email: string }>(`SELECT id, email FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`));
  if (!admin) throw new Error('There is no administrator yet. Run: npm run db:seed');
  const generated = !config.seed.password;
  const password = config.seed.password || generatePassword(16);
  if (password.length < 10) throw new Error('SEED_ADMIN_PASSWORD must be at least 10 characters long.');
  const hash = await hashPassword(password);
  await tx(async (client) => {
    await query('UPDATE users SET password_hash = $2, is_active = true WHERE id = $1', [admin.id, hash], client);
    await revokeUserSessions(admin.id, undefined, client);
    await query(
      `INSERT INTO audit_logs (actor_id, action, entity, entity_id, summary) VALUES (NULL, 'user.password_reset', 'user', $1, $2)`,
      [String(admin.id), `Administrator password reset from the command line for ${admin.email}`],
      client,
    );
  });
  log(`  → new password set for ${admin.email}`);
  log(generated ? `    password: ${password}` : '    password: the SEED_ADMIN_PASSWORD value from backend/.env');
  log('    (shown only once – the account was logged out everywhere; change the password after logging in)');
}

async function destinationIds(client: pg.PoolClient): Promise<Map<string, number>> {
  const rows = await query<{ id: number; name: string }>('SELECT id, name FROM destinations', [], client);
  return new Map(rows.map((r) => [r.name, r.id]));
}

async function seedArticles(client: pg.PoolClient, adminId: number, log: Log): Promise<number> {
  const ids = await destinationIds(client);
  let created = 0;
  for (const a of SEED_ARTICLES) {
    const row = await maybeOne(
      `INSERT INTO articles (slug, title, summary, body, category, destination_id, status, published_at, published_by, author_id)
       VALUES ($1, $2, $3, $4, $5, $6, 'published', now(), $7, $7)
       ON CONFLICT (slug) DO NOTHING RETURNING id`,
      [a.slug, a.title, a.summary, a.body, a.category, (a.destination && ids.get(a.destination)) || null, adminId],
      client,
    );
    if (row) created++;
  }
  log(`  → guides: ${created} added`);
  return created;
}

/**
 * Covers for the starter guides: a copy of the photo of a place each guide is about, with its credit. A guide that
 * has been edited is left alone, so a cover that staff changed or removed stays that way.
 */
async function seedGuideCovers(log: Log): Promise<void> {
  let added = 0;
  for (const a of SEED_ARTICLES) {
    const photo = await maybeOne<{ articleId: number; key: string; name: string; credit: string | null; sourceUrl: string | null }>(
      `SELECT a.id AS "articleId", p.file_key AS key, d.name, p.source_url AS "sourceUrl",
              CASE WHEN p.credit IS NOT NULL THEN 'Photo: ' || concat_ws(', ', p.credit, p.license) END AS credit
         FROM articles a
         JOIN destinations d ON d.name = $2
         JOIN photos p ON p.destination_id = d.id
        WHERE a.slug = $1 AND a.cover_key IS NULL AND a.updated_at = a.created_at
        ORDER BY p.position, p.id LIMIT 1`,
      [a.slug, a.coverFrom],
    );
    const data = photo && (await readStoredFile(photo.key));
    if (!data) continue;
    const image = await storeImage(data);
    try {
      await query(
        `UPDATE articles SET cover_key = $2, cover_thumb_key = $3, cover_width = $4, cover_height = $5,
                cover_alt = $6, cover_credit = $7, cover_source_url = $8
          WHERE id = $1`,
        [photo.articleId, image.fileKey, image.thumbKey, image.width, image.height, photo.name, photo.credit, photo.sourceUrl],
      );
    } catch (err) {
      await removeStoredImages([image]);
      throw err;
    }
    added++;
  }
  log(`  → guide covers: ${added} added`);
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** The next occurrence of every festival (this year's, or next year's once it is over). */
async function seedEvents(client: pg.PoolClient, adminId: number, log: Log): Promise<number> {
  const ids = await destinationIds(client);
  const today = isoDay(new Date());
  const year = Number(today.slice(0, 4));
  let created = 0;
  for (const e of SEED_EVENTS) {
    let [starts, ends] = e.dates(year);
    if (isoDay(ends) < today) [starts, ends] = e.dates(year + 1);
    const input = eventInputSchema.parse({
      title: e.title,
      category: e.category,
      summary: e.summary,
      description: e.description,
      startsOn: isoDay(starts),
      endsOn: isoDay(ends),
      locationName: e.locationName,
      province: e.province,
      latitude: e.latitude,
      longitude: e.longitude,
      destinationId: (e.destination && ids.get(e.destination)) || null,
    });
    const row = await maybeOne(
      `INSERT INTO events (slug, title, category, summary, description, starts_on, ends_on, location_name, province, region_code,
                           latitude, longitude, destination_id, status, published_at, published_by, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'published', now(), $14, $14)
       ON CONFLICT (slug) DO NOTHING RETURNING id`,
      [
        slugify(`${input.title} ${input.startsOn.slice(0, 4)}`),
        input.title,
        input.category,
        input.summary,
        input.description,
        input.startsOn,
        input.endsOn,
        input.locationName,
        input.province,
        PROVINCE_REGION[input.province],
        input.latitude,
        input.longitude,
        input.destinationId,
        adminId,
      ],
      client,
    );
    if (row) created++;
  }
  log(`  → festivals and events: ${created} added`);
  return created;
}

interface BoundaryLayer {
  file: string;
  nameProperty: string;
  meta: LayerMetaInput;
}

/** Boundary layers (open data): the map shows them, analysis uses them, and imports place records with them. */
const BOUNDARY_LAYERS: BoundaryLayer[] = [
  {
    file: 'ph-provinces.geojson',
    nameProperty: 'shapeName',
    meta: {
      name: PROVINCE_LAYER_NAME,
      description:
        'Province boundaries (2020), simplified for the web. Used for the province choropleth in Map → Analysis. Metro Manila appears as its four districts.',
      category: 'boundary',
      color: '#64748b',
      showByDefault: false,
      nameProperty: 'shapeName',
      source: 'geoBoundaries gbOpen PHL ADM2 – NAMRIA / PSA via OCHA Philippines (CC BY 3.0 IGO)',
    },
  },
  {
    file: 'ph-municipalities.geojson',
    nameProperty: 'name',
    meta: {
      name: MUNICIPALITY_LAYER_NAME,
      description:
        'City and municipality boundaries (2020), simplified for the web, with the province of each (Maguindanao divided as in 2022). Imports use them to fill in the city or municipality of a record.',
      category: 'boundary',
      color: '#94a3b8',
      showByDefault: false,
      nameProperty: 'name',
      source: 'geoBoundaries gbOpen PHL ADM3 – NAMRIA / PSA via OCHA Philippines (CC BY 3.0 IGO)',
    },
  },
];

async function seedBoundaries(adminId: number, log: Log): Promise<void> {
  for (const layer of BOUNDARY_LAYERS) {
    const exists = await maybeOne('SELECT 1 FROM map_layers WHERE name = $1', [layer.meta.name]);
    if (exists) {
      log(`  → ${layer.meta.name}: already present`);
      continue;
    }
    const file = path.join(OPEN_DATA_DIR, layer.file);
    if (!fs.existsSync(file)) {
      log(`  → ${layer.meta.name}: skipped, ${path.relative(process.cwd(), file)} not found`);
      continue;
    }
    const features = parseGeoJson(JSON.parse(fs.readFileSync(file, 'utf8')), layer.nameProperty);
    const meta = layerMetaSchema.parse(layer.meta);
    await tx(async (client) => {
      const id = await insertLayer(client, meta, features, adminId);
      await query(`UPDATE map_layers SET status = 'published', published_at = now(), published_by = $2 WHERE id = $1`, [id, adminId], client);
    });
    log(`  → ${layer.meta.name}: ${features.length.toLocaleString('en-PH')} areas added`);
  }
}

interface OpenDataImport {
  file: string;
  dataset: ImportDataset;
  /** Stored with each record, with its id in that source – re-importing a newer copy updates the same records. */
  source: string;
  label: string;
  publish?: boolean;
}

/** Wikimedia limits how fast its photos can be fetched, so the first seed spends most of its time on them. */
const PHOTO_TIME = 'about 15 minutes';

/** In this order: the facility network first, so destinations are scored against it as they arrive. */
const OPEN_DATA_IMPORTS: OpenDataImport[] = [
  { file: 'ph-airports.csv', dataset: 'facilities', source: 'ourairports', label: 'airports (OurAirports)' },
  {
    file: 'ph-facilities-osm.csv.gz',
    dataset: 'facilities',
    source: 'osm',
    label: 'seaports, terminals, hospitals, police stations and tourist offices (OpenStreetMap)',
  },
  { file: 'ph-destinations.csv', dataset: 'destinations', source: 'wikidata', label: 'destinations (TravelSphere, Wikidata, Wikipedia)', publish: true },
  { file: 'ph-places.csv.gz', dataset: 'places', source: 'osm', label: 'places to stay, eat and get cash (OpenStreetMap)' },
];

/** The open-data files use the import fields' names as column names. */
const columnMapping = (dataset: ImportDataset): ImportMapping => ({
  filters: [],
  fields: Object.fromEntries(IMPORT_DATASET_INFO[dataset].fields.map((f) => [f.key, { columns: [f.key] }])),
});

async function seedOpenData(adminId: number, log: Log): Promise<void> {
  const count = (v: number) => v.toLocaleString('en-PH');
  for (const item of OPEN_DATA_IMPORTS) {
    const file = path.join(OPEN_DATA_DIR, item.file);
    if (!fs.existsSync(file)) {
      log(`  → ${item.label}: skipped, ${item.file} not found`);
      continue;
    }
    const photos = item.dataset === 'destinations' && config.seed.photos;
    const done = await maybeOne<{ id: number; phase: string | null }>(
      `SELECT id, phase FROM import_jobs WHERE file_name = $1 AND status = 'completed' ORDER BY id DESC LIMIT 1`,
      [item.file],
    );
    // The photos are downloaded after the import is saved: if a seed was stopped during the download, running it
    // again fetches only the missing photos (the records are left as they are).
    const resume = photos && !!done?.phase?.startsWith('Downloading photos');
    if (done) {
      if (!resume) {
        log(`  → ${item.label}: already imported`);
        continue;
      }
      await query('UPDATE import_jobs SET phase = NULL WHERE id = $1', [done.id]);
    }
    const started = Date.now();
    if (resume) log('    (downloading the destination photos that are still missing from Wikimedia Commons)');
    else if (photos) log(`    (downloading one photo per destination from Wikimedia Commons – ${PHOTO_TIME}; SEED_PHOTOS=false skips them)`);
    const r = await importFile({
      dataset: item.dataset,
      file,
      mapping: columnMapping(item.dataset),
      options: { source: item.source, publish: !!item.publish, onDuplicate: resume ? 'skip' : 'update', fetchPhotos: photos },
      actor: { id: adminId, role: 'admin' },
    });
    if (r.status !== 'completed') throw new Error(`Importing ${item.file} did not complete: ${r.message ?? r.status}`);
    const extra = [
      r.analysis?.unplaced ? `${count(r.analysis.unplaced)} outside the boundaries` : '',
      r.rowsRejected ? `${count(r.rowsRejected)} not valid` : '',
      r.photos ? `${count(r.photos.stored)} photos${r.photos.failed ? ` (${count(r.photos.failed)} could not be downloaded)` : ''}` : '',
    ].filter(Boolean);
    log(
      `  → ${item.label}: ${count(r.inserted)} added, ${count(r.updated)} updated${extra.length ? `, ${extra.join(', ')}` : ''} (${((Date.now() - started) / 1000).toFixed(1)} s)`,
    );
  }
}

/** Everything a new installation starts with. */
export async function seedReference(log: Log = console.info): Promise<void> {
  const adminId = await ensureAdmin(log);
  await seedBoundaries(adminId, log);
  await seedOpenData(adminId, log);
  await tx(async (client) => {
    await seedArticles(client, adminId, log);
    await seedEvents(client, adminId, log);
  });
  await seedGuideCovers(log);
  const scored = await recomputeAccess(pool);
  log(`  → accessibility scores computed for ${scored.toLocaleString('en-PH')} destination(s)`);
}
