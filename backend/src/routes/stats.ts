/** Statistics (public), the staff dashboard, a person's own summary, and printable reports (JSON or CSV). */
import { Router } from 'express';
import {
  ACCESS_GRADES,
  CONTENT_TYPES,
  DESTINATION_CATEGORIES,
  DESTINATION_CATEGORY_LABELS,
  EFFORT_LABELS,
  PUBLISH_STATUS_LABELS,
  PWD_FEATURES,
  REGION_CODES,
  REGIONS,
  REPORT_LABELS,
  ROAD_ACCESS_LABELS,
  ROLES,
  SUGGESTION_KIND_LABELS,
  SUGGESTION_STATUS_LABELS,
  type AccessGrade,
  type ContentType,
  type DestinationCategory,
  type EffortLevel,
  type PublishStatus,
  type PwdFeature,
  type RegionCode,
  type RoadAccess,
  type Role,
  type SuggestionKind,
  type SuggestionStatus,
} from '../../../shared/constants.js';
import { can, canEditContent } from '../../../shared/permissions.js';
import { reportQuerySchema } from '../../../shared/schemas.js';
import type { AdminSummary, AreaDestination, AuditEntry, MySummary, PublicStats, ReportResult } from '../../../shared/types.js';
import { one, query } from '../db/pool.js';
import { AUDIT_ENTRY_SQL } from '../services/audit.js';
import { toCsv } from '../utils/csv.js';
import { badRequest, currentUser, requireAuth, requirePermission } from '../utils/http.js';

export const statsRouter = Router();

const PUBLISHED = `d.status = 'published'`;
const AREA_DESTINATION = `d.id, d.slug, d.name, d.category, d.latitude, d.longitude, d.province, d.rating_avg AS "ratingAvg",
  json_build_object('score', d.access_score, 'grade', d.access_grade, 'provisional', d.access_provisional) AS access`;
/** The latest assessment of every destination (alias la), for joins. */
const LATEST_ASSESSMENTS = `(SELECT DISTINCT ON (destination_id) * FROM accessibility_assessments
                              ORDER BY destination_id, assessed_on DESC, id DESC)`;

/** Statistics for the public site – published destinations only. */
statsRouter.get('/public', async (_req, res) => {
  const [totals, byCategory, byRegion, byGrade, months, pwd, topRated, mostAccessible] = await Promise.all([
    one<PublicStats['totals']>(
      `SELECT count(*)::int AS destinations, count(DISTINCT d.province)::int AS provinces, count(DISTINCT d.region_code)::int AS regions,
              (SELECT count(*)::int FROM facilities WHERE is_active) AS facilities,
              (SELECT count(*)::int FROM places) AS places,
              coalesce(sum(d.rating_count), 0)::int AS reviews,
              (count(*) FILTER (WHERE NOT d.access_provisional))::int AS assessed,
              round(avg(d.access_score), 1)::float8 AS "avgAccess",
              (SELECT count(*)::int FROM events WHERE status = 'published' AND ends_on >= current_date) AS "upcomingEvents"
         FROM destinations d WHERE ${PUBLISHED}`,
    ),
    query<{ category: DestinationCategory; count: number }>(
      `SELECT d.category, count(*)::int AS count FROM destinations d WHERE ${PUBLISHED} GROUP BY d.category ORDER BY count DESC`,
    ),
    query<PublicStats['byRegion'][number]>(
      `SELECT d.region_code AS "regionCode", count(*)::int AS count, round(avg(d.access_score), 1)::float8 AS "avgAccess",
              round(avg(d.rating_avg), 2)::float8 AS "avgRating"
         FROM destinations d WHERE ${PUBLISHED} GROUP BY d.region_code`,
    ),
    query<{ grade: AccessGrade | null; count: number }>(
      `SELECT d.access_grade AS grade, count(*)::int AS count FROM destinations d WHERE ${PUBLISHED} GROUP BY d.access_grade`,
    ),
    query<{ m: number; count: number }>(
      `SELECT m::int, count(*)::int AS count FROM destinations d, unnest(d.best_months) m WHERE ${PUBLISHED} GROUP BY m`,
    ),
    query<{ feature: PwdFeature; count: number }>(
      `SELECT f AS feature, count(*)::int AS count
         FROM ${LATEST_ASSESSMENTS} la JOIN destinations d ON d.id = la.destination_id, unnest(la.pwd_features) f
        WHERE ${PUBLISHED} GROUP BY f`,
    ),
    query<AreaDestination & { ratingCount: number }>(
      `SELECT ${AREA_DESTINATION}, d.rating_count AS "ratingCount" FROM destinations d
        WHERE ${PUBLISHED} AND d.rating_count > 0 ORDER BY d.rating_avg DESC, d.rating_count DESC, lower(d.name) LIMIT 6`,
    ),
    query<AreaDestination>(
      `SELECT ${AREA_DESTINATION} FROM destinations d
        WHERE ${PUBLISHED} AND d.access_score IS NOT NULL AND NOT d.access_provisional
        ORDER BY d.access_score DESC, lower(d.name) LIMIT 6`,
    ),
  ]);
  const body: PublicStats = {
    totals,
    byCategory,
    byRegion: REGION_CODES.flatMap((code) => byRegion.filter((r) => r.regionCode === code)),
    byGrade: [...ACCESS_GRADES, 'unrated' as const].flatMap((g) => {
      const n = byGrade.find((r) => (r.grade ?? 'unrated') === g)?.count;
      return n ? [{ grade: g, count: n }] : [];
    }),
    bestMonths: Array.from({ length: 12 }, (_, i) => months.find((m) => m.m === i + 1)?.count ?? 0),
    pwdFeatures: PWD_FEATURES.map((feature) => ({ feature, count: pwd.find((p) => p.feature === feature)?.count ?? 0 })),
    topRated,
    mostAccessible,
  };
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json(body);
});

