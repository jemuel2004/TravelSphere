/**
 * Destinations: discovery (list, map points, search), the destination page, and their management – profiles,
 * photos, publishing, favourites, reviews and on-site accessibility assessments.
 */
import { Router, type Request } from 'express';
import { accessNotes, type AccessAssessmentInput, type AccessComponents } from '../../../shared/accessibility.js';
import { DESTINATION_CATEGORY_LABELS, PROVINCE_REGION, REGIONS, type PublishStatus } from '../../../shared/constants.js';
import { can, canPublish, isStaff } from '../../../shared/permissions.js';
import {
  assessmentInputSchema,
  destinationInputSchema,
  destinationListQuerySchema,
  destinationFilterSchema,
  exportQuerySchema,
  idParam,
  pagination,
  photoMetaSchema,
  photoUpdateSchema,
  reviewInputSchema,
  slugParam,
} from '../../../shared/schemas.js';
import type {
  AssessmentDTO,
  AssessmentWorkItem,
  DestinationDetail,
  DestinationOption,
  DestinationSummary,
  EventSummary,
  MapPointsResponse,
  NearbyDestination,
  Paginated,
  PhotoDTO,
  ReviewDTO,
  ReviewStats,
  SessionUser,
} from '../../../shared/types.js';
import { z } from 'zod';
import { maybeOne, one, pool, query, tx, type Db } from '../db/pool.js';
import { uploadLimiter } from '../middleware/rate-limit.js';
import { nearestFacilities, recomputeAccess, toAccessInputs, type StoredAccessInputs } from '../services/access.js';
import { nearbyPlaces } from '../services/places.js';
import { audit, notify } from '../services/audit.js';
import {
  ASSESSMENT_COLUMNS,
  ASSESSMENT_FROM,
  EVENT_FROM,
  EVENT_SUMMARY_COLUMNS,
  REVIEW_COLUMNS,
  REVIEW_FROM,
  toReview,
  type ReviewRow,
} from '../services/content-sql.js';
import {
  DESTINATION_BRIEF_JSON,
  DESTINATION_SUMMARY_COLUMNS,
  MAP_POINT_COLUMNS,
  destinationOrder,
  destinationWhere,
  toMapPoint,
  type MapPointRow,
} from '../services/destinations.js';
import { PHOTO_JSON, formOrJson, insertPhotos, photoKeysFor, photoUpload, removeStoredImages, withStoredImages } from '../services/photos.js';
import { assertEditable, canView, statusHandler } from '../services/publishing.js';
import { uniqueSlug } from '../services/slugs.js';
import { toCsv } from '../utils/csv.js';
import { badRequest, conflict, currentUser, forbidden, notFound, requireAuth, requirePermission } from '../utils/http.js';
import { Params, likePattern } from '../utils/sql.js';

export const destinationsRouter = Router();

interface Located {
  id: number;
  name: string;
  status: PublishStatus;
  latitude: number;
  longitude: number;
  createdBy: number | null;
}

async function loadDestination(id: number, db: Db = pool, lock = false): Promise<Located> {
  const row = await maybeOne<Located>(
    `SELECT id, name, status, latitude, longitude, created_by AS "createdBy" FROM destinations WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
    [id],
    db,
  );
  if (!row) throw notFound('Destination');
  return row;
}

/** The destination exists and the viewer may see it (published, or staff who manage destinations). */
async function visibleDestination(req: Request, id: number): Promise<Located> {
  const d = await loadDestination(id);
  if (!canView(d.status, 'destinations', req.user)) throw notFound('Destination');
  return d;
}

// ── Discovery ────────────────────────────────────────────────────────────────
destinationsRouter.get('/', async (req, res) => {
  const q = destinationListQuerySchema.parse(req.query);
  const p = new Params();
  const where = destinationWhere(q, req.user, p);
  if (q.ids) where.push(`d.id = ANY(${p.add(q.ids)}::int[])`);
  const whereSql = `WHERE ${where.join(' AND ')}`;
  // The count runs alongside the page query, which adds more parameters – so it gets its own copy.
  const whereValues = [...p.values];
  const distanceExpr = q.near ? `haversine_m(${p.add(q.near[0])}, ${p.add(q.near[1])}, d.latitude, d.longitude)` : null;
  const sort = q.sort === 'distance' && !distanceExpr ? 'name' : q.sort;
  // A search sorted by name lists the closest matches first.
  const relevance = q.q && sort === 'name' ? `word_similarity(${p.add(q.q)}, d.name) DESC, ` : '';
  const [total, items] = await Promise.all([
    one<{ n: number }>(`SELECT count(*)::int AS n FROM destinations d ${whereSql}`, whereValues),
    query<DestinationSummary>(
      `SELECT ${DESTINATION_SUMMARY_COLUMNS()}${distanceExpr ? `, round(${distanceExpr})::int AS "distanceM"` : ''}
         FROM destinations d ${whereSql}
        ORDER BY ${relevance}${destinationOrder(sort, distanceExpr)}
        LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
      p.values,
    ),
  ]);
  const body: Paginated<DestinationSummary> = { items, total: total.n, page: q.page, pageSize: q.pageSize };
  res.json(body);
});

