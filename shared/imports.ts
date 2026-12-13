/**
 * Bulk import – which datasets can be imported, their fields, and how a row of a file becomes a record.
 *
 * The same code runs in three places, so a row is judged the same way everywhere:
 *   - in the browser, inside a Web Worker that reads and checks the file before anything is sent;
 *   - in the API, which checks every row again before it is staged (the browser is never trusted);
 *   - in `npm run db:import` and the seed, which load the open-data files in data/open-data.
 *
 * Reading a row is forgiving – "₱1,200" is a number, "Dec–May" a list of months, "14°35'N" a latitude, "Hospital"
 * matches the kind `hospital` – but what is stored is strict: a value that cannot be read is reported (and, for an
 * optional field, left out) instead of being guessed.
 */
import { z } from 'zod';
import {
  ACTIVITIES,
  ACTIVITY_LABELS,
  DESTINATION_CATEGORIES,
  DESTINATION_CATEGORY_LABELS,
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  FACILITY_KINDS,
  FACILITY_KIND_LABELS,
  MONTH_NAMES,
  PH_BOUNDS,
  PLACE_KINDS,
  PLACE_KIND_LABELS,
  PROVINCE_REGION,
  provinceFromBoundary,
} from './constants.js';

export const IMPORT_DATASETS = ['destinations', 'facilities', 'places', 'events'] as const;
export type ImportDataset = (typeof IMPORT_DATASETS)[number];

export const IMPORT_STATUSES = ['uploading', 'analyzing', 'ready', 'committing', 'completed', 'failed', 'cancelled', 'undone'] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];
export const IMPORT_STATUS_LABELS: Record<ImportStatus, string> = {
  uploading: 'Reading file',
  analyzing: 'Checking',
  ready: 'Ready to import',
  committing: 'Importing',
  completed: 'Imported',
  failed: 'Failed',
  cancelled: 'Discarded',
  undone: 'Undone',
};

export const IMPORT_FORMATS = ['csv', 'xlsx', 'geojson', 'json', 'ndjson', 'kml'] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];
export const IMPORT_FORMAT_LABELS: Record<ImportFormat, string> = {
  csv: 'CSV / TSV',
  xlsx: 'Excel workbook',
  geojson: 'GeoJSON',
  json: 'JSON',
  ndjson: 'Line-delimited JSON',
  kml: 'KML (Google Earth, My Maps)',
};

/** Rows per request when a file is sent to the API (also capped by size – see IMPORT_BATCH_BYTES). */
export const IMPORT_BATCH_ROWS = 5_000;
/** Uncompressed size of one batch; the browser compresses it (gzip) before sending. */
export const IMPORT_BATCH_BYTES = 3 * 1024 * 1024;
/** The API accepts batches up to this size after decompression. */
export const IMPORT_MAX_BATCH_BYTES = 16 * 1024 * 1024;
/** Most rows one import may stage. */
export const IMPORT_MAX_ROWS = 2_000_000;
/** How many rejected rows and unreadable values are kept with an import for its report. */
export const IMPORT_MAX_ISSUES = 500;

// ── Fields ───────────────────────────────────────────────────────────────────
export type ImportFieldType =
  | 'text'
  | 'longtext'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'date'
  | 'enum'
  | 'enumList'
  | 'months'
  | 'url'
  | 'province'
  | 'municipality'
  | 'latitude'
  | 'longitude';

export interface ImportField {
  key: string;
  label: string;
  type: ImportFieldType;
  required?: boolean;
  /** How the field is filled in when the file has no value for it. */
  auto?: string;
  /** Text: length; numbers: range. */
  min?: number;
  max?: number;
  /** Text that is too long is shortened at a word instead of being reported. */
  clip?: boolean;
  options?: readonly string[];
  optionLabels?: Readonly<Record<string, string>>;
  /** Column names recognised automatically – compared without letter case, spaces or punctuation. */
  columns: readonly string[];
  /** Other ways a file may write an option. */
  valueSynonyms?: Readonly<Record<string, readonly string[]>>;
  hint?: string;
}

export interface ImportDatasetInfo {
  label: string;
  /** "destination" / "destinations" */
  one: string;
  many: string;
  description: string;
  /** How rows are matched to records that already exist. */
  matching: string;
  fields: readonly ImportField[];
}

const latitudeField: ImportField = {
  key: 'latitude',
  label: 'Latitude',
  type: 'latitude',
  required: true,
  columns: ['latitude', 'lat', 'y', 'lat_dd', 'latitude_deg', 'latitude_dd', 'ycoord', 'y_coord', '@latitude', 'coordinates', 'coords', 'latlng', 'latlong', 'gps', 'location'],
  hint: 'Decimal degrees (14.5995) or degrees, minutes and seconds (14°35′58″N). A column with both values ("14.5995, 120.9842") fills latitude and longitude.',
};
const longitudeField: ImportField = {
  key: 'longitude',
  label: 'Longitude',
  type: 'longitude',
  required: true,
  columns: ['longitude', 'lng', 'lon', 'long', 'x', 'lon_dd', 'longitude_deg', 'longitude_dd', 'xcoord', 'x_coord', '@longitude', 'coordinates', 'coords', 'latlng', 'latlong', 'gps', 'location'],
};
const provinceField: ImportField = {
  key: 'province',
  label: 'Province',
  type: 'province',
  auto: 'Found from the location (province boundaries)',
  columns: ['province', 'prov', 'province_name', 'adm2_name', 'adm2_en', 'shapename_2', 'name_2', 'state'],
};
const municipalityField: ImportField = {
  key: 'municipality',
  label: 'City or municipality',
  type: 'municipality',
  max: 80,
  auto: 'Found from the location (city and municipality boundaries)',
  columns: ['municipality', 'city', 'town', 'city_municipality', 'citymunicipality', 'municipality_city', 'lgu', 'adm3_name', 'adm3_en', 'addr_city', 'locality'],
};
const sourceRefField: ImportField = {
  key: 'sourceRef',
  label: 'ID in the source',
  type: 'text',
  max: 120,
  columns: ['source_ref', 'sourceref', 'source_id', 'external_id', 'osm_id', 'osmid', 'wikidata', 'qid', 'ident', 'fid', 'id', 'uid', 'gid', 'objectid', 'ref'],
  hint: 'The record’s id in the source (an OpenStreetMap id, a Wikidata Q-number, a registry number). Importing a newer copy of the data then updates these records instead of adding them again.',
};