const CONTENT_TABLES: Record<ContentType, string> = {
  destinations: 'destinations',
  articles: 'articles',
  events: 'events',
  layers: 'map_layers',
};

/** Admin Dashboard: work waiting for the signed-in staff member, limited to what their role manages. */
statsRouter.get('/admin', requirePermission('reports.view'), async (req, res) => {
  const role = currentUser(req).role;
  const [overview, content, suggestions, assessments, reviews, users, recentActivity] = await Promise.all([
    one<AdminSummary['overview']>(
      `SELECT (SELECT count(*)::int FROM destinations WHERE status = 'published') AS "publishedDestinations",
              (SELECT count(*)::int FROM facilities WHERE is_active) AS facilities,
              (SELECT count(*)::int FROM places) AS places,
              (SELECT count(*)::int FROM reviews WHERE created_at > now() - interval '30 days') AS "reviewsLast30Days",
              (SELECT count(*)::int FROM users WHERE role = 'traveler' AND is_active) AS travelers,
              (SELECT count(*)::int FROM trips) AS "tripsPlanned"`,
    ),
    Promise.all(
      CONTENT_TYPES.filter((type) => canEditContent(role, type)).map(async (type) => ({
        type,
        ...(await one<{ draft: number; unpublished: number; published: number }>(
          `SELECT (count(*) FILTER (WHERE status = 'draft'))::int AS draft,
                  (count(*) FILTER (WHERE status = 'unpublished'))::int AS unpublished,
                  (count(*) FILTER (WHERE status = 'published'))::int AS published
             FROM ${CONTENT_TABLES[type]}`,
        )),
      })),
    ),
    can(role, 'suggestions.review')
      ? one<NonNullable<AdminSummary['suggestions']>>(
          `SELECT (count(*) FILTER (WHERE status = 'submitted'))::int AS open,
                  (count(*) FILTER (WHERE created_at > now() - interval '7 days'))::int AS "submittedLast7Days"
             FROM suggestions`,
        )
      : null,
    can(role, 'assessments.record')
      ? one<NonNullable<AdminSummary['assessments']>>(
          `SELECT (SELECT count(*)::int FROM destinations d
                    WHERE NOT EXISTS (SELECT 1 FROM accessibility_assessments a WHERE a.destination_id = d.id)) AS unassessed,
                  (SELECT count(*)::int FROM ${LATEST_ASSESSMENTS} la WHERE la.assessed_on < current_date - 365) AS stale,
                  (SELECT count(*)::int FROM accessibility_assessments WHERE created_at > now() - interval '30 days') AS "recordedLast30Days"`,
        )
      : null,
    can(role, 'reviews.moderate')
      ? one<NonNullable<AdminSummary['reviews']>>(
          `SELECT (count(*) FILTER (WHERE is_hidden))::int AS hidden,
                  (count(*) FILTER (WHERE created_at > now() - interval '30 days'))::int AS "last30Days"
             FROM reviews`,
        )
      : null,
    can(role, 'users.manage')
      ? Promise.all([
          one<{ total: number; active: number; newLast30Days: number }>(
            `SELECT count(*)::int AS total, (count(*) FILTER (WHERE is_active))::int AS active,
                    (count(*) FILTER (WHERE created_at > now() - interval '30 days'))::int AS "newLast30Days"
               FROM users WHERE email NOT LIKE '%@deleted.invalid'`,
          ),
          query<{ role: Role; n: number }>(`SELECT role, count(*)::int AS n FROM users WHERE email NOT LIKE '%@deleted.invalid' GROUP BY role`),
        ]).then(([totals, roles]) => ({
          ...totals,
          byRole: Object.fromEntries(ROLES.map((r) => [r, roles.find((x) => x.role === r)?.n ?? 0])) as Record<Role, number>,
        }))
      : null,
    can(role, 'audit.view') ? query<AuditEntry>(`${AUDIT_ENTRY_SQL} ORDER BY a.created_at DESC, a.id DESC LIMIT 8`) : null,
  ]);
  const body: AdminSummary = { overview, content, suggestions, assessments, reviews, users, recentActivity };
  res.setHeader('Cache-Control', 'no-store');
  res.json(body);
});

