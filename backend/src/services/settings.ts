/** System-wide settings stored in app_settings (currently the travel advisory shown on every public page). */
import type { Advisory } from '../../../shared/types.js';
import { maybeOne, query, type Db } from '../db/pool.js';

const ADVISORY = 'site.advisory';
let advisoryCache: { value: Advisory | null; at: number } | null = null;
/** Other API instances may change the advisory; re-read it at least once a minute. */
const CACHE_MS = 60_000;

function toAdvisory(value: unknown, updatedAt: string): Advisory | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.message !== 'string' || !v.message.trim()) return null;
  return {
    message: v.message,
    tone: v.tone === 'warning' ? 'warning' : 'info',
    link: typeof v.link === 'string' && v.link ? v.link : null,
    updatedAt,
  };
}

/** The current travel advisory, or null (cached). */
export async function getAdvisory(): Promise<Advisory | null> {
  if (advisoryCache && Date.now() - advisoryCache.at < CACHE_MS) return advisoryCache.value;
  const row = await maybeOne<{ value: unknown; updatedAt: string }>(
    'SELECT value, updated_at AS "updatedAt" FROM app_settings WHERE key = $1',
    [ADVISORY],
  );
  const value = row ? toAdvisory(row.value, new Date(row.updatedAt).toISOString()) : null;
  advisoryCache = { value, at: Date.now() };
  return value;
}

/** Sets the advisory, or clears it when the message is empty. Run inside a transaction. */
export async function setAdvisory(
  db: Db,
  input: { message: string | null; tone: 'info' | 'warning'; link: string | null },
  userId: number,
): Promise<void> {
  if (input.message) {
    await query(
      `INSERT INTO app_settings (key, value, updated_by) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [ADVISORY, JSON.stringify({ message: input.message, tone: input.tone, link: input.link }), userId],
      db,
    );
  } else {
    await query('DELETE FROM app_settings WHERE key = $1', [ADVISORY], db);
  }
  advisoryCache = null;
}
