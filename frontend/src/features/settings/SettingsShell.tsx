import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { Page, PageHeader } from '@/components/ui/Layout';

export interface SettingsSection<T extends string> {
  id: T;
  label: string;
  icon: LucideIcon;
  count?: number;
}

/**
 * Settings layout used by Admin Panel → Settings and the Public Portal's My account: a short section list on the
 * left (a scrollable row of pills on phones) and the selected section on the right.
 */
export function SettingsShell<T extends string>({
  title,
  sections,
  active,
  onChange,
  children,
}: {
  title: string;
  sections: SettingsSection<T>[];
  active: T;
  onChange: (id: T) => void;
  children: ReactNode;
}) {
  return (
    <Page>
      <PageHeader title={title} />
      <div className="grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
        <nav aria-label={`${title} sections`} className="-mx-4 md:sticky md:top-2 md:mx-0 md:self-start">
          <ul className="flex gap-1.5 overflow-x-auto px-4 pb-1 md:flex-col md:gap-0.5 md:overflow-visible md:px-0 md:pb-0">
            {sections.map((s) => {
              const current = s.id === active;
              return (
                <li key={s.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => onChange(s.id)}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'group flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[14px] font-medium transition-all duration-200',
                      current
                        ? 'bg-surface text-ink shadow-sm ring-1 ring-line'
                        : 'text-ink-2 hover:bg-hover hover:text-ink max-md:ring-1 max-md:ring-line',
                    )}
                  >
                    <s.icon className={cn('size-[17px] shrink-0 transition-colors', current ? 'text-accent-ink' : 'text-ink-3 group-hover:text-ink-2')} aria-hidden />
                    <span className="whitespace-nowrap">{s.label}</span>
                    {!!s.count && (
                      <span className="ml-auto rounded-full bg-warning-soft px-1.5 text-[11.5px] font-semibold leading-5 text-warning-ink">{s.count}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <div key={active} className="min-w-0 animate-page space-y-6">
          {children}
        </div>
      </div>
    </Page>
  );
}

/** A settings block: heading, content and an optional footer bar for the hint and the action. */
export function SettingsCard({
  title,
  description,
  children,
  footer,
  danger,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  danger?: boolean;
}) {
  return (
    <section className={cn('overflow-hidden rounded-xl border bg-surface shadow-xs', danger ? 'border-danger/35' : 'border-line')}>
      <div className="p-5 sm:p-6">
        <h2 className={cn('text-[15.5px] font-semibold', danger ? 'text-danger-ink' : 'text-ink')}>{title}</h2>
        {description && <p className="mt-1 text-[13.5px] text-ink-3">{description}</p>}
        {children && <div className="mt-5">{children}</div>}
      </div>
      {footer && (
        <div className={cn('flex flex-wrap items-center justify-end gap-3 border-t px-5 py-3 sm:px-6', danger ? 'border-danger/25 bg-danger-soft/40' : 'border-line bg-subtle/70')}>
          {footer}
        </div>
      )}
    </section>
  );
}
