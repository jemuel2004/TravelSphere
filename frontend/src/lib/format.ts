const LOCALE = 'en-PH';

const numberFmt = new Intl.NumberFormat(LOCALE);
const compactFmt = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: 1 });
const dateFmt = new Intl.DateTimeFormat(LOCALE, { year: 'numeric', month: 'short', day: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat(LOCALE, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const timeFmt = new Intl.DateTimeFormat(LOCALE, { hour: 'numeric', minute: '2-digit' });
const monthFmt = new Intl.DateTimeFormat(LOCALE, { month: 'short', year: 'numeric' });
const relFmt = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });

/** Parses ISO strings; plain dates (YYYY-MM-DD) are treated as local calendar dates. */
export function toDate(value: string | Date): Date {
  if (value instanceof Date) return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y!, m! - 1, d);
  }
  return new Date(value);
}

export const fmt = {
  number: (v: number | null | undefined, digits?: number) =>
    v == null ? '–' : digits == null ? numberFmt.format(v) : v.toLocaleString(LOCALE, { maximumFractionDigits: digits }),
  compact: (v: number | null | undefined) => (v == null ? '–' : Math.abs(v) < 10_000 ? numberFmt.format(Math.round(v)) : compactFmt.format(v)),
  percent: (v: number | null | undefined, digits = 0) => (v == null ? '–' : `${(v * 100).toFixed(digits)}%`),
  date: (v: string | Date | null | undefined) => (v ? dateFmt.format(toDate(v)) : '–'),
  dateTime: (v: string | Date | null | undefined) => (v ? dateTimeFmt.format(toDate(v)) : '–'),
  time: (v: string | Date | null | undefined) => (v ? timeFmt.format(toDate(v)) : '–'),
  month: (v: string | Date) => monthFmt.format(typeof v === 'string' && /^\d{4}-\d{2}$/.test(v) ? toDate(`${v}-01`) : toDate(v)),
  relative: (v: string | Date | null | undefined) => {
    if (!v) return '–';
    const diffSec = (toDate(v).getTime() - Date.now()) / 1000;
    const abs = Math.abs(diffSec);
    if (abs < 60) return 'just now';
    if (abs < 3600) return relFmt.format(Math.round(diffSec / 60), 'minute');
    if (abs < 86_400) return relFmt.format(Math.round(diffSec / 3600), 'hour');
    if (abs < 86_400 * 30) return relFmt.format(Math.round(diffSec / 86_400), 'day');
    if (abs < 86_400 * 365) return relFmt.format(Math.round(diffSec / (86_400 * 30)), 'month');
    return relFmt.format(Math.round(diffSec / (86_400 * 365)), 'year');
  },
  /** "Jan 15 – 19, 2027", "Dec 30, 2026 – Jan 2, 2027", or one date when both are the same day. */
  dateRange: (from: string, to: string) => (from === to ? dateFmt.format(toDate(from)) : dateFmt.formatRange(toDate(from), toDate(to))),
  plural: (n: number, one: string, many = `${one}s`) => `${numberFmt.format(n)} ${n === 1 ? one : many}`,
};

/** Today's date in the user's timezone as YYYY-MM-DD. */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** <input type="datetime-local"> value ↔ ISO string with offset. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fromLocalInput(value: string): string {
  return value ? new Date(value).toISOString() : '';
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}
