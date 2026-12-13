import { Check, Circle, Clock, Pentagon, Ruler, Trash2, Undo2 } from 'lucide-react';
import {
  ACCESS_GRADE_LABELS,
  DESTINATION_CATEGORY_LABELS,
  FACILITY_KIND_LABELS,
  REACH_MINUTES,
  TRAVEL_MODE_LABELS,
  TRAVEL_MODES,
  type TravelMode,
} from '@shared/constants';
import { formatArea, formatDistance, formatDuration } from '@shared/geo';
import type { AreaAnalysis, AreaDestination, ProximityResult } from '@shared/types';
import { BarList } from '@/components/charts/BarList';
import { SegmentedBar } from '@/components/charts/SegmentedBar';
import { ScoreRing } from '@/components/domain/AccessBreakdown';
import { GradeBadge } from '@/components/domain/Badges';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Field, Select } from '@/components/ui/Form';
import { LoadingRows } from '@/components/ui/States';
import { FACILITY_ICONS, gradeColor, ratingText } from '@/lib/destinations';
import { fmt } from '@/lib/format';
import type { DrawMode } from './drawTools';

export interface ReachSettings {
  mode: TravelMode;
  minutes: number;
}

const TOOLS: { id: DrawMode; label: string; icon: React.ReactNode; hint: string }[] = [
  { id: 'reach', label: 'Reach', icon: <Clock />, hint: 'What can be reached from a starting point' },
  { id: 'polygon', label: 'Draw area', icon: <Pentagon />, hint: 'Analyse the destinations inside a shape' },
  { id: 'circle', label: 'Radius', icon: <Circle />, hint: 'Destinations within a distance' },
  { id: 'measure', label: 'Measure', icon: <Ruler />, hint: 'Distance and area' },
];

