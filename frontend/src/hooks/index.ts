import { useEffect, useState, useSyncExternalStore } from 'react';
import { prefersReducedMotion } from './motion';

export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', cb);
      return () => mql.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Sets the document title as "<title> · TravelSphere". */
export function useTitle(title: string | null | undefined): void {
  useEffect(() => {
    document.title = title ? `${title} · TravelSphere` : 'TravelSphere – Discover the Philippines';
  }, [title]);
}

/**
 * Page scrolling after a navigation (content scrolls inside <main>): to the element named in the URL's #hash, e.g.
 * /destinations/taal-volcano#reviews, or else to the top. Content often arrives after the route renders, so the target
 * is looked for again for a few seconds.
 */
export function usePageScroll(pathname: string, hash: string): void {
  useEffect(() => {
    const id = decodeURIComponent(hash.slice(1));
    if (!id) {
      document.getElementById('main')?.scrollTo({ top: 0 });
      return;
    }
    let tries = 0;
    let timer = 0;
    const attempt = () => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      else if (tries++ < 40) timer = window.setTimeout(attempt, 100);
    };
    attempt();
    return () => window.clearTimeout(timer);
  }, [pathname, hash]);
}
