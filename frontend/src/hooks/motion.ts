import { useCallback, useEffect, useRef, useState } from 'react';

/** True when the visitor asked the system for less motion. */
export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

// ── One shared IntersectionObserver for every revealed element ──────────────
type InViewCallback = () => void;
const callbacks = new WeakMap<Element, InViewCallback>();
let observer: IntersectionObserver | null = null;

function sharedObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === 'undefined') return null;
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const cb = callbacks.get(entry.target);
        observer?.unobserve(entry.target);
        callbacks.delete(entry.target);
        cb?.();
      }
    },
    // Start a little before the element is fully on screen, so content never "pops" at the edge.
    { rootMargin: '0px 0px -6% 0px', threshold: 0.08 },
  );
  return observer;
}

/** Calls `onVisible` once, the first time `el` scrolls into view. Returns a cleanup function. */
export function whenVisible(el: Element, onVisible: InViewCallback): () => void {
  const io = sharedObserver();
  if (!io) {
    onVisible();
    return () => undefined;
  }
  callbacks.set(el, onVisible);
  io.observe(el);
  return () => {
    io.unobserve(el);
    callbacks.delete(el);
  };
}

/**
 * Animated removal for list items: the item plays its exit animation while the request runs, and leaves the
 * list when the data is refreshed. On failure it comes back.
 *
 *   const removal = useRemoval();
 *   <li data-exiting={removal.isExiting(id) || undefined} className={removal.isExiting(id) ? 'animate-exit' : ''}>
 *   await removal.run(id, () => api.del(...), () => refetch());
 */
export function useRemoval<K extends string | number = number>() {
  const [exiting, setExiting] = useState<ReadonlySet<K>>(() => new Set());
  const run = useCallback(async (key: K, action: () => Promise<unknown>, refresh?: () => Promise<unknown>): Promise<boolean> => {
    const update = (fn: (s: Set<K>) => void) =>
      setExiting((prev) => {
        const next = new Set(prev);
        fn(next);
        return next;
      });
    update((s) => s.add(key));
    try {
      const minimum = new Promise((r) => setTimeout(r, prefersReducedMotion() ? 0 : 220));
      await Promise.all([action(), minimum]);
      await refresh?.();
      return true;
    } finally {
      update((s) => s.delete(key));
    }
  }, []);
  return { isExiting: (key: K) => exiting.has(key), run };
}

/** A short-lived "done" state for buttons (e.g. a check mark after saving). */
export function useSuccessFlash(ms = 1800): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const trigger = useCallback(() => {
    setOn(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOn(false), ms);
  }, [ms]);
  return [on, trigger];
}

/** Re-triggers a CSS animation (e.g. a shake on a failed sign-in) by bumping a key. */
export function useReplayKey(): [number, () => void] {
  const [key, setKey] = useState(0);
  return [key, useCallback(() => setKey((k) => k + 1), [])];
}
