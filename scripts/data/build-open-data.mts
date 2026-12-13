/**
 * Builds the open-data files in data/open-data that `npm run db:seed` imports, from their published sources:
 *
 *   npm run data:build                    every step
 *   npm run data:build -- places          one step: boundaries | facilities | places | destinations
 *
 * Downloads and API answers are kept in data/.cache (not committed): delete a file there to fetch it again.
 * Requests carry a generic User-Agent and are spaced out to respect the services' limits. data/open-data/README.md
 * lists every source with its licence.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { fileSource } from '../../backend/src/services/imports/file-source.js';
import { inspectLayout, readRecords, representativePoint, type SourceRecord } from '../../shared/import-readers.js';
import { compileMapping, IMPORT_PRESETS, municipalityName, type ImportDataset, type ImportMapping, type MappedRow } from '../../shared/imports.js';
import { PROVINCE_REGION, provinceFromBoundary, type Activity, type DestinationCategory } from '../../shared/constants.js';
import { CURATED_DESTINATIONS } from './curated-destinations.js';
import { PHOTO_CHOICES } from './photo-choices.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'data', 'open-data');
const CACHE = path.join(ROOT, 'data', '.cache');
const UA = 'TravelSphere-data/1.0 (open-source tourism GIS)';
const HOT = 'https://production-raw-data-api.s3.amazonaws.com/ISO3/PHL';

const SOURCES = {
  poi: { url: `${HOT}/points_of_interest/hotosm_phl_points_of_interest_osm_geojson.zip`, file: 'hot_points_of_interest.zip' },
  health: { url: `${HOT}/health_facilities/hotosm_phl_health_facilities_osm_geojson.zip`, file: 'hot_health_facilities.zip' },
  ports: { url: `${HOT}/sea_ports/hotosm_phl_sea_ports_osm_geojson.zip`, file: 'hot_sea_ports.zip' },
  airports: { url: 'https://davidmegginson.github.io/ourairports-data/airports.csv', file: 'ourairports.csv' },
  adm3: {
    url: 'https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/PHL/ADM3/geoBoundaries-PHL-ADM3_simplified.geojson',
    file: 'adm3_simplified.geojson',
  },
} as const;

const log = (msg: string) => console.info(msg);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const n = (v: number) => v.toLocaleString('en-PH');

// ── Downloads and API answers ────────────────────────────────────────────────
async function cached(key: keyof typeof SOURCES): Promise<string> {
  const { url, file } = SOURCES[key];
  const target = path.join(CACHE, file);
  if (fs.existsSync(target)) return target;
  fs.mkdirSync(CACHE, { recursive: true });
  log(`  downloading ${url}`);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status}): ${url}`);
  await pipeline(Readable.fromWeb(res.body as never), fs.createWriteStream(`${target}.part`));
  fs.renameSync(`${target}.part`, target);
  return target;
}

const API_CACHE = path.join(CACHE, 'api-cache.json');
let apiCache: Record<string, unknown> | null = null;
let lastRequest = 0;

/** A JSON API answer, remembered in data/.cache so the build can be re-run without asking again. */
async function api<T>(url: string, spacing = 250): Promise<T> {
  apiCache ??= fs.existsSync(API_CACHE) ? (JSON.parse(fs.readFileSync(API_CACHE, 'utf8')) as Record<string, unknown>) : {};
  if (url in apiCache) return apiCache[url] as T;
  for (let attempt = 0; ; attempt++) {
    const wait = lastRequest + spacing - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json, application/sparql-results+json' } });
    if (res.ok) {
      const data = (await res.json()) as T;
      apiCache[url] = data;
      return data;
    }
    if (attempt >= 5 || ![429, 500, 502, 503, 504].includes(res.status)) throw new Error(`HTTP ${res.status} for ${url.slice(0, 160)}`);
    await sleep((Number(res.headers.get('retry-after')) || 4 * (attempt + 1)) * 1000);
  }
}

const saveApiCache = () => {
  if (apiCache) fs.writeFileSync(API_CACHE, JSON.stringify(apiCache));
};

// ── Files ────────────────────────────────────────────────────────────────────
/** A value as text: strings as they are, numbers and booleans written out, anything else as JSON. */
function text(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v) ?? '';
}

function csvLine(values: unknown[]): string {
  return values
    .map((v) => {
      if (v === null || v === undefined) return '';
      const s = Array.isArray(v) ? v.map(text).join(';') : text(v);
      return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
    })
    .join(',');
}

