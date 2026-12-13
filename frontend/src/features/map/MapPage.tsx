import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQueries, useQuery } from '@tanstack/react-query';
import { ChevronLeft, Filter, Hand, Info, Layers, LocateFixed, MapPin, PenTool, Plus, X } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  CHOROPLETH_METRIC_LABELS,
  FACILITY_KIND_LABELS,
  HOTSPOT_METRIC_LABELS,
  PLACE_GROUP_KINDS,
  PLACE_GROUP_LABELS,
  PLACE_GROUPS,
  PLACE_KIND_LABELS,
  PLACE_KINDS,
  placeGroupOf,
  type FacilityKind,
  type PlaceGroup,
} from '@shared/constants';
import { formatDistance } from '@shared/geo';
import type { AreaAnalysis, ChoroplethValue, HotspotCell, LayerFeatureCollection, MapPointsResponse, PlacePointsResponse, ProximityResult } from '@shared/types';
import L, { isBasemapId, userLocationIcon, type BasemapId } from '@/components/map/leaflet';
import { DestinationLayer, facilityIcon, panelPadding, placeIcon, type MarkerColoring } from '@/components/map/markers';
import { CountLayer, PinLayer, resetPinColors, type MapPin as Pin } from '@/components/map/pins';
import { useLeafletMap } from '@/components/map/useLeafletMap';
import { cn } from '@/components/ui/cn';
import { useToast } from '@/components/ui/feedback-context';
import { FilterFields } from '@/features/destinations/FilterFields';
import { activeFilterCount, filterQuery, readFilters, withFilters, type Filters } from '@/features/destinations/filters';
import { useTitle } from '@/hooks';
import { useManage } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { FACILITY_COLOR, PLACE_GROUP_COLOR } from '@/lib/destinations';
import { getPosition } from '@/lib/geolocation';
import { useTheme } from '@/lib/theme';
import { api, errorMessage } from '@/services/api';
import { useFacilities, useLayers, useStatusScope } from '@/services/queries';
import { AnalysisPanel, type ReachSettings } from './AnalysisPanel';
import { ClusterList } from './ClusterList';
import { DestinationQuickView } from './DestinationQuickView';
import { DRAW_HINTS, DrawController, type DrawMode, type DrawState } from './drawTools';
import { LayersPanel, type Thematic } from './LayersPanel';
import { MapLegend } from './MapLegend';
import { classIndex, quantileBreaks, rampIndex, sequentialRamp } from './overlays';
import { openPlacePopup } from './placePopup';
import { PlaceSearch } from './PlaceSearch';

type Panel = 'filters' | 'layers' | 'tools' | 'legend';
const VIEW_KEY = 'travelsphere-map-view';
const BASEMAP_KEY = 'travelsphere-basemap';
const TIP_KEY = 'travelsphere-map-tip';
const ACCENT = '#c2410c';

/** Browser storage that never throws (private mode, storage disabled): the setting is just not remembered. */
const store = {
  get(kind: 'local' | 'session', key: string): string | null {
    try {
      return (kind === 'local' ? localStorage : sessionStorage).getItem(key);
    } catch {
      return null;
    }
  },
  set(kind: 'local' | 'session', key: string, value: string): void {
    try {
      (kind === 'local' ? localStorage : sessionStorage).setItem(key, value);
    } catch {
      /* not remembered */
    }
  },
};

function storedView(): { center: [number, number]; zoom: number } | null {
  try {
    const v = JSON.parse(store.get('session', VIEW_KEY) ?? 'null') as { center: [number, number]; zoom: number } | null;
    return v && Array.isArray(v.center) ? v : null;
  } catch {
    return null;
  }
}

const combineData = <T,>(results: { data?: T }[]): (T | undefined)[] => results.map((r) => r.data);

/** Tooltip content as text (never parsed as HTML – names come from imported layers). */
function textTooltip(text: string): () => HTMLElement {
  return () => {
    const el = document.createElement('span');
    el.textContent = text;
    return el;
  };
}

const fmtValue = (v: number, digits: number) => v.toLocaleString('en-PH', { maximumFractionDigits: digits });

/**
 * The map of destinations (Public Portal and Admin Panel). Destinations are clustered and coloured by kind or by
 * accessibility grade; the toolbar opens filters, layers (facilities, map layers, thematic maps), spatial analysis
 * (reachability, area statistics, measuring) and the legend. Filters and the colouring live in the URL, so a view
 * can be shared.
 */
