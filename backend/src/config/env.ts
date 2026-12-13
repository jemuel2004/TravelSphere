import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';

/** Walks up from this file to the backend package (works from src and from the compiled dist folder). */
function findBackendRoot(start: string): string {
  let dir = start;
  for (;;) {
    const pkgPath = path.join(dir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { name?: string };
        if (pkg.name === '@travelsphere/backend') return dir;
      } catch {
        // keep walking
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

/** The backend folder: holds `.env`, `database/migrations` and (by default) the `uploads` folder. */
export const BACKEND_ROOT = findBackendRoot(import.meta.dirname);

/** Loads `.env` without overriding variables that are already set in the environment. */
function loadDotEnv(): void {
  const file = path.join(BACKEND_ROOT, '.env');
  if (!fs.existsSync(file)) return;
  const parsed = parseEnv(fs.readFileSync(file, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
loadDotEnv();

const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

/**
 * CORS_ORIGINS: the frontend's web addresses, separated by commas or spaces. Pasted forms are tidied – quotes, a
 * missing https://, a trailing slash or a page path – and an entry that is not a web address is skipped with a
 * warning. A typo can therefore only make the API stricter; it never stops the API (or a deploy) from starting.
 * Warnings never repeat a skipped entry, in case a secret was pasted into the wrong setting.
 */
export function parseOrigins(raw: string, warn: (message: string) => void = console.warn): string[] {
  const list: string[] = [];
  for (const item of raw.split(/[\s,]+/)) {
    const value = item.replace(/^["']+|["']+$/g, '');
    if (!value) continue;
    let url: URL | null;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
      url = null;
    }
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname) {
      warn('[config] CORS_ORIGINS: skipped an entry that is not a web address (use e.g. https://travelsphere.vercel.app).');
      continue;
    }
    if (url.pathname !== '/' || url.search || url.hash) warn(`[config] CORS_ORIGINS: using ${url.origin} – only the address counts, not the page.`);
    if (!list.includes(url.origin)) list.push(url.origin);
  }
  return list;
}
const origins = z.string().transform((v) => parseOrigins(v));

/**
 * TRUST_PROXY – how much of X-Forwarded-For to believe:
 *   false  no proxy: the client is the address that connected
 *   true   one proxy in front (a platform's load balancer)
 *   2…9    that many proxies in front
 *   all    every proxy: the client is the left-most address. Only for an API reached through a proxy that overwrites
 *          X-Forwarded-For with the visitor's address – such as Vercel forwarding /api to this server.
 * Express reads the client address, the protocol and the host (X-Forwarded-Host) from these headers accordingly.
 */
const trustProxy = z
  .string()
  .trim()
  .toLowerCase()
  .refine((v) => /^(true|false|yes|no|all|[0-9])$/.test(v), 'Use false, true, a number of proxies (1–9) or all')
  .transform((v): boolean | number => {
    if (v === 'all') return true;
    if (v === 'true' || v === 'yes') return 1;
    if (v === 'false' || v === 'no' || v === '0') return false;
    return Number(v);
  });

/** Encrypted database connection: `verify` checks the server's certificate (recommended), `no-verify` does not. */
export type SslMode = 'off' | 'verify' | 'no-verify';
const sslMode = z
  .string()
  .trim()
  .toLowerCase()
  .refine((v) => /^(true|false|1|0|yes|no|no-verify)$/.test(v), 'Use true, false or no-verify')
  .transform((v): SslMode => (v === 'no-verify' ? 'no-verify' : v === 'true' || v === '1' || v === 'yes' ? 'verify' : 'off'));

const DB_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;

export interface DatabaseTarget {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  /** From the connection string's sslmode; undefined when it has none. */
  ssl: SslMode | undefined;
  /** The string pointed at Neon's connection pooler and was switched to the direct address. */
  switchedFromPooler: boolean;
}

/**
 * Reads a connection string such as postgresql://user:password@host:5432/database?sslmode=require (the form Neon,
 * Render and most providers give). Errors never repeat the string, so the password is not printed.
 */
export function parseDatabaseUrl(raw: string, name = 'DATABASE_URL'): DatabaseTarget {
  // Tolerate the other forms a dashboard offers for copying: a psql command, or an .env line, with quotes.
  const cleaned = raw
    .trim()
    .replace(/^psql\s+/i, '')
    .replace(/^[A-Z][A-Z0-9_]*=/, '')
    .replace(/^["']+|["']+$/g, '')
    .trim();
  let url: URL;
  try {
    url = new URL(cleaned);
  } catch {
    throw new Error(`${name} is not a valid connection string. It should look like postgresql://user:password@host/database`);
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') throw new Error(`${name} must start with postgresql://`);
  const hostname = url.hostname.replace(/^\[(.*)\]$/, '$1');
  if (!hostname) throw new Error(`${name} has no host name.`);
  const database = decodeURIComponent(url.pathname.replace(/^\//, '')) || 'postgres';
  if (!DB_NAME_PATTERN.test(database)) throw new Error(`The database name in ${name} may only contain letters, digits and underscores.`);
  const sslmode = url.searchParams.get('sslmode')?.toLowerCase();
  // Neon's pooled address (ep-…-pooler.…) runs PgBouncer in transaction mode, which drops the session features
  // TravelSphere relies on (the migration lock, the Philippine time zone). The direct address takes the same credentials.
  const host = hostname.replace(/^(ep-[a-z0-9-]+)-pooler(\.[a-z0-9.-]+\.neon\.tech)$/i, '$1$2');
  return {
    host,
    port: url.port ? Number(url.port) : 5432,
    database,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    ssl: !sslmode ? undefined : sslmode === 'disable' ? 'off' : sslmode === 'no-verify' ? 'no-verify' : 'verify',
    switchedFromPooler: host !== hostname,
  };
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  /** Web addresses of the frontend that may call this API with the visitor's session (CORS + CSRF allow-list). */
  CORS_ORIGINS: origins.optional(),
  /** Older name of CORS_ORIGINS, still accepted. */
  APP_ORIGINS: origins.optional(),
  TRUST_PROXY: trustProxy.default(false),
  COOKIE_SECURE: bool.optional(),
  /** `lax` when frontend and API share a site (same domain or subdomains); `none` when they are on different sites. */
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  /** One connection string for the whole database connection (hosting platforms); replaces the DB_* values below. */
  DATABASE_URL: z.string().optional(),
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().min(1).max(65_535).default(5432),
  DB_NAME: z.string().regex(DB_NAME_PATTERN, 'DB_NAME may only contain letters, digits and underscores').default('travelsphere'),
  DB_USER: z.string().min(1).default('postgres'),
  DB_PASSWORD: z.string().default(''),
  DB_SSL: sslMode.optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  /** `disk` (UPLOAD_DIR) or `database` (the stored_files table) – for hosts whose disk is wiped on every restart. */
  UPLOAD_STORAGE: z.enum(['disk', 'database']).default('disk'),
  UPLOAD_DIR: z.string().default('uploads'),
  MAX_UPLOAD_MB: z.coerce.number().min(1).max(50).default(10),
  SEED_ADMIN_EMAIL: z.string().default('admin@travelsphere.local'),
  SEED_ADMIN_NAME: z.string().default('TravelSphere Administrator'),
  SEED_ADMIN_PASSWORD: z.string().default(''),
  SEED_PHOTOS: bool.default(true),
  GEOCODER_USER_AGENT: z.string().default('TravelSphere/1.0 (self-hosted tourism GIS)'),
});

// Treat empty values in .env as "not set" so defaults apply.
const rawEnv = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v !== ''));
const parsed = envSchema.safeParse(rawEnv);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  • ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`\nInvalid TravelSphere configuration (check backend/.env, or the environment settings on your hosting platform):\n${lines}\n`);
  process.exit(1);
}
const env = parsed.data;

const cookieSecure = env.COOKIE_SECURE ?? env.NODE_ENV === 'production';
if (env.COOKIE_SAMESITE === 'none' && !cookieSecure) {
  console.error('\nInvalid TravelSphere configuration: COOKIE_SAMESITE=none requires HTTPS cookies (COOKIE_SECURE=true).\n');
  process.exit(1);
}

let fromUrl: DatabaseTarget | null = null;
if (env.DATABASE_URL) {
  try {
    fromUrl = parseDatabaseUrl(env.DATABASE_URL);
  } catch (err) {
    console.error(`\nInvalid TravelSphere configuration: ${(err as Error).message}\n`);
    process.exit(1);
  }
  if (fromUrl.switchedFromPooler) console.info("[db] DATABASE_URL uses Neon's connection pooler – connecting to the direct address instead.");
}

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  port: env.PORT,
  /**
   * Frontend origins allowed to call the API with credentials (CORS) and to send state-changing requests (CSRF),
   * besides the API's own origin. In development the Vite dev server (5173) and `vite preview` (4173).
   */
  allowedOrigins: env.CORS_ORIGINS ?? env.APP_ORIGINS ?? (env.NODE_ENV === 'production' ? [] : ['http://localhost:5173', 'http://localhost:4173']),
  /** Express "trust proxy": false, a number of proxies, or true for all of them (see TRUST_PROXY above). */
  trustProxy: env.TRUST_PROXY,
  /** Secure (HTTPS-only) session cookies; on by default in production. Browsers also accept them on http://localhost. */
  cookieSecure,
  cookieSameSite: env.COOKIE_SAMESITE,
  db: {
    host: fromUrl?.host ?? env.DB_HOST,
    port: fromUrl?.port ?? env.DB_PORT,
    database: fromUrl?.database ?? env.DB_NAME,
    user: fromUrl?.user || env.DB_USER,
    password: fromUrl?.password ?? env.DB_PASSWORD,
    // The connection string's sslmode wins, then DB_SSL.
    ssl: fromUrl?.ssl ?? env.DB_SSL ?? 'off',
    poolMax: env.DB_POOL_MAX,
    /** Settings come from DATABASE_URL (a hosting platform) rather than DB_HOST, DB_NAME, … in backend/.env. */
    fromUrl: fromUrl !== null,
  },
  uploadStorage: env.UPLOAD_STORAGE,
  uploadDir: path.resolve(BACKEND_ROOT, env.UPLOAD_DIR),
  maxUploadBytes: Math.round(env.MAX_UPLOAD_MB * 1024 * 1024),
  maxUploadMb: env.MAX_UPLOAD_MB,
  seed: { email: env.SEED_ADMIN_EMAIL, name: env.SEED_ADMIN_NAME, password: env.SEED_ADMIN_PASSWORD, photos: env.SEED_PHOTOS },
  userAgent: env.GEOCODER_USER_AGENT,
  version: '1.0.0',
} as const;

export type AppConfig = typeof config;
