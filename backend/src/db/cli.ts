/**
 * Database command line:
 *   create          create the database (if missing)
 *   migrate         apply pending SQL migrations from database/migrations
 *   seed            add the first administrator and load the open data in data/open-data (destinations, facilities,
 *                   places, boundaries) plus the starter guides and festivals
 *   setup           create + migrate + seed
 *   status          show connection details, migrations and row counts
 *   recompute       recompute the accessibility score of every destination
 *   admin-password  set a new password for the administrator (recovery when it is lost)
 *   copy-to-cloud   copy this database and its photos to CLOUD_DATABASE_URL (e.g. Neon)   [--replace]
 *   import          import a file of destinations, facilities, places or events (as Admin Panel → Import data does)
 *                   import <dataset> <file> [--preset id] [--source name] [--entry file-in-zip] [--sheet n]
 *                          [--mapping mapping.json] [--publish] [--skip-existing] [--no-photos] [--check]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { IMPORT_DATASET_INFO, IMPORT_DATASETS, importMappingSchema, type ImportDataset } from '../../../shared/imports.js';
import { config } from '../config/env.js';
import { recomputeAccess } from '../services/access.js';
import { copyToCloud } from './copy-to-cloud.js';
import { createDatabase, migrate, migrationStatus } from './migrate.js';
import { describeConnectionError, pool, query } from './pool.js';
import { importFile } from '../services/imports/run-file.js';
import { resetAdminPassword, seedReference } from './seed/reference.js';

const log = (msg: string) => console.info(msg);
const [command = 'help', ...flags] = process.argv.slice(2);

async function status(): Promise<void> {
  log(`Database: ${config.db.user}@${config.db.host}:${config.db.port}/${config.db.database}`);
  const version = await query<{ v: string }>('SELECT version() AS v');
  log(`Server:   ${version[0]?.v.split(',')[0] ?? 'unknown'}`);
  log('Migrations:');
  for (const m of await migrationStatus()) log(`  ${m.applied ? '✔' : '·'} ${m.version}${m.appliedAt ? `  (${m.appliedAt})` : '  pending'}`);
  const tables = [
    'users',
    'destinations',
    'photos',
    'facilities',
    'accessibility_assessments',
    'reviews',
    'trips',
    'suggestions',
    'articles',
    'events',
    'map_layers',
    'places',
    'import_jobs',
  ];
  log('Rows:');
  for (const t of tables) {
    const exists = await query<{ ok: boolean }>('SELECT to_regclass($1) IS NOT NULL AS ok', [`public.${t}`]);
    if (!exists[0]?.ok) continue;
    const rows = await query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`);
    log(`  ${t.padEnd(26)} ${rows[0]?.n ?? 0}`);
  }
}

const IMPORT_USAGE = `Usage: npm run db:import -- <${IMPORT_DATASETS.join('|')}> <file> [options]
  --preset <id>        column mapping of a known dataset (osm-hot, ourairports; found automatically when the columns match)
  --mapping <file>     a column mapping saved as JSON (as the Admin Panel builds it)
  --source <name>      where the records come from (stored with each record's id in that source)
  --entry <name>       the file to read inside a .zip (default: the largest readable one)
  --sheet <n>          the worksheet of an Excel workbook (1 = the first)
  --publish            publish new destinations and events (otherwise they are drafts)
  --skip-existing      leave records that are already stored as they are (default: update them)
  --no-photos          do not download photos given by address
  --check              compare with the database and report only – nothing is changed`;

const VALUE_FLAGS = new Set(['preset', 'mapping', 'source', 'entry', 'sheet']);

function parseFlags(args: string[]): { positional: string[]; opts: Map<string, string | true> } {
  const positional: string[] = [];
  const opts = new Map<string, string | true>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const [key = '', value] = arg.slice(2).split(/=(.*)/s, 2);
    if (value !== undefined) opts.set(key, value);
    else if (VALUE_FLAGS.has(key) && args[i + 1] !== undefined && !args[i + 1]!.startsWith('--')) opts.set(key, args[++i]!);
    else opts.set(key, true);
  }
  return { positional, opts };
}

async function importCommand(args: string[]): Promise<void> {
  const { positional, opts } = parseFlags(args);
  const [dataset, file] = positional;
  const unknown = [...opts.keys()].filter((k) => !VALUE_FLAGS.has(k) && !['publish', 'skip-existing', 'no-photos', 'check'].includes(k));
  if (!dataset || !(IMPORT_DATASETS as readonly string[]).includes(dataset) || !file || unknown.length) {
    if (unknown.length) log(`Unknown option(s): ${unknown.map((k) => `--${k}`).join(', ')}`);
    log(IMPORT_USAGE);
    process.exitCode = 1;
    return;
  }
  const text = (key: string) => {
    const v = opts.get(key);
    if (v === true) throw new Error(`--${key} needs a value.`);
    return v;
  };
  // npm runs workspace scripts in the workspace folder: resolve paths from where the command was typed.
  const base = process.env.INIT_CWD ?? process.cwd();
  const mappingFile = text('mapping');
  const mapping = mappingFile ? importMappingSchema.parse(JSON.parse(await fs.readFile(path.resolve(base, mappingFile), 'utf8'))) : undefined;
  const sheet = text('sheet');
  const source = text('source');
  const ds = dataset as ImportDataset;
  const info = IMPORT_DATASET_INFO[ds];
  log(`${opts.has('check') ? 'Checking' : 'Importing'} ${info.many}…`);
  const r = await importFile({
    dataset: ds,
    file: path.resolve(base, file),
    preset: text('preset'),
    mapping,
    entry: text('entry'),
    sheet: sheet ? Math.max(0, Number.parseInt(sheet, 10) - 1) : undefined,
    options: {
      ...(source ? { source } : {}),
      publish: opts.has('publish'),
      onDuplicate: opts.has('skip-existing') ? 'skip' : 'update',
      fetchPhotos: !opts.has('no-photos'),
    },
    actor: { id: null, role: 'admin' },
    checkOnly: opts.has('check'),
    log,
  });
  const n = (v: number) => v.toLocaleString('en-PH');
  log(`  Rows read ${n(r.rowsRead)} · filtered out ${n(r.rowsFiltered)} · not valid ${n(r.rowsRejected)} · checked ${n(r.rowsStaged)}`);
  if (r.analysis) {
    const a = r.analysis;
    log(`  New ${n(a.newRows)} · already stored ${n(a.existing)} · repeated in the file ${n(a.duplicates)} · outside the Philippines' areas ${n(a.unplaced)}`);
  }
  if (r.status === 'completed') {
    log(`✔ Import ${r.jobId}: ${n(r.inserted)} added, ${n(r.updated)} updated, ${n(r.skipped)} skipped (read ${(r.readMs / 1000).toFixed(1)} s, saved ${((r.mergeMs ?? 0) / 1000).toFixed(1)} s).`);
    if (r.photos) log(`  Photos: ${n(r.photos.stored)} downloaded${r.photos.failed ? `, ${n(r.photos.failed)} could not be downloaded` : ''}.`);
  } else if (opts.has('check') && r.analysis) {
    log(`✔ Checked – nothing was changed.`);
  } else {
    log(`✖ Import ${r.jobId} ${r.status}: ${r.message ?? 'see the Admin Panel for details.'}`);
    process.exitCode = 1;
  }
  const errors = r.issues.filter((i) => i.level === 'error').slice(0, 5);
  for (const i of errors) log(`    row ${i.row}: ${i.field} ${i.message}${i.value ? ` (“${i.value}”)` : ''}`);
}

async function main(): Promise<void> {
  switch (command) {
    case 'create':
      await createDatabase(log);
      break;
    case 'migrate': {
      log('Applying migrations…');
      const applied = await migrate(log);
      log(applied.length ? `Done – ${applied.length} migration(s) applied.` : 'Database is up to date.');
      break;
    }
    case 'seed':
      log('Seeding starter data…');
      await seedReference(log);
      break;
    case 'setup':
      log(`Setting up ${config.db.database} on ${config.db.host}:${config.db.port}…`);
      await createDatabase(log);
      log('Applying migrations…');
      await migrate(log);
      log('Seeding starter data…');
      await seedReference(log);
      log('\nAll set. Start the app with: npm run dev');
      break;
    case 'status':
      await status();
      break;
    case 'recompute': {
      const n = await recomputeAccess(pool);
      log(`Accessibility recomputed for ${n} destination(s).`);
      break;
    }
    case 'admin-password':
      log('Resetting the administrator password…');
      await resetAdminPassword(log);
      break;
    case 'copy-to-cloud':
      log('Copying TravelSphere to the cloud database…');
      await copyToCloud(log, { replace: flags.includes('--replace') });
      break;
    case 'import':
      await importCommand(flags);
      break;
    default:
      log('Usage: tsx src/db/cli.ts <create|migrate|seed|setup|status|recompute|admin-password|copy-to-cloud|import> [options]');
      process.exitCode = command === 'help' ? 0 : 1;
  }
}

try {
  await main();
  await pool.end();
} catch (err) {
  const { code, message = '' } = err as { code?: string; message?: string };
  // pg reports some connection failures without a code (missing password, connect timeout).
  const connectionProblem = !!code || /\bSASL\b|client password must be|Connection terminated|timeout expired/i.test(message);
  // Exit as soon as the message is written: a connection that failed authentication can otherwise stay
  // half-open (keeping Node alive) until the server's authentication timeout.
  process.stderr.write(`\n✖ ${connectionProblem ? describeConnectionError(err) : message}\n\n`, () => process.exit(1));
}
