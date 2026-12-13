import type { ImportDataset, ImportStatus } from '@shared/imports';
import type { Tone } from '@/components/ui/Badge';

export const STATUS_TONE: Record<ImportStatus, Tone> = {
  uploading: 'info',
  analyzing: 'info',
  ready: 'warning',
  committing: 'info',
  completed: 'success',
  failed: 'danger',
  cancelled: 'neutral',
  undone: 'neutral',
};

/** Where the records of each dataset are maintained. */
export const DATASET_ADMIN_PATH: Record<ImportDataset, string> = {
  destinations: '/admin/destinations',
  facilities: '/admin/facilities',
  places: '/admin/places',
  events: '/admin/events',
};

export const bytes = (n: number) =>
  n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

export const seconds = (ms: number) =>
  ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : ms < 120_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;

export const perSecond = (n: number, ms: number) => (ms > 0 ? Math.round((n * 1000) / ms) : 0);

/** Any cell or field value as display text. */
export function textOf(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  return JSON.stringify(value) ?? '';
}