/**
 * A few published destinations with a photo for the home page's postcards: the ones described by tourism officers
 * (no Wikipedia attribution) come first, in an order that changes every day.
 */
destinationsRouter.get('/spotlight', async (req, res) => {
  const { count } = z.object({ count: z.coerce.number().int().min(1).max(12).default(4) }).parse(req.query);
  const items = await query<DestinationSummary>(
    `SELECT ${DESTINATION_SUMMARY_COLUMNS()}
       FROM destinations d
      WHERE d.status = 'published' AND EXISTS (SELECT 1 FROM photos p WHERE p.destination_id = d.id)
      ORDER BY (d.attribution IS NULL) DESC, md5(d.id::text || current_date::text)
      LIMIT $1`,
    [count],
  );
  res.setHeader('Cache-Control', 'public, max-age=600');
  res.json({ items });
});

/** Every matching destination as a compact tuple, for the map (clustering happens in the browser). */
destinationsRouter.get('/points', async (req, res) => {
  const f = destinationFilterSchema.parse(req.query);
  const p = new Params();
  const where = destinationWhere(f, req.user, p);
  const favorite = req.user ? `, EXISTS (SELECT 1 FROM favorites fv WHERE fv.destination_id = d.id AND fv.user_id = ${p.add(req.user.id)}) AS favorite` : '';
  const rows = await query<MapPointRow>(`SELECT ${MAP_POINT_COLUMNS}${favorite} FROM destinations d WHERE ${where.join(' AND ')}`, p.values);
  const body: MapPointsResponse = { points: rows.map(toMapPoint), total: rows.length };
  res.setHeader('Cache-Control', 'no-cache');
  res.json(body);
});

/** Destinations for pickers (trip stops, suggestions, events): published ones, or every one for staff who manage them. */
destinationsRouter.get('/options', async (req, res) => {
  const { q, ids } = z
    .object({
      q: z.string().trim().max(120).optional(),
      ids: z
        .string()
        .regex(/^\d+(,\d+)*$/)
        .transform((v) => v.split(',').map(Number).slice(0, 50))
        .optional(),
    })
    .parse(req.query);
  const p = new Params();
  const where = [can(req.user?.role, 'destinations.edit') ? 'true' : `d.status = 'published'`];
  if (ids) where.push(`d.id = ANY(${p.add(ids)}::int[])`);
  if (q) where.push(`(d.name ILIKE ${p.add(likePattern(q))} OR d.municipality ILIKE $${p.values.length} OR ${p.add(q)} <% d.name)`);
  const items = await query<DestinationOption>(
    `SELECT d.id, d.slug, d.name, d.category, d.province, d.municipality, d.latitude, d.longitude
       FROM destinations d WHERE ${where.join(' AND ')}
      ORDER BY ${q ? `word_similarity(${p.add(q)}, d.name) DESC,` : ''} lower(d.name) LIMIT 30`,
    p.values,
  );
  res.json({ items });
});

/** The signed-in person's saved places. */
destinationsRouter.get('/favorites', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const items = await query<DestinationSummary>(
    `SELECT ${DESTINATION_SUMMARY_COLUMNS()} FROM favorites f JOIN destinations d ON d.id = f.destination_id
      WHERE f.user_id = $1 AND d.status = 'published' ORDER BY f.created_at DESC`,
    [user.id],
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items });
});

