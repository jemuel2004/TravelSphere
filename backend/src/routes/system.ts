/** Small cross-cutting endpoints: health, public config and advisory, notifications, audit log, system status, geo lookups. */
import { Router } from 'express';
import { z } from 'zod';
import { advisorySchema, auditQuerySchema, geocodeQuerySchema, weatherQuerySchema } from '../../../shared/schemas.js';
import type { AuditEntry, NotificationDTO, PlaceResult, PublicConfig, SystemStatus, WeatherForecast } from '../../../shared/types.js';
import { config } from '../config/env.js';
import { migrationStatus, pendingMigrationCount } from '../db/migrate.js';
import { one, pool, query, tx } from '../db/pool.js';
import { externalLimiter } from '../middleware/rate-limit.js';
import { AUDIT_ENTRY_SQL, audit } from '../services/audit.js';
import { getAdvisory, setAdvisory } from '../services/settings.js';
import { HttpError, currentUser, requireAuth, requirePermission } from '../utils/http.js';
import { Params, escapeLike } from '../utils/sql.js';

export const systemRouter = Router();

/**
 * Liveness for the hosting platform's health checks (Render calls it every few seconds). It does not touch the
 * database, so a database that scales to zero when idle (Neon) is not kept awake by the checks.
 */
systemRouter.get('/health/live', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ status: 'ok' });
});

systemRouter.get('/health', async (_req, res) => {
  const started = Date.now();
  res.setHeader('Cache-Control', 'no-store');
  try {
    await pool.query('SELECT 1');
    const pending = await pendingMigrationCount();
    res.json({ status: pending ? 'degraded' : 'ok', database: 'ok', pendingMigrations: pending, latencyMs: Date.now() - started });
  } catch {
    res.status(503).json({ status: 'error', database: 'unreachable' });
  }
});

systemRouter.get('/config', async (_req, res) => {
  const body: PublicConfig = { version: config.version, maxUploadMb: config.maxUploadMb, advisory: await getAdvisory() };
  res.setHeader('Cache-Control', 'no-cache');
  res.json(body);
});

// ── Travel advisory (administrators – Admin Panel → Settings) ───────────────
systemRouter.put('/settings/advisory', requirePermission('settings.manage'), async (req, res) => {
  const user = currentUser(req);
  const input = advisorySchema.parse(req.body);
  await tx(async (client) => {
    await setAdvisory(client, input, user.id);
    await audit(client, req, {
      action: 'settings.advisory',
      entity: 'system',
      summary: input.message ? `Set the travel advisory: "${input.message.slice(0, 80)}"` : 'Removed the travel advisory',
    });
  });
  res.json({ advisory: await getAdvisory() });
});

// ── Notifications ────────────────────────────────────────────────────────────
systemRouter.get('/notifications', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const [items, unread] = await Promise.all([
    query<NotificationDTO>(
      `SELECT id, kind, title, body, link, read_at AS "readAt", created_at AS "createdAt"
         FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 30`,
      [user.id],
    ),
    one<{ n: number }>('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [user.id]),
  ]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items, unread: unread.n });
});

systemRouter.post('/notifications/read', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const { ids } = z.object({ ids: z.array(z.number().int().positive()).max(200).optional() }).parse(req.body ?? {});
  if (ids?.length) {
    await query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2) AND read_at IS NULL', [user.id, ids]);
  } else {
    await query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [user.id]);
  }
  res.status(204).end();
});

// ── Audit log (administrators) ──────────────────────────────────────────────
systemRouter.get('/audit', requirePermission('audit.view'), async (req, res) => {
  const q = auditQuerySchema.parse(req.query);
  const p = new Params();
  const where: string[] = [];
  if (q.entity) where.push(`a.entity = ${p.add(q.entity)}`);
  if (q.action) where.push(`a.action ILIKE ${p.add(`${escapeLike(q.action)}%`)}`);
  if (q.actorId) where.push(`a.actor_id = ${p.add(q.actorId)}`);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const whereValues = [...p.values];
  const [total, items, entities] = await Promise.all([
    one<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs a ${whereSql}`, whereValues),
    query<AuditEntry>(
      `${AUDIT_ENTRY_SQL} ${whereSql} ORDER BY a.created_at DESC, a.id DESC
        LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
      p.values,
    ),
    query<{ entity: string }>('SELECT DISTINCT entity FROM audit_logs ORDER BY entity'),
  ]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items, total: total.n, page: q.page, pageSize: q.pageSize, entities: entities.map((e) => e.entity) });
});

// ── System status (administrators – Admin Panel → Settings) ─────────────────
systemRouter.get('/system', requirePermission('settings.manage'), async (_req, res) => {
  const started = Date.now();
  let server: string | null = null;
  let latencyMs: number | null = null;
  try {
    const row = await one<{ v: string }>('SELECT version() AS v');
    server = row.v.split(',')[0] ?? row.v;
    latencyMs = Date.now() - started;
  } catch {
    // reported as database.ok = false below
  }
  const counts =
    server !== null
      ? await one<SystemStatus['counts']>(
          `SELECT (SELECT count(*)::int FROM destinations) AS destinations, (SELECT count(*)::int FROM facilities) AS facilities,
                  (SELECT count(*)::int FROM map_layers) AS layers,
                  (SELECT count(*)::int FROM users WHERE email NOT LIKE '%@deleted.invalid') AS users`,
        )
      : { destinations: 0, facilities: 0, layers: 0, users: 0 };
  const body: SystemStatus = {
    version: config.version,
    environment: config.env,
    node: process.version,
    database: { ok: server !== null, server, name: config.db.database, latencyMs },
    migrations: server !== null ? await migrationStatus() : [],
    maxUploadMb: config.maxUploadMb,
    uploadStorage: config.uploadStorage,
    allowedOrigins: config.allowedOrigins,
    cookie: { secure: config.cookieSecure, sameSite: config.cookieSameSite },
    counts,
  };
  res.setHeader('Cache-Control', 'no-store');
  res.json(body);
});

