import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Plus, Route } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import type { TripDetail } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Menu } from '@/components/ui/Menu';
import { useAuth } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';
import { useMyTrips } from './queries';

/**
 * "Add to trip": a menu of the person's trips plus "New trip". Visitors are asked to log in first and come back to
 * the same page.
 */
export function AddToTrip({ destinationId, name, size = 'md', block }: { destinationId: number; name: string; size?: 'sm' | 'md'; block?: boolean }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const qc = useQueryClient();
  const trips = useMyTrips();

  const add = useMutation({
    mutationFn: async (tripId: number | null) =>
      tripId === null
        ? (await api.post<{ trip: TripDetail }>('/api/trips', { name: `Trip to ${name}`.slice(0, 100), travelMode: 'car', destinationId })).trip
        : (await api.post<{ trip: TripDetail }>(`/api/trips/${tripId}/stops`, { destinationId })).trip,
    onSuccess: async (trip, tripId) => {
      qc.setQueryData(['trip', trip.id], trip);
      await qc.invalidateQueries({ queryKey: ['trips'] });
      await qc.invalidateQueries({ queryKey: ['my-summary'] });
      if (tripId === null) {
        toast.success(`New trip created with ${name}.`);
        void navigate(`/trips/${trip.id}`);
      } else {
        toast.success(`${name} added to “${trip.name}”.`);
      }
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (!user) {
    return (
      <Button
        size={size}
        block={block}
        icon={<Route />}
        onClick={() => {
          toast.info('Log in to plan trips and save places.');
          void navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
        }}
      >
        Add to trip
      </Button>
    );
  }

  const list = trips.data ?? [];
  return (
    <Menu
      align="start"
      className={block ? 'w-full' : undefined}
      header={<p className="text-[12.5px] font-medium text-ink-3">Add {name} to …</p>}
      items={[
        ...list.slice(0, 8).map((t) => ({
          key: `trip-${t.id}`,
          icon: <Route />,
          label: (
            <span className="min-w-0">
              <span className="block truncate">{t.name}</span>
              <span className="block text-[12px] text-ink-3">{t.stopCount ? fmt.plural(t.stopCount, 'stop') : 'No stops yet'}</span>
            </span>
          ),
          onSelect: () => add.mutate(t.id),
        })),
        ...(list.length ? (['divider'] as const) : []),
        { key: 'new', icon: <Plus />, label: 'New trip', onSelect: () => add.mutate(null) },
      ]}
      trigger={({ open, toggle, id }) => (
        <Button
          size={size}
          block={block}
          icon={<Route />}
          iconRight={<ChevronDown />}
          loading={add.isPending}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={toggle}
        >
          Add to trip
        </Button>
      )}
    />
  );
}
