import { query, type Db } from '../db/pool.js';
import { slugify } from '../utils/sql.js';

/** Path segments of the destination API that a slug may not take (GET /api/destinations/<slug>). */
const RESERVED = new Set(['points', 'options', 'export', 'favorites', 'new']);

/**
 * A slug for a new row that no other row of the table uses: the first free one of the candidates
 * ("boracay-white-beach", then "boracay-white-beach-malay"), else the first candidate with a number appended.
 */
export async function uniqueSlug(
  db: Db,
  table: 'destinations' | 'articles' | 'events',
  candidates: string[],
  /** The row being renamed – its own slug does not count as taken. */
  excludeId?: number,
): Promise<string> {
  const slugs = [...new Set(candidates.map((c) => slugify(c)))].filter((s) => !RESERVED.has(s) && !/^\d+$/.test(s));
  const base = slugs[0] ?? 'item';
  // Table names come from the fixed union above.
  const taken = new Set(
    (
      await query<{ slug: string }>(
        `SELECT slug FROM ${table} WHERE (slug = ANY($1::text[]) OR slug LIKE $2) AND id IS DISTINCT FROM $3`,
        [slugs, `${base}-%`, excludeId ?? null],
        db,
      )
    ).map(
      (r) => r.slug,
    ),
  );
  const free = slugs.find((s) => !taken.has(s));
  if (free) return free;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}