function writeCsv(name: string, columns: string[], rows: Record<string, unknown>[]): void {
  const body = `${[csvLine(columns), ...rows.map((r) => csvLine(columns.map((c) => r[c])))].join('\n')}\n`;
  const file = path.join(OUT, name);
  fs.writeFileSync(file, name.endsWith('.gz') ? zlib.gzipSync(body, { level: 9 }) : body);
  log(`  → ${name}: ${n(rows.length)} rows, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
}

async function* recordsOf(file: string): AsyncGenerator<SourceRecord> {
  const src = await fileSource(file);
  try {
    const layout = await inspectLayout(src);
    if (!layout.plan) throw new Error(`Cannot read ${file}`);
    for await (const batch of readRecords(src, layout.plan)) yield* batch.records;
  } finally {
    await src.close();
  }
}

/** Rows of a file as the importer would check them (same mapping code, same normalisation). */
async function mapRecords(
  records: AsyncIterable<SourceRecord>,
  dataset: ImportDataset,
  mapping: ImportMapping,
  prepare: (r: SourceRecord) => SourceRecord | null = (r) => r,
): Promise<MappedRow[]> {
  const check = compileMapping(dataset, mapping);
  const rows: MappedRow[] = [];
  let row = 0;
  let rejected = 0;
  for await (const record of records) {
    row++;
    const r = prepare(record);
    if (!r) continue;
    const out = check(r, row);
    if (out.kind === 'ok') rows.push(out.row);
    else if (out.kind === 'rejected') rejected++;
  }
  if (rejected) log(`    (${n(rejected)} rows not valid, left out)`);
  return rows;
}

const preset = (id: string) => {
  const p = IMPORT_PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`No preset ${id}`);
  return p;
};

// ── Geometry ─────────────────────────────────────────────────────────────────
type Position = [number, number];
type Polygon = Position[][];
interface Area {
  name: string;
  province: string | null;
  polygons: Polygon[];
  bbox: [number, number, number, number];
}

function polygonsOf(geometry: { type: string; coordinates: unknown } | null): Polygon[] {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates as Polygon];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates as Polygon[];
  return [];
}

function bboxOf(polygons: Polygon[]): [number, number, number, number] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of polygons)
    for (const [x, y] of p[0] ?? []) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  return [x0, y0, x1, y1];
}

function inRing(x: number, y: number, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const inArea = (x: number, y: number, a: Area) =>
  x >= a.bbox[0] && x <= a.bbox[2] && y >= a.bbox[1] && y <= a.bbox[3] && a.polygons.some((p) => inRing(x, y, p[0]!) && !p.slice(1).some((h) => inRing(x, y, h)));

/** Distance in metres from a point to the nearest edge of an area (0 inside). */
function distanceTo(x: number, y: number, a: Area): number {
  if (inArea(x, y, a)) return 0;
  const kx = 111_320 * Math.cos((y * Math.PI) / 180);
  const ky = 110_540;
  let best = Infinity;
  for (const p of a.polygons)
    for (const ring of p)
      for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = ring[i - 1]!;
        const [bx, by] = ring[i]!;
        const dx = (bx - ax) * kx;
        const dy = (by - ay) * ky;
        const px = (x - ax) * kx;
        const py = (y - ay) * ky;
        const t = dx || dy ? Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy))) : 0;
        best = Math.min(best, Math.hypot(px - t * dx, py - t * dy));
      }
  return best;
}

/** The area a point lies in, else the nearest one within `withinM` metres (piers, islets left out by simplification). */
function locate(x: number, y: number, areas: Area[], withinM = 25_000): Area | null {
  const inside = areas.find((a) => inArea(x, y, a));
  if (inside) return inside;
  const pad = withinM / 100_000;
  let best: Area | null = null;
  let bestD = withinM;
  for (const a of areas) {
    if (x < a.bbox[0] - pad || x > a.bbox[2] + pad || y < a.bbox[1] - pad || y > a.bbox[3] + pad) continue;
    const d = distanceTo(x, y, a);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return best;
}

const roundCoords = (c: unknown, digits: number): unknown => {
  if (typeof c === 'number') return Number(c.toFixed(digits));
  if (!Array.isArray(c)) return c;
  const out = c.map((x) => roundCoords(x, digits));
  // Rings: drop points that became repeats after rounding.
  if (Array.isArray(out[0]) && typeof (out[0] as unknown[])[0] === 'number') {
    return out.filter((p, i) => i === 0 || i === out.length - 1 || JSON.stringify(p) !== JSON.stringify(out[i - 1]));
  }
  return out;
};

function loadAreas(file: string, nameOf: (props: Record<string, string>) => string | null, provinceOf?: (props: Record<string, string>) => string | null): Area[] {
  const json = JSON.parse(fs.readFileSync(file, 'utf8')) as { features: { properties: Record<string, string>; geometry: { type: string; coordinates: unknown } }[] };
  const areas: Area[] = [];
  for (const f of json.features) {
    const polygons = polygonsOf(f.geometry);
    const name = nameOf(f.properties);
    if (!polygons.length || !name) {
      log(`    ! area left out: ${JSON.stringify(f.properties).slice(0, 120)}`);
      continue;
    }
    areas.push({ name, province: provinceOf ? provinceOf(f.properties) : name, polygons, bbox: bboxOf(polygons) });
  }
  return areas;
}

// The 2020 boundaries still show Maguindanao, which was divided in 2022: its towns are assigned by name below.
const provinceAreas = () =>
  loadAreas(path.join(OUT, 'ph-provinces.geojson'), (p) => provinceFromBoundary(p.shapeName) ?? (/^maguindanao$/i.test(p.shapeName ?? '') ? 'Maguindanao' : null));

const MANILA_DISTRICTS = new Set(['Binondo', 'Ermita', 'Intramuros', 'Malate', 'Paco', 'Pandacan', 'Port Area', 'Quiapo', 'Sampaloc', 'San Miguel', 'San Nicolas', 'Santa Ana', 'Santa Cruz', 'Tondo I / II']);

/** Republic Act 11550 (2022): the towns of Maguindanao del Norte; the others went to Maguindanao del Sur. */
const MAGUINDANAO_DEL_NORTE = new Set(
  ['Barira', 'Buldon', 'Datu Blah T. Sinsuat', 'Datu Odin Sinsuat', 'Kabuntalan', 'Matanog', 'Northern Kabuntalan', 'Parang', 'Sultan Kudarat', 'Sultan Mastura', 'Talitay', 'Upi', 'Cotabato City'].map((t) => t.toLowerCase()),
);
const municipalityAreas = () =>
  loadAreas(
    path.join(OUT, 'ph-municipalities.geojson'),
    (p) => p.name ?? null,
    (p) => p.province ?? null,
  );

// ── Step: city and municipality boundaries ──────────────────────────────────
async function buildBoundaries(): Promise<void> {
  log('Cities and municipalities (geoBoundaries ADM3)…');
  const provinces = provinceAreas();
  const adm3 = JSON.parse(fs.readFileSync(await cached('adm3'), 'utf8')) as {
    features: { properties: Record<string, string>; geometry: { type: string; coordinates: unknown } }[];
  };
  const features: string[] = [];
  const unplaced: string[] = [];
  for (const f of adm3.features) {
    const polygons = polygonsOf(f.geometry);
    if (!polygons.length) continue;
    let name = municipalityName(f.properties.shapeName ?? '');
    // The province most of the area lies in: a grid of points inside the area votes (borders of the two
    // boundary sets differ a little after simplification, so single points near an edge can fall either side).
    const largest = polygons.reduce((a, b) => (bboxArea(bboxOf([b])) > bboxArea(bboxOf([a])) ? b : a));
    const [x0, y0, x1, y1] = bboxOf([largest]);
    const own: Area = { name, province: null, polygons, bbox: bboxOf(polygons) };
    const votes = new Map<string, number>();
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 9; j++) {
        const x = x0 + ((i + 0.5) / 9) * (x1 - x0);
        const y = y0 + ((j + 0.5) / 9) * (y1 - y0);
        if (!inArea(x, y, own)) continue;
        const p = provinces.find((a) => inArea(x, y, a));
        if (p) votes.set(p.name, (votes.get(p.name) ?? 0) + 1);
      }
    let province = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    if (!province) {
      const rp = representativePoint({ type: 'MultiPolygon', coordinates: polygons });
      province = rp ? (locate(rp[0], rp[1], provinces)?.name ?? null) : null;
    }
    if (province === 'Maguindanao') province = MAGUINDANAO_DEL_NORTE.has(name.toLowerCase()) ? 'Maguindanao del Norte' : 'Maguindanao del Sur';
    // The City of Manila is mapped as its fourteen districts: they keep the city's name.
    if (province === 'Metro Manila' && MANILA_DISTRICTS.has(name)) name = 'Manila';
    if (!province) unplaced.push(name);
    features.push(JSON.stringify({ type: 'Feature', properties: { name, province }, geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates, 4) } }));
  }
  const file = path.join(OUT, 'ph-municipalities.geojson');
  fs.writeFileSync(file, `{"type":"FeatureCollection","features":[\n${features.join(',\n')}\n]}\n`);
  log(`  → ph-municipalities.geojson: ${n(features.length)} areas, ${(fs.statSync(file).size / 1048576).toFixed(1)} MB`);
  if (unplaced.length) log(`    ! no province found for: ${unplaced.join(', ')}`);
}
const bboxArea = (b: [number, number, number, number]) => (b[2] - b[0]) * (b[3] - b[1]);

// ── Step: facilities ─────────────────────────────────────────────────────────
const FACILITY_COLUMNS = ['name', 'kind', 'code', 'latitude', 'longitude', 'province', 'municipality', 'sourceRef'];

async function buildFacilities(): Promise<void> {
  log('Airports (OurAirports)…');
  const airports = await mapRecords(recordsOf(await cached('airports')), 'facilities', preset('ourairports').mapping('facilities'));
  writeCsv('ph-airports.csv', FACILITY_COLUMNS, airports);

  log('Seaports, bus terminals, hospitals, police stations and tourist offices (OpenStreetMap via HOT)…');
  const osm = preset('osm-hot').mapping('facilities');
  const mapping: ImportMapping = { filters: [{ column: 'name', op: 'not_empty' }], fields: { ...osm.fields, kind: { columns: ['_kind'] } } };
  const tag = (r: SourceRecord, k: string) => text(r[k]).toLowerCase();
  const byRef = new Map<string, MappedRow>();
  const add = (rows: MappedRow[]) => rows.forEach((r) => byRef.set(String(r.sourceRef), r));

  // Ports that are only for fishing, cargo, fuel, ship repair or the navy, by name ("… Fish Port", "… Shipyard").
  const notForPassengers = (r: SourceRecord) =>
    /\bfish(ing)?\b|\bfish ?port|\bcargo\b|shipyard|dry ?dock|\boil\b|\bfuel\b|\bdepot\b|\bcoast ?guard\b|\bnav(y|al)\b|\bmarina\b/i.test(text(r.name));
  add(
    await mapRecords(recordsOf(await cached('poi')), 'facilities', mapping, (r) => {
      const amenity = tag(r, 'amenity');
      let kind = amenity === 'police' ? 'police' : amenity === 'bus_station' ? 'terminal' : amenity === 'ferry_terminal' && !notForPassengers(r) ? 'seaport' : '';
      // Tourist offices: information points whose name says so (boards and guideposts rarely have one).
      if (!kind && tag(r, 'tourism') === 'information' && /touris|visitor|information (center|centre|office)/i.test(text(r.name))) kind = 'tourist_center';
      return kind ? { ...r, _kind: kind } : null;
    }),
  );
  add(
    await mapRecords(recordsOf(await cached('health')), 'facilities', mapping, (r) =>
      tag(r, 'amenity') === 'hospital' || tag(r, 'healthcare') === 'hospital' ? { ...r, _kind: 'hospital' } : null,
    ),
  );
  add(
    await mapRecords(recordsOf(await cached('ports')), 'facilities', mapping, (r) => {
      // Passenger ports: ferry terminals and ports that are not only for fishing, cargo, fuel or ship repair.
      const port = tag(r, 'port');
      const passenger = (!port || /roro|passenger|cruise/.test(port)) && !notForPassengers(r);
      const isPort = tag(r, 'amenity') === 'ferry_terminal' || tag(r, 'industrial') === 'port' || tag(r, 'landuse') === 'harbour' || tag(r, 'harbour') === 'yes';
      return isPort && passenger ? { ...r, _kind: 'seaport' } : null;
    }),
  );
  const rows = [...byRef.values()].sort((a, b) => String(a.kind).localeCompare(String(b.kind)) || String(a.name).localeCompare(String(b.name)));
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(String(r.kind), (counts.get(String(r.kind)) ?? 0) + 1);
  log(`    ${[...counts].map(([k, c]) => `${k} ${n(c)}`).join(' · ')}`);
  writeCsv('ph-facilities-osm.csv.gz', FACILITY_COLUMNS, rows);
}

// ── Step: places to stay, eat and get cash ───────────────────────────────────
async function buildPlaces(): Promise<void> {
  log('Places to stay, eat and get cash (OpenStreetMap via HOT)…');
  const rows = await mapRecords(recordsOf(await cached('poi')), 'places', preset('osm-hot').mapping('places'));
  const seen = new Set<string>();
  const unique = rows.filter((r) => !seen.has(String(r.sourceRef)) && seen.add(String(r.sourceRef)));
  writeCsv(
    'ph-places.csv.gz',
    ['name', 'kind', 'latitude', 'longitude', 'province', 'municipality', 'address', 'openingHours', 'rooms', 'beds', 'phone', 'website', 'sourceRef'],
    unique,
  );
}

// ── Step: destinations (curated + Wikidata) ──────────────────────────────────
const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php';
const WIKIDATA = 'https://www.wikidata.org/w/api.php';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const SPARQL = 'https://query.wikidata.org/sparql';

/** Wikidata classes (instance of) for each category; items are notable when they have an English Wikipedia article. */
const CATEGORY_CLASSES: [DestinationCategory, string[]][] = [
  ['beach', ['Q40080']],
  ['waterfall', ['Q34038']],
  ['cave', ['Q35509']],
  ['dive_site', ['Q184358', 'Q11292', 'Q42523']],
  ['lake_river', ['Q23397', 'Q204324', 'Q177380', 'Q187223', 'Q124714']],
  ['mountain', ['Q8502', 'Q8072', 'Q169358', 'Q54050']],
  ['nature_park', ['Q46169', 'Q15089606', 'Q473972', 'Q1407098', 'Q1250755', 'Q179049']],
  ['island', ['Q23442']],
  ['church', ['Q16970', 'Q2977', 'Q163687', 'Q120560', 'Q317557', 'Q1088552', 'Q56242215']],
  ['museum', ['Q33506', 'Q207694', 'Q17431399', 'Q1970365', 'Q16735822']],
  ['heritage', ['Q39715', 'Q57821', 'Q123705', 'Q109607', 'Q839954', 'Q4989906', 'Q5003624']],
  ['city_landmark', ['Q22698', 'Q22746', 'Q174782', 'Q167346', 'Q43501', 'Q2416723', 'Q194195']],
];

/** Wikidata items that are a whole town, city or province – their position is not that of an attraction. */
const SETTLEMENTS = new Set(['Q24764', 'Q104157', 'Q24746', 'Q515', 'Q15284', 'Q29946056', 'Q1637706', 'Q486972', 'Q3957']);

const CATEGORY_ACTIVITIES: Record<DestinationCategory, Activity[]> = {
  beach: ['swimming', 'snorkeling', 'sunset_viewing', 'photography'],
  island: ['swimming', 'snorkeling', 'island_hopping', 'photography'],
  dive_site: ['diving', 'snorkeling'],
  mountain: ['hiking', 'camping', 'photography'],
  waterfall: ['swimming', 'hiking', 'photography'],
  lake_river: ['swimming', 'kayaking', 'photography'],
  cave: ['caving', 'photography'],
  nature_park: ['hiking', 'wildlife', 'birdwatching', 'photography'],
  viewpoint: ['sightseeing', 'sunset_viewing', 'photography'],
  heritage: ['heritage_walk', 'sightseeing', 'photography'],
  church: ['pilgrimage', 'heritage_walk', 'photography'],
  museum: ['museum_visit', 'sightseeing'],
  city_landmark: ['sightseeing', 'photography'],
  agri_eco: ['farm_tour', 'photography'],
};

/** Wikipedia articles for curated destinations whose name differs from the article's (null: no article about it). */
const CURATED_ARTICLES: Record<string, string | null> = {
  Binondo: 'Binondo',
  'Banaue Rice Terraces Viewpoint': 'Banaue Rice Terraces',
  // The rice terraces article is about Banaue; Batad has none of its own.
  'Batad Rice Terraces': null,
  'Basco Lighthouse (Naidi Hills)': null,
  'Chocolate Hills': 'Chocolate Hills',
  'Miagao Church': 'Miagao Church',
  'Palaui Island': 'Palaui Island',
  'Sumaguing Cave': 'Sumaguing Cave',
  'Cambugahay Falls': 'Cambugahay Falls',
  'Osmeña Peak': 'Osmeña Peak',
  'Guisi Lighthouse': 'Guisi Lighthouse',
  'Caramoan Islands': 'Caramoan Islands',
  'Anawangin Cove': 'Anawangin Cove',
  'Bud Bongao': 'Mount Bongao',
  'Mount Matutum': 'Mount Matutum',
  'Tinuy-an Falls': 'Tinuy-an Falls',
  'Philippine Tarsier Sanctuary': null,
  'Philippine Eagle Center': null,
  'Port Barton': null,
  'Sagada Hanging Coffins': null,
  'La Trinidad Strawberry Farm': null,
  'Calle Crisologo, Vigan': null,
  'Mount Pinatubo Crater Lake': 'Lake Pinatubo',
  'Sabang Beach, Baler': null,
  'Tagaytay Ridge': null,
  'Taal Heritage Town': null,
  'Bacuit Bay and the Big Lagoon': null,
  'Puerto Princesa Underground River': 'Puerto Princesa Subterranean River National Park',
  'Apo Reef Natural Park': 'Apo Reef',
  'Corregidor Island': 'Corregidor',
  'Donsol Whale Shark Interaction': null,
  'Mahabang Buhangin, Calaguas': 'Calaguas Islands',
  'Boracay White Beach': 'Boracay',
  'Basilica del Santo Niño': 'Basilica del Santo Niño',
  'Moalboal Sardine Run': null,
  'Malapascua Island': 'Malapascua',
  'Fort Pilar Shrine': 'Fort Pilar',
  'Rizal Shrine, Dapitan': 'Rizal Shrine (Dapitan)',
  'Cagayan de Oro River Rafting': 'Cagayan de Oro River',
  'Bohol Bee Farm': null,
  'San Juan Surf Beach': null,
  'White Beach, Puerto Galera': null,
  'Sugba Lagoon': null,
};

interface Claimset {
  claims?: Record<string, { mainsnak: { datavalue?: { value: unknown } } }[]>;
  sitelinks?: Record<string, { title: string }>;
}

const claimValues = (e: Claimset | undefined, p: string): unknown[] => (e?.claims?.[p] ?? []).map((c) => c.mainsnak.datavalue?.value).filter((v) => v !== undefined);

function areaKm2(e: Claimset | undefined): number | null {
  const v = claimValues(e, 'P2046')[0] as { amount: string; unit: string } | undefined;
  if (!v) return null;
  const amount = Number(v.amount);
  const unit = v.unit.split('/').pop();
  const factor: Record<string, number> = { Q712226: 1, Q35852: 0.01, Q25343: 1e-6, Q232291: 2.589988, Q81292: 0.0040468564 };
  return unit && unit in factor ? amount * factor[unit]! : null;
}

const chunks = <T,>(items: T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));

async function entities(ids: string[]): Promise<Map<string, Claimset>> {
  const out = new Map<string, Claimset>();
  for (const batch of chunks([...new Set(ids)].sort(), 50)) {
    const url = `${WIKIDATA}?action=wbgetentities&format=json&props=claims|sitelinks&sitefilter=enwiki&ids=${batch.join('|')}`;
    const res = await api<{ entities: Record<string, Claimset> }>(url);
    for (const [id, e] of Object.entries(res.entities)) out.set(id, e);
  }
  return out;
}

/** Plain-text introductions of Wikipedia articles. */
async function extracts(titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const batch of chunks([...new Set(titles)].sort(), 20)) {
    const url = `${WIKIPEDIA}?action=query&format=json&formatversion=2&prop=extracts&exintro=1&explaintext=1&exlimit=20&redirects=1&titles=${encodeURIComponent(batch.join('|'))}`;
    const res = await api<{ query: { pages: { title: string; extract?: string }[]; redirects?: { from: string; to: string }[]; normalized?: { from: string; to: string }[] } }>(url);
    const alias = new Map<string, string>();
    for (const r of [...(res.query.normalized ?? []), ...(res.query.redirects ?? [])]) alias.set(r.from, r.to);
    const byTitle = new Map(res.query.pages.map((p) => [p.title, p.extract ?? '']));
    for (const t of batch) {
      let key = t;
      for (let i = 0; i < 3 && alias.has(key); i++) key = alias.get(key)!;
      const text = byTitle.get(key);
      if (text) out.set(t, text);
    }
  }
  return out;
}

interface PhotoInfo {
  url: string;
  credit: string;
  license: string;
  page: string;
}

const stripHtml = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const FREE_LICENSE = /^(cc0|cc[ -]by(-sa)?[ -]\d(\.\d)?|public domain|pd\b)/i;

/** Freely licensed photos on Wikimedia Commons: a 1280-pixel copy, the author and the licence. */
async function commonsPhotos(files: string[]): Promise<Map<string, PhotoInfo>> {
  const out = new Map<string, PhotoInfo>();
  for (const batch of chunks([...new Set(files)].sort(), 40)) {
    const titles = batch.map((f) => `File:${f}`).join('|');
    const url = `${COMMONS}?action=query&format=json&formatversion=2&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=1280&iiextmetadatafilter=Artist|LicenseShortName|Credit&titles=${encodeURIComponent(titles)}`;
    const res = await api<{
      query: {
        pages: { title: string; imageinfo?: { thumburl?: string; thumbwidth?: number; url: string; mime: string; descriptionurl: string; extmetadata?: Record<string, { value: string }> }[] }[];
        normalized?: { from: string; to: string }[];
      };
    }>(url);
    const alias = new Map((res.query.normalized ?? []).map((r) => [r.to, r.from]));
    for (const page of res.query.pages) {
      const info = page.imageinfo?.[0];
      if (!info || !/^image\/(jpeg|png|webp|tiff)$/.test(info.mime)) continue;
      const meta = info.extmetadata ?? {};
      const license = stripHtml(meta.LicenseShortName?.value ?? '');
      if (!FREE_LICENSE.test(license)) continue;
      let author = stripHtml(meta.Artist?.value ?? '') || 'Unknown author';
      if (author.length > 120) author = `${author.slice(0, 117)}…`;
      const file = (alias.get(page.title) ?? page.title).replace(/^File:/, '');
      // Without the tracking parameters the API adds.
      let url = (info.thumburl ?? info.url).replace(/\?.*$/, '');
      // Pictures no wider than 1280 px come as the original file, which Wikimedia refuses to scripts (HTTP 429):
      // ask for a thumbnail in one of its standard widths instead.
      if (!url.includes('/thumb/')) {
        const width = [960, 500, 330, 250].find((w) => w < (info.thumbwidth ?? 0));
        const m = /^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons)\/(\w\/\w\w)\/([^/]+)$/.exec(url);
        if (!width || !m) continue;
        url = `${m[1]}/thumb/${m[2]}/${m[3]}/${width}px-${m[3]}${info.mime === 'image/tiff' ? '.jpg' : ''}`;
      }
      out.set(file, { url, credit: `${author} / Wikimedia Commons`, license: license.slice(0, 80), page: info.descriptionurl });
    }
  }
  return out;
}

/** The opening of a Wikipedia introduction, without pronunciation guides and other asides in brackets. */
function cleanIntro(text: string): string {
  // "Mount Halcon (Filipino: …) and (Spanish: …) is" – two asides joined by "and" go together.
  let s = text.replace(/\s+/g, ' ').replace(/\)\s+(?:and|or)\s+\(/g, ') (').trim();
  // Asides such as "(Tagalog: …; pronounced …)" or "(/ˈ…/)".
  for (let i = 0; i < 3; i++) s = s.replace(/\s*\((?:[^()]*?(?:[:;/ˈ]|pronounced|lit\.|also |formerly|Spanish|Filipino|Tagalog|Cebuano|Ilocano|Hiligaynon|Waray|Bikol|English)[^()]*)\)/gi, '');
  return s.replace(/\s+([,.;])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

function firstSentences(text: string, max: number): string {
  // Sentences end at . ! ? before a capital – not after abbreviations ("St.", "Mt."), initials ("Jose P. Rizal", "U.S."), nor inside "5.5".
  const sentences = text.split(/(?<!\b(?:[A-Z]|St|Sto|Sta|Mt|Dr|Mr|Mrs|Ms|Sr|Jr|No|Gen|Col|Capt|Fr|Rev|Hon|Brgy|Ave|ca|c)\.)(?<=[.!?])\s+(?=[A-Z0-9(“"])/);
  let out = '';
  for (const s of sentences) {
    const next = `${out}${out ? ' ' : ''}${s.trim()}`;
    if (next.length > max) break;
    out = next;
  }
  return out || text.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
}

const normalizeName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const GENERIC = new Set(['the', 'of', 'and', 'de', 'del', 'a', 'in', 'at', 'viewpoint', 'village', 'island', 'islands', 'beach', 'lake', 'falls', 'mount', 'church', 'park', 'national', 'natural']);
function similarity(a: string, b: string): number {
  const ta = new Set(normalizeName(a).split(' ').filter(Boolean));
  const tb = new Set(normalizeName(b).split(' ').filter(Boolean));
  const special = (t: Set<string>) => new Set([...t].filter((w) => !GENERIC.has(w)));
  const sa = special(ta);
  const sb = special(tb);
  if (!sa.size || !sb.size) return 0;
  const common = [...sa].filter((w) => sb.has(w)).length;
  return common / Math.max(sa.size, sb.size);
}

/** Share of the distinctive words of the shorter name that the other name has too. */
function overlap(a: string, b: string): number {
  const words = (s: string) => new Set(normalizeName(s).split(' ').filter((w) => w && !GENERIC.has(w)));
  const wa = words(a);
  const wb = words(b);
  if (!wa.size || !wb.size) return 0;
  return [...wa].filter((w) => wb.has(w)).length / Math.min(wa.size, wb.size);
}

const distanceM = (lat1: number, lng1: number, lat2: number, lng2: number) => {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
};

const DESTINATION_COLUMNS = [
  'name',
  'category',
  'summary',
  'description',
  'province',
  'municipality',
  'latitude',
  'longitude',
  'bestMonths',
  'activities',
  'entranceFee',
  'feeNotes',
  'openingHours',
  'contactPhone',
  'website',
  'travelTips',
  'sourceRef',
  'sourceUrl',
  'attribution',
  'photoUrl',
  'photoCredit',
  'photoLicense',
  'photoSourceUrl',
];

const articleUrl = (title: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2C/g, ',').replace(/%3A/g, ':')}`;

async function buildDestinations(): Promise<void> {
  log('Destinations (curated, with Wikidata, Wikipedia and Wikimedia Commons)…');
  const municipalities = municipalityAreas();
  const placeOf = (lat: number, lng: number, withinM = 25_000) => {
    const m = locate(lng, lat, municipalities, withinM);
    return m?.province && m.province in PROVINCE_REGION ? { province: m.province, municipality: m.name } : null;
  };

  // 1. Curated destinations: their Wikipedia article (by name near their position), hence the Wikidata item.
  const curatedTitles = new Map<string, string>();
  for (const d of CURATED_DESTINATIONS) {
    if (d.name in CURATED_ARTICLES) {
      const t = CURATED_ARTICLES[d.name];
      if (t) curatedTitles.set(d.name, t);
      continue;
    }
    const url = `${WIKIPEDIA}?action=query&format=json&formatversion=2&list=geosearch&gscoord=${d.latitude}|${d.longitude}&gsradius=10000&gslimit=100`;
    const res = await api<{ query: { geosearch: { title: string; dist: number }[] } }>(url);
    const best = res.query.geosearch.map((g) => ({ ...g, score: similarity(d.name, g.title) })).sort((a, b) => b.score - a.score || a.dist - b.dist)[0];
    if (best && best.score >= 0.5) curatedTitles.set(d.name, best.title);
  }
  const titleQid = new Map<string, string>();
  for (const batch of chunks([...new Set(curatedTitles.values())], 40)) {
    const url = `${WIKIPEDIA}?action=query&format=json&formatversion=2&prop=pageprops&ppprop=wikibase_item&redirects=1&titles=${encodeURIComponent(batch.join('|'))}`;
    const res = await api<{ query: { pages: { title: string; pageprops?: { wikibase_item?: string } }[]; redirects?: { from: string; to: string }[]; normalized?: { from: string; to: string }[] } }>(url);
    const alias = new Map<string, string>();
    for (const r of [...(res.query.normalized ?? []), ...(res.query.redirects ?? [])]) alias.set(r.from, r.to);
    const byTitle = new Map(res.query.pages.map((p) => [p.title, p.pageprops?.wikibase_item]));
    for (const t of batch) {
      let key = t;
      for (let i = 0; i < 3 && alias.has(key); i++) key = alias.get(key)!;
      const q = byTitle.get(key);
      if (q) titleQid.set(t, q);
    }
  }

  // 2. Notable places in Wikidata, by category.
  const candidates = new Map<string, { category: DestinationCategory; title: string; links: number }>();
  for (const [category, classes] of CATEGORY_CLASSES) {
    const query = `SELECT ?item ?title ?links WHERE {
      VALUES ?cls { ${classes.map((q) => `wd:${q}`).join(' ')} }
      ?item wdt:P31 ?cls; wdt:P17 wd:Q928; wdt:P625 ?coord; wikibase:sitelinks ?links .
      ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title .
    }`;
    const res = await api<{ results: { bindings: { item: { value: string }; title: { value: string }; links: { value: string } }[] } }>(
      `${SPARQL}?format=json&query=${encodeURIComponent(query)}`,
      3000,
    );
    let added = 0;
    for (const b of res.results.bindings) {
      const qid = b.item.value.split('/').pop()!;
      if (candidates.has(qid)) continue;
      candidates.set(qid, { category, title: b.title.value, links: Number(b.links.value) });
      added++;
    }
    log(`    ${category}: ${added} items with an English Wikipedia article`);
  }

  // 3. Details of every item: position, photo, kind, size.
  const curatedQids = new Set([...curatedTitles.values()].map((t) => titleQid.get(t)).filter((q): q is string => !!q));
  const ents = await entities([...curatedQids, ...candidates.keys()]);
  saveApiCache();

  const rows: Record<string, unknown>[] = [];
  const photoFiles = new Map<number, string>();
  const report: string[] = [];

  for (const d of CURATED_DESTINATIONS) {
    const title = curatedTitles.get(d.name);
    const qid = title ? titleQid.get(title) : undefined;
    const e = qid ? ents.get(qid) : undefined;
    const kinds = claimValues(e, 'P31').map((v) => (v as { id: string }).id);
    let lat = d.latitude;
    let lng = d.longitude;
    let use = !!e && !kinds.some((k) => SETTLEMENTS.has(k));
    const coord = claimValues(e, 'P625')[0] as { latitude: number; longitude: number } | undefined;
    if (use && coord) {
      const moved = distanceM(d.latitude, d.longitude, coord.latitude, coord.longitude);
      // A river's or an island group's point is not where visitors go: keep the curated position for those.
      const linear = /\b(river|islands)\b/i.test(title ?? '');
      if (moved > 25_000) {
        report.push(`    ! ${d.name}: ${title} is ${(moved / 1000).toFixed(1)} km away – not used`);
        use = false;
      } else if (!linear && moved <= 15_000) {
        lat = Number(coord.latitude.toFixed(6));
        lng = Number(coord.longitude.toFixed(6));
      }
    }
    const placed = placeOf(lat, lng, 40_000);
    const row: Record<string, unknown> = {
      ...d,
      province: placed && placed.province === d.province ? placed.province : d.province,
      municipality: placed && placed.province === d.province ? placed.municipality : d.municipality,
      latitude: lat,
      longitude: lng,
      bestMonths: d.bestMonths?.length ? d.bestMonths : 'all year',
      sourceRef: use ? qid : null,
      sourceUrl: use && title ? articleUrl(title) : null,
    };
    const image = d.name in PHOTO_CHOICES ? PHOTO_CHOICES[d.name] : use ? (claimValues(e, 'P18')[0] as string | undefined) : undefined;
    if (image) photoFiles.set(rows.length, image);
    rows.push(row);
    report.push(`    ${use ? '✔' : '·'} ${d.name}${use ? ` → ${title} (${qid})` : ''}`);
  }
  log(report.join('\n'));
  const curatedCount = rows.length;

  // Additions: notable, placed in a province, with a photo; whole islands of more than 500 km² are regions, not destinations.
  const additions: { qid: string; title: string; category: DestinationCategory; lat: number; lng: number; image: string; links: number }[] = [];
  for (const [qid, c] of candidates) {
    // Small islands need more interest to count (there are thousands); geological features are not places to visit.
    if (curatedQids.has(qid) || c.links < (c.category === 'island' ? 5 : 3) || /\b(volcanic field|caldera)\b/i.test(c.title)) continue;
    const e = ents.get(qid);
    const kinds = claimValues(e, 'P31').map((v) => (v as { id: string }).id);
    if (kinds.some((k) => SETTLEMENTS.has(k))) continue;
    const coord = claimValues(e, 'P625')[0] as { latitude: number; longitude: number; globe?: string } | undefined;
    const image = claimValues(e, 'P18')[0] as string | undefined;
    if (!coord || !image || (coord.globe && !coord.globe.endsWith('Q2'))) continue;
    if (coord.latitude < 4 || coord.latitude > 21.5 || coord.longitude < 114 || coord.longitude > 127) continue;
    if (c.category === 'island' && (areaKm2(e) ?? 0) > 500) continue;
    additions.push({ qid, title: e?.sitelinks?.enwiki?.title ?? c.title, category: c.category, lat: coord.latitude, lng: coord.longitude, image, links: c.links });
  }
  const intro = await extracts(additions.map((a) => a.title));
  saveApiCache();
  // "San Agustin Church (Manila)" becomes "San Agustin Church" – unless that name is shared, or a lone word such as "Panay".
  const plain = (title: string) => title.replace(/\s*\([^)]*\)$/, '').trim();
  const nameKey = (s: string) => normalizeName(s.replace(/[()]/g, ' '));
  const shared = new Map<string, number>();
  for (const a of additions) shared.set(nameKey(plain(a.title)), (shared.get(nameKey(plain(a.title))) ?? 0) + 1);
  const names = new Set(rows.map((r) => nameKey(String(r.name))));
  let unplaced = 0;
  for (const a of additions.sort((x, y) => y.links - x.links)) {
    const text = cleanIntro(intro.get(a.title) ?? '');
    const short = plain(a.title);
    const name = short !== a.title && (shared.get(nameKey(short))! > 1 || names.has(nameKey(short)) || !short.includes(' ')) ? a.title : short;
    if (text.length < 40 || name.length < 3 || name.length > 140 || names.has(nameKey(name))) continue;
    const placed = placeOf(a.lat, a.lng);
    // The Kalayaan (Spratly) islands are not open to visitors.
    if (!placed || placed.municipality === 'Kalayaan') {
      unplaced++;
      continue;
    }
    // Already listed under another name nearby (e.g. "Lake Balinsasayao" and the curated "Balinsasayao Twin Lakes").
    if (rows.some((r) => distanceM(Number(r.latitude), Number(r.longitude), a.lat, a.lng) < 3000 && overlap(String(r.name), name) >= 0.5)) continue;
    names.add(normalizeName(name));
    const image = name in PHOTO_CHOICES ? PHOTO_CHOICES[name] : a.image;
    if (image) photoFiles.set(rows.length, image);
    rows.push({
      name,
      category: a.category,
      summary: firstSentences(text, 300),
      description: firstSentences(text, 1500),
      ...placed,
      latitude: Number(a.lat.toFixed(6)),
      longitude: Number(a.lng.toFixed(6)),
      activities: CATEGORY_ACTIVITIES[a.category],
      sourceRef: a.qid,
      sourceUrl: articleUrl(a.title),
      attribution: `Description adapted from the Wikipedia article “${a.title}” (CC BY-SA 4.0).`.slice(0, 300),
    });
  }

  // 4. Photos: freely licensed only, credited.
  const photos = await commonsPhotos([...photoFiles.values()]);
  saveApiCache();
  let withPhoto = 0;
  for (const [i, file] of photoFiles) {
    const p = photos.get(file);
    const row = rows[i]!;
    if (!p) continue;
    Object.assign(row, { photoUrl: p.url, photoCredit: p.credit, photoLicense: p.license, photoSourceUrl: p.page });
    withPhoto++;
  }
  // Additions without a usable photo are left out: they are the less documented ones. (Not those whose picture was
  // turned down by eye – a map, say: the website draws an illustration for them.)
  const kept = rows.filter((r, i) => i < curatedCount || r.photoUrl || PHOTO_CHOICES[text(r.name)] === null);
  const missing = Object.entries(PHOTO_CHOICES).filter(([name, file]) => file && !rows.some((r) => r.name === name && r.photoUrl));
  if (missing.length) log(`    ! no usable photo for ${missing.map(([name]) => name).join(', ')}`);
  const byCategory = new Map<string, number>();
  for (const r of kept) byCategory.set(String(r.category), (byCategory.get(String(r.category)) ?? 0) + 1);
  log(`    ${curatedCount} curated · ${kept.length - curatedCount} from Wikidata · ${withPhoto} with a photo · ${unplaced} outside the boundaries`);
  log(`    ${[...byCategory].sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k} ${c}`).join(' · ')}`);
  writeCsv('ph-destinations.csv', DESTINATION_COLUMNS, kept);
}

// ── Main ─────────────────────────────────────────────────────────────────────
const STEPS: Record<string, () => Promise<void>> = {
  boundaries: buildBoundaries,
  facilities: buildFacilities,
  places: buildPlaces,
  destinations: buildDestinations,
};

const wanted = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const steps = wanted.length ? wanted : Object.keys(STEPS);
const unknown = steps.filter((s) => !(s in STEPS));
if (unknown.length) {
  console.error(`Unknown step(s): ${unknown.join(', ')} – use ${Object.keys(STEPS).join(', ')}`);
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
try {
  for (const step of steps) {
    const t = Date.now();
    await STEPS[step]!();
    log(`  (${((Date.now() - t) / 1000).toFixed(1)} s)\n`);
  }
} finally {
  saveApiCache();
}
