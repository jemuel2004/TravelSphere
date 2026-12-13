/**
 * Validation schemas shared by the API (authoritative validation) and the web forms
 * (instant feedback). Server handlers always re-validate – the client is never trusted.
 */
import { z } from 'zod';
import {
  ACCESS_GRADES,
  ACTIVITIES,
  ARTICLE_CATEGORIES,
  CHOROPLETH_METRICS,
  DESTINATION_CATEGORIES,
  DESTINATION_THEMES,
  EFFORT_LEVELS,
  EVENT_CATEGORIES,
  EXPORT_FORMATS,
  FACILITY_KINDS,
  FEE_LEVELS,
  HOTSPOT_CELLS,
  HOTSPOT_METRICS,
  ISLAND_GROUPS,
  LAYER_CATEGORIES,
  MAX_TRIP_DAYS,
  MAX_TRIP_STOPS,
  PH_BOUNDS,
  PLACE_GROUPS,
  PLACE_KINDS,
  PROVINCE_REGION,
  PUBLISH_STATUSES,
  PWD_FEATURES,
  REGION_CODES,
  REPORT_TYPES,
  ROAD_ACCESS,
  ROLES,
  SITE_FACILITIES,
  SUGGESTION_KINDS,
  SUGGESTION_STATUSES,
  TRAVEL_MODES,
} from './constants.js';

// ── Building blocks ──────────────────────────────────────────────────────────
export const requiredText = (label: string, min: number, max: number) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(min, min <= 1 ? `${label} is required` : `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`);

/** Optional free text: trims, and turns empty strings into `null`. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

const isWebLink = (value: string) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.');
  } catch {
    return false;
  }
};

/** Optional web address (http or https only, so no `javascript:` links); empty becomes `null`. */
export const optionalWebLink = z
  .string()
  .trim()
  .max(500, 'Keep the link under 500 characters')
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isWebLink(v), 'Use a full web address, e.g. https://www.tourism.gov.ph');

export const id = z.number({ error: 'Required' }).int().positive();
export const idParam = z.coerce.number().int().positive();
export const slugParam = z.string().trim().min(1).max(160);

const todayPlusOne = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
export const isoDate = z.iso.date({ error: 'Use a valid date (YYYY-MM-DD)' });
export const pastDate = isoDate
  .refine((v) => v <= todayPlusOne(), 'Date cannot be in the future')
  .refine((v) => v >= '1990-01-01', 'Use a date from 1990 onwards');

export const latitude = z
  .number({ error: 'Latitude is required' })
  .min(PH_BOUNDS.minLat, 'Location must be inside the Philippines')
  .max(PH_BOUNDS.maxLat, 'Location must be inside the Philippines');
export const longitude = z
  .number({ error: 'Longitude is required' })
  .min(PH_BOUNDS.minLng, 'Location must be inside the Philippines')
  .max(PH_BOUNDS.maxLng, 'Location must be inside the Philippines');

/** [lng, lat] pair, GeoJSON axis order. */
export const lngLat = z.tuple([longitude, latitude]);
export const polygonRing = z
  .array(lngLat)
  .min(4, 'A polygon needs at least three corners')
  .max(5000, 'Polygon is too detailed')
  .refine((ring) => {
    const a = ring[0];
    const b = ring[ring.length - 1];
    return !!a && !!b && a[0] === b[0] && a[1] === b[1];
  }, 'Polygon must be closed');

/** Treats empty query-string values as "not provided". */
export const qp = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' || v === 'null' || v === 'undefined' ? undefined : v), schema);
const qBool = qp(z.enum(['true', 'false']).transform((v) => v === 'true').optional());
const qId = qp(z.coerce.number().int().positive().optional());
const qDate = qp(isoDate.optional());
/** A list in the query string: `?category=beach,island` or `?category=beach&category=island`. */
const qList = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(
    (v) => {
      const parts = (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).flatMap((s) => String(s).split(','));
      const list = parts.map((s) => s.trim()).filter(Boolean);
      return list.length ? [...new Set(list)] : undefined;
    },
    z.array(z.enum(values)).max(values.length).optional(),
  );
export const pagination = {
  page: qp(z.coerce.number().int().min(1).max(100_000).default(1)),
  pageSize: qp(z.coerce.number().int().min(1).max(100).default(24)),
};

