import { useState } from 'react';
import { LegendItem } from './ChartFrame';
import { useWidth } from './useWidth';

export interface Segment {
  key: string;
  label: string;
  value: number;
  color: string;
  /** Text colour inside the block (white or near-black, by the fill's luminance). */
  ink?: string;
}

/**
 * Tall segmented bar (one whole split into ≤ 6 parts): 28px, 2px surface gaps, 4px corners,
 * share printed inside only where it fits, legend of names in block order, per-block tooltip.
 */
export function SegmentedBar({ segments, ariaLabel }: { segments: Segment[]; ariaLabel: string }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<string | null>(null);
  const parts = segments.filter((s) => s.value > 0);
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (total === 0) return <p className="text-[13px] text-ink-3">No data yet.</p>;
  const gaps = (parts.length - 1) * 2;
  const hovered = parts.find((p) => p.key === hover);
  return (
    <div ref={ref} className="relative">
      <div
        role="img"
        aria-label={`${ariaLabel}: ${parts.map((p) => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(', ')}`}
        className="flex h-7 w-full gap-[2px]"
      >
        {parts.map((p) => {
          const share = p.value / total;
          const px = share * (width - gaps);
          const label = `${Math.round(share * 100)}%`;
          const fits = px >= label.length * 7.5 + 12;
          return (
            <div
              key={p.key}
              tabIndex={0}
              aria-label={`${p.label}: ${p.value.toLocaleString('en-PH')} (${label})`}
              onPointerEnter={() => setHover(p.key)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(p.key)}
              onBlur={() => setHover(null)}
              className="flex h-full min-w-[3px] items-center rounded-[4px] px-1.5 text-[12px] font-semibold outline-offset-2 transition-[filter] hover:brightness-110"
              style={{ flexGrow: p.value, flexBasis: 0, background: p.color, color: p.ink ?? '#ffffff' }}
            >
              {fits && <span className="tabular">{label}</span>}
            </div>
          );
        })}
      </div>
      {hovered && (
        <div role="status" className="pointer-events-none absolute -top-11 left-0 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[12.5px] shadow-md">
          <span className="tabular font-semibold text-ink">{hovered.value.toLocaleString('en-PH')}</span>{' '}
          <span className="text-ink-3">
            {hovered.label} · {Math.round((hovered.value / total) * 100)}%
          </span>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {parts.map((p) => (
          <LegendItem key={p.key} color={p.color} label={p.label} />
        ))}
      </div>
    </div>
  );
}

/** Ratio against a limit (e.g. a share of places). Fill carries severity; the track is a lighter step of the same hue. */
export function Meter({ value, label, thresholds = [0.5, 0.7] }: { value: number | null; label: string; thresholds?: [number, number] }) {
  if (value == null) return <span className="text-[13px] text-ink-3">No data yet</span>;
  const v = Math.max(0, Math.min(1, value));
  const color = v >= thresholds[1] ? 'var(--status-good)' : v >= thresholds[0] ? 'var(--status-warning)' : 'var(--status-critical)';
  return (
    <div className="flex items-center gap-3" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      <div className="h-2 flex-1 overflow-hidden rounded-full" style={{ background: `color-mix(in srgb, ${color} 20%, var(--surface))` }}>
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${v * 100}%`, background: color }} />
      </div>
      <span className="tabular w-11 shrink-0 text-right text-[13px] font-semibold text-ink">{Math.round(v * 100)}%</span>
    </div>
  );
}
