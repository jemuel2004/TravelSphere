/**
 * API integration tests. They run the real Express app against the database configured in the environment (the local
 * development database is fine: every test creates its own users and content, and removes them at the end).
 *
 *   npm test
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { after, before, describe, test } from 'node:test';
import sharp from 'sharp';
import { computeAccess } from '../../shared/accessibility.js';
import { compileMapping, suggestMapping } from '../../shared/imports.js';
import { ALL_PERMISSIONS, can } from '../../shared/permissions.js';
import { optimizeOrder, routeLengthM } from '../../shared/trips.js';
import type { AdminSummary, DestinationDetail, ImportJobDTO, PublicStats, TripDetail } from '../../shared/types.js';
import { createApp } from '../src/app.js';
import { maybeOne, pool, query } from '../src/db/pool.js';
import { recomputeAccess } from '../src/services/access.js';
import { hashPassword } from '../src/utils/security.js';

const RUN = Date.now().toString(36);
const PASSWORD = 'Integration-Test-Pass-2026';
let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
const userIds: number[] = [];
const layerIds: number[] = [];
const destinationIds: number[] = [];
let startedAt: Date;

class Client {
  private cookie = '';
  async request(method: string, path: string, body?: unknown, form?: FormData, gzip = false) {
    const headers: Record<string, string> = { Origin: 'http://localhost:5173' };
    if (this.cookie) headers.Cookie = this.cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (gzip) headers['Content-Encoding'] = 'gzip';
    const json = body !== undefined ? JSON.stringify(body) : undefined;
    const payload = json !== undefined && gzip ? new Uint8Array(gzipSync(json)) : json;
    const res = await fetch(`${base}${path}`, { method, headers, body: form ?? payload });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      if (pair?.startsWith('travelsphere_sid=')) this.cookie = pair.endsWith('=') ? '' : pair;
    }
    const type = res.headers.get('content-type') ?? '';
    const data: unknown = type.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, data: data as Record<string, any>, headers: res.headers };
  }
  get = (p: string) => this.request('GET', p);
  post = (p: string, b?: unknown) => this.request('POST', p, b ?? {});
  patch = (p: string, b: unknown) => this.request('PATCH', p, b);
  put = (p: string, b?: unknown) => this.request('PUT', p, b ?? {});
  del = (p: string, b?: unknown) => this.request('DELETE', p, b);
  form = (p: string, f: FormData) => this.request('POST', p, undefined, f);
  /** A JSON body sent gzip-compressed, as the import worker sends its batches. */
  gzipPost = (p: string, b: unknown) => this.request('POST', p, b, undefined, true);
}

let userSeq = 0;
async function makeUser(role: string): Promise<{ client: Client; id: number; email: string }> {
  const email = `${role}-${RUN}-${++userSeq}@test.travelsphere.local`;
  const row = await maybeOne<{ id: number }>(
    `INSERT INTO users (email, password_hash, full_name, role, privacy_consent_at) VALUES ($1, $2, $3, $4, now()) RETURNING id`,
    [email, await hashPassword(PASSWORD), `Test ${role} ${RUN}`, role],
  );
  userIds.push(row!.id);
  const client = new Client();
  const login = await client.post('/api/auth/login', { email, password: PASSWORD });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  return { client, id: row!.id, email };
}

async function testImage(): Promise<Blob> {
  const buf = await sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 30, g: 130, b: 140 } } })
    .jpeg()
    .toBuffer();
  return new Blob([new Uint8Array(buf)], { type: 'image/jpeg' });
}

type U = Awaited<ReturnType<typeof makeUser>>;
let traveler: U;
let traveler2: U;
let assessor: U;
let officer: U;
let admin: U;
const anon = new Client();
let chocolateHills: DestinationDetail;
let intramurosId = 0;

/** A draft destination by the officer – unique per run. */
const destinationInput = (name: string) => ({
  name,
  category: 'waterfall',
  summary: 'A test waterfall used by the integration tests – not a real place.',
  description: 'Created by the automated tests.',
  province: 'Bohol',
  municipality: 'Carmen',
  latitude: 9.84,
  longitude: 124.15,
  bestMonths: [3, 4, 5],
  activities: ['swimming', 'hiking'],
  entranceFee: 40,
});

before(async () => {
  startedAt = (await maybeOne<{ now: Date }>('SELECT now() AS now'))!.now;
  server = createApp().listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  traveler = await makeUser('traveler');
  traveler2 = await makeUser('traveler');
  assessor = await makeUser('assessor');
  officer = await makeUser('officer');
  admin = await makeUser('admin');
  const hills = (await anon.get('/api/destinations/chocolate-hills')).data.destination as DestinationDetail | undefined;
  assert.ok(hills, 'the destinations (npm run db:seed) must be loaded');
  intramurosId = (await anon.get('/api/destinations/intramuros')).data.destination.id;
  // The open data carries no on-site assessments (those come from field visits), so the tests record their own for
  // two places. The clean-up at the end removes them and recomputes the scores.
  const assess = async (id: number, input: Record<string, unknown>) => {
    const res = await assessor.client.post(`/api/destinations/${id}/assessments`, { assessedOn: new Date().toISOString().slice(0, 10), ...input });
    assert.equal(res.status, 201, JSON.stringify(res.data));
  };
  await assess(hills.id, {
    roadAccess: 'paved',
    effort: 'moderate',
    lastMileMinutes: 10,
    publicTransport: true,
    facilities: ['parking', 'restrooms', 'food', 'tourist_info'],
    pwdFeatures: ['handrails', 'rest_areas'],
  });
  await assess(intramurosId, {
    roadAccess: 'paved',
    effort: 'easy',
    lastMileMinutes: 5,
    publicTransport: true,
    facilities: ['restrooms', 'food', 'tourist_info'],
    pwdFeatures: ['ramps', 'wheelchair_paths'],
  });
  chocolateHills = (await anon.get('/api/destinations/chocolate-hills')).data.destination;
});

after(async () => {
  for (const id of destinationIds) await admin.client.del(`/api/destinations/${id}`);
  await query('DELETE FROM destinations WHERE created_by = ANY($1)', [userIds]);
  await query('DELETE FROM facilities WHERE created_by = ANY($1)', [userIds]);
  await query('DELETE FROM places WHERE name LIKE $1', [`%${RUN}%`]);
  await query('DELETE FROM import_jobs WHERE created_by = ANY($1)', [userIds]);
  await query('DELETE FROM articles WHERE author_id = ANY($1)', [userIds]);
  await query('DELETE FROM events WHERE created_by = ANY($1)', [userIds]);
  await query('DELETE FROM map_layers WHERE id = ANY($1)', [layerIds]);
  await query('DELETE FROM accessibility_assessments WHERE assessed_by = ANY($1)', [userIds]);
  await query('DELETE FROM suggestions WHERE user_id = ANY($1)', [userIds]);
  await query('DELETE FROM reviews WHERE user_id = ANY($1)', [userIds]);
  await query('DELETE FROM trips WHERE user_id = ANY($1)', [userIds]);
  // The notifications this run sent to the real staff. (The audit log keeps its entries: it is append-only.)
  await query('DELETE FROM notifications WHERE created_at >= $1 AND (title LIKE $2 OR link = ANY($3))', [
    startedAt,
    `%${RUN}%`,
    [chocolateHills?.id, intramurosId, ...destinationIds].map((id) => `/admin/destinations/${id}`),
  ]);
  await query(`DELETE FROM app_settings WHERE key = 'site.advisory' AND updated_by = ANY($1)`, [userIds]);
  await query('DELETE FROM users WHERE id = ANY($1)', [userIds]);
  await recomputeAccess(pool);
  await new Promise<void>((r) => server.close(() => r()));
  await pool.end();
});

