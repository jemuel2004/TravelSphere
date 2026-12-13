/**
 * Trip plans: an ordered list of stops (destinations, and airports or ports as start, end or transfer points) spread
 * over days. Plans are private; the owner may share a read-only link.
 */
import { Router } from 'express';
import { MAX_TRIP_STOPS } from '../../../shared/constants.js';
import { idParam, tripAddStopSchema, tripInputSchema, tripStopsSchema, tripUpdateSchema } from '../../../shared/schemas.js';
import type { TripDetail, TripStopDTO, TripSummary } from '../../../shared/types.js';
import { z } from 'zod';
import { maybeOne, one, query, tx, type Db } from '../db/pool.js';
import { audit } from '../services/audit.js';
import { badRequest, conflict, currentUser, notFound, requirePermission } from '../utils/http.js';

export const tripsRouter = Router();

const SUMMARY_COLUMNS = `t.id, t.name, t.start_date AS "startDate", t.travel_mode AS "travelMode", t.is_public AS "isPublic",
  (SELECT count(*)::int FROM trip_stops s WHERE s.trip_id = t.id) AS "stopCount",
  coalesce((SELECT max(s.day)::int FROM trip_stops s WHERE s.trip_id = t.id), 1) AS days,
  coalesce((SELECT array_agg(coalesce(d.name, f.name) ORDER BY s.position)
              FROM (SELECT * FROM trip_stops WHERE trip_id = t.id ORDER BY position LIMIT 4) s
              LEFT JOIN destinations d ON d.id = s.destination_id
              LEFT JOIN facilities f ON f.id = s.facility_id), '{}') AS preview,
  t.updated_at AS "updatedAt"`;

const STOP_SQL = `
  SELECT s.id, s.position, s.day, s.note,
         CASE WHEN d.id IS NULL THEN NULL ELSE json_build_object(
           'id', d.id, 'slug', d.slug, 'name', d.name, 'category', d.category, 'province', d.province,
           'municipality', d.municipality, 'latitude', d.latitude, 'longitude', d.longitude,
           'access', json_build_object('score', d.access_score, 'grade', d.access_grade, 'provisional', d.access_provisional),
           'bestMonths', d.best_months,
           'closedMonths', coalesce((SELECT a.closed_months FROM accessibility_assessments a WHERE a.destination_id = d.id
                                      ORDER BY a.assessed_on DESC, a.id DESC LIMIT 1), '{}'),
           'isPublished', d.status = 'published') END AS destination,
         CASE WHEN f.id IS NULL THEN NULL ELSE json_build_object(
           'id', f.id, 'name', f.name, 'kind', f.kind, 'code', f.code, 'latitude', f.latitude, 'longitude', f.longitude) END AS facility
    FROM trip_stops s
    LEFT JOIN destinations d ON d.id = s.destination_id
    LEFT JOIN facilities f ON f.id = s.facility_id
   WHERE s.trip_id = $1
   ORDER BY s.position`;

async function tripDetail(id: number, viewerId: number | null, db?: Db): Promise<TripDetail> {
  const row = await maybeOne<Omit<TripDetail, 'stops' | 'isOwner'> & { ownerId: number }>(
    `SELECT ${SUMMARY_COLUMNS}, t.notes, json_build_object('id', u.id, 'fullName', u.full_name) AS owner, t.user_id AS "ownerId"
       FROM trips t JOIN users u ON u.id = t.user_id WHERE t.id = $1`,
    [id],
    db,
  );
  if (!row) throw notFound('Trip');
  const { ownerId, ...trip } = row;
  const stops = await query<TripStopDTO>(STOP_SQL, [id], db);
  return { ...trip, stops, isOwner: ownerId === viewerId };
}

/** A trip of the signed-in person (others' trips are "not found", not "forbidden"). */
async function ownTrip(id: number, userId: number, db?: Db): Promise<{ id: number; name: string }> {
  const row = await maybeOne<{ id: number; name: string }>('SELECT id, name FROM trips WHERE id = $1 AND user_id = $2', [id, userId], db);
  if (!row) throw notFound('Trip');
  return row;
}

