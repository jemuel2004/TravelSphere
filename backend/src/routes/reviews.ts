/** Review moderation (Admin Panel → Reviews): every review, hidden ones included; hide or restore. */
import { Router } from 'express';
import { idParam, reviewListQuerySchema, reviewModerationSchema } from '../../../shared/schemas.js';
import type { DestinationRef, Paginated, ReviewDTO } from '../../../shared/types.js';
import { maybeOne, one, query, tx } from '../db/pool.js';
import { audit, notify } from '../services/audit.js';
import { REVIEW_COLUMNS, REVIEW_FROM, toReview, type ReviewRow } from '../services/content-sql.js';
import { DESTINATION_REF_JSON } from '../services/destinations.js';
import { currentUser, notFound, requirePermission } from '../utils/http.js';
import { Params, likePattern } from '../utils/sql.js';

export const reviewsRouter = Router();
reviewsRouter.use(requirePermission('reviews.moderate'));

type ModeratedReview = ReviewDTO & { destination: DestinationRef };

reviewsRouter.get('/', async (req, res) => {
  const user = currentUser(req);
  const q = reviewListQuerySchema.parse(req.query);
  const p = new Params();
  const where = ['true'];
  if (q.hidden !== undefined) where.push(`r.is_hidden = ${p.add(q.hidden)}`);
  if (q.destinationId) where.push(`r.destination_id = ${p.add(q.destinationId)}`);
  if (q.q) {
    const like = p.add(likePattern(q.q));
    where.push(`(r.body ILIKE ${like} OR d.name ILIKE ${like} OR ru.full_name ILIKE ${like})`);
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const whereValues = [...p.values];
  const from = `${REVIEW_FROM} JOIN destinations d ON d.id = r.destination_id`;
  const [total, rows] = await Promise.all([
    one<{ n: number }>(`SELECT count(*)::int AS n FROM ${from} ${whereSql}`, whereValues),
    query<ReviewRow & { destination: DestinationRef }>(
      `SELECT ${REVIEW_COLUMNS(user.id)}, ${DESTINATION_REF_JSON('d')} AS destination FROM ${from} ${whereSql}
        ORDER BY r.created_at DESC, r.id DESC LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
      p.values,
    ),
  ]);
  const body: Paginated<ModeratedReview> = {
    items: rows.map(({ destination, ...r }) => ({ ...(toReview(r, true)), destination })),
    total: total.n,
    page: q.page,
    pageSize: q.pageSize,
  };
  res.setHeader('Cache-Control', 'no-store');
  res.json(body);
});

reviewsRouter.patch('/:id/visibility', async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const { hidden } = reviewModerationSchema.parse(req.body);
  await tx(async (client) => {
    const review = await maybeOne<{ userId: number; isHidden: boolean; destination: string; slug: string }>(
      `SELECT r.user_id AS "userId", r.is_hidden AS "isHidden", d.name AS destination, d.slug
         FROM reviews r JOIN destinations d ON d.id = r.destination_id WHERE r.id = $1 FOR UPDATE OF r`,
      [id],
      client,
    );
    if (!review) throw notFound('Review');
    if (review.isHidden === hidden) return;
    await query(
      `UPDATE reviews SET is_hidden = $2, hidden_by = CASE WHEN $2 THEN $3::int END, hidden_at = CASE WHEN $2 THEN now() END WHERE id = $1`,
      [id, hidden, user.id],
      client,
    );
    await audit(client, req, {
      action: hidden ? 'reviews.hide' : 'reviews.restore',
      entity: 'reviews',
      entityId: id,
      summary: `${hidden ? 'Hid' : 'Restored'} a review of "${review.destination}"`,
    });
    await notify(
      client,
      [review.userId],
      hidden
        ? {
            kind: 'review.hidden',
            title: `Your review of ${review.destination} was hidden`,
            body: 'A moderator hid it because it did not follow the community guidelines. You can edit it and ask for it to be restored.',
            link: `/destinations/${review.slug}`,
          }
        : { kind: 'review.restored', title: `Your review of ${review.destination} is visible again`, link: `/destinations/${review.slug}` },
      user.id,
    );
  });
  res.json({ id, hidden });
});
