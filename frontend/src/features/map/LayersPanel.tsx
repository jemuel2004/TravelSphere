import {
  CHOROPLETH_METRIC_LABELS,
  CHOROPLETH_METRICS,
  FACILITY_KIND_LABELS,
  FACILITY_KINDS,
  HOTSPOT_CELLS,
  HOTSPOT_METRIC_LABELS,
  HOTSPOT_METRICS,
  LAYER_CATEGORY_LABELS,
  PLACE_GROUP_LABELS,
  PLACE_GROUPS,
  type ChoroplethMetric,
  type FacilityKind,
  type HotspotMetric,
  type PlaceGroup,
} from '@shared/constants';
import type { LayerDTO } from '@shared/types';
import { PublishStatusBadge } from '@/components/domain/Badges';
import { BasemapSwitcher } from '@/components/map/BasemapSwitcher';
import type { BasemapId } from '@/components/map/leaflet';
import type { MarkerColoring } from '@/components/map/markers';
import { cn } from '@/components/ui/cn';
import { Checkbox, ChipGroup, Field, Select } from '@/components/ui/Form';
import { FACILITY_ICONS, PLACE_GROUP_COLOR, PLACE_GROUP_ICONS } from '@/lib/destinations';
import { fmt } from '@/lib/format';

export type Thematic =
  | { kind: 'none' }
  | { kind: 'hotspots'; metric: HotspotMetric; cell: number }
  | { kind: 'choropleth'; layerId: number; metric: ChoroplethMetric };

