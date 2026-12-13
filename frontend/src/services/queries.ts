import { useQuery } from '@tanstack/react-query';
import { FACILITY_KINDS, type ContentType, type FacilityKind } from '@shared/constants';
import { canEditContent } from '@shared/permissions';
import type { AdminSummary, DestinationOption, FacilityPoint, LayerDTO, MySummary, PublicConfig } from '@shared/types';
import { useAuth } from '@/hooks/auth';
import { useArea } from '@/lib/area';
import { api } from './api';

/**
 * In the Admin Panel, staff who manage a content type also see its drafts (e.g. a destination being prepared can be
 * linked from a guide). Everywhere else only published content is requested.
 */
export function useStatusScope(type: ContentType): 'all' | undefined {
  const area = useArea();
  const { user } = useAuth();
  return area === 'admin' && canEditContent(user?.role, type) ? 'all' : undefined;
}

/** Shared reference-data queries (cached and reused across pages). */
export function useLayers() {
  const status = useStatusScope('layers');
  return useQuery({
    queryKey: ['layers', status ?? 'published'],
    queryFn: async () => (await api.get<{ items: LayerDTO[] }>('/api/layers', { status })).items,
    staleTime: 5 * 60_000,
  });
}

/** A facility as the map and the trip planner need it. */
export interface FacilityPin {
  id: number;
  latitude: number;
  longitude: number;
  kind: FacilityKind;
  name: string;
  code: string | null;
}

/** Active facilities (airports, ports, terminals, hospitals …) for the map and the trip planner – a compact list of thousands. */
export function useFacilities(enabled = true) {
  return useQuery({
    queryKey: ['facilities', 'points'],
    queryFn: async () =>
      (await api.get<{ items: FacilityPoint[] }>('/api/facilities/points')).items.map(
        ([id, latitude, longitude, kind, name, code]): FacilityPin => ({ id, latitude, longitude, kind: FACILITY_KINDS[kind] ?? 'airport', name, code }),
      ),
    staleTime: 10 * 60_000,
    enabled,
  });
}

/** Destination search for pickers (name, municipality; similar spellings match too). */
export function useDestinationOptions(q: string, enabled = true) {
  return useQuery({
    queryKey: ['destination-options', q],
    queryFn: async () => (await api.get<{ items: DestinationOption[] }>('/api/destinations/options', { q: q || undefined })).items,
    staleTime: 60_000,
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useStaff(enabled: boolean) {
  return useQuery({
    queryKey: ['staff'],
    queryFn: async () => (await api.get<{ items: { id: number; fullName: string; role: string }[] }>('/api/users/staff')).items,
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function usePublicConfig() {
  return useQuery({
    queryKey: ['config'],
    queryFn: () => api.get<PublicConfig>('/api/config'),
    staleTime: 5 * 60_000,
  });
}

/** Work waiting for the signed-in staff member (Admin Dashboard, content counts). */
export function useAdminSummary() {
  return useQuery({
    queryKey: ['admin-summary'],
    queryFn: () => api.get<AdminSummary>('/api/stats/admin'),
    staleTime: 30_000,
  });
}

/** The signed-in person's own numbers (Account overview). */
export function useMySummary(enabled = true) {
  return useQuery({
    queryKey: ['my-summary'],
    queryFn: () => api.get<MySummary>('/api/stats/me'),
    staleTime: 30_000,
    enabled,
  });
}
