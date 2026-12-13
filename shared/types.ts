/** API response contracts (JSON, camelCase). */
import type { AccessComponents, AccessNote } from './accessibility.js';
import type { ImportDataset, ImportFormat, ImportMapping, ImportOptions, ImportStatus, RowIssue } from './imports.js';
import type {
  AccessGrade,
  Activity,
  ArticleCategory,
  ContentType,
  DestinationCategory,
  EffortLevel,
  EventCategory,
  FacilityKind,
  LayerCategory,
  PlaceKind,
  PublishStatus,
  PwdFeature,
  RegionCode,
  RoadAccess,
  Role,
  SiteFacility,
  SuggestionKind,
  SuggestionStatus,
  TravelMode,
} from './constants.js';

export interface ApiErrorBody {
  error: { message: string; code?: string; fields?: Record<string, string[]> };
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Publishing state carried by every content item (destinations, articles, events, layers). */
export interface Publishable {
  status: PublishStatus;
  publishedAt: string | null;
}

export interface UserRef {
  id: number;
  fullName: string;
}

export interface SessionUser {
  id: number;
  email: string;
  fullName: string;
  organization: string | null;
  role: Role;
  createdAt: string;
  /** Signed in with a temporary password from an administrator: a new password must be chosen before anything else. */
  mustChangePassword: boolean;
  /** An administrator added the account: the person still has to accept the privacy notice themselves. */
  needsConsent: boolean;
}

export interface AdminUser extends SessionUser {
  isActive: boolean;
  lastLoginAt: string | null;
  reviewCount: number;
}

/** Accounts per role and status (Admin Panel → Users). */
export interface UserSummary {
  total: number;
  active: number;
  deactivated: number;
  byRole: Record<Role, number>;
}

export interface UserList extends Paginated<AdminUser> {
  summary: UserSummary;
}

export interface PhotoDTO {
  id: number;
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  caption: string | null;
  credit: string | null;
  /** e.g. "CC BY-SA 4.0" – for pictures from Wikimedia Commons and other open sources. */
  license: string | null;
  /** The page of the original picture. */
  sourceUrl: string | null;
}

// ── Destinations ─────────────────────────────────────────────────────────────
export interface AccessBrief {
  score: number | null;
  grade: AccessGrade | null;
  provisional: boolean;
}

export interface AccessDTO extends AccessBrief {
  components: AccessComponents;
  computedAt: string | null;
  notes: AccessNote[];
}

export interface DestinationRef {
  id: number;
  slug: string;
  name: string;
  category: DestinationCategory;
}

export interface DestinationSummary extends DestinationRef, Publishable {
  summary: string;
  regionCode: RegionCode;
  province: string;
  municipality: string;
  latitude: number;
  longitude: number;
  activities: Activity[];
  bestMonths: number[];
  entranceFee: number | null;
  ratingAvg: number | null;
  ratingCount: number;
  access: AccessBrief;
  /** The first photo, if any (the UI draws a category illustration otherwise). */
  /** The first photo, with its credit (shown where the photo is large). */
  cover: Pick<PhotoDTO, 'url' | 'thumbUrl' | 'width' | 'height' | 'credit'> | null;
  updatedAt: string;
  /** Straight-line distance from `near`, when the list was sorted by distance. */
  distanceM?: number;
}

export interface FacilityDTO {
  id: number;
  name: string;
  kind: FacilityKind;
  code: string | null;
  latitude: number;
  longitude: number;
  province: string | null;
  municipality: string | null;
  notes: string | null;
  isActive: boolean;
  updatedAt: string;
}

export interface NearestFacility {
  kind: FacilityKind;
  facility: Pick<FacilityDTO, 'id' | 'name' | 'kind' | 'code' | 'latitude' | 'longitude' | 'municipality' | 'province'>;
  distanceM: number;
  /** Estimated driving time. */
  minutes: number;
}

export interface AssessmentDTO {
  id: number;
  destinationId: number;
  assessedOn: string;
  roadAccess: RoadAccess;
  effort: EffortLevel;
  lastMileMinutes: number | null;
  publicTransport: boolean;
  facilities: SiteFacility[];
  pwdFeatures: PwdFeature[];
  closedMonths: number[];
  seasonalNotes: string | null;
  notes: string | null;
  assessedBy: UserRef | null;
  createdAt: string;
}

export interface ReviewDTO {
  id: number;
  destinationId: number;
  author: UserRef | null;
  rating: number;
  accessRating: number | null;
  body: string;
  visitedOn: string | null;
  isHidden: boolean;
  isMine: boolean;
  createdAt: string;
  updatedAt: string;
}

/** One of your own reviews (My account), with the place it is about. */
export interface MyReview extends ReviewDTO {
  destination: DestinationRef & { isPublished: boolean };
}

export interface ReviewStats {
  average: number | null;
  count: number;
  /** Number of reviews with 1 … 5 stars. */
  distribution: [number, number, number, number, number];
  accessAverage: number | null;
}

export interface NearbyDestination {
  destination: DestinationRef & { province: string; municipality: string; access: AccessBrief; ratingAvg: number | null };
  distanceM: number;
}

export interface DestinationDetail extends DestinationSummary {
  description: string | null;
  address: string | null;
  feeNotes: string | null;
  openingHours: string | null;
  contactPhone: string | null;
  website: string | null;
  travelTips: string | null;
  photos: PhotoDTO[];
  access: AccessDTO;
  latestAssessment: AssessmentDTO | null;
  nearestFacilities: NearestFacility[];
  nearby: NearbyDestination[];
  upcomingEvents: EventSummary[];
  reviewStats: ReviewStats;
  createdBy: UserRef | null;
  createdAt: string;
  /** Signed-in visitors only. */
  isFavorite: boolean;
  myReview: ReviewDTO | null;
  /** Where the record came from (open data) and where to read more. */
  source: string | null;
  sourceRef: string | null;
  sourceUrl: string | null;
  attribution: string | null;
  /** Places to stay, eat and get cash within NEARBY_PLACES_RADIUS_M. */
  nearbyPlaces: NearbyPlaces;
}

/** Compact facility for the map and the trip planner: [id, lat, lng, kind index (FACILITY_KINDS), name, code]. */
export type FacilityPoint = [number, number, number, number, string, string | null];
export interface FacilityList extends Paginated<FacilityDTO> {
  counts: Partial<Record<FacilityKind, number>>;
}

// ── Places to stay, eat and get cash ─────────────────────────────────────────
export interface PlaceDTO {
  id: number;
  kind: PlaceKind;
  name: string;
  latitude: number;
  longitude: number;
  province: string | null;
  municipality: string | null;
  address: string | null;
  openingHours: string | null;
  rooms: number | null;
  beds: number | null;
  phone: string | null;
  website: string | null;
  source: string | null;
  sourceRef: string | null;
}

export interface NearbyPlace extends Pick<PlaceDTO, 'id' | 'kind' | 'name' | 'latitude' | 'longitude' | 'address'> {
  distanceM: number;
}

export interface NearbyPlaces {
  radiusM: number;
  /** How many of each kind are within the radius. */
  counts: Partial<Record<PlaceKind, number>>;
  /** The closest few per group (stay, food, money). */
  stay: NearbyPlace[];
  food: NearbyPlace[];
  money: NearbyPlace[];
}

/** Compact place for the map: [id, lat, lng, kind index (PLACE_KINDS), name]. */
export type PlacePoint = [number, number, number, number, string];
export interface PlacePointsResponse {
  points: PlacePoint[];
  /** All places in the area – more than `points` when the area holds more than the limit. */
  total: number;
  /** When there are too many to show one by one: counts on a grid of cells [lat, lng, count]. */
  cells: [number, number, number][] | null;
}

export interface PlaceList extends Paginated<PlaceDTO> {
  counts: Partial<Record<PlaceKind, number>>;
}

// ── Bulk import ──────────────────────────────────────────────────────────────
export interface ImportAnalysis {
  total: number;
  newRows: number;
  existing: number;
  duplicates: number;
  /** Rows that could not be placed in a province (and municipality, for destinations). */
  unplaced: number;
  /** Existing published records that only an administrator may change. */
  locked: number;
}

export interface ImportStats {
  analysis?: ImportAnalysis;
  /** Destinations whose accessibility score was recomputed. */
  rescored?: number;
  photos?: { queued: number; stored: number; failed: number };
}

export interface ImportJobDTO {
  id: number;
  dataset: ImportDataset;
  fileName: string;
  fileBytes: number;
  format: ImportFormat;
  status: ImportStatus;
  phase: string | null;
  progress: number;
  rowsRead: number;
  rowsFiltered: number;
  rowsStaged: number;
  rowsRejected: number;
  matched: number | null;
  inserted: number;
  updated: number;
  skipped: number;
  removed: number;
  stats: ImportStats;
  message: string | null;
  readMs: number | null;
  mergeMs: number | null;
  options: ImportOptions;
  createdAt: string;
  committedAt: string | null;
  finishedAt: string | null;
  undoneAt: string | null;
  createdBy: UserRef | null;
  /** Single import only. */
  mapping?: ImportMapping;
  issues?: RowIssue[];
}

/** Compact map point: [id, lat, lng, category index, grade index (-1 unknown), flags]. */
export type MapPoint = [number, number, number, number, number, number];
export const POINT_FLAGS = { provisional: 1, pwd: 2, unpublished: 4, favorite: 8 } as const;

export interface MapPointsResponse {
  points: MapPoint[];
  total: number;
}

export interface DestinationOption extends DestinationRef {
  province: string;
  municipality: string;
  latitude: number;
  longitude: number;
}

// ── Trips ────────────────────────────────────────────────────────────────────
export interface TripSummary {
  id: number;
  name: string;
  startDate: string | null;
  travelMode: TravelMode;
  isPublic: boolean;
  stopCount: number;
  days: number;
  /** Names of the first stops, for the trip card. */
  preview: string[];
  updatedAt: string;
}

export interface TripStopDTO {
  id: number;
  position: number;
  day: number;
  note: string | null;
  destination:
    | (DestinationRef & {
        province: string;
        municipality: string;
        latitude: number;
        longitude: number;
        access: AccessBrief;
        bestMonths: number[];
        /** Months the latest on-site assessment says the place is closed. */
        closedMonths: number[];
        /** Still listed on the public site. */
        isPublished: boolean;
      })
    | null;
  facility: Pick<FacilityDTO, 'id' | 'name' | 'kind' | 'code' | 'latitude' | 'longitude'> | null;
}

export interface TripDetail extends TripSummary {
  notes: string | null;
  stops: TripStopDTO[];
  owner: UserRef;
  isOwner: boolean;
}

// ── Community ────────────────────────────────────────────────────────────────
export interface SuggestionDTO {
  id: number;
  kind: SuggestionKind;
  status: SuggestionStatus;
  title: string;
  details: string;
  destination: DestinationRef | null;
  latitude: number | null;
  longitude: number | null;
  author: UserRef | null;
  response: string | null;
  reviewedBy: UserRef | null;
  reviewedAt: string | null;
  createdAt: string;
}

/** One of your own suggestions (My suggestions): whether its place is still listed; no staff names. */
export interface MySuggestion extends Omit<SuggestionDTO, 'destination'> {
  destination: (DestinationRef & { isPublished: boolean }) | null;
}

// ── Events, articles & layers ────────────────────────────────────────────────
export interface EventSummary extends Publishable {
  id: number;
  slug: string;
  title: string;
  category: EventCategory;
  summary: string;
  startsOn: string;
  endsOn: string;
  locationName: string;
  province: string;
  regionCode: RegionCode;
  latitude: number;
  longitude: number;
  destination: DestinationRef | null;
}

export interface EventDetail extends EventSummary {
  description: string | null;
  website: string | null;
  createdBy: UserRef | null;
  updatedAt: string;
}

/** The picture at the top of an article and on its card. */
export interface ArticleCover {
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  alt: string | null;
  credit: string | null;
  sourceUrl: string | null;
}

export interface ArticleSummary extends Publishable {
  id: number;
  slug: string;
  title: string;
  summary: string;
  category: ArticleCategory;
  updatedAt: string;
  author: UserRef | null;
  readingMinutes: number;
  cover: ArticleCover | null;
  destination: DestinationRef | null;
}

export interface ArticleDetail extends ArticleSummary {
  body: string;
}

export interface LayerDTO extends Publishable {
  id: number;
  name: string;
  description: string | null;
  category: LayerCategory;
  color: string;
  showByDefault: boolean;
  nameProperty: string | null;
  source: string | null;
  featureCount: number;
  bbox: [number, number, number, number] | null;
  createdAt: string;
}

export interface LayerFeatureCollection {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    id: number;
    properties: { name: string | null };
    geometry: GeoJsonGeometry;
  }[];
}

