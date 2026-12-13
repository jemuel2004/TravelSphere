/**
 * GeoJSON → map layer: validation, feature names, bounding boxes, areas and the polygon rings used for
 * point-in-area queries. Used by the upload in Admin Panel → Map layers and by the seed (province boundaries).
 */
import { z } from 'zod';
import { MAX_LAYER_FEATURES } from '../../../shared/constants.js';
import { ringAreaM2 } from '../../../shared/geo.js';
import type { LayerMetaInput } from '../../../shared/schemas.js';
import type { GeoJsonGeometry } from '../../../shared/types.js';
import { one, query, type Db } from '../db/pool.js';
import { badRequest } from '../utils/http.js';

const position = z
  .array(z.number().finite())
  .min(2)
  .transform((p) => [Math.round(p[0]! * 1e6) / 1e6, Math.round(p[1]! * 1e6) / 1e6] as [number, number]);
const geometrySchema: z.ZodType<GeoJsonGeometry> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: position }),
  z.object({ type: z.literal('MultiPoint'), coordinates: z.array(position) }),
  z.object({ type: z.literal('LineString'), coordinates: z.array(position).min(2) }),
  z.object({ type: z.literal('MultiLineString'), coordinates: z.array(z.array(position).min(2)) }),
  z.object({ type: z.literal('Polygon'), coordinates: z.array(z.array(position).min(4)).min(1) }),
  z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(z.array(z.array(position).min(4)).min(1)) }),
]);

const featureSchema = z.object({
  type: z.literal('Feature'),
  geometry: geometrySchema.nullable(),
  properties: z.record(z.string(), z.unknown()).nullable().optional(),
});

const NAME_KEYS = ['name', 'NAME', 'Name', 'shapeName', 'NAME_2', 'NAME_1', 'ADM3_EN', 'ADM2_EN', 'ADM1_EN', 'adm3_en', 'adm2_en', 'province', 'municipality', 'title', 'label'];

export interface ParsedFeature {
  name: string | null;
  properties: Record<string, unknown>;
  geometry: GeoJsonGeometry;
  bbox: [number, number, number, number];
  areaM2: number | null;
}

function allPositions(g: GeoJsonGeometry): [number, number][] {
  switch (g.type) {
    case 'Point':
      return [g.coordinates];
    case 'MultiPoint':
    case 'LineString':
      return g.coordinates;
    case 'MultiLineString':
    case 'Polygon':
      return g.coordinates.flat();
    case 'MultiPolygon':
      return g.coordinates.flat(2);
  }
}

function bboxOf(points: [number, number][]): [number, number, number, number] {
  let a = Infinity;
  let b = Infinity;
  let c = -Infinity;
  let d = -Infinity;
  for (const [x, y] of points) {
    a = Math.min(a, x);
    b = Math.min(b, y);
    c = Math.max(c, x);
    d = Math.max(d, y);
  }
  return [a, b, c, d];
}

const polygonsOf = (g: GeoJsonGeometry): [number, number][][][] => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

/** Outer rings minus holes, square metres; null for points and lines. */
function areaOf(g: GeoJsonGeometry): number | null {
  const polygons = polygonsOf(g);
  if (!polygons.length) return null;
  let total = 0;
  for (const poly of polygons) poly.forEach((ring, i) => (total += (i === 0 ? 1 : -1) * ringAreaM2(ring)));
  return Math.max(0, total);
}

export const boxLiteral = (bb: [number, number, number, number]) => `(${bb[2]},${bb[3]}),(${bb[0]},${bb[1]})`;
const polygonLiteral = (ring: [number, number][]) => `(${ring.map(([x, y]) => `(${x},${y})`).join(',')})`;

function sanitizeProperties(props: Record<string, unknown> | null | undefined): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(props ?? {}).slice(0, 30)) {
    const key = k.slice(0, 60);
    if (v === null || typeof v === 'number' || typeof v === 'boolean') out[key] = v;
    else if (typeof v === 'string') out[key] = v.slice(0, 200);
  }
  return out;
}

