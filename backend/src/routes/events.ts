/** Festivals and events: the calendar on the public site, the event page, and their management. */
import { Router } from 'express';
import { z } from 'zod';
import { PROVINCE_REGION, type PublishStatus } from '../../../shared/constants.js';
import { canPublish } from '../../../shared/permissions.js';
import { eventInputSchema, eventListQuerySchema, idParam } from '../../../shared/schemas.js';
import type { EventDetail, EventSummary, Paginated } from '../../../shared/types.js';
import { maybeOne, one, query, tx, type Db } from '../db/pool.js';
import { audit } from '../services/audit.js';
import { EVENT_FROM, EVENT_SUMMARY_COLUMNS } from '../services/content-sql.js';
import { assertEditable, canView, statusFilter, statusHandler } from '../services/publishing.js';
import { uniqueSlug } from '../services/slugs.js';
import { badRequest, currentUser, forbidden, notFound, requirePermission } from '../utils/http.js';
import { Params, likePattern } from '../utils/sql.js';

export const eventsRouter = Router();

const DETAIL_COLUMNS = `${EVENT_SUMMARY_COLUMNS}, e.description, e.website, e.updated_at AS "updatedAt",
  CASE WHEN cu.id IS NULL THEN NULL ELSE json_build_object('id', cu.id, 'fullName', cu.full_name) END AS "createdBy"`;
const DETAIL_FROM = `${EVENT_FROM} LEFT JOIN users cu ON cu.id = e.created_by`;

eventsRouter.get('/', async (req, res) => {
  const q = eventListQuerySchema.parse(req.query);
  const p = new Params();
  const where: string[] = [statusFilter('e.status', 'events', req.user, q.status, p)];
  if (q.category) where.push(`e.category = ${p.add(q.category)}`);
  if (q.region) where.push(`e.region_code = ${p.add(q.region)}`);
  // Events running at any time during the month (any year – most festivals return every year on similar dates).
  if (q.month) where.push(`${p.add(q.month)}::int IN (extract(month FROM e.starts_on), extract(month FROM e.ends_on))`);
  if (q.upcoming) where.push('e.ends_on >= current_date');
  if (q.from) where.push(`e.ends_on >= ${p.add(q.from)}::date`);
  if (q.to) where.push(`e.starts_on <= ${p.add(q.to)}::date`);
  if (q.q) {
    const like = p.add(likePattern(q.q));
    where.push(`(e.title ILIKE ${like} OR e.location_name ILIKE ${like} OR e.province ILIKE ${like} OR e.summary ILIKE ${like})`);
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const whereValues = [...p.values];
  const [total, items] = await Promise.all([
    one<{ n: number }>(`SELECT count(*)::int AS n FROM events e ${whereSql}`, whereValues),
    query<EventSummary>(
      `SELECT ${EVENT_SUMMARY_COLUMNS} FROM ${EVENT_FROM} ${whereSql}
        ORDER BY ${q.upcoming ? 'e.starts_on, e.id' : '(e.ends_on >= current_date) DESC, abs(e.starts_on - current_date), e.id'}
        LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
      p.values,
    ),
  ]);
  const body: Paginated<EventSummary> = { items, total: total.n, page: q.page, pageSize: q.pageSize };
  res.json(body);
});

eventsRouter.get('/:ref', async (req, res) => {
  const ref = z.string().max(160).parse(req.params.ref);
  const event = await maybeOne<EventDetail>(`SELECT ${DETAIL_COLUMNS} FROM ${DETAIL_FROM} WHERE ${/^\d+$/.test(ref) ? 'e.id = $1' : 'e.slug = $1'}`, [
    /^\d+$/.test(ref) ? Number(ref) : ref,
  ]);
  if (!event || !canView(event.status, 'events', req.user)) throw notFound('Event');
  res.json({ event });
});

async function assertDestination(db: Db, id: number | null): Promise<void> {
  if (id === null) return;
  const ok = await maybeOne('SELECT 1 FROM destinations WHERE id = $1', [id], db);
  if (!ok) throw badRequest('The related destination does not exist.', { destinationId: ['Choose a destination from the list'] });
}

const loadEvent = (id: number) => one<EventDetail>(`SELECT ${DETAIL_COLUMNS} FROM ${DETAIL_FROM} WHERE e.id = $1`, [id]);

eventsRouter.post('/', requirePermission('events.edit'), async (req, res) => {
  const user = currentUser(req);
  const input = eventInputSchema.parse(req.body);
  const id = await tx(async (client) => {
    await assertDestination(client, input.destinationId);
    const year = input.startsOn.slice(0, 4);
    const slug = await uniqueSlug(client, 'events', [`${input.title} ${year}`, `${input.title} ${input.province} ${year}`]);
    const row = await one<{ id: number }>(
      `INSERT INTO events (slug, title, category, summary, description, starts_on, ends_on, location_name, province, region_code,
                           latitude, longitude, destination_id, website, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [
        slug,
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
        input.website,
        user.id,
      ],
      client,
    );
    await audit(client, req, { action: 'events.create', entity: 'events', entityId: row.id, summary: `Created draft event "${input.title}"` });
    return row.id;
  });
  res.status(201).json({ event: await loadEvent(id) });
});

eventsRouter.put('/:id', requirePermission('events.edit'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = eventInputSchema.parse(req.body);
  await tx(async (client) => {
    const current = await maybeOne<{ status: PublishStatus }>('SELECT status FROM events WHERE id = $1 FOR UPDATE', [id], client);
    if (!current) throw notFound('Event');
    assertEditable(current.status, user);
    await assertDestination(client, input.destinationId);
    await query(
      `UPDATE events SET title = $2, category = $3, summary = $4, description = $5, starts_on = $6, ends_on = $7,
              location_name = $8, province = $9, region_code = $10, latitude = $11, longitude = $12, destination_id = $13,
              website = $14
        WHERE id = $1`,
      [
        id,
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
        input.website,
      ],
      client,
    );
    await audit(client, req, { action: 'events.update', entity: 'events', entityId: id, summary: `Updated event "${input.title}"` });
  });
  res.json({ event: await loadEvent(id) });
});

eventsRouter.patch('/:id/status', statusHandler('events'));

eventsRouter.delete('/:id', requirePermission('events.edit'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  await tx(async (client) => {
    const current = await maybeOne<{ title: string; status: PublishStatus }>('SELECT title, status FROM events WHERE id = $1 FOR UPDATE', [id], client);
    if (!current) throw notFound('Event');
    if (current.status === 'published' && !canPublish(user.role)) {
      throw forbidden('Only an administrator can delete a published event. Ask one to unpublish it first.');
    }
    await query('DELETE FROM events WHERE id = $1', [id], client);
    await audit(client, req, { action: 'events.delete', entity: 'events', entityId: id, summary: `Deleted event "${current.title}"` });
  });
  res.status(204).end();
});
