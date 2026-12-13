import { MAX_TRIP_DAYS, MONTH_NAMES, type TravelMode } from '@shared/constants';
import type { TripStopsInput } from '@shared/schemas';
import type { TripStopDTO } from '@shared/types';
import { optimizeOrder, tripLegs, type RoutePoint } from '@shared/trips';
import { toDate } from '@/lib/format';

/** Time a visit takes on average, used only to suggest how to split a trip into days. */
export const VISIT_MINUTES = 120;
/** Travel plus visits that fit in a comfortable day. */
export const DAY_BUDGET_MINUTES = 9 * 60;

export const stopName = (s: TripStopDTO): string => s.destination?.name ?? s.facility?.name ?? 'Removed place';
export const stopPoint = (s: TripStopDTO): RoutePoint | null => {
  const p = s.destination ?? s.facility;
  return p ? { lat: p.latitude, lng: p.longitude } : null;
};
/** Stops that still exist (a deleted destination leaves an empty stop behind). */
export const locatedStops = (stops: readonly TripStopDTO[]) => stops.filter((s) => stopPoint(s) !== null);

const dayFmt = new Intl.DateTimeFormat('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });

/** The calendar date of a trip day, when the trip has a start date. */
export function dayDate(startDate: string | null, day: number): Date | null {
  if (!startDate) return null;
  const d = toDate(startDate);
  d.setDate(d.getDate() + day - 1);
  return d;
}
export const dayLabel = (startDate: string | null, day: number): string => {
  const d = dayDate(startDate, day);
  return d ? `Day ${day} · ${dayFmt.format(d)}` : `Day ${day}`;
};

/** Seasonal warnings for a stop on the day it is planned: closed that month, or outside its best months. */
export function stopWarnings(s: TripStopDTO, date: Date | null): { tone: 'danger' | 'warning'; text: string }[] {
  const d = s.destination;
  if (!d) return [];
  const out: { tone: 'danger' | 'warning'; text: string }[] = [];
  if (!d.isPublished) out.push({ tone: 'warning', text: 'No longer listed on TravelSphere – check before you go.' });
  if (!date) return out;
  const month = date.getMonth() + 1;
  if (d.closedMonths.includes(month)) out.push({ tone: 'danger', text: `Usually closed or unsafe in ${MONTH_NAMES[month - 1]}.` });
  else if (d.bestMonths.length > 0 && !d.bestMonths.includes(month)) out.push({ tone: 'warning', text: `${MONTH_NAMES[month - 1]} is outside the best season.` });
  return out;
}

/** The request body for PUT /api/trips/:id/stops. */
export const toStopsInput = (stops: readonly TripStopDTO[]): TripStopsInput => ({
  stops: stops.map((s) => ({ destinationId: s.destination?.id ?? null, facilityId: s.facility?.id ?? null, day: s.day, note: s.note })),
});

/** Keeps the list in day order (positions follow days), renumbering positions. */
export const normalise = (stops: readonly TripStopDTO[]): TripStopDTO[] =>
  stops
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.day - b.s.day || a.i - b.i)
    .map(({ s }, position) => ({ ...s, position }));

/** The shortest visiting order within each day; the first stop of every day stays where it is. */
export function optimiseWithinDays(stops: readonly TripStopDTO[]): TripStopDTO[] {
  const ordered = normalise(stops);
  const days = [...new Set(ordered.map((s) => s.day))];
  const out: TripStopDTO[] = [];
  for (const day of days) {
    const list = ordered.filter((s) => s.day === day);
    const located = list.filter((s) => stopPoint(s));
    const missing = list.filter((s) => !stopPoint(s));
    const order = optimizeOrder(located.map((s) => stopPoint(s)!));
    out.push(...order.map((i) => located[i]!), ...missing);
  }
  return out.map((s, position) => ({ ...s, position }));
}

/**
 * Splits the trip into days in its current order: a new day starts when travel plus visits would pass a comfortable
 * day. Airports and ports count as transfers (no visit time).
 */
export function planDays(stops: readonly TripStopDTO[], mode: TravelMode): TripStopDTO[] {
  const ordered = normalise(stops);
  const points = ordered.map((s) => stopPoint(s) ?? { lat: 0, lng: 0 });
  const legs = tripLegs(points, mode);
  let day = 1;
  let used = 0;
  return ordered.map((s, i) => {
    const travel = i > 0 && stopPoint(s) && stopPoint(ordered[i - 1]!) ? legs[i - 1]!.minutes : 0;
    const visit = s.facility ? 0 : VISIT_MINUTES;
    if (i > 0 && used + travel + visit > DAY_BUDGET_MINUTES && day < MAX_TRIP_DAYS) {
      day += 1;
      used = visit;
    } else used += travel + visit;
    return { ...s, day, position: i };
  });
}

/** Legs between consecutive located stops, keyed by the index of the stop they arrive at. */
export function legsByStop(stops: readonly TripStopDTO[], mode: TravelMode) {
  const located = stops.map((s, i) => ({ s, i, p: stopPoint(s) })).filter((x) => x.p);
  const legs = tripLegs(
    located.map((x) => x.p!),
    mode,
  );
  const map = new Map<number, (typeof legs)[number]>();
  legs.forEach((leg, k) => map.set(located[k + 1]!.i, leg));
  return map;
}
