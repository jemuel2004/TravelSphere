import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  CalendarRange,
  MoreHorizontal,
  NotebookPen,
  Pencil,
  Plane,
  Printer,
  Share2,
  Sparkles,
  Trash2,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { FACILITY_KIND_LABELS, MAX_TRIP_DAYS, MAX_TRIP_STOPS, TRAVEL_MODE_LABELS } from '@shared/constants';
import { formatDuration } from '@shared/geo';
import type { DestinationOption, TripDetail, TripStopDTO } from '@shared/types';
import { DestinationCombobox } from '@/components/domain/DestinationCombobox';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { Menu } from '@/components/ui/Menu';
import { EmptyState, ErrorState, LoadingPage } from '@/components/ui/States';
import { usePaths } from '@/lib/area';
import { api, errorMessage } from '@/services/api';
import { useFacilities, type FacilityPin } from '@/services/queries';
import { ShareTripModal } from './ShareTripModal';
import { TripMap } from './TripMap';
import { Itinerary, LegRow, StopSymbol, StopTitle, StopWarnings, TripTotalsBar } from './TripParts';
import { TripSettingsModal } from './TripSettingsModal';
import { dayLabel, legsByStop, normalise, optimiseWithinDays, planDays, toStopsInput } from './tripUtils';

let tempId = -1;
const destinationStop = (o: DestinationOption, day: number): TripStopDTO => ({
  id: tempId--,
  position: 0,
  day,
  note: null,
  destination: { ...o, access: { score: null, grade: null, provisional: true }, bestMonths: [], closedMonths: [], isPublished: true },
  facility: null,
});
const facilityStop = (f: FacilityPin, day: number): TripStopDTO => ({
  id: tempId--,
  position: 0,
  day,
  note: null,
  destination: null,
  facility: { id: f.id, name: f.name, kind: f.kind, code: f.code, latitude: f.latitude, longitude: f.longitude },
});

/**
 * Gateways to offer: every airport, and the seaports and terminals nearest to the stops (there are thousands – a list
 * of all of them would be useless). Without stops yet, the busiest ports and terminals are not known, so only airports.
 */
function gatewayChoices(all: FacilityPin[], stops: TripStopDTO[]): FacilityPin[] {
  const points = stops
    .map((s) => s.destination ?? s.facility)
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map((p) => [p.latitude, p.longitude] as const);
  const airports = all.filter((f) => f.kind === 'airport').sort((a, b) => a.name.localeCompare(b.name));
  if (!points.length) return airports;
  const nearest = (f: FacilityPin) => Math.min(...points.map(([lat, lng]) => (f.latitude - lat) ** 2 + ((f.longitude - lng) * Math.cos((lat * Math.PI) / 180)) ** 2));
  const near = (kind: 'seaport' | 'terminal') =>
    all
      .filter((f) => f.kind === kind)
      .map((f) => ({ f, d: nearest(f) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 12)
      .map((x) => x.f);
  return [...airports, ...near('seaport'), ...near('terminal')];
}

/** Public Portal → My trips → a trip: stops by day on a map, with travel estimates, seasonal warnings and sharing. */
export default function TripPlannerPage() {
  const id = Number(useParams().id);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['trip', id],
    queryFn: async () => (await api.get<{ trip: TripDetail }>(`/api/trips/${id}`)).trip,
    enabled: Number.isInteger(id) && id > 0,
  });
  if (isLoading) return <LoadingPage />;
  if (error || !data) {
    return (
      <Page>
        <ErrorState error={error ?? new Error('Trip not found.')} onRetry={() => void refetch()} />
      </Page>
    );
  }
  return <Planner trip={data} />;
}

