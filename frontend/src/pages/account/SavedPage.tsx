import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Heart, Route } from 'lucide-react';
import { useNavigate } from 'react-router';
import { DESTINATION_THEME_LABELS, DESTINATION_THEMES, CATEGORY_THEME, MAX_TRIP_STOPS, type DestinationTheme } from '@shared/constants';
import type { DestinationSummary, TripDetail } from '@shared/types';
import { DestinationCard } from '@/components/domain/DestinationCard';
import { Button, LinkButton } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Page, PageHeader, Tabs } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useFavorites } from '@/features/destinations/queries';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';

type ThemeFilter = 'all' | DestinationTheme;

/** Public Portal → Saved places: the destinations you hearted, by theme, and a quick way to turn them into a trip. */
export default function SavedPage() {
  const { data, isLoading, error, refetch } = useFavorites();
  const [theme, setTheme] = useState<ThemeFilter>('all');
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();

  const items = useMemo(() => data ?? [], [data]);
  const counts = useMemo(() => {
    const c: Partial<Record<DestinationTheme, number>> = {};
    for (const d of items) c[CATEGORY_THEME[d.category]] = (c[CATEGORY_THEME[d.category]] ?? 0) + 1;
    return c;
  }, [items]);
  const shown = theme === 'all' ? items : items.filter((d) => CATEGORY_THEME[d.category] === theme);
  const themes = DESTINATION_THEMES.filter((t) => counts[t]);

  const makeTrip = useMutation({
    mutationFn: async (places: DestinationSummary[]) => {
      const name = theme === 'all' ? 'My saved places' : `${DESTINATION_THEME_LABELS[theme]} – saved places`;
      const trip = (await api.post<{ trip: TripDetail }>('/api/trips', { name, travelMode: 'car' })).trip;
      await api.put(`/api/trips/${trip.id}/stops`, { stops: places.slice(0, MAX_TRIP_STOPS).map((d) => ({ destinationId: d.id, day: 1 })) });
      return { trip, left: Math.max(0, places.length - MAX_TRIP_STOPS) };
    },
    onSuccess: async ({ trip, left }) => {
      await qc.invalidateQueries({ predicate: (q) => ['trips', 'my-summary'].includes(String(q.queryKey[0])) });
      toast.success(
        left
          ? `Trip created with the first ${MAX_TRIP_STOPS} places (a trip holds at most ${MAX_TRIP_STOPS}). Put them in order with “Shortest route”.`
          : 'Trip created – put the places in order with “Shortest route” or let it plan the days.',
      );
      void navigate(`/trips/${trip.id}`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <Page wide>
      <PageHeader
        title="Saved places"
        description={items.length ? `${fmt.plural(items.length, 'place')} you saved. Tap a heart to remove one.` : 'Places you save with the heart appear here.'}
        actions={
          shown.length > 1 && (
            <Button variant="primary" icon={<Route />} loading={makeTrip.isPending} onClick={() => makeTrip.mutate(shown)}>
              Make a trip of {theme === 'all' ? 'them' : 'these'}
            </Button>
          )
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-80" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Heart />}
          title="No saved places yet"
          description="Tap the heart on any destination to keep it here – then turn your list into a trip."
          action={
            <>
              <LinkButton to="/destinations" variant="primary">
                Explore destinations
              </LinkButton>
              <LinkButton to="/map">Open the map</LinkButton>
            </>
          }
        />
      ) : (
        <>
          {themes.length > 1 && (
            <Tabs<ThemeFilter>
              className="mb-5"
              label="Filter by theme"
              value={theme}
              onChange={setTheme}
              tabs={[
                { value: 'all', label: 'All', count: items.length },
                ...themes.map((t) => ({ value: t, label: DESTINATION_THEME_LABELS[t], count: counts[t] })),
              ]}
            />
          )}
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {shown.map((d, i) => (
              <Reveal as="li" key={d.id} delay={(i % 4) * 60} className="h-full">
                <DestinationCard destination={d} heading="h2" />
              </Reveal>
            ))}
          </ul>
        </>
      )}
    </Page>
  );
}
