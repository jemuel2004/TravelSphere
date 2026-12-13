/**
 * Spatial analysis: destinations inside an area, hotspot grids, choropleths by boundary layer, and what can be
 * reached from any point (nearest gateways and services, destinations within a travel time, its accessibility).
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { computeAccess, reachRadiusM, travelMinutes } from '../../../shared/accessibility.js';
import {
  ACCESS_GRADES,
  DESTINATION_CATEGORIES,
  FACILITY_KINDS,
  PH_BOUNDS,
  provinceFromBoundary,
  type AccessGrade,
  type DestinationCategory,
  type FacilityKind,
  type HotspotMetric,
  type PublishStatus,
} from '../../../shared/constants.js';
import { can } from '../../../shared/permissions.js';
import { ringAreaM2, ringBbox } from '../../../shared/geo.js';
import { areaAnalysisSchema, choroplethQuerySchema, hotspotQuerySchema, proximityQuerySchema, qp } from '../../../shared/schemas.js';
import type { AreaAnalysis, AreaDestination, ChoroplethValue, HotspotCell, ProximityResult } from '../../../shared/types.js';
import { maybeOne, pool, query } from '../db/pool.js';
import { inputsAt, loadNetwork, nearestFacilities, toAccessInputs } from '../services/access.js';
import { DESTINATION_BRIEF_JSON } from '../services/destinations.js';
import { pointInFeatureSql } from '../services/layer-import.js';
import { canView } from '../services/publishing.js';
import { forbidden, notFound } from '../utils/http.js';
import { Params } from '../utils/sql.js';

export const analysisRouter = Router();

/** `?scope=manage` lets staff who manage destinations include drafts; otherwise analyses use published destinations. */
const scopeSchema = z.object({ scope: qp(z.enum(['public', 'manage']).default('public')) });
function scopeFilter(req: Request): string {
  const { scope } = scopeSchema.parse(req.query);
  if (scope === 'public') return `d.status = 'published'`;
  if (!can(req.user?.role, 'destinations.edit') && !can(req.user?.role, 'reports.view')) throw forbidden('Only staff can analyse unpublished destinations.');
  return 'true';
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

analysisRouter.post('/area', async (req, res) => {
  const input = areaAnalysisSchema.parse(req.body);
  const visible = scopeFilter(req);
  const p = new Params();
  let shape: string;
  let facilityShape: string;
  let areaM2: number;
  let prefilter: string;
  if (input.kind === 'polygon') {
    const bb = ringBbox(input.ring);
    const literal = p.add(`(${input.ring.map(([lng, lat]) => `(${lng},${lat})`).join(',')})`);
    shape = `point(d.longitude, d.latitude) <@ ${literal}::polygon`;
    facilityShape = `point(f.longitude, f.latitude) <@ ${literal}::polygon`;
    prefilter = `box(point(${p.add(bb[0])}, ${p.add(bb[1])}), point(${p.add(bb[2])}, ${p.add(bb[3])}))`;
    areaM2 = ringAreaM2(input.ring);
  } else {
    const [lng, lat] = input.center;
    const [latP, lngP, rP] = [p.add(lat), p.add(lng), p.add(input.radiusM)];
    shape = `haversine_m(${latP}, ${lngP}, d.latitude, d.longitude) <= ${rP}`;
    facilityShape = `haversine_m(${latP}, ${lngP}, f.latitude, f.longitude) <= ${rP}`;
    prefilter = `search_box(${latP}, ${lngP}, ${rP})`;
    areaM2 = Math.PI * input.radiusM ** 2;
  }
  const [items, facilities] = await Promise.all([
    query<AreaDestination & { rating: number | null; score: number | null }>(
      `SELECT d.id, d.slug, d.name, d.category, d.latitude, d.longitude, d.province, d.rating_avg AS "ratingAvg",
              json_build_object('score', d.access_score, 'grade', d.access_grade, 'provisional', d.access_provisional) AS access,
              d.rating_avg AS rating, d.access_score AS score
         FROM destinations d
        WHERE ${visible} AND point(d.longitude, d.latitude) <@ ${prefilter} AND ${shape}
        ORDER BY d.access_score DESC NULLS LAST, lower(d.name) LIMIT 2000`,
      p.values,
    ),
    query<{ kind: FacilityKind; count: number }>(
      `SELECT f.kind, count(*)::int AS count FROM facilities f
        WHERE f.is_active AND point(f.longitude, f.latitude) <@ ${prefilter} AND ${facilityShape} GROUP BY f.kind`,
      p.values,
    ),
  ]);
  const byCategory = new Map<DestinationCategory, number>();
  const byGrade = new Map<AccessGrade | 'unrated', number>();
  let scoreSum = 0;
  let scored = 0;
  let ratingSum = 0;
  let rated = 0;
  for (const d of items) {
    byCategory.set(d.category, (byCategory.get(d.category) ?? 0) + 1);
    const g = d.access.grade ?? 'unrated';
    byGrade.set(g, (byGrade.get(g) ?? 0) + 1);
    if (d.score != null) {
      scoreSum += d.score;
      scored++;
    }
    if (d.rating != null) {
      ratingSum += d.rating;
      rated++;
    }
  }
  const result: AreaAnalysis = {
    areaM2: Math.round(areaM2),
    destinations: items.length,
    byCategory: DESTINATION_CATEGORIES.filter((c) => byCategory.has(c)).map((category) => ({ category, count: byCategory.get(category)! })),
    byGrade: [...ACCESS_GRADES, 'unrated' as const].filter((g) => byGrade.has(g)).map((grade) => ({ grade, count: byGrade.get(grade)! })),
    avgAccess: scored ? Math.round((scoreSum / scored) * 10) / 10 : null,
    avgRating: rated ? Math.round((ratingSum / rated) * 100) / 100 : null,
    facilities: FACILITY_KINDS.flatMap((kind) => {
      const n = facilities.find((f) => f.kind === kind)?.count;
      return n ? [{ kind, count: n }] : [];
    }),
    items: items.slice(0, 500).map(({ rating: _r, score: _s, ...d }) => d),
  };
  res.json(result);
});

analysisRouter.get('/hotspots', async (req, res) => {
  const { cell, metric } = hotspotQuerySchema.parse(req.query);
  const visible = scopeFilter(req);
  const rows = await query<{ gy: number; gx: number; destinations: number; categories: number; avgAccess: number | null; reviews: number }>(
    `SELECT floor(d.latitude / $1)::int AS gy, floor(d.longitude / $1)::int AS gx,
            count(*)::int AS destinations, count(DISTINCT d.category)::int AS categories,
            round(avg(d.access_score), 1)::float8 AS "avgAccess", sum(d.rating_count)::int AS reviews
       FROM destinations d WHERE ${visible}
      GROUP BY 1, 2`,
    [cell],
  );
  const pick: Record<HotspotMetric, (r: (typeof rows)[number]) => number> = {
    destinations: (r) => r.destinations,
    variety: (r) => r.categories,
    access: (r) => r.avgAccess ?? 0,
    reviews: (r) => r.reviews,
  };
  const cells: HotspotCell[] = rows
    .map((r) => ({
      lat: round6(r.gy * cell),
      lng: round6(r.gx * cell),
      size: cell,
      value: pick[metric](r),
      destinations: r.destinations,
      categories: r.categories,
      avgAccess: r.avgAccess,
      reviews: r.reviews,
    }))
    .filter((c) => c.value > 0)
    .sort((a, b) => b.value - a.value);
  res.json({ cells, metric, cell });
});

analysisRouter.get('/choropleth', async (req, res) => {
  const { layerId, metric } = choroplethQuerySchema.parse(req.query);
  const visible = scopeFilter(req);
  const layer = await maybeOne<{ status: PublishStatus; name: string }>('SELECT status, name FROM map_layers WHERE id = $1', [layerId]);
  if (!layer || !canView(layer.status, 'layers', req.user)) throw notFound('Map layer');
  // Each destination counts once, in the first feature that contains it.
  const counts = await query<{ featureId: number; destinations: number; avgAccess: number | null; avgRating: number | null }>(
    `SELECT x.feature_id AS "featureId", count(*)::int AS destinations,
            round(avg(d.access_score), 1)::float8 AS "avgAccess", round(avg(d.rating_avg), 2)::float8 AS "avgRating"
       FROM destinations d
       CROSS JOIN LATERAL (
         SELECT f.id AS feature_id FROM layer_features f
          WHERE f.layer_id = $1 AND f.bbox @> box(point(d.longitude, d.latitude), point(d.longitude, d.latitude))
            AND ${pointInFeatureSql('d.longitude', 'd.latitude')}
          LIMIT 1) x
      WHERE ${visible}
      GROUP BY x.feature_id`,
    [layerId],
  );
  const features = await query<{ id: number; name: string | null; areaM2: number | null }>(
    'SELECT id, name, area_m2 AS "areaM2" FROM layer_features WHERE layer_id = $1',
    [layerId],
  );
  const byId = new Map(counts.map((c) => [c.featureId, c]));
  const values: ChoroplethValue[] = features.map((f) => {
    const c = byId.get(f.id);
    const n = c?.destinations ?? 0;
    let value: number | null;
    switch (metric) {
      case 'density':
        value = f.areaM2 ? Math.round((n / (f.areaM2 / 1e9)) * 100) / 100 : null;
        break;
      case 'access':
        value = c?.avgAccess ?? null;
        break;
      case 'rating':
        value = c?.avgRating ?? null;
        break;
      default:
        value = n;
    }
    return { featureId: f.id, name: f.name, value, destinations: n };
  });
  res.json({ values, metric, layer: layer.name });
});

/** What is reachable from a point: nearest facilities, destinations within a travel time, and the point's accessibility. */
analysisRouter.get('/proximity', async (req, res) => {
  const q = proximityQuerySchema.parse(req.query);
  const radiusM = Math.round(reachRadiusM(q.minutes, q.mode));
  const [nearest, network, candidates] = await Promise.all([
    nearestFacilities(q.lat, q.lng, pool),
    loadNetwork(pool),
    query<{ brief: AreaDestination; distanceM: number }>(
      `SELECT ${DESTINATION_BRIEF_JSON('d')} AS brief, haversine_m($1, $2, d.latitude, d.longitude) AS "distanceM"
         FROM destinations d
        WHERE d.status = 'published' AND point(d.longitude, d.latitude) <@ search_box($1, $2, $3)
          AND haversine_m($1, $2, d.latitude, d.longitude) <= $3
        ORDER BY 2 LIMIT 200`,
      [q.lat, q.lng, radiusM],
    ).then((rows) => rows.map((r) => ({ ...r.brief, distanceM: r.distanceM }))),
  ]);
  const access = computeAccess(toAccessInputs(inputsAt(q.lat, q.lng, network), null));
  const body: ProximityResult = {
    point: { lat: q.lat, lng: q.lng },
    mode: q.mode,
    minutes: q.minutes,
    access: { score: access.score, grade: access.grade, provisional: true, components: access.components },
    nearest,
    reachable: candidates
      .map((d) => ({ ...d, distanceM: Math.round(d.distanceM), minutes: Math.round(travelMinutes(d.distanceM, q.mode)) }))
      .filter((d) => d.minutes <= q.minutes)
      .slice(0, 100),
    radiusM,
  };
  res.json(body);
});

/** Areas (published boundary and protected-area layers) that contain a point, and the province it is in. */
analysisRouter.get('/where', async (req, res) => {
  const { lat, lng } = z
    .object({
      lat: z.coerce.number().min(PH_BOUNDS.minLat).max(PH_BOUNDS.maxLat),
      lng: z.coerce.number().min(PH_BOUNDS.minLng).max(PH_BOUNDS.maxLng),
    })
    .parse(req.query);
  const areas = await query<{ name: string | null; layer: string; category: string }>(
    `SELECT f.name, l.name AS layer, l.category
       FROM layer_features f JOIN map_layers l ON l.id = f.layer_id
      WHERE l.status = 'published' AND l.category IN ('boundary', 'protected_area', 'tourism_zone', 'hazard')
        AND f.bbox @> box(point($2, $1), point($2, $1)) AND ${pointInFeatureSql('$2::float8', '$1::float8')}
      ORDER BY l.category, l.name LIMIT 10`,
    [lat, lng],
  );
  const province = areas.filter((a) => a.category === 'boundary').map((a) => provinceFromBoundary(a.name)).find(Boolean) ?? null;
  res.json({ areas, province });
});
