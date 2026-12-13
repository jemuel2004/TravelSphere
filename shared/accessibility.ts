/**
 * The TravelSphere accessibility index – how easy a destination is to reach and to enjoy, from 0 to 100, graded A–E.
 *
 * The same code runs in the API (the stored score of every destination) and in the browser (the methodology page and
 * the "accessibility of this point" tool), so what people read is exactly what is computed.
 *
 * Six components, each 0–100:
 *   gateways   distance to the nearest airport and the nearest seaport or bus terminal      (facility network)
 *   health     distance to the nearest hospital                                             (facility network)
 *   road       last-mile road, public transport and transfer time                           (on-site assessment)
 *   terrain    physical effort needed on site                                               (on-site assessment)
 *   facilities basic visitor facilities present                                             (on-site assessment)
 *   universal  features for persons with disability, seniors and families                  (on-site assessment)
 * The score is the weighted mean of the components that are known. Without an on-site assessment only the network
 * components are known and the score is marked provisional.
 */
import {
  ACCESS_GRADES,
  EFFORT_LABELS,
  PWD_FEATURES,
  ROAD_ACCESS_LABELS,
  SITE_FACILITIES,
  type AccessGrade,
  type EffortLevel,
  type PwdFeature,
  type RoadAccess,
  type SiteFacility,
  type TravelMode,
} from './constants.js';
import { formatDistance } from './geo.js';

export const ACCESS_COMPONENTS = ['gateways', 'health', 'road', 'terrain', 'facilities', 'universal'] as const;
export type AccessComponent = (typeof ACCESS_COMPONENTS)[number];
export type AccessComponents = Partial<Record<AccessComponent, number>>;

export const ACCESS_COMPONENT_INFO: Record<
  AccessComponent,
  { label: string; weight: number; source: 'network' | 'assessment'; description: string }
> = {
  gateways: {
    label: 'Gateways',
    weight: 0.25,
    source: 'network',
    description:
      'Distance to the nearest airport (55%) and to the nearest seaport or bus terminal (45%). Full marks within 10 km of an airport and 2 km of a port or terminal; none beyond 200 km and 60 km.',
  },
  health: {
    label: 'Emergency care',
    weight: 0.15,
    source: 'network',
    description: 'Distance to the nearest hospital: full marks within 5 km, none beyond 60 km.',
  },
  road: {
    label: 'Last-mile access',
    weight: 0.15,
    source: 'assessment',
    description:
      'The way to the site: paved road 100, gravel 70, unpaved 45, boat only 35, trail only 20. Plus 10 when public transport reaches it; minus 1 for every 4 minutes of transfer beyond 15 minutes (at most 30).',
  },
  terrain: {
    label: 'Physical effort',
    weight: 0.1,
    source: 'assessment',
    description: 'Effort needed on site: easy 100, moderate 65, difficult 35, strenuous 15.',
  },
  facilities: {
    label: 'Visitor facilities',
    weight: 0.15,
    source: 'assessment',
    description: `Share of the ${SITE_FACILITIES.length} basic facilities present: parking, restrooms, drinking water, food, lodging nearby, mobile signal, tourist information and first aid.`,
  },
  universal: {
    label: 'Universal design',
    weight: 0.2,
    source: 'assessment',
    description: `Share of the ${PWD_FEATURES.length} features for persons with disability, seniors and families present: passable paths, ramps, accessible restrooms, PWD parking, handrails, tactile signage, staff assistance and rest areas.`,
  },
};

/** Lower bound of each grade. */
export const ACCESS_GRADE_MIN: Record<AccessGrade, number> = { A: 80, B: 65, C: 50, D: 35, E: 0 };

export const ROAD_ACCESS_SCORE: Record<RoadAccess, number> = { paved: 100, gravel: 70, unpaved: 45, boat_only: 35, trail_only: 20 };
export const EFFORT_SCORE: Record<EffortLevel, number> = { easy: 100, moderate: 65, difficult: 35, strenuous: 15 };