const DESTINATION_FIELDS: readonly ImportField[] = [
  { key: 'name', label: 'Name', type: 'text', required: true, min: 3, max: 140, columns: ['name', 'destination', 'destination_name', 'attraction', 'tourist_spot', 'site', 'site_name', 'place', 'place_name', 'title', 'name_latin', 'name_en'] },
  {
    key: 'category',
    label: 'Category',
    type: 'enum',
    required: true,
    options: DESTINATION_CATEGORIES,
    optionLabels: DESTINATION_CATEGORY_LABELS,
    columns: ['category', 'type', 'kind', 'classification', 'class', 'attraction_type', 'site_type', 'tourism', 'natural', 'historic'],
    valueSynonyms: {
      beach: ['beach', 'beaches', 'white beach', 'shore', 'cove', 'sandbar', 'coast', 'beach resort'],
      island: ['island', 'islands', 'islet', 'isle', 'island group'],
      dive_site: ['dive site', 'diving', 'dive spot', 'snorkeling', 'snorkelling', 'reef', 'coral reef', 'marine sanctuary', 'marine park', 'marine protected area', 'shipwreck'],
      mountain: ['mountain', 'mount', 'mt', 'peak', 'volcano', 'hill', 'hills', 'summit', 'ridge', 'peak', 'mountain range'],
      waterfall: ['waterfall', 'waterfalls', 'falls', 'cascade', 'cascades'],
      lake_river: ['lake', 'river', 'spring', 'springs', 'hot spring', 'cold spring', 'lagoon', 'stream', 'water', 'pool', 'bay', 'crater lake'],
      cave: ['cave', 'caves', 'cavern', 'grotto', 'underground river'],
      nature_park: ['nature park', 'park', 'national park', 'protected area', 'protected landscape', 'forest', 'eco park', 'ecopark', 'natural park', 'wildlife sanctuary', 'sanctuary', 'reserve', 'nature reserve', 'mangrove', 'garden', 'botanical garden', 'zoo', 'wildlife'],
      viewpoint: ['viewpoint', 'view point', 'view deck', 'viewdeck', 'lookout', 'overlook', 'view', 'scenic view', 'peak view'],
      heritage: ['heritage', 'heritage site', 'historic', 'historical', 'historic site', 'history', 'fort', 'fortress', 'ruins', 'ruin', 'monument', 'memorial', 'ancestral house', 'heritage house', 'lighthouse', 'castle', 'archaeological site', 'battlefield', 'shrine'],
      church: ['church', 'churches', 'cathedral', 'basilica', 'chapel', 'parish', 'parish church', 'pilgrimage', 'pilgrimage site', 'place of worship', 'mosque', 'temple', 'religious', 'religious site'],
      museum: ['museum', 'museums', 'gallery', 'art gallery', 'exhibit', 'exhibition'],
      city_landmark: ['landmark', 'city landmark', 'city', 'urban', 'plaza', 'square', 'attraction', 'tourist attraction', 'theme park', 'amusement park', 'aquarium', 'mall', 'market', 'boulevard', 'baywalk', 'tower'],
      agri_eco: ['farm', 'farms', 'agri', 'agri tourism', 'agritourism', 'agri-tourism', 'farm tourism', 'eco', 'ecotourism', 'eco tourism', 'plantation', 'orchard', 'vineyard'],
    },
  },
  { key: 'summary', label: 'Summary', type: 'text', min: 20, max: 300, clip: true, auto: 'A short line from the category and the place', columns: ['summary', 'short_description', 'shortdescription', 'tagline', 'blurb', 'excerpt', 'abstract', 'extract', 'snippet'] },
  { key: 'description', label: 'Description', type: 'longtext', max: 8000, columns: ['description', 'details', 'about', 'overview', 'long_description', 'info', 'information', 'notes', 'remarks'] },
  provinceField,
  municipalityField,
  { key: 'address', label: 'Address', type: 'text', max: 200, columns: ['address', 'addr', 'street_address', 'full_address', 'addr_full', 'location_address', 'barangay'] },
  latitudeField,
  longitudeField,
  { key: 'bestMonths', label: 'Best months', type: 'months', columns: ['best_months', 'bestmonths', 'best_time', 'best_time_to_visit', 'season', 'best_season', 'peak_season', 'months'], hint: 'Ranges and lists both work: "Dec–May", "November to April", "1,2,3", "all year".' },
  { key: 'activities', label: 'Activities', type: 'enumList', options: ACTIVITIES, optionLabels: ACTIVITY_LABELS, columns: ['activities', 'activity', 'things_to_do', 'thingstodo', 'what_to_do', 'tags'], valueSynonyms: { island_hopping: ['island hopping', 'island tour', 'boat tour'], diving: ['diving', 'scuba', 'scuba diving'], hiking: ['hiking', 'trekking', 'trek', 'mountaineering', 'climbing'], sunset_viewing: ['sunset', 'sunrise', 'sunset viewing', 'sunrise viewing'], heritage_walk: ['heritage walk', 'walking tour', 'heritage tour'], pilgrimage: ['pilgrimage', 'visita iglesia', 'mass'], museum_visit: ['museum', 'museum visit'], food_trip: ['food', 'food trip', 'dining', 'food tour'], kayaking: ['kayaking', 'paddling', 'paddle boarding', 'sup'], biking: ['biking', 'cycling', 'mountain biking'], ziplining: ['zipline', 'ziplining', 'zip line'], rafting: ['rafting', 'tubing', 'whitewater rafting'], wildlife: ['wildlife', 'wildlife watching', 'whale shark watching', 'dolphin watching'], farm_tour: ['farm tour', 'farm visit', 'strawberry picking'] }, hint: 'A list separated by commas or semicolons. Activities that are not on TravelSphere’s list are left out.' },
  { key: 'entranceFee', label: 'Entrance fee (₱)', type: 'number', min: 0, max: 100_000, columns: ['entrance_fee', 'entrancefee', 'fee', 'fees', 'admission', 'admission_fee', 'environmental_fee', 'price', 'rate'], hint: '"Free" counts as 0; "₱1,200" as 1200.' },
  { key: 'feeNotes', label: 'Fee notes', type: 'text', max: 300, columns: ['fee_notes', 'feenotes', 'fee_details', 'rates'] },
  { key: 'openingHours', label: 'Opening hours', type: 'text', max: 200, columns: ['opening_hours', 'openinghours', 'hours', 'open_hours', 'schedule', 'operating_hours'] },
  { key: 'contactPhone', label: 'Phone', type: 'text', max: 60, columns: ['contact_phone', 'contactphone', 'phone', 'telephone', 'tel', 'contact', 'contact_number', 'mobile'] },
  { key: 'website', label: 'Website', type: 'url', columns: ['website', 'web', 'homepage', 'url', 'official_website', 'facebook', 'contact_website'] },
  { key: 'travelTips', label: 'Travel tips', type: 'longtext', max: 3000, columns: ['travel_tips', 'traveltips', 'tips', 'how_to_get_there', 'getting_there', 'directions'] },
  sourceRefField,
  { key: 'sourceUrl', label: 'Read-more link', type: 'url', columns: ['source_url', 'sourceurl', 'wikipedia', 'wikipedia_url', 'article', 'read_more', 'more_info'], hint: 'Shown as “Read more” – for example the Wikipedia article a description was adapted from.' },
  { key: 'attribution', label: 'Text credit', type: 'text', max: 300, columns: ['attribution', 'text_credit', 'text_source', 'description_source'] },
  { key: 'photoUrl', label: 'Photo address', type: 'url', columns: ['photo_url', 'photourl', 'image_url', 'imageurl', 'photo', 'image', 'picture', 'thumbnail', 'img'], hint: 'A web address of a JPEG, PNG or WebP picture. TravelSphere downloads it after the import and stores it like an uploaded photo.' },
  { key: 'photoCredit', label: 'Photo credit', type: 'text', max: 300, columns: ['photo_credit', 'photocredit', 'image_credit', 'credit', 'author', 'photographer', 'artist'] },
  { key: 'photoLicense', label: 'Photo licence', type: 'text', max: 80, columns: ['photo_license', 'photolicense', 'image_license', 'license', 'licence'] },
  { key: 'photoSourceUrl', label: 'Photo source page', type: 'url', columns: ['photo_source_url', 'photosourceurl', 'photo_source', 'image_source', 'image_page', 'commons_url', 'file_page'] },
];

