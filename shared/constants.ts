/**
 * Domain vocabulary shared by the API, the database CHECK constraints and the web UI.
 * When you change a list here, add a migration that updates the matching CHECK constraint.
 */

export const APP_NAME = 'TravelSphere';

/** Geographic extent accepted for places (Philippine territory incl. the Kalayaan Island Group). */
export const PH_BOUNDS = { minLat: 4.0, maxLat: 21.5, minLng: 114.0, maxLng: 127.0 } as const;
export const PH_CENTER: [number, number] = [12.3, 122.6];

// ── Users ────────────────────────────────────────────────────────────────────
export const ROLES = ['traveler', 'assessor', 'officer', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  traveler: 'Traveler',
  assessor: 'Accessibility assessor',
  officer: 'Tourism officer',
  admin: 'Administrator',
};
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  traveler: 'Saves places, plans trips, writes reviews and suggests corrections.',
  assessor: 'Records on-site accessibility assessments and keeps transport hubs and hospitals up to date.',
  officer: 'Prepares destination profiles, travel guides and events, and answers community suggestions.',
  admin: 'Full access, including publishing, users, map layers and the audit log.',
};
// What each role may do is defined in permissions.ts.

// ── Regions & provinces ──────────────────────────────────────────────────────
export const ISLAND_GROUPS = ['luzon', 'visayas', 'mindanao'] as const;
export type IslandGroup = (typeof ISLAND_GROUPS)[number];
export const ISLAND_GROUP_LABELS: Record<IslandGroup, string> = { luzon: 'Luzon', visayas: 'Visayas', mindanao: 'Mindanao' };

/**
 * The 18 administrative regions (with the Negros Island Region, re-created in 2024) and their provinces.
 * Sulu is listed under Region IX: the Supreme Court excluded it from BARMM in 2024.
 */
export const REGIONS = {
  NCR: { name: 'National Capital Region', short: 'NCR', group: 'luzon', provinces: ['Metro Manila'] },
  CAR: {
    name: 'Cordillera Administrative Region',
    short: 'CAR',
    group: 'luzon',
    provinces: ['Abra', 'Apayao', 'Benguet', 'Ifugao', 'Kalinga', 'Mountain Province'],
  },
  I: { name: 'Ilocos Region', short: 'Region I', group: 'luzon', provinces: ['Ilocos Norte', 'Ilocos Sur', 'La Union', 'Pangasinan'] },
  II: { name: 'Cagayan Valley', short: 'Region II', group: 'luzon', provinces: ['Batanes', 'Cagayan', 'Isabela', 'Nueva Vizcaya', 'Quirino'] },
  III: {
    name: 'Central Luzon',
    short: 'Region III',
    group: 'luzon',
    provinces: ['Aurora', 'Bataan', 'Bulacan', 'Nueva Ecija', 'Pampanga', 'Tarlac', 'Zambales'],
  },
  'IV-A': { name: 'CALABARZON', short: 'Region IV-A', group: 'luzon', provinces: ['Batangas', 'Cavite', 'Laguna', 'Quezon', 'Rizal'] },
  MIMAROPA: {
    name: 'MIMAROPA',
    short: 'Region IV-B',
    group: 'luzon',
    provinces: ['Marinduque', 'Occidental Mindoro', 'Oriental Mindoro', 'Palawan', 'Romblon'],
  },
  V: {
    name: 'Bicol Region',
    short: 'Region V',
    group: 'luzon',
    provinces: ['Albay', 'Camarines Norte', 'Camarines Sur', 'Catanduanes', 'Masbate', 'Sorsogon'],
  },
  VI: { name: 'Western Visayas', short: 'Region VI', group: 'visayas', provinces: ['Aklan', 'Antique', 'Capiz', 'Guimaras', 'Iloilo'] },
  NIR: { name: 'Negros Island Region', short: 'NIR', group: 'visayas', provinces: ['Negros Occidental', 'Negros Oriental', 'Siquijor'] },
  VII: { name: 'Central Visayas', short: 'Region VII', group: 'visayas', provinces: ['Bohol', 'Cebu'] },
  VIII: {
    name: 'Eastern Visayas',
    short: 'Region VIII',
    group: 'visayas',
    provinces: ['Biliran', 'Eastern Samar', 'Leyte', 'Northern Samar', 'Samar', 'Southern Leyte'],
  },
  IX: {
    name: 'Zamboanga Peninsula',
    short: 'Region IX',
    group: 'mindanao',
    provinces: ['Sulu', 'Zamboanga del Norte', 'Zamboanga del Sur', 'Zamboanga Sibugay'],
  },
  X: {
    name: 'Northern Mindanao',
    short: 'Region X',
    group: 'mindanao',
    provinces: ['Bukidnon', 'Camiguin', 'Lanao del Norte', 'Misamis Occidental', 'Misamis Oriental'],
  },
  XI: {
    name: 'Davao Region',
    short: 'Region XI',
    group: 'mindanao',
    provinces: ['Davao de Oro', 'Davao del Norte', 'Davao del Sur', 'Davao Occidental', 'Davao Oriental'],
  },
  XII: { name: 'SOCCSKSARGEN', short: 'Region XII', group: 'mindanao', provinces: ['Cotabato', 'Sarangani', 'South Cotabato', 'Sultan Kudarat'] },
  XIII: {
    name: 'Caraga',
    short: 'Region XIII',
    group: 'mindanao',
    provinces: ['Agusan del Norte', 'Agusan del Sur', 'Dinagat Islands', 'Surigao del Norte', 'Surigao del Sur'],
  },
  BARMM: {
    name: 'Bangsamoro (BARMM)',
    short: 'BARMM',
    group: 'mindanao',
    // The Special Geographic Area – the BARMM towns in what used to be Cotabato province – counts as a province here.
    provinces: ['Basilan', 'Lanao del Sur', 'Maguindanao del Norte', 'Maguindanao del Sur', 'Special Geographic Area', 'Tawi-Tawi'],
  },
} as const satisfies Record<string, { name: string; short: string; group: IslandGroup; provinces: readonly string[] }>;

