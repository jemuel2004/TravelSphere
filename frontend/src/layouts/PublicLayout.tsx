import { Suspense, useState } from 'react';
import { Menu as MenuIcon, Plane, Route, X } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Wave } from '@/components/illustrations/Wave';
import { IconButton, LinkButton } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Drawer } from '@/components/ui/Modal';
import { LoadingPage } from '@/components/ui/States';
import { usePageScroll } from '@/hooks';
import { useAuth, useSignOut } from '@/hooks/auth';
import { AreaContext } from '@/lib/area';
import { AdvisoryBanner } from './AdvisoryBanner';
import { Logo } from './Logo';
import { NotificationsMenu } from './NotificationsMenu';
import { QuickSearch } from './QuickSearch';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';

/** Main sections of the Public Portal (published information only). */
const PUBLIC_NAV: { to: string; label: string; end?: boolean }[] = [
  { to: '/', label: 'Home', end: true },
  { to: '/map', label: 'Map' },
  { to: '/destinations', label: 'Destinations' },
  { to: '/events', label: 'Festivals' },
  { to: '/guides', label: 'Guides' },
  { to: '/accessibility', label: 'Accessibility' },
];

const FOOTER_GROUPS: { title: string; links: { to: string; label: string }[] }[] = [
  {
    title: 'Explore',
    links: [
      { to: '/map', label: 'Destination map' },
      { to: '/destinations', label: 'All destinations' },
      { to: '/events', label: 'Festivals & events' },
      { to: '/statistics', label: 'Tourism statistics' },
    ],
  },
  {
    title: 'Plan',
    links: [
      { to: '/trips', label: 'Trip planner' },
      { to: '/accessibility', label: 'How accessibility is rated' },
      { to: '/guides', label: 'Travel guides & advisories' },
      { to: '/suggest', label: 'Suggest a place or correction' },
    ],
  },
  {
    title: 'About',
    links: [
      { to: '/about', label: 'About TravelSphere' },
      { to: '/privacy', label: 'Privacy notice' },
    ],
  },
];

const ACCOUNT_LINKS = [
  { to: '/trips', label: 'My trips' },
  { to: '/account/saved', label: 'Saved places' },
  { to: '/account/suggestions', label: 'My suggestions' },
  { to: '/account', label: 'My account' },
];

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'rounded-full px-3.5 py-2 text-[14px] font-semibold transition-colors pointer-coarse:py-2.5',
    isActive ? 'bg-ink text-canvas' : 'text-ink-2 hover:bg-hover hover:text-ink',
  );

