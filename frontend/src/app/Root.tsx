import { Navigate, Outlet, useLocation } from 'react-router';
import { SETUP_PATH, needsSetup, useAuth } from '@/hooks/auth';
import { PwaUpdater } from '@/layouts/PwaUpdater';
import { ServerWakeNotice } from '@/layouts/ServerWakeNotice';

/** Pages an account may open while it still has a temporary password: the setup step and the privacy notice. */
const OPEN_DURING_SETUP = [SETUP_PATH, '/privacy'];

/** Shared by both interfaces: the routes render their own layout (Public Portal or Admin Panel). */
export function Root() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (needsSetup(user) && !OPEN_DURING_SETUP.includes(pathname)) return <Navigate to={SETUP_PATH} replace />;
  return (
    <>
      <Outlet />
      <ServerWakeNotice />
      {import.meta.env.PROD && <PwaUpdater />}
    </>
  );
}
