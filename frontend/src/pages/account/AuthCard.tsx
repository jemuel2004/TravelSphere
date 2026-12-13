import { useEffect, useRef, type ReactNode } from 'react';
import { prefersReducedMotion } from '@/hooks/motion';

const SHAKE: Keyframe[] = [
  { transform: 'translateX(0)' },
  { transform: 'translateX(-7px)' },
  { transform: 'translateX(6px)' },
  { transform: 'translateX(-4px)' },
  { transform: 'translateX(3px)' },
  { transform: 'translateX(0)' },
];

/**
 * The sign-in / sign-up card, centred on the paper half of the screen (AuthLayout shows a destination photo beside it).
 * Bump `shake` after a failed attempt to give the card a short shake.
 */
export function AuthCard({
  title,
  description,
  children,
  footer,
  shake = 0,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  shake?: number;
}) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shake && card.current && !prefersReducedMotion()) card.current.animate(SHAKE, { duration: 420, easing: 'cubic-bezier(0.36, 0.07, 0.19, 0.97)' });
  }, [shake]);
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[28rem] flex-col justify-center px-4 py-6 sm:px-6">
      <div className="animate-intro [animation-delay:60ms]">
        <div ref={card} className="rounded-2xl border border-line bg-surface/95 p-6 shadow-lg backdrop-blur-xl sm:p-8">
          <p className="font-display text-[1.05rem] italic text-accent-ink">Your trip starts here</p>
          <h1 className="mt-0.5 text-[1.9rem] font-semibold leading-tight text-ink">{title}</h1>
          {description && <p className="mt-1.5 text-[14.5px] text-ink-2">{description}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <p className="mt-5 text-center text-[14px] text-ink-2">{footer}</p>}
      </div>
    </div>
  );
}
