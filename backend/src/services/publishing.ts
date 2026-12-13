/**
 * Publishing workflow shared by every public content type – destinations, articles, events and map layers.
 *
 *   draft ──publish──▶ published ──unpublish──▶ unpublished ──publish──▶ published
 *
 * - New content always starts as a draft (database default); staff prepare it in the Admin Panel.
 * - Only administrators change the status, and only they may edit content that is already published.
 * - Visitors (and the public site in general) only ever receive published content. Staff who manage a content
 *   type can list drafts and unpublished items explicitly (`?status=`) and preview them by id.
 */
import type { Request, Response } from 'express';
import {
  PUBLISH_STATUS_HINTS,
  type ContentType,
  type PublishStatus,
} from '../../../shared/constants.js';
import { canEditContent, canPublish } from '../../../shared/permissions.js';
import { idParam, publishStatusSchema } from '../../../shared/schemas.js';
import type { SessionUser } from '../../../shared/types.js';
import { maybeOne, query, tx } from '../db/pool.js';
import { currentUser, forbidden, notFound } from '../utils/http.js';
import { audit, notify } from './audit.js';
import type { Params } from '../utils/sql.js';

type Viewer = SessionUser | null | undefined;

interface ContentDef {
  table: string;
  titleColumn: string;
  ownerColumn: string;
  noun: string;
  adminPath: string;
}

const CONTENT: Record<ContentType, ContentDef> = {
  destinations: { table: 'destinations', titleColumn: 'name', ownerColumn: 'created_by', noun: 'Destination', adminPath: '/admin/destinations' },
  articles: { table: 'articles', titleColumn: 'title', ownerColumn: 'author_id', noun: 'Guide', adminPath: '/admin/articles' },
  events: { table: 'events', titleColumn: 'title', ownerColumn: 'created_by', noun: 'Event', adminPath: '/admin/events' },
  layers: { table: 'map_layers', titleColumn: 'name', ownerColumn: 'created_by', noun: 'Map layer', adminPath: '/admin/layers' },
};

/**
 * SQL condition for a content list. Without `requested` only published rows are returned – that is the public
 * view, whoever is asking. Staff who manage the content type may ask for drafts, unpublished items or `all`.
 */
export function statusFilter(
  column: string,
  type: ContentType,
  viewer: Viewer,
  requested: PublishStatus | 'all' | undefined,
  p: Params,
): string {
  if (requested === undefined || requested === 'published') return `${column} = 'published'`;
  if (!canEditContent(viewer?.role, type)) throw forbidden('Only staff who manage this content can list unpublished items.');
  return requested === 'all' ? 'true' : `${column} = ${p.add(requested)}`;
}

/** A single item is visible when published; otherwise only to staff who manage that content (for preview). */
export const canView = (status: PublishStatus, type: ContentType, viewer: Viewer): boolean =>
  status === 'published' || canEditContent(viewer?.role, type);

/** Published content may only be changed by an administrator, so nothing reaches the public without their approval. */
export function assertEditable(status: PublishStatus, user: SessionUser): void {
  if (status === 'published' && !canPublish(user.role)) {
    throw forbidden('This item is published. Only an administrator can change it – ask one to edit it or to unpublish it first.');
  }
}

const VERBS: Record<PublishStatus, { action: string; past: string }> = {
  published: { action: 'publish', past: 'published' },
  unpublished: { action: 'unpublish', past: 'unpublished' },
  draft: { action: 'draft', past: 'moved back to draft' },
};

/** Handler for `PATCH /:id/status` – administrators publish, unpublish or return an item to draft. */
export function statusHandler(type: ContentType) {
  const def = CONTENT[type];
  return async (req: Request, res: Response): Promise<void> => {
    const user = currentUser(req);
    if (!canPublish(user.role)) throw forbidden('Only administrators can publish or unpublish content.');
    const id = idParam.parse(req.params.id);
    const { status } = publishStatusSchema.parse(req.body);
    await tx(async (client) => {
      const current = await maybeOne<{ title: string; status: PublishStatus; owner: number | null }>(
        `SELECT ${def.titleColumn} AS title, status, ${def.ownerColumn} AS owner FROM ${def.table} WHERE id = $1 FOR UPDATE`,
        [id],
        client,
      );
      if (!current) throw notFound(def.noun);
      if (current.status === status) return;
      await query(
        `UPDATE ${def.table}
            SET status = $2,
                published_at = CASE WHEN $2 = 'published' THEN now() ELSE published_at END,
                published_by = CASE WHEN $2 = 'published' THEN $3::int ELSE published_by END
          WHERE id = $1`,
        [id, status, user.id],
        client,
      );
      const verb = VERBS[status];
      await audit(client, req, {
        action: `${type}.${verb.action}`,
        entity: type,
        entityId: id,
        summary: `${def.noun} "${current.title}" ${verb.past}`,
        meta: { from: current.status, to: status },
      });
      await notify(
        client,
        [current.owner],
        { kind: `content.${status}`, title: `${def.noun} ${verb.past}: ${current.title}`, body: PUBLISH_STATUS_HINTS[status], link: def.adminPath },
        user.id,
      );
    });
    res.json({ id, status });
  };
}
