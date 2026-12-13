import { CalendarRange, CircleAlert, Plane, Route, Timer, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { TRAVEL_MODE_LABELS, type TravelMode } from '@shared/constants';
import { formatDistance, formatDuration } from '@shared/geo';
import { tripTotals, type TripLeg } from '@shared/trips';
import type { TripStopDTO } from '@shared/types';
import { GradeBadge } from '@/components/domain/Badges';
import { cn } from '@/components/ui/cn';
import { FACILITY_ICONS } from '@/lib/destinations';
import { dayDate, dayLabel, legsByStop, locatedStops, stopName, stopPoint, stopWarnings } from './tripUtils';

/** Distance, travel time, days and long legs of the whole trip. */
export function TripTotalsBar({ stops, mode, className }: { stops: TripStopDTO[]; mode: TravelMode; className?: string }) {
  const located = locatedStops(stops);
  const plannedDays = Math.max(1, ...stops.map((s) => s.day));
  const totals = tripTotals(
    located.map((s) => stopPoint(s)!),
    mode,
    plannedDays,
  );
  const items = [
    { icon: <Route />, label: 'Distance', value: formatDistance(totals.distanceM) },
    { icon: <Timer />, label: `Travel by ${TRAVEL_MODE_LABELS[mode].toLowerCase()}`, value: formatDuration(totals.minutes) },
    { icon: <CalendarRange />, label: 'Days planned', value: String(plannedDays) },
  ];
  return (
    <div className={cn('space-y-2', className)}>
      <dl className="grid grid-cols-3 gap-2">
        {items.map((i) => (
          <div key={i.label} className="rounded-lg bg-subtle px-3 py-2.5">
            <dt className="flex items-center gap-1 truncate text-[11.5px] text-ink-3 [&_svg]:size-3.5 [&_svg]:shrink-0">
              {i.icon}
              <span className="truncate">{i.label}</span>
            </dt>
            <dd className="tabular mt-0.5 text-[15px] font-semibold text-ink">{i.value}</dd>
          </div>
        ))}
      </dl>
      {totals.longLegs > 0 && (
        <p className="flex items-start gap-1.5 text-[12.5px] text-warning-ink">
          <Plane className="mt-px size-3.5 shrink-0" aria-hidden />
          {totals.longLegs === 1 ? 'One leg is' : `${totals.longLegs} legs are`} too long to drive in a day – plan a flight or a ferry.
        </p>
      )}
      {totals.suggestedDays > plannedDays && (
        <p className="flex items-start gap-1.5 text-[12.5px] text-ink-3">
          <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
          The travel alone needs about {totals.suggestedDays} days at a relaxed pace.
        </p>
      )}
      <p className="text-[11.5px] text-ink-3">Estimates from straight-line distances – roads, ferries and traffic add time.</p>
    </div>
  );
}

/** The leg arriving at a stop: distance and estimated time, flagged when it needs a flight or a ferry. */
export function LegRow({ leg, mode }: { leg: TripLeg; mode: TravelMode }) {
  return (
    <div className={cn('flex items-center gap-2 py-1 pl-[13px] text-[12px]', leg.long ? 'text-warning-ink' : 'text-ink-3')}>
      <span className="h-5 border-l-2 border-dashed border-line-strong" aria-hidden />
      <span className="tabular">
        {formatDistance(leg.distanceM)} · ~{formatDuration(leg.minutes)} by {TRAVEL_MODE_LABELS[mode].toLowerCase()}
      </span>
      {leg.long && (
        <span className="inline-flex items-center gap-1 font-medium">
          <Plane className="size-3.5" aria-hidden /> flight or ferry
        </span>
      )}
    </div>
  );
}

export function StopSymbol({ stop, n }: { stop: TripStopDTO; n: number }) {
  return (
    <span className={cn('trip-stop shrink-0', stop.facility && 'is-facility')} aria-hidden>
      {n}
    </span>
  );
}

export function StopTitle({ stop, linkTo }: { stop: TripStopDTO; linkTo?: string }) {
  const Icon = stop.facility ? FACILITY_ICONS[stop.facility.kind] : null;
  const name = stopName(stop);
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-[14px] font-medium leading-snug text-ink">
        {Icon && <Icon className="size-3.5 shrink-0 text-ink-3" aria-hidden />}
        {linkTo ? (
          <Link to={linkTo} className="truncate hover:text-accent-ink hover:underline">
            {name}
          </Link>
        ) : (
          <span className="truncate">{name}</span>
        )}
        {stop.facility?.code && <span className="shrink-0 text-[12px] font-normal text-ink-3">{stop.facility.code}</span>}
      </p>
      {stop.destination && (
        <p className="flex items-center gap-1.5 truncate text-[12.5px] text-ink-3">
          <GradeBadge grade={stop.destination.access.grade} provisional={stop.destination.access.provisional} size="sm" />
          {stop.destination.municipality}, {stop.destination.province}
        </p>
      )}
      {!stop.destination && !stop.facility && <p className="text-[12.5px] text-ink-3">This place was removed from TravelSphere.</p>}
    </div>
  );
}

export function StopWarnings({ stop, startDate }: { stop: TripStopDTO; startDate: string | null }) {
  const warnings = stopWarnings(stop, dayDate(startDate, stop.day));
  if (!warnings.length) return null;
  return (
    <ul className="mt-1 space-y-0.5">
      {warnings.map((w) => (
        <li key={w.text} className={cn('flex items-start gap-1 text-[12px]', w.tone === 'danger' ? 'text-danger-ink' : 'text-warning-ink')}>
          <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden /> {w.text}
        </li>
      ))}
    </ul>
  );
}

/** A read-only itinerary by day (shared trips, printing). */
export function Itinerary({ stops, mode, startDate, linkFor }: { stops: TripStopDTO[]; mode: TravelMode; startDate: string | null; linkFor?: (s: TripStopDTO) => string | undefined }) {
  const legs = legsByStop(stops, mode);
  const days = [...new Set(stops.map((s) => s.day))];
  return (
    <ol className="space-y-5">
      {days.map((day) => (
        <li key={day}>
          <h3 className="mb-2 text-[12.5px] font-semibold uppercase tracking-[0.06em] text-ink-3">{dayLabel(startDate, day)}</h3>
          <ol>
            {stops.map((s, i) =>
              s.day !== day ? null : (
                <li key={s.id}>
                  {legs.get(i) && stops[i - 1]?.day === day && <LegRow leg={legs.get(i)!} mode={mode} />}
                  <div className="flex items-start gap-3 py-1">
                    <StopSymbol stop={s} n={i + 1} />
                    <div className="min-w-0 flex-1">
                      <StopTitle stop={s} linkTo={linkFor?.(s)} />
                      <StopWarnings stop={s} startDate={startDate} />
                      {s.note && <p className="mt-1 whitespace-pre-line text-[13px] text-ink-2">{s.note}</p>}
                    </div>
                  </div>
                </li>
              ),
            )}
          </ol>
        </li>
      ))}
    </ol>
  );
}
