import { closeRing, formatArea, formatDistance, formatLatLng, pathLengthM, ringAreaM2, type LngLat, type Ring } from '@shared/geo';
import L from '@/components/map/leaflet';

/** polygon / circle: analyse an area · measure: distances · reach: what can be reached from a starting point. */
export type DrawMode = 'polygon' | 'circle' | 'measure' | 'reach';

export interface DrawState {
  mode: DrawMode;
  points: LngLat[];
  center: LngLat | null;
  finished: boolean;
  /** Human-readable progress line ("4 corners · 12.3 km²"). */
  summary: string;
}

export const DRAW_HINTS: Record<DrawMode, string> = {
  polygon: 'Click the map to add corners; click the first corner to close the shape.',
  circle: 'Click the map to place the centre, then adjust the radius.',
  measure: 'Click the map to start measuring.',
  reach: 'Click the map where the trip starts – a hotel, a port or your home.',
};

const ACCENT = '#c2410c';
const vertexIcon = L.divIcon({ className: '', html: '<div class="draw-vertex"></div>', iconSize: [12, 12], iconAnchor: [6, 6] });

/**
 * Imperative drawing on a Leaflet map: polygons (click to add corners, click the first corner or "Finish" to close),
 * circles (click the centre, radius set in the panel), a distance/area measuring tool and a starting point for the
 * reachability tool.
 */
export class DrawController {
  private layer: L.LayerGroup;
  private state: DrawState;
  private radiusM = 0;

  constructor(
    private readonly map: L.Map,
    mode: DrawMode,
    private readonly onChange: (s: DrawState) => void,
  ) {
    this.layer = L.layerGroup().addTo(map);
    this.state = { mode, points: [], center: null, finished: false, summary: DRAW_HINTS[mode] };
    map.on('click', this.handleClick);
    map.doubleClickZoom.disable();
    map.getContainer().style.cursor = 'crosshair';
  }

  private handleClick = (e: L.LeafletMouseEvent) => {
    const { mode } = this.state;
    if (this.state.finished && mode !== 'circle' && mode !== 'reach') return;
    const p: LngLat = [Math.round(e.latlng.lng * 1e6) / 1e6, Math.round(e.latlng.lat * 1e6) / 1e6];
    if (mode === 'circle' || mode === 'reach') {
      this.state = { ...this.state, center: p, finished: true };
    } else {
      const first = this.state.points[0];
      if (mode === 'polygon' && first && this.state.points.length >= 3) {
        const firstPx = this.map.latLngToContainerPoint([first[1], first[0]]);
        if (firstPx.distanceTo(e.containerPoint) < 14) {
          this.finish();
          return;
        }
      }
      this.state = { ...this.state, points: [...this.state.points, p] };
    }
    this.render();
  };

  /** Circle radius (circle tool) or the radius searched around the starting point (reach tool). */
  setRadius(m: number): void {
    this.radiusM = m;
    this.render();
  }

  undo(): void {
    if (this.state.finished && this.state.mode === 'polygon') this.state = { ...this.state, finished: false };
    this.state = { ...this.state, points: this.state.points.slice(0, -1) };
    this.render();
  }

  finish(): void {
    if (this.state.mode === 'polygon' && this.state.points.length < 3) return;
    this.state = { ...this.state, finished: true };
    this.render();
  }

  ring(): Ring | null {
    return this.state.mode === 'polygon' && this.state.points.length >= 3 ? closeRing(this.state.points) : null;
  }

  circle(): { center: LngLat; radiusM: number } | null {
    return this.state.center ? { center: this.state.center, radiusM: this.radiusM } : null;
  }

  private describe(): string {
    const { mode, points, center } = this.state;
    if (mode === 'reach') return center ? `Starting point ${formatLatLng(center[1], center[0], 4)}` : DRAW_HINTS.reach;
    if (mode === 'circle') return center ? `Radius ${formatDistance(this.radiusM)} · ${formatArea(Math.PI * this.radiusM ** 2)}` : DRAW_HINTS.circle;
    if (points.length === 0) return DRAW_HINTS[mode];
    const length = pathLengthM(points);
    if (mode === 'measure') {
      return points.length >= 3 ? `${formatDistance(length)} · encloses ${formatArea(ringAreaM2(closeRing(points)))}` : formatDistance(length);
    }
    return points.length >= 3 ? `${points.length} corners · ${formatArea(ringAreaM2(closeRing(points)))}` : `${points.length} corner${points.length === 1 ? '' : 's'}`;
  }

  private render(): void {
    this.layer.clearLayers();
    const { mode, points, center, finished } = this.state;
    const latlngs = points.map(([lng, lat]) => L.latLng(lat, lng));
    if ((mode === 'circle' || mode === 'reach') && center) {
      if (this.radiusM > 0) {
        L.circle([center[1], center[0]], {
          radius: this.radiusM,
          color: ACCENT,
          weight: 2,
          fillOpacity: mode === 'reach' ? 0.05 : 0.1,
          dashArray: mode === 'reach' ? '6 6' : undefined,
          interactive: false,
        }).addTo(this.layer);
      }
      L.marker([center[1], center[0]], { icon: vertexIcon, interactive: false, keyboard: false }).addTo(this.layer);
    } else if (latlngs.length) {
      if (mode === 'polygon' && (finished || latlngs.length >= 3)) {
        L.polygon(latlngs, { color: ACCENT, weight: 2, fillOpacity: finished ? 0.12 : 0.06, dashArray: finished ? undefined : '6 6' }).addTo(this.layer);
      } else {
        L.polyline(latlngs, { color: ACCENT, weight: 2.5 }).addTo(this.layer);
      }
      latlngs.forEach((ll, i) => {
        const closing = mode === 'polygon' && i === 0 && !finished;
        const m = L.marker(ll, { icon: vertexIcon, interactive: closing, keyboard: false }).addTo(this.layer);
        if (closing) {
          m.on('click', (ev) => {
            L.DomEvent.stopPropagation(ev);
            this.finish();
          });
        }
      });
    }
    this.state = { ...this.state, summary: this.describe() };
    this.onChange(this.state);
  }

  destroy(): void {
    this.map.off('click', this.handleClick);
    this.map.doubleClickZoom.enable();
    this.map.getContainer().style.cursor = '';
    this.layer.remove();
  }
}
