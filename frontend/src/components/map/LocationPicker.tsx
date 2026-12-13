import { useEffect, useRef, useState } from 'react';
import { Crosshair, LocateFixed, MapPin } from 'lucide-react';
import { formatLatLng } from '@shared/geo';
import { getPosition } from '@/lib/geolocation';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { useToast } from '@/components/ui/feedback-context';
import { BasemapSwitcher } from './BasemapSwitcher';
import L, { pickIcon, type BasemapId } from './leaflet';
import { useLeafletMap } from './useLeafletMap';

export interface PickedLocation {
  lat: number;
  lng: number;
  accuracy?: number | null;
  altitude?: number | null;
  source: 'map' | 'gps' | 'photo' | 'manual';
}

/** Map for choosing a point: click or drag the pin, or use the device GPS. */
export function LocationPicker({
  value,
  onChange,
  className,
  height = 'h-80',
}: {
  value: PickedLocation | null;
  onChange: (v: PickedLocation) => void;
  className?: string;
  height?: string;
}) {
  const [basemap, setBasemap] = useState<BasemapId>('auto');
  const { ref, map } = useLeafletMap(
    { center: value ? [value.lat, value.lng] : undefined, zoom: value ? 17 : undefined, scale: true },
    basemap,
  );
  const [locating, setLocating] = useState(false);
  const toast = useToast();
  const marker = useRef<L.Marker | null>(null);
  const accuracyCircle = useRef<L.Circle | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Click to place the pin.
  useEffect(() => {
    if (!map) return;
    const handler = (e: L.LeafletMouseEvent) =>
      onChangeRef.current({ lat: Math.round(e.latlng.lat * 1e6) / 1e6, lng: Math.round(e.latlng.lng * 1e6) / 1e6, source: 'map' });
    map.on('click', handler);
    map.getContainer().style.cursor = 'crosshair';
    return () => {
      map.off('click', handler);
    };
  }, [map]);

  // Keep the draggable pin and accuracy circle in sync with the value.
  useEffect(() => {
    if (!map) return;
    if (!value) {
      marker.current?.remove();
      marker.current = null;
      accuracyCircle.current?.remove();
      accuracyCircle.current = null;
      return;
    }
    const latlng = L.latLng(value.lat, value.lng);
    if (!marker.current) {
      marker.current = L.marker(latlng, { icon: pickIcon, draggable: true, autoPan: true, keyboard: false }).addTo(map);
      marker.current.on('dragend', () => {
        const p = marker.current!.getLatLng();
        onChangeRef.current({ lat: Math.round(p.lat * 1e6) / 1e6, lng: Math.round(p.lng * 1e6) / 1e6, source: 'map' });
      });
    } else marker.current.setLatLng(latlng);
    accuracyCircle.current?.remove();
    accuracyCircle.current = value.accuracy
      ? L.circle(latlng, { radius: value.accuracy, color: '#2a78d6', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(map)
      : null;
    if (!map.getBounds().pad(-0.15).contains(latlng)) map.setView(latlng, Math.max(map.getZoom(), 16));
  }, [map, value]);

  useEffect(
    () => () => {
      marker.current = null;
      accuracyCircle.current = null;
    },
    [],
  );

  const locate = async () => {
    setLocating(true);
    try {
      const pos = await getPosition();
      onChange({ lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, altitude: pos.altitude, source: 'gps' });
      map?.setView([pos.lat, pos.lng], 18);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLocating(false);
    }
  };

  return (
    <div className={cn('overflow-hidden rounded-lg border border-line', className)}>
      <div className="relative">
        <div ref={ref} className={cn('z-0 w-full', height)} aria-label="Pick the location on the map" role="application" />
        <div className="absolute left-2 top-2 z-[500]">
          <BasemapSwitcher value={basemap} onChange={setBasemap} className="max-w-[calc(100vw-5rem)] overflow-x-auto" />
        </div>
        {!value && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-[500] mx-auto w-fit rounded-full bg-surface/95 px-3 py-1.5 text-[12.5px] text-ink-2 shadow-md">
            <Crosshair className="mr-1 inline size-3.5" aria-hidden />
            Tap the map or use your GPS location
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-subtle px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-[13px]">
          <MapPin className="size-4 shrink-0 text-ink-3" aria-hidden />
          {value ? (
            <span className="tabular truncate text-ink">
              {formatLatLng(value.lat, value.lng)}
              {value.accuracy ? <span className="text-ink-3"> · ±{value.accuracy} m</span> : null}
            </span>
          ) : (
            <span className="text-ink-3">No location yet</span>
          )}
        </div>
        <Button size="sm" variant="primary" icon={<LocateFixed />} loading={locating} onClick={() => void locate()}>
          Use my location
        </Button>
      </div>
    </div>
  );
}