const uniqueList = <T extends readonly [string, ...string[]]>(values: T, max = values.length) =>
  z
    .array(z.enum(values))
    .max(max)
    .default([])
    .transform((list) => [...new Set(list)]);

const months = z
  .array(z.number().int().min(1).max(12))
  .max(12)
  .default([])
  .transform((m) => [...new Set(m)].sort((a, b) => a - b));

// ── Publishing ───────────────────────────────────────────────────────────────
/** Body of PATCH /api/<content>/:id/status (administrators only). */
export const publishStatusSchema = z.object({ status: z.enum(PUBLISH_STATUSES, { error: 'Choose draft, published or unpublished' }) });
export type PublishStatusInput = z.input<typeof publishStatusSchema>;
/**
 * `?status=` on content lists. Leaving it out always means "published only" – that is what the public site shows.
 * Draft, unpublished and `all` are reserved for staff who manage that content type.
 */
export const contentStatusParam = qp(z.enum([...PUBLISH_STATUSES, 'all']).optional());

// ── Auth & users ─────────────────────────────────────────────────────────────
const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  '1234567890',
  '12345678910',
  'qwertyuiop',
  'qwerty12345',
  '1q2w3e4r5t',
  'iloveyou123',
  'admin12345',
  'administrator',
  'travelsphere',
  'travelsphere1',
  'travelsphere123',
  'philippines',
  'philippines1',
  'philippines123',
  'letmein1234',
  'welcome123',
  'changeme123',
]);

export const emailSchema = z
  .string({ error: 'Email is required' })
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .pipe(z.email('Enter a valid email address'));

export const passwordSchema = z
  .string({ error: 'Password is required' })
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((p) => !COMMON_PASSWORDS.has(p.toLowerCase()), 'This password is too common – choose another')
  .refine((p) => new Set(p).size >= 4, 'Use a less repetitive password');

export const registerSchema = z
  .object({
    fullName: requiredText('Full name', 2, 120),
    email: emailSchema,
    password: passwordSchema,
    consent: z.literal(true, { error: 'Please accept the privacy notice to continue' }),
  })
  .superRefine((v, ctx) => {
    const local = v.email.split('@')[0] ?? '';
    if (local.length >= 4 && v.password.toLowerCase().includes(local)) {
      ctx.addIssue({ code: 'custom', path: ['password'], message: 'Password must not contain your email name' });
    }
  });
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ error: 'Password is required' }).min(1, 'Password is required').max(128),
});
export type LoginInput = z.input<typeof loginSchema>;

export const profileSchema = z.object({
  fullName: requiredText('Full name', 2, 120),
  organization: optionalText(160),
  /** The sign-in email. Changing it asks for the current password. */
  email: emailSchema.optional(),
  currentPassword: z.string().max(128).optional(),
});
export type ProfileInput = z.input<typeof profileSchema>;

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(128),
    newPassword: passwordSchema,
    /** Required at the first sign-in of an account an administrator added: the person's own privacy consent. */
    consent: z.boolean().optional(),
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ['newPassword'],
    message: 'Choose a password different from the current one',
  });
export type PasswordChangeInput = z.input<typeof passwordChangeSchema>;

export const deleteAccountSchema = z.object({ password: z.string().min(1, 'Enter your password').max(128) });

