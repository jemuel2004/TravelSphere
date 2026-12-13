import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// leaflet.markercluster extends the global `L`; expose it before the plugin module evaluates.
(window as unknown as { L: typeof L }).L = L;

export default L;

export type BasemapId = 'auto' | 'satellite' | 'terrain';
export const isBasemapId = (v: unknown): v is BasemapId => v === 'auto' || v === 'satellite' || v === 'terrain';

interface BasemapDef {
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
  maxNativeZoom: number;
  subdomains?: string;
  /** CSS class on the tile pane (themes the map for dark mode). */
  className: string;
}

const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

// All providers below work without an API key and send CORS headers (needed for offline tile caching).
export const BASEMAPS: Record<BasemapId, BasemapDef> = {
  auto: {
    label: 'Map',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: OSM,
    maxZoom: 20,
    maxNativeZoom: 19,
    className: 'basemap-osm',
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics &amp; the GIS User Community',
    maxZoom: 20,
    maxNativeZoom: 19,
    className: 'basemap-imagery',
  },
  terrain: {
    label: 'Terrain',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: `${OSM}, SRTM &middot; style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`,
    maxZoom: 17,
    maxNativeZoom: 17,
    subdomains: 'abc',
    className: 'basemap-imagery',
  },
};

export function createBasemap(id: BasemapId): L.TileLayer {
  const def = BASEMAPS[id];
  return L.tileLayer(def.url, {
    attribution: def.attribution,
    maxZoom: def.maxZoom,
    maxNativeZoom: def.maxNativeZoom,
    subdomains: def.subdomains ?? 'abc',
    crossOrigin: 'anonymous',
    detectRetina: false,
    className: def.className,
  });
}

/** Philippine extent used for initial views and bounds. */
export const PH_VIEW = { center: [12.3, 122.6] as L.LatLngTuple, zoom: 6 };
export const PH_MAX_BOUNDS = L.latLngBounds([2.5, 112.5], [22.5, 129]);

export const pickIcon = L.divIcon({ className: 'pick-pin-wrapper', html: '<div class="pick-pin"></div>', iconSize: [28, 28], iconAnchor: [14, 34] });
export const userLocationIcon = L.divIcon({ className: '', html: '<div class="user-location"></div>', iconSize: [16, 16], iconAnchor: [8, 8] });
