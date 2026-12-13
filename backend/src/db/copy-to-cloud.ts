/**
 * Copies this computer's TravelSphere database – and the photos in its uploads folder – to a database in the cloud (for
 * example Neon), so the deployed system starts with everything that exists locally: accounts, destinations, facilities,
 * assessments, reviews, trips, map layers, guides, events and photos.
 *
 *   1. Put the cloud database's connection string in backend/.env:   CLOUD_DATABASE_URL=postgresql://…
 *   2. npm run db:copy-to-cloud                  stops if the cloud database already has tables
 *      npm run db:copy-to-cloud -- --replace     replaces them (everything in the cloud database is lost)
 *
 * Uses pg_dump and pg_restore from the local PostgreSQL installation (PG_BIN may name their folder). The copy is one
 * transaction: if anything fails, the cloud database is left as it was. Nothing printed contains a password.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { config, parseDatabaseUrl } from '../config/env.js';
import { copyFolderToDatabase } from '../services/storage.js';
import { migrate } from './migrate.js';
import { describeConnectionError, pool, poolConfig, type ConnectionTarget } from './pool.js';

type Log = (msg: string) => void;

/** Tables compared after the copy (rows on this computer and in the cloud). */
const CHECKED_TABLES = [
  'users',
  'destinations',
  'photos',
  'facilities',
  'accessibility_assessments',
  'reviews',
  'favorites',
  'trips',
  'trip_stops',
  'suggestions',
  'articles',
  'events',
  'map_layers',
  'layer_features',
];

const describe = (t: ConnectionTarget) => `${t.user}@${t.host}:${t.port}/${t.database}`;
const lastLines = (text: string, n = 6) => text.trim().split(/\r?\n/).slice(-n).join('\n');

/** pg_dump / pg_restore: PG_BIN first, then the newest PostgreSQL in Program Files (Windows), then PATH. */
function findTool(name: 'pg_dump' | 'pg_restore'): { file: string; major: number } {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const candidates: string[] = [];
  if (process.env.PG_BIN) candidates.push(path.join(process.env.PG_BIN, exe));
  if (process.platform === 'win32') {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
      const root = base ? path.join(base, 'PostgreSQL') : '';
      if (!root || !fs.existsSync(root)) continue;
      const versions = fs.readdirSync(root).filter((v) => /^\d+(\.\d+)?$/.test(v)).sort((a, b) => Number(b) - Number(a));
      candidates.push(...versions.map((v) => path.join(root, v, 'bin', exe)));
    }
  }
  candidates.push(exe);
  for (const file of candidates) {
    if (file !== exe && !fs.existsSync(file)) continue;
    const probe = spawnSync(file, ['--version'], { encoding: 'utf8' });
    const major = Number(/(\d+)(?:\.\d+)?/.exec(probe.stdout ?? '')?.[1]);
    if (probe.status === 0 && major) return { file, major };
  }
  throw new Error(`${name} was not found. Install PostgreSQL's command-line tools, or set PG_BIN to their folder (e.g. C:\\Program Files\\PostgreSQL\\18\\bin).`);
}

/** Runs pg_dump / pg_restore against a database. The password travels in the environment, not on the command line. */
function runTool(file: string, args: string[], target: ConnectionTarget): { ok: boolean; output: string } {
  const result = spawnSync(file, [...args, '--host', target.host, '--port', String(target.port), '--username', target.user, '--dbname', target.database], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: {
      ...process.env,
      PGPASSWORD: target.password,
      // Encrypted like the API's own connection (whose certificate check has already passed at this point).
      PGSSLMODE: target.ssl === 'off' ? 'disable' : 'require',
      PGCONNECT_TIMEOUT: '30',
      PGAPPNAME: 'travelsphere-copy',
    },
  });
  return { ok: result.status === 0, output: `${result.stderr ?? ''}${result.error ? `\n${result.error.message}` : ''}` };
}

async function serverMajor(db: pg.Pool | pg.Client): Promise<number> {
  const row = (await db.query<{ v: string }>("SELECT current_setting('server_version_num') AS v")).rows[0];
  return Math.floor(Number(row?.v ?? 0) / 10_000);
}

async function countRows(db: pg.Pool | pg.Client): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const table of CHECKED_TABLES) {
    const exists = (await db.query<{ ok: boolean }>('SELECT to_regclass($1) IS NOT NULL AS ok', [`public.${table}`])).rows[0]?.ok;
    // Table names come from the fixed list above.
    if (exists) counts.set(table, Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)).rows[0]?.n ?? 0));
  }
  return counts;
}

/** Connects the way the API will (same settings), checks the time zone, and refuses a database that has tables. */
async function inspectCloud(cloud: ConnectionTarget, replace: boolean, log: Log): Promise<number> {
  const client = new pg.Client(poolConfig(cloud.database, cloud));
  try {
    await client.connect();
    const major = await serverMajor(client);
    const timeZone = (await client.query<{ TimeZone: string }>('SHOW TimeZone')).rows[0]?.TimeZone;
    if (timeZone !== 'Asia/Manila') log(`⚠ The cloud database ignores the API's time-zone setting (it uses ${timeZone}); dates would follow that zone.`);
    const tables = Number((await client.query<{ n: string }>("SELECT count(*) AS n FROM pg_tables WHERE schemaname = 'public'")).rows[0]?.n ?? 0);
    if (tables > 0 && !replace) {
      throw new Error(
        `The cloud database already has ${tables} table(s), so nothing was copied.\n` +
          "To overwrite it with this computer's data – everything in the cloud database is lost – run:\n  npm run db:copy-to-cloud -- --replace",
      );
    }
    return major;
  } finally {
    await client.end().catch(() => undefined);
  }
}

