/** Collects the values of a parameterised query: `p.add(value)` returns its placeholder ($1, $2, …). */
export class Params {
  readonly values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

/** Escapes LIKE/ILIKE wildcards (and the escape character) in user input. */
export const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/** User input as a "contains" pattern for LIKE/ILIKE: % … %. */
export const likePattern = (value: string): string => `%${escapeLike(value)}%`;

/** URL-friendly slug ("Chocolate Hills Complex" → "chocolate-hills-complex"); accents are dropped, ñ becomes n. */
export function slugify(text: string, max = 80): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    // Apostrophes join their word ("Juan’s" → "juans", not "juan-s").
    .replace(/['\u2019\u02bc]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
  return slug || 'item';
}
