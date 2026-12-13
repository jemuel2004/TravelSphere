import type { NextFunction, Request, Response } from 'express';
import { PERMISSIONS, can, type Permission } from '../../../shared/permissions.js';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly fields?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, fields?: Record<string, string[]>) =>
  new HttpError(400, message, 'BAD_REQUEST', fields);
export const unauthorized = (message = 'Please log in to continue') => new HttpError(401, message, 'UNAUTHENTICATED');
export const forbidden = (message = 'You do not have permission to do that') => new HttpError(403, message, 'FORBIDDEN');
export const notFound = (what = 'The requested item') => new HttpError(404, `${what} was not found`, 'NOT_FOUND');
export const conflict = (message: string) => new HttpError(409, message, 'CONFLICT');

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) throw unauthorized();
  next();
}

/**
 * Allows signed-in users whose role has the permission (shared/permissions.ts – the same table the Admin Panel shows
 * under Users → Roles & permissions). Visitors get 401, other roles 403 naming what is missing.
 */
export const requirePermission =
  (permission: Permission) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw unauthorized();
    if (!can(req.user.role, permission)) throw forbidden(`Your role does not allow this: ${PERMISSIONS[permission].label.toLowerCase()}.`);
    next();
  };

/** Returns the signed-in user or throws 401 (narrows the type inside handlers). */
export function currentUser(req: Request) {
  if (!req.user) throw unauthorized();
  return req.user;
}

/** Parses a JSON string field from a multipart form. */
export function parseJsonField(value: unknown, field = 'data'): unknown {
  if (typeof value !== 'string' || value.length === 0) throw badRequest(`Missing "${field}" field`);
  try {
    return JSON.parse(value) as unknown;
  } catch {
    throw badRequest(`The "${field}" field is not valid JSON`);
  }
}

export const clientIp = (req: Request): string | null => req.ip ?? req.socket.remoteAddress ?? null;