export async function copyToCloud(log: Log, { replace = false } = {}): Promise<void> {
  const raw = process.env.CLOUD_DATABASE_URL;
  if (!raw) {
    throw new Error(
      'Add the cloud database to backend/.env first:\n  CLOUD_DATABASE_URL=postgresql://…\n' +
        '(In Neon: your project → Connect → copy the connection string.) Then run this command again.',
    );
  }
  const parsed = parseDatabaseUrl(raw, 'CLOUD_DATABASE_URL');
  const cloud: ConnectionTarget = { ...parsed, ssl: parsed.ssl ?? 'verify' };
  const local: ConnectionTarget = config.db;
  if (cloud.host === local.host && cloud.port === local.port && cloud.database === local.database) {
    throw new Error("CLOUD_DATABASE_URL points to this computer's own database. Use the cloud database's connection string.");
  }
  const cloudError = (err: unknown) => new Error(describeConnectionError(err, cloud, 'CLOUD_DATABASE_URL'));

  log(`From: ${describe(local)} (this computer)`);
  log(`To:   ${describe(cloud)}${parsed.switchedFromPooler ? "  (direct address – Neon's pooler cannot restore)" : ''}`);
  const pgDump = findTool('pg_dump');
  const pgRestore = findTool('pg_restore');

  // 1. This computer's database, brought up to date so the copy has every table.
  const applied = await migrate(() => undefined);
  if (applied.length) log(`Updated this computer's database first (${applied.join(', ')}).`);
  const localMajor = await serverMajor(pool);
  if (pgDump.major < localMajor) {
    throw new Error(`pg_dump ${pgDump.major} is older than this computer's PostgreSQL ${localMajor}. Set PG_BIN to the bin folder of PostgreSQL ${localMajor}.`);
  }

  // 2. The cloud database: reachable with the API's own connection settings, and empty unless --replace.
  const cloudMajor = await inspectCloud(cloud, replace, log).catch((err: unknown) => {
    throw err instanceof Error && !(err as { code?: unknown }).code ? err : cloudError(err);
  });
  log(`PostgreSQL ${localMajor} → ${cloudMajor}`);
  if (cloudMajor < localMajor) log(`⚠ The cloud database runs an older PostgreSQL. If the copy fails, create it with PostgreSQL ${localMajor}.`);

  // 3. Dump and restore in one transaction.
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'travelsphere-copy-'));
  try {
    log('Copying the database…');
    const dumpFile = path.join(work, 'travelsphere.dump');
    const dump = runTool(pgDump.file, ['--format=custom', '--no-owner', '--no-acl', '--file', dumpFile], local);
    if (!dump.ok) throw new Error(`pg_dump failed:\n${lastLines(dump.output)}`);
    // Skip what a managed database does not let its users change: the public schema itself and extension comments.
    const list = spawnSync(pgRestore.file, ['--list', dumpFile], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (list.status !== 0) throw new Error(`pg_restore could not read the copy:\n${lastLines(list.stderr ?? '')}`);
    const entries = list.stdout.split(/\r?\n/).filter((line) => !/ (?:COMMENT - EXTENSION|SCHEMA - public|COMMENT - SCHEMA public) /.test(`${line} `));
    const listFile = path.join(work, 'restore.list');
    fs.writeFileSync(listFile, entries.join('\n'));
    const restore = runTool(
      pgRestore.file,
      ['--no-owner', '--no-acl', '--single-transaction', '--exit-on-error', ...(replace ? ['--clean', '--if-exists'] : []), '--use-list', listFile, dumpFile],
      cloud,
    );
    if (!restore.ok) {
      const hint = cloudMajor < localMajor ? `\nThe cloud database runs PostgreSQL ${cloudMajor}; create it with PostgreSQL ${localMajor} and try again.` : '';
      throw new Error(`pg_restore failed – the cloud database was left unchanged:\n${lastLines(restore.output)}${hint}`);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }

  // 4. Photos kept on disk here go into the cloud database's stored_files table (UPLOAD_STORAGE=database there).
  const cloudPool = new pg.Pool({ ...poolConfig(cloud.database, cloud), max: 2 });
  try {
    if (config.uploadStorage === 'disk') {
      log('Copying photos…');
      const files = await copyFolderToDatabase(config.uploadDir, cloudPool);
      log(`  ${files.copied} file(s), ${(files.bytes / 1024 / 1024).toFixed(1)} MB${files.skipped ? ` (${files.skipped} were already there)` : ''}`);
    }

    // 5. Same rows on both sides?
    const [here, there] = [await countRows(pool), await countRows(cloudPool)];
    const different = [...here].filter(([table, n]) => there.get(table) !== n);
    log('Rows (this computer → cloud):');
    for (const [table, n] of here) log(`  ${table.padEnd(18)} ${String(n).padStart(6)} → ${String(there.get(table) ?? 0).padStart(6)}`);
    const storedFiles = Number((await cloudPool.query<{ n: string }>('SELECT count(*) AS n FROM stored_files')).rows[0]?.n ?? 0);
    log(`  ${'photo files'.padEnd(18)} ${''.padStart(6)}   ${String(storedFiles).padStart(6)}`);
    if (different.length) throw new Error(`The copy differs for: ${different.map(([t]) => t).join(', ')}. Run it again with --replace.`);
  } catch (err) {
    throw err instanceof Error && !(err as { code?: unknown }).code ? err : cloudError(err);
  } finally {
    await cloudPool.end().catch(() => undefined);
  }

  log('\n✔ The cloud database now has a copy of this computer\'s data.');
  log('  Use the same connection string as DATABASE_URL for the API (Render), with UPLOAD_STORAGE=database.');
}