function Planner({ trip }: { trip: TripDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const paths = usePaths();
  const facilities = useFacilities();
  const [selected, setSelected] = useState<number | null>(null);
  const [history, setHistory] = useState<TripStopDTO[][]>([]);
  const [editingNote, setEditingNote] = useState<number | null>(null);
  const [addDay, setAddDay] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const seq = useRef(0);
  const listRef = useRef<HTMLOListElement>(null);

  const stops = trip.stops;
  const lastDay = Math.max(1, ...stops.map((s) => s.day));
  const targetDay = Math.min(addDay ?? lastDay, MAX_TRIP_DAYS);
  const days = Array.from({ length: lastDay }, (_, i) => i + 1);
  const legs = legsByStop(stops, trip.travelMode);
  const full = stops.length >= MAX_TRIP_STOPS;
  const gateways = gatewayChoices(facilities.data ?? [], stops);

  const save = useMutation({
    mutationFn: (next: TripStopDTO[]) => api.put<{ trip: TripDetail }>(`/api/trips/${trip.id}/stops`, toStopsInput(next)),
    onMutate: (next) => {
      const previous = qc.getQueryData<TripDetail>(['trip', trip.id]);
      qc.setQueryData<TripDetail>(['trip', trip.id], (t) => (t ? { ...t, stops: next, stopCount: next.length, days: Math.max(1, ...next.map((s) => s.day)) } : t));
      return { previous, seq: ++seq.current };
    },
    onError: (err, _next, ctx) => {
      if (ctx?.previous && ctx.seq === seq.current) qc.setQueryData(['trip', trip.id], ctx.previous);
      toast.error(errorMessage(err));
    },
    onSuccess: ({ trip: saved }, _next, ctx) => {
      // A later change may already be on its way; only the latest answer replaces the plan.
      if (ctx.seq === seq.current) qc.setQueryData(['trip', trip.id], saved);
      void qc.invalidateQueries({ queryKey: ['trips'] });
    },
  });

  /** Every change to the plan goes through here: it can be undone, and it is saved right away. */
  const change = (next: TripStopDTO[], message?: string) => {
    setHistory((h) => [...h.slice(-19), stops]);
    save.mutate(normalise(next));
    if (message) toast.info(message);
  };
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory((h) => h.slice(0, -1));
    save.mutate(previous);
  };

  const move = (index: number, dir: -1 | 1) => {
    const s = stops[index]!;
    const other = stops[index + dir];
    if (!other) {
      // At the very start or end: step into the previous or next day.
      const day = s.day + dir;
      if (day < 1 || day > MAX_TRIP_DAYS) return;
      change(stops.map((x) => (x.id === s.id ? { ...x, day } : x)));
      return;
    }
    if (other.day !== s.day) {
      // Crossing into the neighbouring day: become its last (or first) stop.
      change(stops.map((x) => (x.id === s.id ? { ...x, day: other.day } : x)));
      return;
    }
    const next = [...stops];
    next[index] = other;
    next[index + dir] = s;
    change(next);
  };
  const setDay = (s: TripStopDTO, day: number) => change(stops.map((x) => (x.id === s.id ? { ...x, day } : x)));
  const setNote = (s: TripStopDTO, note: string) => {
    const value = note.trim() || null;
    setEditingNote(null);
    if (value !== s.note) change(stops.map((x) => (x.id === s.id ? { ...x, note: value } : x)));
  };
  const remove = (s: TripStopDTO) => change(stops.filter((x) => x.id !== s.id));
  const addDestination = (o: DestinationOption) => {
    if (full) return;
    change([...stops, destinationStop(o, targetDay)]);
    toast.success(`${o.name} added to day ${targetDay}.`);
  };
  const addFacility = (f: FacilityPin) => {
    if (full) return;
    change([...stops, facilityStop(f, targetDay)]);
  };
  const optimise = () => change(optimiseWithinDays(stops), 'Stops reordered for the shortest route within each day.');
  const splitDays = () => {
    const next = planDays(stops, trip.travelMode);
    change(next, `Spread over ${Math.max(1, ...next.map((s) => s.day))} days at a relaxed pace.`);
  };
  const deleteTrip = async () => {
    if (!(await confirm({ title: `Delete “${trip.name}”?`, message: 'The plan and its share link are deleted.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api.del(`/api/trips/${trip.id}`);
      qc.removeQueries({ queryKey: ['trip', trip.id] });
      await qc.invalidateQueries({ predicate: (q) => ['trips', 'my-summary'].includes(String(q.queryKey[0])) });
      toast.success('Trip deleted.');
      void navigate('/trips');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const select = (stopId: number) => {
    setSelected(stopId);
    listRef.current?.querySelector(`[data-stop="${stopId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  const existing = new Set(stops.flatMap((s) => (s.destination ? [s.destination.id] : [])));

  return (
    <Page wide>
      <PageHeader
        back={{ to: '/trips', label: 'My trips' }}
        documentTitle={trip.name}
        title={trip.name}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{TRAVEL_MODE_LABELS[trip.travelMode]}</span>
            {trip.startDate && <span>From {dayLabel(trip.startDate, 1).replace('Day 1 · ', '')}</span>}
            {trip.isPublic && <span className="text-info-ink">Shared by link</span>}
          </span>
        }
        actions={
          <>
            <Button icon={<Share2 />} onClick={() => setShareOpen(true)}>
              Share
            </Button>
            <Button icon={<Pencil />} onClick={() => setSettingsOpen(true)}>
              Details
            </Button>
            <Menu
              align="end"
              items={[
                { key: 'print', label: 'Print the itinerary', icon: <Printer />, onSelect: () => window.print() },
                { key: 'delete', label: 'Delete trip', icon: <Trash2 />, danger: true, onSelect: () => void deleteTrip() },
              ]}
              trigger={({ open, toggle, id }) => (
                <IconButton label="More" icon={<MoreHorizontal />} variant="secondary" onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} />
              )}
            />
          </>
        }
      />

      {/* What a printed page shows. */}
      <div className="print-only">
        <Itinerary stops={stops} mode={trip.travelMode} startDate={trip.startDate} />
        {trip.notes && <p className="mt-6 whitespace-pre-line">{trip.notes}</p>}
      </div>

      <div className="no-print grid gap-6 lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
        <div className="order-2 min-w-0 space-y-5 lg:order-1">
          <Card
            padded={false}
            title="Stops"
            description={`${stops.length} of ${MAX_TRIP_STOPS} · saved automatically`}
            actions={
              <IconButton size="sm" label="Undo the last change" icon={<Undo2 />} disabled={!history.length || save.isPending} onClick={undo} />
            }
          >
            {stops.length > 1 && (
              <div className="flex flex-wrap gap-2 border-b border-line px-5 pb-3 pt-1">
                <Button size="sm" icon={<Wand2 />} onClick={optimise} disabled={save.isPending}>
                  Shortest route
                </Button>
                <Button size="sm" icon={<CalendarRange />} onClick={splitDays} disabled={save.isPending}>
                  Plan the days for me
                </Button>
              </div>
            )}
            {stops.length === 0 ? (
              <EmptyState icon={<Sparkles />} title="Add your first stop" description="Search a destination below, or use “Add to trip” on the map and destination pages." className="py-8" />
            ) : (
              <ol ref={listRef} className="px-5 py-3">
                {days.map((day) => {
                  const dayStops = stops.map((s, i) => ({ s, i })).filter((x) => x.s.day === day);
                  const travel = dayStops.reduce((sum, { i }) => sum + (stops[i - 1]?.day === day ? (legs.get(i)?.minutes ?? 0) : 0), 0);
                  return (
                    <li key={day} className="mb-4 last:mb-0">
                      <h3 className="mb-1.5 flex items-baseline justify-between gap-2 border-b border-line pb-1 text-[12.5px] font-semibold uppercase tracking-[0.06em] text-ink-3">
                        {dayLabel(trip.startDate, day)}
                        {travel > 0 && <span className="tabular font-normal normal-case tracking-normal">{formatDuration(travel)} on the road</span>}
                      </h3>
                      {dayStops.length === 0 ? (
                        <p className="py-2 text-[12.5px] text-ink-3">A free day – nothing planned.</p>
                      ) : (
                        <ol>
                          {dayStops.map(({ s, i }) => (
                            <li key={s.id} data-stop={s.id} className="animate-enter">
                              {legs.get(i) && stops[i - 1]?.day === day && <LegRow leg={legs.get(i)!} mode={trip.travelMode} />}
                              <div
                                className={cn(
                                  'group -mx-2 flex items-start gap-3 rounded-lg px-2 py-1.5 transition-colors',
                                  selected === s.id ? 'bg-accent-soft/60' : 'hover:bg-hover/60',
                                )}
                              >
                                <button type="button" onClick={() => setSelected(s.id)} aria-label={`Show stop ${i + 1} on the map`} className="mt-0.5 rounded-full">
                                  <StopSymbol stop={s} n={i + 1} />
                                </button>
                                <div className="min-w-0 flex-1">
                                  <StopTitle stop={s} linkTo={s.destination ? paths.destination(s.destination) : undefined} />
                                  <StopWarnings stop={s} startDate={trip.startDate} />
                                  {editingNote === s.id ? (
                                    <Textarea
                                      aria-label={`Note for ${s.destination?.name ?? s.facility?.name ?? 'this stop'}`}
                                      rows={2}
                                      maxLength={300}
                                      defaultValue={s.note ?? ''}
                                      autoFocus
                                      className="mt-1.5 text-[13px]"
                                      onBlur={(e) => setNote(s, e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Escape') setEditingNote(null);
                                      }}
                                    />
                                  ) : s.note ? (
                                    <button type="button" onClick={() => setEditingNote(s.id)} className="mt-1 block text-left text-[13px] text-ink-2 hover:text-ink">
                                      {s.note}
                                    </button>
                                  ) : null}
                                  <div className="mt-1 flex flex-wrap items-center gap-1 opacity-100 transition-opacity lg:opacity-60 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                                    <Select
                                      aria-label={`Day of stop ${i + 1}`}
                                      value={s.day}
                                      onChange={(e) => setDay(s, Number(e.target.value))}
                                      className="h-8 w-[6.5rem] py-0 text-[12.5px]"
                                    >
                                      {Array.from({ length: Math.min(MAX_TRIP_DAYS, lastDay + 1) }, (_, d) => (
                                        <option key={d + 1} value={d + 1}>
                                          Day {d + 1}
                                        </option>
                                      ))}
                                    </Select>
                                    <IconButton size="sm" label="Move up" icon={<ArrowUp />} disabled={i === 0 && s.day === 1} onClick={() => move(i, -1)} />
                                    <IconButton size="sm" label="Move down" icon={<ArrowDown />} disabled={i === stops.length - 1 && s.day >= MAX_TRIP_DAYS} onClick={() => move(i, 1)} />
                                    {!s.note && editingNote !== s.id && <IconButton size="sm" label="Add a note" icon={<NotebookPen />} onClick={() => setEditingNote(s.id)} />}
                                    <IconButton size="sm" label={`Remove ${s.destination?.name ?? s.facility?.name ?? 'stop'}`} icon={<X />} onClick={() => remove(s)} />
                                  </div>
                                </div>
                              </div>
                            </li>
                          ))}
                        </ol>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
            <div className="space-y-2.5 border-t border-line px-5 py-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13px] font-medium text-ink">Add a stop</p>
                <Select aria-label="Add to day" value={targetDay} onChange={(e) => setAddDay(Number(e.target.value))} className="h-8 w-[7.5rem] py-0 text-[12.5px]">
                  {Array.from({ length: Math.min(MAX_TRIP_DAYS, lastDay + 1) }, (_, d) => (
                    <option key={d + 1} value={d + 1}>
                      to day {d + 1}
                    </option>
                  ))}
                </Select>
              </div>
              {full ? (
                <p className="text-[12.5px] text-ink-3">A trip can have at most {MAX_TRIP_STOPS} stops.</p>
              ) : (
                <>
                  <DestinationCombobox
                    value={null}
                    exclude={existing}
                    placeholder="Search a destination to add…"
                    onChange={(_id, option) => {
                      if (option) addDestination(option);
                    }}
                  />
                  <Select
                    aria-label="Add an airport, port or terminal"
                    value=""
                    onChange={(e) => {
                      const f = gateways.find((g) => g.id === Number(e.target.value));
                      if (f) addFacility(f);
                    }}
                  >
                    <option value="">Add an airport, port or terminal…</option>
                    {(['airport', 'seaport', 'terminal'] as const).map((kind) => (
                      <optgroup key={kind} label={kind === 'airport' || !stops.length ? FACILITY_KIND_LABELS[kind] : `${FACILITY_KIND_LABELS[kind]} near your stops`}>
                        {gateways
                          .filter((g) => g.kind === kind)
                          .map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                              {g.code ? ` (${g.code})` : ''}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </Select>
                  <p className="flex items-start gap-1.5 text-[12px] text-ink-3">
                    <Plane className="mt-px size-3.5 shrink-0" aria-hidden /> Add the airport or port you arrive at as the first stop – travel times then start there.
                  </p>
                </>
              )}
            </div>
          </Card>

          {trip.notes && (
            <Card title="Notes">
              <p className="whitespace-pre-line text-[13.5px] text-ink-2">{trip.notes}</p>
            </Card>
          )}
        </div>

        <div className="order-1 min-w-0 space-y-4 lg:sticky lg:top-4 lg:order-2 lg:self-start">
          <TripMap stops={stops} selected={selected} onSelect={select} className="h-72 sm:h-96 lg:h-[calc(100dvh-16rem)] lg:min-h-[26rem]" />
          {stops.length > 1 && <TripTotalsBar stops={stops} mode={trip.travelMode} />}
        </div>
      </div>

      <TripSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} trip={trip} />
      <ShareTripModal open={shareOpen} onClose={() => setShareOpen(false)} trip={trip} />
    </Page>
  );
}
