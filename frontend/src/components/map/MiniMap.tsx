import { useEffect } from 'react';
import { cn } from '@/components/ui/cn';
import L, { pickIcon } from './leaflet';
import { useLeafletMap } from './useLeafletMap';

/** Small, non-interactive locator map for detail pages: one pin. */
export function MiniMap({ lat, lng, zoom = 15, className }: { lat: number; lng: number; zoom?: number; className?: string }) {
  const { ref, map } = useLeafletMap({ center: [lat, lng], zoom, interactive: false, zoomControl: false });
  useEffect(() => {
    if (!map) return;
    const marker = L.marker([lat, lng], { icon: pickIcon, keyboard: false, interactive: false }).addTo(map);
    map.setView([lat, lng], zoom);
    return () => {
      marker.remove();
    };
  }, [map, lat, lng, zoom]);
  return <div ref={ref} className={cn('z-0 h-56 w-full overflow-hidden rounded-lg border border-line', className)} role="img" aria-label="Location map" />;
}
