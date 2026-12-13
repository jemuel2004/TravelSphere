import { ArrowRight, CalendarHeart, MapPin, Navigation, Ticket } from 'lucide-react';
import { FACILITY_KIND_LABELS, GATEWAY_KINDS } from '@shared/constants';
import { formatDistance, formatDuration } from '@shared/geo';
import { CategoryBadge, GradeBadge, PublishStatusBadge } from '@/components/domain/Badges';
import { DestinationImage } from '@/components/domain/DestinationCover';
import { Stars } from '@/components/domain/StarRating';
import { LinkButton } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/States';
import { FavoriteButton } from '@/features/destinations/favorites';
import { useDestination } from '@/features/destinations/queries';
import { AddToTrip } from '@/features/trips/AddToTrip';
import { usePaths } from '@/lib/area';
import { FACILITY_ICONS, feeText, monthRanges } from '@/lib/destinations';

/** A destination in the map's side panel: picture, grade, rating, the nearest gateway, and what to do next. */
export function DestinationQuickView({ id }: { id: number }) {
  const paths = usePaths();
  const { data: d, isLoading, error, refetch } = useDestination(id);
  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="aspect-[16/9] w-full" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    );
  }
  if (error || !d) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const fee = feeText(d.entranceFee);
  const months = monthRanges(d.bestMonths);
  const gateway = d.nearestFacilities.filter((n) => GATEWAY_KINDS.includes(n.kind)).sort((a, b) => a.minutes - b.minutes)[0];
  const GatewayIcon = gateway ? FACILITY_ICONS[gateway.kind] : null;
  return (
    <div className="space-y-4">
      <div className="relative aspect-[16/9] overflow-hidden rounded-lg bg-subtle">
        <DestinationImage cover={d.cover} category={d.category} alt={d.name} sizes="368px" eager />
        <GradeBadge grade={d.access.grade} score={d.access.score} provisional={d.access.provisional} className="absolute bottom-2.5 left-2.5" />
        {d.status === 'published' && <FavoriteButton id={d.id} name={d.name} saved={d.isFavorite} className="absolute right-2 top-2" />}
      </div>
      <div>
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
          <CategoryBadge category={d.category} />
          {d.status !== 'published' && <PublishStatusBadge status={d.status} />}
        </div>
        <h3 className="text-[17px] font-semibold leading-snug text-ink">{d.name}</h3>
        <p className="mt-0.5 flex items-center gap-1 text-[13px] text-ink-3">
          <MapPin className="size-3.5 shrink-0" aria-hidden /> {d.municipality}, {d.province}
        </p>
      </div>
      <p className="line-clamp-3 text-[13.5px] text-ink-2">{d.summary}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <Stars value={d.ratingAvg} size="sm" />
          {d.ratingCount > 0 ? <span className="tabular">({d.ratingCount})</span> : <span className="text-ink-3">No reviews yet</span>}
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
      {gateway && GatewayIcon && (
        <div className="flex items-center gap-2.5 rounded-md bg-subtle p-2.5 text-[13px]">
          <GatewayIcon className="size-4 shrink-0 text-ink-3" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-ink">{gateway.facility.name}</span>
            <span className="block text-[12px] text-ink-3">Nearest {FACILITY_KIND_LABELS[gateway.kind].toLowerCase()}</span>
          </span>
          <span className="tabular shrink-0 text-right text-[12.5px] text-ink-2">
            {formatDistance(gateway.distanceM)}
            <span className="block text-[11.5px] text-ink-3">≈ {formatDuration(gateway.minutes)}</span>
          </span>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <LinkButton to={paths.destination(d)} variant="primary" iconRight={<ArrowRight />}>
          View details
        </LinkButton>
        {d.status === 'published' && <AddToTrip destinationId={d.id} name={d.name} />}
        <a
          href={`https://www.google.com/maps/dir/?api=1&destination=${d.latitude},${d.longitude}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-accent-ink hover:bg-accent-soft"
        >
          <Navigation className="size-4" aria-hidden /> Directions
        </a>
      </div>
    </div>
  );
}
