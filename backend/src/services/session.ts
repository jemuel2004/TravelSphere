import type { CookieOptions, NextFunction, Request, Response } from 'express';
import type { Role } from '../../../shared/constants.js';
import type { SessionUser } from '../../../shared/types.js';
import { config } from '../config/env.js';
import { maybeOne, query, type Db } from '../db/pool.js';
import { clientIp } from '../utils/http.js';
import { randomToken, sha256 } from '../utils/security.js';

/** `__Host-` cookies must be Secure, so the prefix is only used with secure cookies (HTTPS). */
export const SESSION_COOKIE = config.cookieSecure ? '__Host-travelsphere_sid' : 'travelsphere_sid';
const SESSION_DAYS = 14;
const TOUCH_INTERVAL_MS = 15 * 60 * 1000;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  // `lax` keeps the cookie first-party; `none` is needed only when the frontend is hosted on a different site.
  sameSite: config.cookieSameSite,
  secure: config.cookieSecure,
  path: '/',
  maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
});

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function createSession(req: Request, res: Response, userId: number, db?: Db): Promise<void> {
  const token = randomToken(32);
  const hash = sha256(token);
  await query(
    `INSERT INTO sessions (id, user_id, expires_at, ip, user_agent)
     VALUES ($1, $2, now() + make_interval(days => $3), $4, $5)`,
    [hash, userId, SESSION_DAYS, clientIp(req), req.get('user-agent')?.slice(0, 300) ?? null],
    db,
  );
  res.cookie(SESSION_COOKIE, token, cookieOptions());
  req.sessionHash = hash;
}

export async function destroySession(req: Request, res: Response): Promise<void> {
  if (req.sessionHash) await query('DELETE FROM sessions WHERE id = $1', [req.sessionHash]);
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
  req.user = undefined;
  req.sessionHash = undefined;
}

/** Revokes every session of a user, optionally keeping the current one. */
export async function revokeUserSessions(userId: number, keepHash?: string, db?: Db): Promise<number> {
  const rows = await query<{ id: string }>(
    'DELETE FROM sessions WHERE user_id = $1 AND ($2::text IS NULL OR id <> $2) RETURNING id',
    [userId, keepHash ?? null],
    db,
  );
  return rows.length;
}

interface SessionRow {
  id: number;
  email: string;
  fullName: string;
  organization: string | null;
  role: Role;
  createdAt: Date;
  lastSeenAt: Date;
  mustChangePassword: boolean;
  needsConsent: boolean;
}

/** Resolves the session cookie into `req.user` (sliding 14-day expiry). */
export async function loadSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token || !TOKEN_RE.test(token)) return next();
  const hash = sha256(token);
  const row = await maybeOne<SessionRow>(
    `SELECT u.id, u.email, u.full_name AS "fullName", u.organization, u.role,
            u.created_at AS "createdAt", s.last_seen_at AS "lastSeenAt",
            u.must_change_password AS "mustChangePassword", (u.privacy_consent_at IS NULL) AS "needsConsent"
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.expires_at > now() AND u.is_active`,
    [hash],
  );
  if (!row) {
    res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
    return next();
  }
  const user: SessionUser = {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    organization: row.organization,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
    mustChangePassword: row.mustChangePassword,
    needsConsent: row.needsConsent,
  };
  req.user = user;
  req.sessionHash = hash;
  if (Date.now() - row.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await query(
      `UPDATE sessions SET last_seen_at = now(), expires_at = now() + make_interval(days => $2) WHERE id = $1`,
      [hash, SESSION_DAYS],
    );
    res.cookie(SESSION_COOKIE, token, cookieOptions());
  }
  next();
}

export async function purgeExpiredSessions(): Promise<number> {
  const rows = await query<{ id: string }>('DELETE FROM sessions WHERE expires_at < now() RETURNING id');
  return rows.length;
}
