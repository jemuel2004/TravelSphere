// Order matters: './leaflet' installs the global `L` that the cluster plugin extends.
import L from './leaflet';
import 'leaflet.markercluster';
import { ACCESS_GRADES, DESTINATION_CATEGORIES, placeGroupOf, type FacilityKind, type PlaceKind } from '@shared/constants';
import { POINT_FLAGS, type MapPoint } from '@shared/types';
import { gradeColor, gradeInk, themeColor } from '@/lib/destinations';
import { GLYPHS } from './glyphs';

/** What the destination markers are coloured by: their theme (coast, nature …) or their accessibility grade. */
export type MarkerColoring = 'theme' | 'grade';

interface DestinationMarkerOptions extends L.MarkerOptions {
  destinationId: number;
  category: number;
  grade: number;
  flags: number;
}

/** Groups with up to this many destinations list them in the side panel when tapped; bigger groups zoom in. */
export const CLUSTER_LIST_MAX = 25;

const iconCache = new Map<string, L.DivIcon>();

/**
 * A destination on the map: a map pin (a drop pointing at the place) in the colour of its theme (with the category
 * symbol inside) or of its grade (with the grade letter inside). Small flags mark saved places (heart) and places with
 * features for persons with disability; a dashed ring marks a grade that is provisional (not yet confirmed on site)
 * and a faded, dotted pin one that is not published.
 */
function destinationIcon(category: number, grade: number, flags: number, coloring: MarkerColoring, selected: boolean): L.DivIcon {
  const key = `${category}:${grade}:${flags}:${coloring}:${selected ? 1 : 0}`;
  let icon = iconCache.get(key);
  if (!icon) {
    const cat = DESTINATION_CATEGORIES[category] ?? 'viewpoint';
    const g = ACCESS_GRADES[grade];
    const color = coloring === 'grade' ? gradeColor(g) : themeColor(cat);
    const ink = coloring === 'grade' ? gradeInk(g) : '#fff';
    // By grade, the pin carries its letter ("?" when not graded) instead of the category symbol.
    const inner = coloring === 'grade' ? `<span class="dest-grade">${g ?? '?'}</span>` : GLYPHS[cat];
    const cls = ['dest-marker'];
    if (coloring === 'grade' && flags & POINT_FLAGS.provisional) cls.push('is-provisional');
    if (flags & POINT_FLAGS.unpublished) cls.push('is-unpublished');
    const favorite = flags & POINT_FLAGS.favorite ? `<span class="dest-flag is-favorite">${GLYPHS.heart}</span>` : '';
    const pwd = flags & POINT_FLAGS.pwd ? `<span class="dest-flag is-pwd">${GLYPHS.accessibility}</span>` : '';
    icon = L.divIcon({
      className: `dest-pin${selected ? ' is-selected' : ''}`,
      html: `<span class="${cls.join(' ')}" style="--pin:${color};--pin-ink:${ink}"><span class="dest-drop"></span><span class="dest-glyph">${inner}</span>${favorite}${pwd}</span>`,
      // The point of the drop is on the place.
      iconSize: [30, 38],
      iconAnchor: [15, 36],
    });
    iconCache.set(key, icon);
  }
  return icon;
}