const FACILITY_FIELDS: readonly ImportField[] = [
  { key: 'name', label: 'Name', type: 'text', required: true, min: 3, max: 160, columns: ['name', 'facility', 'facility_name', 'name_of_facility', 'hospital', 'hospital_name', 'station', 'airport', 'port', 'terminal', 'name_latin', 'name_en', 'title'] },
  {
    key: 'kind',
    label: 'Kind',
    type: 'enum',
    required: true,
    options: FACILITY_KINDS,
    optionLabels: FACILITY_KIND_LABELS,
    columns: ['kind', 'type', 'facility_type', 'category', 'class', 'amenity', 'aeroway'],
    valueSynonyms: {
      airport: ['airport', 'airports', 'aerodrome', 'airfield', 'airstrip', 'international airport', 'domestic airport', 'large airport', 'medium airport', 'small airport', 'large_airport', 'medium_airport', 'small_airport'],
      seaport: ['seaport', 'port', 'ports', 'sea port', 'ferry terminal', 'ferry_terminal', 'ferry', 'harbour', 'harbor', 'pier', 'wharf', 'jetty', 'passenger terminal', 'port terminal'],
      terminal: ['terminal', 'bus terminal', 'bus station', 'bus_station', 'land terminal', 'transport terminal', 'integrated terminal', 'van terminal', 'jeepney terminal', 'transport hub'],
      hospital: ['hospital', 'hospitals', 'medical center', 'medical centre', 'infirmary', 'general hospital', 'district hospital', 'provincial hospital', 'level 1 hospital', 'level 2 hospital', 'level 3 hospital'],
      police: ['police', 'police station', 'pnp', 'police outpost', 'police_station', 'tourist police'],
      tourist_center: ['tourist center', 'tourist centre', 'tourist information', 'tourist information center', 'information', 'information center', 'tourism office', 'visitor center', 'visitor centre', 'tourism center'],
    },
  },
  { key: 'code', label: 'Code (IATA)', type: 'text', max: 10, columns: ['code', 'iata', 'iata_code', 'iatacode', 'airport_code', 'port_code', 'facility_code'], hint: 'Letters, digits and dashes – for example the three-letter IATA code of an airport.' },
  latitudeField,
  longitudeField,
  provinceField,
  municipalityField,
  { key: 'notes', label: 'Notes', type: 'longtext', max: 500, columns: ['notes', 'remarks', 'description', 'details', 'services'] },
  { key: 'isActive', label: 'In service', type: 'boolean', auto: 'Yes', columns: ['is_active', 'isactive', 'active', 'in_service', 'operational', 'status'], hint: 'Yes / no, true / false, 1 / 0, active / inactive.' },
  sourceRefField,
];

const PLACE_FIELDS: readonly ImportField[] = [
  { key: 'name', label: 'Name', type: 'text', required: true, min: 1, max: 200, columns: ['name', 'business_name', 'establishment', 'establishment_name', 'hotel', 'hotel_name', 'restaurant', 'name_latin', 'name_en', 'title'] },
  {
    key: 'kind',
    label: 'Kind',
    type: 'enum',
    required: true,
    options: PLACE_KINDS,
    optionLabels: PLACE_KIND_LABELS,
    columns: ['kind', 'type', 'category', 'class', 'establishment_type', 'accommodation_type', 'tourism', 'amenity'],
    valueSynonyms: {
      hotel: ['hotel', 'hotels', 'boutique hotel', 'business hotel', 'condotel', 'pension house', 'pension', 'tourist inn', 'motel'],
      resort: ['resort', 'resorts', 'beach resort', 'beach_resort', 'chalet', 'chalets', 'cottage', 'cottages', 'villa', 'villas', 'spa resort'],
      guest_house: ['guest house', 'guesthouse', 'guest_house', 'inn', 'lodge', 'lodging', 'homestay', 'home stay', 'bed and breakfast', 'b&b', 'bnb', 'transient', 'transient house'],
      hostel: ['hostel', 'hostels', 'backpackers', 'dormitory', 'dorm'],
      apartment: ['apartment', 'apartments', 'serviced apartment', 'apartelle', 'condominium', 'condo'],
      camp_site: ['camp site', 'campsite', 'camp_site', 'camping', 'campground', 'glamping'],
      restaurant: ['restaurant', 'restaurants', 'eatery', 'carinderia', 'diner', 'grill', 'bistro', 'food'],
      cafe: ['cafe', 'café', 'coffee shop', 'coffee', 'tea house', 'bakery cafe'],
      fast_food: ['fast food', 'fast_food', 'fastfood', 'quick service'],
      bank: ['bank', 'banks', 'rural bank', 'savings bank'],
      atm: ['atm', 'atms', 'automated teller machine', 'cash machine'],
    },
  },
  latitudeField,
  longitudeField,
  provinceField,
  municipalityField,
  { key: 'address', label: 'Address', type: 'text', max: 200, columns: ['address', 'addr', 'addr_full', 'street_address', 'full_address', 'addr_street'] },
  { key: 'openingHours', label: 'Opening hours', type: 'text', max: 200, columns: ['opening_hours', 'openinghours', 'hours', 'schedule'] },
  { key: 'rooms', label: 'Rooms', type: 'integer', min: 0, max: 10_000, columns: ['rooms', 'no_of_rooms', 'number_of_rooms', 'room_count', 'units'] },
  { key: 'beds', label: 'Beds', type: 'integer', min: 0, max: 20_000, columns: ['beds', 'no_of_beds', 'number_of_beds', 'bed_capacity', 'capacity'] },
  { key: 'phone', label: 'Phone', type: 'text', max: 60, columns: ['phone', 'telephone', 'tel', 'contact', 'contact_number', 'mobile'] },
  { key: 'website', label: 'Website', type: 'url', columns: ['website', 'web', 'url', 'homepage', 'facebook'] },
  sourceRefField,
];