export default function MapPage() {
  useTitle('Map');
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const coloring: MarkerColoring = params.get('color') === 'grade' ? 'grade' : 'theme';
  const focusParam = Number(params.get('focus')) || null;
  const { user, can, isStaff, inAdmin } = useManage();
  const paths = usePaths();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const toast = useToast();

  const [basemap, setBasemapState] = useState<BasemapId>(() => {
    const saved = store.get('session', BASEMAP_KEY);
    return isBasemapId(saved) ? saved : 'auto';
  });
  const setBasemap = (b: BasemapId) => {
    setBasemapState(b);
    store.set('session', BASEMAP_KEY, b);
  };
  const [initial] = useState(storedView);
  const { ref, map } = useLeafletMap({ center: initial?.center, zoom: initial?.zoom, scale: true }, basemap);

  const [panel, setPanel] = useState<Panel | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  // The destinations of the group the user tapped (listed in the side panel); kept while one of them is open.
  const [cluster, setCluster] = useState<number[] | null>(null);
  const [showTip, setShowTip] = useState(() => store.get('local', TIP_KEY) !== 'seen');
  const [addMode, setAddMode] = useState(false);
  const [drawMode, setDrawMode] = useState<DrawMode | null>(null);
  const [drawState, setDrawState] = useState<DrawState | null>(null);
  const [radius, setRadius] = useState(20_000);
  const [area, setArea] = useState<AreaAnalysis | null>(null);
  const [reach, setReach] = useState<ReachSettings>({ mode: 'car', minutes: 60 });
  const [chosenLayers, setVisibleLayers] = useState<number[] | null>(null);
  const [facilityKinds, setFacilityKinds] = useState<FacilityKind[]>([]);
  // A link can turn groups of places on (?places=stay,food), e.g. from a destination's page.
  const [placeGroups, setPlaceGroups] = useState<PlaceGroup[]>(() => PLACE_GROUPS.filter((g) => (params.get('places') ?? '').split(',').includes(g)));
  // The part of the map in view (a little more), rounded so small pans reuse the places already loaded.
  const [view, setView] = useState<string | null>(null);
  const [thematic, setThematic] = useState<Thematic>({ kind: 'none' });
  const drawRef = useRef<DrawController | null>(null);
  const destinationLayer = useRef<DestinationLayer | null>(null);

  // ── Data ──────────────────────────────────────────────────────────────────
  const statusScope = useStatusScope('destinations');
  // Staff analyse every destination on the Admin Panel map; everyone else the published ones.
  const analysisScope = isStaff ? 'manage' : undefined;
  const pointQuery = filterQuery(filters, statusScope);
  const points = useQuery({
    queryKey: ['map-points', pointQuery],
    queryFn: () => api.get<MapPointsResponse>('/api/destinations/points', pointQuery),
    placeholderData: keepPreviousData,
  });
  const layers = useLayers();
  // Layers marked "show by default" are visible until the user changes the selection.
  const visibleLayers = useMemo(() => chosenLayers ?? (layers.data ?? []).filter((l) => l.showByDefault).map((l) => l.id), [chosenLayers, layers.data]);
  const choroplethLayerId = thematic.kind === 'choropleth' ? thematic.layerId : null;
  const featureLayerIds = useMemo(() => [...new Set([...visibleLayers, ...(choroplethLayerId ? [choroplethLayerId] : [])])], [visibleLayers, choroplethLayerId]);
  const featureData = useQueries({
    queries: featureLayerIds.map((id) => ({
      queryKey: ['layer-features', id],
      queryFn: () => api.get<LayerFeatureCollection>(`/api/layers/${id}/features`),
      staleTime: 10 * 60_000,
    })),
    combine: combineData,
  });
  const featuresById = useMemo(() => new Map(featureLayerIds.map((id, i) => [id, featureData[i]])), [featureLayerIds, featureData]);
  const facilities = useFacilities(facilityKinds.length > 0);
  const places = useQueries({
    queries: placeGroups.map((group) => ({
      queryKey: ['place-points', group, view],
      queryFn: () => api.get<PlacePointsResponse>('/api/places/points', { group, bbox: view ?? undefined }),
      enabled: !!view,
      staleTime: 5 * 60_000,
      placeholderData: keepPreviousData,
    })),
    combine: combineData,
  });
  const hotspots = useQuery({
    queryKey: ['hotspots', analysisScope ?? 'public', thematic.kind === 'hotspots' ? [thematic.metric, thematic.cell] : null],
    queryFn: () =>
      thematic.kind === 'hotspots'
        ? api.get<{ cells: HotspotCell[] }>('/api/analysis/hotspots', { metric: thematic.metric, cell: thematic.cell, scope: analysisScope })
        : Promise.resolve({ cells: [] }),
    enabled: thematic.kind === 'hotspots',
  });
  const choropleth = useQuery({
    queryKey: ['choropleth', analysisScope ?? 'public', thematic.kind === 'choropleth' ? [thematic.layerId, thematic.metric] : null],
    queryFn: () =>
      thematic.kind === 'choropleth'
        ? api.get<{ values: ChoroplethValue[] }>('/api/analysis/choropleth', { layerId: thematic.layerId, metric: thematic.metric, scope: analysisScope })
        : Promise.resolve({ values: [] }),
    enabled: thematic.kind === 'choropleth',
  });
  const reachStart = drawMode === 'reach' ? (drawState?.center ?? null) : null;
  const proximity = useQuery({
    queryKey: ['proximity', reachStart, reach],
    queryFn: () => api.get<ProximityResult>('/api/analysis/proximity', { lat: reachStart![1], lng: reachStart![0], mode: reach.mode, minutes: reach.minutes }),
    enabled: !!reachStart,
  });

  // ── Destination markers ───────────────────────────────────────────────────
  useEffect(() => {
    if (!map) return;
    const tapped = () => {
      // The analysis panel stays open behind a destination, so its results are one tap away.
      setPanel((p) => (p === 'tools' ? p : null));
      setShowTip(false);
      store.set('local', TIP_KEY, 'seen');
    };
    const layer = new DestinationLayer(map, {
      onSelect: (id) => {
        tapped();
        setSelected(id);
        setCluster((ids) => (ids?.includes(id) ? ids : null));
      },
      onCluster: (ids) => {
        tapped();
        setSelected(null);
        setCluster(ids);
      },
    });
    layer.group.addTo(map);
    destinationLayer.current = layer;
    return () => {
      layer.group.remove();
      destinationLayer.current = null;
    };
  }, [map]);
  useEffect(() => {
    destinationLayer.current?.setPoints(points.data?.points ?? [], coloring);
  }, [points.data, coloring, map]);
  useEffect(() => {
    destinationLayer.current?.select(selected);
  }, [selected, points.data, coloring, map]);

  // "Show on map" links (?focus=<id>) open that destination once its marker is there.
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current || !focusParam || !points.data || !destinationLayer.current?.has(focusParam)) return;
    focused.current = true;
    setSelected(focusParam);
    destinationLayer.current.focus(focusParam);
  }, [focusParam, points.data, map]);

  // Remember the view for this session.
  useEffect(() => {
    if (!map) return;
    const save = () => {
      const c = map.getCenter();
      store.set('session', VIEW_KEY, JSON.stringify({ center: [c.lat, c.lng], zoom: map.getZoom() }));
    };
    map.on('moveend', save);
    return () => {
      map.off('moveend', save);
    };
  }, [map]);

  // "Suggest a missing place" (travellers) / "Add a destination here" (staff who prepare destinations).
  const canAddDestination = can('destinations.edit');
  useEffect(() => {
    if (!map || !addMode) return;
    const handler = (e: L.LeafletMouseEvent) => {
      const lat = e.latlng.lat.toFixed(6);
      const lng = e.latlng.lng.toFixed(6);
      void navigate(canAddDestination ? `/admin/destinations/new?lat=${lat}&lng=${lng}` : paths.suggest({ kind: 'new_place', lat, lng }));
    };
    map.on('click', handler);
    map.getContainer().style.cursor = 'crosshair';
    return () => {
      map.off('click', handler);
      map.getContainer().style.cursor = '';
    };
  }, [map, addMode, navigate, paths, canAddDestination]);

  // Drawing tools.
  useEffect(() => {
    if (!map || !drawMode) return;
    const ctrl = new DrawController(map, drawMode, setDrawState);
    drawRef.current = ctrl;
    return () => {
      ctrl.destroy();
      drawRef.current = null;
    };
  }, [map, drawMode]);
  const reachRadius = proximity.data?.radiusM ?? 0;
  useEffect(() => {
    drawRef.current?.setRadius(drawMode === 'circle' ? radius : drawMode === 'reach' ? reachRadius : 0);
  }, [radius, drawMode, reachRadius]);

  // ── Overlays ─────────────────────────────────────────────────────────────
  const layerMeta = layers.data;
  useEffect(() => {
    if (!map || !layerMeta) return;
    const group = L.layerGroup().addTo(map);
    for (const id of visibleLayers) {
      const meta = layerMeta.find((l) => l.id === id);
      const fc = featuresById.get(id);
      if (!meta || !fc) continue;
      L.geoJSON(fc, {
        style: { color: meta.color, weight: 1.5, opacity: 0.9, fillColor: meta.color, fillOpacity: 0.06 },
        pointToLayer: (_f, latlng) => L.circleMarker(latlng, { radius: 5, color: '#ffffff', weight: 1.5, fillColor: meta.color, fillOpacity: 1 }),
        onEachFeature: (feature, layer) => {
          const name = (feature.properties as { name?: string | null } | null)?.name;
          if (name) layer.bindTooltip(textTooltip(`${name} · ${meta.name}`), { sticky: true });
        },
      }).addTo(group);
    }
    return () => {
      group.remove();
    };
  }, [map, layerMeta, visibleLayers, featuresById]);

  // Facilities: thousands of them, so dots on a canvas that become symbols at street level.
  useEffect(() => {
    if (!map || !facilities.data || facilityKinds.length === 0) return;
    resetPinColors();
    const layer = new PinLayer(map, { iconZoom: 12 });
    layer.set(
      facilities.data
        .filter((f) => facilityKinds.includes(f.kind))
        .map(
          (f): Pin => ({
            id: f.id,
            lat: f.latitude,
            lng: f.longitude,
            color: FACILITY_COLOR[f.kind],
            label: `${f.name}${f.code ? ` (${f.code})` : ''} · ${FACILITY_KIND_LABELS[f.kind]}`,
            icon: facilityIcon(f.kind),
          }),
        ),
    );
    return () => layer.remove();
  }, [map, facilities.data, facilityKinds, theme]);

  // Places to stay, eat and get cash: loaded for the part of the map in view.
  useEffect(() => {
    if (!map || placeGroups.length === 0) return;
    const update = () => {
      const b = map.getBounds().pad(0.25);
      const r = (v: number, up: boolean) => (up ? Math.ceil(v * 50) : Math.floor(v * 50)) / 50;
      setView([r(b.getWest(), false), r(b.getSouth(), false), r(b.getEast(), true), r(b.getNorth(), true)].map((v) => v.toFixed(2)).join(','));
    };
    update();
    map.on('moveend', update);
    return () => {
      map.off('moveend', update);
    };
  }, [map, placeGroups.length]);
  useEffect(() => {
    if (!map || placeGroups.length === 0) return;
    resetPinColors();
    const layers = placeGroups.map((group, i) => {
      const data = places[i];
      const color = PLACE_GROUP_COLOR[group];
      const noun = PLACE_GROUP_LABELS[group].toLowerCase();
      if (data?.cells) {
        const counts = new CountLayer(map, noun);
        counts.set(data.cells, color);
        return counts;
      }
      const pins = new PinLayer(map, { iconZoom: 16, radius: 3.5, onClick: (pin) => void openPlacePopup(map, pin.id, [pin.lat, pin.lng]) });
      pins.set(
        (data?.points ?? []).map(([id, lat, lng, k, name]): Pin => {
          const kind = PLACE_KINDS[k] ?? PLACE_GROUP_KINDS[group][0]!;
          return { id, lat, lng, color: PLACE_GROUP_COLOR[placeGroupOf(kind)], label: `${name} · ${PLACE_KIND_LABELS[kind]}`, icon: placeIcon(kind) };
        }),
      );
      return pins;
    });
    return () => layers.forEach((l) => l.remove());
  }, [map, placeGroups, places, theme]);

  // Reachability: dashed lines to the nearest facilities, and the searched area in view.
  useEffect(() => {
    if (!map || drawMode !== 'reach' || !proximity.data) return;
    const { point, nearest, radiusM } = proximity.data;
    const group = L.layerGroup().addTo(map);
    for (const n of nearest) {
      L.polyline(
        [
          [point.lat, point.lng],
          [n.facility.latitude, n.facility.longitude],
        ],
        { color: ACCENT, weight: 1.5, opacity: 0.8, dashArray: '4 6', interactive: false },
      ).addTo(group);
      L.marker([n.facility.latitude, n.facility.longitude], { icon: facilityIcon(n.kind), keyboard: false })
        .bindTooltip(textTooltip(`${n.facility.name} · ${FACILITY_KIND_LABELS[n.kind]} · ${formatDistance(n.distanceM)}`))
        .addTo(group);
    }
    map.flyToBounds(L.latLng(point.lat, point.lng).toBounds(radiusM * 2), { ...panelPadding(map), duration: 0.6 });
    return () => {
      group.remove();
    };
  }, [map, drawMode, proximity.data]);

  const hotspotBreaks = useMemo(() => quantileBreaks((hotspots.data?.cells ?? []).map((c) => c.value)), [hotspots.data]);
  useEffect(() => {
    if (!map || thematic.kind !== 'hotspots' || !hotspots.data) return;
    const ramp = sequentialRamp();
    const group = L.layerGroup().addTo(map);
    for (const c of hotspots.data.cells) {
      const ci = classIndex(c.value, hotspotBreaks);
      if (ci < 0) continue;
      const color = ramp[rampIndex(ci, hotspotBreaks.length)];
      L.rectangle(
        [
          [c.lat, c.lng],
          [c.lat + c.size, c.lng + c.size],
        ],
        { stroke: true, color, weight: 1, fillColor: color, fillOpacity: 0.55 },
      )
        .bindTooltip(
          textTooltip(
            `${HOTSPOT_METRIC_LABELS[thematic.metric]}: ${fmtValue(c.value, 1)} · ${c.destinations} destinations, ${c.categories} kinds, ${c.reviews} reviews`,
          ),
          { sticky: true },
        )
        .addTo(group);
    }
    group.eachLayer((l) => (l as L.Path).bringToBack());
    return () => {
      group.remove();
    };
  }, [map, thematic, hotspots.data, hotspotBreaks, theme]);

  const choroplethFeatures = choroplethLayerId ? featuresById.get(choroplethLayerId) : undefined;
  const choroplethBreaks = useMemo(() => quantileBreaks((choropleth.data?.values ?? []).map((v) => v.value)), [choropleth.data]);
  useEffect(() => {
    if (!map || thematic.kind !== 'choropleth' || !choropleth.data || !choroplethFeatures) return;
    const ramp = sequentialRamp();
    const values = new Map(choropleth.data.values.map((v) => [v.featureId, v]));
    const digits = thematic.metric === 'density' || thematic.metric === 'rating' ? 1 : 0;
    const layer = L.geoJSON(choroplethFeatures, {
      style: (f) => {
        const ci = classIndex(values.get(Number(f?.id))?.value, choroplethBreaks);
        return {
          color: theme === 'dark' ? '#3d3d3a' : '#ffffff',
          weight: 1,
          fillColor: ci < 0 ? 'transparent' : ramp[rampIndex(ci, choroplethBreaks.length)],
          fillOpacity: ci < 0 ? 0 : 0.7,
        };
      },
      onEachFeature: (f, l) => {
        const v = values.get(Number(f.id));
        const name = (f.properties as { name?: string | null } | null)?.name ?? 'Area';
        const value = v?.value == null ? 'no data' : fmtValue(v.value, digits);
        l.bindTooltip(textTooltip(`${name}: ${value} (${v?.destinations ?? 0} destinations)`), { sticky: true });
      },
    }).addTo(map);
    layer.bringToBack();
    return () => {
      layer.remove();
    };
  }, [map, thematic, choropleth.data, choroplethFeatures, choroplethBreaks, theme]);

  // ── Actions ──────────────────────────────────────────────────────────────
  const setFilters = (patch: Filters) => setParams(withFilters(params, patch), { replace: true });
  const setColoring = (c: MarkerColoring) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (c === 'grade') n.set('color', 'grade');
        else n.delete('color');
        return n;
      },
      { replace: true },
    );

  const [locating, setLocating] = useState(false);
  const userMarker = useRef<L.LayerGroup | null>(null);
  const locate = async () => {
    if (!map) return;
    setLocating(true);
    try {
      const pos = await getPosition();
      userMarker.current?.remove();
      userMarker.current = L.layerGroup([
        L.circle([pos.lat, pos.lng], { radius: pos.accuracy, color: '#2a78d6', weight: 1, fillOpacity: 0.08, interactive: false }),
        L.marker([pos.lat, pos.lng], { icon: userLocationIcon, interactive: false, keyboard: false }),
      ]).addTo(map);
      map.setView([pos.lat, pos.lng], Math.max(map.getZoom(), 12));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLocating(false);
    }
  };

  const analyze = useMutation({
    mutationFn: () => {
      const ring = drawRef.current?.ring();
      const circle = drawRef.current?.circle();
      const url = analysisScope ? `/api/analysis/area?scope=${analysisScope}` : '/api/analysis/area';
      if (drawMode === 'polygon' && ring) return api.post<AreaAnalysis>(url, { kind: 'polygon', ring });
      if (drawMode === 'circle' && circle) return api.post<AreaAnalysis>(url, { kind: 'circle', center: circle.center, radiusM: circle.radiusM });
      return Promise.reject(new Error('Draw an area first.'));
    },
    onSuccess: setArea,
    onError: (err) => toast.error(errorMessage(err)),
  });

  const closeAll = () => {
    setSelected(null);
    setCluster(null);
    setPanel(null);
    setDrawMode(null);
    setArea(null);
  };
  const togglePanel = (p: Panel) => {
    setSelected(null);
    setCluster(null);
    setAddMode(false);
    setPanel((cur) => (cur === p ? null : p));
    if (p !== 'tools' || panel === 'tools') {
      setDrawMode(null);
      setArea(null);
    }
  };
  const pick = (id: number) => {
    setSelected(id);
    destinationLayer.current?.focus(id);
  };

  const filterCount = activeFilterCount(filters);
  const thematicLegend =
    thematic.kind === 'hotspots'
      ? { title: HOTSPOT_METRIC_LABELS[thematic.metric], breaks: hotspotBreaks, digits: 0 }
      : thematic.kind === 'choropleth'
        ? { title: CHOROPLETH_METRIC_LABELS[thematic.metric], breaks: choroplethBreaks, digits: thematic.metric === 'density' || thematic.metric === 'rating' ? 1 : 0 }
        : null;

  let panelTitle = '';
  let panelBody: ReactNode = null;
  if (selected !== null) {
    panelTitle = 'Destination';
    const back =
      cluster && cluster.length > 1
        ? { label: `All ${cluster.length} destinations here`, onClick: () => setSelected(null) }
        : panel === 'tools'
          ? { label: 'Back to the analysis', onClick: () => setSelected(null) }
          : null;
    panelBody = (
      <>
        {back && (
          <button
            type="button"
            onClick={back.onClick}
            className="-ml-1.5 mb-2 inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 text-[13px] font-medium text-accent-ink hover:bg-accent-soft"
          >
            <ChevronLeft className="size-4" aria-hidden /> {back.label}
          </button>
        )}
        <DestinationQuickView id={selected} />
      </>
    );
  } else if (cluster) {
    panelTitle = `${cluster.length} destinations here`;
    panelBody = <ClusterList ids={cluster} status={statusScope} onPick={pick} />;
  } else if (panel === 'filters') {
    panelTitle = 'Filter destinations';
    panelBody = <FilterFields filters={filters} onChange={setFilters} count={points.data?.total ?? null} />;
  } else if (panel === 'layers') {
    panelTitle = 'Layers';
    panelBody = (
      <LayersPanel
        basemap={basemap}
        onBasemap={setBasemap}
        coloring={coloring}
        onColoring={setColoring}
        facilityKinds={facilityKinds}
        onFacilityKinds={setFacilityKinds}
        placeGroups={placeGroups}
        onPlaceGroups={setPlaceGroups}
        placeTotals={Object.fromEntries(placeGroups.map((g, i) => [g, places[i]?.total ?? null]))}
        layers={layers.data ?? []}
        visible={visibleLayers}
        onToggleLayer={(id) => setVisibleLayers(visibleLayers.includes(id) ? visibleLayers.filter((x) => x !== id) : [...visibleLayers, id])}
        thematic={thematic}
        onThematic={setThematic}
      />
    );
  } else if (panel === 'tools') {
    panelTitle = 'Spatial analysis';
    const corners = drawState?.points.length ?? 0;
    panelBody = (
      <AnalysisPanel
        mode={drawMode}
        onMode={(m) => {
          setArea(null);
          setDrawState(null);
          setDrawMode(m);
        }}
        summary={drawState && drawState.mode === drawMode ? drawState.summary : drawMode ? DRAW_HINTS[drawMode] : ''}
        canFinish={corners >= 3 && !drawState?.finished}
        canAnalyze={drawMode === 'polygon' ? corners >= 3 : drawMode === 'circle' ? !!drawState?.center : false}
        onUndo={() => drawRef.current?.undo()}
        onFinish={() => drawRef.current?.finish()}
        onAnalyze={() => analyze.mutate()}
        onClear={() => {
          setArea(null);
          setDrawState(null);
          setDrawMode(null);
        }}
        radius={radius}
        onRadius={setRadius}
        analyzing={analyze.isPending}
        area={area}
        reach={reach}
        onReach={setReach}
        proximity={proximity.data ?? null}
        proximityLoading={proximity.isFetching}
        onPick={pick}
      />
    );
  } else if (panel === 'legend') {
    panelTitle = 'Legend';
    panelBody = <MapLegend coloring={coloring} thematic={thematicLegend} showUnpublished={statusScope === 'all'} />;
  }

  return (
    <div className="relative h-full min-h-64 w-full overflow-hidden">
      <h1 className="sr-only">{inAdmin ? 'Map & analysis' : 'Map of Philippine tourism destinations'}</h1>
      <div ref={ref} className="absolute inset-0 z-0" role="application" aria-label="Map of tourism destinations" />

      {/*
        Top-left column: place search and the loading status, stacked so they never cover each other. On phones the
        status keeps clear of the toolbar on the right. While a side panel is open on a narrow screen the column narrows
        to the space left of the panel instead of covering it.
      */}
      <div
        className={cn(
          'pointer-events-none absolute inset-x-3 top-3 z-[700] flex flex-col gap-2 sm:right-auto',
          panelBody ? 'sm:w-[min(22rem,calc(100%-28.5rem))]' : 'sm:w-[22rem]',
        )}
      >
        <PlaceSearch
          onPick={(r) => {
            if (!map) return;
            if (r.bbox) map.fitBounds([[r.bbox[1], r.bbox[0]], [r.bbox[3], r.bbox[2]]], { maxZoom: 14 });
            else map.setView([r.lat, r.lng], 13);
            // Keyboard users continue on the map (arrow keys pan it); no on-screen keyboard opens for it.
            map.getContainer().focus({ preventScroll: true });
          }}
        />
        {(points.isFetching || filterCount > 0 || filters.q) && (
          <div role="status" className="pointer-events-auto flex w-fit items-center gap-2 rounded-full bg-surface/95 py-1 pl-3 pr-1 text-[12px] text-ink-2 shadow-md max-sm:mr-14">
            {points.isFetching ? 'Loading destinations…' : `${(points.data?.total ?? 0).toLocaleString('en-PH')} destinations match the filters`}
            {!points.isFetching && (
              <button type="button" onClick={() => togglePanel('filters')} className="min-h-7 rounded-full px-2 font-semibold text-accent-ink hover:bg-accent-soft">
                Change
              </button>
            )}
          </div>
        )}
      </div>

      {addMode && (
        <div className="absolute inset-x-3 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-[500] mx-auto flex w-fit items-center gap-3 rounded-full bg-ink py-1.5 pl-4 pr-1.5 text-[13px] text-canvas shadow-lg">
          <MapPin className="size-4 shrink-0" aria-hidden /> {canAddDestination ? 'Tap the map where the destination is' : 'Tap the map where the place is'}
          <button type="button" onClick={() => setAddMode(false)} className="min-h-8 shrink-0 rounded-full bg-canvas/15 px-3 font-medium hover:bg-canvas/25 pointer-coarse:min-h-9">
            Cancel
          </button>
        </div>
      )}

      {/* A one-time tip for first-time users; it goes away after the first tap on a destination or group. */}
      {showTip && !panelBody && !addMode && (
        <div className="absolute bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-3 right-16 z-[500] flex animate-slide-up items-center gap-3 rounded-2xl bg-surface/95 py-2 pl-4 pr-2 text-[13px] text-ink shadow-lg ring-1 ring-line backdrop-blur sm:left-1/2 sm:right-auto sm:w-max sm:max-w-[34rem] sm:-translate-x-1/2">
          <Hand className="size-4 shrink-0 text-accent-ink" aria-hidden />
          <span className="flex-1 py-0.5">
            Tap a <strong>circle with a number</strong> to list the destinations there, or a <strong>marker</strong> to see one.
          </span>
          <button
            type="button"
            onClick={() => {
              setShowTip(false);
              store.set('local', TIP_KEY, 'seen');
            }}
            className="min-h-9 shrink-0 rounded-md px-3 font-semibold text-accent-ink hover:bg-accent-soft pointer-coarse:min-h-10"
          >
            Got it
          </button>
        </div>
      )}

      {/*
        Right toolbar. On phones an open panel (a bottom sheet) would cover its lower buttons, so it steps aside until the
        panel is closed; on wider screens the panel opens beside it. On short screens (a phone held sideways) the buttons
        form rows of three; there it also steps aside for a panel.
      */}
      <div
        className={cn(
          'absolute right-3 top-[4.5rem] z-[500] flex flex-col gap-2 sm:top-3 short:w-[9.25rem] short:flex-row short:flex-wrap short:justify-end',
          panelBody && 'max-sm:hidden short:hidden',
        )}
      >
        <ToolButton label="Filters" active={panel === 'filters'} badge={filterCount} onClick={() => togglePanel('filters')} icon={<Filter />} />
        <ToolButton label="Layers" active={panel === 'layers'} onClick={() => togglePanel('layers')} icon={<Layers />} />
        <ToolButton label="Spatial analysis" active={panel === 'tools'} onClick={() => togglePanel('tools')} icon={<PenTool />} />
        <ToolButton label="Legend" active={panel === 'legend'} onClick={() => togglePanel('legend')} icon={<Info />} />
        <ToolButton label="Show my location" onClick={() => void locate()} icon={<LocateFixed className={locating ? 'animate-pulse' : ''} />} />
        {user && (
          <ToolButton
            label={canAddDestination ? 'Add a destination on the map' : 'Suggest a missing place'}
            active={addMode}
            onClick={() => {
              closeAll();
              setAddMode((v) => !v);
            }}
            icon={<Plus />}
            primary
          />
        )}
      </div>

      {/*
        Side panel (wider screens) / bottom sheet (phones). A flex column: the title bar stays put and only the body
        scrolls, always within the panel's own height. On phones the body also keeps clear of the home indicator.
      */}
      {panelBody && (
        <section
          aria-label={panelTitle}
          className="absolute inset-x-0 bottom-0 z-[600] flex max-h-[62%] animate-slide-up flex-col overflow-hidden rounded-t-xl border border-line bg-surface shadow-lg sm:inset-x-auto sm:bottom-auto sm:right-[4.25rem] sm:top-3 sm:max-h-[calc(100%-1.5rem)] sm:w-[23rem] sm:animate-scale-in sm:rounded-xl"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line py-2 pl-4 pr-2">
            <h2 className="truncate text-[14.5px] font-semibold text-ink">{panelTitle}</h2>
            <button
              type="button"
              aria-label="Close panel"
              onClick={closeAll}
              className="grid size-9 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink pointer-coarse:size-10"
            >
              <X className="size-[18px]" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4">{panelBody}</div>
        </section>
      )}
    </div>
  );
}

function ToolButton({ label, icon, onClick, active, badge, primary }: { label: string; icon: ReactNode; onClick: () => void; active?: boolean; badge?: number; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(
        'relative grid size-11 place-items-center rounded-lg border shadow-md transition-colors [&_svg]:size-[19px]',
        primary
          ? 'border-accent bg-accent text-on-accent hover:bg-accent-hover'
          : active
            ? 'border-accent bg-accent-soft text-accent-ink'
            : 'border-line bg-surface text-ink-2 hover:bg-hover hover:text-ink',
      )}
    >
      {icon}
      {!!badge && (
        <span className="absolute -right-1.5 -top-1.5 grid min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10.5px] font-semibold leading-[18px] text-on-accent ring-2 ring-surface">
          {badge}
        </span>
      )}
    </button>
  );
}
