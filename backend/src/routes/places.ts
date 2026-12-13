/**
 * Places to stay, eat and get cash – hotels, resorts, guest houses, restaurants, cafés, banks and ATMs, most of them
 * from OpenStreetMap. The map asks for the places in view: one by one, or as counts on a grid when the view holds too
 * many. Destination pages list the closest ones; officers maintain them in Admin Panel → Places.
 *
 *   GET    /api/places/points?bbox=w,s,e,n&group=stay  the places in an area (compact)
 *   GET    /api/places/:id                             one place
 *   GET    /api/places                                 search and list (staff)
 *   POST   /api/places · PUT /api/places/:id           add or change a place (places.edit)
 *   DELETE /api/places/:id                             remove a place (content.delete)
 */
import { Router } from 'express';
import { PH_BOUNDS, PLACE_GROUP_KINDS, PLACE_KIND_LABELS, PLACE_KINDS, type PlaceKind } from '../../../shared/constants.js';
import { idParam, placeInputSchema, placeListQuerySchema, placePointsQuerySchema } from '../../../shared/schemas.js';
import type { PlaceDTO, PlaceList, PlacePoint, PlacePointsResponse } from '../../../shared/types.js';
import { maybeOne, one, query, tx, type Db } from '../db/pool.js';
import { audit } from '../services/audit.js';
import { PLACE_COLUMNS } from '../services/places.js';
import { notFound, requirePermission } from '../utils/http.js';
import { likePattern, Params } from '../utils/sql.js';

export const placesRouter = Router();

/** More places than this in view: counts on a grid instead. */
const POINT_LIMIT = 4000;
/** Grid cells across the longer side of the view. */
const GRID = 40;
const KIND_INDEX = new Map(PLACE_KINDS.map((k, i) => [k, i]));

placesRouter.get('/points', async (req, res) => {
  const q = placePointsQuerySchema.parse(req.query);
  const [w, s, e, n] = q.bbox ?? [PH_BOUNDS.minLng, PH_BOUNDS.minLat, PH_BOUNDS.maxLng, PH_BOUNDS.maxLat];
  const kinds = q.kind ?? (q.group ? [...PLACE_GROUP_KINDS[q.group]] : undefined);
  const p = new Params();
  const where = [`point(p.longitude, p.latitude) <@ box(point(${p.add(w)}, ${p.add(s)}), point(${p.add(e)}, ${p.add(n)}))`];
  if (kinds) where.push(`p.kind = ANY(${p.add(kinds)}::text[])`);
  const total = (await one<{ n: number }>(`SELECT count(*)::int AS n FROM places p WHERE ${where.join(' AND ')}`, p.values)).n;
  let body: PlacePointsResponse;
  if (total <= POINT_LIMIT) {
    const rows = await query<{ id: number; lat: number; lng: number; kind: PlaceKind; name: string }>(
      `SELECT p.id, round(p.latitude::numeric, 5)::float8 AS lat, round(p.longitude::numeric, 5)::float8 AS lng, p.kind, p.name
         FROM places p WHERE ${where.join(' AND ')}`,
      p.values,
    );
    body = { points: rows.map((r): PlacePoint => [r.id, r.lat, r.lng, KIND_INDEX.get(r.kind) ?? 0, r.name]), total, cells: null };
  } else {
    const size = Math.max(e - w, n - s) / GRID;
    const cells = await query<{ lat: number; lng: number; n: number }>(
      `SELECT round(avg(p.latitude)::numeric, 4)::float8 AS lat, round(avg(p.longitude)::numeric, 4)::float8 AS lng, count(*)::int AS n
         FROM places p WHERE ${where.join(' AND ')}
        GROUP BY floor((p.longitude - ${p.add(w)}) / ${p.add(size)}), floor((p.latitude - ${p.add(s)}) / ${p.add(size)})`,
      p.values,
    );
    body = { points: [], total, cells: cells.map((c) => [c.lat, c.lng, c.n]) };
  }
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json(body);
});

async function loadPlace(id: number, db?: Db): Promise<PlaceDTO> {
  const row = await maybeOne<PlaceDTO>(`SELECT ${PLACE_COLUMNS} FROM places p WHERE p.id = $1`, [id], db);
  if (!row) throw notFound('Place');
  return row;
}

