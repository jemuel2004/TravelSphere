import { Router } from 'express';
import {
  deleteAccountSchema,
  loginSchema,
  passwordChangeSchema,
  profileSchema,
  registerSchema,
} from '../../../shared/schemas.js';
import type { MyReview, SessionUser } from '../../../shared/types.js';
import { maybeOne, one, pool, query, tx, type Db } from '../db/pool.js';
import { accountLoginLimiter, authLimiter } from '../middleware/rate-limit.js';
import { audit, forgetInAuditLog } from '../services/audit.js';
import { REVIEW_COLUMNS, REVIEW_FROM, toReview, type ReviewRow } from '../services/content-sql.js';
import { DESTINATION_REF_JSON } from '../services/destinations.js';
import { createSession, destroySession, revokeUserSessions } from '../services/session.js';
import { HttpError, badRequest, conflict, currentUser, requireAuth } from '../utils/http.js';
import { generatePassword, getDummyHash, hashPassword, verifyPassword } from '../utils/security.js';

export async function loadSessionUser(id: number, db?: Db): Promise<SessionUser> {
  const row = await one<SessionUser & { createdAt: Date }>(
    `SELECT id, email, full_name AS "fullName", organization, role, created_at AS "createdAt",
            must_change_password AS "mustChangePassword", (privacy_consent_at IS NULL) AS "needsConsent"
       FROM users WHERE id = $1`,
    [id],
    db,
  );
  return { ...row, createdAt: new Date(row.createdAt).toISOString() };
}

export const authRouter = Router();

authRouter.get('/me', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user: req.user ?? null });
});

authRouter.post('/register', authLimiter, async (req, res) => {
  const input = registerSchema.parse(req.body);
  const passwordHash = await hashPassword(input.password);
  const userId = await tx(async (client) => {
    const row = await one<{ id: number }>(
      `INSERT INTO users (email, password_hash, full_name, privacy_consent_at)
       VALUES ($1, $2, $3, now()) RETURNING id`,
      [input.email, passwordHash, input.fullName],
      client,
    );
    await createSession(req, res, row.id, client);
    await audit(client, req, {
      action: 'auth.register',
      entity: 'user',
      entityId: row.id,
      summary: 'New account registered',
      actorId: row.id,
    });
    return row.id;
  });
  res.status(201).json({ user: await loadSessionUser(userId) });
});

authRouter.post('/login', authLimiter, accountLoginLimiter, async (req, res) => {
  const input = loginSchema.parse(req.body);
  const row = await maybeOne<{ id: number; passwordHash: string; isActive: boolean }>(
    `SELECT id, password_hash AS "passwordHash", is_active AS "isActive" FROM users WHERE email = $1`,
    [input.email],
  );
  // Always run a hash comparison so response time does not reveal whether the email exists.
  const valid = await verifyPassword(input.password, row?.passwordHash ?? (await getDummyHash()));
  if (!row || !valid) throw new HttpError(401, 'Incorrect email or password.', 'BAD_CREDENTIALS');
  if (!row.isActive) throw new HttpError(403, 'This account has been deactivated. Please contact an administrator.', 'INACTIVE');

  // Prevent session fixation: drop any session that came with the request.
  if (req.sessionHash) await query('DELETE FROM sessions WHERE id = $1', [req.sessionHash]);
  await tx(async (client) => {
    await createSession(req, res, row.id, client);
    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [row.id], client);
    await audit(client, req, { action: 'auth.login', entity: 'user', entityId: row.id, summary: 'Logged in', actorId: row.id });
  });
  res.json({ user: await loadSessionUser(row.id) });
});

authRouter.post('/logout', async (req, res) => {
  await destroySession(req, res);
  res.status(204).end();
});

authRouter.post('/logout-all', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const revoked = await revokeUserSessions(user.id);
  await audit(pool, req, {
    action: 'auth.logout_all',
    entity: 'user',
    entityId: user.id,
    summary: `Logged out of ${revoked} session(s)`,
    actorId: user.id,
  });
  await destroySession(req, res);
  res.status(204).end();
});

// ── Own account ──────────────────────────────────────────────────────────────
export const accountRouter = Router();
accountRouter.use(requireAuth);