/** The deep-sea footer: a wave rolls in over the page, then the sections, the open-data credits and a farewell. */
function PublicFooter() {
  return (
    <footer className="no-print mt-10 text-navy">
      <Wave />
      <div className="bg-navy text-on-navy-2">
        <div className="mx-auto grid max-w-[1400px] gap-8 px-4 pb-10 pt-6 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-8">
          <div className="max-w-sm">
            <Logo tone="inverse" />
            <p className="mt-4 text-[13.5px] leading-relaxed">
              Discover destinations across the 7,641 islands, see on a map how easy they are to reach, and plan your island
              hops – with profiles from tourism officers and on-site accessibility assessments.
            </p>
            <p className="mt-4 inline-flex items-center gap-2 font-display text-[1.15rem] italic text-on-navy">
              <Plane className="size-4 -rotate-12 text-[#ffb08a]" aria-hidden />
              Mabuhay, and safe travels!
            </p>
          </div>
          {FOOTER_GROUPS.map((group) => (
            <div key={group.title}>
              <h2 className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-[#ffb08a]">{group.title}</h2>
              <ul className="mt-3 space-y-0.5">
                {group.links.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to} className="inline-block py-1 text-[13.5px] text-on-navy-2 underline-offset-4 hover:text-on-navy hover:underline pointer-coarse:py-2">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-white/10 pb-[env(safe-area-inset-bottom)]">
          <p className="mx-auto max-w-[1400px] px-4 py-4 text-[12px] leading-relaxed text-on-navy-2/85 sm:px-6 lg:px-8">
            © {new Date().getFullYear()} TravelSphere · Places, facilities and maps © OpenStreetMap contributors (ODbL) · Boundaries:
            geoBoundaries (CC BY 3.0 IGO) · Destination texts and photos from Wikipedia, Wikidata and Wikimedia Commons, credited on each
            page · Always check local advisories before you travel.
          </p>
        </div>
      </div>
    </footer>
  );
}

function MobileMenu({ onClose }: { onClose: () => void }) {
  const { user, isStaff } = useAuth();
  const signOut = useSignOut();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 pl-5 pr-3">
        <Logo onClick={onClose} />
        <IconButton label="Close menu" icon={<X />} onClick={onClose} />
      </div>
      <div className="px-4 pb-3">
        <QuickSearch onDone={onClose} />
      </div>
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <ul className="space-y-0.5">
          {PUBLIC_NAV.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} end={item.end} onClick={onClose} className={({ isActive }) => cn(navLinkClass({ isActive }), 'block')}>
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="mt-4 border-t border-line pt-4">
          {user ? (
            <ul className="space-y-0.5">
              {isStaff && (
                <li>
                  <NavLink to="/admin" onClick={onClose} className={({ isActive }) => cn(navLinkClass({ isActive }), 'block')}>
                    Admin Panel
                  </NavLink>
                </li>
              )}
              {ACCOUNT_LINKS.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end onClick={onClose} className={({ isActive }) => cn(navLinkClass({ isActive }), 'block')}>
                    {item.label}
                  </NavLink>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void signOut();
                  }}
                  className="block w-full rounded-full px-3.5 py-2 text-left text-[14px] font-semibold text-danger-ink hover:bg-danger-soft"
                >
                  Logout
                </button>
              </li>
            </ul>
          ) : (
            <div className="grid gap-2 px-1">
              <LinkButton to="/register" variant="primary" block onClick={onClose}>
                Create a free account
              </LinkButton>
              <LinkButton to="/login" block onClick={onClose}>
                Login
              </LinkButton>
            </div>
          )}
        </div>
      </nav>
    </div>
  );
}

/**
 * The Public Portal: the website anyone can visit without an account. It only receives published information from
 * the API and never shows management tools – staff reach those through the separate Admin Panel.
 */
export function PublicLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { user, isStaff } = useAuth();
  const { pathname, hash } = useLocation();
  // The map fills the screen; every other page scrolls and ends with the footer.
  const fullScreen = pathname === '/map';
  usePageScroll(pathname, hash);

  return (
    <AreaContext.Provider value="public">
      {/* The side padding keeps everything clear of the notch on phones held sideways (the viewport uses viewport-fit=cover). */}
      <div data-public-portal data-app-shell className="flex h-dvh flex-col overflow-hidden bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <a href="#main" className="sr-only z-[1100] rounded-md bg-accent px-3 py-2 text-on-accent focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
          Skip to content
        </a>
        {/* A floating pill bar: the page shows around it. */}
        <header className="no-print z-40 shrink-0 px-2 pt-2 sm:px-4 sm:pt-3 short:pt-1">
          <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-2 rounded-full border border-line bg-surface/90 pl-3 pr-1.5 shadow-md backdrop-blur-xl sm:h-16 sm:pl-5 sm:pr-2.5 short:h-12">
            <Logo compact />
            <nav aria-label="Main" className="ml-5 hidden items-center gap-0.5 lg:flex">
              {PUBLIC_NAV.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} className={navLinkClass}>
                  {item.label}
                </NavLink>
              ))}
            </nav>
            {/* Nothing in this row may shrink: squeezed, the menu button would become too narrow to tap. */}
            <div className="ml-auto flex items-center gap-1 sm:gap-1.5 [&>*]:shrink-0">
              <QuickSearch className="hidden w-60 xl:block" />
              <ThemeToggle />
              {user ? (
                <>
                  <NotificationsMenu />
                  {isStaff ? (
                    <LinkButton to="/admin" size="sm" className="max-sm:hidden">
                      Admin Panel
                    </LinkButton>
                  ) : (
                    <LinkButton to="/trips" size="sm" variant="primary" icon={<Route />} className="max-sm:hidden">
                      My trips
                    </LinkButton>
                  )}
                  <UserMenu />
                </>
              ) : (
                <>
                  <LinkButton to="/login" size="sm" variant="ghost">
                    Login
                  </LinkButton>
                  <LinkButton to="/register" size="sm" variant="primary" className="max-sm:hidden">
                    Sign up
                  </LinkButton>
                </>
              )}
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Open menu"
                className="grid size-10 place-items-center rounded-full text-ink-2 hover:bg-hover hover:text-ink lg:hidden"
              >
                <MenuIcon className="size-5" />
              </button>
            </div>
          </div>
        </header>
        <AdvisoryBanner />
        <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} label="Menu">
          <MobileMenu onClose={() => setMenuOpen(false)} />
        </Drawer>

        <main id="main" tabIndex={-1} className={cn('relative min-h-0 flex-1 outline-none', fullScreen ? 'overflow-hidden' : 'overflow-y-auto')}>
          {fullScreen ? (
            <Suspense fallback={<LoadingPage />}>
              <Outlet />
            </Suspense>
          ) : (
            <div className="flex min-h-full flex-col">
              <div className="flex-1">
                <Suspense fallback={<LoadingPage />}>
                  <Outlet />
                </Suspense>
              </div>
              <PublicFooter />
            </div>
          )}
        </main>
      </div>
    </AreaContext.Provider>
  );
}
