import type { ReactNode } from 'react';
import { cn } from './cn';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const tones: Record<Tone, string> = {
  neutral: 'bg-subtle text-ink-2 ring-line',
  accent: 'bg-accent-soft text-accent-ink ring-accent-line/70',
  success: 'bg-success-soft text-success-ink ring-success-ink/20',
  warning: 'bg-warning-soft text-warning-ink ring-warning-ink/20',
  danger: 'bg-danger-soft text-danger-ink ring-danger-ink/20',
  info: 'bg-info-soft text-info-ink ring-info-ink/20',
};

export function Badge({ tone = 'neutral', icon, children, className, title }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex max-w-full items-center gap-1 truncate rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset [&_svg]:size-3.5 [&_svg]:shrink-0',
        tones[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

/** A person's initials in a circle (TravelSphere keeps no profile photos). */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
  return (
    <span
      aria-hidden
      className={cn(
        'inline-grid size-8 shrink-0 select-none place-items-center rounded-full bg-gradient-to-br from-accent-soft to-accent-line text-xs font-semibold text-accent-ink',
        className,
      )}
    >
      {letters || '?'}
    </span>
  );
}
