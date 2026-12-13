import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Printer, Route } from 'lucide-react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { TRAVEL_MODE_LABELS } from '@shared/constants';
import type { TripDetail } from '@shared/types';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Page, PageHeader } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingPage } from '@/components/ui/States';
import { useAuth } from '@/hooks/auth';
import { api, errorMessage } from '@/services/api';
import { TripMap } from './TripMap';
import { Itinerary, TripTotalsBar } from './TripParts';
import { dayLabel, toStopsInput } from './tripUtils';

/** A trip someone shared by link: read-only, with a button to copy it into your own trips. */
export default function SharedTripPage() {
  const { shareId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: trip, isLoading, error } = useQuery({
    queryKey: ['shared-trip', shareId],
    queryFn: async () => (await api.get<{ trip: TripDetail }>(`/api/trips/shared/${shareId}`)).trip,
    retry: false,
  });

  const copy = useMutation({
    mutationFn: async (t: TripDetail) => {
      // Places that are no longer listed cannot be added to a new plan.
      const stops = t.stops.filter((s) => (s.destination ? s.destination.isPublished : !!s.facility));
      const created = (await api.post<{ trip: TripDetail }>('/api/trips', { name: `${t.name} (copy)`.slice(0, 120), travelMode: t.travelMode, startDate: t.startDate })).trip;
      if (stops.length) await api.put(`/api/trips/${created.id}/stops`, toStopsInput(stops));
      return { created, skipped: t.stops.length - stops.length };
    },
    onSuccess: async ({ created, skipped }) => {
      await qc.invalidateQueries({ predicate: (q) => ['trips', 'my-summary'].includes(String(q.queryKey[0])) });
      toast.success(skipped ? `Copied to your trips (${skipped} place${skipped === 1 ? ' is' : 's are'} no longer listed and were left out).` : 'Copied to your trips – make it your own.');
      void navigate(`/trips/${created.id}`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (isLoading) return <LoadingPage />;
  if (error || !trip) {
    return (
      <Page>
        {(error as { status?: number } | null)?.status === 404 ? (
          <EmptyState
            icon={<Route />}
            title="This trip is not shared any more"
            description="The link was switched off by its owner, or the trip was deleted."
            action={<LinkButton to="/destinations">Explore destinations</LinkButton>}
          />
        ) : (
          <ErrorState error={error} />
        )}
      </Page>
    );
  }

  return (
    <Page wide>
      <PageHeader
        documentTitle={trip.name}
        eyebrow={<span className="text-[12.5px] font-medium text-ink-3">A trip shared by {trip.owner.fullName}</span>}
        title={trip.name}
        description={
          <span className="flex flex-wrap gap-x-3">
            <span>{TRAVEL_MODE_LABELS[trip.travelMode]}</span>
            {trip.startDate && <span>From {dayLabel(trip.startDate, 1).replace('Day 1 · ', '')}</span>}
            <span>
              {trip.stops.length} stop{trip.stops.length === 1 ? '' : 's'}
            </span>
          </span>
        }
        actions={
          <>
            <Button icon={<Printer />} onClick={() => window.print()}>
              Print
            </Button>
            {trip.isOwner ? (
              <LinkButton to={`/trips/${trip.id}`} variant="primary">
                Open in the planner
              </LinkButton>
            ) : user ? (
              <Button variant="primary" icon={<Copy />} loading={copy.isPending} onClick={() => copy.mutate(trip)}>
                Copy to my trips
              </Button>
            ) : (
              <LinkButton to={`/login?next=${encodeURIComponent(location.pathname)}`} variant="primary" icon={<Copy />}>
                Log in to copy this trip
              </LinkButton>
            )}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <Card title="Itinerary" className="order-2 lg:order-1">
          {trip.stops.length ? (
            <Itinerary stops={trip.stops} mode={trip.travelMode} startDate={trip.startDate} linkFor={(s) => (s.destination?.isPublished ? `/destinations/${s.destination.slug}` : undefined)} />
          ) : (
            <p className="text-[13.5px] text-ink-3">No stops yet.</p>
          )}
        </Card>
        <div className="no-print order-1 min-w-0 space-y-4 lg:sticky lg:top-4 lg:order-2 lg:self-start">
          <TripMap stops={trip.stops} className="h-72 sm:h-96 lg:h-[calc(100dvh-16rem)] lg:min-h-[26rem]" />
          {trip.stops.length > 1 && <TripTotalsBar stops={trip.stops} mode={trip.travelMode} />}
        </div>
      </div>
    </Page>
  );
}