/** Destinations as CSV (spreadsheet) or GeoJSON (GIS) – the same filters as the list. */
destinationsRouter.get('/export', async (req, res) => {
  const q = exportQuerySchema.parse(req.query);
  const p = new Params();
  const where = destinationWhere(q, req.user, p);
  const rows = await query<{
    id: number;
    slug: string;
    name: string;
    category: keyof typeof DESTINATION_CATEGORY_LABELS;
    regionCode: keyof typeof REGIONS;
    province: string;
    municipality: string;
    latitude: number;
    longitude: number;
    entranceFee: number | null;
    activities: string[];
    bestMonths: number[];
    accessScore: number | null;
    accessGrade: string | null;
    provisional: boolean;
    ratingAvg: number | null;
    ratingCount: number;
    status: string;
  }>(
    `SELECT d.id, d.slug, d.name, d.category, d.region_code AS "regionCode", d.province, d.municipality, d.latitude, d.longitude,
            d.entrance_fee AS "entranceFee", d.activities, d.best_months AS "bestMonths", d.access_score AS "accessScore",
            d.access_grade AS "accessGrade", d.access_provisional AS provisional, d.rating_avg AS "ratingAvg",
            d.rating_count AS "ratingCount", d.status
       FROM destinations d WHERE ${where.join(' AND ')} ORDER BY d.region_code, d.province, lower(d.name)`,
    p.values,
  );
  const stamp = new Date().toISOString().slice(0, 10);
  if (q.format === 'geojson') {
    res.type('application/geo+json').attachment(`travelsphere-destinations-${stamp}.geojson`);
    res.send(
      JSON.stringify({
        type: 'FeatureCollection',
        features: rows.map(({ latitude, longitude, ...props }) => ({
          type: 'Feature',
          id: props.id,
          geometry: { type: 'Point', coordinates: [longitude, latitude] },
          properties: { ...props, categoryLabel: DESTINATION_CATEGORY_LABELS[props.category], region: REGIONS[props.regionCode].name },
        })),
      }),
    );
    return;
  }
  const columns = [
    { key: 'name', label: 'Name' },
    { key: 'categoryLabel', label: 'Category' },
    { key: 'region', label: 'Region' },
    { key: 'province', label: 'Province' },
    { key: 'municipality', label: 'City / municipality' },
    { key: 'latitude', label: 'Latitude' },
    { key: 'longitude', label: 'Longitude' },
    { key: 'entranceFee', label: 'Entrance fee (PHP)' },
    { key: 'accessScore', label: 'Accessibility score' },
    { key: 'accessGrade', label: 'Accessibility grade' },
    { key: 'provisional', label: 'Provisional (no on-site assessment)' },
    { key: 'ratingAvg', label: 'Average rating' },
    { key: 'ratingCount', label: 'Reviews' },
    { key: 'activities', label: 'Activities' },
    { key: 'bestMonths', label: 'Best months' },
    { key: 'status', label: 'Status' },
  ];
  const data = rows.map((r) => ({ ...r, categoryLabel: DESTINATION_CATEGORY_LABELS[r.category], region: REGIONS[r.regionCode].name }));
  res.type('text/csv').attachment(`travelsphere-destinations-${stamp}.csv`).send(toCsv(columns, data));
});

// ── The destination page ─────────────────────────────────────────────────────
interface DetailRow
  extends Omit<
    DestinationDetail,
    'photos' | 'access' | 'latestAssessment' | 'nearestFacilities' | 'nearby' | 'upcomingEvents' | 'reviewStats' | 'isFavorite' | 'myReview' | 'nearbyPlaces'
  > {
  access: DestinationSummary['access'];
  accessComponents: AccessComponents;
  accessInputs: Partial<StoredAccessInputs>;
  accessComputedAt: string | null;
}

async function reviewStats(destinationId: number, db: Db = pool): Promise<ReviewStats> {
  const row = await one<{ average: number | null; count: number; accessAverage: number | null; d: number[] }>(
    `SELECT round(avg(rating)::numeric, 2) AS average, count(*)::int AS count,
            round(avg(access_rating)::numeric, 2) AS "accessAverage",
            ARRAY[count(*) FILTER (WHERE rating = 1), count(*) FILTER (WHERE rating = 2), count(*) FILTER (WHERE rating = 3),
                  count(*) FILTER (WHERE rating = 4), count(*) FILTER (WHERE rating = 5)]::int[] AS d
       FROM reviews WHERE destination_id = $1 AND NOT is_hidden`,
    [destinationId],
    db,
  );
  return { average: row.average, count: row.count, accessAverage: row.accessAverage, distribution: row.d as ReviewStats['distribution'] };
}

