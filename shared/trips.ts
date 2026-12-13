/**
 * Trip planning helpers shared by the API and the planner: visiting order and leg estimates.
 * Distances are straight lines; times use the detour factors and speeds in accessibility.ts, so they are estimates.
 */
import type { TravelMode } from './constants.js';
import { travelMinutes } from './accessibility.js';
import { haversineM } from './geo.js';

export interface RoutePoint {
  lat: number;
  lng: number;
}

/** A leg longer than this is flagged: it usually needs a flight or a ferry. */
export const LONG_LEG_M = 250_000;
/** A comfortable amount of travel per day, used to suggest how many days a trip needs. */
export const TRAVEL_MINUTES_PER_DAY = 6 * 60;

function distanceMatrix(points: readonly RoutePoint[]): number[][] {
  return points.map((a) => points.map((b) => haversineM(a.lat, a.lng, b.lat, b.lng)));
}

/** Length of a route (metres) visiting `points` in `order`, optionally back to the start. */
export function routeLengthM(points: readonly RoutePoint[], order: readonly number[], roundTrip = false): number {
  let total = 0;
  for (let i = 1; i < order.length; i++) {
    const a = points[order[i - 1]!]!;
    const b = points[order[i]!]!;
    total += haversineM(a.lat, a.lng, b.lat, b.lng);
  }
  if (roundTrip && order.length > 1) {
    const a = points[order[order.length - 1]!]!;
    const b = points[order[0]!]!;
    total += haversineM(a.lat, a.lng, b.lat, b.lng);
  }
  return total;
}

/**
 * A short visiting order that keeps the first stop first: nearest neighbour, then 2-opt improvement.
 * Returns indexes into `points`. Good to within a few percent of the optimum for the 25 stops a trip may have.
 */
export function optimizeOrder(points: readonly RoutePoint[], { roundTrip = false } = {}): number[] {
  const n = points.length;
  if (n <= 2) return points.map((_, i) => i);
  const d = distanceMatrix(points);

  // Nearest neighbour from the first stop.
  const route = [0];
  const left = new Set(points.map((_, i) => i).slice(1));
  while (left.size) {
    const last = route[route.length - 1]!;
    let best = -1;
    for (const j of left) if (best < 0 || d[last]![j]! < d[last]![best]!) best = j;
    route.push(best);
    left.delete(best);
  }

  // 2-opt: reverse a section whenever that shortens the route (the start stays fixed).
  const edge = (i: number, j: number) => d[route[i]!]![route[j]!]!;
  let improved = true;
  for (let pass = 0; improved && pass < 200; pass++) {
    improved = false;
    for (let i = 1; i < n - 1; i++) {
      for (let k = i + 1; k < n; k++) {
        const before = edge(i - 1, i) + (k + 1 < n ? edge(k, k + 1) : roundTrip ? edge(k, 0) : 0);
        const after = edge(i - 1, k) + (k + 1 < n ? edge(i, k + 1) : roundTrip ? edge(i, 0) : 0);
        if (after < before - 1e-6) {
          route.splice(i, k - i + 1, ...route.slice(i, k + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return route;
}

export interface TripLeg {
  /** Indexes of the stops the leg connects. */
  from: number;
  to: number;
  distanceM: number;
  minutes: number;
  /** Too far to drive or ride in a day – likely needs a flight or a ferry. */
  long: boolean;
}

export function tripLegs(points: readonly RoutePoint[], mode: TravelMode): TripLeg[] {
  const legs: TripLeg[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const distanceM = haversineM(a.lat, a.lng, b.lat, b.lng);
    const minutes = travelMinutes(distanceM, mode);
    legs.push({ from: i - 1, to: i, distanceM, minutes, long: distanceM > LONG_LEG_M || minutes > 10 * 60 });
  }
  return legs;
}

export interface TripTotals {
  distanceM: number;
  minutes: number;
  longLegs: number;
  /** Days suggested by the amount of travel alone (at least one per day number used in the plan). */
  suggestedDays: number;
}

export function tripTotals(points: readonly RoutePoint[], mode: TravelMode, plannedDays = 1): TripTotals {
  const legs = tripLegs(points, mode);
  const distanceM = legs.reduce((s, l) => s + l.distanceM, 0);
  const minutes = legs.reduce((s, l) => s + l.minutes, 0);
  return {
    distanceM,
    minutes,
    longLegs: legs.filter((l) => l.long).length,
    suggestedDays: Math.max(plannedDays, Math.ceil(minutes / TRAVEL_MINUTES_PER_DAY) || 1),
  };
}