export type RegionCode = keyof typeof REGIONS;
export const REGION_CODES = [
  'NCR',
  'CAR',
  'I',
  'II',
  'III',
  'IV-A',
  'MIMAROPA',
  'V',
  'VI',
  'NIR',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
  'XIII',
  'BARMM',
] as const satisfies readonly RegionCode[];
// Every region has a code above (a compile error here means REGION_CODES is missing one).
const _allRegionsListed: Record<RegionCode, true> = Object.fromEntries(REGION_CODES.map((c) => [c, true])) as Record<(typeof REGION_CODES)[number], true>;
void _allRegionsListed;
/** "Region VII – Central Visayas"; names that already contain the code stay as they are ("Bangsamoro (BARMM)"). */
export const regionLabel = (code: RegionCode): string => {
  const r: { name: string; short: string } = REGIONS[code];
  return r.name.includes(r.short) ? r.name : `${r.short} – ${r.name}`;
};
/** Province → region, for filling in the region when a province is chosen. */
export const PROVINCE_REGION: Record<string, RegionCode> = Object.fromEntries(
  REGION_CODES.flatMap((code) => REGIONS[code].provinces.map((p) => [p, code] as const)),
);
export const PROVINCES = Object.keys(PROVINCE_REGION).sort((a, b) => a.localeCompare(b));

/**
 * Names in boundary and open datasets (geoBoundaries, PSA 2020, the PSGC names in OpenStreetMap exports) that differ
 * from today's province names.
 */
export const PROVINCE_ALIASES: Record<string, string> = {
  'Compostela Valley': 'Davao de Oro',
  'Davao de Oro (Compostela Valley)': 'Davao de Oro',
  'Metropolitan Manila': 'Metro Manila',
  'Metropolitan Manila First District': 'Metro Manila',
  'Metropolitan Manila Second District': 'Metro Manila',
  'Metropolitan Manila Third District': 'Metro Manila',
  'Metropolitan Manila Fourth District': 'Metro Manila',
  'NCR, City of Manila, First District': 'Metro Manila',
  'NCR, Second District': 'Metro Manila',
  'NCR, Third District': 'Metro Manila',
  'NCR, Fourth District': 'Metro Manila',
  'National Capital Region': 'Metro Manila',
  NCR: 'Metro Manila',
  'Cotabato (North Cotabato)': 'Cotabato',
  'North Cotabato': 'Cotabato',
  'Samar (Western Samar)': 'Samar',
  'Western Samar': 'Samar',
  'City of Isabela': 'Basilan',
  'City of Isabela (not a province)': 'Basilan',
  'Cotabato City': 'Maguindanao del Norte',
  'Mt. Province': 'Mountain Province',
  'Mt Province': 'Mountain Province',
};
const PROVINCE_BY_KEY = new Map(Object.keys(PROVINCE_REGION).map((p) => [p.toLowerCase(), p]));
const ALIAS_BY_KEY = new Map(Object.entries(PROVINCE_ALIASES).map(([k, v]) => [k.toLowerCase(), v]));
/** Today's province for a boundary or dataset name (any letter case), or null when it is unknown or ambiguous (e.g. the former Maguindanao). */
export function provinceFromBoundary(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = name.trim().replace(/\s+/g, ' ').toLowerCase();
  return PROVINCE_BY_KEY.get(key) ?? ALIAS_BY_KEY.get(key) ?? PROVINCE_BY_KEY.get(key.replace(/^province of /, '')) ?? null;
}