async function destinationDetail(where: { id: number } | { slug: string }, viewer: SessionUser | undefined): Promise<DestinationDetail> {
  const row = await maybeOne<DetailRow>(
    `SELECT ${DESTINATION_SUMMARY_COLUMNS()}, d.description, d.address, d.fee_notes AS "feeNotes", d.opening_hours AS "openingHours",
            d.contact_phone AS "contactPhone", d.website, d.travel_tips AS "travelTips",
            d.source, d.source_ref AS "sourceRef", d.source_url AS "sourceUrl", d.attribution,
            d.access_components AS "accessComponents", d.access_inputs AS "accessInputs", d.access_computed_at AS "accessComputedAt",
            CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'fullName', u.full_name) END AS "createdBy",
            d.created_at AS "createdAt"
       FROM destinations d LEFT JOIN users u ON u.id = d.created_by
      WHERE ${'id' in where ? 'd.id = $1' : 'd.slug = $1'}`,
    ['id' in where ? where.id : where.slug],
  );
  if (!row || !canView(row.status, 'destinations', viewer)) throw notFound('Destination');
  const staff = isStaff(viewer?.role);
  const [photos, latest, facilities, nearby, events, stats, mine, places] = await Promise.all([
    query<{ photo: PhotoDTO }>(`SELECT ${PHOTO_JSON('p')} AS photo FROM photos p WHERE p.destination_id = $1 ORDER BY p.position, p.id`, [row.id]),
    maybeOne<AssessmentDTO>(
      `SELECT ${ASSESSMENT_COLUMNS(staff)} FROM ${ASSESSMENT_FROM} WHERE a.destination_id = $1 ORDER BY a.assessed_on DESC, a.id DESC LIMIT 1`,
      [row.id],
    ),
    nearestFacilities(row.latitude, row.longitude, pool),
    query<NearbyDestination>(
      `SELECT ${DESTINATION_BRIEF_JSON('n')} AS destination, round(haversine_m($2, $3, n.latitude, n.longitude))::int AS "distanceM"
         FROM destinations n
        WHERE n.id <> $1 AND n.status = 'published' AND point(n.longitude, n.latitude) <@ search_box($2, $3, 40000)
          AND haversine_m($2, $3, n.latitude, n.longitude) <= 40000
        ORDER BY haversine_m($2, $3, n.latitude, n.longitude) LIMIT 6`,
      [row.id, row.latitude, row.longitude],
    ),
    query<EventSummary>(
      `SELECT ${EVENT_SUMMARY_COLUMNS} FROM ${EVENT_FROM}
        WHERE e.status = 'published' AND e.ends_on >= current_date
          AND (e.destination_id = $1 OR haversine_m($2, $3, e.latitude, e.longitude) <= 25000)
        ORDER BY e.starts_on LIMIT 4`,
      [row.id, row.latitude, row.longitude],
    ),
    reviewStats(row.id),
    viewer
      ? maybeOne<{ favorite: boolean; review: ReviewRow | null }>(
          `SELECT EXISTS (SELECT 1 FROM favorites WHERE user_id = $2 AND destination_id = $1) AS favorite,
                  (SELECT row_to_json(x) FROM (SELECT ${REVIEW_COLUMNS(viewer.id)} FROM ${REVIEW_FROM}
                     WHERE r.destination_id = $1 AND r.user_id = $2) x) AS review`,
          [row.id, viewer.id],
        )
      : Promise.resolve(null),
    nearbyPlaces(row.latitude, row.longitude, pool),
  ]);
  const assessment: AccessAssessmentInput | null = latest
    ? {
        roadAccess: latest.roadAccess,
        effort: latest.effort,
        lastMileMinutes: latest.lastMileMinutes,
        publicTransport: latest.publicTransport,
        facilities: latest.facilities,
        pwdFeatures: latest.pwdFeatures,
      }
    : null;
  const { accessComponents, accessInputs, accessComputedAt, ...rest } = row;
  return {
    ...rest,
    photos: photos.map((p) => p.photo),
    access: {
      ...row.access,
      components: accessComponents,
      computedAt: accessComputedAt,
      notes: accessNotes(toAccessInputs(accessInputs, assessment)),
    },
    latestAssessment: latest,
    nearestFacilities: facilities,
    nearby,
    upcomingEvents: events,
    reviewStats: stats,
    isFavorite: mine?.favorite ?? false,
    myReview: mine?.review ? toReview(mine.review) : null,
    nearbyPlaces: places,
  };
}

