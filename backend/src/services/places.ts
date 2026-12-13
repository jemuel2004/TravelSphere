/** Places to stay, eat and get cash near a point – for the destination page. */
import { NEARBY_PLACES_RADIUS_M, PLACE_GROUP_KINDS, type PlaceKind } from '../../../shared/constants.js';
import type { NearbyPlace, NearbyPlaces } from '../../../shared/types.js';
import { query, type Db } from '../db/pool.js';

export const PLACE_COLUMNS = `p.id, p.kind, p.name, p.latitude, p.longitude, p.province, p.municipality, p.address,
  p.opening_hours AS "openingHours", p.rooms, p.beds, p.phone, p.website, p.source, p.source_ref AS "sourceRef"`;

/** How many of each kind lie within the radius, and the closest few of each group. */
export async function nearbyPlaces(lat: number, lng: number, db: Db, perGroup = 6, radiusM = NEARBY_PLACES_RADIUS_M): Promise<NearbyPlaces> {
  const [counts, nearest] = await Promise.all([
    query<{ kind: PlaceKind; n: number }>(
      `SELECT p.kind, count(*)::int AS n FROM places p
        WHERE point(p.longitude, p.latitude) <@ search_box($1, $2, $3) AND haversine_m($1, $2, p.latitude, p.longitude) <= $3
        GROUP BY p.kind`,
      [lat, lng, radiusM],
      db,
    ),
    query<NearbyPlace & { grp: 'stay' | 'food' | 'money' }>(
      `SELECT y.id, y.kind, y.name, y.latitude, y.longitude, y.address, y."distanceM", y.grp
         FROM (SELECT x.*, row_number() OVER (PARTITION BY x.grp ORDER BY x."distanceM", x.id) AS rn
                 FROM (SELECT p.id, p.kind, p.name, p.latitude, p.longitude, p.address,
                              round(haversine_m($1, $2, p.latitude, p.longitude))::int AS "distanceM",
                              CASE WHEN p.kind = ANY($4::text[]) THEN 'stay' WHEN p.kind = ANY($5::text[]) THEN 'food' ELSE 'money' END AS grp
                         FROM places p
                        WHERE point(p.longitude, p.latitude) <@ search_box($1, $2, $3)) x
                WHERE x."distanceM" <= $3) y
        WHERE y.rn <= $6
        ORDER BY y."distanceM"`,
      [lat, lng, radiusM, PLACE_GROUP_KINDS.stay, PLACE_GROUP_KINDS.food, perGroup],
      db,
    ),
  ]);
  const pick = (grp: 'stay' | 'food' | 'money') => nearest.filter((p) => p.grp === grp).map(({ grp: _grp, ...p }) => p);
  return {
    radiusM,
    counts: Object.fromEntries(counts.map((c) => [c.kind, c.n])),
    stay: pick('stay'),
    food: pick('food'),
    money: pick('money'),
  };
}
