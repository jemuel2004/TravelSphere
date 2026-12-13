import { Moon, Sun } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { useTheme } from '@/lib/theme';

/** Light / dark switch. The icons cross-fade and rotate; the page itself switches with a circular reveal. */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  const dark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setTheme(dark ? 'light' : 'dark', { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
      aria-label={dark ? 'Dark theme – switch to light theme' : 'Light theme – switch to dark theme'}
      title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      className={cn(
        'relative grid size-10 place-items-center overflow-hidden rounded-md text-ink-2 transition-colors hover:bg-hover hover:text-ink active:scale-95',
        className,
      )}
    >
      <Sun
        aria-hidden
        className={cn('absolute size-[18px] transition-all duration-300 ease-out', dark ? 'rotate-90 scale-50 opacity-0' : 'rotate-0 scale-100 opacity-100')}
      />
      <Moon
        aria-hidden
        className={cn('absolute size-[18px] transition-all duration-300 ease-out', dark ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-50 opacity-0')}
      />
    </button>
  );
}