const EVENT_FIELDS: readonly ImportField[] = [
  { key: 'title', label: 'Title', type: 'text', required: true, min: 3, max: 140, columns: ['title', 'name', 'event', 'event_name', 'festival', 'festival_name'] },
  {
    key: 'category',
    label: 'Category',
    type: 'enum',
    required: true,
    options: EVENT_CATEGORIES,
    optionLabels: EVENT_CATEGORY_LABELS,
    columns: ['category', 'type', 'kind', 'event_type', 'classification'],
    valueSynonyms: {
      festival: ['festival', 'fiesta', 'festivals', 'street dance', 'mardi gras'],
      cultural: ['cultural', 'culture', 'arts', 'heritage', 'exhibit', 'exhibition'],
      religious: ['religious', 'religious feast', 'feast', 'procession', 'holy week', 'pilgrimage', 'christmas'],
      sports: ['sports', 'sport', 'marathon', 'race', 'triathlon', 'tournament', 'surfing competition'],
      food: ['food', 'food festival', 'culinary', 'harvest'],
      music: ['music', 'concert', 'music festival'],
      other: ['other', 'others', 'misc', 'trade fair', 'fair', 'expo'],
    },
  },
  { key: 'summary', label: 'Summary', type: 'text', min: 10, max: 300, clip: true, auto: 'A short line from the category and the place', columns: ['summary', 'short_description', 'tagline', 'blurb', 'excerpt'] },
  { key: 'description', label: 'Description', type: 'longtext', max: 6000, columns: ['description', 'details', 'about', 'overview', 'notes'] },
  { key: 'startsOn', label: 'Starts on', type: 'date', required: true, columns: ['starts_on', 'startson', 'start', 'start_date', 'startdate', 'date', 'date_from', 'from', 'begin'], hint: 'YYYY-MM-DD, MM/DD/YYYY, "January 15, 2027" or an Excel date.' },
  { key: 'endsOn', label: 'Ends on', type: 'date', auto: 'The start date (a one-day event)', columns: ['ends_on', 'endson', 'end', 'end_date', 'enddate', 'date_to', 'to', 'until'] },
  { key: 'locationName', label: 'Venue or town', type: 'text', min: 3, max: 200, auto: 'The city or municipality and province', columns: ['location_name', 'locationname', 'venue', 'location', 'place', 'where'] },
  provinceField,
  municipalityField,
  latitudeField,
  longitudeField,
  { key: 'website', label: 'Website', type: 'url', columns: ['website', 'web', 'url', 'homepage', 'facebook', 'link'] },
  sourceRefField,
];

export const IMPORT_DATASET_INFO: Record<ImportDataset, ImportDatasetInfo> = {
  destinations: {
    label: 'Destinations',
    one: 'destination',
    many: 'destinations',
    description: 'Tourist spots with their category and location – an LGU or DOT inventory, a Wikidata or OpenStreetMap extract.',
    matching: 'Same id in the same source, or the same name in the same city or municipality (or within 1 km).',
    fields: DESTINATION_FIELDS,
  },
  facilities: {
    label: 'Facilities',
    one: 'facility',
    many: 'facilities',
    description: 'Airports, seaports and ferry terminals, bus terminals, hospitals, police stations and tourist centres – the network accessibility is measured against.',
    matching: 'Same id in the same source, the same code (e.g. IATA), or the same name and kind within 250 m.',
    fields: FACILITY_FIELDS,
  },
  places: {
    label: 'Places to stay, eat & get cash',
    one: 'place',
    many: 'places',
    description: 'Hotels, resorts, inns and hostels; restaurants and cafés; banks and ATMs – shown near destinations and on the map.',
    matching: 'Same id in the same source, or the same name and kind within 100 m.',
    fields: PLACE_FIELDS,
  },
  events: {
    label: 'Festivals & events',
    one: 'event',
    many: 'events',
    description: 'Fiestas, cultural shows, sports and food events with their dates and place.',
    matching: 'Same id in the same source, or the same title starting on the same day.',
    fields: EVENT_FIELDS,
  },
};

export const importField = (dataset: ImportDataset, key: string): ImportField | undefined =>
  IMPORT_DATASET_INFO[dataset].fields.find((f) => f.key === key);

// ── Mapping ──────────────────────────────────────────────────────────────────
/** Where a field's value comes from. */
export interface FieldMapping {
  /** Columns to read, the first non-empty one wins. */
  columns?: string[];
  /** Value used when the columns are empty (or when no column is chosen). */
  value?: string | null;
  /** Options: how values found in the file translate to the field's options ("" skips the row). */
  values?: Record<string, string>;
  /** Options: what happens to a row whose value is not one of the options. */
  other?: 'reject' | 'skip';
}

export const FILTER_OPS = ['in', 'not_in', 'not_empty'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];
export interface RowFilter {
  column: string;
  op: FilterOp;
  values?: string[];
}

export interface ImportMapping {
  fields: Record<string, FieldMapping>;
  /** Only rows that pass every filter are imported. */
  filters: RowFilter[];
}

export const fieldMappingSchema = z.object({
  columns: z.array(z.string().max(200)).max(5).optional(),
  value: z.string().max(500).nullish(),
  values: z.record(z.string().max(200), z.string().max(60)).optional(),
  other: z.enum(['reject', 'skip']).optional(),
});
export const importMappingSchema = z.object({
  fields: z.record(z.string().max(40), fieldMappingSchema),
  filters: z.array(z.object({ column: z.string().max(200), op: z.enum(FILTER_OPS), values: z.array(z.string().max(200)).max(500).optional() })).max(10),
});

/** Column names compared loosely: "Latitude (DD)", "latitude_dd" and "LATITUDE DD" are the same. */
export const columnKey = (name: string): string =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9@]/g, '');

/** Option values compared loosely: "Ferry Terminal", "ferry_terminal" and "ferry-terminal" are the same. */
export const valueKey = (value: string): string =>
  value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9&]+/g, ' ')
    .trim();

/** Matches values found in a file to the options of an option field. */
export function optionMatcher(field: ImportField): (raw: string) => string | undefined {
  const map = new Map<string, string>();
  for (const option of field.options ?? []) {
    map.set(valueKey(option), option);
    const label = field.optionLabels?.[option];
    if (label) map.set(valueKey(label), option);
  }
  for (const [option, words] of Object.entries(field.valueSynonyms ?? {})) for (const w of words) if (!map.has(valueKey(w))) map.set(valueKey(w), option);
  return (raw) => {
    const key = valueKey(raw);
    return map.get(key) ?? (key.endsWith('s') ? map.get(key.slice(0, -1)) : undefined);
  };
}

/** A first mapping for a file: columns matched by name, option values matched by their usual spellings. */
export function suggestMapping(dataset: ImportDataset, columns: readonly string[], sample: readonly Record<string, unknown>[] = []): ImportMapping {
  const byKey = new Map<string, string>();
  for (const c of columns) if (!byKey.has(columnKey(c))) byKey.set(columnKey(c), c);
  const used = new Set<string>();
  const fields: Record<string, FieldMapping> = {};
  for (const field of IMPORT_DATASET_INFO[dataset].fields) {
    // Coordinates may share one column ("14.6, 121.0"); every other column is used once.
    const shared = field.type === 'latitude' || field.type === 'longitude';
    const column = field.columns.map((c) => byKey.get(columnKey(c))).find((c) => c !== undefined && (shared || !used.has(c)));
    if (!column) continue;
    used.add(column);
    fields[field.key] = { columns: [column] };
    if (field.type === 'enum') fields[field.key]!.values = suggestValues(field, sample.map((r) => r[column]));
  }
  // A lone "coordinates" column only counts when both axes found nothing better.
  const lat = fields.latitude?.columns?.[0];
  const lng = fields.longitude?.columns?.[0];
  if ((lat && !lng) || (!lat && lng)) {
    delete fields.latitude;
    delete fields.longitude;
  }
  return { fields, filters: [] };
}

