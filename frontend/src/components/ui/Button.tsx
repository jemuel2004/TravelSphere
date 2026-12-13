import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cn } from './cn';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
export type ButtonSize = 'sm' | 'md' | 'lg';

// To hide a button on small screens pass `max-sm:hidden` (or `max-md:hidden`, …): a plain `hidden` loses to the
// `inline-flex` below in the generated CSS, so `hidden sm:inline-flex` would leave the button visible everywhere.
// Pill-shaped buttons; the primary one is sunset coral with a soft glow.
const base =
  'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-[background-color,border-color,color,box-shadow,transform] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_8px_18px_-10px_rgb(194_65_12/0.75)] hover:bg-accent-hover hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_10px_22px_-10px_rgb(194_65_12/0.85)]',
  secondary: 'border border-line-strong bg-surface text-ink shadow-xs hover:border-ink-3/40 hover:bg-hover',
  ghost: 'text-ink-2 hover:bg-hover hover:text-ink',
  danger: 'bg-danger text-white shadow-xs hover:bg-danger-hover',
  soft: 'bg-accent-soft text-accent-ink hover:bg-accent-line/60',
};
// Small buttons grow to 40px on touch screens, so they are easy to tap with a finger.
const sizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3.5 text-[13px] [&_svg]:size-4 pointer-coarse:h-10',
  md: 'h-10 px-5 text-sm [&_svg]:size-[18px]',
  lg: 'h-12 px-6 text-[15px] [&_svg]:size-5',
};

const buttonClass = (variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', extra?: string) =>
  cn(base, variants[variant], sizes[size], extra);

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Briefly shows a check mark and this label after a successful action (e.g. "Saved"). */
  success?: ReactNode;
  icon?: ReactNode;
  iconRight?: ReactNode;
  block?: boolean;
}

/** Animated check mark (the stroke draws itself). */
export function CheckMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={cn('size-4', className)}>
      <path d="M5 12.5l4.2 4.2L19 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="24" className="animate-check" />
    </svg>
  );
}

export function Button({ variant = 'secondary', size = 'md', loading, success, icon, iconRight, block, className, children, disabled, type, ...rest }: ButtonProps) {
  const done = !!success && !loading;
  return (
    <button
      type={type ?? 'button'}
      className={buttonClass(variant, size, cn(block && 'w-full', done && 'pointer-events-none', className))}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner className="size-4" /> : done ? <CheckMark /> : icon}
      {done ? <span className="animate-fade-in">{success}</span> : children}
      {!done && iconRight}
    </button>
  );
}

interface LinkButtonProps extends LinkProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  iconRight?: ReactNode;
  block?: boolean;
}

export function LinkButton({ variant = 'secondary', size = 'md', icon, iconRight, block, className, children, ...rest }: LinkButtonProps) {
  return (
    <Link className={buttonClass(variant, size, cn(block && 'w-full', className))} {...rest}>
      {icon}
      {children}
      {iconRight}
    </Link>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
  variant?: 'ghost' | 'secondary' | 'primary' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export function IconButton({ label, icon, variant = 'ghost', size = 'md', className, type, ...rest }: IconButtonProps) {
  const dim = { sm: 'size-8 [&_svg]:size-4 pointer-coarse:size-10', md: 'size-10 [&_svg]:size-[18px]', lg: 'size-12 [&_svg]:size-5' }[size];
  return (
    <button
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      className={cn(base, variants[variant], dim, 'px-0', className)}
      {...rest}
    >
      {icon}
    </button>
  );
}