describe('system & auth', () => {
  test('health, liveness and public config', async () => {
    const live = await anon.get('/api/health/live');
    assert.equal(live.data.status, 'ok');
    const health = await anon.get('/api/health');
    assert.equal(health.data.database, 'ok');
    assert.equal(health.data.pendingMigrations, 0);
    const cfg = await anon.get('/api/config');
    assert.equal(typeof cfg.data.maxUploadMb, 'number');
    assert.ok('advisory' in cfg.data);
  });

  test('register validates input, signs in and starts as a traveler', async () => {
    const bad = await anon.post('/api/auth/register', { fullName: 'X', email: 'nope', password: 'short', consent: false });
    assert.equal(bad.status, 400);
    assert.ok(bad.data.error.fields.email && bad.data.error.fields.password && bad.data.error.fields.consent);
    const c = new Client();
    const email = `new-${RUN}@test.travelsphere.local`;
    const ok = await c.post('/api/auth/register', { fullName: 'New Traveler', email, password: 'Island-hopping-2026', consent: true });
    assert.equal(ok.status, 201, JSON.stringify(ok.data));
    userIds.push(ok.data.user.id);
    assert.equal(ok.data.user.role, 'traveler');
    assert.equal((await c.get('/api/auth/me')).data.user.email, email);
    const dup = await new Client().post('/api/auth/register', { fullName: 'Again', email, password: 'Island-hopping-2026', consent: true });
    assert.equal(dup.status, 409);
  });

  test('login rejects bad credentials and logout ends the session', async () => {
    const c = new Client();
    assert.equal((await c.post('/api/auth/login', { email: traveler.email, password: 'wrong-password' })).status, 401);
    assert.equal((await c.post('/api/auth/login', { email: traveler.email, password: PASSWORD })).status, 200);
    assert.equal((await c.post('/api/auth/logout')).status, 204);
    assert.equal((await c.get('/api/auth/me')).data.user, null);
  });

  test('CSRF: state-changing requests from foreign origins are blocked', async () => {
    const res = await fetch(`${base}/api/account`, {
      method: 'PATCH',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Hacker' }),
    });
    assert.equal(res.status, 403);
  });

  test('role-based access control follows the permission table', async () => {
    assert.equal((await anon.get('/api/users')).status, 401);
    assert.equal((await traveler.client.get('/api/users')).status, 403);
    assert.equal((await officer.client.get('/api/users')).status, 403);
    assert.equal((await admin.client.get('/api/users')).status, 200);
    assert.equal((await traveler.client.get('/api/stats/admin')).status, 403);
    assert.equal((await assessor.client.get('/api/stats/admin')).status, 200);
    assert.equal((await officer.client.get('/api/audit')).status, 403);
    assert.equal((await admin.client.get('/api/audit')).status, 200);
    // Every permission belongs to the administrator; travelers can only take part.
    for (const p of ALL_PERMISSIONS) assert.ok(can('admin', p));
    assert.ok(can('traveler', 'trips.plan') && can('traveler', 'reviews.write') && !can('traveler', 'panel.access'));
    assert.ok(can('assessor', 'assessments.record') && !can('assessor', 'destinations.edit'));
    assert.ok(can('officer', 'destinations.edit') && !can('officer', 'assessments.record') && !can('officer', 'users.manage'));
  });

  test('profile update and password change', async () => {
    const upd = await traveler.client.patch('/api/account', { fullName: 'Test Traveler', organization: 'QA' });
    assert.equal(upd.status, 200, JSON.stringify(upd.data));
    assert.equal(upd.data.user.organization, 'QA');
    const wrong = await traveler.client.post('/api/account/password', { currentPassword: 'nope', newPassword: 'Another-strong-pass-1' });
    assert.equal(wrong.status, 400);
  });

  test('travel advisory: administrators set and clear it; everyone sees it in the config', async () => {
    assert.equal((await officer.client.put('/api/settings/advisory', { message: 'Nope', tone: 'info' })).status, 403);
    const set = await admin.client.put('/api/settings/advisory', { message: `Test advisory ${RUN}`, tone: 'warning', link: 'https://www.pagasa.dost.gov.ph' });
    assert.equal(set.status, 200, JSON.stringify(set.data));
    const cfg = await anon.get('/api/config');
    assert.equal(cfg.data.advisory.message, `Test advisory ${RUN}`);
    assert.equal(cfg.data.advisory.tone, 'warning');
    const cleared = await admin.client.put('/api/settings/advisory', { message: '' });
    assert.equal(cleared.data.advisory, null);
    assert.equal((await anon.get('/api/config')).data.advisory, null);
  });
});

