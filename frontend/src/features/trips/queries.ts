import { useQuery } from '@tanstack/react-query';
import type { TripSummary } from '@shared/types';
import { useAuth } from '@/hooks/auth';
import { api } from '@/services/api';

/** The signed-in person's trips (newest first). */
export function useMyTrips(enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['trips'],
    queryFn: async () => (await api.get<{ items: TripSummary[] }>('/api/trips')).items,
    enabled: enabled && !!user,
  });
}
