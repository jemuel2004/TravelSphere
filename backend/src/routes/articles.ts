/** Travel guides, advisories and stories (Markdown), with an optional cover picture and a related destination. */
import { Router } from 'express';
import { z } from 'zod';
import type { PublishStatus } from '../../../shared/constants.js';
import { canPublish } from '../../../shared/permissions.js';
import { articleInputSchema, articleListQuerySchema, idParam } from '../../../shared/schemas.js';
import type { ArticleDetail, ArticleSummary, Paginated } from '../../../shared/types.js';
import { maybeOne, one, query, tx, type Db } from '../db/pool.js';
import { uploadLimiter } from '../middleware/rate-limit.js';
import { audit } from '../services/audit.js';
import { DESTINATION_REF_JSON } from '../services/destinations.js';
import { coverUpload, forUploads, formOrJson, removeStoredImages, withStoredImages, type StoredImage } from '../services/photos.js';
import { assertEditable, canView, statusFilter, statusHandler } from '../services/publishing.js';
import { uniqueSlug } from '../services/slugs.js';
import { badRequest, currentUser, forbidden, notFound, requirePermission } from '../utils/http.js';
import { Params, likePattern } from '../utils/sql.js';

export const articlesRouter = Router();

const ARTICLE_COLUMNS = `
  a.id, a.slug, a.title, a.summary, a.category, a.status, a.published_at AS "publishedAt",
  a.updated_at AS "updatedAt",
  CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'fullName', u.full_name) END AS author,
  greatest(1, ceil(coalesce(array_length(regexp_split_to_array(trim(a.body), '\\s+'), 1), 0) / 200.0))::int AS "readingMinutes",
  CASE WHEN a.cover_key IS NULL THEN NULL ELSE json_build_object(
    'url', '/uploads/' || a.cover_key, 'thumbUrl', '/uploads/' || a.cover_thumb_key, 'width', a.cover_width,
    'height', a.cover_height, 'alt', a.cover_alt, 'credit', a.cover_credit, 'sourceUrl', a.cover_source_url) END AS cover,
  CASE WHEN d.id IS NULL THEN NULL ELSE ${DESTINATION_REF_JSON('d')} END AS destination`;
const ARTICLE_FROM = `FROM articles a LEFT JOIN users u ON u.id = a.author_id
  LEFT JOIN destinations d ON d.id = a.destination_id AND d.status = 'published'`;

/** Saving an article takes JSON, or a form with the JSON in "data" and a new cover picture in "cover". */
const articleForm = [forUploads(uploadLimiter), coverUpload];
const coverFiles = (req: Express.Request) => (req.file ? [req.file] : []);

interface CoverFiles {
  fileKey: string;
  thumbKey: string;
  width: number;
  height: number;
}

/** The cover columns, in the order of the INSERT and UPDATE statements below. */
function coverValues(files: CoverFiles | null, input: { coverAlt: string | null; coverCredit: string | null; coverSourceUrl: string | null }) {
  // Details only describe a picture that exists (articles_cover_details_check).
  return files
    ? [files.fileKey, files.thumbKey, files.width, files.height, input.coverAlt, input.coverCredit, input.coverSourceUrl]
    : [null, null, null, null, null, null, null];
}
const fromImage = (image: StoredImage | undefined): CoverFiles | null =>
  image ? { fileKey: image.fileKey, thumbKey: image.thumbKey, width: image.width, height: image.height } : null;

async function assertDestination(db: Db, id: number | null): Promise<void> {
  if (id === null) return;
  const ok = await maybeOne('SELECT 1 FROM destinations WHERE id = $1', [id], db);
  if (!ok) throw badRequest('The related destination does not exist.', { destinationId: ['Choose a destination from the list'] });
}

