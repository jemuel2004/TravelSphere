import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Link2, Map as MapIcon, MapPinned, Plus, Route, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { TRAVEL_MODE_LABELS } from '@shared/constants';
import type { TripSummary } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { Button, IconButton, LinkButton } from '@/components/ui/Button';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Page, PageHeader } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useRemoval } from '@/hooks/motion';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';
import { useMyTrips } from './queries';
import { TripSettingsModal } from './TripSettingsModal';
import { dayDate } from './tripUtils';

function tripDates(t: TripSummary): string | null {
  if (!t.startDate) return null;
  const end = dayDate(t.startDate, t.days)!;
  const pad = (n: number) => String(n).padStart(2, '0');
  return fmt.dateRange(t.startDate, `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`);
}

/** Public Portal → My trips: the signed-in person's trip plans. */
export default function TripsPage() {
  const { data, isLoading, error, refetch } = useMyTrips();
  const [creating, setCreating] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const removal = useRemoval();
  const remove = useMutation({
    mutationFn: (t: TripSummary) =>
      removal.run(
        t.id,
        () => api.del(`/api/trips/${t.id}`),
        () => qc.invalidateQueries({ predicate: (q) => ['trips', 'my-summary'].includes(String(q.queryKey[0])) }),
      ),
    onSuccess: () => toast.success('Trip deleted.'),
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <Page>
      <PageHeader
        title="My trips"
        description="Plan the order of your stops, see how long the travel takes, and share the plan with your travel companions."
        actions={
          <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
            New trip
          </Button>
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : !data?.length ? (
        <EmptyState
          icon={<Route />}
          title="No trips yet"
          description="Start a trip here, or tap “Add to trip” on any destination."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
                Plan a trip
              </Button>
              <LinkButton to="/map" icon={<MapIcon />}>
                Explore the map
              </LinkButton>
            </div>
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {data.map((t, i) => (
            <Reveal as="li" key={t.id} delay={(i % 2) * 70} className={removal.isExiting(t.id) ? 'animate-exit' : undefined}>
              <div className="relative flex h-full flex-col rounded-xl border border-line bg-surface p-5 shadow-xs transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 text-[16px] font-semibold leading-snug text-ink">
                    <Link to={`/trips/${t.id}`} className="after:absolute after:inset-0 after:rounded-xl hover:text-accent-ink">
                      {t.name}
                    </Link>
                  </h2>
                  <IconButton
                    size="sm"
                    label={`Delete ${t.name}`}
                    icon={<Trash2 />}
                    className="relative z-10 -mr-1.5 -mt-1"
                    onClick={() =>
                      void confirm({ title: `Delete “${t.name}”?`, message: 'The plan and its share link are deleted.', confirmLabel: 'Delete', tone: 'danger' }).then(
                        (ok) => ok && remove.mutate(t),
                      )
                    }
                  />
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
                  <span className="inline-flex items-center gap-1">
                    <MapPinned className="size-3.5 text-ink-3" aria-hidden /> {fmt.plural(t.stopCount, 'stop')}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="size-3.5 text-ink-3" aria-hidden /> {tripDates(t) ?? fmt.plural(t.days, 'day')}
                  </span>
                  <span className="text-ink-3">{TRAVEL_MODE_LABELS[t.travelMode]}</span>
                </p>
                {t.preview.length > 0 && (
                  <p className="mt-3 line-clamp-2 text-[13px] text-ink-3">
                    {t.preview.join(' → ')}
                    {t.stopCount > t.preview.length && ' …'}
                  </p>
                )}
                <div className="mt-auto flex items-center gap-2 pt-4 text-[12px] text-ink-3">
                  {t.isPublic && (
                    <Badge tone="info" icon={<Link2 />}>
                      Shared
                    </Badge>
                  )}
                  <span>Changed {fmt.relative(t.updatedAt)}</span>
                </div>
              </div>
            </Reveal>
          ))}
        </ul>
      )}
      <TripSettingsModal open={creating} onClose={() => setCreating(false)} />
    </Page>
  );
}
