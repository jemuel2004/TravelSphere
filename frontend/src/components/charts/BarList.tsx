import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/components/ui/cn';

export interface BarItem {
  key: string | number;
  label: ReactNode;
  value: number;
  /** Optional secondary text shown under the label. */
  hint?: ReactNode;
  href?: string;
}

/**
 * Ranked horizontal bars (one hue). Every value is printed at the bar tip, so the list doubles as its own
 * table view; the hover state lifts the hovered row.
 */
export function BarList({
  items,
  color = 'var(--series-1)',
  formatValue = (v) => v.toLocaleString('en-PH'),
  max,
  ariaLabel,
}: {
  items: BarItem[];
  color?: string;
  formatValue?: (v: number) => string;
  max?: number;
  ariaLabel: string;
}) {
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <ol aria-label={ariaLabel} className="space-y-2.5">
      {items.map((item) => {
        const pct = top > 0 ? Math.max(item.value > 0 ? 1.5 : 0, (item.value / top) * 100) : 0;
        const content = (
          <>
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate text-ink">{item.label}</span>
              <span className="tabular shrink-0 font-semibold text-ink">{formatValue(item.value)}</span>
            </div>
            {item.hint && <div className="truncate text-[12px] text-ink-3">{item.hint}</div>}
            <div className="mt-1 h-2.5 w-full" aria-hidden>
              <div
                className="h-full rounded-r-[4px] transition-[width,filter] duration-500 ease-out group-hover:brightness-110"
                style={{ width: `${pct}%`, background: color }}
              />
            </div>
          </>
        );
        return (
          <li key={item.key}>
            {item.href ? (
              <Link to={item.href} className={cn('group block rounded-md p-1.5 -m-1.5 transition-colors hover:bg-hover')}>
                {content}
              </Link>
            ) : (
              <div className="group">{content}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
