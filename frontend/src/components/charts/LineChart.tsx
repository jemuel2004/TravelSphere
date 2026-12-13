import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { axisFormatter, niceTicks } from './scale';
import { useWidth } from './useWidth';

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

/**
 * Line chart over categorical x positions (e.g. months). 2px lines, ~10% area wash for a single series,
 * crosshair + tooltip listing every series, end-value label, keyboard navigation with ←/→.
 *
 * `labels` are the short axis labels (e.g. "Jan"); `formatLabel` gives their full form for the tooltip. The axis
 * labels as many positions as fit, at a regular step from the first one.
 */
export function LineChart({
  labels,
  series,
  height = 220,
  formatValue = (v) => v.toLocaleString('en-PH'),
  formatLabel = (l) => l,
  ariaLabel,
}: {
  labels: string[];
  series: LineSeries[];
  height?: number;
  formatValue?: (v: number) => string;
  formatLabel?: (l: string) => string;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const gradId = `lc${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const n = labels.length;
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const ticks = niceTicks(max);
  const top = ticks.at(-1) ?? 1;
  const fmtTick = axisFormatter(top);
  const m = { l: 40, r: 44, t: 14, b: 26 };
  const w = Math.max(120, width);
  const pw = w - m.l - m.r;
  const ph = height - m.t - m.b;
  const x = (i: number) => m.l + (n <= 1 ? pw / 2 : (i / (n - 1)) * pw);
  const y = (v: number) => m.t + ph - (v / top) * ph;
  // About 6.2px per character at 11px, plus a gap: how many labels fit side by side.
  const labelWidth = Math.max(1, ...labels.map((l) => l.length)) * 6.2 + 14;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / labelWidth))));

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * pw;
    setActive(Math.max(0, Math.min(n - 1, Math.round((px / pw) * (n - 1)))));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowRight') setActive((a) => Math.min(n - 1, (a ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setActive((a) => Math.max(0, (a ?? n) - 1));
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  };

  const tipLeft = active == null ? 0 : x(active);
  return (
    <div ref={ref} className="relative w-full select-none">
      <svg
        width={w}
        height={height}
        role="img"
        aria-label={ariaLabel}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        className="block overflow-visible focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + pw} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--chart-axis)' : 'var(--chart-grid)'} strokeWidth={1} />
            <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tabular fill-ink-3 text-[11px]">
              {fmtTick(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % every === 0 ? (
            <text key={l} x={x(i)} y={height - 6} textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'} className="fill-ink-3 text-[11px]">
              {l}
            </text>
          ) : null,
        )}
        {series.length === 1 && (
          <>
            <defs>
              <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={series[0]!.color} stopOpacity={0.14} />
                <stop offset="100%" stopColor={series[0]!.color} stopOpacity={0.04} />
              </linearGradient>
            </defs>
            <path
              d={`M${x(0)},${y(0)} ${series[0]!.values.map((v, i) => `L${x(i)},${y(v)}`).join(' ')} L${x(n - 1)},${y(0)} Z`}
              fill={`url(#${gradId})`}
            />
          </>
        )}
        {series.map((s) => (
          <g key={s.key}>
            <polyline
              points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <circle cx={x(n - 1)} cy={y(s.values[n - 1] ?? 0)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
            {series.length === 1 && (
              <text x={x(n - 1) + 8} y={y(s.values[n - 1] ?? 0)} dy="0.32em" className="tabular fill-ink text-[12px] font-semibold">
                {formatValue(s.values[n - 1] ?? 0)}
              </text>
            )}
          </g>
        ))}
        {active != null && (
          <g pointerEvents="none">
            <line x1={x(active)} x2={x(active)} y1={m.t} y2={m.t + ph} stroke="var(--ink-3)" strokeWidth={1} />
            {series.map((s) => (
              <circle key={s.key} cx={x(active)} cy={y(s.values[active] ?? 0)} r={4.5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
            ))}
          </g>
        )}
        <rect
          x={m.l}
          y={m.t}
          width={pw}
          height={ph}
          fill="transparent"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setActive(null)}
        />
      </svg>
      {active != null && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-lg border border-line bg-surface px-3 py-2 text-[12.5px] shadow-md"
          style={{ left: Math.min(Math.max(tipLeft - 72, 0), w - 150) }}
        >
          <div className="mb-1 text-ink-3">{formatLabel(labels[active] ?? '')}</div>
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-2">
              <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: s.color }} />
              <span className="tabular font-semibold text-ink">{formatValue(s.values[active] ?? 0)}</span>
              <span className="text-ink-3">{s.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
