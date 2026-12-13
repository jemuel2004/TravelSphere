import { CalendarHeart, MapPin, Navigation, Ticket } from 'lucide-react';
import { Link } from 'react-router';
import { formatDistance } from '@shared/geo';
import type { DestinationSummary } from '@shared/types';
import { cn } from '@/components/ui/cn';
import { FavoriteButton } from '@/features/destinations/favorites';
import { feeText, monthRanges } from '@/lib/destinations';
import { usePaths } from '@/lib/area';
import { CategoryBadge, GradeBadge, PublishStatusBadge } from './Badges';
import { DestinationImage } from './DestinationCover';
import { Stars } from './StarRating';

/**
 * A destination as a postcard: the picture inset in a paper frame with its category tag and accessibility stamp, then
 * the name, place and summary, and – below a dashed tear line – rating, fee and best months.
 */
export function DestinationCard({
  destination: d,
  heading: Heading = 'h3',
  className,
  showStatus,
}: {
  destination: DestinationSummary;
  heading?: 'h2' | 'h3';
  className?: string;
  /** Show the publishing status (Admin Panel). */
  showStatus?: boolean;
}) {
  const paths = usePaths();
  const months = monthRanges(d.bestMonths);
  const fee = feeText(d.entranceFee);
  return (
    <article
      className={cn(
        'group relative flex h-full flex-col rounded-xl border border-line bg-surface p-2 shadow-sm transition-[box-shadow,transform] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:-translate-y-1 hover:shadow-lg',
        className,
      )}
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-[15px] bg-subtle">
        <DestinationImage cover={d.cover} category={d.category} alt="" className="transition-transform duration-700 ease-out group-hover:scale-[1.06]" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/50 to-transparent" aria-hidden />
        <CategoryBadge category={d.category} className="absolute left-2.5 top-2.5 shadow-sm" />
        <GradeBadge grade={d.access.grade} score={d.access.score} provisional={d.access.provisional} className="absolute bottom-2.5 left-2.5 drop-shadow" />
        {d.distanceM != null && (
          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-0.5 text-[12px] font-semibold text-white backdrop-blur-sm">
            <Navigation className="size-3" aria-hidden /> {formatDistance(d.distanceM)}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col px-2.5 pb-1.5 pt-3">
        {showStatus && d.status !== 'published' && (
          <div className="mb-1.5">
            <PublishStatusBadge status={d.status} />
          </div>
        )}
        <Heading className="font-display text-[18px] font-semibold leading-snug text-ink">
          {/* The whole card is the link (the heart above stays its own button). */}
          <Link to={paths.destination(d)} className="outline-none after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-accent group-hover:text-accent-ink">
            {d.name}
          </Link>
        </Heading>
        <p className="mt-1 flex items-center gap-1 text-[13px] font-medium text-ink-3">
          <MapPin className="size-3.5 shrink-0 text-accent-ink" aria-hidden />
          <span className="truncate">
            {d.municipality}, {d.province}
          </span>
        </p>
        <p className="mt-2 line-clamp-2 text-[13.5px] leading-relaxed text-ink-2">{d.summary}</p>
        <div className="mt-auto pt-3" />
        <div className="ticket-tear flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2.5 text-[12.5px] text-ink-3">
          <span className="inline-flex items-center gap-1.5">
            <Stars value={d.ratingAvg} size="sm" />
            {d.ratingCount > 0 ? <span className="tabular">({d.ratingCount})</span> : <span>No reviews</span>}
          </span>
          {fee && (
            <span className="inline-flex items-center gap-1">
              <Ticket className="size-3.5" aria-hidden /> {fee}
            </span>
          )}
          {months && (
            <span className="inline-flex items-center gap-1" title="Best months to visit">
              <CalendarHeart className="size-3.5" aria-hidden /> {months}
            </span>
          )}
        </div>
      </div>
      <FavoriteButton id={d.id} name={d.name} className="absolute right-4 top-4 z-[1]" />
    </article>
  );
}
