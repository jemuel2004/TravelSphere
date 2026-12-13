/**
 * Suggestions from the community: missing places, corrections, closures, hazards and accessibility information.
 * Travellers send them; tourism officers and accessibility assessors review them and answer.
 */
import { Router } from 'express';
import { SUGGESTION_KIND_LABELS, SUGGESTION_STATUS_LABELS } from '../../../shared/constants.js';
import { idParam, suggestionInputSchema, suggestionListQuerySchema, suggestionReviewSchema } from '../../../shared/schemas.js';
import type { MySuggestion, Paginated, SuggestionDTO } from '../../../shared/types.js';
import { maybeOne, one, query, tx } from '../db/pool.js';
import { audit, notify } from '../services/audit.js';
import { DESTINATION_REF_JSON } from '../services/destinations.js';
import { conflict, currentUser, notFound, requirePermission } from '../utils/http.js';
import { Params } from '../utils/sql.js';

export const suggestionsRouter = Router();

const COLUMNS = `s.id, s.kind, s.status, s.title, s.details,
  CASE WHEN d.id IS NULL THEN NULL ELSE ${DESTINATION_REF_JSON('d')} END AS destination,
  s.latitude, s.longitude,
  CASE WHEN au.id IS NULL THEN NULL ELSE json_build_object('id', au.id, 'fullName', au.full_name) END AS author,
  s.response,
  CASE WHEN rv.id IS NULL THEN NULL ELSE json_build_object('id', rv.id, 'fullName', rv.full_name) END AS "reviewedBy",
  s.reviewed_at AS "reviewedAt", s.created_at AS "createdAt"`;
const FROM = `suggestions s
  LEFT JOIN destinations d ON d.id = s.destination_id
  LEFT JOIN users au ON au.id = s.user_id
  LEFT JOIN users rv ON rv.id = s.reviewed_by`;

suggestionsRouter.post('/', requirePermission('suggestions.submit'), async (req, res) => {
  const user = currentUser(req);
  const input = suggestionInputSchema.parse(req.body);
  const recent = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM suggestions WHERE user_id = $1 AND created_at > now() - interval '1 day'`,
    [user.id],
  );
  if (recent.n >= 20) throw conflict('You have sent 20 suggestions today – thank you! Please continue tomorrow.');
  const id = await tx(async (client) => {
    if (input.destinationId) {
      const d = await maybeOne(`SELECT 1 FROM destinations WHERE id = $1 AND status = 'published'`, [input.destinationId], client);
      if (!d) throw notFound('Destination');
    }
    const row = await one<{ id: number }>(
      `INSERT INTO suggestions (kind, title, details, destination_id, latitude, longitude, user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [input.kind, input.title, input.details, input.destinationId, input.latitude, input.longitude, user.id],
      client,
    );
    // Accessibility information goes to the assessors, everything else to the tourism officers (and administrators).
    const roles = input.kind === 'accessibility' ? ['assessor', 'admin'] : ['officer', 'admin'];
    const reviewers = await query<{ id: number }>(`SELECT id FROM users WHERE is_active AND role = ANY($1::text[])`, [roles], client);
    await notify(
      client,
      reviewers.map((r) => r.id),
      { kind: 'suggestion.new', title: `New suggestion: ${input.title}`, body: SUGGESTION_KIND_LABELS[input.kind], link: '/admin/suggestions' },
      user.id,
    );
    await audit(client, req, {
      action: 'suggestions.create',
      entity: 'suggestions',
      entityId: row.id,
      summary: `Suggested (${SUGGESTION_KIND_LABELS[input.kind].toLowerCase()}): ${input.title}`,
    });
    return row.id;
  });
  res.status(201).json({ suggestion: await one<SuggestionDTO>(`SELECT ${COLUMNS} FROM ${FROM} WHERE s.id = $1`, [id]) });
});

/** Your own suggestions. Staff names stay internal: the answer comes from "the tourism office". */
suggestionsRouter.get('/mine', requirePermission('suggestions.submit'), async (req, res) => {
  const user = currentUser(req);
  const rows = await query<SuggestionDTO & { destinationPublished: boolean | null }>(
    `SELECT ${COLUMNS}, d.status = 'published' AS "destinationPublished" FROM ${FROM}
      WHERE s.user_id = $1 ORDER BY s.created_at DESC LIMIT 100`,
    [user.id],
  );
  const items: MySuggestion[] = rows.map(({ destinationPublished, destination, ...s }) => ({
    ...s,
    destination: destination && { ...destination, isPublished: !!destinationPublished },
    reviewedBy: null,
  }));
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items });
});

suggestionsRouter.get('/', requirePermission('suggestions.review'), async (req, res) => {
  const q = suggestionListQuerySchema.parse(req.query);
  const p = new Params();
  const where = ['true'];
  if (q.status) where.push(`s.status = ${p.add(q.status)}`);
  if (q.kind) where.push(`s.kind = ${p.add(q.kind)}`);
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const whereValues = [...p.values];
  const [total, items, counts] = await Promise.all([
    one<{ n: number }>(`SELECT count(*)::int AS n FROM suggestions s ${whereSql}`, whereValues),
    query<SuggestionDTO>(
      `SELECT ${COLUMNS} FROM ${FROM} ${whereSql}
        ORDER BY (s.status = 'submitted') DESC, s.created_at DESC
        LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
      p.values,
    ),
    query<{ status: string; n: number }>('SELECT status, count(*)::int AS n FROM suggestions GROUP BY status'),
  ]);
  const body: Paginated<SuggestionDTO> & { counts: Record<string, number> } = {
    items,
    total: total.n,
    page: q.page,
    pageSize: q.pageSize,
    counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
  };
  res.setHeader('Cache-Control', 'no-store');
  res.json(body);
});

suggestionsRouter.patch('/:id', requirePermission('suggestions.review'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = suggestionReviewSchema.parse(req.body);
  await tx(async (client) => {
    const s = await maybeOne<{ title: string; userId: number | null; status: string }>(
      'SELECT title, user_id AS "userId", status FROM suggestions WHERE id = $1 FOR UPDATE',
      [id],
      client,
    );
    if (!s) throw notFound('Suggestion');
    await query(
      `UPDATE suggestions SET status = $2, response = $3, reviewed_by = $4, reviewed_at = now() WHERE id = $1`,
      [id, input.status, input.response, user.id],
      client,
    );
    await audit(client, req, {
      action: `suggestions.${input.status === 'accepted' ? 'accept' : 'reject'}`,
      entity: 'suggestions',
      entityId: id,
      summary: `${SUGGESTION_STATUS_LABELS[input.status]}: ${s.title}`,
    });
    await notify(
      client,
      [s.userId],
      {
        kind: `suggestion.${input.status}`,
        title: input.status === 'accepted' ? `Thank you – your suggestion was accepted: ${s.title}` : `Your suggestion was reviewed: ${s.title}`,
        body: input.response ?? (input.status === 'accepted' ? 'We will update TravelSphere with it.' : 'It was not taken up this time.'),
        link: '/account?tab=suggestions',
      },
      user.id,
    );
  });
  res.json({ suggestion: await one<SuggestionDTO>(`SELECT ${COLUMNS} FROM ${FROM} WHERE s.id = $1`, [id]) });
});
