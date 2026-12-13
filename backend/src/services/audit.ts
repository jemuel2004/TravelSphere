import type { Request } from 'express';
import { query, type Db } from '../db/pool.js';
import { clientIp } from '../utils/http.js';

/** SELECT … FROM for AuditEntry rows (aliases a = audit_logs, u = users); append WHERE / ORDER BY / LIMIT. */
export const AUDIT_ENTRY_SQL = `
  SELECT a.id, a.action, a.entity, a.entity_id AS "entityId", a.summary, a.meta, host(a.ip) AS ip, a.created_at AS "createdAt",
         CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'fullName', u.full_name) END AS actor
    FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id`;

export interface AuditInput {
  action: string;
  entity: string;
  entityId?: string | number | null;
  summary: string;
  meta?: Record<string, unknown>;
  /** Overrides the actor (e.g. during sign-in, before `req.user` is set). */
  actorId?: number | null;
}

/** Writes an audit entry; pass the transaction client so it commits atomically with the change. */
export async function audit(db: Db, req: Request | null, entry: AuditInput): Promise<void> {
  await query(
    `INSERT INTO audit_logs (actor_id, action, entity, entity_id, summary, meta, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      entry.actorId !== undefined ? entry.actorId : (req?.user?.id ?? null),
      entry.action,
      entry.entity,
      entry.entityId == null ? null : String(entry.entityId),
      entry.summary.slice(0, 500),
      JSON.stringify(entry.meta ?? {}),
      req ? clientIp(req) : null,
    ],
    db,
  );
}

const EMAIL_PATTERN = '[^[:space:]@]+@[^[:space:]@]+';

/**
 * Account deletion: the audit log keeps what was done, but no longer who this person was. Run it in the deletion's
 * transaction, before the account itself is anonymised.
 *  - Entries about the account: no email address and none of the names it had (from the metadata of renames).
 *    Names are replaced only here – a short name could also occur in, say, a destination's name elsewhere.
 *  - Entries by the account: no network address, and no trip names (trips are private).
 *  - Anywhere else: its current email address.
 */
export async function forgetInAuditLog(db: Db, userId: number): Promise<void> {
  const rows = await query<{ email: string; fullName: string }>('SELECT email, full_name AS "fullName" FROM users WHERE id = $1', [userId], db);
  const person = rows[0];
  if (!person) return;
  const earlier = await query<{ name: string }>(
    `SELECT DISTINCT v.name FROM audit_logs a, LATERAL (VALUES (a.meta->>'previousName'), (a.meta->>'fullName')) AS v(name)
      WHERE a.entity = 'user' AND a.entity_id = $1::text AND v.name IS NOT NULL`,
    [userId],
    db,
  );
  // Longest first, so "Ana Cruz" is replaced before "Ana".
  const names = [...new Set([person.fullName, ...earlier.map((e) => e.name)])].filter((n) => n.trim().length >= 2).sort((a, b) => b.length - a.length);
  await query(
    `UPDATE audit_logs SET summary = regexp_replace(summary, '${EMAIL_PATTERN}', 'a removed email address', 'g'),
            meta = meta - 'email' - 'previousEmail' - 'fullName' - 'previousName' - 'organization'
      WHERE entity = 'user' AND entity_id = $1::text`,
    [userId],
    db,
  );
  for (const name of names) {
    await query(`UPDATE audit_logs SET summary = replace(summary, $2, 'Deleted user') WHERE entity = 'user' AND entity_id = $1::text`, [userId, name], db);
  }
  await query(
    `UPDATE audit_logs SET ip = NULL, summary = CASE WHEN entity = 'trips' THEN 'Deleted a trip' ELSE summary END WHERE actor_id = $1`,
    [userId],
    db,
  );
  await query(`UPDATE audit_logs SET summary = replace(summary, $1, 'a removed email address') WHERE strpos(summary, $1) > 0`, [person.email], db);
}

export interface NotificationInput {
  kind: string;
  title: string;
  body?: string | null;
  link?: string | null;
}

/** Sends an in-app notification to one or more users (skips the actor). */
export async function notify(db: Db, userIds: (number | null | undefined)[], n: NotificationInput, actorId?: number) {
  const targets = [...new Set(userIds.filter((u): u is number => typeof u === 'number' && u !== actorId))];
  if (targets.length === 0) return;
  await query(
    `INSERT INTO notifications (user_id, kind, title, body, link)
     SELECT unnest($1::int[]), $2, $3, $4, $5`,
    [targets, n.kind, n.title.slice(0, 200), n.body?.slice(0, 500) ?? null, n.link ?? null],
    db,
  );
}
