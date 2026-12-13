import { cn } from '@/components/ui/cn';

const LEVELS = [
  { label: '', bar: '' },
  { label: 'Too weak', bar: 'bg-danger' },
  { label: 'Fair', bar: 'bg-status-warning' },
  { label: 'Good', bar: 'bg-status-good' },
  { label: 'Strong', bar: 'bg-accent' },
] as const;

/** 0 (empty) to 4 (strong): length first, then variety. Guidance only – the server enforces the real rules. */
function score(p: string): 0 | 1 | 2 | 3 | 4 {
  if (!p) return 0;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  let s = 0;
  if (p.length >= 10) s++;
  if (p.length >= 14) s++;
  if (classes >= 2) s++;
  if (classes >= 3 || p.length >= 18) s++;
  if (p.length < 10 || new Set(p).size < 5) s = Math.min(s, 1);
  return Math.max(1, s) as 1 | 2 | 3 | 4;
}

/** Four-segment strength meter shown under a new password. */
export function PasswordStrength({ password, className }: { password: string; className?: string }) {
  const s = score(password);
  const level = LEVELS[s];
  return (
    <div className={cn('mt-2', className)} aria-live="polite">
      <div className="flex gap-1.5" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-hover">
            <span className={cn('block h-full origin-left rounded-full transition-[transform,background-color] duration-300 ease-out', level.bar, i <= s ? 'scale-x-100' : 'scale-x-0')} />
          </span>
        ))}
      </div>
      <p className="mt-1.5 h-4 text-[12px] text-ink-3">{level.label && <>Password strength: <span className="font-medium text-ink-2">{level.label}</span></>}</p>
    </div>
  );
}