accountRouter.patch('/', async (req, res) => {
  const user = currentUser(req);
  const input = profileSchema.parse(req.body);
  // The email is how the person signs in, so changing it needs their current password (as a password change does).
  const changingEmail = input.email !== undefined && input.email !== user.email;
  if (changingEmail) {
    const row = await one<{ passwordHash: string }>('SELECT password_hash AS "passwordHash" FROM users WHERE id = $1', [user.id]);
    if (!input.currentPassword || !(await verifyPassword(input.currentPassword, row.passwordHash))) {
      throw new HttpError(400, 'Enter your current password to change your email.', 'BAD_PASSWORD', {
        currentPassword: [input.currentPassword ? 'Your current password is incorrect.' : 'Enter your current password to change your email.'],
      });
    }
  }
  await tx(async (client) => {
    await query(
      'UPDATE users SET full_name = $2, organization = $3, email = coalesce($4, email) WHERE id = $1',
      [user.id, input.fullName, input.organization, changingEmail ? input.email : null],
      client,
    );
    await audit(client, req, {
      action: 'account.update',
      entity: 'user',
      entityId: user.id,
      summary: changingEmail ? `Updated profile and changed the login email to ${input.email}` : 'Updated profile',
      // Kept so that deleting the account can also remove this name from older entries.
      meta: { previousName: input.fullName !== user.fullName ? user.fullName : undefined },
    });
  });
  res.json({ user: await loadSessionUser(user.id) });
});

accountRouter.post('/password', async (req, res) => {
  const user = currentUser(req);
  const input = passwordChangeSchema.parse(req.body);
  const row = await one<{ passwordHash: string }>('SELECT password_hash AS "passwordHash" FROM users WHERE id = $1', [user.id]);
  if (!(await verifyPassword(input.currentPassword, row.passwordHash))) {
    throw new HttpError(400, 'Your current password is incorrect.', 'BAD_PASSWORD', {
      currentPassword: ['Your current password is incorrect.'],
    });
  }
  if (user.needsConsent && input.consent !== true) {
    throw badRequest('Please accept the privacy notice to continue.', { consent: ['Please accept the privacy notice to continue'] });
  }
  const hash = await hashPassword(input.newPassword);
  const revoked = await tx(async (client) => {
    // Also ends a first sign-in: the temporary password is gone, and the person's own consent is recorded.
    await query(
      `UPDATE users SET password_hash = $2, must_change_password = false,
              privacy_consent_at = coalesce(privacy_consent_at, CASE WHEN $3 THEN now() END)
        WHERE id = $1`,
      [user.id, hash, input.consent === true],
      client,
    );
    const n = await revokeUserSessions(user.id, req.sessionHash, client);
    await audit(client, req, {
      action: 'account.password',
      entity: 'user',
      entityId: user.id,
      summary: user.mustChangePassword
        ? `Replaced the temporary password${user.needsConsent ? ' and accepted the privacy notice' : ''}`
        : `Changed password and logged out ${n} other session(s)`,
    });
    return n;
  });
  res.json({ ok: true, otherSessionsRevoked: revoked, user: await loadSessionUser(user.id) });
});

/**
 * A copy of everything TravelSphere keeps about the signed-in person (Data Privacy Act – right to access and to data
 * portability): the profile, saved places, trips, reviews and suggestions, as one JSON file.
 */
