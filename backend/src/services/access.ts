/**
 * Keeps the stored accessibility index of destinations current (shared/accessibility.ts computes it).
 *
 * Recompute after anything the score depends on changes:
 *   - a destination's location            → that destination
 *   - an assessment is added/edited/removed → that destination
 *   - the facility network changes          → every destination
 */
import { computeAccess, travelMinutes, type AccessAssessmentInput, type AccessInputs } from '../../../shared/accessibility.js';
import { FACILITY_KINDS, type FacilityKind } from '../../../shared/constants.js';
import { haversineM } from '../../../shared/geo.js';
import type { NearestFacility } from '../../../shared/types.js';
import { query, type Db } from '../db/pool.js';

interface Located {
  id: number;
  latitude: number;
  longitude: number;
}

/** Distances (metres) and ids of the facilities an accessibility score is computed from. */
export interface StoredAccessInputs {
  airportM: number | null;
  airportId: number | null;
  portM: number | null;
  portId: number | null;
  hospitalM: number | null;
  hospitalId: number | null;
}

function nearest(lat: number, lng: number, list: Located[]): { id: number; m: number } | null {
  let best: { id: number; m: number } | null = null;
  for (const f of list) {
    const m = haversineM(lat, lng, f.latitude, f.longitude);
    if (!best || m < best.m) best = { id: f.id, m };
  }
  return best;
}

/** The facility network that scores are computed against: active airports, ports and terminals, and hospitals. */
export async function loadNetwork(db: Db): Promise<{ airports: Located[]; ports: Located[]; hospitals: Located[] }> {
  const rows = await query<Located & { kind: FacilityKind }>(
    `SELECT id, kind, latitude, longitude FROM facilities WHERE is_active AND kind IN ('airport', 'seaport', 'terminal', 'hospital')`,
    [],
    db,
  );
  return {
    airports: rows.filter((r) => r.kind === 'airport'),
    ports: rows.filter((r) => r.kind === 'seaport' || r.kind === 'terminal'),
    hospitals: rows.filter((r) => r.kind === 'hospital'),
  };
}

export function inputsAt(lat: number, lng: number, network: Awaited<ReturnType<typeof loadNetwork>>): StoredAccessInputs {
  const airport = nearest(lat, lng, network.airports);
  const port = nearest(lat, lng, network.ports);
  const hospital = nearest(lat, lng, network.hospitals);
  const round = (m: number | undefined) => (m === undefined ? null : Math.round(m));
  return {
    airportM: round(airport?.m),
    airportId: airport?.id ?? null,
    portM: round(port?.m),
    portId: port?.id ?? null,
    hospitalM: round(hospital?.m),
    hospitalId: hospital?.id ?? null,
  };
}

export const toAccessInputs = (stored: Partial<StoredAccessInputs>, assessment: AccessAssessmentInput | null): AccessInputs => ({
  airportM: stored.airportM ?? null,
  portM: stored.portM ?? null,
  hospitalM: stored.hospitalM ?? null,
  assessment,
});

/** SELECT of the latest assessment per destination, as AccessAssessmentInput fields (alias the destination id). */
export const LATEST_ASSESSMENT_SQL = `
  SELECT DISTINCT ON (a.destination_id)
         a.destination_id AS "destinationId", a.road_access AS "roadAccess", a.effort,
         a.last_mile_minutes AS "lastMileMinutes", a.public_transport AS "publicTransport",
         a.facilities, a.pwd_features AS "pwdFeatures"
    FROM accessibility_assessments a`;
const LATEST_ORDER = 'ORDER BY a.destination_id, a.assessed_on DESC, a.id DESC';

/** Recomputes and stores the score of the given destinations (all of them when `ids` is omitted). Returns the count. */
export async function recomputeAccess(db: Db, ids?: readonly number[]): Promise<number> {
  if (ids && ids.length === 0) return 0;
  const destinations = await query<Located>(
    `SELECT id, latitude, longitude FROM destinations ${ids ? 'WHERE id = ANY($1::int[])' : ''}`,
    ids ? [ids] : [],
    db,
  );
  if (!destinations.length) return 0;
  const network = await loadNetwork(db);
  const latest = await query<AccessAssessmentInput & { destinationId: number }>(
    `${LATEST_ASSESSMENT_SQL} WHERE a.destination_id = ANY($1::int[]) ${LATEST_ORDER}`,
    [destinations.map((d) => d.id)],
    db,
  );
  const byDestination = new Map(latest.map((a) => [a.destinationId, a]));
  const rows = destinations.map((d) => {
    const inputs = inputsAt(d.latitude, d.longitude, network);
    const result = computeAccess(toAccessInputs(inputs, byDestination.get(d.id) ?? null));
    return { id: d.id, score: result.score, grade: result.grade, components: result.components, inputs, provisional: result.provisional };
  });
  for (let i = 0; i < rows.length; i += 500) {
    await query(
      `UPDATE destinations d
          SET access_score = v.score, access_grade = v.grade, access_components = v.components, access_inputs = v.inputs,
              access_provisional = v.provisional, access_computed_at = now()
         FROM jsonb_to_recordset($1::jsonb) AS v(id int, score numeric, grade text, components jsonb, inputs jsonb, provisional boolean)
        WHERE d.id = v.id`,
      [JSON.stringify(rows.slice(i, i + 500))],
      db,
    );
  }
  return rows.length;
}

/** The nearest active facility of each kind to a point, with distance and estimated driving time. */
export async function nearestFacilities(lat: number, lng: number, db: Db, kinds: readonly FacilityKind[] = FACILITY_KINDS): Promise<NearestFacility[]> {
  const rows = await query<NearestFacility['facility'] & { distanceM: number }>(
    `SELECT DISTINCT ON (kind) id, name, kind, code, latitude, longitude, municipality, province,
            haversine_m($1, $2, latitude, longitude) AS "distanceM"
       FROM facilities
      WHERE is_active AND kind = ANY($3::text[])
      ORDER BY kind, haversine_m($1, $2, latitude, longitude)`,
    [lat, lng, kinds],
    db,
  );
  return rows
    .map(({ distanceM, ...facility }) => ({ kind: facility.kind, facility, distanceM: Math.round(distanceM), minutes: Math.round(travelMinutes(distanceM, 'car')) }))
    .sort((a, b) => FACILITY_KINDS.indexOf(a.kind) - FACILITY_KINDS.indexOf(b.kind));
}