/** Validates GeoJSON (a FeatureCollection, a Feature or a bare geometry) and prepares its features for storage. */
export function parseGeoJson(json: unknown, nameProperty: string | null): ParsedFeature[] {
  const root = z.looseObject({ type: z.string() }).safeParse(json);
  if (!root.success) throw badRequest('The file is not GeoJSON.');
  const rawFeatures: unknown[] =
    root.data.type === 'FeatureCollection'
      ? z.object({ features: z.array(z.unknown()) }).parse(json).features
      : root.data.type === 'Feature'
        ? [json]
        : [{ type: 'Feature', geometry: json, properties: {} }];
  if (rawFeatures.length === 0) throw badRequest('The GeoJSON contains no features.');
  if (rawFeatures.length > MAX_LAYER_FEATURES) throw badRequest(`Layers are limited to ${MAX_LAYER_FEATURES.toLocaleString()} features.`);

  const features: ParsedFeature[] = [];
  for (const [i, raw] of rawFeatures.entries()) {
    const parsed = featureSchema.safeParse(raw);
    if (!parsed.success) throw badRequest(`Feature ${i + 1} has an unsupported or invalid geometry.`);
    const { geometry, properties } = parsed.data;
    if (!geometry) continue;
    const points = allPositions(geometry);
    if (points.some(([x, y]) => Math.abs(x) > 180 || Math.abs(y) > 90)) {
      throw badRequest('Coordinates must be WGS84 longitude/latitude (EPSG:4326). Reproject the layer first, e.g. in QGIS.');
    }
    const props = sanitizeProperties(properties);
    const nameKey = nameProperty ?? NAME_KEYS.find((k) => typeof props[k] === 'string' || typeof props[k] === 'number');
    const name = nameKey && props[nameKey] != null ? String(props[nameKey]).slice(0, 200) : null;
    features.push({ name, properties: props, geometry, bbox: bboxOf(points), areaM2: areaOf(geometry) });
  }
  if (features.length === 0) throw badRequest('None of the features has a geometry.');
  return features;
}

type LayerMeta = Required<Pick<LayerMetaInput, 'name' | 'category' | 'color'>> & {
  description: string | null;
  showByDefault: boolean;
  nameProperty: string | null;
  source: string | null;
};

/** Stores a layer with its features and polygon rings (inside the caller's transaction). Returns its id. */
export async function insertLayer(db: Db, meta: LayerMeta, features: ParsedFeature[], userId: number | null): Promise<number> {
  const extent = bboxOf(features.flatMap((f): [number, number][] => [[f.bbox[0], f.bbox[1]], [f.bbox[2], f.bbox[3]]]));
  const layer = await one<{ id: number }>(
    `INSERT INTO map_layers (name, description, category, color, show_by_default, name_property, source, feature_count, extent, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::box, $10) RETURNING id`,
    [meta.name, meta.description, meta.category, meta.color, meta.showByDefault, meta.nameProperty, meta.source, features.length, boxLiteral(extent), userId],
    db,
  );
  // In batches: a few statements per hundred features, so large layers load quickly on a distant (cloud) database.
  for (let at = 0; at < features.length; at += 200) {
    const batch = features.slice(at, at + 200);
    // Rows come back in the order of the ORDER BY: the n-th id belongs to the n-th feature of the batch.
    const ids = await query<{ id: number }>(
      `INSERT INTO layer_features (layer_id, name, properties, geometry, bbox, area_m2)
       SELECT $1, x.name, x.properties::jsonb, x.geometry::jsonb, x.bbox::box, x.area
         FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::float8[]) WITH ORDINALITY AS x(name, properties, geometry, bbox, area, ord)
        ORDER BY x.ord
       RETURNING id`,
      [
        layer.id,
        batch.map((f) => f.name),
        batch.map((f) => JSON.stringify(f.properties)),
        batch.map((f) => JSON.stringify(f.geometry)),
        batch.map((f) => boxLiteral(f.bbox)),
        batch.map((f) => f.areaM2),
      ],
      db,
    );
    const owners: number[] = [];
    const parts: number[] = [];
    const holes: boolean[] = [];
    const rings: string[] = [];
    const boxes: string[] = [];
    batch.forEach((f, i) =>
      polygonsOf(f.geometry).forEach((poly, part) =>
        poly.forEach((ring, ri) => {
          owners.push(ids[i]!.id);
          parts.push(part);
          holes.push(ri > 0);
          rings.push(polygonLiteral(ring));
          boxes.push(boxLiteral(bboxOf(ring)));
        }),
      ),
    );
    if (rings.length) {
      await query(
        `INSERT INTO layer_feature_rings (feature_id, part, is_hole, ring, bbox)
         SELECT x.feature_id, x.part, x.is_hole, x.ring::polygon, x.bbox::box
           FROM unnest($1::int[], $2::int[], $3::boolean[], $4::text[], $5::text[]) AS x(feature_id, part, is_hole, ring, bbox)`,
        [owners, parts, holes, rings, boxes],
        db,
      );
    }
  }
  return layer.id;
}

/**
 * SQL condition: point (lng, lat) lies inside feature `f` – inside one of its outer rings and in none of that part's
 * holes. Requires alias `f` for layer_features; `lng`/`lat` are SQL expressions.
 */
export const pointInFeatureSql = (lng: string, lat: string) => {
  const pt = `point(${lng}, ${lat})`;
  return `EXISTS (
    SELECT 1 FROM layer_feature_rings o
     WHERE o.feature_id = f.id AND NOT o.is_hole
       AND o.bbox @> box(${pt}, ${pt}) AND o.ring @> ${pt}
       AND NOT EXISTS (SELECT 1 FROM layer_feature_rings h
                        WHERE h.feature_id = f.id AND h.part = o.part AND h.is_hole
                          AND h.bbox @> box(${pt}, ${pt}) AND h.ring @> ${pt}))`;
};
