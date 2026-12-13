import { Check, X } from 'lucide-react';
import { MONTHS, MONTH_NAMES } from '@shared/constants';
import { cn } from '@/components/ui/cn';
import { LegendItem } from './ChartFrame';

/**
 * The year at a glance for one destination: the best months to visit and the months it is usually closed or unsafe
 * (from the latest on-site assessment). Each filled month also carries a symbol, so colour is never the only cue.
 */
export function SeasonStrip({ best, closed = [], compact }: { best: readonly number[]; closed?: readonly number[]; compact?: boolean }) {
  if (best.length === 0 && closed.length === 0) return null;
  return (
    <div>
      <ol className="grid grid-cols-12 gap-[2px]" aria-label="Season calendar">
        {MONTHS.map((m, i) => {
          const month = i + 1;
          const isClosed = closed.includes(month);
          const isBest = !isClosed && best.includes(month);
          const state = isClosed ? 'usually closed or unsafe' : isBest ? 'a good time to visit' : 'off season';
          return (
            <li key={m} className="min-w-0 text-center" title={`${MONTH_NAMES[i]}: ${state}`}>
              <span className="sr-only">
                {MONTH_NAMES[i]}: {state}
              </span>
              <span aria-hidden className={cn('block text-ink-3', compact ? 'text-[10px]' : 'text-[11px]')}>
                {compact ? m[0] : m}
              </span>
              <span
                aria-hidden
                className={cn('mt-0.5 grid place-items-center rounded-[4px] text-white', compact ? 'h-4' : 'h-6')}
                style={{ background: isClosed ? 'var(--status-critical)' : isBest ? 'var(--series-1)' : 'var(--subtle)' }}
              >
                {!compact && isBest && <Check className="size-3.5" strokeWidth={3} />}
                {!compact && isClosed && <X className="size-3.5" strokeWidth={3} />}
              </span>
            </li>
          );
        })}
      </ol>
      {!compact && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {best.length > 0 && <LegendItem color="var(--series-1)" label="Best time to visit (✓)" />}
          {closed.length > 0 && <LegendItem color="var(--status-critical)" label="Usually closed or unsafe (✕)" />}
        </div>
      )}
    </div>
  );
}