export type GeoJsonGeometry =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'MultiPoint'; coordinates: [number, number][] }
  | { type: 'LineString'; coordinates: [number, number][] }
  | { type: 'MultiLineString'; coordinates: [number, number][][] }
  | { type: 'Polygon'; coordinates: [number, number][][] }
  | { type: 'MultiPolygon'; coordinates: [number, number][][][] };

// ── Notifications & audit ────────────────────────────────────────────────────
export interface NotificationDTO {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: number;
  actor: UserRef | null;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
  meta: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

// ── Analysis ─────────────────────────────────────────────────────────────────
export interface AreaDestination extends DestinationRef {
  latitude: number;
  longitude: number;
  province: string;
  access: AccessBrief;
  ratingAvg: number | null;
}

/** A destination in the assessors' work list (Admin Panel → Assessments). */
export interface AssessmentWorkItem {
  destination: AreaDestination & { municipality: string };
  status: PublishStatus;
  regionCode: RegionCode;
  /** The latest on-site assessment, or null when never assessed. */
  lastAssessedOn: string | null;
  assessmentCount: number;
  /** Never assessed, or the latest assessment is more than a year old. */
  due: boolean;
}

export interface AreaAnalysis {
  areaM2: number;
  destinations: number;
  byCategory: { category: DestinationCategory; count: number }[];
  byGrade: { grade: AccessGrade | 'unrated'; count: number }[];
  avgAccess: number | null;
  avgRating: number | null;
  facilities: { kind: FacilityKind; count: number }[];
  items: AreaDestination[];
}

export interface HotspotCell {
  /** South-west corner and size in degrees. */
  lat: number;
  lng: number;
  size: number;
  value: number;
  destinations: number;
  categories: number;
  avgAccess: number | null;
  reviews: number;
}

export interface ChoroplethValue {
  featureId: number;
  name: string | null;
  value: number | null;
  destinations: number;
}

export interface ProximityResult {
  point: { lat: number; lng: number };
  mode: TravelMode;
  minutes: number;
  /** Accessibility of the point itself, from the facility network only (no on-site assessment). */
  access: AccessBrief & { components: AccessComponents };
  nearest: NearestFacility[];
  reachable: (AreaDestination & { distanceM: number; minutes: number })[];
  /** Straight-line radius searched, metres. */
  radiusM: number;
}

// ── Geo lookups ──────────────────────────────────────────────────────────────
export interface PlaceResult {
  name: string;
  type: string | null;
  lat: number;
  lng: number;
  /** [minLng, minLat, maxLng, maxLat] */
  bbox: [number, number, number, number] | null;
}

export interface WeatherDay {
  date: string;
  /** WMO weather interpretation code. */
  code: number | null;
  tempMax: number | null;
  tempMin: number | null;
  /** Highest chance of rain during the day, %. */
  rainChance: number | null;
  rainMm: number | null;
  windKmh: number | null;
}

export interface WeatherForecast {
  current: { time: string; temperature: number | null; code: number | null; humidity: number | null; windKmh: number | null; isDay: boolean } | null;
  days: WeatherDay[];
  source: string;
  fetchedAt: string;
}

// ── Statistics & dashboards ──────────────────────────────────────────────────
export interface PublicStats {
  totals: {
    destinations: number;
    provinces: number;
    regions: number;
    facilities: number;
    /** Places to stay, eat and get cash (OpenStreetMap). */
    places: number;
    reviews: number;
    assessed: number;
    avgAccess: number | null;
    upcomingEvents: number;
  };
  byCategory: { category: DestinationCategory; count: number }[];
  byRegion: { regionCode: RegionCode; count: number; avgAccess: number | null; avgRating: number | null }[];
  byGrade: { grade: AccessGrade | 'unrated'; count: number }[];
  /** How many destinations are at their best in each month (January first). */
  bestMonths: number[];
  /** Assessed destinations offering each feature for persons with disability (compare with totals.assessed). */
  pwdFeatures: { feature: PwdFeature; count: number }[];
  topRated: (AreaDestination & { ratingCount: number })[];
  mostAccessible: AreaDestination[];
}

export interface ReportResult {
  type: string;
  title: string;
  generatedAt: string;
  period: { from: string | null; to: string | null };
  columns: { key: string; label: string; align?: 'left' | 'right' }[];
  rows: Record<string, string | number | null>[];
  summary: { label: string; value: string }[];
}

export interface Advisory {
  message: string;
  tone: 'info' | 'warning';
  link: string | null;
  updatedAt: string;
}

export interface PublicConfig {
  version: string;
  /** Largest image the server accepts, in MB (larger photos are scaled down in the browser first). */
  maxUploadMb: number;
  /** Travel advisory shown on every public page, or null. */
  advisory: Advisory | null;
}

/** Work waiting for the signed-in staff member (Admin Dashboard). Sections the role cannot manage are null. */
export interface AdminSummary {
  overview: { publishedDestinations: number; facilities: number; places: number; reviewsLast30Days: number; travelers: number; tripsPlanned: number };
  content: { type: ContentType; draft: number; unpublished: number; published: number }[];
  suggestions: { open: number; submittedLast7Days: number } | null;
  assessments: { unassessed: number; stale: number; recordedLast30Days: number } | null;
  reviews: { hidden: number; last30Days: number } | null;
  users: { total: number; active: number; newLast30Days: number; byRole: Record<Role, number> } | null;
  recentActivity: AuditEntry[] | null;
}

/** A signed-in person's own part in TravelSphere (Account → overview). */
export interface MySummary {
  favorites: number;
  trips: number;
  reviews: number;
  suggestions: { open: number; total: number };
}

/** System information for administrators (Admin Panel → Settings). */
export interface SystemStatus {
  version: string;
  environment: string;
  node: string;
  database: { ok: boolean; server: string | null; name: string; latencyMs: number | null };
  migrations: { version: string; applied: boolean; appliedAt: string | null }[];
  maxUploadMb: number;
  uploadStorage: 'disk' | 'database';
  allowedOrigins: string[];
  cookie: { secure: boolean; sameSite: 'lax' | 'strict' | 'none' };
  counts: { destinations: number; facilities: number; layers: number; users: number };
}