describe('discovery', () => {
  test('list with filters, sorting and pagination', async () => {
    const all = await anon.get('/api/destinations?pageSize=5');
    assert.equal(all.status, 200);
    assert.ok(all.data.total >= 80);
    assert.equal(all.data.items.length, 5);
    const coast = await anon.get('/api/destinations?theme=coast&pageSize=100');
    assert.ok(coast.data.items.every((d: { category: string }) => ['beach', 'island', 'dive_site'].includes(d.category)));
    const visayas = await anon.get('/api/destinations?islandGroup=visayas&pageSize=100');
    assert.ok(visayas.data.items.every((d: { regionCode: string }) => ['VI', 'NIR', 'VII', 'VIII'].includes(d.regionCode)));
    const both = await anon.get('/api/destinations?category=beach,church&region=VII&pageSize=100');
    assert.ok(both.data.items.length > 0);
    assert.ok(both.data.items.every((d: { category: string; regionCode: string }) => ['beach', 'church'].includes(d.category) && d.regionCode === 'VII'));
    const april = await anon.get('/api/destinations?month=4&pageSize=100');
    assert.ok(april.data.items.every((d: { bestMonths: number[] }) => d.bestMonths.length === 0 || d.bestMonths.includes(4)));
    const pwd = await anon.get('/api/destinations?pwd=true&pageSize=100');
    assert.ok(pwd.data.items.some((d: { slug: string }) => d.slug === 'intramuros'));
    const assessed = await anon.get('/api/destinations?assessed=true&pageSize=100');
    assert.ok(assessed.data.items.every((d: { access: { provisional: boolean } }) => !d.access.provisional));
    const free = await anon.get('/api/destinations?fee=free&pageSize=100');
    assert.ok(free.data.items.every((d: { entranceFee: number | null }) => d.entranceFee === 0));
    const byAccess = await anon.get('/api/destinations?sort=access&pageSize=10');
    const scores = byAccess.data.items.map((d: { access: { score: number } }) => d.access.score);
    assert.deepEqual(scores, [...scores].sort((a: number, b: number) => b - a));
    const near = await anon.get(`/api/destinations?sort=distance&near=${chocolateHills.latitude},${chocolateHills.longitude}&pageSize=3`);
    assert.equal(near.data.items[0].slug, 'chocolate-hills');
    assert.equal(near.data.items[0].distanceM, 0);
    // A group of places tapped on the map.
    const ids = all.data.items.slice(0, 3).map((d: { id: number }) => d.id);
    const group = await anon.get(`/api/destinations?ids=${ids.join(',')}&pageSize=10`);
    assert.deepEqual(group.data.items.map((d: { id: number }) => d.id).sort(), [...ids].sort());
    assert.equal((await anon.get('/api/destinations?ids=1;2')).status, 400);
  });

  test('search tolerates typos', async () => {
    const res = await anon.get('/api/destinations?q=boracai');
    assert.equal(res.data.items[0]?.slug, 'boracay-white-beach', JSON.stringify(res.data.items.map((d: { slug: string }) => d.slug)));
    const hils = await anon.get('/api/destinations?q=chocolate%20hils');
    assert.equal(hils.data.items[0]?.slug, 'chocolate-hills');
    const town = await anon.get('/api/destinations?q=sagada');
    assert.ok(town.data.items.length >= 2 && town.data.items.every((d: { municipality: string }) => d.municipality === 'Sagada'));
    const options = await anon.get('/api/destinations/options?q=chocolate');
    assert.equal(options.data.items[0].slug, 'chocolate-hills');
  });

  test('spotlight: published destinations with a photo, for the home page', async () => {
    const res = await anon.get('/api/destinations/spotlight?count=3');
    assert.equal(res.status, 200);
    // A database seeded without the photos (SEED_PHOTOS=false) may have none to show.
    const photographed = await maybeOne<{ n: number }>(
      `SELECT count(*)::int AS n FROM destinations d WHERE d.status = 'published' AND EXISTS (SELECT 1 FROM photos p WHERE p.destination_id = d.id)`,
    );
    assert.equal(res.data.items.length, Math.min(3, photographed!.n));
    assert.ok(res.data.items.every((d: { cover: unknown }) => d.cover !== null));
    assert.equal((await anon.get('/api/destinations/spotlight?count=50')).status, 400);
  });

  test('map points are compact tuples', async () => {
    const res = await anon.get('/api/destinations/points?category=church');
    assert.ok(res.data.total >= 4);
    for (const p of res.data.points) assert.equal(p.length, 6);
  });

  test('destination page: access breakdown, nearest facilities, nearby places and events', async () => {
    const d = chocolateHills;
    assert.equal(d.access.provisional, false);
    assert.ok(d.access.grade && d.access.score !== null);
    assert.equal(Object.keys(d.access.components).length, 6);
    assert.ok(d.latestAssessment);
    assert.ok(d.nearestFacilities.some((f) => f.kind === 'airport'));
    assert.ok(d.nearestFacilities.some((f) => f.kind === 'hospital'));
    assert.ok(d.nearby.length > 0 && d.nearby.every((n) => n.distanceM <= 40_000));
    assert.ok(d.access.notes.length > 0);
    const byId = await anon.get(`/api/destinations/${d.id}`);
    assert.equal(byId.data.destination.slug, 'chocolate-hills');
    assert.equal((await anon.get('/api/destinations/no-such-place')).status, 404);
  });

  test('the stored score matches the shared formula', async () => {
    const row = await maybeOne<{ inputs: { airportM: number; portM: number; hospitalM: number } }>(
      'SELECT access_inputs AS inputs FROM destinations WHERE id = $1',
      [chocolateHills.id],
    );
    const a = chocolateHills.latestAssessment!;
    const result = computeAccess({
      airportM: row!.inputs.airportM,
      portM: row!.inputs.portM,
      hospitalM: row!.inputs.hospitalM,
      assessment: {
        roadAccess: a.roadAccess,
        effort: a.effort,
        lastMileMinutes: a.lastMileMinutes,
        publicTransport: a.publicTransport,
        facilities: a.facilities,
        pwdFeatures: a.pwdFeatures,
      },
    });
    assert.equal(result.score, chocolateHills.access.score);
    assert.equal(result.grade, chocolateHills.access.grade);
  });

  test('exports as CSV and GeoJSON', async () => {
    const csv = await anon.get('/api/destinations/export?format=csv&region=NCR');
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(String(csv.data), /Intramuros/);
    const geo = await anon.get('/api/destinations/export?format=geojson&category=church');
    assert.equal(geo.status, 200);
    const fc = typeof geo.data === 'string' ? JSON.parse(geo.data) : geo.data;
    assert.equal(fc.type, 'FeatureCollection');
    assert.ok(fc.features.length >= 4);
    assert.equal(fc.features[0].geometry.type, 'Point');
  });
});