// ── Destinations ─────────────────────────────────────────────────────────────
export const DESTINATION_THEMES = ['coast', 'nature', 'culture', 'city', 'farm'] as const;
export type DestinationTheme = (typeof DESTINATION_THEMES)[number];
export const DESTINATION_THEME_LABELS: Record<DestinationTheme, string> = {
  coast: 'Coast & sea',
  nature: 'Nature & adventure',
  culture: 'Heritage & culture',
  city: 'City & leisure',
  farm: 'Farm & eco-tourism',
};

export const DESTINATION_CATEGORIES = [
  'beach',
  'island',
  'dive_site',
  'mountain',
  'waterfall',
  'lake_river',
  'cave',
  'nature_park',
  'viewpoint',
  'heritage',
  'church',
  'museum',
  'city_landmark',
  'agri_eco',
] as const;
export type DestinationCategory = (typeof DESTINATION_CATEGORIES)[number];
export const DESTINATION_CATEGORY_LABELS: Record<DestinationCategory, string> = {
  beach: 'Beach',
  island: 'Island & islet',
  dive_site: 'Dive & snorkel site',
  mountain: 'Mountain & volcano',
  waterfall: 'Waterfall',
  lake_river: 'Lake, river & spring',
  cave: 'Cave',
  nature_park: 'Park & protected area',
  viewpoint: 'Scenic viewpoint',
  heritage: 'Heritage site',
  church: 'Church & pilgrimage site',
  museum: 'Museum & gallery',
  city_landmark: 'City landmark & park',
  agri_eco: 'Farm & eco-tourism',
};
export const CATEGORY_THEME: Record<DestinationCategory, DestinationTheme> = {
  beach: 'coast',
  island: 'coast',
  dive_site: 'coast',
  mountain: 'nature',
  waterfall: 'nature',
  lake_river: 'nature',
  cave: 'nature',
  nature_park: 'nature',
  viewpoint: 'nature',
  heritage: 'culture',
  church: 'culture',
  museum: 'culture',
  city_landmark: 'city',
  agri_eco: 'farm',
};
export const themeCategories = (theme: DestinationTheme): DestinationCategory[] =>
  DESTINATION_CATEGORIES.filter((c) => CATEGORY_THEME[c] === theme);

export const ACTIVITIES = [
  'swimming',
  'snorkeling',
  'diving',
  'island_hopping',
  'surfing',
  'kayaking',
  'hiking',
  'camping',
  'canyoneering',
  'caving',
  'rafting',
  'biking',
  'ziplining',
  'wildlife',
  'birdwatching',
  'photography',
  'sightseeing',
  'sunset_viewing',
  'heritage_walk',
  'pilgrimage',
  'museum_visit',
  'food_trip',
  'shopping',
  'farm_tour',
] as const;
export type Activity = (typeof ACTIVITIES)[number];
export const ACTIVITY_LABELS: Record<Activity, string> = {
  swimming: 'Swimming',
  snorkeling: 'Snorkeling',
  diving: 'Scuba diving',
  island_hopping: 'Island hopping',
  surfing: 'Surfing',
  kayaking: 'Kayaking & paddling',
  hiking: 'Hiking & trekking',
  camping: 'Camping',
  canyoneering: 'Canyoneering',
  caving: 'Caving & spelunking',
  rafting: 'River rafting & tubing',
  biking: 'Biking',
  ziplining: 'Zipline & adventure park',
  wildlife: 'Wildlife watching',
  birdwatching: 'Birdwatching',
  photography: 'Photography',
  sightseeing: 'Sightseeing',
  sunset_viewing: 'Sunrise & sunset viewing',
  heritage_walk: 'Heritage walk',
  pilgrimage: 'Pilgrimage & visita iglesia',
  museum_visit: 'Museum visit',
  food_trip: 'Food trip',
  shopping: 'Shopping & pasalubong',
  farm_tour: 'Farm tour',
};