/** Translations for the distinct values of an option column (those that can be recognised). */
export function suggestValues(field: ImportField, values: readonly unknown[]): Record<string, string> {
  const match = optionMatcher(field);
  const out: Record<string, string> = {};
  for (const v of values) {
    const raw = cellText(v);
    if (raw === null || raw in out) continue;
    const option = match(raw);
    if (option) out[raw] = option;
  }
  return out;
}

// ── Presets for well-known open datasets ─────────────────────────────────────
export interface ImportPreset {
  id: string;
  label: string;
  description: string;
  /** Stored as the source of every record (with the id of the row in it). */
  source: string;
  datasets: readonly ImportDataset[];
  detect: (columnKeys: ReadonlySet<string>) => boolean;
  mapping: (dataset: ImportDataset) => ImportMapping;
}

const OSM_NAME = ['name_latin', 'name', 'name_en'];
const osmCommon = (): Record<string, FieldMapping> => ({
  name: { columns: OSM_NAME },
  latitude: { columns: ['@latitude'] },
  longitude: { columns: ['@longitude'] },
  province: { columns: ['adm2_name'] },
  municipality: { columns: ['adm3_name', 'addr_city'] },
  sourceRef: { columns: ['id', 'osm_id'] },
});

function osmPlaces(): ImportMapping {
  return {
    filters: [{ column: 'name', op: 'not_empty' }],
    fields: {
      ...osmCommon(),
      kind: {
        columns: ['tourism', 'amenity'],
        values: {
          hotel: 'hotel',
          resort: 'resort',
          beach_resort: 'resort',
          chalet: 'resort',
          guest_house: 'guest_house',
          hostel: 'hostel',
          apartment: 'apartment',
          camp_site: 'camp_site',
          restaurant: 'restaurant',
          cafe: 'cafe',
          fast_food: 'fast_food',
          bank: 'bank',
          atm: 'atm',
          // Motels in the Philippines are mostly short-stay places, not lodging for travellers.
          motel: '',
        },
        other: 'skip',
      },
      address: { columns: ['addr_full', 'addr_street'] },
      openingHours: { columns: ['opening_hours'] },
      rooms: { columns: ['rooms'] },
      beds: { columns: ['beds'] },
    },
  };
}

function osmFacilities(): ImportMapping {
  return {
    filters: [{ column: 'name', op: 'not_empty' }],
    fields: {
      ...osmCommon(),
      kind: {
        columns: ['amenity', 'aeroway', 'industrial', 'landuse'],
        values: { hospital: 'hospital', police: 'police', bus_station: 'terminal', ferry_terminal: 'seaport', port: 'seaport', harbour: 'seaport' },
        other: 'skip',
      },
    },
  };
}

export const IMPORT_PRESETS: readonly ImportPreset[] = [
  {
    id: 'osm-hot',
    label: 'OpenStreetMap export (HOT / HDX)',
    description:
      'The country exports of the Humanitarian OpenStreetMap Team on data.humdata.org – points of interest, health facilities, ports and airports. Kinds are read from the OpenStreetMap tags; other features and features without a name are skipped.',
    source: 'osm',
    datasets: ['places', 'facilities'],
    detect: (keys) => (keys.has('amenity') || keys.has('tourism') || keys.has('aeroway')) && (keys.has('adm2name') || keys.has('osmid') || keys.has('namelatin')),
    mapping: (dataset) => (dataset === 'places' ? osmPlaces() : osmFacilities()),
  },
  {
    id: 'ourairports',
    label: 'OurAirports (airports.csv)',
    description:
      'The public-domain airport list from ourairports.com. Only Philippine airports with scheduled passenger flights are imported; the IATA code is kept.',
    source: 'ourairports',
    datasets: ['facilities'],
    detect: (keys) => keys.has('ident') && keys.has('latitudedeg') && keys.has('isocountry'),
    mapping: () => ({
      filters: [
        { column: 'iso_country', op: 'in', values: ['PH'] },
        { column: 'scheduled_service', op: 'in', values: ['yes'] },
        { column: 'type', op: 'in', values: ['large_airport', 'medium_airport', 'small_airport'] },
      ],
      fields: {
        name: { columns: ['name'] },
        kind: { value: 'airport' },
        code: { columns: ['iata_code'] },
        latitude: { columns: ['latitude_deg'] },
        longitude: { columns: ['longitude_deg'] },
        municipality: { columns: ['municipality'] },
        sourceRef: { columns: ['ident'] },
      },
    }),
  },
];

export function detectPreset(dataset: ImportDataset, columns: readonly string[]): ImportPreset | undefined {
  const keys = new Set(columns.map(columnKey));
  return IMPORT_PRESETS.find((p) => p.datasets.includes(dataset) && p.detect(keys));
}