function Heading({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2 text-[13px] font-semibold text-ink">{children}</h3>;
}

export function LayersPanel({
  basemap,
  onBasemap,
  coloring,
  onColoring,
  facilityKinds,
  onFacilityKinds,
  placeGroups,
  onPlaceGroups,
  placeTotals,
  layers,
  visible,
  onToggleLayer,
  thematic,
  onThematic,
}: {
  basemap: BasemapId;
  onBasemap: (b: BasemapId) => void;
  coloring: MarkerColoring;
  onColoring: (c: MarkerColoring) => void;
  facilityKinds: FacilityKind[];
  onFacilityKinds: (kinds: FacilityKind[]) => void;
  placeGroups: PlaceGroup[];
  onPlaceGroups: (groups: PlaceGroup[]) => void;
  /** Places of each group in the part of the map in view (null while loading). */
  placeTotals: Partial<Record<PlaceGroup, number | null>>;
  layers: LayerDTO[];
  visible: number[];
  onToggleLayer: (id: number) => void;
  thematic: Thematic;
  onThematic: (t: Thematic) => void;
}) {
  const areaLayers = layers.filter((l) => l.category === 'boundary' || l.category === 'protected_area' || l.category === 'tourism_zone');
  return (
    <div className="space-y-5">
      <section>
        <Heading>Base map</Heading>
        <BasemapSwitcher value={basemap} onChange={onBasemap} className="w-full justify-between overflow-x-auto shadow-none" />
      </section>

      <section>
        <Heading>Colour destinations by</Heading>
        <div role="radiogroup" aria-label="Colour destinations by" className="grid grid-cols-2 gap-1 rounded-lg bg-subtle p-1">
          {(
            [
              ['theme', 'Kind of place'],
              ['grade', 'Accessibility'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={coloring === value}
              onClick={() => onColoring(value)}
              className={cn(
                'min-h-9 rounded-md px-2 text-[13px] font-medium transition-colors',
                coloring === value ? 'bg-surface text-ink shadow-xs' : 'text-ink-2 hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section>
        <Heading>Getting there and safety</Heading>
        <ChipGroup<FacilityKind>
          label="Facilities on the map"
          size="sm"
          value={facilityKinds}
          onChange={onFacilityKinds}
          options={FACILITY_KINDS.map((k) => {
            const Icon = FACILITY_ICONS[k];
            return {
              value: k,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Icon className="size-3.5" aria-hidden />
                  {FACILITY_KIND_LABELS[k]}
                </span>
              ),
            };
          })}
        />
      </section>

      <section>
        <Heading>Where to stay, eat and get cash</Heading>
        <ChipGroup<PlaceGroup>
          label="Places on the map"
          size="sm"
          value={placeGroups}
          onChange={onPlaceGroups}
          options={PLACE_GROUPS.map((g) => {
            const Icon = PLACE_GROUP_ICONS[g];
            return {
              value: g,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Icon className="size-3.5" style={{ color: PLACE_GROUP_COLOR[g] }} aria-hidden />
                  {PLACE_GROUP_LABELS[g]}
                </span>
              ),
            };
          })}
        />
        {placeGroups.length > 0 && (
          <p className="mt-2 text-[12px] text-ink-3" aria-live="polite">
            {placeGroups
              .map((g) => {
                const n = placeTotals[g];
                return `${PLACE_GROUP_LABELS[g]}: ${n == null ? '…' : fmt.number(n)}`;
              })
              .join(' · ')}{' '}
            in view. Zoom in for each one; tap for details. Data © OpenStreetMap contributors.
          </p>
        )}
      </section>

      <section>
        <Heading>Map layers</Heading>
        <div className="space-y-2">
          {layers.map((l) => (
            <Checkbox
              key={l.id}
              checked={visible.includes(l.id)}
              onChange={() => onToggleLayer(l.id)}
              label={
                <span className="inline-flex items-start gap-2">
                  <span aria-hidden className="mt-1 size-3 shrink-0 rounded-[3px] border-2" style={{ borderColor: l.color }} />
                  <span className="min-w-0">
                    {l.name}
                    {/* Only staff who manage layers receive unpublished ones (Admin Panel map). */}
                    {l.status !== 'published' && (
                      <span className="ml-2 inline-flex align-middle">
                        <PublishStatusBadge status={l.status} />
                      </span>
                    )}
                  </span>
                </span>
              }
              description={`${LAYER_CATEGORY_LABELS[l.category]} · ${fmt.plural(l.featureCount, 'feature')}${l.source ? ` · ${l.source}` : ''}`}
            />
          ))}
          {layers.length === 0 && <p className="text-[12.5px] text-ink-3">No map layers are available yet.</p>}
        </div>
      </section>

      <section>
        <Heading>Thematic map</Heading>
        <div className="space-y-3">
          <Field label="Show" htmlFor="thematic-kind">
            <Select
              id="thematic-kind"
              value={thematic.kind}
              onChange={(e) => {
                const kind = e.target.value;
                if (kind === 'hotspots') onThematic({ kind: 'hotspots', metric: 'destinations', cell: 0.25 });
                else if (kind === 'choropleth' && areaLayers[0]) onThematic({ kind: 'choropleth', layerId: areaLayers[0].id, metric: 'destinations' });
                else onThematic({ kind: 'none' });
              }}
            >
              <option value="none">None</option>
              <option value="hotspots">Hotspot grid</option>
              <option value="choropleth" disabled={areaLayers.length === 0}>
                Totals by area{areaLayers.length === 0 ? ' (needs a boundary layer)' : ''}
              </option>
            </Select>
          </Field>
          {thematic.kind === 'hotspots' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Measure" htmlFor="hs-metric">
                <Select id="hs-metric" value={thematic.metric} onChange={(e) => onThematic({ ...thematic, metric: e.target.value as HotspotMetric })}>
                  {HOTSPOT_METRICS.map((m) => (
                    <option key={m} value={m}>
                      {HOTSPOT_METRIC_LABELS[m]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Cell size" htmlFor="hs-cell">
                <Select id="hs-cell" value={thematic.cell} onChange={(e) => onThematic({ ...thematic, cell: Number(e.target.value) })}>
                  {HOTSPOT_CELLS.map((c) => (
                    <option key={c} value={c}>
                      ≈ {Math.round(c * 111)} km
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          {thematic.kind === 'choropleth' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Areas" htmlFor="ch-layer">
                <Select id="ch-layer" value={thematic.layerId} onChange={(e) => onThematic({ ...thematic, layerId: Number(e.target.value) })}>
                  {areaLayers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Measure" htmlFor="ch-metric">
                <Select id="ch-metric" value={thematic.metric} onChange={(e) => onThematic({ ...thematic, metric: e.target.value as ChoroplethMetric })}>
                  {CHOROPLETH_METRICS.map((m) => (
                    <option key={m} value={m}>
                      {CHOROPLETH_METRIC_LABELS[m]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          {thematic.kind !== 'none' && <p className="text-[12px] text-ink-3">Darker colours mean higher values – the legend lists the classes.</p>}
        </div>
      </section>
    </div>
  );
}