/** An administrator's edit of someone's account: any of these, alone or together. */
export const userUpdateSchema = z
  .object({
    fullName: requiredText('Full name', 2, 120).optional(),
    email: emailSchema.optional(),
    organization: optionalText(160).optional(),
    role: z.enum(ROLES).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');
/** The "Edit details" form in Admin Panel → Users. */
export const userDetailsSchema = z.object({
  fullName: requiredText('Full name', 2, 120),
  email: emailSchema,
  organization: optionalText(160),
});
/** An administrator sets a password they choose for someone; by default the person must replace it at sign-in. */
export const userPasswordSchema = z.object({
  password: passwordSchema,
  mustChange: z.boolean().default(true),
});
/** An administrator adds an account (usually a staff member); it gets a temporary password. */
export const userCreateSchema = z.object({
  fullName: requiredText('Full name', 2, 120),
  email: emailSchema,
  organization: optionalText(160),
  role: z.enum(ROLES, { error: 'Choose a role' }),
});
export type UserCreateInput = z.infer<typeof userCreateSchema>;
export const userListQuerySchema = z.object({
  q: qp(z.string().trim().max(120).optional()),
  role: qp(z.enum(ROLES).optional()),
  active: qBool,
  ...pagination,
});

// ── Destinations ─────────────────────────────────────────────────────────────
export const provinceSchema = z
  .string({ error: 'Choose a province' })
  .trim()
  .refine((p) => p in PROVINCE_REGION, 'Choose a province from the list');

export const destinationInputSchema = z.object({
  name: requiredText('Name', 3, 140),
  category: z.enum(DESTINATION_CATEGORIES, { error: 'Choose a category' }),
  summary: requiredText('Summary', 20, 300),
  description: optionalText(8000),
  /** The region follows from the province. */
  province: provinceSchema,
  municipality: requiredText('City or municipality', 2, 80),
  address: optionalText(200),
  latitude,
  longitude,
  bestMonths: months,
  activities: uniqueList(ACTIVITIES),
  entranceFee: z
    .number({ error: 'Enter the fee in pesos, or leave it empty' })
    .min(0, 'The fee cannot be negative')
    .max(100_000, 'That fee looks too high')
    .nullish()
    .transform((v) => v ?? null),
  feeNotes: optionalText(300),
  openingHours: optionalText(200),
  contactPhone: optionalText(60),
  website: optionalWebLink,
  travelTips: optionalText(3000),
});
export type DestinationInput = z.input<typeof destinationInputSchema>;
export type DestinationData = z.output<typeof destinationInputSchema>;
export const destinationUpdateSchema = destinationInputSchema.partial();

const DESTINATION_SORTS = ['name', 'rating', 'access', 'recent', 'distance', 'featured'] as const;
export type DestinationSort = (typeof DESTINATION_SORTS)[number];

/** Filters shared by the destination list, the map points and the exports. */
export const destinationFilterSchema = z.object({
  q: qp(z.string().trim().max(120).optional()),
  category: qList(DESTINATION_CATEGORIES),
  theme: qList(DESTINATION_THEMES),
  region: qList(REGION_CODES),
  islandGroup: qp(z.enum(ISLAND_GROUPS).optional()),
  province: qp(z.string().trim().max(80).optional()),
  activity: qList(ACTIVITIES),
  grade: qList(ACCESS_GRADES),
  /** Good months to visit (1–12). */
  month: qp(z.coerce.number().int().min(1).max(12).optional()),
  fee: qp(z.enum(FEE_LEVELS).optional()),
  minRating: qp(z.coerce.number().min(1).max(5).optional()),
  /** Only places with at least one feature for persons with disability. */
  pwd: qBool,
  /** Only places with an on-site assessment. */
  assessed: qBool,
  status: contentStatusParam,
});
export type DestinationFilters = z.output<typeof destinationFilterSchema>;
export type DestinationFilterInput = z.input<typeof destinationFilterSchema>;

export const destinationListQuerySchema = destinationFilterSchema.extend({
  sort: qp(z.enum(DESTINATION_SORTS).default('name')),
  near: qp(
    z
      .string()
      .regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/, 'Use lat,lng')
      .transform((v) => v.split(',').map(Number) as [number, number])
      .optional(),
  ),
  /** Only these destinations (e.g. a group tapped on the map). */
  ids: qp(
    z
      .string()
      .regex(/^\d+(,\d+)*$/, 'Use a comma-separated list of ids')
      .transform((v) => v.split(',').map(Number).slice(0, 100))
      .optional(),
  ),
  ...pagination,
});
export type DestinationListQuery = z.input<typeof destinationListQuerySchema>;

export const photoMetaSchema = z.object({
  caption: optionalText(200),
  credit: optionalText(160),
});
export const photoUpdateSchema = z.object({
  caption: optionalText(200).optional(),
  credit: optionalText(160).optional(),
  /** Moves the photo to the front – it becomes the cover. */
  makeCover: z.boolean().optional(),
});

// ── Reviews ──────────────────────────────────────────────────────────────────
export const reviewInputSchema = z.object({
  rating: z.number({ error: 'Choose a rating' }).int().min(1, 'Choose a rating').max(5),
  /** How easy it was to get there and get around (optional). */
  accessRating: z.number().int().min(1).max(5).nullish().transform((v) => v ?? null),
  body: requiredText('Review', 10, 2000),
  visitedOn: pastDate.nullish().transform((v) => v ?? null),
});
export type ReviewInput = z.input<typeof reviewInputSchema>;
export const reviewModerationSchema = z.object({ hidden: z.boolean() });
export const reviewListQuerySchema = z.object({
  hidden: qBool,
  destinationId: qId,
  q: qp(z.string().trim().max(120).optional()),
  ...pagination,
});

// ── Accessibility assessments & facilities ───────────────────────────────────
export const assessmentInputSchema = z.object({
  assessedOn: pastDate,
  roadAccess: z.enum(ROAD_ACCESS, { error: 'Choose how the site is reached' }),
  effort: z.enum(EFFORT_LEVELS, { error: 'Choose the effort needed' }),
  lastMileMinutes: z
    .number({ error: 'Enter minutes, or leave it empty' })
    .int('Use whole minutes')
    .min(0)
    .max(720, 'At most 12 hours')
    .nullish()
    .transform((v) => v ?? null),
  publicTransport: z.boolean().default(false),
  facilities: uniqueList(SITE_FACILITIES),
  pwdFeatures: uniqueList(PWD_FEATURES),
  closedMonths: months,
  seasonalNotes: optionalText(500),
  notes: optionalText(2000),
});
export type AssessmentInput = z.input<typeof assessmentInputSchema>;
export type AssessmentData = z.output<typeof assessmentInputSchema>;

export const facilityInputSchema = z.object({
  name: requiredText('Name', 3, 160),
  kind: z.enum(FACILITY_KINDS, { error: 'Choose a kind' }),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .max(10, 'Use at most 10 characters')
    .regex(/^[A-Z0-9-]*$/, 'Letters, digits and dashes only')
    .nullish()
    .transform((v) => (v ? v : null)),
  latitude,
  longitude,
  province: z
    .string()
    .trim()
    .refine((p) => p === '' || p in PROVINCE_REGION, 'Choose a province from the list')
    .nullish()
    .transform((v) => (v ? v : null)),
  municipality: optionalText(80),
  notes: optionalText(500),
  isActive: z.boolean().default(true),
});
export type FacilityInput = z.input<typeof facilityInputSchema>;
export const facilityListQuerySchema = z.object({
  kind: qList(FACILITY_KINDS),
  q: qp(z.string().trim().max(120).optional()),
  active: qBool,
  province: qp(z.string().trim().max(80).optional()),
  ...pagination,
  pageSize: qp(z.coerce.number().int().min(1).max(100).default(50)),
});
/** Facilities for the map and the trip planner (active only, compact). */
export const facilityPointsQuerySchema = z.object({ kind: qList(FACILITY_KINDS) });

// ── Places to stay, eat and get cash ─────────────────────────────────────────
/** A map area: west,south,east,north in degrees. */
const bboxParam = z
  .string()
  .regex(/^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){3}$/, 'Give the area as west,south,east,north')
  .transform((s) => s.split(',').map(Number) as [number, number, number, number])
  .refine(([w, s, e, n]) => w < e && s < n && w >= -180 && e <= 180 && s >= -90 && n <= 90, 'Give the area as west,south,east,north');

