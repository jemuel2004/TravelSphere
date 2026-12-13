import { createApp } from './app.js';
import { config } from './config/env.js';
import { migrationStatus } from './db/migrate.js';
import { describeConnectionError, pool } from './db/pool.js';
import { cleanupImports, recoverImports } from './services/imports/engine.js';
import { purgeExpiredSessions } from './services/session.js';
import { prepareStorage } from './services/storage.js';

async function start(): Promise<void> {
  const fail = (message: string) => process.stderr.write(`\n✖ ${message}\n\n`, () => process.exit(1));
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    return void fail(describeConnectionError(err));
  }

  const migrations = await migrationStatus();
  const pending = migrations.filter((m) => !m.applied).length;
  if (pending === migrations.length) return void fail('The database has no TravelSphere tables yet. Run: npm run db:setup');
  if (pending > 0) console.warn(`⚠ ${pending} database migration(s) pending – run: npm run db:migrate`);

  try {
    await prepareStorage();
  } catch (err) {
    return void fail((err as Error).message);
  }
  // Imports that were running when the server last stopped did not finish: mark them so they can be read again.
  if (pending === 0) await recoverImports().catch((err: unknown) => console.warn('⚠ Could not check unfinished imports:', (err as Error).message));
  const app = createApp();
  const server = app.listen(config.port, () => {
    const photos = config.uploadStorage === 'database' ? 'photos in the database' : `photos in ${config.uploadDir}`;
    console.info(`TravelSphere API listening on port ${config.port} (${config.env}, ${photos})`);
  });

  const purge = setInterval(() => {
    void purgeExpiredSessions().catch(() => undefined);
    if (pending === 0) void cleanupImports().catch(() => undefined);
  }, 60 * 60 * 1000);
  purge.unref();

  const shutdown = (signal: string) => {
    console.info(`${signal} received – shutting down…`);
    server.close(() => {
      void pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void start();
