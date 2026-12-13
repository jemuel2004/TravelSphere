import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { DESTINATION_CATEGORY_LABELS } from '@shared/constants';
import type { DestinationSummary, Paginated } from '@shared/types';
import { GradeBadge, PublishStatusBadge } from '@/components/domain/Badges';
import { DestinationImage } from '@/components/domain/DestinationCover';
import { ErrorState, LoadingRows } from '@/components/ui/States';
import { api } from '@/services/api';

/** The destinations in a group the user tapped on the map – picture, name and place; tap one to open it. */
export function ClusterList({ ids, status, onPick }: { ids: number[]; status?: string; onPick: (id: number) => void }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['cluster-destinations', status ?? 'published', ids],
    queryFn: () => api.get<Paginated<DestinationSummary>>('/api/destinations', { ids: ids.join(','), status, pageSize: 100 }),
  });
  if (isLoading) return <LoadingRows rows={Math.min(ids.length, 4)} />;
  if (error || !data) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-ink-3">Tap a destination to see it. It is highlighted on the map.</p>
      <ul className="-mx-1.5 space-y-0.5">
        {data.items.map((d, i) => (
          <li key={d.id} className="animate-enter" style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}>
            <button
              type="button"
              onClick={() => onPick(d.id)}
              className="flex w-full items-center gap-3 rounded-lg p-1.5 text-left transition-colors hover:bg-hover focus-visible:bg-hover"
            >
              <span className="relative size-14 shrink-0 overflow-hidden rounded-md bg-subtle">
                <DestinationImage cover={d.cover} category={d.category} alt="" sizes="56px" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold text-ink">{d.name}</span>
                <span className="block truncate text-[12.5px] text-ink-2">
                  {DESTINATION_CATEGORY_LABELS[d.category]} · {d.municipality}
                </span>
                <span className="mt-1 flex items-center gap-1.5">
                  <GradeBadge grade={d.access.grade} score={d.access.score} provisional={d.access.provisional} size="sm" />
                  {d.status !== 'published' && <PublishStatusBadge status={d.status} />}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {data.items.length < ids.length && <p className="text-[12.5px] text-ink-3">Some destinations in this group are not shown here.</p>}
    </div>
  );
}