placesRouter.get('/', requirePermission('places.edit'), async (req, res) => {
  const q = placeListQuerySchema.parse(req.query);
  const p = new Params();
  const where: string[] = [];
  if (q.q) {
    const like = p.add(likePattern(q.q));
    where.push(`(p.name ILIKE ${like} OR p.municipality ILIKE ${like} OR p.address ILIKE ${like})`);
  }
  if (q.province) where.push(`p.province = ${p.add(q.province)}`);
  const filtered = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // Counts per kind for the filter (before the kind filter itself).
  const counts = await query<{ kind: PlaceKind; n: number }>(`SELECT p.kind, count(*)::int AS n FROM places p ${filtered} GROUP BY p.kind`, p.values);
  if (q.kind?.length) where.push(`p.kind = ANY(${p.add(q.kind)}::text[])`);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // Names are sorted without leading quotes and symbols ("Primero", not '"Primero"' first), the order of the
  // places_sort_name index, so a page comes off the index.
  const items = await query<PlaceDTO>(
    `SELECT ${PLACE_COLUMNS} FROM places p ${whereSql}
      ORDER BY lower(regexp_replace(p.name, '^[^[:alnum:]]+', '')), p.id LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
    p.values,
  );
  // The counts per kind cover the same filter, so they add up to the total.
  const total = counts.reduce((sum, c) => (q.kind?.length && !q.kind.includes(c.kind) ? sum : sum + c.n), 0);
  const body: PlaceList = {
    items,
    total,
    page: q.page,
    pageSize: q.pageSize,
    counts: Object.fromEntries(counts.map((c) => [c.kind, c.n])),
  };
  res.setHeader('Cache-Control', 'no-cache');
  res.json(body);
});

placesRouter.get('/:id', async (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({ place: await loadPlace(idParam.parse(req.params.id)) });
});

const VALUES = (input: ReturnType<typeof placeInputSchema.parse>) => [
  input.name,
  input.kind,
  input.latitude,
  input.longitude,
  input.province,
  input.municipality,
  input.address,
  input.openingHours,
  input.rooms,
  input.beds,
  input.phone,
  input.website,
];

placesRouter.post('/', requirePermission('places.edit'), async (req, res) => {
  const input = placeInputSchema.parse(req.body);
  const place = await tx(async (client) => {
    const row = await one<{ id: number }>(
      `INSERT INTO places (name, kind, latitude, longitude, province, municipality, address, opening_hours, rooms, beds, phone, website)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      VALUES(input),
      client,
    );
    await audit(client, req, {
      action: 'places.create',
      entity: 'places',
      entityId: row.id,
      summary: `Added ${PLACE_KIND_LABELS[input.kind].toLowerCase()} "${input.name}"`,
    });
    return loadPlace(row.id, client);
  });
  res.status(201).json({ place });
});

placesRouter.put('/:id', requirePermission('places.edit'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const input = placeInputSchema.parse(req.body);
  const place = await tx(async (client) => {
    await loadPlace(id, client);
    await query(
      `UPDATE places SET name = $2, kind = $3, latitude = $4, longitude = $5, province = $6, municipality = $7, address = $8,
              opening_hours = $9, rooms = $10, beds = $11, phone = $12, website = $13
        WHERE id = $1`,
      [id, ...VALUES(input)],
      client,
    );
    await audit(client, req, {
      action: 'places.update',
      entity: 'places',
      entityId: id,
      summary: `Updated ${PLACE_KIND_LABELS[input.kind].toLowerCase()} "${input.name}"`,
    });
    return loadPlace(id, client);
  });
  res.json({ place });
});

placesRouter.delete('/:id', requirePermission('content.delete'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  await tx(async (client) => {
    const place = await loadPlace(id, client);
    await query('DELETE FROM places WHERE id = $1', [id], client);
    await audit(client, req, {
      action: 'places.delete',
      entity: 'places',
      entityId: id,
      summary: `Deleted ${PLACE_KIND_LABELS[place.kind].toLowerCase()} "${place.name}"`,
    });
  });
  res.status(204).end();
});