describe('managing destinations', () => {
  let draftId = 0;

  test('officers create drafts that the public cannot see', async () => {
    assert.equal((await traveler.client.post('/api/destinations', destinationInput(`Nope Falls ${RUN}`))).status, 403);
    const bad = await officer.client.post('/api/destinations', { ...destinationInput('X'), province: 'Atlantis', latitude: 40 });
    assert.equal(bad.status, 400);
    assert.ok(bad.data.error.fields.province && bad.data.error.fields.latitude && bad.data.error.fields.name);
    const res = await officer.client.post('/api/destinations', destinationInput(`Test Falls ${RUN}`));
    assert.equal(res.status, 201, JSON.stringify(res.data));
    const d: DestinationDetail = res.data.destination;
    draftId = d.id;
    destinationIds.push(d.id);
    assert.equal(d.status, 'draft');
    assert.equal(d.regionCode, 'VII', 'the region follows from the province');
    assert.ok(d.access.provisional && d.access.score !== null, 'scored from the facility network right away');
    assert.equal((await anon.get(`/api/destinations/${d.slug}`)).status, 404);
    assert.equal((await officer.client.get(`/api/destinations/${d.slug}`)).status, 200);
    const dupe = await officer.client.post('/api/destinations', destinationInput(`Test Falls ${RUN}`));
    assert.equal(dupe.status, 409);
  });

  test('only administrators publish; published content is locked for officers', async () => {
    assert.equal((await officer.client.patch(`/api/destinations/${draftId}/status`, { status: 'published' })).status, 403);
    const pub = await admin.client.patch(`/api/destinations/${draftId}/status`, { status: 'published' });
    assert.equal(pub.status, 200, JSON.stringify(pub.data));
    const pub2 = await anon.get(`/api/destinations/${draftId}`);
    assert.equal(pub2.status, 200);
    const edit = await officer.client.put(`/api/destinations/${draftId}`, destinationInput(`Test Falls ${RUN}`));
    assert.equal(edit.status, 403);
    const moved = await admin.client.put(`/api/destinations/${draftId}`, { ...destinationInput(`Test Falls ${RUN}`), latitude: 9.6, longitude: 123.9 });
    assert.equal(moved.status, 200, JSON.stringify(moved.data));
    assert.notEqual(moved.data.destination.access.score, pub2.data.destination.access.score, 'moving a place rescored it');
  });

  test('photos: upload, cover and delete', async () => {
    const form = new FormData();
    form.append('photos', await testImage(), 'falls.jpg');
    form.append('photos', await testImage(), 'falls-2.jpg');
    form.append('data', JSON.stringify({ caption: 'The main pool' }));
    // The place is published by now, so only an administrator may add to it.
    assert.equal((await officer.client.form(`/api/destinations/${draftId}/photos`, form)).status, 403);
    const up = await admin.client.form(`/api/destinations/${draftId}/photos`, form);
    assert.equal(up.status, 201, JSON.stringify(up.data));
    assert.equal(up.data.photos.length, 2);
    const photo = up.data.photos[0];
    assert.match(photo.url, /^\/uploads\/[\w-]+\.webp$/);
    const file = await fetch(`${base}${photo.url}`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'image/webp');
    const list = await anon.get(`/api/destinations?q=${encodeURIComponent(`Test Falls ${RUN}`)}`);
    assert.equal(list.data.items[0].cover.url, photo.url);
    const second = up.data.photos[1];
    assert.equal((await admin.client.patch(`/api/photos/${second.id}`, { caption: 'Upper pool', makeCover: true })).status, 200);
    const after = await anon.get(`/api/destinations/${draftId}`);
    assert.equal(after.data.destination.photos[0].id, second.id, 'the chosen photo is now the cover');
    assert.equal((await traveler.client.del(`/api/photos/${photo.id}`)).status, 403);
    assert.equal((await admin.client.del(`/api/photos/${photo.id}`)).status, 204);
  });

  test('assessors record on-site assessments, which make the score final', async () => {
    const input = {
      assessedOn: new Date().toISOString().slice(0, 10),
      roadAccess: 'gravel',
      effort: 'moderate',
      lastMileMinutes: 25,
      publicTransport: false,
      facilities: ['parking', 'restrooms', 'food'],
      pwdFeatures: ['handrails', 'rest_areas'],
      closedMonths: [8, 9],
      seasonalNotes: 'Muddy trail in the rainy season.',
    };
    assert.equal((await officer.client.post(`/api/destinations/${draftId}/assessments`, input)).status, 403);
    const res = await assessor.client.post(`/api/destinations/${draftId}/assessments`, input);
    assert.equal(res.status, 201, JSON.stringify(res.data));
    const d = (await anon.get(`/api/destinations/${draftId}`)).data.destination as DestinationDetail;
    assert.equal(d.access.provisional, false);
    assert.equal(d.latestAssessment?.roadAccess, 'gravel');
    assert.deepEqual(d.latestAssessment?.closedMonths, [8, 9]);
    assert.ok((d.access.components.universal ?? 0) > 0);
    const overview = await assessor.client.get('/api/assessments/overview?due=true');
    assert.equal(overview.status, 200);
    assert.ok(!overview.data.items.some((i: { destination: { id: number } }) => i.destination.id === draftId), 'just assessed – not due');
    // The officer who created the place hears about it.
    const notes = await officer.client.get('/api/notifications');
    assert.ok(notes.data.items.some((n: { link: string | null }) => n.link?.includes(String(draftId)) || n.link?.includes('test-falls')));
    const del = await assessor.client.del(`/api/assessments/${res.data.assessment.id}`);
    assert.equal(del.status, 204);
    assert.equal((await anon.get(`/api/destinations/${draftId}`)).data.destination.access.provisional, true);
  });

  test('a new airport nearby raises the gateway score of every destination around it', async () => {
    const before = (await anon.get(`/api/destinations/${draftId}`)).data.destination as DestinationDetail;
    const created = await assessor.client.post('/api/facilities', {
      name: `Test Airstrip ${RUN}`,
      kind: 'airport',
      code: null,
      latitude: 9.601,
      longitude: 123.901,
      province: 'Bohol',
      municipality: 'Tagbilaran City',
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const after = (await anon.get(`/api/destinations/${draftId}`)).data.destination as DestinationDetail;
    assert.ok((after.access.components.gateways ?? 0) > (before.access.components.gateways ?? 0));
    assert.equal(after.nearestFacilities.find((f) => f.kind === 'airport')?.facility.name, `Test Airstrip ${RUN}`);
    assert.equal((await assessor.client.del(`/api/facilities/${created.data.facility.id}`)).status, 403, 'deleting needs content.delete');
    assert.equal((await admin.client.del(`/api/facilities/${created.data.facility.id}`)).status, 204);
  });
});

describe('travelers', () => {
  test('favourites', async () => {
    assert.equal((await anon.put(`/api/destinations/${intramurosId}/favorite`)).status, 401);
    assert.equal((await traveler.client.put(`/api/destinations/${intramurosId}/favorite`)).data.isFavorite, true);
    const favs = await traveler.client.get('/api/destinations/favorites');
    assert.ok(favs.data.items.some((d: { id: number }) => d.id === intramurosId));
    const detail = await traveler.client.get(`/api/destinations/${intramurosId}`);
    assert.equal(detail.data.destination.isFavorite, true);
    const points = await traveler.client.get('/api/destinations/points?region=NCR');
    const point = points.data.points.find((p: number[]) => p[0] === intramurosId);
    assert.ok(point && (point[5] & 8) === 8, 'the favourite flag is set on the map point');
    assert.equal((await traveler.client.get('/api/stats/me')).data.favorites, 1);
    assert.equal((await traveler.client.del(`/api/destinations/${intramurosId}/favorite`)).data.isFavorite, false);
  });

  test('reviews update the rating; one review per person; moderators can hide them', async () => {
    const id = intramurosId;
    const before = (await anon.get(`/api/destinations/${id}`)).data.destination as DestinationDetail;
    const r1 = await traveler.client.post(`/api/destinations/${id}/reviews`, { rating: 5, accessRating: 4, body: 'Lovely walk along the walls at sunset.' });
    assert.equal(r1.status, 201, JSON.stringify(r1.data));
    const again = await traveler.client.post(`/api/destinations/${id}/reviews`, { rating: 4, body: 'Trying to review a second time.' });
    assert.equal(again.status, 409);
    const r2 = await traveler2.client.post(`/api/destinations/${id}/reviews`, { rating: 2, body: 'Too hot at noon, bring water and a hat.' });
    assert.equal(r2.status, 201);
    const mid = (await anon.get(`/api/destinations/${id}`)).data.destination as DestinationDetail;
    assert.equal(mid.ratingCount, before.ratingCount + 2);
    const list = await anon.get(`/api/destinations/${id}/reviews`);
    assert.ok(list.data.items.some((r: { author: { fullName: string } }) => /^Test [A-Z]\.$/.test(r.author.fullName) || r.author.fullName.endsWith('.')), 'names are shortened in public');
    const edit = await traveler.client.put(`/api/destinations/${id}/reviews/mine`, { rating: 4, body: 'Lovely walk along the walls – go late afternoon.' });
    assert.equal(edit.data.review.rating, 4);
    // My account → reviews: only your own, with the place each is about.
    const mine = await traveler.client.get('/api/account/reviews');
    assert.equal(mine.status, 200, JSON.stringify(mine.data));
    assert.ok(mine.data.items.every((r: { isMine: boolean }) => r.isMine));
    const own = mine.data.items.find((r: { id: number }) => r.id === r1.data.review.id);
    assert.equal(own?.rating, 4);
    assert.equal(own?.destination.id, id);
    assert.equal(own?.destination.isPublished, true);
    assert.ok(!mine.data.items.some((r: { id: number }) => r.id === r2.data.review.id), 'other people’s reviews are not listed');
    assert.equal((await anon.get('/api/account/reviews')).status, 401);
    // Moderation
    assert.equal((await traveler.client.patch(`/api/reviews/${r2.data.review.id}/visibility`, { hidden: true })).status, 403);
    const hide = await officer.client.patch(`/api/reviews/${r2.data.review.id}/visibility`, { hidden: true });
    assert.equal(hide.status, 200, JSON.stringify(hide.data));
    const afterHide = (await anon.get(`/api/destinations/${id}`)).data.destination as DestinationDetail;
    assert.equal(afterHide.ratingCount, before.ratingCount + 1, 'hidden reviews do not count');
    const note = await traveler2.client.get('/api/notifications');
    assert.ok(note.data.unread >= 1);
    assert.equal((await traveler.client.del(`/api/destinations/${id}/reviews/mine`)).status, 200);
  });

  test('trip planner: stops, days, sharing and privacy', async () => {
    const created = await traveler.client.post('/api/trips', { name: `Bohol loop ${RUN}`, travelMode: 'car', destinationId: chocolateHills.id });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const trip: TripDetail = created.data.trip;
    assert.equal(trip.stops.length, 1);
    const others = (await anon.get('/api/destinations?region=VII&pageSize=5&sort=name')).data.items.map((d: { id: number }) => d.id) as number[];
    const airport = (await anon.get('/api/facilities?kind=airport&q=Panglao')).data.items[0];
    assert.ok(airport, 'the Bohol–Panglao airport is in the starter data');
    const stops = [{ facilityId: airport.id, day: 1 }, { destinationId: chocolateHills.id, day: 1 }, ...others.slice(0, 3).map((id) => ({ destinationId: id, day: 2 }))];
    const saved = await traveler.client.put(`/api/trips/${trip.id}/stops`, { stops });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const t: TripDetail = saved.data.trip;
    assert.equal(t.stops.length, stops.length);
    assert.equal(t.stops[0]!.facility?.id, airport.id);
    assert.equal(t.days, 2);
    // Other people cannot see a private trip, nor its share link.
    assert.equal((await traveler2.client.get(`/api/trips/${trip.id}`)).status, 404);
    assert.equal((await traveler.client.get(`/api/trips/${trip.id}/share`)).data.shareId, null);
    await traveler.client.patch(`/api/trips/${trip.id}`, { isPublic: true, notes: 'Private: booking reference ABC123' });
    const share = await traveler.client.get(`/api/trips/${trip.id}/share`);
    assert.match(share.data.shareId, /^[0-9a-f-]{36}$/);
    const shared = await anon.get(`/api/trips/shared/${share.data.shareId}`);
    assert.equal(shared.status, 200);
    assert.equal(shared.data.trip.isOwner, false);
    assert.equal(shared.data.trip.owner.fullName, 'Test', 'the owner is shown by first name only');
    assert.equal(shared.data.trip.notes, null, 'trip notes stay private');
    assert.equal((await traveler.client.get(`/api/trips/${trip.id}`)).data.trip.notes, 'Private: booking reference ABC123');
    // The shared optimizer finds a route no longer than the order given.
    const pts = t.stops.map((s) => (s.destination ?? s.facility)!).map((p) => ({ lat: p.latitude, lng: p.longitude }));
    const order = optimizeOrder(pts);
    assert.equal(order[0], 0, 'the first stop stays first');
    assert.ok(routeLengthM(pts, order) <= routeLengthM(pts, pts.map((_, i) => i)) + 1);
    assert.equal((await traveler.client.del(`/api/trips/${trip.id}`)).status, 204);
    assert.equal((await anon.get(`/api/trips/shared/${share.data.shareId}`)).status, 404);
  });

  test('suggestions reach the right reviewers and their answer reaches the author', async () => {
    const bad = await traveler.client.post('/api/suggestions', { kind: 'new_place', title: 'A hidden beach', details: 'It is lovely and quiet.' });
    assert.equal(bad.status, 400, 'a new place needs a location');
    const res = await traveler.client.post('/api/suggestions', {
      kind: 'accessibility',
      destinationId: intramurosId,
      title: `Ramp at the gate ${RUN}`,
      details: 'A new ramp was built at the Puerta Real gate last month.',
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    const id = res.data.suggestion.id;
    const assessorNotes = await assessor.client.get('/api/notifications');
    assert.ok(assessorNotes.data.items.some((n: { title: string }) => n.title.includes('suggestion') || n.title.includes('Suggestion')));
    assert.equal((await traveler.client.get('/api/suggestions')).status, 403);
    const queue = await assessor.client.get('/api/suggestions?status=submitted');
    assert.ok(queue.data.items.some((s: { id: number }) => s.id === id));
    const review = await assessor.client.patch(`/api/suggestions/${id}`, { status: 'accepted', response: 'Thank you – we updated the assessment.' });
    assert.equal(review.status, 200, JSON.stringify(review.data));
    const mine = await traveler.client.get('/api/suggestions/mine');
    const answered = mine.data.items.find((s: { id: number }) => s.id === id);
    assert.equal(answered.status, 'accepted');
    assert.equal(answered.response, 'Thank you – we updated the assessment.');
    assert.equal(answered.reviewedBy, null, 'staff names stay internal');
    assert.equal(answered.destination.isPublished, true);
    assert.equal(queue.data.items.find((s: { id: number }) => s.id === id).author.fullName.startsWith('Test'), true, 'reviewers see who sent it');
    assert.ok((await traveler.client.get('/api/notifications')).data.items.some((n: { body: string | null }) => n.body?.includes('Thank you')));
  });

  test('account: export of personal data, and deletion', async () => {
    const c = await makeUser('traveler');
    await c.client.put(`/api/destinations/${intramurosId}/favorite`);
    const exp = await c.client.get('/api/account/export');
    assert.equal(exp.status, 200);
    assert.equal(exp.data.profile.email, c.email);
    assert.equal(exp.data.favorites.length, 1);
    // Leave traces in the audit log: a staff action with the old name, then a new name and email, and a trip.
    const oldName = `Test traveler ${RUN}`;
    assert.equal((await admin.client.post(`/api/users/${c.id}/sign-out`)).status, 200);
    assert.equal((await c.client.post('/api/auth/login', { email: c.email, password: PASSWORD })).status, 200);
    const newName = `Renamed Person ${RUN}`;
    const newEmail = `renamed-${RUN}@example.com`;
    const renamed = await c.client.patch('/api/account', { fullName: newName, email: newEmail, currentPassword: PASSWORD });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.data));
    const trip = await c.client.post('/api/trips', { name: `Private trip ${RUN}` });
    assert.ok((await c.client.del(`/api/trips/${trip.data.trip.id}`)).status < 300);

    assert.equal((await c.client.del('/api/account', { password: 'wrong' })).status, 400);
    assert.equal((await c.client.del('/api/account', { password: PASSWORD })).status, 204);
    assert.equal((await c.client.get('/api/auth/me')).data.user, null);
    const row = await maybeOne<{ email: string }>('SELECT email FROM users WHERE id = $1', [c.id]);
    assert.match(row!.email, /@deleted\.invalid$/);

    // The audit log still says what happened, but no longer who this was.
    const entries = await query<{ summary: string; meta: unknown; ip: string | null; byThem: boolean }>(
      `SELECT summary, meta, host(ip) AS ip, actor_id = $1 AS "byThem" FROM audit_logs
        WHERE actor_id = $1 OR (entity = 'user' AND entity_id = $1::text)`,
      [c.id],
    );
    assert.ok(entries.length >= 5, 'the entries are kept');
    const text = JSON.stringify(entries);
    for (const secret of [c.email, newEmail, oldName, newName, `Private trip ${RUN}`]) assert.ok(!text.includes(secret), `“${secret}” is gone from the audit log`);
    assert.ok(entries.filter((e) => e.byThem).every((e) => e.ip === null), 'no network addresses');
    assert.ok(entries.some((e) => e.summary.startsWith('Signed Deleted user out')), 'staff actions stay, without the name');
  });
});

describe('guides, events & layers', () => {
  test('guides: draft, publish, read', async () => {
    const res = await officer.client.post('/api/articles', {
      title: `Test guide ${RUN}`,
      summary: 'A short test guide.',
      body: 'Some **markdown** body text for the test guide.',
      category: 'guide',
      destinationId: intramurosId,
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal((await anon.get(`/api/articles/${res.data.slug}`)).status, 404);
    await admin.client.patch(`/api/articles/${res.data.id}/status`, { status: 'published' });
    const read = await anon.get(`/api/articles/${res.data.slug}`);
    assert.equal(read.status, 200);
    assert.equal(read.data.article.destination.id, intramurosId);
    const list = await anon.get('/api/articles?category=guide');
    assert.ok(list.data.items.some((a: { slug: string }) => a.slug === res.data.slug));
    // The destination page lists the guides about it.
    const about = await anon.get(`/api/articles?destinationId=${intramurosId}`);
    assert.ok(about.data.items.some((a: { slug: string }) => a.slug === res.data.slug));
    assert.ok(about.data.items.every((a: { destination: { id: number } | null }) => a.destination?.id === intramurosId));
  });

  test('events: calendar filters and destination pages', async () => {
    const year = new Date().getFullYear() + 1;
    const res = await officer.client.post('/api/events', {
      title: `Test Fiesta ${RUN}`,
      category: 'festival',
      summary: 'A test fiesta with street dancing.',
      startsOn: `${year}-04-10`,
      endsOn: `${year}-04-12`,
      locationName: 'Carmen town plaza',
      province: 'Bohol',
      latitude: 9.83,
      longitude: 124.14,
      destinationId: chocolateHills.id,
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal(res.data.event.regionCode, 'VII');
    const tooLong = await officer.client.post('/api/events', { ...res.data.event, title: 'Too long', startsOn: `${year}-01-01`, endsOn: `${year}-12-31`, destinationId: null });
    assert.equal(tooLong.status, 400);
    await admin.client.patch(`/api/events/${res.data.event.id}/status`, { status: 'published' });
    const april = await anon.get('/api/events?month=4&region=VII');
    assert.ok(april.data.items.some((e: { id: number }) => e.id === res.data.event.id));
    const page = (await anon.get('/api/destinations/chocolate-hills')).data.destination as DestinationDetail;
    assert.ok(page.upcomingEvents.some((e) => e.id === res.data.event.id), 'events nearby appear on the destination page');
  });

  test('layers: GeoJSON import and features', async () => {
    const geojson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Test zone' },
          geometry: { type: 'Polygon', coordinates: [[[124.0, 9.7], [124.3, 9.7], [124.3, 9.95], [124.0, 9.95], [124.0, 9.7]]] },
        },
      ],
    };
    const form = new FormData();
    form.append('file', new Blob([JSON.stringify(geojson)], { type: 'application/geo+json' }), 'zone.geojson');
    form.append('data', JSON.stringify({ name: `Test zone ${RUN}`, category: 'tourism_zone', color: '#0F766E' }));
    const res = await admin.client.form('/api/layers', form);
    assert.equal(res.status, 201, JSON.stringify(res.data));
    layerIds.push(res.data.layer.id);
    assert.equal(res.data.layer.featureCount, 1);
    assert.equal(res.data.layer.color, '#0f766e');
    const feats = await admin.client.get(`/api/layers/${res.data.layer.id}/features`);
    assert.equal(feats.data.features[0].properties.name, 'Test zone');
    assert.equal((await anon.get(`/api/layers/${res.data.layer.id}/features`)).status, 404, 'drafts are hidden');
    const bad = new FormData();
    bad.append('file', new Blob(['{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Point","coordinates":[500,9]}}]}']), 'bad.geojson');
    bad.append('data', JSON.stringify({ name: `Bad ${RUN}`, category: 'other', color: '#123456' }));
    assert.equal((await admin.client.form('/api/layers', bad)).status, 400);
  });
});

describe('bulk import', () => {
  /** Waits for the import to leave a working status (the server analyses and saves in the background). */
  async function settle(client: Client, id: number, working: 'analyzing' | 'committing'): Promise<ImportJobDTO> {
    for (let i = 0; i < 150; i++) {
      const job = (await client.get(`/api/imports/${id}`)).data.job as ImportJobDTO;
      if (job.status !== working) return job;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`Import ${id} is still ${working}.`);
  }

  // Rows as a file holds them: three good ones (one with degrees, minutes and seconds), one that cannot be imported and
  // one that the filter leaves out.
  const fileRows = (hospital = `Test Hospital ${RUN}`) => [
    { name: `Test Ferry Terminal ${RUN}`, type: 'Ferry terminal', lat: '9.6556', lon: '123.8653', osm_id: `node/${RUN}1` },
    { name: hospital, type: 'Hospital', lat: '10.3157', lon: '123.8854', osm_id: `node/${RUN}2` },
    { name: `Test Police Station ${RUN}`, type: 'police station', lat: '14°35′58″N', lon: '120°59′3″E', osm_id: `node/${RUN}3` },
    { name: 'No', type: 'Hospital', lat: '200', lon: '121', osm_id: `node/${RUN}4` },
    { name: `Test Mall ${RUN}`, type: 'Mall', lat: '14.6', lon: '121.0', osm_id: `node/${RUN}5` },
  ];
  const mapping = {
    ...suggestMapping('facilities', Object.keys(fileRows()[0]!), fileRows()),
    filters: [{ column: 'type', op: 'not_in' as const, values: ['Mall'] }],
  };
  const source = `test-${RUN}`;
  const newImport = (client: Client, dataset = 'facilities', map: unknown = mapping) =>
    client.post('/api/imports', { dataset, fileName: `${source}.csv`, fileBytes: 640, format: 'csv', mapping: map, options: { source } });

  /** The batch the browser's import worker would send: the rows that pass, mapped, plus what was left out. */
  function batchOf(records: Record<string, unknown>[], dataset: 'facilities' | 'places' = 'facilities', map = mapping) {
    const read = compileMapping(dataset, map);
    const batch = { rows: [] as [number, Record<string, unknown>][], read: records.length, filtered: 0, rejected: 0, issues: [] as unknown[] };
    records.forEach((record, i) => {
      const out = read(record, i + 1);
      if (out.kind === 'ok') batch.rows.push([i + 1, out.row]);
      else if (out.kind === 'skipped') batch.filtered++;
      else {
        batch.rejected++;
        batch.issues.push(...out.issues);
      }
    });
    return batch;
  }

  async function runImport(client: Client, records: Record<string, unknown>[]) {
    const created = await newImport(client);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const id = created.data.job.id as number;
    // Batches arrive gzip-compressed, as the import worker sends them.
    const staged = await client.gzipPost(`/api/imports/${id}/rows`, batchOf(records));
    assert.equal(staged.status, 200, JSON.stringify(staged.data));
    assert.equal(staged.data.staged, 3);
    assert.equal((await client.post(`/api/imports/${id}/finish`, { readMs: 4 })).status, 200);
    return { id, ready: await settle(client, id, 'analyzing') };
  }

  const stored = () =>
    query<{ name: string; kind: string; province: string | null; latitude: number }>(
      'SELECT name, kind, province, latitude FROM facilities WHERE source = $1 ORDER BY name',
      [source],
    );

  test('the browser’s mapping reads values, applies filters and finds problems', () => {
    const batch = batchOf(fileRows());
    assert.equal(batch.rows.length, 3);
    assert.equal(batch.filtered, 1, 'the "Mall" row is left out by the filter');
    assert.equal(batch.rejected, 1, 'a two-letter name and a latitude of 200');
    const kinds = batch.rows.map(([, row]) => row.kind);
    assert.deepEqual(kinds, ['seaport', 'hospital', 'police'], 'synonyms in the file become TravelSphere’s kinds');
    const police = batch.rows[2]![1];
    assert.ok(Math.abs((police.latitude as number) - 14.59944) < 1e-4 && Math.abs((police.longitude as number) - 120.98417) < 1e-4);
  });

  test('rows are checked, imported, updated by a newer copy and undone', async () => {
    assert.equal((await newImport(traveler.client)).status, 403);
    assert.equal((await newImport(officer.client)).status, 403, 'officers do not manage facilities');
    const first = await runImport(assessor.client, fileRows());
    assert.equal(first.ready.status, 'ready', first.ready.message ?? '');
    assert.equal(first.ready.rowsRead, 5);
    assert.equal(first.ready.rowsFiltered, 1);
    assert.equal(first.ready.rowsRejected, 1);
    assert.equal(first.ready.stats.analysis?.newRows, 3);
    assert.equal(first.ready.stats.analysis?.existing, 0);
    // Only the person who started an import (or an administrator) continues it.
    assert.equal((await traveler2.client.post(`/api/imports/${first.id}/commit`, {})).status, 403);
    assert.equal((await assessor.client.gzipPost(`/api/imports/${first.id}/rows`, batchOf(fileRows()))).status, 409, 'the upload has finished');
    const issues = await assessor.client.get(`/api/imports/${first.id}/issues.csv`);
    assert.equal(issues.status, 200);
    assert.match(String(issues.data), /Not imported/);

    assert.equal((await assessor.client.post(`/api/imports/${first.id}/commit`, {})).status, 200);
    const done = await settle(assessor.client, first.id, 'committing');
    assert.equal(done.status, 'completed', done.message ?? '');
    assert.equal(done.inserted, 3);
    const rows = await stored();
    assert.deepEqual(rows.map((f) => f.kind), ['seaport', 'hospital', 'police']);
    assert.equal(rows[1]!.province, 'Cebu', 'the province comes from the boundaries');

    // A newer copy of the file updates those records (matched by their id in the source) instead of adding them again.
    const second = await runImport(assessor.client, fileRows(`Test Hospital ${RUN} (renamed)`));
    assert.equal(second.ready.stats.analysis?.existing, 3);
    assert.equal(second.ready.stats.analysis?.newRows, 0);
    assert.equal((await assessor.client.post(`/api/imports/${second.id}/commit`, {})).status, 200);
    const updated = await settle(assessor.client, second.id, 'committing');
    assert.equal(updated.updated, 3);
    assert.equal(updated.inserted, 0);
    assert.ok((await stored()).some((f) => f.name === `Test Hospital ${RUN} (renamed)`));
    assert.equal((await stored()).length, 3);

    // Undoing removes what the import added; it deletes, so it is for administrators.
    assert.equal((await assessor.client.post(`/api/imports/${first.id}/undo`, {})).status, 403);
    const undone = await admin.client.post(`/api/imports/${first.id}/undo`, {});
    assert.equal(undone.status, 200, JSON.stringify(undone.data));
    assert.equal(undone.data.removed, 3);
    assert.equal(undone.data.job.status, 'undone');
    assert.equal((await stored()).length, 0);
    assert.equal((await admin.client.post(`/api/imports/${first.id}/undo`, {})).status, 409, 'only once');
    const history = await admin.client.get('/api/imports');
    assert.ok(history.data.items.some((j: ImportJobDTO) => j.id === first.id && j.status === 'undone'));
  });

  test('a discarded import changes nothing', async () => {
    const places = [{ name: `Test Inn ${RUN}`, kind: 'Pension house', lat: '9.65', lon: '123.86', id: `${RUN}-inn` }];
    const placeMapping = { ...suggestMapping('places', Object.keys(places[0]!), places), filters: [] };
    const created = await newImport(officer.client, 'places', placeMapping);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const id = created.data.job.id as number;
    const staged = await officer.client.gzipPost(`/api/imports/${id}/rows`, batchOf(places, 'places', placeMapping));
    assert.equal(staged.data.staged, 1);
    assert.equal((await officer.client.del(`/api/imports/${id}`)).status, 204);
    assert.equal((await officer.client.get(`/api/imports/${id}`)).data.job.status, 'cancelled');
    assert.equal((await query('SELECT 1 FROM places WHERE source = $1', [source])).length, 0);
  });
});

describe('places to stay and eat', () => {
  test('the staff list, map points, nearby places and editing', async () => {
    assert.equal((await traveler.client.get('/api/places')).status, 403);
    const list = await officer.client.get('/api/places?kind=hotel,resort&pageSize=5');
    assert.equal(list.status, 200);
    assert.equal(list.data.total, (list.data.counts.hotel ?? 0) + (list.data.counts.resort ?? 0), 'the counts per kind add up');
    assert.equal(list.data.items.length, Math.min(5, list.data.total));
    assert.ok(list.data.items.every((p: { kind: string }) => ['hotel', 'resort'].includes(p.kind)));

    const before = chocolateHills.nearbyPlaces;
    assert.equal(before.radiusM, 5_000);
    const input = { name: `Test Inn ${RUN}`, kind: 'guest_house', latitude: 9.918, longitude: 124.166, province: 'Bohol', rooms: 6 };
    const created = await officer.client.post('/api/places', input);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const id = created.data.place.id as number;
    try {
      const after = (await anon.get('/api/destinations/chocolate-hills')).data.destination as DestinationDetail;
      assert.equal(after.nearbyPlaces.counts.guest_house, (before.counts.guest_house ?? 0) + 1);
      assert.ok(after.nearbyPlaces.stay.every((p) => p.distanceM <= 5_000));

      // A small view gets the places themselves; a view with more than the map can draw gets grid cells.
      const view = await anon.get('/api/places/points?bbox=124.16,9.91,124.17,9.92&group=stay');
      assert.ok(view.data.points.some((p: [number, number, number, number, string]) => p[0] === id && p[4] === input.name));
      const country = await anon.get('/api/places/points');
      assert.equal(country.data.cells === null, country.data.total <= 4000);

      const edited = await officer.client.put(`/api/places/${id}`, { ...input, beds: 12 });
      assert.equal(edited.status, 200, JSON.stringify(edited.data));
      assert.equal(edited.data.place.beds, 12);
      assert.equal((await officer.client.del(`/api/places/${id}`)).status, 403, 'deleting is for administrators');
    } finally {
      assert.equal((await admin.client.del(`/api/places/${id}`)).status, 204);
    }
    assert.equal((await anon.get(`/api/places/${id}`)).status, 404);
  });
});

describe('spatial analysis', () => {
  test('area: destinations, grades and facilities inside a circle', async () => {
    const res = await anon.post('/api/analysis/area', { kind: 'circle', center: [chocolateHills.longitude, chocolateHills.latitude], radiusM: 30_000 });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.destinations, res.data.items.length);
    assert.ok(res.data.items.some((i: { slug: string }) => i.slug === 'chocolate-hills'));
    assert.ok(!res.data.items.some((i: { slug: string }) => i.slug === 'intramuros'));
    assert.ok(Math.abs(res.data.areaM2 - Math.PI * 30_000 ** 2) / res.data.areaM2 < 0.02);
    const poly = await anon.post('/api/analysis/area', {
      kind: 'polygon',
      ring: [[120.9, 14.5], [121.1, 14.5], [121.1, 14.7], [120.9, 14.7], [120.9, 14.5]],
    });
    assert.ok(poly.data.items.some((i: { slug: string }) => i.slug === 'intramuros'));
  });

  test('hotspots: a grid of destination density', async () => {
    const res = await anon.get('/api/analysis/hotspots?cell=0.5&metric=destinations');
    assert.equal(res.status, 200);
    const total = res.data.cells.reduce((s: number, c: { destinations: number }) => s + c.destinations, 0);
    assert.ok(total >= 80);
    assert.ok(res.data.cells.every((c: { size: number }) => c.size === 0.5));
  });

  test('choropleth over the province boundaries, and point-in-province', async () => {
    const layers = await anon.get('/api/layers');
    const provinces = layers.data.items.find((l: { name: string }) => l.name === 'Provinces of the Philippines');
    assert.ok(provinces, 'the province layer is part of the starter data');
    const res = await anon.get(`/api/analysis/choropleth?layerId=${provinces.id}&metric=destinations`);
    assert.equal(res.status, 200);
    const bohol = res.data.values.find((v: { name: string }) => v.name === 'Bohol');
    assert.ok(bohol.destinations >= 5, JSON.stringify(bohol));
    const density = await anon.get(`/api/analysis/choropleth?layerId=${provinces.id}&metric=density`);
    assert.ok(density.data.values.find((v: { name: string }) => v.name === 'Bohol').value > 0);
    const where = await anon.get(`/api/analysis/where?lat=${chocolateHills.latitude}&lng=${chocolateHills.longitude}`);
    assert.equal(where.data.province, 'Bohol');
    const manila = await anon.get('/api/analysis/where?lat=14.5906&lng=120.975');
    assert.equal(manila.data.province, 'Metro Manila', 'NCR districts resolve to Metro Manila');
  });

  test('proximity: nearest facilities, the point’s own score and what is reachable', async () => {
    const res = await anon.get(`/api/analysis/proximity?lat=${chocolateHills.latitude}&lng=${chocolateHills.longitude}&mode=car&minutes=90`);
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.ok(res.data.nearest.length >= 3);
    assert.equal(res.data.access.provisional, true);
    assert.ok(res.data.reachable.some((r: { slug: string }) => r.slug === 'chocolate-hills'));
    assert.ok(res.data.reachable.every((r: { minutes: number }) => r.minutes <= 90));
    const walking = await anon.get(`/api/analysis/proximity?lat=${chocolateHills.latitude}&lng=${chocolateHills.longitude}&mode=walk&minutes=30`);
    assert.ok(walking.data.radiusM < res.data.radiusM);
  });
});

describe('statistics & reports', () => {
  test('public statistics', async () => {
    const res = await anon.get('/api/stats/public');
    assert.equal(res.status, 200);
    const s = res.data as PublicStats;
    assert.ok(s.totals.destinations >= 80);
    assert.equal(s.totals.regions, 18);
    assert.equal(s.bestMonths.length, 12);
    assert.ok(s.byGrade.reduce((n, g) => n + g.count, 0) === s.totals.destinations);
    assert.ok(s.mostAccessible.every((d) => !d.access.provisional));
    assert.match(res.headers.get('cache-control') ?? '', /max-age=60/);
  });

  test('the dashboard shows each role only what it manages', async () => {
    const forAssessor = (await assessor.client.get('/api/stats/admin')).data as AdminSummary;
    assert.ok(forAssessor.assessments && forAssessor.suggestions);
    assert.equal(forAssessor.users, null);
    assert.equal(forAssessor.reviews, null);
    assert.deepEqual(forAssessor.content, []);
    const forOfficer = (await officer.client.get('/api/stats/admin')).data as AdminSummary;
    assert.ok(forOfficer.reviews && forOfficer.content.length === 3, 'destinations, guides and events');
    assert.equal(forOfficer.assessments, null);
    const forAdmin = (await admin.client.get('/api/stats/admin')).data as AdminSummary;
    assert.ok(forAdmin.users && forAdmin.recentActivity && forAdmin.content.length === 4);
  });

  test('every report runs as JSON and as CSV', async () => {
    for (const type of ['destination_inventory', 'accessibility', 'facility_coverage', 'visitor_feedback', 'suggestions']) {
      const json = await officer.client.get(`/api/stats/reports?type=${type}`);
      assert.equal(json.status, 200, `${type}: ${JSON.stringify(json.data)}`);
      assert.ok(json.data.columns.length > 0 && Array.isArray(json.data.rows) && json.data.summary.length > 0);
      const csv = await officer.client.get(`/api/stats/reports?type=${type}&format=csv&region=VII`);
      assert.equal(csv.status, 200);
      assert.match(csv.headers.get('content-disposition') ?? '', /travelsphere-[a-z-]+-\d{8}\.csv/);
    }
    assert.equal((await traveler.client.get('/api/stats/reports?type=accessibility')).status, 403);
    assert.equal((await officer.client.get('/api/stats/reports?type=accessibility&from=2026-05-01&to=2026-01-01')).status, 400);
  });

  test('system status and audit trail for administrators', async () => {
    const sys = await admin.client.get('/api/system');
    assert.equal(sys.status, 200);
    assert.equal(sys.data.database.ok, true);
    assert.ok(sys.data.counts.destinations >= 80);
    assert.ok(sys.data.migrations.every((m: { applied: boolean }) => m.applied));
    const audit = await admin.client.get('/api/audit?entity=destinations');
    assert.ok(audit.data.items.some((a: { action: string }) => a.action === 'destinations.create'));
  });
});