/** Typical budget for the entrance fee, shown as filters. */
export const FEE_LEVELS = ['free', 'low', 'mid', 'high'] as const;
export type FeeLevel = (typeof FEE_LEVELS)[number];
export const FEE_LEVEL_LABELS: Record<FeeLevel, string> = {
  free: 'Free',
  low: 'Up to ₱100',
  mid: '₱101 – ₱500',
  high: 'Over ₱500',
};

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const PHOTO_MAX_PER_UPLOAD = 6;
/** Long side, in pixels, of the small copy kept of every picture (cards and lists). */
export const PHOTO_THUMB_PX = 640;

// ── Facilities (the network accessibility is measured against) ──────────────
export const FACILITY_KINDS = ['airport', 'seaport', 'terminal', 'hospital', 'police', 'tourist_center'] as const;
export type FacilityKind = (typeof FACILITY_KINDS)[number];
export const FACILITY_KIND_LABELS: Record<FacilityKind, string> = {
  airport: 'Airport',
  seaport: 'Seaport & ferry terminal',
  terminal: 'Bus & van terminal',
  hospital: 'Hospital',
  police: 'Police station',
  tourist_center: 'Tourist information center',
};
/** Facilities that bring travellers to a destination (gateways). */
export const GATEWAY_KINDS: readonly FacilityKind[] = ['airport', 'seaport', 'terminal'];

// ── Places to stay, eat and get cash (from open data) ────────────────────────
export const PLACE_KINDS = [
  'hotel',
  'resort',
  'guest_house',
  'hostel',
  'apartment',
  'camp_site',
  'restaurant',
  'cafe',
  'fast_food',
  'bank',
  'atm',
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];
export const PLACE_KIND_LABELS: Record<PlaceKind, string> = {
  hotel: 'Hotel',
  resort: 'Resort',
  guest_house: 'Guest house & inn',
  hostel: 'Hostel',
  apartment: 'Serviced apartment',
  camp_site: 'Campsite',
  restaurant: 'Restaurant',
  cafe: 'Café',
  fast_food: 'Fast food',
  bank: 'Bank',
  atm: 'ATM',
};
export const PLACE_GROUPS = ['stay', 'food', 'money'] as const;
export type PlaceGroup = (typeof PLACE_GROUPS)[number];
export const PLACE_GROUP_LABELS: Record<PlaceGroup, string> = { stay: 'Places to stay', food: 'Food & drink', money: 'Banks & ATMs' };
export const PLACE_GROUP_KINDS: Record<PlaceGroup, readonly PlaceKind[]> = {
  stay: ['hotel', 'resort', 'guest_house', 'hostel', 'apartment', 'camp_site'],
  food: ['restaurant', 'cafe', 'fast_food'],
  money: ['bank', 'atm'],
};
export const placeGroupOf = (kind: PlaceKind): PlaceGroup => PLACE_GROUPS.find((g) => PLACE_GROUP_KINDS[g].includes(kind)) ?? 'stay';
/** How far around a destination "nearby" places are counted. */
export const NEARBY_PLACES_RADIUS_M = 5_000;

// ── Accessibility assessment ─────────────────────────────────────────────────
export const ROAD_ACCESS = ['paved', 'gravel', 'unpaved', 'boat_only', 'trail_only'] as const;
export type RoadAccess = (typeof ROAD_ACCESS)[number];
export const ROAD_ACCESS_LABELS: Record<RoadAccess, string> = {
  paved: 'Paved road to the site',
  gravel: 'Gravel road',
  unpaved: 'Unpaved / dirt road',
  boat_only: 'Reached by boat only',
  trail_only: 'Footpath or trail only',
};

export const EFFORT_LEVELS = ['easy', 'moderate', 'difficult', 'strenuous'] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];
export const EFFORT_LABELS: Record<EffortLevel, string> = {
  easy: 'Easy',
  moderate: 'Moderate',
  difficult: 'Difficult',
  strenuous: 'Strenuous',
};
export const EFFORT_HINTS: Record<EffortLevel, string> = {
  easy: 'Level ground or a short walk – suitable for children and seniors',
  moderate: 'Some stairs, slopes or a walk of up to an hour',
  difficult: 'Steep or uneven trail, or a trek of several hours',
  strenuous: 'Long climb, technical terrain or a guide required',
};

