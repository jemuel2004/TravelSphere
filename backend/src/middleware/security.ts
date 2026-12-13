import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config/env.js';
import { SESSION_COOKIE, readCookie } from '../services/session.js';
import { HttpError } from '../utils/http.js';

export function requestId(req: Request, res: Response, next: NextFunction): void {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
}

/**
 * CORS for a frontend hosted on another origin (for example https://travelsphere.example.ph calling
 * https://api.travelsphere.example.ph). Only origins listed in CORS_ORIGINS get access – with credentials, so the
 * session cookie works. Requests from any other origin receive no CORS headers, so browsers block them.
 */
export function cors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.get('origin');
  if (!origin) return next();
  res.vary('Origin');
  const allowed = config.allowedOrigins.includes(origin);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, Content-Disposition, Retry-After');
  }
  if (req.method === 'OPTIONS') {
    if (allowed) {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
      // Content-Encoding: import batches are sent gzip-compressed.
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Content-Encoding, Accept');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    res.status(204).end();
    return;
  }
  next();
}

/**
 * What an account that still has to finish its first sign-in may use: the setup step itself, signing out – and
 * deleting the account, so someone given an account they do not want can refuse it without consenting first.
 */
const SETUP_ALLOWED = new Set([
  'GET /auth/me',
  'POST /auth/logout',
  'POST /auth/logout-all',
  'POST /account/password',
  'DELETE /account',
  'GET /config',
  'GET /health',
  'GET /health/live',
]);

/**
 * Accounts signed in with a temporary password from an administrator (or added by one, without their own privacy
 * consent yet) can do nothing else until they have chosen their own password – enforced here, not only in the app.
 */
export function accountSetupGate(req: Request, _res: Response, next: NextFunction): void {
  if (req.user && (req.user.mustChangePassword || req.user.needsConsent) && !SETUP_ALLOWED.has(`${req.method} ${req.path}`)) {
    throw new HttpError(403, 'Choose your own password to finish setting up your account.', 'ACCOUNT_SETUP_REQUIRED');
  }
  next();
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * CSRF protection for cookie-authenticated requests: state-changing requests must come from an allowed origin
 * (the API's own origin or CORS_ORIGINS). The session cookie's SameSite setting (COOKIE_SAMESITE, Lax by default)
 * is a second line of defence.
 */
export function originCheck(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = originOf(req.get('origin')) ?? originOf(req.get('referer'));
  const hasSession = readCookie(req, SESSION_COOKIE) !== null;
  if (!origin) {
    if (hasSession) throw new HttpError(403, 'Request blocked: missing origin', 'BAD_ORIGIN');
    return next();
  }
  // The API's own origin as the visitor sees it. Behind a trusted proxy (TRUST_PROXY) Express takes the protocol and
  // host from X-Forwarded-Proto and X-Forwarded-Host – e.g. the Vercel site that forwards /api to this server.
  const self = `${req.protocol}://${req.host ?? ''}`;
  if (origin !== self && !config.allowedOrigins.includes(origin)) {
    throw new HttpError(403, 'Request blocked: origin not allowed', 'BAD_ORIGIN');
  }
  next();
}
