import { useEffect, useRef, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import { whenVisible } from '@/hooks/motion';
import { cn } from './cn';

interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  padded?: boolean;
  as?: 'div' | 'section' | 'article';
  /** Ease the card in when it scrolls into view (`true`, or a delay in ms for staggering). */
  reveal?: boolean | number;
}

export function Card({ title, description, actions, padded = true, as: Tag = 'section', reveal, className, style, children, ...rest }: CardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const animated = reveal !== undefined && reveal !== false;
  useEffect(() => {
    const el = ref.current;
    if (!animated || !el) return;
    return whenVisible(el, () => {
      el.dataset.revealed = '';
    });
  }, [animated]);
  const T = Tag as 'div';
  return (
    <T
      ref={ref}
      className={cn('print-plain rounded-xl border border-line bg-surface shadow-sm', animated && 'reveal', className)}
      style={animated && typeof reveal === 'number' ? ({ ...style, '--reveal-delay': `${reveal}ms` } as CSSProperties) : style}
      {...rest}
    >
      {(title || actions) && (
        <header className={cn('flex flex-wrap items-start justify-between gap-x-4 gap-y-2', padded ? 'px-5 pt-4' : 'px-5 py-4')}>
          <div className="min-w-0">
            {title && <h2 className="text-[16.5px] font-semibold text-ink">{title}</h2>}
            {description && <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>}
          </div>
          {actions && <div className="no-print flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn(padded && 'p-5', padded && (title || actions) && 'pt-3')}>{children}</div>
    </T>
  );
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cn('border-line', className)} />;
}