export const SITE_FACILITIES = [
  'parking',
  'restrooms',
  'drinking_water',
  'food',
  'lodging',
  'mobile_signal',
  'tourist_info',
  'first_aid',
] as const;
export type SiteFacility = (typeof SITE_FACILITIES)[number];
export const SITE_FACILITY_LABELS: Record<SiteFacility, string> = {
  parking: 'Parking',
  restrooms: 'Restrooms',
  drinking_water: 'Drinking water',
  food: 'Food & refreshments',
  lodging: 'Lodging nearby',
  mobile_signal: 'Mobile signal',
  tourist_info: 'Tourist information / guides',
  first_aid: 'First aid station',
};

export const PWD_FEATURES = [
  'wheelchair_paths',
  'ramps',
  'accessible_restrooms',
  'pwd_parking',
  'handrails',
  'tactile_signage',
  'assistance',
  'rest_areas',
] as const;
export type PwdFeature = (typeof PWD_FEATURES)[number];
export const PWD_FEATURE_LABELS: Record<PwdFeature, string> = {
  wheelchair_paths: 'Wheelchair-passable paths',
  ramps: 'Ramps at steps and entrances',
  accessible_restrooms: 'Accessible restrooms',
  pwd_parking: 'PWD parking',
  handrails: 'Handrails on stairs and slopes',
  tactile_signage: 'Tactile or braille signage',
  assistance: 'Staff assistance on request',
  rest_areas: 'Shaded rest areas & seating',
};

export const ACCESS_GRADES = ['A', 'B', 'C', 'D', 'E'] as const;
export type AccessGrade = (typeof ACCESS_GRADES)[number];
export const ACCESS_GRADE_LABELS: Record<AccessGrade, string> = {
  A: 'Very accessible',
  B: 'Accessible',
  C: 'Moderately accessible',
  D: 'Limited access',
  E: 'Remote',
};
export const ACCESS_GRADE_HINTS: Record<AccessGrade, string> = {
  A: 'Close to an airport or port, good roads and facilities – easy for most visitors.',
  B: 'Reachable without much effort; some facilities may be missing.',
  C: 'Plan ahead: longer transfers, rougher roads or few facilities.',
  D: 'Long or difficult trip; limited services on site.',
  E: 'Remote or demanding – for prepared, able-bodied travellers.',
};

// ── Travel ───────────────────────────────────────────────────────────────────
export const TRAVEL_MODES = ['car', 'motorcycle', 'bus', 'bicycle', 'walk'] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];
export const TRAVEL_MODE_LABELS: Record<TravelMode, string> = {
  car: 'Car or van',
  motorcycle: 'Motorcycle',
  bus: 'Bus & jeepney',
  bicycle: 'Bicycle',
  walk: 'On foot',
};
export const MAX_TRIP_STOPS = 25;
export const MAX_TRIP_DAYS = 30;

// ── Community ────────────────────────────────────────────────────────────────
export const SUGGESTION_KINDS = ['new_place', 'update', 'closure', 'hazard', 'accessibility'] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];
export const SUGGESTION_KIND_LABELS: Record<SuggestionKind, string> = {
  new_place: 'New place',
  update: 'Correction',
  closure: 'Closure',
  hazard: 'Hazard',
  accessibility: 'Accessibility information',
};
export const SUGGESTION_KIND_HINTS: Record<SuggestionKind, string> = {
  new_place: 'A destination that is missing from TravelSphere',
  update: 'Wrong fees, opening hours, location or description',
  closure: 'The place is closed – temporarily or for good',
  hazard: 'Landslide, flooding, rough seas, unsafe trail …',
  accessibility: 'Ramps, roads, facilities or transport we should know about',
};
export const SUGGESTION_STATUSES = ['submitted', 'accepted', 'rejected'] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];
export const SUGGESTION_STATUS_LABELS: Record<SuggestionStatus, string> = {
  submitted: 'Waiting for review',
  accepted: 'Accepted',
  rejected: 'Declined',
};

// ── Publishing ───────────────────────────────────────────────────────────────
/** Public content moves draft → published → unpublished. Only published content reaches the public site. */
export const PUBLISH_STATUSES = ['draft', 'published', 'unpublished'] as const;
export type PublishStatus = (typeof PUBLISH_STATUSES)[number];
export const PUBLISH_STATUS_LABELS: Record<PublishStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  unpublished: 'Unpublished',
};
export const PUBLISH_STATUS_HINTS: Record<PublishStatus, string> = {
  draft: 'Not public yet – waiting to be reviewed and published by an administrator.',
  published: 'Visible to everyone on the public site.',
  unpublished: 'Taken off the public site. Publish it again to make it visible.',
};