export function AnalysisPanel({
  mode,
  onMode,
  summary,
  canFinish,
  canAnalyze,
  onUndo,
  onFinish,
  onAnalyze,
  onClear,
  radius,
  onRadius,
  analyzing,
  area,
  reach,
  onReach,
  proximity,
  proximityLoading,
  onPick,
}: {
  mode: DrawMode | null;
  onMode: (m: DrawMode) => void;
  summary: string;
  canFinish: boolean;
  canAnalyze: boolean;
  onUndo: () => void;
  onFinish: () => void;
  onAnalyze: () => void;
  onClear: () => void;
  radius: number;
  onRadius: (m: number) => void;
  analyzing: boolean;
  area: AreaAnalysis | null;
  reach: ReachSettings;
  onReach: (r: ReachSettings) => void;
  proximity: ProximityResult | null;
  proximityLoading: boolean;
  /** Shows a destination from the results on the map. */
  onPick: (id: number) => void;
}) {
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Spatial tool" className="grid grid-cols-4 gap-1.5">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={mode === t.id}
            title={t.hint}
            onClick={() => onMode(t.id)}
            className={cn(
              'flex flex-col items-center gap-1 rounded-lg border px-1 py-2.5 text-[12px] font-medium transition-colors [&_svg]:size-5',
              mode === t.id ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line text-ink-2 hover:bg-hover hover:text-ink',
            )}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>
      {!mode && (
        <p className="text-[13px] text-ink-2">
          Choose a tool: see what can be reached within a travel time, analyse the destinations in an area, or measure distances.
        </p>
      )}

      {mode && (
        <div className="rounded-lg border border-line bg-subtle p-3">
          <p className="text-[13px] text-ink" aria-live="polite">
            {summary}
          </p>
          {mode === 'circle' && (
            <label className="mt-3 block text-[12.5px] text-ink-2">
              Radius: <span className="tabular font-semibold text-ink">{formatDistance(radius)}</span>
              <input
                type="range"
                min={1000}
                max={100_000}
                step={1000}
                value={radius}
                onChange={(e) => onRadius(Number(e.target.value))}
                className="mt-1.5 w-full accent-[var(--accent)]"
              />
            </label>
          )}
          {mode === 'reach' && (
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <Field label="Travelling by" htmlFor="reach-mode">
                <Select id="reach-mode" value={reach.mode} onChange={(e) => onReach({ ...reach, mode: e.target.value as TravelMode })}>
                  {TRAVEL_MODES.map((m) => (
                    <option key={m} value={m}>
                      {TRAVEL_MODE_LABELS[m]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Within" htmlFor="reach-minutes">
                <Select id="reach-minutes" value={reach.minutes} onChange={(e) => onReach({ ...reach, minutes: Number(e.target.value) })}>
                  {REACH_MINUTES.map((m) => (
                    <option key={m} value={m}>
                      {formatDuration(m)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {(mode === 'polygon' || mode === 'measure') && (
              <Button size="sm" icon={<Undo2 />} onClick={onUndo}>
                Undo
              </Button>
            )}
            {mode === 'polygon' && (
              <Button size="sm" icon={<Check />} onClick={onFinish} disabled={!canFinish}>
                Finish shape
              </Button>
            )}
            {(mode === 'polygon' || mode === 'circle') && (
              <Button size="sm" variant="primary" onClick={onAnalyze} disabled={!canAnalyze} loading={analyzing}>
                Analyse
              </Button>
            )}
            <Button size="sm" variant="ghost" icon={<Trash2 />} onClick={onClear}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {area && (mode === 'polygon' || mode === 'circle') && <AreaResult result={area} onPick={onPick} />}
      {mode === 'reach' && proximityLoading && <LoadingRows rows={3} />}
      {mode === 'reach' && proximity && !proximityLoading && <ReachResult result={proximity} onPick={onPick} />}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-md bg-subtle p-2.5">
      <div className="text-[11.5px] text-ink-3">{label}</div>
      <div className="tabular text-[15px] font-semibold text-ink">{value}</div>
    </div>
  );
}

function DestinationRows<T extends AreaDestination>({ items, onPick, extra }: { items: T[]; onPick: (id: number) => void; extra?: (d: T) => React.ReactNode }) {
  return (
    <ul className="-mx-1.5 space-y-0.5">
      {items.map((d) => (
        <li key={d.id}>
          <button type="button" onClick={() => onPick(d.id)} className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left hover:bg-hover">
            <GradeBadge grade={d.access.grade} score={d.access.score} provisional={d.access.provisional} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium text-ink">{d.name}</span>
              <span className="block truncate text-[12px] text-ink-3">
                {DESTINATION_CATEGORY_LABELS[d.category]} · {d.province}
              </span>
            </span>
            {extra?.(d)}
          </button>
        </li>
      ))}
    </ul>
  );
}

function AreaResult({ result, onPick }: { result: AreaAnalysis; onPick: (id: number) => void }) {
  const graded = result.byGrade.filter((g) => g.count > 0);
  return (
    <div className="animate-enter space-y-4" aria-live="polite">
      <div className="grid grid-cols-2 gap-2.5">
        <Tile label="Area" value={formatArea(result.areaM2)} />
        <Tile label="Destinations" value={fmt.number(result.destinations)} />
        <Tile label="Average accessibility" value={result.avgAccess == null ? '–' : `${Math.round(result.avgAccess)} / 100`} />
        <Tile label="Average rating" value={ratingText(result.avgRating) ? `${ratingText(result.avgRating)} ★` : '–'} />
      </div>
      {result.destinations === 0 ? (
        <p className="text-[13px] text-ink-2">No published destinations in this area yet.</p>
      ) : (
        <>
          {graded.length > 0 && (
            <div>
              <h4 className="mb-2 text-[13px] font-semibold text-ink">Accessibility</h4>
              <SegmentedBar
                ariaLabel="Destinations by accessibility grade"
                segments={graded.map((g) => ({
                  key: g.grade,
                  label: g.grade === 'unrated' ? 'Not graded' : `${g.grade} – ${ACCESS_GRADE_LABELS[g.grade]}`,
                  value: g.count,
                  color: gradeColor(g.grade === 'unrated' ? null : g.grade),
                }))}
              />
            </div>
          )}
          <div>
            <h4 className="mb-2 text-[13px] font-semibold text-ink">Kinds of places</h4>
            <BarList
              ariaLabel="Destinations by kind"
              items={result.byCategory.slice(0, 6).map((c) => ({ key: c.category, label: DESTINATION_CATEGORY_LABELS[c.category], value: c.count }))}
            />
          </div>
          <div>
            <h4 className="mb-1.5 text-[13px] font-semibold text-ink">Destinations</h4>
            <DestinationRows items={result.items.slice(0, 12)} onPick={onPick} />
            {result.items.length > 12 && <p className="mt-1 text-[12px] text-ink-3">And {fmt.plural(result.items.length - 12, 'more destination')}.</p>}
          </div>
        </>
      )}
      <div>
        <h4 className="mb-1.5 text-[13px] font-semibold text-ink">Facilities in the area</h4>
        {result.facilities.length === 0 ? (
          <p className="text-[13px] text-ink-2">No airports, ports, terminals, hospitals or tourist centers on record here.</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {result.facilities.map((f) => {
              const Icon = FACILITY_ICONS[f.kind];
              return (
                <li key={f.kind} className="inline-flex items-center gap-1.5 rounded-full bg-subtle px-2.5 py-1 text-[12.5px] text-ink-2">
                  <Icon className="size-3.5" aria-hidden /> {f.count} × {FACILITY_KIND_LABELS[f.kind]}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function ReachResult({ result, onPick }: { result: ProximityResult; onPick: (id: number) => void }) {
  const a = result.access;
  return (
    <div className="animate-enter space-y-4" aria-live="polite">
      <div className="flex items-center gap-3 rounded-lg border border-line p-3">
        <ScoreRing score={a.score} grade={a.grade} provisional size={56} />
        <div className="min-w-0 text-[13px]">
          <p className="font-semibold text-ink">{a.grade ? `Accessibility here: ${ACCESS_GRADE_LABELS[a.grade]}` : 'Accessibility unknown'}</p>
          <p className="text-[12px] text-ink-3">Estimated from the distance to airports, ports, terminals and hospitals.</p>
        </div>
      </div>

      <div>
        <h4 className="mb-1.5 text-[13px] font-semibold text-ink">Nearest facilities</h4>
        <ul className="space-y-1.5">
          {result.nearest.map((n) => {
            const Icon = FACILITY_ICONS[n.kind];
            return (
              <li key={n.kind} className="flex items-center gap-2.5 text-[13px]">
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-subtle text-ink-2">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ink">{n.facility.name}</span>
                  <span className="block text-[12px] text-ink-3">{FACILITY_KIND_LABELS[n.kind]}</span>
                </span>
                <span className="tabular shrink-0 text-right text-[12.5px] text-ink-2">
                  {formatDistance(n.distanceM)}
                  <span className="block text-[11.5px] text-ink-3">≈ {formatDuration(n.minutes)}</span>
                </span>
              </li>
            );
          })}
          {result.nearest.length === 0 && <li className="text-[13px] text-ink-3">No facilities on record nearby.</li>}
        </ul>
      </div>

      <div>
        <h4 className="mb-1.5 text-[13px] font-semibold text-ink">
          {result.reachable.length > 0
            ? `${fmt.plural(result.reachable.length, 'destination')} within ${formatDuration(result.minutes)}`
            : `No destinations within ${formatDuration(result.minutes)}`}
        </h4>
        {result.reachable.length > 0 && (
          <DestinationRows
            items={result.reachable.slice(0, 15)}
            onPick={onPick}
            extra={(d) => <span className="tabular shrink-0 text-[12px] text-ink-2">≈ {formatDuration(d.minutes)}</span>}
          />
        )}
        <p className="mt-2 text-[12px] text-ink-3">
          Travel times are estimates by {TRAVEL_MODE_LABELS[result.mode].toLowerCase()} from straight-line distance with a detour allowance – real
          roads, traffic and ferry schedules may differ.
        </p>
      </div>
    </div>
  );
}
