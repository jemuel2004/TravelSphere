/** "Nice" axis ticks (1, 2, 2.5, 5 × 10ⁿ) from 0 to at least `max`. */
export function niceTicks(max: number, target = 4): number[] {
  if (!Number.isFinite(max) || max <= 0) return [0, 1];
  const raw = max / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/** Axis label: full numbers under 10,000, compact above (one style per axis). */
export function axisFormatter(maxTick: number): (v: number) => string {
  if (maxTick >= 10_000) {
    const f = new Intl.NumberFormat('en-PH', { notation: 'compact', maximumFractionDigits: 1 });
    return (v) => f.format(v);
  }
  const digits = maxTick < 10 && maxTick % 1 !== 0 ? 1 : 0;
  return (v) => v.toLocaleString('en-PH', { maximumFractionDigits: digits });
}