destinationsRouter.get('/:ref', async (req, res) => {
  const ref = slugParam.parse(req.params.ref);
  const where = /^\d+$/.test(ref) ? { id: Number(ref) } : { slug: ref };
  res.setHeader('Cache-Control', 'no-cache');
  res.json({ destination: await destinationDetail(where, req.user) });
});

// ── Management ───────────────────────────────────────────────────────────────
const regionOf = (province: string) => {
  const region = PROVINCE_REGION[province];
  if (!region) throw badRequest('Choose a province from the list.', { province: ['Choose a province from the list'] });
  return region;
};

destinationsRouter.post('/', requirePermission('destinations.edit'), async (req, res) => {
  const user = currentUser(req);
  const input = destinationInputSchema.parse(req.body);
  const id = await tx(async (client) => {
    const slug = await uniqueSlug(client, 'destinations', [input.name, `${input.name} ${input.municipality}`, `${input.name} ${input.province}`]);
    const row = await one<{ id: number }>(
      `INSERT INTO destinations (slug, name, category, summary, description, region_code, province, municipality, address,
                                 latitude, longitude, best_months, activities, entrance_fee, fee_notes, opening_hours,
                                 contact_phone, website, travel_tips, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) RETURNING id`,
      [
        slug,
        input.name,
        input.category,
        input.summary,
        input.description,
        regionOf(input.province),
        input.province,
        input.municipality,
        input.address,
        input.latitude,
        input.longitude,
        input.bestMonths,
        input.activities,
        input.entranceFee,
        input.feeNotes,
        input.openingHours,
        input.contactPhone,
        input.website,
        input.travelTips,
        user.id,
      ],
      client,
    );
    await recomputeAccess(client, [row.id]);
    await audit(client, req, { action: 'destinations.create', entity: 'destinations', entityId: row.id, summary: `Added destination "${input.name}"` });
    return row.id;
  });
  res.status(201).json({ destination: await destinationDetail({ id }, user) });
});

destinationsRouter.put('/:id', requirePermission('destinations.edit'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = destinationInputSchema.parse(req.body);
  await tx(async (client) => {
    const current = await loadDestination(id, client, true);
    assertEditable(current.status, user);
    await query(
      `UPDATE destinations SET name = $2, category = $3, summary = $4, description = $5, region_code = $6, province = $7,
              municipality = $8, address = $9, latitude = $10, longitude = $11, best_months = $12, activities = $13,
              entrance_fee = $14, fee_notes = $15, opening_hours = $16, contact_phone = $17, website = $18, travel_tips = $19
        WHERE id = $1`,
      [
        id,
        input.name,
        input.category,
        input.summary,
        input.description,
        regionOf(input.province),
        input.province,
        input.municipality,
        input.address,
        input.latitude,
        input.longitude,
        input.bestMonths,
        input.activities,
        input.entranceFee,
        input.feeNotes,
        input.openingHours,
        input.contactPhone,
        input.website,
        input.travelTips,
      ],
      client,
    );
    const moved = current.latitude !== input.latitude || current.longitude !== input.longitude;
    if (moved) await recomputeAccess(client, [id]);
    await audit(client, req, {
      action: 'destinations.update',
      entity: 'destinations',
      entityId: id,
      summary: `Updated destination "${input.name}"${moved ? ' (moved on the map)' : ''}`,
    });
  });
  res.json({ destination: await destinationDetail({ id }, user) });
});

destinationsRouter.patch('/:id/status', statusHandler('destinations'));

destinationsRouter.delete('/:id', requirePermission('content.delete'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const keys = await tx(async (client) => {
    const d = await loadDestination(id, client, true);
    const files = await photoKeysFor(client, 'destination_id = $1', [id]);
    await query('DELETE FROM destinations WHERE id = $1', [id], client);
    await audit(client, req, { action: 'destinations.delete', entity: 'destinations', entityId: id, summary: `Deleted destination "${d.name}"` });
    return files;
  });
  await removeStoredImages(keys);
  res.status(204).end();
});

