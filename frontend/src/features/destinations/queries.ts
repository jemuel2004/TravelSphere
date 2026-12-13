import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import type { DestinationDetail, DestinationSummary } from '@shared/types';
import { useToast } from '@/components/ui/feedback-context';
import { useAuth } from '@/hooks/auth';
import { api, errorMessage } from '@/services/api';

/** Loads a destination's full profile (shared with its page, so opening it afterwards is instant). */
export function useDestination(ref: number | string | undefined) {
  return useQuery({
    queryKey: ['destination', String(ref)],
    queryFn: async () => (await api.get<{ destination: DestinationDetail }>(`/api/destinations/${ref}`)).destination,
    enabled: ref !== undefined && ref !== '',
  });
}

/** The signed-in person's saved places (one cached list – every heart on every page reads from it). */
export function useFavorites() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['favorites'],
    queryFn: async () => (await api.get<{ items: DestinationSummary[] }>('/api/destinations/favorites')).items,
    enabled: !!user,
    staleTime: 60_000,
  });
  return { ...query, ids: new Set((query.data ?? []).map((d) => d.id)) };
}

/** Save / unsave a place. Visitors are asked to log in first and come back to the same page. */
export function useToggleFavorite() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const mutation = useMutation({
    mutationFn: ({ id, save }: { id: number; save: boolean; name: string }) =>
      save ? api.put<{ isFavorite: boolean }>(`/api/destinations/${id}/favorite`, {}) : api.del<{ isFavorite: boolean }>(`/api/destinations/${id}/favorite`),
    onSuccess: async (_d, { save, name }) => {
      toast.success(save ? `${name} saved to your places.` : `${name} removed from your places.`);
      await qc.invalidateQueries({ predicate: (q) => ['favorites', 'destination', 'map-points', 'my-summary'].includes(String(q.queryKey[0])) });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const toggle = (id: number, name: string, saved: boolean) => {
    if (!user) {
      toast.info('Log in to save places and plan trips.');
      void navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      return;
    }
    mutation.mutate({ id, save: !saved, name });
  };
  return { toggle, pending: mutation.isPending, pendingId: mutation.isPending ? mutation.variables?.id : undefined, pendingSave: mutation.variables?.save };
}
