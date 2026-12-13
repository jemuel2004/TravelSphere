/** SQL building blocks for destinations, shared by the list, the map, the exports, the analysis and the reports. */
import {
  ACCESS_GRADES,
  DESTINATION_CATEGORIES,
  REGION_CODES,
  REGIONS,
  themeCategories,
  type FeeLevel,
} from '../../../shared/constants.js';
import type { DestinationFilters, DestinationSort } from '../../../shared/schemas.js';
import { POINT_FLAGS, type MapPoint, type SessionUser } from '../../../shared/types.js';
import { COVER_JSON_SQL } from './photos.js';
import { statusFilter } from './publishing.js';
import { type Params, likePattern } from '../utils/sql.js';

/** Columns of a DestinationSummary for alias `d`. */
export const DESTINATION_SUMMARY_COLUMNS = (a = 'd') => `
  ${a}.id, ${a}.slug, ${a}.name, ${a}.category, ${a}.summary, ${a}.region_code AS "regionCode", ${a}.province,
  ${a}.municipality, ${a}.latitude, ${a}.longitude, ${a}.activities, ${a}.best_months AS "bestMonths",
  ${a}.entrance_fee AS "entranceFee", ${a}.rating_avg AS "ratingAvg", ${a}.rating_count AS "ratingCount",
  json_build_object('score', ${a}.access_score, 'grade', ${a}.access_grade, 'provisional', ${a}.access_provisional) AS access,
  ${COVER_JSON_SQL(a)} AS cover,
  ${a}.status, ${a}.published_at AS "publishedAt", ${a}.updated_at AS "updatedAt"`;

/** A DestinationRef plus place and grade, as JSON for alias `a` (lists inside other objects). */
export const DESTINATION_BRIEF_JSON = (a = 'd') =>
  `json_build_object('id', ${a}.id, 'slug', ${a}.slug, 'name', ${a}.name, 'category', ${a}.category,
     'province', ${a}.province, 'municipality', ${a}.municipality, 'latitude', ${a}.latitude, 'longitude', ${a}.longitude,
     'ratingAvg', ${a}.rating_avg,
     'access', json_build_object('score', ${a}.access_score, 'grade', ${a}.access_grade, 'provisional', ${a}.access_provisional))`;

export const DESTINATION_REF_JSON = (a = 'd') =>
  `json_build_object('id', ${a}.id, 'slug', ${a}.slug, 'name', ${a}.name, 'category', ${a}.category)`;

const FEE_SQL: Record<FeeLevel, string> = {
  free: 'd.entrance_fee = 0',
  low: 'd.entrance_fee > 0 AND d.entrance_fee <= 100',
  mid: 'd.entrance_fee > 100 AND d.entrance_fee <= 500',
  high: 'd.entrance_fee > 500',
};

/** WHERE conditions for the destination filters (alias `d`). The status filter is always included. */
export function destinationWhere(f: DestinationFilters, viewer: SessionUser | null | undefined, p: Params): string[] {
  const where = [statusFilter('d.status', 'destinations', viewer, f.status, p)];
  if (f.q) {
    const like = p.add(likePattern(f.q));
    // Word similarity forgives typos in part of a name ("boracai", "Chocolate Hils", "Kawasan Fals").
    where.push(`(d.name ILIKE ${like} OR d.municipality ILIKE ${like} OR d.province ILIKE ${like} OR ${p.add(f.q)} <% d.name)`);
  }
  const categories = new Set<string>(f.category ?? []);
  for (const theme of f.theme ?? []) for (const c of themeCategories(theme)) categories.add(c);
  if (categories.size) where.push(`d.category = ANY(${p.add([...categories])}::text[])`);
  const regions = new Set<string>(f.region ?? []);
  if (f.islandGroup) {
    const inGroup = new Set<string>(REGION_CODES.filter((r) => REGIONS[r].group === f.islandGroup));
    if (regions.size) {
      // Both given: the chosen regions within the island group.
      for (const r of [...regions]) if (!inGroup.has(r)) regions.delete(r);
      if (!regions.size) where.push('false');
    } else {
      for (const r of inGroup) regions.add(r);
    }
  }
  if (regions.size) where.push(`d.region_code = ANY(${p.add([...regions])}::text[])`);
  if (f.province) where.push(`d.province = ${p.add(f.province)}`);
  if (f.activity?.length) where.push(`d.activities && ${p.add(f.activity)}::text[]`);
  if (f.grade?.length) where.push(`d.access_grade = ANY(${p.add(f.grade)}::text[])`);
  // No best months listed means good all year round.
  if (f.month) where.push(`(cardinality(d.best_months) = 0 OR ${p.add(f.month)}::smallint = ANY(d.best_months))`);
  if (f.fee) where.push(`(${FEE_SQL[f.fee]})`);
  if (f.minRating) where.push(`d.rating_avg >= ${p.add(f.minRating)}`);
  if (f.pwd) where.push(`coalesce((d.access_components->>'universal')::numeric, 0) > 0`);
  if (f.assessed !== undefined) where.push(f.assessed ? 'NOT d.access_provisional' : 'd.access_provisional');
  return where;
}

/** ORDER BY for the destination list; `distance` needs the haversine expression of the `near` point. */
export function destinationOrder(sort: DestinationSort, distanceExpr: string | null): string {
  switch (sort) {
    case 'rating':
      return 'd.rating_avg DESC NULLS LAST, d.rating_count DESC, lower(d.name)';
    case 'access':
      return 'd.access_score DESC NULLS LAST, lower(d.name)';
    case 'recent':
      return 'd.published_at DESC NULLS LAST, d.created_at DESC';
    case 'distance':
      return distanceExpr ? `${distanceExpr}, lower(d.name)` : 'lower(d.name)';
    case 'featured':
      // Profiles written by tourism officers, then places with a photo – in an order that changes every day.
      return `(d.attribution IS NULL) DESC, EXISTS (SELECT 1 FROM photos fp WHERE fp.destination_id = d.id) DESC, md5(d.id::text || current_date::text)`;
    default:
      return 'lower(d.name), d.id';
  }
}

/** The SELECT list of a map point row; turned into a MapPoint tuple by toMapPoint. */
export const MAP_POINT_COLUMNS = `d.id, d.latitude AS lat, d.longitude AS lng, d.category, d.access_grade AS grade,
  d.access_provisional AS provisional, coalesce((d.access_components->>'universal')::numeric, 0) > 0 AS pwd,
  d.status <> 'published' AS unpublished`;

export interface MapPointRow {
  id: number;
  lat: number;
  lng: number;
  category: string;
  grade: string | null;
  provisional: boolean;
  pwd: boolean;
  unpublished: boolean;
  favorite?: boolean;
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

export function toMapPoint(r: MapPointRow): MapPoint {
  const flags =
    (r.provisional ? POINT_FLAGS.provisional : 0) |
    (r.pwd ? POINT_FLAGS.pwd : 0) |
    (r.unpublished ? POINT_FLAGS.unpublished : 0) |
    (r.favorite ? POINT_FLAGS.favorite : 0);
  return [
    r.id,
    round6(r.lat),
    round6(r.lng),
    DESTINATION_CATEGORIES.indexOf(r.category as never),
    r.grade ? ACCESS_GRADES.indexOf(r.grade as never) : -1,
    flags,
  ];
}
