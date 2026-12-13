/**
 * The destination filters, kept in the URL so a filtered list or map can be bookmarked and shared. The list page and
 * the map read the same keys (and the same API filters), so switching between them keeps the selection.
 */
export const FILTER_KEYS = [
  'q',
  'theme',
  'category',
  'islandGroup',
  'region',
  'province',
  'grade',
  'activity',
  'month',
  'fee',
  'minRating',
  'pwd',
  'assessed',
  'status',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type Filters = Partial<Record<FilterKey, string>>;

export function readFilters(params: URLSearchParams): Filters {
  const f: Filters = {};
  for (const key of FILTER_KEYS) {
    const v = params.get(key);
    if (v) f[key] = v;
  }
  return f;
}

/** A comma list from the URL as an array, and back. */
export const listOf = <T extends string>(v: string | undefined): T[] => (v ? (v.split(',').filter(Boolean) as T[]) : []);
export const joinList = (v: readonly string[]): string | undefined => (v.length ? v.join(',') : undefined);

/** The URL after a filter change: empty values are removed and the list goes back to its first page. */
export function withFilters(params: URLSearchParams, patch: Filters): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === '') next.delete(k);
    else next.set(k, v);
  }
  next.delete('page');
  return next;
}

/** A patch that clears every filter except the search text. */
export const CLEAR_FILTERS: Filters = Object.fromEntries(FILTER_KEYS.filter((k) => k !== 'q').map((k) => [k, undefined]));

/** How many filters narrow the results (the search text and the publishing status are shown on their own). */
export const activeFilterCount = (f: Filters): number => FILTER_KEYS.filter((k) => k !== 'q' && k !== 'status' && f[k] !== undefined).length;

/** Query parameters for the API; `status` falls back to the area's scope (every status in the Admin Panel). */
export const filterQuery = (f: Filters, scope: 'all' | undefined): Record<string, string | undefined> => ({ ...f, status: f.status ?? scope });
