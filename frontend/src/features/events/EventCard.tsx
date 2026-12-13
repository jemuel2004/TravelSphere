import { MapPin, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import type { EventSummary } from '@shared/types';
import { EventCategoryBadge, PublishStatusBadge } from '@/components/domain/Badges';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/components/ui/cn';
import { usePaths } from '@/lib/area';
import { fmt, toDate } from '@/lib/format';
import { hasEnded, isHappening } from './calendar';

/** The first day of an event as a small calendar leaf. */
export function EventDateBadge({ iso, className }: { iso: string; className?: string }) {
  const d = toDate(iso);
  return (
    <span className={cn('grid w-14 shrink-0 place-items-center rounded-lg border border-line bg-subtle py-2 text-center leading-tight', className)} aria-hidden>
      <span className="text-[11px] font-semibold uppercase text-accent-ink">{d.toLocaleString('en-PH', { month: 'short' })}</span>
      <span className="font-display text-[21px] font-semibold text-ink">{d.getDate()}</span>
    </span>
  );
}

/** An event as an admission ticket: the date on a stub, a dashed tear line, then the festival itself. */
export function EventCard({ event: e, heading: Heading = 'h3', showStatus }: { event: EventSummary; heading?: 'h2' | 'h3'; showStatus?: boolean }) {
  const paths = usePaths();
  const now = isHappening(e);
  const ended = hasEnded(e);
  const start = toDate(e.startsOn);
  return (
    // The shadow is a filter on the link, so it follows the notches of the ticket inside.
    <Link
      to={paths.event(e)}
      className={cn('group block h-full rounded-xl drop-shadow-sm transition-[filter,transform] duration-200 hover:-translate-y-0.5 hover:drop-shadow-lg', ended && 'opacity-75')}
    >
      <div className="ticket-stub flex h-full overflow-hidden rounded-xl border border-line bg-surface">
        <div
          className={cn(
            'flex w-[5.25rem] shrink-0 flex-col items-center justify-center border-r-2 border-dashed border-line-strong px-2 py-4 text-center',
            now ? 'bg-success-soft text-success-ink' : ended ? 'bg-subtle text-ink-3' : 'bg-accent-soft text-accent-ink',
          )}
          aria-hidden
        >
          <span className="text-[12px] font-bold uppercase tracking-[0.14em]">{start.toLocaleString('en-PH', { month: 'short' })}</span>
          <span className="tabular font-display text-[34px] font-semibold leading-tight text-ink">{start.getDate()}</span>
          <span className="text-[11.5px] font-medium text-ink-3">{start.toLocaleString('en-PH', { weekday: 'long' })}</span>
        </div>
        <div className="min-w-0 flex-1 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <EventCategoryBadge category={e.category} />
            {now && (
              <Badge tone="success" icon={<Sparkles />}>
                Happening now
              </Badge>
            )}
            {ended && <Badge>Ended</Badge>}
            {showStatus && e.status !== 'published' && <PublishStatusBadge status={e.status} />}
          </div>
          <Heading className="mt-2 font-display text-[18px] font-semibold leading-snug text-ink group-hover:text-accent-ink">{e.title}</Heading>
          <p className="tabular mt-1 text-[13px] text-ink-2">{fmt.dateRange(e.startsOn, e.endsOn)}</p>
          <p className="mt-0.5 flex items-center gap-1 text-[13px] font-medium text-ink-3">
            <MapPin className="size-3.5 shrink-0 text-accent-ink" aria-hidden />
            <span className="truncate">
              {e.locationName}, {e.province}
            </span>
          </p>
          <p className="mt-2 line-clamp-2 text-[13.5px] leading-relaxed text-ink-2">{e.summary}</p>
        </div>
      </div>
    </Link>
  );
}
