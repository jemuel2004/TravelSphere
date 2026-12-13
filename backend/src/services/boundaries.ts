/**
 * Administrative boundaries kept as map layers (open data, seeded): the provinces, and the cities and municipalities.
 * They tell which province and municipality a point is in – for imports without those columns, and for the map.
 */
import { PROVINCE_REGION, provinceFromBoundary } from '../../../shared/constants.js';
import { maybeOne, query, type Db } from '../db/pool.js';

export const PROVINCE_LAYER_NAME = 'Provinces of the Philippines';
export const MUNICIPALITY_LAYER_NAME = 'Cities and municipalities of the Philippines';

export interface BoundaryLayers {
  /** Cities and municipalities, each with its province in properties.province. */
  municipalities: number | null;
  provinces: number | null;
  /** Boundary name → today's province, for the province layer's (older) names. */
  provinceNames: Record<string, string>;
}

export async function boundaryLayers(db: Db): Promise<BoundaryLayers> {
  const muni = await maybeOne<{ id: number }>('SELECT id FROM map_layers WHERE name = $1', [MUNICIPALITY_LAYER_NAME], db);
  const prov = await maybeOne<{ id: number }>('SELECT id FROM map_layers WHERE name = $1', [PROVINCE_LAYER_NAME], db);
  const provinceNames: Record<string, string> = {};
  if (prov) {
    for (const { name } of await query<{ name: string }>('SELECT DISTINCT name FROM layer_features WHERE layer_id = $1 AND name IS NOT NULL', [prov.id], db)) {
      const p = provinceFromBoundary(name);
      if (p) provinceNames[name] = p;
    }
  }
  return { municipalities: muni?.id ?? null, provinces: prov?.id ?? null, provinceNames };
}

/** Province → region code, as JSON for SQL (jsonb_each_text). */
export const PROVINCE_REGION_JSON = JSON.stringify(PROVINCE_REGION);