/** A shared trip, read-only – anyone with the link. */
tripsRouter.get('/shared/:shareId', async (req, res) => {
  const shareId = z.uuid().parse(req.params.shareId);
  const row = await maybeOne<{ id: number }>('SELECT id FROM trips WHERE share_id = $1 AND is_public', [shareId]);
  if (!row) throw notFound('Shared trip');
  const trip = await tripDetail(row.id, req.user?.id ?? null);
  // On a shared link the owner's name is shortened to their first name, and the trip notes (bookings, who is
  // coming …) stay private – the notes on stops are part of the itinerary and are shown.
  res.setHeader('Cache-Control', 'no-cache');
  res.json({ trip: { ...trip, notes: null, owner: { id: trip.owner.id, fullName: trip.owner.fullName.split(/\s+/)[0] ?? 'Traveler' } } });
});

tripsRouter.use(requirePermission('trips.plan'));

tripsRouter.get('/', async (req, res) => {
  const user = currentUser(req);
  const items = await query<TripSummary>(`SELECT ${SUMMARY_COLUMNS} FROM trips t WHERE t.user_id = $1 ORDER BY t.updated_at DESC`, [user.id]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items });
});

tripsRouter.post('/', async (req, res) => {
  const user = currentUser(req);
  const input = tripInputSchema.parse(req.body);
  const count = await one<{ n: number }>('SELECT count(*)::int AS n FROM trips WHERE user_id = $1', [user.id]);
  if (count.n >= 100) throw conflict('You have 100 trips – delete an old one first.');
  const id = await tx(async (client) => {
    const row = await one<{ id: number }>(
      `INSERT INTO trips (user_id, name, notes, start_date, travel_mode, is_public) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [user.id, input.name, input.notes, input.startDate, input.travelMode, input.isPublic],
      client,
    );
    // An optional first stop, e.g. "Plan a trip" from a destination page.
    const first = z.object({ destinationId: z.number().int().positive().optional() }).parse(req.body).destinationId;
    if (first) {
      const ok = await maybeOne('SELECT 1 FROM destinations WHERE id = $1 AND status = $2', [first, 'published'], client);
      if (!ok) throw badRequest('That destination is not available.');
      await query('INSERT INTO trip_stops (trip_id, position, day, destination_id) VALUES ($1, 0, 1, $2)', [row.id, first], client);
    }
    return row.id;
  });
  res.status(201).json({ trip: await tripDetail(id, user.id) });
});

tripsRouter.get('/:id', async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  await ownTrip(id, user.id);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ trip: await tripDetail(id, user.id) });
});

tripsRouter.patch('/:id', async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = tripUpdateSchema.parse(req.body);
  await ownTrip(id, user.id);
  await query(
    `UPDATE trips SET name = coalesce($2, name), notes = CASE WHEN $3 THEN $4 ELSE notes END,
            start_date = CASE WHEN $5 THEN $6::date ELSE start_date END, travel_mode = coalesce($7, travel_mode),
            is_public = coalesce($8, is_public)
      WHERE id = $1`,
    [
      id,
      input.name ?? null,
      input.notes !== undefined,
      input.notes ?? null,
      input.startDate !== undefined,
      input.startDate ?? null,
      input.travelMode ?? null,
      input.isPublic ?? null,
    ],
  );
  res.json({ trip: await tripDetail(id, user.id) });
});

/** Replaces the whole list of stops (the planner saves after every reorder, optimisation or day change). */
tripsRouter.put('/:id/stops', async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const { stops } = tripStopsSchema.parse(req.body);
  await tx(async (client) => {
    await ownTrip(id, user.id, client);
    const destinationIds = stops.flatMap((s) => (s.destinationId ? [s.destinationId] : []));
    const facilityIds = stops.flatMap((s) => (s.facilityId ? [s.facilityId] : []));
    // New stops must be published destinations and active facilities; places already in the plan may stay.
    const allowedD = await query<{ id: number }>(
      `SELECT id FROM destinations WHERE id = ANY($1::int[])
          AND (status = 'published' OR id IN (SELECT destination_id FROM trip_stops WHERE trip_id = $2 AND destination_id IS NOT NULL))`,
      [destinationIds, id],
      client,
    );
    const allowedF = await query<{ id: number }>(
      `SELECT id FROM facilities WHERE id = ANY($1::int[])
          AND (is_active OR id IN (SELECT facility_id FROM trip_stops WHERE trip_id = $2 AND facility_id IS NOT NULL))`,
      [facilityIds, id],
      client,
    );
    const okD = new Set(allowedD.map((r) => r.id));
    const okF = new Set(allowedF.map((r) => r.id));
    if (destinationIds.some((d) => !okD.has(d)) || facilityIds.some((f) => !okF.has(f))) {
      throw badRequest('Some stops are no longer available. Reload the trip and try again.');
    }
    await query('DELETE FROM trip_stops WHERE trip_id = $1', [id], client);
    if (stops.length) {
      await query(
        `INSERT INTO trip_stops (trip_id, position, day, destination_id, facility_id, note)
         SELECT $1, s.position, s.day, s.destination_id, s.facility_id, s.note
           FROM jsonb_to_recordset($2::jsonb) AS s(position int, day int, destination_id int, facility_id int, note text)`,
        [
          id,
          JSON.stringify(stops.map((s, position) => ({ position, day: s.day, destination_id: s.destinationId, facility_id: s.facilityId, note: s.note }))),
        ],
        client,
      );
    }
    await query('UPDATE trips SET updated_at = now() WHERE id = $1', [id], client);
  });
  res.json({ trip: await tripDetail(id, user.id) });
});

/** Adds a destination at the end of the plan, on its last day ("Add to trip" on a destination page). */
tripsRouter.post('/:id/stops', async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const { destinationId } = tripAddStopSchema.parse(req.body);
  await tx(async (client) => {
    await ownTrip(id, user.id, client);
    const ok = await maybeOne('SELECT 1 FROM destinations WHERE id = $1 AND status = $2', [destinationId, 'published'], client);
    if (!ok) throw badRequest('That destination is not available.');
    const state = await one<{ n: number; last: number; day: number; has: boolean }>(
      `SELECT count(*)::int AS n, coalesce(max(position), -1)::int AS last, coalesce(max(day), 1)::int AS day,
              bool_or(destination_id = $2) IS TRUE AS has
         FROM trip_stops WHERE trip_id = $1`,
      [id, destinationId],
      client,
    );
    if (state.has) throw conflict('This destination is already in the trip.');
    if (state.n >= MAX_TRIP_STOPS) throw conflict(`A trip can have at most ${MAX_TRIP_STOPS} stops.`);
    await query('INSERT INTO trip_stops (trip_id, position, day, destination_id) VALUES ($1, $2, $3, $4)', [id, state.last + 1, state.day, destinationId], client);
    await query('UPDATE trips SET updated_at = now() WHERE id = $1', [id], client);
  });
  res.status(201).json({ trip: await tripDetail(id, user.id) });
});

tripsRouter.delete('/:id', async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const trip = await ownTrip(id, user.id);
  await tx(async (client) => {
    await query('DELETE FROM trips WHERE id = $1', [id], client);
    await audit(client, req, { action: 'trips.delete', entity: 'trips', entityId: id, summary: `Deleted trip "${trip.name}"` });
  });
  res.status(204).end();
});

/** The share link of a public trip (its id is unguessable); null while the trip is private. */
tripsRouter.get('/:id/share', async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  await ownTrip(id, user.id);
  const row = await one<{ shareId: string; isPublic: boolean }>('SELECT share_id AS "shareId", is_public AS "isPublic" FROM trips WHERE id = $1', [id]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ shareId: row.isPublic ? row.shareId : null });
});