/** Published guides for everyone; staff who edit articles may list drafts with `?status=`. */
articlesRouter.get('/', async (req, res) => {
  const q = articleListQuerySchema.parse(req.query);
  const p = new Params();
  const where: string[] = [statusFilter('a.status', 'articles', req.user, q.status, p)];
  if (q.category) where.push(`a.category = ${p.add(q.category)}`);
  if (q.destinationId) where.push(`a.destination_id = ${p.add(q.destinationId)}`);
  if (q.q) {
    const like = p.add(likePattern(q.q));
    where.push(`(a.title ILIKE ${like} OR a.summary ILIKE ${like} OR a.body ILIKE ${like})`);
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const whereValues = [...p.values];
  const [total, items] = await Promise.all([
    one<{ n: number }>(`SELECT count(*)::int AS n FROM articles a ${whereSql}`, whereValues),
    query<ArticleSummary>(
      `SELECT ${ARTICLE_COLUMNS} ${ARTICLE_FROM} ${whereSql}
        ORDER BY (a.status = 'published') DESC, coalesce(a.published_at, a.updated_at) DESC
        LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
      p.values,
    ),
  ]);
  const body: Paginated<ArticleSummary> = { items, total: total.n, page: q.page, pageSize: q.pageSize };
  res.json(body);
});

articlesRouter.get('/:slug', async (req, res) => {
  const slug = z.string().max(160).parse(req.params.slug);
  const article = await maybeOne<ArticleDetail>(`SELECT ${ARTICLE_COLUMNS}, a.body ${ARTICLE_FROM} WHERE a.slug = $1`, [slug]);
  if (!article || !canView(article.status, 'articles', req.user)) throw notFound('Guide');
  res.json({ article });
});

/** New articles always start as drafts; an administrator publishes them. */
articlesRouter.post('/', requirePermission('articles.edit'), ...articleForm, async (req, res) => {
  const user = currentUser(req);
  const input = articleInputSchema.parse(formOrJson(req));
  // The picture is stored first and removed again if the article cannot be saved.
  const article = await withStoredImages(coverFiles(req), ([image]) =>
    tx(async (client) => {
      await assertDestination(client, input.destinationId);
      const slug = await uniqueSlug(client, 'articles', [input.title]);
      const row = await one<{ id: number; slug: string }>(
        `INSERT INTO articles (slug, title, summary, body, category, destination_id, author_id,
                               cover_key, cover_thumb_key, cover_width, cover_height, cover_alt, cover_credit, cover_source_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id, slug`,
        [slug, input.title, input.summary, input.body, input.category, input.destinationId, user.id, ...coverValues(fromImage(image), input)],
        client,
      );
      await audit(client, req, { action: 'articles.create', entity: 'articles', entityId: row.id, summary: `Created draft guide "${input.title}"` });
      return row;
    }),
  );
  res.status(201).json({ slug: article.slug, id: article.id, status: 'draft' satisfies PublishStatus });
});

articlesRouter.put('/:id', requirePermission('articles.edit'), ...articleForm, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = articleInputSchema.parse(formOrJson(req));
  const { slug, replaced } = await withStoredImages(coverFiles(req), ([image]) =>
    tx(async (client) => {
      const current = await maybeOne<{ title: string; slug: string; status: PublishStatus; cover: CoverFiles | null }>(
        `SELECT title, slug, status,
                CASE WHEN cover_key IS NULL THEN NULL ELSE json_build_object('fileKey', cover_key, 'thumbKey', cover_thumb_key,
                  'width', cover_width, 'height', cover_height) END AS cover
           FROM articles WHERE id = $1 FOR UPDATE`,
        [id],
        client,
      );
      if (!current) throw notFound('Guide');
      assertEditable(current.status, user);
      await assertDestination(client, input.destinationId);
      // A published article keeps its address so links people shared keep working.
      const newSlug =
        current.title === input.title || current.status === 'published' ? current.slug : await uniqueSlug(client, 'articles', [input.title], id);
      // A new picture replaces the old one; otherwise the old one stays unless it is removed.
      const cover = fromImage(image) ?? (input.removeCover ? null : current.cover);
      await query(
        `UPDATE articles SET slug = $2, title = $3, summary = $4, body = $5, category = $6, destination_id = $7,
                cover_key = $8, cover_thumb_key = $9, cover_width = $10, cover_height = $11,
                cover_alt = $12, cover_credit = $13, cover_source_url = $14
          WHERE id = $1`,
        [id, newSlug, input.title, input.summary, input.body, input.category, input.destinationId, ...coverValues(cover, input)],
        client,
      );
      const change = image ? (current.cover ? ' and replaced its cover picture' : ' and added a cover picture') : current.cover && !cover ? ' and removed its cover picture' : '';
      await audit(client, req, { action: 'articles.update', entity: 'articles', entityId: id, summary: `Updated guide "${input.title}"${change}` });
      return { slug: newSlug, replaced: current.cover && cover !== current.cover ? current.cover : null };
    }),
  );
  // The old picture's files go once the change is saved.
  if (replaced) await removeStoredImages([replaced]);
  res.json({ slug, id });
});

articlesRouter.patch('/:id/status', statusHandler('articles'));

articlesRouter.delete('/:id', requirePermission('articles.edit'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const cover = await tx(async (client) => {
    const current = await maybeOne<{ title: string; status: PublishStatus; fileKey: string | null; thumbKey: string | null }>(
      'SELECT title, status, cover_key AS "fileKey", cover_thumb_key AS "thumbKey" FROM articles WHERE id = $1 FOR UPDATE',
      [id],
      client,
    );
    if (!current) throw notFound('Guide');
    if (current.status === 'published' && !canPublish(user.role)) {
      throw forbidden('Only an administrator can delete a published guide. Ask one to unpublish it first.');
    }
    await query('DELETE FROM articles WHERE id = $1', [id], client);
    await audit(client, req, { action: 'articles.delete', entity: 'articles', entityId: id, summary: `Deleted guide "${current.title}"` });
    return current.fileKey && current.thumbKey ? { fileKey: current.fileKey, thumbKey: current.thumbKey } : null;
  });
  if (cover) await removeStoredImages([cover]);
  res.status(204).end();
});
