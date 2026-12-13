import type { ZodError } from 'zod';
import { ApiError } from '@/services/api';

/** First message per field path from a Zod error (e.g. "measurement.dbhCm"). */
export function zodErrors(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_form';
    out[key] ??= issue.message;
  }
  return out;
}

/** Field errors returned by the API, flattened to the first message per path. */
export function apiFieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiError) || !err.fields) return {};
  return Object.fromEntries(Object.entries(err.fields).map(([k, v]) => [k, v[0] ?? 'Invalid value']));
}

/** Converts input strings to numbers for react-hook-form (`setValueAs`); empty → null. */
export const asNumber = (v: unknown): number | null => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Empty strings from optional inputs become null. */
export const asOptionalText = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' ? null : t;
};

/** Optional numeric id from a <select> value ("" → null). */
export const asOptionalId = (v: unknown): number | null => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
