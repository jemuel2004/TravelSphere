import { useCallback, useSyncExternalStore } from 'react';

/** TravelSphere has two themes. A first visit starts with the device's preference; any choice is remembered. */
export type Theme = 'light' | 'dark';

const KEY = 'travelsphere-theme';
const listeners = new Set<() => void>();

function readTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // storage unavailable (private mode)
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function apply(theme: Theme): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  listeners.forEach((l) => l());
}

window.addEventListener('storage', (e) => {
  if (e.key === KEY) apply(readTheme());
});

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

interface ViewTransitionLike {
  ready: Promise<void>;
}
type StartViewTransition = (update: () => void) => ViewTransitionLike;

export function useTheme() {
  const theme = useSyncExternalStore<Theme>(subscribe, readTheme, () => 'light');
  const setTheme = useCallback((next: Theme, origin?: { x: number; y: number }) => {
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // still apply for this session
    }
    const start = (document as Document & { startViewTransition?: StartViewTransition }).startViewTransition?.bind(document);
    if (!start || reducedMotion()) {
      apply(next);
      return;
    }
    // The new theme grows out of the toggle in a circle (falls back to an instant switch where unsupported).
    const x = origin?.x ?? window.innerWidth / 2;
    const y = origin?.y ?? 0;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    document.documentElement.dataset.themeSwitching = '';
    const transition = start(() => apply(next));
    transition.ready
      .then(() =>
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          { duration: 480, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
        ).finished,
      )
      .catch(() => undefined)
      .finally(() => delete document.documentElement.dataset.themeSwitching);
  }, []);
  return { theme, setTheme };
}
