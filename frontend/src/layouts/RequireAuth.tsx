import type { ReactNode } from 'react';
import { Lock, ShieldAlert } from 'lucide-react';
import { Navigate, useLocation } from 'react-router';
import { ROLE_LABELS } from '@shared/constants';
import { PERMISSIONS, isStaff, type Permission } from '@shared/permissions';
import { LinkButton } from '@/components/ui/Button';
import { Page } from '@/components/ui/Layout';
import { EmptyState, LoadingPage } from '@/components/ui/States';
import { isLeaving, useAuth } from '@/hooks/auth';

function SignInRedirect() {
  const location = useLocation();
  // Someone who just signed out goes to the public home page, not back to the sign-in form.
  if (isLeaving()) return <Navigate to="/" replace />;
  return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
}

/** Public Portal pages for signed-in people (trips, saved places, my account …). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingPage />;
  if (!user) return <SignInRedirect />;
  return <>{children}</>;
}

/**
 * Gate of the whole Admin Panel: staff only. Visitors are asked to sign in; travelers learn that the
 * area is for staff. (Every admin endpoint is protected by the API as well.)
 */
export function RequireStaff({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingPage />;
  if (!user) return <SignInRedirect />;
  if (!isStaff(user.role)) {
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas px-4">
        <EmptyState
          icon={<ShieldAlert />}
          title="The Admin Panel is for TravelSphere staff"
          description="Your account can save places, plan trips, write reviews and send suggestions on the public site. Ask an administrator if you need staff access."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <LinkButton to="/" variant="primary">
                Go to the public site
              </LinkButton>
              <LinkButton to="/account">My account</LinkButton>
            </div>
          }
        />
      </div>
    );
  }
  return <>{children}</>;
}

/** An Admin Panel module that needs one permission (the API checks the same permission). */
export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { user, can } = useAuth();
  if (!can(permission)) {
    return (
      <Page>
        <EmptyState
          icon={<Lock />}
          title="This page is not part of your role"
          description={`It needs the permission “${PERMISSIONS[permission].label}”, which ${user ? `the ${ROLE_LABELS[user.role]} role` : 'your account'} does not have. Ask an administrator if you need it.`}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <LinkButton to="/admin">Back to the dashboard</LinkButton>
              <LinkButton to="/admin/settings?section=access" variant="ghost">
                See your access
              </LinkButton>
            </div>
          }
        />
      </Page>
    );
  }
  return <>{children}</>;
}