// ── Photos ───────────────────────────────────────────────────────────────────
destinationsRouter.post('/:id/photos', requirePermission('destinations.edit'), uploadLimiter, photoUpload, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const meta = photoMetaSchema.parse(req.is('multipart/form-data') && (req.body as { data?: unknown }).data ? formOrJson(req) : {});
  const files = req.files as Express.Multer.File[] | undefined;
  if (!files?.length) throw badRequest('Choose at least one photo to upload.');
  const destination = await loadDestination(id);
  assertEditable(destination.status, user);
  await withStoredImages(files, (images) =>
    tx(async (client) => {
      await insertPhotos(client, images, id, user.id, meta);
      await audit(client, req, {
        action: 'destinations.photos',
        entity: 'destinations',
        entityId: id,
        summary: `Added ${images.length} photo(s) to "${destination.name}"`,
      });
    }),
  );
  const photos = await query<{ photo: PhotoDTO }>(`SELECT ${PHOTO_JSON('p')} AS photo FROM photos p WHERE p.destination_id = $1 ORDER BY p.position, p.id`, [id]);
  res.status(201).json({ photos: photos.map((p) => p.photo) });
});

export const photosRouter = Router();
photosRouter.use(requirePermission('destinations.edit'));

async function loadPhoto(photoId: number, db: Db) {
  const row = await maybeOne<{ id: number; destinationId: number; status: PublishStatus; name: string; fileKey: string; thumbKey: string }>(
    `SELECT p.id, p.destination_id AS "destinationId", d.status, d.name, p.file_key AS "fileKey", p.thumb_key AS "thumbKey"
       FROM photos p JOIN destinations d ON d.id = p.destination_id WHERE p.id = $1 FOR UPDATE OF p`,
    [photoId],
    db,
  );
  if (!row) throw notFound('Photo');
  return row;
}

photosRouter.patch('/:id', async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = photoUpdateSchema.parse(req.body);
  await tx(async (client) => {
    const photo = await loadPhoto(id, client);
    assertEditable(photo.status, user);
    await query(
      `UPDATE photos SET caption = CASE WHEN $2 THEN $3 ELSE caption END, credit = CASE WHEN $4 THEN $5 ELSE credit END WHERE id = $1`,
      [id, input.caption !== undefined, input.caption ?? null, input.credit !== undefined, input.credit ?? null],
      client,
    );
    if (input.makeCover) {
      await query(
        `UPDATE photos SET position = CASE WHEN id = $2 THEN 0 ELSE position + 1 END WHERE destination_id = $1`,
        [photo.destinationId, id],
        client,
      );
    }
    await audit(client, req, { action: 'destinations.photos', entity: 'destinations', entityId: photo.destinationId, summary: `Edited a photo of "${photo.name}"` });
  });
  res.json({ ok: true });
});

photosRouter.delete('/:id', async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const photo = await tx(async (client) => {
    const p = await loadPhoto(id, client);
    assertEditable(p.status, user);
    await query('DELETE FROM photos WHERE id = $1', [id], client);
    await audit(client, req, { action: 'destinations.photos', entity: 'destinations', entityId: p.destinationId, summary: `Removed a photo of "${p.name}"` });
    return p;
  });
  await removeStoredImages([photo]);
  res.status(204).end();
});

// ── Favourites ───────────────────────────────────────────────────────────────
destinationsRouter.put('/:id/favorite', requirePermission('trips.plan'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const d = await visibleDestination(req, id);
  if (d.status !== 'published') throw conflict('Only published destinations can be saved.');
  await query('INSERT INTO favorites (user_id, destination_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [user.id, id]);
  res.json({ isFavorite: true });
});

destinationsRouter.delete('/:id/favorite', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  await query('DELETE FROM favorites WHERE user_id = $1 AND destination_id = $2', [user.id, id]);
  res.json({ isFavorite: false });
});

// ── Reviews ──────────────────────────────────────────────────────────────────
destinationsRouter.get('/:id/reviews', async (req, res) => {
  const id = idParam.parse(req.params.id);
  await visibleDestination(req, id);
  const q = z.object(pagination).parse(req.query);
  const moderator = can(req.user?.role, 'reviews.moderate');
  const visible = moderator ? 'true' : 'NOT r.is_hidden';
  const [total, rows, stats] = await Promise.all([
    one<{ n: number }>(`SELECT count(*)::int AS n FROM reviews r WHERE r.destination_id = $1 AND ${visible}`, [id]),
    query<ReviewRow>(
      `SELECT ${REVIEW_COLUMNS(req.user?.id ?? null)} FROM ${REVIEW_FROM}
        WHERE r.destination_id = $1 AND ${visible}
        ORDER BY r.created_at DESC, r.id DESC LIMIT $2 OFFSET $3`,
      [id, q.pageSize, (q.page - 1) * q.pageSize],
    ),
    reviewStats(id),
  ]);
  const body: Paginated<ReviewDTO> & { stats: ReviewStats } = {
    items: rows.map((r) => toReview(r, moderator)),
    total: total.n,
    page: q.page,
    pageSize: q.pageSize,
    stats,
  };
  res.setHeader('Cache-Control', 'no-cache');
  res.json(body);
});

