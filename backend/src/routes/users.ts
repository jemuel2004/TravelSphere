/**
 * User management (Admin Panel → Users): add accounts, change roles, deactivate, issue temporary passwords and sign
 * people out. Everything except the staff picker requires the users.manage permission; every change is audited.
 */
import { Router } from 'express';
import { ROLE_LABELS, ROLES, type Role } from '../../../shared/constants.js';
import { idParam, userCreateSchema, userListQuerySchema, userPasswordSchema, userUpdateSchema } from '../../../shared/schemas.js';
import type { AdminUser, UserList, UserSummary } from '../../../shared/types.js';
import { maybeOne, one, query, tx } from '../db/pool.js';
import { audit, notify } from '../services/audit.js';
import { revokeUserSessions } from '../services/session.js';
import { conflict, currentUser, notFound, requirePermission } from '../utils/http.js';
import { Params, likePattern } from '../utils/sql.js';
import { generatePassword, hashPassword } from '../utils/security.js';

export const usersRouter = Router();

/** Active staff, for "assign to" pickers. */
usersRouter.get('/staff', requirePermission('panel.access'), async (_req, res) => {
  const items = await query(
    `SELECT id, full_name AS "fullName", role FROM users
      WHERE is_active AND role IN ('assessor', 'officer', 'admin') ORDER BY full_name`,
  );
  res.json({ items });
});

usersRouter.use(requirePermission('users.manage'));

/** Accounts deleted by their owners are anonymised, not removed; they are not listed. */
const NOT_DELETED = `u.email NOT LIKE '%@deleted.invalid'`;

const USER_COLUMNS = `
  u.id, u.email, u.full_name AS "fullName", u.organization, u.role, u.is_active AS "isActive",
  u.created_at AS "createdAt", u.last_login_at AS "lastLoginAt", u.must_change_password AS "mustChangePassword",
  (u.privacy_consent_at IS NULL) AS "needsConsent",
  (SELECT count(*)::int FROM reviews r WHERE r.user_id = u.id) AS "reviewCount"`;

const loadUser = (id: number) => one<AdminUser>(`SELECT ${USER_COLUMNS} FROM users u WHERE u.id = $1`, [id]);

async function summary(): Promise<UserSummary> {
  const [totals, roles] = await Promise.all([
    one<{ total: number; active: number }>(
      `SELECT count(*)::int AS total, (count(*) FILTER (WHERE u.is_active))::int AS active FROM users u WHERE ${NOT_DELETED}`,
    ),
    query<{ role: Role; n: number }>(`SELECT u.role, count(*)::int AS n FROM users u WHERE ${NOT_DELETED} GROUP BY u.role`),
  ]);
  return {
    total: totals.total,
    active: totals.active,
    deactivated: totals.total - totals.active,
    byRole: Object.fromEntries(ROLES.map((r) => [r, roles.find((x) => x.role === r)?.n ?? 0])) as Record<Role, number>,
  };
}

