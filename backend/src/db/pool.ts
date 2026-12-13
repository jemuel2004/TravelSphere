import pg from 'pg';
import { config, type SslMode } from '../config/env.js';

// Return BIGINT (counts, audit ids) and NUMERIC as JS numbers – all values used here fit safely.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));
// Keep DATE as 'YYYY-MM-DD' strings so calendar dates never shift with the server time zone.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

/** The server to connect to: this app's database, or another one (copying data to the cloud). */
export interface ConnectionTarget {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: SslMode;
}

/** TLS for pg: `verify` checks the certificate against the host name (managed databases such as Neon). */
export function sslOptions(mode: SslMode): pg.PoolConfig['ssl'] {
  if (mode === 'verify') return { rejectUnauthorized: true };
  if (mode === 'no-verify') return { rejectUnauthorized: false };
  return undefined;
}

export function poolConfig(database = config.db.database, target: ConnectionTarget = config.db): pg.PoolConfig {
  return {
    host: target.host,
    port: target.port,
    database,
    user: target.user,
    password: target.password || undefined,
    ssl: sslOptions(target.ssl),
    max: config.db.poolMax,
    idleTimeoutMillis: 30_000,
    // Room for a database that scales to zero when idle (Neon) to start again.
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
    application_name: 'travelsphere',
    // Philippine time for calendar logic (today, upcoming events, review and assessment dates) and a 30-second limit per
    // statement. Both travel as startup options, which Neon's proxy passes on to PostgreSQL (it drops a separate
    // statement_timeout startup parameter).
    options: '-c TimeZone=Asia/Manila -c statement_timeout=30000',
  };
}

export const pool = new pg.Pool(poolConfig());
pool.on('error', (err) => console.error('[db] idle client error:', err.message));

export type Db = pg.Pool | pg.PoolClient;
export type Row = pg.QueryResultRow;

export async function query<T extends Row = Row>(text: string, params: unknown[] = [], db: Db = pool): Promise<T[]> {
  const result = await db.query<T>(text, params);
  return result.rows;
}

export async function maybeOne<T extends Row = Row>(text: string, params: unknown[] = [], db: Db = pool): Promise<T | null> {
  const rows = await query<T>(text, params, db);
  return rows[0] ?? null;
}

export async function one<T extends Row = Row>(text: string, params: unknown[] = [], db: Db = pool): Promise<T> {
  const row = await maybeOne<T>(text, params, db);
  if (!row) throw new Error('Expected a row but the query returned none');
  return row;
}

/** Runs `fn` inside a transaction; rolls back on any error. */
export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Translates low-level connection failures into actionable messages. `setting` names where the connection details
 * come from (DATABASE_URL on a hosting platform, backend/.env otherwise). Never includes the password.
 */
export function describeConnectionError(
  err: unknown,
  target: ConnectionTarget = config.db,
  setting = config.db.fromUrl ? 'DATABASE_URL' : null,
): string {
  const e = err as { code?: string; message?: string };
  const where = `${target.user}@${target.host}:${target.port}/${target.database}`;
  const message = e.message ?? String(err);
  if (/certificate|self[- ]signed/i.test(message)) {
    return `The database's SSL certificate could not be verified (${where}). If your provider uses its own certificates, set DB_SSL=no-verify.`;
  }
  if (/does not support SSL|SSL off|insecure|sslmode/i.test(message)) {
    return `The database at ${target.host} ${/does not support SSL/i.test(message) ? 'does not accept SSL – remove sslmode or set DB_SSL=false' : 'requires SSL – add ?sslmode=require to the connection string or set DB_SSL=true'}.`;
  }
  if (setting) {
    // A connection string from a hosting dashboard: point at the string, not at local PostgreSQL.
    switch (e.code) {
      case 'ENOTFOUND':
      case 'EAI_AGAIN':
        return `Cannot find the database server "${target.host}". Check the host name in ${setting}.`;
      case 'ECONNREFUSED':
      case 'ETIMEDOUT':
        return `Cannot reach the database at ${target.host}:${target.port}. Check ${setting} and that the database is running.`;
      case '28P01':
      case '28000':
        return `The database rejected the user name or password in ${setting}. Copy the connection string again from your provider.`;
      case '3D000':
        return `Database "${target.database}" does not exist. Check the database name at the end of ${setting}.`;
      default:
        return /SASL|password/.test(message) ? `${setting} has no password.` : `Database error for ${where}: ${message}`;
    }
  }
  switch (e.code) {
    case 'ECONNREFUSED':
      return `Cannot reach PostgreSQL at ${target.host}:${target.port}. Is the PostgreSQL service running?`;
    case 'ENOTFOUND':
      return `Cannot find the database server "${target.host}". Check DB_HOST in backend/.env.`;
    case '28P01':
      return `PostgreSQL rejected the password for "${target.user}". Set DB_PASSWORD in backend/.env to the password you use in pgAdmin.`;
    case '3D000':
      return `Database "${target.database}" does not exist yet. Run: npm run db:setup`;
    case '28000':
      return /role .+ does not exist/.test(message)
        ? `The PostgreSQL user "${target.user}" does not exist. Check DB_USER in backend/.env (normally postgres).`
        : `PostgreSQL refused the connection for ${where} (check pg_hba.conf and DB_USER).`;
    default:
      if (message.includes('SASL') || message.includes('password')) {
        return `PostgreSQL requires a password for "${target.user}". Set DB_PASSWORD in backend/.env.`;
      }
      return `Database error for ${where}: ${message}`;
  }
}