async function loadMyReview(destinationId: number, userId: number): Promise<ReviewDTO | null> {
  const row = await maybeOne<ReviewRow>(`SELECT ${REVIEW_COLUMNS(userId)} FROM ${REVIEW_FROM} WHERE r.destination_id = $1 AND r.user_id = $2`, [
    destinationId,
    userId,
  ]);
  return row ? (toReview(row)) : null;
}

destinationsRouter.post('/:id/reviews', requirePermission('reviews.write'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = reviewInputSchema.parse(req.body);
  const d = await visibleDestination(req, id);
  if (d.status !== 'published') throw conflict('Only published destinations can be reviewed.');
  await tx(async (client) => {
    await query(
      `INSERT INTO reviews (destination_id, user_id, rating, access_rating, body, visited_on) VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, user.id, input.rating, input.accessRating, input.body, input.visitedOn],
      client,
    );
    await audit(client, req, { action: 'reviews.create', entity: 'reviews', entityId: id, summary: `Reviewed "${d.name}" (${input.rating}★)` });
  });
  res.status(201).json({ review: await loadMyReview(id, user.id), stats: await reviewStats(id) });
});

destinationsRouter.put('/:id/reviews/mine', requirePermission('reviews.write'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = reviewInputSchema.parse(req.body);
  const d = await visibleDestination(req, id);
  const updated = await query(
    `UPDATE reviews SET rating = $3, access_rating = $4, body = $5, visited_on = $6 WHERE destination_id = $1 AND user_id = $2 RETURNING id`,
    [id, user.id, input.rating, input.accessRating, input.body, input.visitedOn],
  );
  if (!updated.length) throw notFound('Your review');
  await audit(pool, req, { action: 'reviews.update', entity: 'reviews', entityId: id, summary: `Edited their review of "${d.name}"` });
  res.json({ review: await loadMyReview(id, user.id), stats: await reviewStats(id) });
});

destinationsRouter.delete('/:id/reviews/mine', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const deleted = await query('DELETE FROM reviews WHERE destination_id = $1 AND user_id = $2 RETURNING id', [id, user.id]);
  if (!deleted.length) throw notFound('Your review');
  res.json({ stats: await reviewStats(id) });
});

// ── Accessibility assessments ────────────────────────────────────────────────
destinationsRouter.get('/:id/assessments', requirePermission('panel.access'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  await loadDestination(id);
  const items = await query<AssessmentDTO>(
    `SELECT ${ASSESSMENT_COLUMNS(true)} FROM ${ASSESSMENT_FROM} WHERE a.destination_id = $1 ORDER BY a.assessed_on DESC, a.id DESC`,
    [id],
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items });
});

destinationsRouter.post('/:id/assessments', requirePermission('assessments.record'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = assessmentInputSchema.parse(req.body);
  const assessmentId = await tx(async (client) => {
    const d = await loadDestination(id, client, true);
    const row = await one<{ id: number }>(
      `INSERT INTO accessibility_assessments (destination_id, assessed_on, road_access, effort, last_mile_minutes, public_transport,
                                              facilities, pwd_features, closed_months, seasonal_notes, notes, assessed_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [
        id,
        input.assessedOn,
        input.roadAccess,
        input.effort,
        input.lastMileMinutes,
        input.publicTransport,
        input.facilities,
        input.pwdFeatures,
        input.closedMonths,
        input.seasonalNotes,
        input.notes,
        user.id,
      ],
      client,
    );
    await recomputeAccess(client, [id]);
    await audit(client, req, {
      action: 'assessments.create',
      entity: 'assessments',
      entityId: row.id,
      summary: `Recorded an accessibility assessment of "${d.name}" (${input.assessedOn})`,
      meta: { destinationId: id },
    });
    if (d.createdBy !== user.id) {
      await notify(client, [d.createdBy], {
        kind: 'assessment.created',
        title: `New accessibility assessment: ${d.name}`,
        body: 'The accessibility score was updated with what the assessor found on site.',
        link: `/admin/destinations/${id}`,
      });
    }
    return row.id;
  });
  const assessment = await one<AssessmentDTO>(`SELECT ${ASSESSMENT_COLUMNS(true)} FROM ${ASSESSMENT_FROM} WHERE a.id = $1`, [assessmentId]);
  res.status(201).json({ assessment });
});

export const assessmentsRouter = Router();
assessmentsRouter.use(requirePermission('panel.access'));

/**
 * Every destination with its latest assessment – the assessors' work list: never assessed first, then the oldest
 * assessments (more than a year old counts as due again).
 */
assessmentsRouter.get('/overview', async (req, res) => {
  const { q, due } = z
    .object({ q: z.string().trim().max(120).optional(), due: z.enum(['true', 'false']).optional() })
    .parse(req.query);
  const p = new Params();
  const where = ['true'];
  if (q) where.push(`(d.name ILIKE ${p.add(likePattern(q))} OR d.province ILIKE $${p.values.length})`);
  if (due === 'true') where.push(`(la.assessed_on IS NULL OR la.assessed_on < current_date - 365)`);
  const items = await query<AssessmentWorkItem>(
    `SELECT ${DESTINATION_BRIEF_JSON('d')} AS destination, d.status, d.region_code AS "regionCode",
            la.assessed_on AS "lastAssessedOn", la.count AS "assessmentCount",
            (la.assessed_on IS NULL OR la.assessed_on < current_date - 365) AS due
       FROM destinations d
       LEFT JOIN LATERAL (SELECT max(assessed_on) AS assessed_on, count(*)::int AS count
                            FROM accessibility_assessments WHERE destination_id = d.id) la ON true
      WHERE ${where.join(' AND ')}
      ORDER BY la.assessed_on NULLS FIRST, lower(d.name)
      LIMIT 500`,
    p.values,
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items });
});