export const placePointsQuerySchema = z.object({
  bbox: qp(bboxParam.optional()),
  kind: qList(PLACE_KINDS),
  group: qp(z.enum(PLACE_GROUPS).optional()),
});

export const placeListQuerySchema = z.object({
  q: qp(z.string().trim().max(120).optional()),
  kind: qList(PLACE_KINDS),
  province: qp(z.string().trim().max(80).optional()),
  ...pagination,
  pageSize: qp(z.coerce.number().int().min(1).max(100).default(50)),
});

export const placeInputSchema = z.object({
  name: requiredText('Name', 1, 200),
  kind: z.enum(PLACE_KINDS, { error: 'Choose a kind' }),
  latitude,
  longitude,
  province: z
    .string()
    .trim()
    .refine((p) => p === '' || p in PROVINCE_REGION, 'Choose a province from the list')
    .nullish()
    .transform((v) => (v ? v : null)),
  municipality: optionalText(80),
  address: optionalText(200),
  openingHours: optionalText(200),
  rooms: z.number().int().min(0).max(10_000).nullish().transform((v) => v ?? null),
  beds: z.number().int().min(0).max(20_000).nullish().transform((v) => v ?? null),
  phone: optionalText(60),
  website: optionalWebLink,
});
export type PlaceInput = z.input<typeof placeInputSchema>;