/** Distances (metres) at which a component has full marks and none – linear in between. */
export const DISTANCE_DECAY = {
  airport: { full: 10_000, none: 200_000 },
  port: { full: 2_000, none: 60_000 },
  hospital: { full: 5_000, none: 60_000 },
} as const;

export interface AccessAssessmentInput {
  roadAccess: RoadAccess;
  effort: EffortLevel;
  lastMileMinutes: number | null;
  publicTransport: boolean;
  facilities: readonly SiteFacility[];
  pwdFeatures: readonly PwdFeature[];
}

export interface AccessInputs {
  /** Distance to the nearest airport, metres – null when no airport is on record. */
  airportM: number | null;
  /** Distance to the nearest seaport or land terminal, metres. */
  portM: number | null;
  hospitalM: number | null;
  /** The latest on-site assessment, if any. */
  assessment: AccessAssessmentInput | null;
}

export interface AccessResult {
  score: number | null;
  grade: AccessGrade | null;
  /** No on-site assessment yet: only the facility network is known. */
  provisional: boolean;
  components: AccessComponents;
}

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

/** 100 at `full` metres or closer, 0 at `none` or further, linear in between. */
export function distanceScore(meters: number, decay: { full: number; none: number }): number {
  if (meters <= decay.full) return 100;
  if (meters >= decay.none) return 0;
  return (100 * (decay.none - meters)) / (decay.none - decay.full);
}

export function gradeFor(score: number | null | undefined): AccessGrade | null {
  if (score == null || !Number.isFinite(score)) return null;
  return ACCESS_GRADES.find((g) => score >= ACCESS_GRADE_MIN[g]) ?? 'E';
}

export function roadScore(a: Pick<AccessAssessmentInput, 'roadAccess' | 'publicTransport' | 'lastMileMinutes'>): number {
  const transfer = Math.max(0, (a.lastMileMinutes ?? 0) - 15);
  return clamp(ROAD_ACCESS_SCORE[a.roadAccess] + (a.publicTransport ? 10 : 0) - Math.min(30, transfer / 4));
}

/** The four components an on-site assessment provides. */
export function assessmentComponents(a: AccessAssessmentInput): Required<Pick<AccessComponents, 'road' | 'terrain' | 'facilities' | 'universal'>> {
  return {
    road: roadScore(a),
    terrain: EFFORT_SCORE[a.effort],
    facilities: (100 * new Set(a.facilities).size) / SITE_FACILITIES.length,
    universal: (100 * new Set(a.pwdFeatures).size) / PWD_FEATURES.length,
  };
}

/** The weighted mean of the components that are known (one decimal) and its grade. */
export function combineComponents(components: AccessComponents): { score: number | null; grade: AccessGrade | null } {
  let weighted = 0;
  let weights = 0;
  for (const key of ACCESS_COMPONENTS) {
    const value = components[key];
    if (value == null) continue;
    weighted += value * ACCESS_COMPONENT_INFO[key].weight;
    weights += ACCESS_COMPONENT_INFO[key].weight;
  }
  const score = weights > 0 ? round1(weighted / weights) : null;
  return { score, grade: gradeFor(score) };
}

export function computeAccess(input: AccessInputs): AccessResult {
  const components: AccessComponents = {};
  const airport = input.airportM == null ? null : distanceScore(input.airportM, DISTANCE_DECAY.airport);
  const port = input.portM == null ? null : distanceScore(input.portM, DISTANCE_DECAY.port);
  if (airport != null && port != null) components.gateways = 0.55 * airport + 0.45 * port;
  else if (airport != null || port != null) components.gateways = (airport ?? port)!;
  if (input.hospitalM != null) components.health = distanceScore(input.hospitalM, DISTANCE_DECAY.hospital);
  if (input.assessment) Object.assign(components, assessmentComponents(input.assessment));

  const { score, grade } = combineComponents(components);
  for (const key of ACCESS_COMPONENTS) {
    const value = components[key];
    if (value != null) components[key] = round1(value);
  }
  return { score, grade, provisional: !input.assessment, components };
}