/** The signed-in person's own saved places, trips, reviews and suggestions. */
statsRouter.get('/me', requireAuth, async (req, res) => {
  const userId = currentUser(req).id;
  const body = await one<MySummary>(
    `SELECT (SELECT count(*)::int FROM favorites f JOIN destinations d ON d.id = f.destination_id
              WHERE f.user_id = $1 AND d.status = 'published') AS favorites,
            (SELECT count(*)::int FROM trips WHERE user_id = $1) AS trips,
            (SELECT count(*)::int FROM reviews WHERE user_id = $1) AS reviews,
            (SELECT json_build_object('open', count(*) FILTER (WHERE status = 'submitted'), 'total', count(*))
               FROM suggestions WHERE user_id = $1) AS suggestions`,
    [userId],
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.json(body);
});

// ── Reports ──────────────────────────────────────────────────────────────────
type Row = Record<string, string | number | null>;
const n = (v: number) => v.toLocaleString('en-PH');
const pct = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : '–');
const km = (m: number | null | undefined) => (m == null ? null : Math.round(m / 100) / 10);
const avg = (values: (number | null)[]) => {
  const list = values.filter((v): v is number => v != null);
  return list.length ? list.reduce((s, v) => s + v, 0) / list.length : null;
};

statsRouter.get('/reports', requirePermission('reports.view'), async (req, res) => {
  const q = reportQuerySchema.parse(req.query);
  if (q.from && q.to && q.from > q.to) throw badRequest('The start date must be before the end date.');
  const from = q.from ?? null;
  const to = q.to ?? null;
  const region = q.region ?? null;
  const regionSql = '($3::text IS NULL OR d.region_code = $3)';
  let report: Omit<ReportResult, 'type' | 'title' | 'generatedAt' | 'period'>;

  switch (q.type) {
    case 'destination_inventory': {
      const rows = await query<{
        name: string;
        category: DestinationCategory;
        regionCode: RegionCode;
        province: string;
        municipality: string;
        status: PublishStatus;
        ratingAvg: number | null;
        ratingCount: number;
        grade: AccessGrade | null;
        score: number | null;
        provisional: boolean;
        createdAt: Date;
      }>(
        `SELECT d.name, d.category, d.region_code AS "regionCode", d.province, d.municipality, d.status, d.rating_avg AS "ratingAvg",
                d.rating_count AS "ratingCount", d.access_grade AS grade, d.access_score AS score, d.access_provisional AS provisional,
                d.created_at AS "createdAt"
           FROM destinations d
          WHERE ($1::date IS NULL OR d.created_at >= $1::date) AND ($2::date IS NULL OR d.created_at < $2::date + 1) AND ${regionSql}
          ORDER BY d.region_code, d.province, lower(d.name)`,
        [from, to, region],
      );
      report = {
        columns: [
          { key: 'name', label: 'Destination' },
          { key: 'category', label: 'Category' },
          { key: 'region', label: 'Region' },
          { key: 'province', label: 'Province' },
          { key: 'municipality', label: 'City / municipality' },
          { key: 'status', label: 'Status' },
          { key: 'rating', label: 'Rating', align: 'right' },
          { key: 'reviews', label: 'Reviews', align: 'right' },
          { key: 'grade', label: 'Access grade' },
          { key: 'score', label: 'Access score', align: 'right' },
        ],
        rows: rows.map((r) => ({
          name: r.name,
          category: DESTINATION_CATEGORY_LABELS[r.category],
          region: REGIONS[r.regionCode].short,
          province: r.province,
          municipality: r.municipality,
          status: PUBLISH_STATUS_LABELS[r.status],
          rating: r.ratingAvg,
          reviews: r.ratingCount,
          grade: r.grade ? `${r.grade}${r.provisional ? ' (provisional)' : ''}` : '–',
          score: r.score,
        })),
        summary: [
          { label: 'Destinations', value: n(rows.length) },
          { label: 'Published', value: `${n(rows.filter((r) => r.status === 'published').length)} (${pct(rows.filter((r) => r.status === 'published').length, rows.length)})` },
          { label: 'Categories represented', value: `${new Set(rows.map((r) => r.category)).size} of ${DESTINATION_CATEGORIES.length}` },
          { label: 'Provinces covered', value: n(new Set(rows.map((r) => r.province)).size) },
          { label: 'Average rating', value: avg(rows.map((r) => r.ratingAvg))?.toFixed(2) ?? '–' },
        ],
      };
      break;
    }
    case 'accessibility': {
      const rows = await query<{
        name: string;
        province: string;
        grade: AccessGrade | null;
        score: number | null;
        provisional: boolean;
        components: Record<string, number>;
        assessedOn: string | null;
        roadAccess: RoadAccess | null;
        effort: EffortLevel | null;
        pwd: number | null;
      }>(
        `SELECT d.name, d.province, d.access_grade AS grade, d.access_score AS score, d.access_provisional AS provisional,
                d.access_components AS components, la.assessed_on AS "assessedOn", la.road_access AS "roadAccess", la.effort,
                cardinality(la.pwd_features) AS pwd
           FROM destinations d LEFT JOIN ${LATEST_ASSESSMENTS} la ON la.destination_id = d.id
          WHERE ($1::date IS NULL OR la.assessed_on >= $1::date) AND ($2::date IS NULL OR la.assessed_on <= $2::date) AND ${regionSql}
          ORDER BY d.access_score DESC NULLS LAST, lower(d.name)`,
        [from, to, region],
      );
      const assessed = rows.filter((r) => !r.provisional);
      report = {
        columns: [
          { key: 'name', label: 'Destination' },
          { key: 'province', label: 'Province' },
          { key: 'grade', label: 'Grade' },
          { key: 'score', label: 'Score', align: 'right' },
          { key: 'gateways', label: 'Gateways', align: 'right' },
          { key: 'health', label: 'Emergency care', align: 'right' },
          { key: 'road', label: 'Last mile', align: 'right' },
          { key: 'terrain', label: 'Effort', align: 'right' },
          { key: 'facilities', label: 'Facilities', align: 'right' },
          { key: 'universal', label: 'Universal design', align: 'right' },
          { key: 'assessedOn', label: 'Assessed on' },
          { key: 'roadAccess', label: 'Road access' },
          { key: 'effort', label: 'Physical effort' },
        ],
        rows: rows.map((r) => ({
          name: r.name,
          province: r.province,
          grade: r.grade ? `${r.grade}${r.provisional ? ' (provisional)' : ''}` : '–',
          score: r.score,
          gateways: r.components.gateways ?? null,
          health: r.components.health ?? null,
          road: r.components.road ?? null,
          terrain: r.components.terrain ?? null,
          facilities: r.components.facilities ?? null,
          universal: r.components.universal ?? null,
          assessedOn: r.assessedOn ?? 'Not yet',
          roadAccess: r.roadAccess ? ROAD_ACCESS_LABELS[r.roadAccess] : '–',
          effort: r.effort ? EFFORT_LABELS[r.effort] : '–',
        })),
        summary: [
          { label: 'Destinations', value: n(rows.length) },
          { label: 'Assessed on site', value: `${n(assessed.length)} (${pct(assessed.length, rows.length)})` },
          { label: 'Average score', value: avg(rows.map((r) => r.score))?.toFixed(1) ?? '–' },
          ...ACCESS_GRADES.map((g) => ({ label: `Grade ${g}`, value: n(rows.filter((r) => r.grade === g).length) })),
          { label: 'With at least one PWD feature', value: `${n(assessed.filter((r) => (r.pwd ?? 0) > 0).length)} of ${n(assessed.length)} assessed` },
        ],
      };
      break;
    }
    case 'facility_coverage': {
      const rows = await query<{
        name: string;
        province: string;
        airportM: number | null;
        airport: string | null;
        portM: number | null;
        port: string | null;
        hospitalM: number | null;
        hospital: string | null;
      }>(
        `SELECT d.name, d.province,
                (d.access_inputs->>'airportM')::float8 AS "airportM", fa.name AS airport,
                (d.access_inputs->>'portM')::float8 AS "portM", fp.name AS port,
                (d.access_inputs->>'hospitalM')::float8 AS "hospitalM", fh.name AS hospital
           FROM destinations d
           LEFT JOIN facilities fa ON fa.id = (d.access_inputs->>'airportId')::int
           LEFT JOIN facilities fp ON fp.id = (d.access_inputs->>'portId')::int
           LEFT JOIN facilities fh ON fh.id = (d.access_inputs->>'hospitalId')::int
          WHERE ($1::text IS NULL OR d.region_code = $1)
          ORDER BY (d.access_inputs->>'airportM')::float8 DESC NULLS FIRST`,
        [region],
      );
      const within = (key: 'airportM' | 'portM' | 'hospitalM', m: number) => rows.filter((r) => r[key] != null && r[key] <= m).length;
      report = {
        columns: [
          { key: 'name', label: 'Destination' },
          { key: 'province', label: 'Province' },
          { key: 'airport', label: 'Nearest airport' },
          { key: 'airportKm', label: 'km', align: 'right' },
          { key: 'port', label: 'Nearest port / terminal' },
          { key: 'portKm', label: 'km', align: 'right' },
          { key: 'hospital', label: 'Nearest hospital' },
          { key: 'hospitalKm', label: 'km', align: 'right' },
        ],
        rows: rows.map((r) => ({
          name: r.name,
          province: r.province,
          airport: r.airport ?? '–',
          airportKm: km(r.airportM),
          port: r.port ?? '–',
          portKm: km(r.portM),
          hospital: r.hospital ?? '–',
          hospitalKm: km(r.hospitalM),
        })),
        summary: [
          { label: 'Destinations', value: n(rows.length) },
          { label: 'Within 50 km of an airport', value: pct(within('airportM', 50_000), rows.length) },
          { label: 'Within 10 km of a port or terminal', value: pct(within('portM', 10_000), rows.length) },
          { label: 'Within 20 km of a hospital', value: pct(within('hospitalM', 20_000), rows.length) },
          { label: 'Average distance to an airport', value: `${km(avg(rows.map((r) => r.airportM))) ?? '–'} km` },
          { label: 'Note', value: 'Straight-line distances; the period does not apply to this snapshot.' },
        ],
      };
      break;
    }
    case 'visitor_feedback': {
      const rows = await query<{ name: string; province: string; reviews: number; rating: number | null; access: number | null; hidden: number; fiveStar: number }>(
        `SELECT d.name, d.province, count(r.id)::int AS reviews,
                round(avg(r.rating) FILTER (WHERE NOT r.is_hidden), 2)::float8 AS rating,
                round(avg(r.access_rating) FILTER (WHERE NOT r.is_hidden), 2)::float8 AS access,
                (count(r.id) FILTER (WHERE r.is_hidden))::int AS hidden,
                (count(r.id) FILTER (WHERE r.rating >= 4 AND NOT r.is_hidden))::int AS "fiveStar"
           FROM destinations d JOIN reviews r ON r.destination_id = d.id
          WHERE ($1::date IS NULL OR r.created_at >= $1::date) AND ($2::date IS NULL OR r.created_at < $2::date + 1) AND ${regionSql}
          GROUP BY d.id ORDER BY reviews DESC, lower(d.name)`,
        [from, to, region],
      );
      const total = rows.reduce((s, r) => s + r.reviews, 0);
      const hidden = rows.reduce((s, r) => s + r.hidden, 0);
      const positive = rows.reduce((s, r) => s + r.fiveStar, 0);
      report = {
        columns: [
          { key: 'name', label: 'Destination' },
          { key: 'province', label: 'Province' },
          { key: 'reviews', label: 'Reviews', align: 'right' },
          { key: 'rating', label: 'Average rating', align: 'right' },
          { key: 'access', label: 'Ease of access (1–5)', align: 'right' },
          { key: 'hidden', label: 'Hidden', align: 'right' },
        ],
        rows,
        summary: [
          { label: 'Reviews', value: n(total) },
          { label: 'Destinations reviewed', value: n(rows.length) },
          { label: 'Rated 4 or 5 stars', value: pct(positive, total - hidden) },
          { label: 'Hidden by moderators', value: n(hidden) },
        ],
      };
      break;
    }
    case 'suggestions': {
      const rows = await query<{
        createdAt: Date;
        kind: SuggestionKind;
        status: SuggestionStatus;
        title: string;
        destination: string | null;
        reviewer: string | null;
        days: number | null;
      }>(
        `SELECT s.created_at AS "createdAt", s.kind, s.status, s.title, d.name AS destination, u.full_name AS reviewer,
                round(extract(epoch FROM (s.reviewed_at - s.created_at)) / 86400.0, 1)::float8 AS days
           FROM suggestions s LEFT JOIN destinations d ON d.id = s.destination_id LEFT JOIN users u ON u.id = s.reviewed_by
          WHERE ($1::date IS NULL OR s.created_at >= $1::date) AND ($2::date IS NULL OR s.created_at < $2::date + 1)
            AND ($3::text IS NULL OR d.region_code = $3)
          ORDER BY s.created_at DESC`,
        [from, to, region],
      );
      const reviewed = rows.filter((r) => r.status !== 'submitted');
      report = {
        columns: [
          { key: 'date', label: 'Received' },
          { key: 'kind', label: 'Kind' },
          { key: 'title', label: 'Suggestion' },
          { key: 'destination', label: 'Destination' },
          { key: 'status', label: 'Outcome' },
          { key: 'reviewer', label: 'Reviewed by' },
          { key: 'days', label: 'Days to answer', align: 'right' },
        ],
        rows: rows.map((r): Row => ({
          date: new Date(r.createdAt).toISOString().slice(0, 10),
          kind: SUGGESTION_KIND_LABELS[r.kind],
          title: r.title,
          destination: r.destination ?? '–',
          status: SUGGESTION_STATUS_LABELS[r.status],
          reviewer: r.reviewer ?? '–',
          days: r.days,
        })),
        summary: [
          { label: 'Suggestions', value: n(rows.length) },
          { label: 'Waiting for review', value: n(rows.length - reviewed.length) },
          { label: 'Accepted', value: `${n(reviewed.filter((r) => r.status === 'accepted').length)} (${pct(reviewed.filter((r) => r.status === 'accepted').length, reviewed.length)} of reviewed)` },
          { label: 'Average days to answer', value: avg(reviewed.map((r) => r.days))?.toFixed(1) ?? '–' },
        ],
      };
      break;
    }
  }

  const result: ReportResult = {
    type: q.type,
    title: `${REPORT_LABELS[q.type]}${region ? ` – ${REGIONS[region].short}` : ''}`,
    generatedAt: new Date().toISOString(),
    period: { from, to },
    ...report,
  };
  if (q.format === 'csv') {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="travelsphere-${q.type.replace(/_/g, '-')}-${stamp}.csv"`);
    return void res.send(toCsv(result.columns, result.rows));
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json(result);
});
