import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { prefersReducedMotion, whenVisible } from '@/hooks/motion';
import { cn } from './cn';

type RevealVariant = 'up' | 'fade' | 'scale';
type RevealTag = 'div' | 'section' | 'li' | 'article' | 'span' | 'header';

const VARIANTS: Record<RevealVariant, CSSProperties> = {
  up: {},
  fade: { '--reveal-y': '0px' } as CSSProperties,
  scale: { '--reveal-y': '12px', '--reveal-scale': 0.965 } as CSSProperties,
};

/**
 * Eases its content in the first time it scrolls into view (one shared IntersectionObserver for the page).
 * Use `delay` to stagger items of a list or grid. Visitors who prefer reduced motion see the content at once.
 */
export function Reveal({
  as = 'div',
  children,
  className,
  delay = 0,
  variant = 'up',
  id,
}: {
  as?: RevealTag;
  children: ReactNode;
  className?: string;
  delay?: number;
  variant?: RevealVariant;
  id?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return whenVisible(el, () => {
      el.dataset.revealed = '';
    });
  }, []);
  const Tag = as as 'div';
  return (
    <Tag ref={ref} id={id} className={cn('reveal', className)} style={{ ...VARIANTS[variant], '--reveal-delay': `${delay}ms` } as CSSProperties}>
      {children}
    </Tag>
  );
}

const defaultFormat = (n: number) => Math.round(n).toLocaleString('en-PH');

/** A number that counts up from zero when it first comes into view (dashboards, key figures). */
export function CountUp({ value, format = defaultFormat, duration = 1200, className }: { value: number; format?: (n: number) => string; duration?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const formatRef = useRef(format);
  useLayoutEffect(() => {
    formatRef.current = format;
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const show = (n: number) => {
      el.textContent = formatRef.current(n);
    };
    show(value);
    if (prefersReducedMotion() || !Number.isFinite(value) || value === 0) return;
    let frame = 0;
    const stop = whenVisible(el, () => {
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        show(value * (1 - Math.pow(1 - t, 4)));
        if (t < 1) frame = requestAnimationFrame(tick);
        else show(value);
      };
      show(0);
      frame = requestAnimationFrame(tick);
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [value, duration]);
  // The text is written by the effect (React does not manage it), so it can animate without re-rendering.
  return <span ref={ref} className={cn('tabular', className)} />;
}
