/**
 * Facilities – airports, seaports, bus terminals, hospitals, police stations and tourist centres. The public map shows
 * them as an overlay; accessibility scores are measured against them, so every change recomputes the scores.
 */
import { Router } from 'express';
import { FACILITY_KIND_LABELS, FACILITY_KINDS, type FacilityKind } from '../../../shared/constants.js';
import { can } from '../../../shared/permissions.js';
import { facilityInputSchema, facilityListQuerySchema, facilityPointsQuerySchema, idParam } from '../../../shared/schemas.js';
import type { FacilityDTO, FacilityList, FacilityPoint } from '../../../shared/types.js';
import { maybeOne, one, query, tx, type Db } from '../db/pool.js';
import { recomputeAccess } from '../services/access.js';
import { audit } from '../services/audit.js';
import { currentUser, notFound, requirePermission } from '../utils/http.js';
import { Params, likePattern } from '../utils/sql.js';

export const facilitiesRouter = Router();

const COLUMNS = `f.id, f.name, f.kind, f.code, f.latitude, f.longitude, f.province, f.municipality, f.notes,
  f.is_active AS "isActive", f.updated_at AS "updatedAt"`;
/** Kinds that the accessibility index uses – changing one of these recomputes every destination. */
const NETWORK_KINDS = new Set<FacilityKind>(['airport', 'seaport', 'terminal', 'hospital']);
const KIND_INDEX = new Map(FACILITY_KINDS.map((k, i) => [k, i]));

/** Active facilities, compact – for the map and the trip planner. */
facilitiesRouter.get('/points', async (req, res) => {
  const q = facilityPointsQuerySchema.parse(req.query);
  const p = new Params();
  const kinds = q.kind?.length ? `AND f.kind = ANY(${p.add(q.kind)}::text[])` : '';
  const rows = await query<{ id: number; lat: number; lng: number; kind: FacilityKind; name: string; code: string | null }>(
    `SELECT f.id, round(f.latitude::numeric, 5)::float8 AS lat, round(f.longitude::numeric, 5)::float8 AS lng, f.kind, f.name, f.code
       FROM facilities f WHERE f.is_active ${kinds} ORDER BY f.kind, f.name`,
    p.values,
  );
  const items = rows.map((r): FacilityPoint => [r.id, r.lat, r.lng, KIND_INDEX.get(r.kind) ?? 0, r.name, r.code]);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({ items });
});

facilitiesRouter.get('/', async (req, res) => {
  const q = facilityListQuerySchema.parse(req.query);
  const p = new Params();
  const where: string[] = [];
  // Inactive facilities are only listed for the staff who maintain them.
  if (!can(req.user?.role, 'facilities.edit')) where.push('f.is_active');
  else if (q.active !== undefined) where.push(`f.is_active = ${p.add(q.active)}`);
  if (q.q) {
    const like = p.add(likePattern(q.q));
    where.push(`(f.name ILIKE ${like} OR f.code ILIKE ${like} OR f.municipality ILIKE ${like} OR f.province ILIKE ${like})`);
  }
  if (q.province) where.push(`f.province = ${p.add(q.province)}`);
  // Counts per kind for the filter (before the kind filter itself).
  const counts = await query<{ kind: FacilityKind; n: number }>(
    `SELECT f.kind, count(*)::int AS n FROM facilities f ${where.length ? `WHERE ${where.join(' AND ')}` : ''} GROUP BY f.kind`,
    p.values,
  );
  if (q.kind?.length) where.push(`f.kind = ANY(${p.add(q.kind)}::text[])`);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const whereValues = [...p.values];
  const rows = await query<FacilityDTO & { total: number }>(
    `SELECT ${COLUMNS}, count(*) OVER ()::int AS total FROM facilities f ${whereSql}
      ORDER BY f.kind, lower(f.name), f.id LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
    p.values,
  );
  const total = rows[0]?.total ?? (await one<{ n: number }>(`SELECT count(*)::int AS n FROM facilities f ${whereSql}`, whereValues)).n;
  const body: FacilityList = {
    items: rows.map(({ total: _t, ...r }) => r),
    total,
    page: q.page,
    pageSize: q.pageSize,
    counts: Object.fromEntries(counts.map((c) => [c.kind, c.n])),
  };
  res.setHeader('Cache-Control', 'no-cache');
  res.json(body);
});

async function loadFacility(id: number, db: Db): Promise<FacilityDTO> {
  const row = await maybeOne<FacilityDTO>(`SELECT ${COLUMNS} FROM facilities f WHERE f.id = $1`, [id], db);
  if (!row) throw notFound('Facility');
  return row;
}

facilitiesRouter.post('/', requirePermission('facilities.edit'), async (req, res) => {
  const user = currentUser(req);
  const input = facilityInputSchema.parse(req.body);
  const facility = await tx(async (client) => {
    const row = await one<{ id: number }>(
      `INSERT INTO facilities (name, kind, code, latitude, longitude, province, municipality, notes, is_active, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [input.name, input.kind, input.code, input.latitude, input.longitude, input.province, input.municipality, input.notes, input.isActive, user.id],
      client,
    );
    const rescored = NETWORK_KINDS.has(input.kind) && input.isActive ? await recomputeAccess(client) : 0;
    await audit(client, req, {
      action: 'facilities.create',
      entity: 'facilities',
      entityId: row.id,
      summary: `Added ${FACILITY_KIND_LABELS[input.kind].toLowerCase()} "${input.name}"`,
      meta: { rescored },
    });
    return loadFacility(row.id, client);
  });
  res.status(201).json({ facility });
});

facilitiesRouter.put('/:id', requirePermission('facilities.edit'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const input = facilityInputSchema.parse(req.body);
  const facility = await tx(async (client) => {
    const before = await loadFacility(id, client);
    await query(
      `UPDATE facilities SET name = $2, kind = $3, code = $4, latitude = $5, longitude = $6, province = $7, municipality = $8,
              notes = $9, is_active = $10
        WHERE id = $1`,
      [id, input.name, input.kind, input.code, input.latitude, input.longitude, input.province, input.municipality, input.notes, input.isActive],
      client,
    );
    const affectsScores =
      (NETWORK_KINDS.has(before.kind) || NETWORK_KINDS.has(input.kind)) &&
      (before.kind !== input.kind || before.isActive !== input.isActive || before.latitude !== input.latitude || before.longitude !== input.longitude);
    const rescored = affectsScores ? await recomputeAccess(client) : 0;
    await audit(client, req, {
      action: 'facilities.update',
      entity: 'facilities',
      entityId: id,
      summary: `Updated ${FACILITY_KIND_LABELS[input.kind].toLowerCase()} "${input.name}"${before.isActive !== input.isActive ? (input.isActive ? ' (reactivated)' : ' (deactivated)') : ''}`,
      meta: { rescored },
    });
    return loadFacility(id, client);
  });
  res.json({ facility });
});

/** Deleting also removes the facility from trip plans – deactivating is usually the better choice. */
facilitiesRouter.delete('/:id', requirePermission('content.delete'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  await tx(async (client) => {
    const f = await loadFacility(id, client);
    await query('DELETE FROM facilities WHERE id = $1', [id], client);
    const rescored = NETWORK_KINDS.has(f.kind) && f.isActive ? await recomputeAccess(client) : 0;
    await audit(client, req, {
      action: 'facilities.delete',
      entity: 'facilities',
      entityId: id,
      summary: `Deleted ${FACILITY_KIND_LABELS[f.kind].toLowerCase()} "${f.name}"`,
      meta: { rescored },
    });
  });
  res.status(204).end();
});
