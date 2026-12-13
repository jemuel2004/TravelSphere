import { useCallback, useEffect, useRef, useState } from 'react';
import L, { createBasemap, PH_MAX_BOUNDS, PH_VIEW, type BasemapId } from './leaflet';

interface Options {
  center?: L.LatLngExpression;
  zoom?: number;
  interactive?: boolean;
  zoomControl?: boolean;
  scale?: boolean;
}

/**
 * Creates a Leaflet map on a container (callback ref). Returns the ref, the map instance once ready,
 * and keeps the basemap in sync with the chosen style and the colour theme.
 */
export function useLeafletMap(options: Options = {}, basemap: BasemapId = 'auto') {
  const [map, setMap] = useState<L.Map | null>(null);
  const opts = useRef(options);
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el) return undefined;
    const o = opts.current;
    const interactive = o.interactive ?? true;
    const m = L.map(el, {
      center: o.center ?? PH_VIEW.center,
      zoom: o.zoom ?? PH_VIEW.zoom,
      zoomControl: false,
      attributionControl: true,
      maxBounds: PH_MAX_BOUNDS,
      maxBoundsViscosity: 0.8,
      minZoom: 5,
      dragging: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      touchZoom: interactive,
      boxZoom: interactive,
      keyboard: interactive,
      preferCanvas: true,
    });
    m.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    if (o.zoomControl ?? interactive) L.control.zoom({ position: 'bottomright' }).addTo(m);
    if (o.scale) L.control.scale({ position: 'bottomleft', imperial: false }).addTo(m);
    setMap(m);
    // Containers inside flex layouts may resize after mount.
    const ro = new ResizeObserver(() => m.invalidateSize({ pan: false }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      m.remove();
      setMap(null);
    };
  }, []);

  // Dark mode is applied to the tiles with CSS (see .basemap-osm), so switching theme needs no reload.
  useEffect(() => {
    if (!map) return;
    const layer = createBasemap(basemap).addTo(map);
    layer.bringToBack();
    return () => {
      layer.remove();
    };
  }, [map, basemap]);

  return { ref, map };
}