// ── Travel time ──────────────────────────────────────────────────────────────
/**
 * Rough door-to-door speeds for estimates from straight-line distance: average speed (km/h), a detour factor for
 * winding roads, and a fixed overhead (waiting, boarding) in minutes.
 */
export const TRAVEL_SPEEDS: Record<TravelMode | 'boat' | 'flight', { kmh: number; detour: number; overheadMin: number }> = {
  car: { kmh: 40, detour: 1.35, overheadMin: 0 },
  motorcycle: { kmh: 38, detour: 1.35, overheadMin: 0 },
  bus: { kmh: 30, detour: 1.35, overheadMin: 15 },
  bicycle: { kmh: 14, detour: 1.3, overheadMin: 0 },
  walk: { kmh: 4.5, detour: 1.25, overheadMin: 0 },
  boat: { kmh: 25, detour: 1.1, overheadMin: 30 },
  flight: { kmh: 600, detour: 1.05, overheadMin: 120 },
};

/** Estimated travel time in minutes for a straight-line distance. */
export function travelMinutes(distanceM: number, mode: keyof typeof TRAVEL_SPEEDS): number {
  const s = TRAVEL_SPEEDS[mode];
  return s.overheadMin + (distanceM / 1000) * s.detour * (60 / s.kmh);
}

/** The straight-line distance (metres) that can be covered in `minutes` – the inverse of travelMinutes. */
export function reachRadiusM(minutes: number, mode: keyof typeof TRAVEL_SPEEDS): number {
  const s = TRAVEL_SPEEDS[mode];
  return Math.max(0, ((minutes - s.overheadMin) * s.kmh * 1000) / (60 * s.detour));
}

// ── Plain-language notes ─────────────────────────────────────────────────────
export interface AccessNote {
  tone: 'good' | 'caution';
  text: string;
}

/** Strengths and cautions shown next to a destination's score. */
export function accessNotes(input: AccessInputs): AccessNote[] {
  const notes: AccessNote[] = [];
  if (input.airportM != null) {
    if (input.airportM <= 30_000) notes.push({ tone: 'good', text: `Airport ${formatDistance(input.airportM)} away` });
    else if (input.airportM >= 120_000) notes.push({ tone: 'caution', text: `Nearest airport is ${formatDistance(input.airportM)} away` });
  }
  if (input.hospitalM != null) {
    if (input.hospitalM <= 10_000) notes.push({ tone: 'good', text: `Hospital within ${formatDistance(input.hospitalM)}` });
    else if (input.hospitalM >= 40_000) notes.push({ tone: 'caution', text: `Nearest hospital is ${formatDistance(input.hospitalM)} away` });
  }
  const a = input.assessment;
  if (!a) return notes;
  if (a.roadAccess === 'paved') notes.push({ tone: 'good', text: ROAD_ACCESS_LABELS.paved });
  else notes.push({ tone: 'caution', text: ROAD_ACCESS_LABELS[a.roadAccess] });
  if (a.publicTransport) notes.push({ tone: 'good', text: 'Reachable by public transport' });
  if (a.lastMileMinutes != null && a.lastMileMinutes > 45) notes.push({ tone: 'caution', text: `${a.lastMileMinutes} min transfer from the jump-off point` });
  if (a.effort === 'easy') notes.push({ tone: 'good', text: 'Easy terrain' });
  else if (a.effort !== 'moderate') notes.push({ tone: 'caution', text: `${EFFORT_LABELS[a.effort]} terrain` });
  const pwd = new Set(a.pwdFeatures);
  if (pwd.has('wheelchair_paths') && pwd.has('ramps')) notes.push({ tone: 'good', text: 'Wheelchair-friendly paths and ramps' });
  else if (pwd.size === 0) notes.push({ tone: 'caution', text: 'No features for persons with disability recorded' });
  const facilities = new Set(a.facilities);
  if (!facilities.has('restrooms')) notes.push({ tone: 'caution', text: 'No restrooms on site' });
  if (!facilities.has('mobile_signal')) notes.push({ tone: 'caution', text: 'Weak or no mobile signal' });
  return notes;
}
