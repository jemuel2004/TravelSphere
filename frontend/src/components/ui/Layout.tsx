import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { fmt } from '@/lib/format';
import { useTitle } from '@/hooks';
import { Button } from './Button';
import { cn } from './cn';

/** Standard page wrapper with consistent gutters and max width. */
export function Page({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return (
    <div className={cn('mx-auto w-full animate-page px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8', wide ? 'max-w-[1400px]' : 'max-w-6xl', className)}>
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  back,
  eyebrow,
  documentTitle,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { to: string; label: string };
  eyebrow?: ReactNode;
  documentTitle?: string;
}) {
  useTitle(documentTitle ?? (typeof title === 'string' ? title : null));
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link
            to={back.to}
            className="no-print -ml-1 -mt-2 inline-flex min-h-9 items-center gap-1 rounded-md pl-1 pr-1.5 text-[13px] font-medium text-ink-3 transition-colors hover:text-ink"
          >
            <ChevronLeft className="size-4" aria-hidden />
            {back.label}
          </Link>
        )}
        {eyebrow && <div className="mb-1.5">{eyebrow}</div>}
        <h1 className="text-[1.85rem] font-semibold leading-[1.12] text-ink sm:text-[2.15rem]">{title}</h1>
        {description && <div className="mt-2 max-w-3xl text-[15px] leading-relaxed text-ink-2">{description}</div>}
      </div>
      {actions && <div className="no-print flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function DescriptionList({ items, className }: { items: { label: ReactNode; value: ReactNode; hidden?: boolean }[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-3 text-[14px] xs:grid-cols-[minmax(8rem,auto)_1fr]', className)}>
      {items
        .filter((i) => !i.hidden)
        .map((item, idx) => (
          <div key={idx} className="contents">
            <dt className="text-ink-3">{item.label}</dt>
            <dd className="min-w-0 break-words text-ink">{item.value ?? '–'}</dd>
          </div>
        ))}
    </dl>
  );
}

export interface TabItem<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
}

/** Accessible tablist (arrow keys move between tabs) with an underline that glides to the active tab. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  className,
}: {
  tabs: TabItem<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    const bar = indicator.current;
    if (!list || !bar) return;
    const place = () => {
      const active = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!active) {
        bar.style.opacity = '0';
        return;
      }
      bar.style.width = `${active.offsetWidth}px`;
      bar.style.transform = `translateX(${active.offsetLeft}px)`;
      bar.style.opacity = '1';
    };
    place();
    // Animate only after the first placement, so the bar does not slide in from the left on load.
    const raf = requestAnimationFrame(() => (bar.dataset.ready = ''));
    const ro = new ResizeObserver(place);
    ro.observe(list);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [value, tabs]);
  const onKeyDown = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.value === value);
    let next: number;
    if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    else return;
    e.preventDefault();
    onChange(tabs[next]!.value);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div
      ref={ref}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn('no-print relative flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-subtle p-1', className)}
    >
      <span
        ref={indicator}
        aria-hidden
        className="pointer-events-none absolute bottom-1 left-0 top-1 rounded-full bg-surface opacity-0 shadow-sm ring-1 ring-line data-[ready]:transition-[transform,width] data-[ready]:duration-300 data-[ready]:ease-[cubic-bezier(0.2,0.8,0.2,1)]"
      />
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            id={`${id}-${t.value}`}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.value)}
            className={cn(
              'relative flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13.5px] font-semibold transition-colors pointer-coarse:py-2.5',
              active ? 'text-ink' : 'text-ink-3 hover:text-ink',
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className={cn('rounded-full px-1.5 text-[11.5px] tabular', active ? 'bg-accent-soft text-accent-ink' : 'bg-subtle text-ink-3')}>
                {fmt.compact(t.count)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className="no-print flex items-center justify-between gap-3 pt-4 text-[13px] text-ink-3">
      <span className="tabular">
        {fmt.number(from)}–{fmt.number(to)} of {fmt.number(total)}
      </span>
      <div className="flex items-center gap-2">
        <Button size="sm" icon={<ChevronLeft />} disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page">
          <span className="hidden sm:inline">Previous</span>
        </Button>
        <span className="tabular">
          {page} / {pages}
        </span>
        <Button size="sm" iconRight={<ChevronRight />} disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="Next page">
          <span className="hidden sm:inline">Next</span>
        </Button>
      </div>
    </nav>
  );
}

/** Stat tile: label, value (proportional figures), optional context line. */
export function StatTile({
  label,
  value,
  context,
  icon,
  to,
  className,
}: {
  label: string;
  value: ReactNode;
  context?: ReactNode;
  icon?: ReactNode;
  to?: string;
  className?: string;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-ink-3">{label}</span>
        {icon && <span className="text-ink-3 [&_svg]:size-4">{icon}</span>}
      </div>
      <div className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{value}</div>
      {context && <div className="mt-2 text-[12.5px] text-ink-3">{context}</div>}
    </>
  );
  const cls = cn('print-plain block rounded-xl border border-line bg-surface p-4 shadow-sm', className);
  return to ? (
    <Link to={to} className={cn(cls, 'transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-sm')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