// ── Reading values ───────────────────────────────────────────────────────────
const EMPTY = /^(?:-+|—|–|n\/?a|null|nil|undefined|#n\/a|none\s*listed)$/i;

/** A cell as trimmed text, or null when empty. Objects (nested JSON) become JSON text. */
export function cellText(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  let s: string;
  if (typeof v === 'string') s = v;
  else if (typeof v === 'number') s = Number.isFinite(v) ? String(v) : '';
  else if (typeof v === 'boolean') s = v ? 'true' : 'false';
  else s = JSON.stringify(v);
  s = s.trim();
  return s === '' || EMPTY.test(s) ? null : s;
}

const BAD = Symbol('unreadable');
type Read<T> = T | null | typeof BAD;

const singleLine = (s: string) => s.replace(/\s+/g, ' ');
const longText = (s: string) =>
  s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

/** Shortens text at a word boundary, with an ellipsis. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–-]+$/, '')}…`;
}

function readNumber(v: unknown, zeroWords = false): Read<number> {
  if (typeof v === 'number') return Number.isFinite(v) ? v : BAD;
  const s = cellText(v);
  if (s === null) return null;
  if (zeroWords && /^(free|none|no fee|gratis|free of charge|walang bayad)\b/i.test(s)) return 0;
  const t = s.replace(/₱|\bphp\b|\bpesos?\b|^p(?=\s?\d)|[$€£¥]/gi, '').replace(/[\s,_]/g, '');
  const m = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(?:\/-)?$/i.exec(t);
  return m ? Number(m[1]) : BAD;
}

/** Decimal degrees, or degrees–minutes–seconds with a hemisphere letter. */
export function readCoordinate(v: unknown): Read<number> {
  if (typeof v === 'number') return Number.isFinite(v) ? v : BAD;
  const s = cellText(v);
  if (s === null) return null;
  const decimal = /^([-+]?\d{1,3}(?:[.,]\d+)?)\s*°?\s*([NSEW])?$/i.exec(s);
  if (decimal) {
    const n = Number(decimal[1]!.replace(',', '.'));
    return /[SW]/i.test(decimal[2] ?? '') ? -Math.abs(n) : n;
  }
  const dms = /^([-+]?\d{1,3}(?:\.\d+)?)\s*(?:°|º|d|deg|\s)\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:'|′|’|m|min|\s)\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*(?:"|″|”|''|s|sec)?\s*)?([NSEW])?$/i.exec(s);
  if (dms) {
    const deg = Number(dms[1]);
    const value = Math.abs(deg) + Number(dms[2] ?? 0) / 60 + Number(dms[3] ?? 0) / 3600;
    return deg < 0 || /[SW]/i.test(dms[4] ?? '') ? -value : value;
  }
  return BAD;
}

/** "14.5995, 120.9842" (or with DMS parts) – a latitude and longitude in one cell. */
export function readCoordinatePair(v: unknown): [number, number] | null {
  const s = cellText(v);
  if (s === null) return null;
  const parts = s.replace(/^\(|\)$/g, '').split(/\s*[,;]\s*|\s{2,}|\s+(?=[-+]?\d)/);
  if (parts.length !== 2) return null;
  const a = readCoordinate(parts[0]);
  const b = readCoordinate(parts[1]);
  return typeof a === 'number' && typeof b === 'number' ? [a, b] : null;
}

const TRUE_WORDS = new Set(['true', 'yes', 'y', '1', 'active', 'open', 'operational', 'operating', 'in service', 'on', 'x', 'oo']);
const FALSE_WORDS = new Set(['false', 'no', 'n', '0', 'inactive', 'closed', 'off', 'disused', 'abandoned', 'not operational', 'non operational', 'hindi']);
function readBoolean(v: unknown): Read<boolean> {
  if (typeof v === 'boolean') return v;
  const s = cellText(v);
  if (s === null) return null;
  const k = valueKey(s);
  return TRUE_WORDS.has(k) ? true : FALSE_WORDS.has(k) ? false : BAD;
}

const MONTH_INDEX = new Map<string, number>();
MONTH_NAMES.forEach((name, i) => {
  const lower = name.toLowerCase();
  MONTH_INDEX.set(lower, i + 1);
  MONTH_INDEX.set(lower.slice(0, 3), i + 1);
  if (lower.length > 4) MONTH_INDEX.set(lower.slice(0, 4), i + 1);
});
MONTH_INDEX.set('sept', 9);
const pad = (n: number) => String(n).padStart(2, '0');

function isoFrom(y: number, m: number, d: number): Read<string> {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return BAD;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : BAD;
}

/** A calendar date as YYYY-MM-DD: ISO, MM/DD/YYYY (DD/MM when the first part is over 12), month names, Excel days. */
export function readDate(v: unknown): Read<string> {
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 1 || v > 2_958_465) return BAD;
    // Excel's day numbers count from 30 December 1899.
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = cellText(v);
  if (s === null) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (m) return isoFrom(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
  if (m) {
    const a = +m[1]!;
    const b = +m[2]!;
    const y = m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!;
    return a > 12 ? isoFrom(y, b, a) : isoFrom(y, a, b);
  }
  m = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(s);
  if (m && MONTH_INDEX.has(m[1]!.toLowerCase())) return isoFrom(+m[3]!, MONTH_INDEX.get(m[1]!.toLowerCase())!, +m[2]!);
  m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})$/i.exec(s);
  if (m && MONTH_INDEX.has(m[2]!.toLowerCase())) return isoFrom(+m[3]!, MONTH_INDEX.get(m[2]!.toLowerCase())!, +m[1]!);
  if (/^\d{5}(?:\.\d+)?$/.test(s)) return readDate(Number(s));
  return BAD;
}

function monthOf(token: string): number | undefined {
  const t = token.trim().toLowerCase().replace(/\.$/, '');
  if (/^\d{1,2}$/.test(t)) {
    const n = Number(t);
    return n >= 1 && n <= 12 ? n : undefined;
  }
  return MONTH_INDEX.get(t) ?? MONTH_INDEX.get(t.slice(0, 3));
}

