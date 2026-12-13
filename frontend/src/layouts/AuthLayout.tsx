import { Suspense } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Outlet } from 'react-router';
import { LinkButton } from '@/components/ui/Button';
import { LoadingPage } from '@/components/ui/States';
import { AuthPhoto } from '@/features/auth/AuthPhoto';
import { AreaContext } from '@/lib/area';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';

/**
 * Full-screen layout for signing in and creating an account (part of the Public Portal): on wide screens a
 * destination photo fills the left half and the form sits on the paper-coloured right half. Sign-in fits on one
 * screen; longer forms scroll inside.
 */
export function AuthLayout() {
  return (
    <AreaContext.Provider value="public">
      <div data-app-shell className="relative isolate flex h-dvh overflow-hidden bg-canvas">
        <AuthPhoto className="hidden lg:block lg:w-[46%] xl:w-1/2" />
        <div className="paper relative flex min-w-0 flex-1 flex-col">
          <div aria-hidden className="pointer-events-none absolute -right-32 -top-40 size-[26rem] rounded-full bg-accent-soft opacity-80 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-40 -left-24 size-[24rem] rounded-full bg-sun-soft opacity-80 blur-3xl" />
          <header className="relative z-10 flex h-16 shrink-0 items-center justify-between gap-3 px-4 sm:px-8">
            <Logo />
            <div className="flex items-center gap-1">
              <ThemeToggle />
              <LinkButton to="/" size="sm" variant="ghost" icon={<ArrowLeft />}>
                <span className="hidden sm:inline">Back to site</span>
                <span className="sm:hidden">Site</span>
              </LinkButton>
            </div>
          </header>
          <main id="main" tabIndex={-1} className="relative z-10 min-h-0 flex-1 overflow-y-auto outline-none">
            <Suspense fallback={<LoadingPage />}>
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>
    </AreaContext.Provider>
  );
}
