/** Helpers for thematic map layers (canvas-rendered, so colours must be concrete values). */

export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#c2410c';
}

/** The 5-step ordinal ramp for the current theme (validated light / dark steps). */
export function sequentialRamp(): string[] {
  return [1, 2, 3, 4, 5].map((i) => cssVar(`--seq-${i}`));
}

/** Quantile class breaks (upper bounds) for up to 5 classes over the values that are known and above zero. */
export function quantileBreaks(values: (number | null)[], classes = 5): number[] {
  const sorted = values.filter((v): v is number => v != null && v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const breaks: number[] = [];
  for (let i = 1; i <= classes; i++) {
    const v = sorted[Math.min(sorted.length - 1, Math.ceil((i / classes) * sorted.length) - 1)]!;
    if (breaks.at(-1) !== v) breaks.push(v);
  }
  return breaks;
}

/** Ramp step (0–4) for class `i` of `n`, spreading few classes across the full ramp. */
export const rampIndex = (i: number, n: number): number => (n <= 1 ? 4 : Math.round((i * 4) / (n - 1)));

/** The class of a value (-1: no value). */
export function classIndex(value: number | null | undefined, breaks: number[]): number {
  if (value == null || value <= 0) return -1;
  const i = breaks.findIndex((b) => value <= b);
  return i === -1 ? breaks.length - 1 : i;
}

const num = (v: number, digits: number) => v.toLocaleString('en-PH', { maximumFractionDigits: digits });

/**
 * Legend rows for the breaks: "1–3", "4–10" … for counts; "up to 2.5", "2.6–3.8" … for averages and densities
 * (`digits` decimals).
 */
export function breakLabels(breaks: number[], digits = 0): string[] {
  const step = 10 ** -digits;
  return breaks.map((b, i) => {
    if (i === 0 && digits > 0) return `up to ${num(b, digits)}`;
    const lo = i === 0 ? 1 : digits === 0 ? Math.floor(breaks[i - 1]!) + 1 : breaks[i - 1]! + step;
    return lo >= b ? num(b, digits) : `${num(lo, digits)}–${num(b, digits)}`;
  });
}