/** Months of the year from ranges and lists ("Dec–May", "November to April", "1,2,3"); "all year" is an empty list. */
export function readMonths(v: unknown): Read<number[]> {
  if (Array.isArray(v)) {
    const months = v.map((x) => monthOf(String(x)));
    return months.every((m) => m !== undefined) ? [...new Set(months)].sort((a, b) => a - b) : BAD;
  }
  const s = cellText(v);
  if (s === null) return null;
  if (/^(all|whole|any)\s*(year|time|season)?(\s*round)?$|^year[-\s]?round$/i.test(s)) return [];
  const out = new Set<number>();
  for (const part of s.split(/\s*(?:[,;/|&+]|\band\b)\s*/i).filter(Boolean)) {
    const range = /^(.+?)\s*(?:-|–|—|\bto\b|\buntil\b|\bthru\b|\bthrough\b)\s*(.+)$/i.exec(part);
    if (range) {
      const a = monthOf(range[1]!);
      const b = monthOf(range[2]!);
      if (a === undefined || b === undefined) return BAD;
      for (let m = a, n = 0; n < 12; m = (m % 12) + 1, n++) {
        out.add(m);
        if (m === b) break;
      }
    } else {
      const m = monthOf(part);
      if (m === undefined) return BAD;
      out.add(m);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** A web address; "www.example.ph" and "facebook.com/page" get https:// in front. */
export function readUrl(v: unknown): Read<string> {
  let s = cellText(v);
  if (s === null) return null;
  if (!/^https?:\/\//i.test(s) && /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i.test(s)) s = `https://${s}`;
  if (s.length > 500) return BAD;
  try {
    const url = new URL(s);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.') ? s : BAD;
  } catch {
    return BAD;
  }
}

/**
 * The usual name of a city or municipality: PSGC names such as "City of San Fernando (Capital)" become
 * "San Fernando City", "Municipality of Malay" becomes "Malay".
 */
export function municipalityName(raw: string): string {
  let s = singleLine(raw)
    .replace(/\s*\((?:capital|pob\.?|poblacion|not a province)\)\s*/gi, ' ')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
  s = s.replace(/^municipality of\s+/i, '');
  const city = /^city of\s+(.+)$/i.exec(s);
  // Manila is never called "Manila City".
  if (city) s = /\bcity$/i.test(city[1]!) || /^manila$/i.test(city[1]!) ? city[1]! : `${city[1]} City`;
  return s;
}

// ── Turning a row into a record ──────────────────────────────────────────────
export interface RowIssue {
  /** Row number in the file (1 = the first data row). */
  row: number;
  field: string;
  message: string;
  /** error: the row was not imported · warning: the value was left out, the row was imported. */
  level: 'error' | 'warning';
  value?: string;
}

export type MappedRow = Record<string, unknown>;
export type RowOutcome =
  | { kind: 'ok'; row: MappedRow; warnings: RowIssue[] }
  | { kind: 'rejected'; issues: RowIssue[] }
  | { kind: 'skipped' };

const shortValue = (v: unknown) => {
  const s = cellText(v) ?? '';
  return s.length > 80 ? `${s.slice(0, 77)}…` : s;
};

interface CompiledField {
  field: ImportField;
  read: (record: Record<string, unknown>) => unknown;
  values?: Map<string, string>;
  other: 'reject' | 'skip';
  match?: (raw: string) => string | undefined;
}

/**
 * Compiles a mapping into a fast function that turns one record of the file into a checked, normalised row
 * (or the reasons it cannot be imported). Built once per import – it runs for every row of very large files.
 */
export function compileMapping(dataset: ImportDataset, mapping: ImportMapping): (record: Record<string, unknown>, rowNo: number) => RowOutcome {
  const info = IMPORT_DATASET_INFO[dataset];
  const compiled: CompiledField[] = info.fields.map((field) => {
    const m = mapping.fields[field.key] ?? {};
    const cols = (m.columns ?? []).filter(Boolean);
    const fallback = m.value ?? null;
    const read =
      cols.length === 0
        ? () => fallback
        : cols.length === 1
          ? (r: Record<string, unknown>) => {
              const v = r[cols[0]!];
              return v === null || v === undefined || v === '' ? fallback : v;
            }
          : (r: Record<string, unknown>) => {
              for (const c of cols) {
                const v = r[c];
                if (v !== null && v !== undefined && v !== '') return v;
              }
              return fallback;
            };
    return {
      field,
      read,
      values: m.values ? new Map(Object.entries(m.values).map(([k, v]) => [k.trim(), v])) : undefined,
      other: m.other ?? 'reject',
      match: field.type === 'enum' || field.type === 'enumList' ? optionMatcher(field) : undefined,
    };
  });
  const filters = mapping.filters.map((f) => ({ ...f, set: new Set((f.values ?? []).map((v) => v.trim().toLowerCase())) }));
  const latLngShared =
    (mapping.fields.latitude?.columns?.[0] ?? null) !== null && mapping.fields.latitude?.columns?.[0] === mapping.fields.longitude?.columns?.[0];

  return (record, rowNo) => {
    for (const f of filters) {
      const raw = cellText(record[f.column]);
      if (f.op === 'not_empty' ? raw === null : f.op === 'in' ? raw === null || !f.set.has(raw.toLowerCase()) : raw !== null && f.set.has(raw.toLowerCase()))
        return { kind: 'skipped' };
    }
    const row: MappedRow = {};
    const issues: RowIssue[] = [];
    const warnings: RowIssue[] = [];
    const problem = (c: CompiledField, message: string, value: unknown) => {
      const issue: RowIssue = { row: rowNo, field: c.field.label, message, level: c.field.required ? 'error' : 'warning', value: shortValue(value) };
      (c.field.required ? issues : warnings).push(issue);
    };

    for (const c of compiled) {
      const { field } = c;
      const raw = c.read(record);
      let value: unknown = null;
      switch (field.type) {
        case 'text':
        case 'longtext': {
          const s = cellText(raw);
          if (s === null) break;
          const t = field.type === 'text' ? singleLine(s) : longText(s);
          if (field.min && t.length < field.min) problem(c, `is shorter than ${field.min} characters`, raw);
          else if (field.max && t.length > field.max) {
            // Long descriptions and summaries are shortened at a word; a name or code that is too long is a mistake.
            if (field.type === 'longtext' || field.clip) value = clip(t, field.max);
            else problem(c, `is longer than ${field.max} characters`, raw);
          } else value = t;
          break;
        }
        case 'municipality': {
          const s = cellText(raw);
          if (s !== null) value = clip(municipalityName(s), field.max ?? 80);
          break;
        }
        case 'number':
        case 'integer': {
          const n = readNumber(raw, field.key === 'entranceFee');
          if (n === BAD) problem(c, 'is not a number', raw);
          else if (n !== null) {
            const v = field.type === 'integer' ? Math.round(n) : n;
            if ((field.min !== undefined && v < field.min) || (field.max !== undefined && v > field.max)) problem(c, `must be between ${field.min} and ${field.max}`, raw);
            else value = v;
          }
          break;
        }
        case 'boolean': {
          const b = readBoolean(raw);
          if (b === BAD) problem(c, 'is not yes or no', raw);
          else value = b;
          break;
        }
        case 'date': {
          const d = readDate(raw);
          if (d === BAD) problem(c, 'is not a date', raw);
          else value = d;
          break;
        }
        case 'months': {
          const m = readMonths(raw);
          if (m === BAD) problem(c, 'is not a list of months', raw);
          else value = m;
          break;
        }
        case 'url': {
          const u = readUrl(raw);
          if (u === BAD) problem(c, 'is not a web address', raw);
          else value = u;
          break;
        }
        case 'province': {
          const s = cellText(raw);
          if (s !== null) {
            const p = provinceFromBoundary(s);
            if (p) value = p;
            else warnings.push({ row: rowNo, field: field.label, message: 'is not a province – found from the location instead', level: 'warning', value: shortValue(raw) });
          }
          break;
        }
        case 'latitude':
        case 'longitude': {
          if (latLngShared) {
            const pair = readCoordinatePair(raw);
            if (pair) value = field.type === 'latitude' ? pair[0] : pair[1];
            else if (cellText(raw) !== null) problem(c, 'is not a pair of coordinates', raw);
          } else {
            const n = readCoordinate(raw);
            if (n === BAD) problem(c, 'is not a coordinate', raw);
            else value = n;
          }
          break;
        }
        case 'enum': {
          const s = cellText(raw);
          // "Skip other values" also skips rows without a value: the import is limited to the listed options.
          if (s === null && c.other === 'skip') return { kind: 'skipped' };
          if (s !== null) {
            const mapped = c.values?.get(s);
            if (mapped === '') return { kind: 'skipped' };
            const option = mapped && field.options?.includes(mapped) ? mapped : c.match!(s);
            if (option) value = option;
            else if (c.other === 'skip') return { kind: 'skipped' };
            else problem(c, `“${shortValue(s)}” is not one of the options`, raw);
          }
          break;
        }
        case 'enumList': {
          const s = Array.isArray(raw) ? raw.map(String).join(',') : cellText(raw);
          if (s !== null) {
            const found = new Set<string>();
            for (const part of s.split(/\s*[,;|]\s*/)) {
              if (!part) continue;
              const direct = c.values?.get(part) ?? c.match!(part);
              if (direct) {
                found.add(direct);
                continue;
              }
              for (const sub of part.split(/\s*(?:&|\/|\band\b)\s*/i)) {
                const option = sub ? c.match!(sub) : undefined;
                if (option) found.add(option);
              }
            }
            value = [...found];
          }
          break;
        }
      }
      row[field.key] = value;
    }

    // Coordinates written the wrong way round are common in spreadsheets – swap them back.
    const lat = row.latitude as number | null;
    const lng = row.longitude as number | null;
    if (lat !== null && lng !== null) {
      const latOk = lat >= PH_BOUNDS.minLat && lat <= PH_BOUNDS.maxLat;
      const lngOk = lng >= PH_BOUNDS.minLng && lng <= PH_BOUNDS.maxLng;
      if (!latOk && !lngOk && lng >= PH_BOUNDS.minLat && lng <= PH_BOUNDS.maxLat && lat >= PH_BOUNDS.minLng && lat <= PH_BOUNDS.maxLng) {
        row.latitude = lng;
        row.longitude = lat;
        warnings.push({ row: rowNo, field: 'Latitude', message: 'latitude and longitude were swapped – corrected', level: 'warning' });
      } else if (!latOk || !lngOk) {
        issues.push({ row: rowNo, field: 'Location', message: 'is outside the Philippines', level: 'error', value: `${lat}, ${lng}` });
      }
    }

    // Dataset rules beyond single fields.
    if (dataset === 'events') {
      if (row.startsOn && !row.endsOn) row.endsOn = row.startsOn;
      if (row.startsOn && row.endsOn) {
        const days = (Date.parse(row.endsOn as string) - Date.parse(row.startsOn as string)) / 86_400_000;
        if (days < 0) issues.push({ row: rowNo, field: 'Ends on', message: 'is before the start date', level: 'error', value: row.endsOn as string });
        else if (days > 120) issues.push({ row: rowNo, field: 'Ends on', message: 'is more than 120 days after the start', level: 'error', value: row.endsOn as string });
      }
    }
    if (dataset === 'facilities' && typeof row.code === 'string') {
      const code = row.code.toUpperCase();
      if (/^[A-Z0-9-]{1,10}$/.test(code)) row.code = code;
      else {
        row.code = null;
        warnings.push({ row: rowNo, field: 'Code (IATA)', message: 'may only use letters, digits and dashes – left out', level: 'warning', value: code });
      }
    }

    for (const c of compiled) {
      if (c.field.required && (row[c.field.key] === null || row[c.field.key] === undefined) && !issues.some((i) => i.field === c.field.label))
        issues.push({ row: rowNo, field: c.field.label, message: 'is missing', level: 'error' });
    }
    if (issues.length) return { kind: 'rejected', issues: [...issues, ...warnings] };
    return { kind: 'ok', row, warnings };
  };
}

// ── What the API accepts (checked again on the server) ───────────────────────
const isWebLink = (value: string) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.');
  } catch {
    return false;
  }
};

function fieldSchema(field: ImportField): z.ZodType {
  const len = (s: z.ZodString) => {
    let out = s;
    if (field.min) out = out.min(field.min);
    if (field.max) out = out.max(field.max);
    return out;
  };
  let schema: z.ZodType;
  switch (field.type) {
    case 'text':
    case 'longtext':
    case 'municipality':
      schema = len(z.string());
      break;
    case 'number':
      schema = z.number().min(field.min ?? -1e12).max(field.max ?? 1e12);
      break;
    case 'integer':
      schema = z.number().int().min(field.min ?? -1e9).max(field.max ?? 1e9);
      break;
    case 'boolean':
      schema = z.boolean();
      break;
    case 'date':
      schema = z.iso.date();
      break;
    case 'enum':
      schema = z.enum(field.options as [string, ...string[]]);
      break;
    case 'enumList':
      schema = z.array(z.enum(field.options as [string, ...string[]])).max(field.options!.length);
      break;
    case 'months':
      schema = z.array(z.number().int().min(1).max(12)).max(12);
      break;
    case 'url':
      schema = z.string().max(500).refine(isWebLink, 'Not a web address');
      break;
    case 'province':
      schema = z.string().refine((p) => p in PROVINCE_REGION, 'Not a province');
      break;
    case 'latitude':
      schema = z.number().min(PH_BOUNDS.minLat).max(PH_BOUNDS.maxLat);
      break;
    case 'longitude':
      schema = z.number().min(PH_BOUNDS.minLng).max(PH_BOUNDS.maxLng);
      break;
  }
  return field.required ? schema : schema.nullable().optional();
}

const rowSchemas = new Map<ImportDataset, z.ZodType<MappedRow>>();
/** The schema of a normalised row of a dataset – what the API stages. */
export function importRowSchema(dataset: ImportDataset): z.ZodType<MappedRow> {
  let schema = rowSchemas.get(dataset);
  if (!schema) {
    const shape: Record<string, z.ZodType> = {};
    for (const f of IMPORT_DATASET_INFO[dataset].fields) shape[f.key] = fieldSchema(f);
    let obj: z.ZodType<MappedRow> = z.object(shape);
    if (dataset === 'events')
      obj = obj.refine((r) => !r.endsOn || (r.endsOn as string) >= (r.startsOn as string), { message: 'Ends before it starts', path: ['endsOn'] });
    schema = obj;
    rowSchemas.set(dataset, schema);
  }
  return schema;
}

// ── Options and the API's request bodies ─────────────────────────────────────
export const importOptionsSchema = z.object({
  /** What to do with rows that match a record already in the database. */
  onDuplicate: z.enum(['update', 'skip']).default('update'),
  /** Destinations and events: publish what is imported (administrators only) or keep it as drafts. */
  publish: z.boolean().default(false),
  /** Stored as the source of each record, with its id there. */
  source: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9._-]{0,39}$/, 'Use letters, digits, dots and dashes')
    .default('file'),
  /** Download photos given by address (destinations). */
  fetchPhotos: z.boolean().default(true),
});
export type ImportOptions = z.output<typeof importOptionsSchema>;
export type ImportOptionsInput = z.input<typeof importOptionsSchema>;