async function loadAssessment(id: number, db: Db) {
  const row = await maybeOne<{ id: number; destinationId: number; assessedBy: number | null; name: string }>(
    `SELECT a.id, a.destination_id AS "destinationId", a.assessed_by AS "assessedBy", d.name
       FROM accessibility_assessments a JOIN destinations d ON d.id = a.destination_id WHERE a.id = $1 FOR UPDATE OF a`,
    [id],
    db,
  );
  if (!row) throw notFound('Assessment');
  return row;
}

/** Assessors correct their own assessments; administrators any. */
function assertOwnAssessment(a: { assessedBy: number | null }, user: SessionUser): void {
  if (a.assessedBy !== user.id && !canPublish(user.role)) throw forbidden('Only the assessor who recorded it, or an administrator, can change this assessment.');
}

assessmentsRouter.put('/:id', requirePermission('assessments.record'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = assessmentInputSchema.parse(req.body);
  await tx(async (client) => {
    const a = await loadAssessment(id, client);
    assertOwnAssessment(a, user);
    await query(
      `UPDATE accessibility_assessments SET assessed_on = $2, road_access = $3, effort = $4, last_mile_minutes = $5,
              public_transport = $6, facilities = $7, pwd_features = $8, closed_months = $9, seasonal_notes = $10, notes = $11
        WHERE id = $1`,
      [
        id,
        input.assessedOn,
        input.roadAccess,
        input.effort,
        input.lastMileMinutes,
        input.publicTransport,
        input.facilities,
        input.pwdFeatures,
        input.closedMonths,
        input.seasonalNotes,
        input.notes,
      ],
      client,
    );
    await recomputeAccess(client, [a.destinationId]);
    await audit(client, req, { action: 'assessments.update', entity: 'assessments', entityId: id, summary: `Edited an accessibility assessment of "${a.name}"` });
  });
  const assessment = await one<AssessmentDTO>(`SELECT ${ASSESSMENT_COLUMNS(true)} FROM ${ASSESSMENT_FROM} WHERE a.id = $1`, [id]);
  res.json({ assessment });
});

assessmentsRouter.delete('/:id', requirePermission('assessments.record'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  await tx(async (client) => {
    const a = await loadAssessment(id, client);
    assertOwnAssessment(a, user);
    await query('DELETE FROM accessibility_assessments WHERE id = $1', [id], client);
    await recomputeAccess(client, [a.destinationId]);
    await audit(client, req, { action: 'assessments.delete', entity: 'assessments', entityId: id, summary: `Deleted an accessibility assessment of "${a.name}"` });
  });
  res.status(204).end();
});

