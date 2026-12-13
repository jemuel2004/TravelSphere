import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { BACKEND_ROOT, config } from '../config/env.js';
import { pool, poolConfig } from './pool.js';

export const MIGRATIONS_DIR = path.join(BACKEND_ROOT, 'database', 'migrations');
const LOCK_KEY = 7_274_011; // arbitrary advisory-lock id so two migrators never run at once

type Log = (msg: string) => void;

export interface MigrationFile {
  version: string;
  file: string;
  sql: string;
  checksum: string;
}

export async function readMigrations(): Promise<MigrationFile[]> {
  const files = (await fs.readdir(MIGRATIONS_DIR)).filter((f) => /^\d{3}_[\w-]+\.sql$/.test(f)).sort();
  return Promise.all(
    files.map(async (file) => {
      const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      const checksum = createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
      return { version: file.replace(/\.sql$/, ''), file, sql, checksum };
    }),
  );
}

/** Creates the database if it does not exist (connects to the `postgres` maintenance database). */
export async function createDatabase(log: Log = console.info): Promise<boolean> {
  const client = new pg.Client({ ...poolConfig('postgres') });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [config.db.database]);
    if (exists.rowCount) {
      log(`Database "${config.db.database}" already exists.`);
      return false;
    }
    // Identifiers cannot be parameterised; DB_NAME is validated against ^[a-zA-Z_][a-zA-Z0-9_]*$ in config.
    await client.query(`CREATE DATABASE "${config.db.database}" ENCODING 'UTF8' TEMPLATE template0`).catch((err: unknown) => {
      if ((err as { code?: string }).code !== '42501') throw err;
      throw new Error(
        `The PostgreSQL user "${config.db.user}" is not allowed to create databases. Create the database "${config.db.database}" ` +
          `in pgAdmin first (owner: ${config.db.user}), or run the setup once with DB_USER=postgres.`,
      );
    });
    log(`Created database "${config.db.database}".`);
    return true;
  } finally {
    await client.end();
  }
}

export async function migrate(log: Log = console.info): Promise<string[]> {
  const migrations = await readMigrations();
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version     text PRIMARY KEY,
        checksum    text NOT NULL,
        applied_at  timestamptz NOT NULL DEFAULT now()
      )`);
    const done = new Map(
      (await client.query<{ version: string; checksum: string }>('SELECT version, checksum FROM schema_migrations')).rows.map(
        (r) => [r.version, r.checksum],
      ),
    );
    for (const m of migrations) {
      const previous = done.get(m.version);
      if (previous) {
        if (previous !== m.checksum) {
          throw new Error(
            `Migration ${m.file} was changed after it was applied. Never edit applied migrations – add a new file instead.`,
          );
        }
        continue;
      }
      log(`  → applying ${m.file}`);
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [m.version, m.checksum]);
        await client.query('COMMIT');
        applied.push(m.version);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new Error(`Migration ${m.file} failed: ${(err as Error).message}`, { cause: err });
      }
    }
    return applied;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}

export async function migrationStatus(): Promise<{ version: string; applied: boolean; appliedAt: string | null }[]> {
  const migrations = await readMigrations();
  const table = await pool.query<{ exists: boolean }>("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists");
  const rows = table.rows[0]?.exists
    ? (await pool.query<{ version: string; applied_at: Date }>('SELECT version, applied_at FROM schema_migrations')).rows
    : [];
  const map = new Map(rows.map((r) => [r.version, r.applied_at.toISOString()]));
  return migrations.map((m) => ({ version: m.version, applied: map.has(m.version), appliedAt: map.get(m.version) ?? null }));
}

export async function pendingMigrationCount(): Promise<number> {
  return (await migrationStatus()).filter((m) => !m.applied).length;
}