export const importCreateSchema = z.object({
  dataset: z.enum(IMPORT_DATASETS),
  fileName: z.string().trim().min(1).max(200),
  fileBytes: z.number().int().min(0).max(50 * 1024 ** 3),
  format: z.enum(IMPORT_FORMATS),
  mapping: importMappingSchema,
  options: importOptionsSchema,
});
export type ImportCreateInput = z.input<typeof importCreateSchema>;

const issueSchema = z.object({
  row: z.number().int().min(0),
  field: z.string().max(80),
  message: z.string().max(300),
  level: z.enum(['error', 'warning']),
  value: z.string().max(200).optional(),
});
/** One batch of rows: [row number, normalised row] pairs plus what the reader skipped or rejected since the last batch. */
export const importBatchSchema = z.object({
  rows: z.array(z.tuple([z.number().int().min(1), z.record(z.string(), z.unknown())])).max(IMPORT_BATCH_ROWS),
  read: z.number().int().min(0).default(0),
  filtered: z.number().int().min(0).default(0),
  rejected: z.number().int().min(0).default(0),
  issues: z.array(issueSchema).max(IMPORT_MAX_ISSUES).default([]),
});
export type ImportBatch = z.input<typeof importBatchSchema>;

export const importFinishSchema = z.object({ readMs: z.number().int().min(0).max(86_400_000).default(0) });
