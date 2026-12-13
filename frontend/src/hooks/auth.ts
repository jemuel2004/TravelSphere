import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import type { ContentType } from '@shared/constants';
import { can as roleCan, canEditContent, canPublish, isStaff, type Permission } from '@shared/permissions';
import type { SessionUser } from '@shared/types';
import { useToast } from '@/components/ui/feedback-context';
import { useArea } from '@/lib/area';
import { safeNext } from '@/lib/navigation';
import { api } from '@/services/api';

export const meQueryKey = ['me'] as const;

export function useAuth() {
  const { data, isLoading } = useQuery({
    queryKey: meQueryKey,
    queryFn: async () => (await api.get<{ user: SessionUser | null }>('/api/auth/me')).user,
    staleTime: 5 * 60_000,
    retry: (count, err) => count < 2 && (err as { status?: number }).status === 0,
  });
  const user = data ?? null;
  return {
    user,
    loading: isLoading,
    isStaff: isStaff(user?.role),
    /** Whether the signed-in role has a permission (shared/permissions.ts – the table the API enforces). */
    can: (permission: Permission) => roleCan(user?.role, permission),
  };
}

/**
 * Permission checks for management controls. In the Public Portal they are always false – visitors and staff alike
 * see the public site exactly as it is published. In the Admin Panel they follow the signed-in role.
 * (The API enforces every rule again; these checks only decide what to show.)
 */
export function useManage() {
  const auth = useAuth();
  const inAdmin = useArea() === 'admin';
  return {
    ...auth,
    inAdmin,
    isStaff: inAdmin && auth.isStaff,
    can: (permission: Permission) => inAdmin && auth.can(permission),
    canEdit: (type: ContentType) => inAdmin && canEditContent(auth.user?.role, type),
    canPublish: inAdmin && canPublish(auth.user?.role),
  };
}

/** Signed in with a temporary password (or added by an administrator): the account setup step comes first. */
export const needsSetup = (user: SessionUser | null | undefined): boolean => !!user && (user.mustChangePassword || user.needsConsent);
export const SETUP_PATH = '/account/setup';

/**
 * Where to go after signing in: an account that still needs its own password finishes setting up first; staff then
 * land on the Admin Dashboard (or the admin page they asked for); everyone else returns to the page they came from.
 */
export function landingFor(user: SessionUser, next: string | null): string {
  if (needsSetup(user)) return next && !next.startsWith(SETUP_PATH) ? `${SETUP_PATH}?next=${encodeURIComponent(safeNext(next))}` : SETUP_PATH;
  const target = safeNext(next);
  const adminTarget = target === '/admin' || target.startsWith('/admin/');
  if (isStaff(user.role)) return adminTarget ? target : '/admin';
  return adminTarget ? '/' : target;
}

/**
 * True for a moment after a deliberate sign-out (or account deletion). Protected pages then send the person to the
 * public home page instead of asking them to sign in again.
 */
let leaving = false;
export const isLeaving = (): boolean => leaving;
export function markLeaving(): void {
  leaving = true;
  setTimeout(() => {
    leaving = false;
  }, 1500);
}

/** Signs out (both interfaces) and returns to the public home page without data from the old session. */
export function useSignOut() {
  const setSession = useSetSession();
  const navigate = useNavigate();
  const toast = useToast();
  return async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      markLeaving();
      await setSession(null);
      toast.info('You have been logged out.');
      void navigate('/', { replace: true });
    }
  };
}

/** Updates the cached user and refreshes everything that depends on who is signed in. */
export function useSetSession() {
  const qc = useQueryClient();
  return useCallback(
    async (user: SessionUser | null) => {
      qc.setQueryData(meQueryKey, user);
      if (user) await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
      // Signing out: drop everything that was loaded with the previous session's permissions.
      else qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    },
    [qc],
  );
}
