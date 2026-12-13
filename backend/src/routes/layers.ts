/** GIS map layers: boundaries, protected areas, tourism zones, hazards … imported as GeoJSON. */
import { Router } from 'express';
import { z } from 'zod';
import { MAX_LAYER_UPLOAD_MB, type PublishStatus } from '../../../shared/constants.js';
import { contentStatusParam, idParam, layerMetaSchema, layerUpdateSchema } from '../../../shared/schemas.js';
import type { GeoJsonGeometry, LayerDTO, LayerFeatureCollection } from '../../../shared/types.js';
import { maybeOne, one, query, tx } from '../db/pool.js';
import { uploadLimiter } from '../middleware/rate-limit.js';
import { audit } from '../services/audit.js';
import { insertLayer, parseGeoJson } from '../services/layer-import.js';
import { dataFileUpload } from '../services/photos.js';
import { canView, statusFilter, statusHandler } from '../services/publishing.js';
import { badRequest, currentUser, notFound, parseJsonField, requirePermission } from '../utils/http.js';
import { Params } from '../utils/sql.js';

export const layersRouter = Router();

const LAYER_COLUMNS = `
  id, name, description, category, color, status, published_at AS "publishedAt", show_by_default AS "showByDefault",
  name_property AS "nameProperty", source, feature_count AS "featureCount", extent::text AS extent, created_at AS "createdAt"`;

/** box text "(x2,y2),(x1,y1)" → [minLng, minLat, maxLng, maxLat] */
function parseBox(text: string | null): [number, number, number, number] | null {
  if (!text) return null;
  const n = text.match(/-?[\d.eE+-]+/g)?.map(Number);
  if (!n || n.length !== 4) return null;
  return [Math.min(n[0]!, n[2]!), Math.min(n[1]!, n[3]!), Math.max(n[0]!, n[2]!), Math.max(n[1]!, n[3]!)];
}

type LayerRow = Omit<LayerDTO, 'bbox'> & { extent: string | null };
const toDto = ({ extent, ...rest }: LayerRow): LayerDTO => ({ ...rest, bbox: parseBox(extent) });

/** Published layers for the map; administrators list drafts and unpublished layers with `?status=`. */
layersRouter.get('/', async (req, res) => {
  const { status } = z.object({ status: contentStatusParam }).parse(req.query);
  const p = new Params();
  const rows = await query<LayerRow>(
    `SELECT ${LAYER_COLUMNS} FROM map_layers WHERE ${statusFilter('status', 'layers', req.user, status, p)} ORDER BY category, name`,
    p.values,
  );
  res.json({ items: rows.map(toDto) });
});

layersRouter.get('/:id/features', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const layer = await maybeOne<{ status: PublishStatus }>('SELECT status FROM map_layers WHERE id = $1', [id]);
  if (!layer || !canView(layer.status, 'layers', req.user)) throw notFound('Map layer');
  const rows = await query<{ id: number; name: string | null; geometry: GeoJsonGeometry }>(
    'SELECT id, name, geometry FROM layer_features WHERE layer_id = $1 ORDER BY id',
    [id],
  );
  const fc: LayerFeatureCollection = {
    type: 'FeatureCollection',
    features: rows.map((r) => ({ type: 'Feature', id: r.id, properties: { name: r.name }, geometry: r.geometry })),
  };
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.json(fc);
});

layersRouter.post('/', requirePermission('layers.edit'), uploadLimiter, dataFileUpload(MAX_LAYER_UPLOAD_MB), async (req, res) => {
  const user = currentUser(req);
  const meta = layerMetaSchema.parse(parseJsonField((req.body as { data?: unknown } | undefined)?.data));
  if (!req.file) throw badRequest('Choose a GeoJSON file to upload.');
  let json: unknown;
  try {
    json = JSON.parse(req.file.buffer.toString('utf8'));
  } catch {
    throw badRequest('The file is not valid JSON. Export your layer as GeoJSON (EPSG:4326).');
  }
  const features = parseGeoJson(json, meta.nameProperty);
  const layerId = await tx(async (client) => {
    const id = await insertLayer(client, meta, features, user.id);
    await audit(client, req, {
      action: 'layers.create',
      entity: 'layers',
      entityId: id,
      summary: `Imported layer "${meta.name}" with ${features.length} feature(s)`,
    });
    return id;
  });
  const created = await one<LayerRow>(`SELECT ${LAYER_COLUMNS} FROM map_layers WHERE id = $1`, [layerId]);
  res.status(201).json({ layer: toDto(created) });
});

layersRouter.patch('/:id', requirePermission('layers.edit'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const input = layerUpdateSchema.parse(req.body);
  const columns: Record<string, string> = {
    name: 'name',
    description: 'description',
    category: 'category',
    color: 'color',
    showByDefault: 'show_by_default',
    nameProperty: 'name_property',
    source: 'source',
  };
  const entries = Object.entries(input).filter(([k, v]) => v !== undefined && k in columns);
  if (entries.length === 0) throw badRequest('Nothing to update.');
  await tx(async (client) => {
    const values = entries.map(([, v]) => v);
    const sets = entries.map(([k], i) => `${columns[k]} = $${i + 2}`);
    const row = await maybeOne(`UPDATE map_layers SET ${sets.join(', ')} WHERE id = $1 RETURNING id`, [id, ...values], client);
    if (!row) throw notFound('Map layer');
    if (input.nameProperty !== undefined && input.nameProperty) {
      await query(`UPDATE layer_features SET name = left(properties ->> $2, 200) WHERE layer_id = $1`, [id, input.nameProperty], client);
    }
    await audit(client, req, { action: 'layers.update', entity: 'layers', entityId: id, summary: `Updated layer settings (${entries.map(([k]) => k).join(', ')})` });
  });
  const updated = await one<LayerRow>(`SELECT ${LAYER_COLUMNS} FROM map_layers WHERE id = $1`, [id]);
  res.json({ layer: toDto(updated) });
});

layersRouter.patch('/:id/status', statusHandler('layers'));

layersRouter.delete('/:id', requirePermission('content.delete'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  await tx(async (client) => {
    const row = await maybeOne<{ name: string }>('DELETE FROM map_layers WHERE id = $1 RETURNING name', [id], client);
    if (!row) throw notFound('Map layer');
    await audit(client, req, { action: 'layers.delete', entity: 'layers', entityId: id, summary: `Deleted layer "${row.name}"` });
  });
  res.status(204).end();
});
