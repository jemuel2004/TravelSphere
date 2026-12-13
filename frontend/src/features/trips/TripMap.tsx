import { useEffect, useRef } from 'react';
import type { TripStopDTO } from '@shared/types';
import { cn } from '@/components/ui/cn';
import L from '@/components/map/leaflet';
import { tripStopIcon } from '@/components/map/markers';
import { useLeafletMap } from '@/components/map/useLeafletMap';
import { cssVar } from '@/features/map/overlays';
import { stopName, stopPoint } from './tripUtils';

const escapeHtml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&#39;', '"': '&quot;' })[c]!);

/**
 * The trip on a map: numbered stops in visiting order joined by straight lines (the order, not the road). The view
 * fits the whole trip whenever stops are added, removed or moved.
 */
export function TripMap({ stops, selected, onSelect, className }: { stops: TripStopDTO[]; selected?: number | null; onSelect?: (stopId: number) => void; className?: string }) {
  const { ref, map } = useLeafletMap({ scale: true });
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  // Redraw when the places or their order change (not when only a note changes).
  const key = stops.map((s) => `${s.id}:${s.day}:${stopPoint(s)?.lat ?? ''},${stopPoint(s)?.lng ?? ''}`).join('|');
  const stopsRef = useRef(stops);
  useEffect(() => {
    stopsRef.current = stops;
  }, [stops]);

  useEffect(() => {
    if (!map) return;
    const list = stopsRef.current;
    const group = L.featureGroup().addTo(map);
    const located = list.map((s, i) => ({ s, n: i + 1, p: stopPoint(s) })).filter((x) => x.p);
    if (located.length > 1) {
      L.polyline(
        located.map((x) => [x.p!.lat, x.p!.lng] as L.LatLngTuple),
        { color: cssVar('--accent') || '#c2410c', weight: 3, opacity: 0.75, dashArray: '6 7', interactive: false },
      ).addTo(group);
    }
    for (const { s, n, p } of located) {
      L.marker([p!.lat, p!.lng], { icon: tripStopIcon(n, !!s.facility), keyboard: false, zIndexOffset: 100 + n })
        .bindTooltip(`<strong>${n}. ${escapeHtml(stopName(s))}</strong><br>Day ${s.day}`, { direction: 'top', offset: [0, -14] })
        .on('click', () => onSelectRef.current?.(s.id))
        .addTo(group);
    }
    if (located.length === 1) map.setView([located[0]!.p!.lat, located[0]!.p!.lng], 11);
    else if (located.length > 1) map.fitBounds(group.getBounds(), { padding: [40, 40], maxZoom: 13 });
    return () => {
      group.remove();
    };
  }, [map, key]);

  // Bring the chosen stop into view.
  useEffect(() => {
    if (!map || selected == null) return;
    const s = stopsRef.current.find((x) => x.id === selected);
    const p = s && stopPoint(s);
    if (p) map.panTo([p.lat, p.lng]);
  }, [map, selected]);

  return <div ref={ref} className={cn('isolate z-0 overflow-hidden rounded-xl border border-line bg-subtle', className)} role="region" aria-label="Map of the trip" />;
}
