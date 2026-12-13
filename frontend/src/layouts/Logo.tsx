import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/components/ui/cn';

/** The TravelSphere mark: the sun setting over the sea, on a deep-navy tile (the same drawing as public/favicon.svg). */
export function LogoMark({ className }: { className?: string }) {
  const clip = useId();
  return (
    <svg viewBox="0 0 64 64" className={cn('size-9 shrink-0', className)} aria-hidden>
      <defs>
        <clipPath id={clip}>
          <rect width="64" height="64" rx="17" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect width="64" height="64" fill="#10263b" />
        <circle cx="32" cy="31" r="15" fill="#f3b13c" />
        <path d="M0 37.5c6.5-3.4 12.5-3.4 19 0s12.5 3.4 19 0 12.5-3.4 19 0c2.6 1.4 4.9 2.2 7 2.5V64H0z" fill="#e2552a" />
        <path d="M0 47.5c6.5-3.4 12.5-3.4 19 0s12.5 3.4 19 0 12.5-3.4 19 0c2.6 1.4 4.9 2.2 7 2.5V64H0z" fill="#0e7490" />
        <path d="M0 56.5c6.5-3 12.5-3 19 0s12.5 3 19 0 12.5-3 19 0c2.6 1.2 4.9 1.9 7 2.2V64H0z" fill="#0f2234" opacity="0.55" />
      </g>
    </svg>
  );
}

export function Logo({
  className,
  onClick,
  compact,
  to = '/',
  tone = 'default',
  badge,
}: {
  className?: string;
  onClick?: () => void;
  compact?: boolean;
  to?: string;
  /** `inverse` for dark surfaces (the footer). */
  tone?: 'default' | 'inverse';
  /** Shown under the name in place of the tagline – the signed-in role in the Admin Panel sidebar. */
  badge?: ReactNode;
}) {
  const inverse = tone === 'inverse';
  return (
    <Link
      to={to}
      onClick={onClick}
      className={cn('flex shrink-0 items-center gap-2.5 rounded-md', className)}
      aria-label={to === '/' ? 'TravelSphere home' : 'TravelSphere Admin Panel home'}
    >
      <LogoMark />
      <span className="flex flex-col leading-none">
        {/* On the narrowest phones (under 360px) the compact logo is the mark alone, so the header buttons keep their room. */}
        <span
          className={cn(
            'font-display text-[19px] font-semibold tracking-[-0.01em]',
            inverse ? 'text-on-navy' : 'text-ink',
            compact && 'max-[360px]:sr-only',
          )}
        >
          Travel<span className={cn('italic', inverse ? 'text-[#ffb08a]' : 'text-accent-ink')}>Sphere</span>
        </span>
        {badge ? (
          <span className="mt-1.5 flex">{badge}</span>
        ) : (
          <span
            className={cn(
              'mt-1 whitespace-nowrap text-[10.5px] font-semibold uppercase tracking-[0.14em]',
              inverse ? 'text-on-navy-2' : 'text-ink-3',
              compact && 'hidden xs:block',
            )}
          >
            Philippine Tourism GIS
          </span>
        )}
      </span>
    </Link>
  );
}