/** Content types with a publishing workflow. */
export const CONTENT_TYPES = ['destinations', 'articles', 'events', 'layers'] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];
export const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  destinations: 'Destinations',
  articles: 'Guides & advisories',
  events: 'Festivals & events',
  layers: 'Map layers',
};
// Who prepares and who publishes each content type: CONTENT_EDIT_PERMISSION and canPublish in permissions.ts.

// ── Content & layers ─────────────────────────────────────────────────────────
export const ARTICLE_CATEGORIES = ['guide', 'advisory', 'culture', 'food', 'news'] as const;
export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];
export const ARTICLE_CATEGORY_LABELS: Record<ArticleCategory, string> = {
  guide: 'Travel guide',
  advisory: 'Travel advisory',
  culture: 'Culture & heritage',
  food: 'Food & cuisine',
  news: 'News & updates',
};

export const EVENT_CATEGORIES = ['festival', 'cultural', 'religious', 'sports', 'food', 'music', 'other'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];
export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  festival: 'Festival',
  cultural: 'Cultural show',
  religious: 'Religious feast',
  sports: 'Sports & outdoors',
  food: 'Food fair',
  music: 'Music & arts',
  other: 'Other',
};

export const LAYER_CATEGORIES = ['boundary', 'protected_area', 'tourism_zone', 'transport', 'hazard', 'other'] as const;
export type LayerCategory = (typeof LAYER_CATEGORIES)[number];
export const LAYER_CATEGORY_LABELS: Record<LayerCategory, string> = {
  boundary: 'Administrative boundary',
  protected_area: 'Protected area',
  tourism_zone: 'Tourism development area',
  transport: 'Roads & transport',
  hazard: 'Hazard zone',
  other: 'Other',
};
export const MAX_LAYER_FEATURES = 5000;
export const MAX_LAYER_UPLOAD_MB = 15;

// ── Analysis ─────────────────────────────────────────────────────────────────
/** Grid cell sizes in degrees (0.1° ≈ 11 km). */
export const HOTSPOT_CELLS = [0.1, 0.25, 0.5, 1] as const;
export const HOTSPOT_METRICS = ['destinations', 'variety', 'access', 'reviews'] as const;
export type HotspotMetric = (typeof HOTSPOT_METRICS)[number];
export const HOTSPOT_METRIC_LABELS: Record<HotspotMetric, string> = {
  destinations: 'Destinations',
  variety: 'Variety of attractions',
  access: 'Average accessibility score',
  reviews: 'Visitor reviews',
};

export const CHOROPLETH_METRICS = ['destinations', 'density', 'access', 'rating'] as const;
export type ChoroplethMetric = (typeof CHOROPLETH_METRICS)[number];
export const CHOROPLETH_METRIC_LABELS: Record<ChoroplethMetric, string> = {
  destinations: 'Destinations',
  density: 'Destinations per 1,000 km²',
  access: 'Average accessibility score',
  rating: 'Average visitor rating',
};

/** Travel-time thresholds offered by the reachability tool, in minutes. */
export const REACH_MINUTES = [30, 60, 90, 120, 180] as const;

export const REPORT_TYPES = ['destination_inventory', 'accessibility', 'facility_coverage', 'visitor_feedback', 'suggestions'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_LABELS: Record<ReportType, string> = {
  destination_inventory: 'Destination inventory',
  accessibility: 'Accessibility assessment',
  facility_coverage: 'Facility coverage',
  visitor_feedback: 'Visitor feedback',
  suggestions: 'Community suggestions',
};
export const REPORT_DESCRIPTIONS: Record<ReportType, string> = {
  destination_inventory: 'Every destination with its category, region, publishing status, rating and accessibility grade.',
  accessibility: 'Accessibility score and grade per destination, with each component and the latest on-site assessment.',
  facility_coverage: 'Distance from each destination to the nearest airport, seaport, terminal and hospital.',
  visitor_feedback: 'Ratings and reviews per destination in the period, including hidden reviews.',
  suggestions: 'Suggestions from the community in the period, with their review outcome.',
};

export const EXPORT_FORMATS = ['csv', 'geojson'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const EXPORT_FORMAT_LABELS: Record<ExportFormat, string> = {
  csv: 'CSV (spreadsheet)',
  geojson: 'GeoJSON (GIS)',
};