// ── Trips ────────────────────────────────────────────────────────────────────
export const tripInputSchema = z.object({
  name: requiredText('Trip name', 2, 120),
  notes: optionalText(2000),
  startDate: isoDate.nullish().transform((v) => v ?? null),
  travelMode: z.enum(TRAVEL_MODES).default('car'),
  isPublic: z.boolean().default(false),
});
export type TripInput = z.input<typeof tripInputSchema>;
export const tripUpdateSchema = tripInputSchema.partial();

export const tripStopSchema = z
  .object({
    destinationId: id.nullish().transform((v) => v ?? null),
    /** An airport, port or terminal as the start, end or a transfer point. */
    facilityId: id.nullish().transform((v) => v ?? null),
    day: z.number().int().min(1).max(MAX_TRIP_DAYS).default(1),
    note: optionalText(300),
  })
  .refine((s) => (s.destinationId == null) !== (s.facilityId == null), 'Each stop is either a destination or a facility');
export const tripStopsSchema = z.object({
  stops: z.array(tripStopSchema).max(MAX_TRIP_STOPS, `A trip can have at most ${MAX_TRIP_STOPS} stops`),
});
export type TripStopsInput = z.input<typeof tripStopsSchema>;
export const tripAddStopSchema = z.object({ destinationId: id });

// ── Community suggestions ────────────────────────────────────────────────────
export const suggestionInputSchema = z
  .object({
    kind: z.enum(SUGGESTION_KINDS, { error: 'Choose what you are suggesting' }),
    destinationId: id.nullish().transform((v) => v ?? null),
    title: requiredText('Title', 5, 140),
    details: requiredText('Details', 10, 4000),
    latitude: latitude.nullish().transform((v) => v ?? null),
    longitude: longitude.nullish().transform((v) => v ?? null),
  })
  .refine((v) => (v.latitude == null) === (v.longitude == null), { path: ['latitude'], message: 'Pick the location on the map' })
  .refine((v) => v.kind !== 'new_place' || v.latitude != null, { path: ['latitude'], message: 'Pick the place on the map' })
  .refine((v) => v.kind === 'new_place' || v.kind === 'hazard' || v.destinationId != null, {
    path: ['destinationId'],
    message: 'Choose the destination this is about',
  });
export type SuggestionInput = z.input<typeof suggestionInputSchema>;
export const suggestionReviewSchema = z.object({
  status: z.enum(['accepted', 'rejected'], { error: 'Accept or decline the suggestion' }),
  response: optionalText(1000),
});
export type SuggestionReviewInput = z.input<typeof suggestionReviewSchema>;
export const suggestionListQuerySchema = z.object({
  status: qp(z.enum(SUGGESTION_STATUSES).optional()),
  kind: qp(z.enum(SUGGESTION_KINDS).optional()),
  ...pagination,
});

// ── Articles & events ────────────────────────────────────────────────────────
export const articleInputSchema = z.object({
  title: requiredText('Title', 5, 160),
  summary: requiredText('Summary', 10, 400),
  body: requiredText('Body', 20, 60_000),
  category: z.enum(ARTICLE_CATEGORIES),
  /** A destination the article is about (optional). */
  destinationId: id.nullish().transform((v) => v ?? null),
  // The cover picture itself travels with the article as the multipart file "cover"; these describe it.
  /** What the picture shows, for people who cannot see it. */
  coverAlt: optionalText(250),
  /** Who made the picture and under which licence. */
  coverCredit: optionalText(250),
  /** The page the picture came from, linked from the credit. */
  coverSourceUrl: optionalWebLink,
  /** Removes the current cover picture (ignored when a new one is uploaded). */
  removeCover: z.boolean().optional(),
});
export type ArticleInput = z.input<typeof articleInputSchema>;
export const articleListQuerySchema = z.object({
  category: qp(z.enum(ARTICLE_CATEGORIES).optional()),
  /** Guides about one destination (its page lists them). */
  destinationId: qId,
  q: qp(z.string().trim().max(120).optional()),
  status: contentStatusParam,
  ...pagination,
});

