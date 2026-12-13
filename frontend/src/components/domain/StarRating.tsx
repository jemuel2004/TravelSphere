import { useId, useState, type KeyboardEvent } from 'react';
import { Star } from 'lucide-react';
import { cn } from '@/components/ui/cn';

/** Read-only stars with partial fill (4.3 shows four and a third). */
export function Stars({ value, size = 'md', className }: { value: number | null | undefined; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const dim = { sm: 'size-3.5', md: 'size-4', lg: 'size-5' }[size];
  const v = Math.max(0, Math.min(5, value ?? 0));
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} role="img" aria-label={value == null ? 'No rating yet' : `Rated ${v.toFixed(1)} out of 5`}>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(1, v - i));
        return (
          <span key={i} className={cn('relative inline-block shrink-0', dim)} aria-hidden>
            <Star className={cn('absolute inset-0 text-line-strong', dim)} strokeWidth={1.8} />
            {fill > 0 && (
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className={cn('text-sun fill-current', dim)} strokeWidth={1.8} />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

const HINTS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

/** Star picker (a radio group: arrow keys change the value, every star has a name). */
export function StarInput({
  value,
  onChange,
  label,
  hints = HINTS,
  invalid,
  id,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
  hints?: string[];
  invalid?: boolean;
  id?: string;
}) {
  const auto = useId();
  const groupId = id ?? auto;
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(Math.min(5, (value ?? 0) + 1));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(Math.max(1, (value ?? 2) - 1));
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div
        id={groupId}
        role="radiogroup"
        aria-label={label}
        aria-invalid={invalid || undefined}
        onKeyDown={onKeyDown}
        onPointerLeave={() => setHover(null)}
        className="flex items-center gap-0.5"
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n === 1 ? '' : 's'}${hints[n] ? ` – ${hints[n]}` : ''}`}
            tabIndex={value === n || (value == null && n === 1) ? 0 : -1}
            onClick={() => onChange(value === n ? null : n)}
            onPointerEnter={() => setHover(n)}
            className="grid size-9 place-items-center rounded-md transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-accent active:scale-95"
          >
            <Star className={cn('size-6 transition-colors', n <= shown ? 'fill-current text-sun' : 'text-line-strong')} strokeWidth={1.8} aria-hidden />
          </button>
        ))}
      </div>
      <span className="min-w-[5.5rem] text-[13px] text-ink-3" aria-live="polite">
        {shown ? hints[shown] : 'Not rated'}
      </span>
    </div>
  );
}