function clusterIcon(cluster: L.MarkerCluster): L.DivIcon {
  const count = cluster.getChildCount();
  const size = count < 10 ? 36 : count < 50 ? 42 : count < 200 ? 48 : 54;
  const label = count >= 1000 ? `${Math.round(count / 100) / 10}k` : String(count);
  return L.divIcon({
    className: '',
    html: `<div class="dest-cluster" style="width:${size}px;height:${size}px" title="${count} destinations – tap to see them">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

const facilityIcons = new Map<FacilityKind, L.DivIcon>();

/** Facilities (airports, ports, terminals, hospitals …): small rounded squares, never mistaken for destinations. */
export function facilityIcon(kind: FacilityKind): L.DivIcon {
  let icon = facilityIcons.get(kind);
  if (!icon) {
    icon = L.divIcon({ className: '', html: `<span class="facility-pin" data-kind="${kind}">${GLYPHS[kind]}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
    facilityIcons.set(kind, icon);
  }
  return icon;
}

const placeIcons = new Map<PlaceKind, L.DivIcon>();

/** Places to stay, eat and get cash: small round symbols in the colour of their group. */
export function placeIcon(kind: PlaceKind): L.DivIcon {
  let icon = placeIcons.get(kind);
  if (!icon) {
    icon = L.divIcon({ className: '', html: `<span class="place-pin" data-group="${placeGroupOf(kind)}">${GLYPHS[kind]}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
    placeIcons.set(kind, icon);
  }
  return icon;
}

/** A numbered stop of a trip (square for a facility such as an airport). */
export function tripStopIcon(n: number, facility = false): L.DivIcon {
  return L.divIcon({ className: '', html: `<span class="trip-stop${facility ? ' is-facility' : ''}">${n}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] });
}

/** Room taken by the side panel (right, desktop) or the bottom sheet (phones), so markers are not hidden behind it. */
export function panelPadding(map: L.Map): { paddingTopLeft: L.PointTuple; paddingBottomRight: L.PointTuple } {
  const phone = window.matchMedia('(max-width: 639px)').matches;
  return phone
    ? { paddingTopLeft: [48, 88], paddingBottomRight: [48, Math.round(map.getSize().y * 0.62) + 24] }
    : { paddingTopLeft: [80, 80], paddingBottomRight: [470, 80] };
}

/**
 * Clustered destination markers with a selection highlight. Tapping a group zooms to its destinations – or spreads
 * them out when they are (almost) on the same spot – and small groups also hand them to `onCluster` to be listed.
 */
export class DestinationLayer {
  readonly group: L.MarkerClusterGroup;
  private markers = new Map<number, L.Marker>();
  private selected: number | null = null;
  private coloring: MarkerColoring = 'theme';

  constructor(
    private readonly map: L.Map,
    private readonly handlers: { onSelect: (id: number) => void; onCluster?: (ids: number[]) => void },
  ) {
    this.group = L.markerClusterGroup({
      chunkedLoading: true,
      showCoverageOnHover: false,
      // Taps on groups are handled in openCluster().
      zoomToBoundsOnClick: false,
      spiderfyOnMaxZoom: false,
      maxClusterRadius: (zoom) => (zoom >= 15 ? 30 : zoom >= 10 ? 45 : 60),
      spiderfyDistanceMultiplier: 1.8,
      spiderLegPolylineOptions: { weight: 2, color: '#c2410c', opacity: 0.6, dashArray: '3 5' },
      iconCreateFunction: clusterIcon,
    });
    this.group.on('clusterclick', (e) => this.openCluster((e as unknown as { layer: L.MarkerCluster }).layer));
  }

  private openCluster(cluster: L.MarkerCluster): void {
    const markers = cluster.getAllChildMarkers();
    const listed = markers.length <= CLUSTER_LIST_MAX;
    if (listed) this.handlers.onCluster?.(markers.map((m) => (m.options as DestinationMarkerOptions).destinationId));
    const bounds = cluster.getBounds();
    const sameSpot = bounds.getNorthEast().distanceTo(bounds.getSouthWest()) < 30; // metres
    if (sameSpot || this.map.getZoom() >= Math.min(18, this.map.getMaxZoom())) {
      if (listed) this.map.panInside(cluster.getLatLng(), panelPadding(this.map));
      window.setTimeout(() => cluster.spiderfy(), listed ? 300 : 0);
      return;
    }
    // After zooming in, destinations that are still too close together are spread out right away.
    this.map.once('moveend', () =>
      window.setTimeout(() => {
        const first = markers[0];
        const parent: unknown = first ? this.group.getVisibleParent(first) : null;
        if (parent instanceof L.MarkerCluster && parent.getChildCount() <= CLUSTER_LIST_MAX) parent.spiderfy();
      }, 350),
    );
    this.map.flyToBounds(bounds, { ...(listed ? panelPadding(this.map) : { padding: [72, 72] }), maxZoom: Math.min(17, this.map.getMaxZoom()), duration: 0.6 });
  }

  /** Shows these destinations, coloured by theme or by accessibility grade. */
  setPoints(points: MapPoint[], coloring: MarkerColoring): void {
    this.coloring = coloring;
    this.group.clearLayers();
    this.markers.clear();
    const list: L.Marker[] = [];
    for (const [id, lat, lng, category, grade, flags] of points) {
      const marker = L.marker([lat, lng], {
        icon: destinationIcon(category, grade, flags, coloring, id === this.selected),
        keyboard: false,
        zIndexOffset: id === this.selected ? 1000 : 0,
        destinationId: id,
        category,
        grade,
        flags,
      } as DestinationMarkerOptions);
      marker.on('click', () => this.handlers.onSelect(id));
      this.markers.set(id, marker);
      list.push(marker);
    }
    this.group.addLayers(list);
  }

  private refresh(id: number | null, selected: boolean): void {
    const marker = id !== null ? this.markers.get(id) : undefined;
    if (!marker) return;
    const o = marker.options as DestinationMarkerOptions;
    marker.setIcon(destinationIcon(o.category, o.grade, o.flags, this.coloring, selected));
    marker.setZIndexOffset(selected ? 1000 : 0);
  }

  select(id: number | null): void {
    this.refresh(this.selected, false);
    this.selected = id;
    this.refresh(id, true);
  }

  /** Shows one destination: zooms in or spreads its group out if needed, and keeps it clear of the side panel. */
  focus(id: number): void {
    const marker = this.markers.get(id);
    if (marker) this.group.zoomToShowLayer(marker, () => this.map.panInside(marker.getLatLng(), panelPadding(this.map)));
  }

  has(id: number): boolean {
    return this.markers.has(id);
  }
}
