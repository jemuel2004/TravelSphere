import { createContext, useContext, useMemo } from 'react';

/**
 * Which interface a page is rendered in. The same feature components serve both the Public Portal and the Admin
 * Panel; the area decides what data they ask for and whether management controls may appear at all.
 */
export type Area = 'public' | 'admin';

export const AreaContext = createContext<Area>('public');
export const useArea = (): Area => useContext(AreaContext);

type Params = Record<string, string | number | undefined | null>;
const qs = (params: Params) => {
  const s = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v === undefined || v === null || v === '' ? [] : [[k, String(v)]]))).toString();
  return s ? `?${s}` : '';
};

/** Links that stay inside the area the user is working in. */
export function pathsFor(area: Area) {
  const admin = area === 'admin';
  return {
    home: admin ? '/admin' : '/',
    map: (params: Params = {}) => `${admin ? '/admin/map' : '/map'}${qs(params)}`,
    destinations: (params: Params = {}) => `${admin ? '/admin/destinations' : '/destinations'}${qs(params)}`,
    destination: (d: { id: number; slug: string }) => (admin ? `/admin/destinations/${d.id}` : `/destinations/${d.slug}`),
    destinationEdit: (id: number) => `/admin/destinations/${id}/edit`,
    events: admin ? '/admin/events' : '/events',
    event: (e: { id: number; slug: string }) => (admin ? `/admin/events/${e.id}` : `/events/${e.slug}`),
    article: (slug: string) => `/guides/${slug}`,
    trips: '/trips',
    trip: (id: number) => `/trips/${id}`,
    sharedTrip: (shareId: string) => `/t/${shareId}`,
    /** Suggest a new place, a correction, a closure or a hazard (optionally about one destination, at a point). */
    suggest: (params: Params = {}) => `/suggest${qs(params)}`,
  };
}

export type Paths = ReturnType<typeof pathsFor>;
/** Stable per area, so it can be used in effect dependencies. */
export function usePaths(): Paths {
  const area = useArea();
  return useMemo(() => pathsFor(area), [area]);
}