// ── Geo lookups (proxied so the server identifies itself, respects usage policies and caches results) ──
const cache = new Map<string, { expires: number; value: unknown }>();
function cached<T>(key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.expires) {
    cache.delete(key);
    return undefined;
  }
  return hit.value as T;
}
function remember(key: string, value: unknown, ttlMs: number): void {
  if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
  cache.set(key, { expires: Date.now() + ttlMs, value });
}

// Nominatim's usage policy allows at most one request per second.
let nominatimQueue: Promise<unknown> = Promise.resolve();
let lastNominatim = 0;
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = nominatimQueue.then(async () => {
    const wait = Math.max(0, lastNominatim + 1100 - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastNominatim = Date.now();
    return fn();
  });
  nominatimQueue = run.catch(() => undefined);
  return run;
}

const nominatimResult = z.array(
  z.object({
    display_name: z.string(),
    lat: z.string(),
    lon: z.string(),
    type: z.string().optional(),
    boundingbox: z.array(z.string()).length(4).optional(),
  }),
);

/** Place search (OpenStreetMap Nominatim), limited to the Philippines. */
systemRouter.get('/geo/search', externalLimiter, async (req, res) => {
  const { q } = geocodeQuerySchema.parse(req.query);
  const key = `s:${q.toLowerCase()}`;
  const hit = cached<{ results: PlaceResult[] }>(key);
  if (hit) return void res.json(hit);
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({ q, format: 'jsonv2', countrycodes: 'ph', limit: '6' }).toString();
  const data = await throttled(async () => {
    const r = await fetch(url, {
      headers: { 'User-Agent': config.userAgent, 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!r?.ok) throw new HttpError(502, 'Place search is unavailable right now. Try again later.', 'UPSTREAM');
    const parsed = nominatimResult.safeParse(await r.json().catch(() => null));
    if (!parsed.success) throw new HttpError(502, 'Place search returned an unexpected answer.', 'UPSTREAM');
    return parsed.data;
  });
  const results: PlaceResult[] = data.map((d) => {
    const bb = d.boundingbox?.map(Number);
    return {
      name: d.display_name,
      type: d.type ?? null,
      lat: Number(d.lat),
      lng: Number(d.lon),
      // Nominatim: [south, north, west, east]
      bbox: bb && bb.every(Number.isFinite) ? [bb[2]!, bb[0]!, bb[3]!, bb[1]!] : null,
    };
  });
  const body = { results };
  remember(key, body, 24 * 60 * 60 * 1000);
  res.json(body);
});

const num = z.number().nullable().catch(null);
const openMeteo = z.object({
  current: z
    .object({
      time: z.string(),
      temperature_2m: num,
      relative_humidity_2m: num,
      weather_code: num,
      wind_speed_10m: num,
      is_day: num,
    })
    .optional(),
  daily: z.object({
    time: z.array(z.string()),
    weather_code: z.array(num),
    temperature_2m_max: z.array(num),
    temperature_2m_min: z.array(num),
    precipitation_probability_max: z.array(num),
    precipitation_sum: z.array(num),
    wind_speed_10m_max: z.array(num),
  }),
});

/** Seven-day forecast for a destination (Open-Meteo, no key needed), cached for an hour per ~1 km cell. */
systemRouter.get('/geo/weather', externalLimiter, async (req, res) => {
  const { lat, lng } = weatherQuerySchema.parse(req.query);
  const key = `w:${lat.toFixed(2)},${lng.toFixed(2)}`;
  const hit = cached<WeatherForecast>(key);
  if (hit) {
    res.setHeader('Cache-Control', 'public, max-age=900');
    return void res.json(hit);
  }
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max',
    timezone: 'Asia/Manila',
    forecast_days: '7',
  }).toString();
  const r = await fetch(url, { headers: { 'User-Agent': config.userAgent }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!r?.ok) throw new HttpError(502, 'The weather forecast is unavailable right now.', 'UPSTREAM');
  const parsed = openMeteo.safeParse(await r.json().catch(() => null));
  if (!parsed.success) throw new HttpError(502, 'The weather service returned an unexpected answer.', 'UPSTREAM');
  const { current, daily } = parsed.data;
  const round = (v: number | null | undefined) => (v == null ? null : Math.round(v));
  const body: WeatherForecast = {
    current: current
      ? {
          time: current.time,
          temperature: round(current.temperature_2m),
          code: current.weather_code,
          humidity: round(current.relative_humidity_2m),
          windKmh: round(current.wind_speed_10m),
          isDay: current.is_day !== 0,
        }
      : null,
    days: daily.time.map((date, i) => ({
      date,
      code: daily.weather_code[i] ?? null,
      tempMax: round(daily.temperature_2m_max[i]),
      tempMin: round(daily.temperature_2m_min[i]),
      rainChance: round(daily.precipitation_probability_max[i]),
      rainMm: daily.precipitation_sum[i] == null ? null : Math.round(daily.precipitation_sum[i] * 10) / 10,
      windKmh: round(daily.wind_speed_10m_max[i]),
    })),
    source: 'Open-Meteo.com (CC BY 4.0)',
    fetchedAt: new Date().toISOString(),
  };
  remember(key, body, 60 * 60 * 1000);
  res.setHeader('Cache-Control', 'public, max-age=900');
  res.json(body);
});