accountRouter.get('/export', async (req, res) => {
  const user = currentUser(req);
  const [profile, favorites, trips, reviews, suggestions] = await Promise.all([
    one(
      `SELECT email, full_name AS "fullName", organization, role, created_at AS "createdAt", last_login_at AS "lastLoginAt",
              privacy_consent_at AS "privacyConsentAt"
         FROM users WHERE id = $1`,
      [user.id],
    ),
    query(
      `SELECT d.name, d.province, d.municipality, f.created_at AS "savedAt"
         FROM favorites f JOIN destinations d ON d.id = f.destination_id WHERE f.user_id = $1 ORDER BY f.created_at`,
      [user.id],
    ),
    query(
      `SELECT t.name, t.notes, t.start_date AS "startDate", t.travel_mode AS "travelMode", t.is_public AS "isPublic",
              t.created_at AS "createdAt", t.updated_at AS "updatedAt",
              coalesce((SELECT json_agg(json_build_object('day', s.day, 'note', s.note,
                                          'place', coalesce(d.name, fa.name)) ORDER BY s.position)
                          FROM trip_stops s
                          LEFT JOIN destinations d ON d.id = s.destination_id
                          LEFT JOIN facilities fa ON fa.id = s.facility_id
                         WHERE s.trip_id = t.id), '[]') AS stops
         FROM trips t WHERE t.user_id = $1 ORDER BY t.created_at`,
      [user.id],
    ),
    query(
      `SELECT d.name AS destination, r.rating, r.access_rating AS "accessRating", r.body, r.visited_on AS "visitedOn",
              r.is_hidden AS "hiddenByModerator", r.created_at AS "createdAt", r.updated_at AS "updatedAt"
         FROM reviews r JOIN destinations d ON d.id = r.destination_id WHERE r.user_id = $1 ORDER BY r.created_at`,
      [user.id],
    ),
    query(
      `SELECT kind, status, title, details, latitude, longitude, response, created_at AS "createdAt"
         FROM suggestions WHERE user_id = $1 ORDER BY created_at`,
      [user.id],
    ),
  ]);
  await audit(pool, req, { action: 'account.export', entity: 'user', entityId: user.id, summary: 'Downloaded a copy of their data' });
  res.setHeader('Cache-Control', 'no-store');
  res.attachment(`travelsphere-my-data-${new Date().toISOString().slice(0, 10)}.json`);
  res.json({ exportedAt: new Date().toISOString(), profile, favorites, trips, reviews, suggestions });
});

/** The signed-in person's own reviews, newest first, with the place each is about (My account → Reviews). */
accountRouter.get('/reviews', async (req, res) => {
  const user = currentUser(req);
  const rows = await query<ReviewRow & Pick<MyReview, 'destination'>>(
    `SELECT ${REVIEW_COLUMNS(user.id)},
            ${DESTINATION_REF_JSON('d')}::jsonb || jsonb_build_object('isPublished', d.status = 'published') AS destination
       FROM ${REVIEW_FROM} JOIN destinations d ON d.id = r.destination_id
      WHERE r.user_id = $1 ORDER BY r.updated_at DESC, r.id DESC LIMIT 200`,
    [user.id],
  );
  const items: MyReview[] = rows.map(({ destination, ...r }) => ({ ...toReview(r, true), destination }));
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ items });
});

/** Deletes the account by anonymising it: reviews and suggestions stay (unattributed), personal data is removed. */
accountRouter.delete('/', async (req, res) => {
  const user = currentUser(req);
  const input = deleteAccountSchema.parse(req.body);
  const row = await one<{ passwordHash: string }>('SELECT password_hash AS "passwordHash" FROM users WHERE id = $1', [user.id]);
  if (!(await verifyPassword(input.password, row.passwordHash))) {
    throw new HttpError(400, 'Incorrect password.', 'BAD_PASSWORD', { password: ['Incorrect password.'] });
  }
  if (user.role === 'admin') {
    const admins = await one<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND is_active`);
    if (admins.n <= 1) throw conflict('You are the only administrator. Promote another administrator before deleting your account.');
  }
  const unusable = await hashPassword(generatePassword(24));
  await tx(async (client) => {
    await forgetInAuditLog(client, user.id);
    await query(
      `UPDATE users SET email = 'deleted-' || id || '@deleted.invalid', full_name = 'Deleted user', organization = NULL,
              password_hash = $2, role = 'traveler', is_active = false WHERE id = $1`,
      [user.id, unusable],
      client,
    );
    await query('DELETE FROM notifications WHERE user_id = $1', [user.id], client);
    await query('DELETE FROM favorites WHERE user_id = $1', [user.id], client);
    await query('DELETE FROM trips WHERE user_id = $1', [user.id], client);
    await revokeUserSessions(user.id, undefined, client);
    // Recorded without the network address, like the rest of this account's entries.
    await audit(client, null, { action: 'account.delete', entity: 'user', entityId: user.id, summary: 'Account deleted and anonymised', actorId: user.id });
  });
  await destroySession(req, res);
  res.status(204).end();
});