export const eventInputSchema = z
  .object({
    title: requiredText('Title', 3, 140),
    category: z.enum(EVENT_CATEGORIES, { error: 'Choose a category' }),
    summary: requiredText('Summary', 10, 300),
    description: optionalText(6000),
    startsOn: isoDate,
    endsOn: isoDate,
    locationName: requiredText('Venue or town', 3, 200),
    province: provinceSchema,
    latitude,
    longitude,
    destinationId: id.nullish().transform((v) => v ?? null),
    website: optionalWebLink,
  })
  .refine((v) => v.endsOn >= v.startsOn, { path: ['endsOn'], message: 'Must end on or after the start date' })
  .refine((v) => (Date.parse(v.endsOn) - Date.parse(v.startsOn)) / 86_400_000 <= 120, {
    path: ['endsOn'],
    message: 'An event can last at most 120 days',
  });
export type EventInput = z.input<typeof eventInputSchema>;
export const eventListQuerySchema = z.object({
  category: qp(z.enum(EVENT_CATEGORIES).optional()),
  region: qp(z.enum(REGION_CODES).optional()),
  month: qp(z.coerce.number().int().min(1).max(12).optional()),
  /** Only events that have not ended yet. */
  upcoming: qBool,
  from: qDate,
  to: qDate,
  q: qp(z.string().trim().max(120).optional()),
  status: contentStatusParam,
  ...pagination,
});

// ── Layers ───────────────────────────────────────────────────────────────────
export const layerMetaSchema = z.object({
  name: requiredText('Layer name', 3, 120),
  description: optionalText(1000),
  category: z.enum(LAYER_CATEGORIES),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #0f766e')
    .transform((v) => v.toLowerCase()),
  showByDefault: z.boolean().default(false),
  nameProperty: optionalText(60),
  source: optionalText(300),
});
export type LayerMetaInput = z.input<typeof layerMetaSchema>;
export const layerUpdateSchema = layerMetaSchema.partial();

// ── Analysis, reports & exports ──────────────────────────────────────────────
export const areaAnalysisSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('polygon'), ring: polygonRing }),
  z.object({ kind: z.literal('circle'), center: lngLat, radiusM: z.number().min(100).max(300_000) }),
]);
export type AreaAnalysisInput = z.input<typeof areaAnalysisSchema>;

export const hotspotQuerySchema = z.object({
  cell: qp(
    z.coerce
      .number()
      .refine((v) => (HOTSPOT_CELLS as readonly number[]).includes(v), 'Unsupported cell size')
      .default(0.25),
  ),
  metric: qp(z.enum(HOTSPOT_METRICS).default('destinations')),
});

export const choroplethQuerySchema = z.object({
  layerId: idParam,
  metric: qp(z.enum(CHOROPLETH_METRICS).default('destinations')),
});

/** What can be reached from a point: nearest facilities, destinations within a travel time, and its accessibility. */
export const proximityQuerySchema = z.object({
  lat: z.coerce.number().min(PH_BOUNDS.minLat).max(PH_BOUNDS.maxLat),
  lng: z.coerce.number().min(PH_BOUNDS.minLng).max(PH_BOUNDS.maxLng),
  mode: qp(z.enum(TRAVEL_MODES).default('car')),
  minutes: qp(z.coerce.number().int().min(10).max(480).default(60)),
});
export type ProximityQuery = z.input<typeof proximityQuerySchema>;


export const reportQuerySchema = z.object({
  type: z.enum(REPORT_TYPES),
  from: qDate,
  to: qDate,
  region: qp(z.enum(REGION_CODES).optional()),
  format: qp(z.enum(['json', 'csv']).default('json')),
});

export const exportQuerySchema = destinationFilterSchema.extend({ format: z.enum(EXPORT_FORMATS) });

export const auditQuerySchema = z.object({
  entity: qp(z.string().trim().max(40).optional()),
  action: qp(z.string().trim().max(60).optional()),
  actorId: qId,
  ...pagination,
});

export const geocodeQuerySchema = z.object({ q: z.string().trim().min(2).max(120) });
export const weatherQuerySchema = z.object({
  lat: z.coerce.number().min(PH_BOUNDS.minLat).max(PH_BOUNDS.maxLat),
  lng: z.coerce.number().min(PH_BOUNDS.minLng).max(PH_BOUNDS.maxLng),
});

// ── Settings ─────────────────────────────────────────────────────────────────
/** The travel advisory shown on top of every public page (e.g. a typhoon signal), or none. */
export const advisorySchema = z.object({
  message: optionalText(280),
  tone: z.enum(['info', 'warning']).default('info'),
  link: optionalWebLink,
});
export type AdvisoryInput = z.input<typeof advisorySchema>;