usersRouter.get('/', async (req, res) => {
  const q = userListQuerySchema.parse(req.query);
  const p = new Params();
  const where: string[] = [NOT_DELETED];
  if (q.q) {
    const like = p.add(likePattern(q.q));
    where.push(`(u.email ILIKE ${like} OR u.full_name ILIKE ${like} OR u.organization ILIKE ${like})`);
  }
  if (q.role) where.push(`u.role = ${p.add(q.role)}`);
  if (q.active !== undefined) where.push(`u.is_active = ${p.add(q.active)}`);
  const whereSql = `WHERE ${where.join(' AND ')}`;
  // The count runs alongside the page query, which adds LIMIT/OFFSET parameters – so it gets its own copy.
  const whereValues = [...p.values];
  const [total, items, counts] = await Promise.all([
    one<{ n: number }>(`SELECT count(*)::int AS n FROM users u ${whereSql}`, whereValues),
    query<AdminUser>(
      `SELECT ${USER_COLUMNS} FROM users u ${whereSql}
        ORDER BY u.is_active DESC, CASE u.role WHEN 'admin' THEN 0 WHEN 'officer' THEN 1 WHEN 'assessor' THEN 2 ELSE 3 END,
                 lower(u.full_name)
        LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
      p.values,
    ),
    summary(),
  ]);
  const body: UserList = { items, total: total.n, page: q.page, pageSize: q.pageSize, summary: counts };
  res.setHeader('Cache-Control', 'no-store');
  res.json(body);
});

/**
 * Adds an account – usually a staff member – with a temporary password, shown once to the administrator. At the
 * first sign-in the person chooses their own password and gives their own privacy consent.
 */
usersRouter.post('/', async (req, res) => {
  const input = userCreateSchema.parse(req.body);
  const temporaryPassword = generatePassword(16);
  const hash = await hashPassword(temporaryPassword);
  const id = await tx(async (client) => {
    const row = await one<{ id: number }>(
      `INSERT INTO users (email, password_hash, full_name, organization, role, must_change_password, privacy_consent_at)
       VALUES ($1, $2, $3, $4, $5, true, NULL) RETURNING id`,
      [input.email, hash, input.fullName, input.organization, input.role],
      client,
    );
    await audit(client, req, {
      action: 'user.create',
      entity: 'user',
      entityId: row.id,
      summary: `Added ${input.fullName} as ${ROLE_LABELS[input.role]}`,
      meta: { role: input.role },
    });
    return row.id;
  });
  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json({ user: await loadUser(id), temporaryPassword });
});

async function assertNotLastAdmin(userId: number): Promise<void> {
  const row = await one<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND is_active AND id <> $1`, [userId]);
  if (row.n === 0) throw conflict('At least one active administrator is required. Make someone else an administrator first.');
}

/**
 * Changes someone's details (name, sign-in email, organisation), role and/or status. Administrators change their own
 * details under My account (where a new email needs their password); their own role and status only another
 * administrator can change.
 */
usersRouter.patch('/:id', async (req, res) => {
  const actor = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = userUpdateSchema.parse(req.body);
  const target = await maybeOne<{ id: number; role: Role; isActive: boolean; fullName: string; email: string; organization: string | null }>(
    `SELECT u.id, u.role, u.is_active AS "isActive", u.full_name AS "fullName", u.email, u.organization
       FROM users u WHERE u.id = $1 AND ${NOT_DELETED}`,
    [id],
  );
  if (!target) throw notFound('User');
  const self = id === actor.id;
  const changingRole = input.role !== undefined && input.role !== target.role;
  const deactivating = input.isActive === false && target.isActive;
  const changingEmail = input.email !== undefined && input.email !== target.email;
  if (self && (changingRole || deactivating)) {
    throw conflict('You cannot change your own role or deactivate your own account. Ask another administrator.');
  }
  if (self && changingEmail) throw conflict('Change your own email under My account → Profile, where it asks for your password.');
  const losesAdmin = target.role === 'admin' && ((changingRole && input.role !== 'admin') || deactivating);
  if (losesAdmin) await assertNotLastAdmin(id);

  const changes: string[] = [];
  if (input.fullName !== undefined && input.fullName !== target.fullName) changes.push(`name ${target.fullName} → ${input.fullName}`);
  if (changingEmail) changes.push(`email ${target.email} → ${input.email}`);
  if (input.organization !== undefined && input.organization !== target.organization) changes.push(`organisation ${target.organization ?? '–'} → ${input.organization ?? '–'}`);
  if (changingRole) changes.push(`role ${ROLE_LABELS[target.role]} → ${ROLE_LABELS[input.role!]}`);
  if (input.isActive !== undefined && input.isActive !== target.isActive) changes.push(input.isActive ? 'reactivated' : 'deactivated');

  await tx(async (client) => {
    await query(
      `UPDATE users SET full_name = coalesce($2, full_name), email = coalesce($3, email),
              organization = CASE WHEN $4 THEN $5 ELSE organization END,
              role = coalesce($6, role), is_active = coalesce($7, is_active)
        WHERE id = $1`,
      [id, input.fullName ?? null, input.email ?? null, input.organization !== undefined, input.organization ?? null, input.role ?? null, input.isActive ?? null],
      client,
    );
    // A deactivated account is signed out everywhere at once.
    if (deactivating) await revokeUserSessions(id, undefined, client);
    if (!changes.length) return;
    await audit(client, req, {
      action: changingRole ? 'user.role' : 'user.update',
      entity: 'user',
      entityId: id,
      summary: `${target.fullName}: ${changes.join(', ')}`,
      meta: {
        ...input,
        previousRole: target.role,
        previousEmail: changingEmail ? target.email : undefined,
        previousName: input.fullName !== undefined && input.fullName !== target.fullName ? target.fullName : undefined,
      },
    });
    if (changingRole) {
      await notify(client, [id], {
        kind: 'user.role',
        title: `Your role is now ${ROLE_LABELS[input.role!]}`,
        body: 'An administrator changed what you can do in TravelSphere. My account → Role & access shows everything it includes.',
        link: '/account?tab=access',
      });
    }
    if (changingEmail) {
      await notify(client, [id], {
        kind: 'user.email',
        title: 'Your login email was changed',
        body: `An administrator changed the email you log in with to ${input.email}.`,
        link: '/account',
      });
    }
  });
  res.json({ user: await loadUser(id) });
});

/** Sets a password the administrator chose; by default the person must replace it at the next sign-in. */
usersRouter.post('/:id/password', async (req, res) => {
  const actor = currentUser(req);
  const id = idParam.parse(req.params.id);
  if (id === actor.id) throw conflict('Change your own password under My account → Security.');
  const input = userPasswordSchema.parse(req.body);
  const target = await maybeOne<{ fullName: string }>(`SELECT u.full_name AS "fullName" FROM users u WHERE u.id = $1 AND ${NOT_DELETED}`, [id]);
  if (!target) throw notFound('User');
  const hash = await hashPassword(input.password);
  await tx(async (client) => {
    await query('UPDATE users SET password_hash = $2, must_change_password = $3 WHERE id = $1', [id, hash, input.mustChange], client);
    await revokeUserSessions(id, undefined, client);
    await audit(client, req, {
      action: 'user.password_set',
      entity: 'user',
      entityId: id,
      summary: `Set a new password for ${target.fullName}${input.mustChange ? ' (to be replaced at the next login)' : ''}`,
    });
  });
  res.json({ user: await loadUser(id) });
});

/** Issues a temporary password; the person must choose their own at the next sign-in. Signs them out everywhere. */
usersRouter.post('/:id/reset-password', async (req, res) => {
  const actor = currentUser(req);
  const id = idParam.parse(req.params.id);
  if (id === actor.id) throw conflict('Use My account → Security to change your own password.');
  const target = await maybeOne<{ fullName: string }>(`SELECT u.full_name AS "fullName" FROM users u WHERE u.id = $1 AND ${NOT_DELETED}`, [id]);
  if (!target) throw notFound('User');
  const temporaryPassword = generatePassword(16);
  const hash = await hashPassword(temporaryPassword);
  await tx(async (client) => {
    await query('UPDATE users SET password_hash = $2, must_change_password = true WHERE id = $1', [id, hash], client);
    await revokeUserSessions(id, undefined, client);
    await audit(client, req, { action: 'user.password_reset', entity: 'user', entityId: id, summary: `Issued a temporary password for ${target.fullName}` });
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ temporaryPassword, user: await loadUser(id) });
});

/** Ends every session of an account (a lost phone, a shared computer) without changing its password. */
usersRouter.post('/:id/sign-out', async (req, res) => {
  const actor = currentUser(req);
  const id = idParam.parse(req.params.id);
  if (id === actor.id) throw conflict('Use My account → Security to log out your other devices.');
  const target = await maybeOne<{ fullName: string }>(`SELECT u.full_name AS "fullName" FROM users u WHERE u.id = $1 AND ${NOT_DELETED}`, [id]);
  if (!target) throw notFound('User');
  const revoked = await tx(async (client) => {
    const n = await revokeUserSessions(id, undefined, client);
    await audit(client, req, { action: 'user.sign_out', entity: 'user', entityId: id, summary: `Signed ${target.fullName} out of ${n} session(s)` });
    return n;
  });
  res.json({ revoked });
});
