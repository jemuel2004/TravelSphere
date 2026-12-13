import L from './leaflet';

/** A small thing on the map – a facility, a hotel, a restaurant, an ATM. */
export interface MapPin {
  id: number;
  lat: number;
  lng: number;
  /** Colour of the dot (a CSS colour or var(--…)). */
  color: string;
  /** Hover label, shown as text. */
  label: string;
  /** The symbol shown instead of the dot when zoomed in. */
  icon?: L.DivIcon;
}

const resolved = new Map<string, string>();

/** Canvas needs real colours: var(--x) is looked up once per theme change (see resetPinColors). */
function canvasColor(color: string): string {
  const m = /^var\((--[\w-]+)\)$/.exec(color.trim());
  if (!m) return color;
  let value = resolved.get(m[1]!);
  if (!value) {
    value = getComputedStyle(document.documentElement).getPropertyValue(m[1]!).trim() || '#64748b';
    resolved.set(m[1]!, value);
  }
  return value;
}

/** After switching between light and dark mode. */
export const resetPinColors = () => resolved.clear();

/**
 * Thousands of pins drawn on one canvas as dots, which become symbols in the part of the map in view once zoomed in
 * to street level. Hovering shows the name; a click hands the pin back.
 */
export class PinLayer {
  private readonly dots = L.layerGroup();
  private readonly icons = L.layerGroup();
  private readonly renderer = L.canvas({ padding: 0.3, tolerance: 6 });
  private pins: MapPin[] = [];

  constructor(
    private readonly map: L.Map,
    private readonly options: { iconZoom?: number; maxIcons?: number; radius?: number; onClick?: (pin: MapPin) => void } = {},
  ) {
    this.dots.addTo(map);
    this.icons.addTo(map);
    map.on('moveend', this.refreshIcons);
  }

  set(pins: MapPin[]): void {
    this.pins = pins;
    this.dots.clearLayers();
    const radius = this.options.radius ?? 4;
    for (const pin of pins) {
      const dot = L.circleMarker([pin.lat, pin.lng], {
        renderer: this.renderer,
        radius,
        weight: 1.25,
        color: '#ffffff',
        fillColor: canvasColor(pin.color),
        fillOpacity: 0.95,
        bubblingMouseEvents: false,
      });
      dot.bindTooltip(textLabel(pin.label), { direction: 'top', offset: [0, -4] });
      if (this.options.onClick) dot.on('click', () => this.options.onClick!(pin));
      dot.addTo(this.dots);
    }
    this.refreshIcons();
  }

  private refreshIcons = (): void => {
    this.icons.clearLayers();
    if (this.map.getZoom() < (this.options.iconZoom ?? 14)) return;
    const bounds = this.map.getBounds().pad(0.15);
    const max = this.options.maxIcons ?? 400;
    let shown = 0;
    for (const pin of this.pins) {
      if (!pin.icon || !bounds.contains([pin.lat, pin.lng])) continue;
      const marker = L.marker([pin.lat, pin.lng], { icon: pin.icon, keyboard: false, alt: pin.label, zIndexOffset: -100 });
      marker.bindTooltip(textLabel(pin.label), { direction: 'top', offset: [0, -11] });
      if (this.options.onClick) marker.on('click', () => this.options.onClick!(pin));
      marker.addTo(this.icons);
      if (++shown >= max) break;
    }
  };

  remove(): void {
    this.map.off('moveend', this.refreshIcons);
    this.dots.remove();
    this.icons.remove();
  }
}

/** Names come from open data and staff: shown as text, never as HTML. */
export function textLabel(text: string): HTMLElement {
  const span = document.createElement('span');
  span.textContent = text;
  return span;
}

/** Counts of places on a grid, for views that hold too many to show one by one. Tapping one zooms in. */
export class CountLayer {
  private readonly group = L.layerGroup();

  constructor(
    private readonly map: L.Map,
    private readonly noun: string,
  ) {
    this.group.addTo(map);
  }

  set(cells: [number, number, number][], color: string): void {
    this.group.clearLayers();
    for (const [lat, lng, n] of cells) {
      const size = n < 10 ? 26 : n < 100 ? 32 : n < 1000 ? 38 : 44;
      const label = n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n);
      const icon = L.divIcon({
        className: '',
        html: `<span class="place-count" style="--pin:${color};width:${size}px;height:${size}px">${label}</span>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
      L.marker([lat, lng], { icon, keyboard: false, title: `${n.toLocaleString()} ${this.noun} – tap to zoom in` })
        .on('click', () => this.map.setView([lat, lng], Math.min(this.map.getZoom() + 2, 18)))
        .addTo(this.group);
    }
  }

  remove(): void {
    this.group.remove();
  }
}
