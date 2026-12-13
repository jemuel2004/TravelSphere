import { Suspense, useLayoutEffect, useRef, useState } from 'react';
import { ExternalLink, LogOut, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from '@shared/constants';
import { Avatar } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Drawer } from '@/components/ui/Modal';
import { LoadingPage } from '@/components/ui/States';
import { usePageScroll } from '@/hooks';
import { useAuth, useSignOut } from '@/hooks/auth';
import { AreaContext } from '@/lib/area';
import { ROLE_DISPLAY } from '@/lib/roles';
import { useAdminSummary } from '@/services/queries';
import { ADMIN_NAV, canOpen } from './admin-nav';
import { Logo, LogoMark } from './Logo';
import { NotificationsMenu } from './NotificationsMenu';
import { QuickSearch } from './QuickSearch';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';

const COLLAPSE_KEY = 'travelsphere-admin-sidebar';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === 'collapsed';
  } catch {
    return false;
  }
}

/** Waiting work beside the modules: open suggestions, and destinations that need an (up-to-date) assessment. */
function useBadges(): Record<'suggestions' | 'assessments', number> {
  const summary = useAdminSummary().data;
  return {
    suggestions: summary?.suggestions?.open ?? 0,
    assessments: summary?.assessments ? summary.assessments.unassessed + summary.assessments.stale : 0,
  };
}

/** Module list with a highlight that glides to the active module. */
function AdminNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const badges = useBadges();
  const nav = useRef<HTMLElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const root = nav.current;
    const bar = indicator.current;
    if (!root || !bar) return;
    const place = () => {
      const active = root.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!active) {
        bar.style.opacity = '0';
        return;
      }
      bar.style.opacity = '1';
      bar.style.height = `${active.offsetHeight}px`;
      bar.style.transform = `translateY(${active.offsetTop}px)`;
    };
    place();
    const raf = requestAnimationFrame(() => (bar.dataset.ready = ''));
    const ro = new ResizeObserver(place);
    ro.observe(root);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [pathname, collapsed]);

  return (
    <nav ref={nav} aria-label="Admin modules" className="relative space-y-5">
      <span
        ref={indicator}
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 rounded-full bg-[var(--side-active)] opacity-0 shadow-[var(--side-active-shadow)] data-[ready]:transition-[transform,height,opacity] data-[ready]:duration-300 data-[ready]:ease-[cubic-bezier(0.2,0.8,0.2,1)]"
      >
        <span className="absolute inset-y-2.5 left-1.5 w-1 rounded-full bg-[var(--side-accent)]" />
      </span>
      {ADMIN_NAV.map((group) => {
        const items = group.items.filter((item) => canOpen(user?.role, item));
        if (items.length === 0) return null;
        return (
          <div key={group.section}>
            {collapsed ? (
              <div className="mx-auto mb-2 h-px w-6 bg-[var(--side-border)]" aria-hidden />
            ) : (
              <h2 className="mb-1.5 px-3.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--side-label)]">{group.section}</h2>
            )}
            <ul className="space-y-0.5">
              {items.map((item) => {
                const count = item.badge ? badges[item.badge] : 0;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onNavigate}
                      title={collapsed ? item.label : undefined}
                      aria-label={collapsed ? (count ? `${item.label} (${count})` : item.label) : undefined}
                      className={({ isActive }) =>
                        cn(
                          'group relative z-[1] flex h-10 items-center gap-3 rounded-full text-[14px] font-semibold transition-colors duration-200',
                          collapsed ? 'justify-center px-0' : 'pl-4 pr-3',
                          isActive ? 'text-[var(--side-fg)]' : 'text-[var(--side-muted)] hover:bg-[var(--side-hover)] hover:text-[var(--side-fg)]',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <item.icon
                            className={cn('size-[18px] shrink-0 transition-[color,transform] duration-200 group-hover:scale-110', isActive && 'text-[var(--side-accent)]')}
                            aria-hidden
                          />
                          {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                          {count > 0 &&
                            (collapsed ? (
                              <span className="absolute right-2 top-2 size-2 rounded-full bg-accent ring-2 ring-[var(--side-bg)]" aria-hidden />
                            ) : (
                              <span className="tabular rounded-full bg-accent px-1.5 text-[11px] font-bold leading-[18px] text-on-accent">
                                {count > 99 ? '99+' : count}
                              </span>
                            ))}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

/** The signed-in role beside the name – Admin, Officer or Assessor – so nobody mistakes their access. */
function RoleTag({ role }: { role: Role }) {
  return (
    <span
      title={`${ROLE_LABELS[role]}: ${ROLE_DESCRIPTIONS[role]}`}
      className="rounded-full bg-[var(--side-role)]/12 px-2 py-[3px] font-sans text-[9.5px] font-bold uppercase not-italic leading-none tracking-[0.1em] text-[var(--side-role)] ring-1 ring-inset ring-[var(--side-role)]/35"
    >
      {ROLE_DISPLAY[role].short}
    </span>
  );
}

/** Signed-in staff member – name and role in the role's colour – with quick links to settings and sign-out. */
function ProfileCard({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { user } = useAuth();
  const signOut = useSignOut();
  if (!user) return null;
  const role = ROLE_DISPLAY[user.role];
  const out = () => {
    onNavigate?.();
    void signOut();
  };
  return (
    <div className={cn('border-t border-[var(--side-border)] p-3', collapsed && 'flex flex-col items-center gap-2')}>
      {collapsed ? (
        <>
          <Link
            to="/admin/settings"
            onClick={onNavigate}
            title={`${user.fullName} – ${ROLE_LABELS[user.role]}`}
            aria-label={`My settings (${user.fullName}, ${ROLE_LABELS[user.role]})`}
            className="rounded-full ring-2 ring-[var(--side-role)]/60 transition hover:ring-[var(--side-role)]"
          >
            <Avatar name={user.fullName} className="size-9" />
          </Link>
          <button
            type="button"
            onClick={out}
            aria-label="Logout"
            title="Logout"
            className="grid size-9 place-items-center rounded-full text-[var(--side-muted)] transition-colors hover:bg-[var(--side-hover)] hover:text-danger-ink"
          >
            <LogOut className="size-[18px]" />
          </button>
        </>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-[var(--side-border)] bg-[var(--side-active)] p-2.5 shadow-[var(--side-active-shadow)]">
          <Link to="/admin/settings" onClick={onNavigate} className="shrink-0 rounded-full ring-2 ring-[var(--side-role)]/60 transition hover:ring-[var(--side-role)]" aria-label="My settings">
            <Avatar name={user.fullName} className="size-9" />
          </Link>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[13.5px] font-semibold text-[var(--side-fg)]" title={user.fullName}>
              {user.fullName}
            </p>
            <p className="mt-1 flex items-center gap-1 text-[12px] font-medium text-[var(--side-role)]" title={ROLE_DESCRIPTIONS[user.role]}>
              <role.icon className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{ROLE_LABELS[user.role]}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={out}
            aria-label="Logout"
            title="Logout"
            className="grid size-8 shrink-0 place-items-center rounded-full text-[var(--side-muted)] transition-colors hover:bg-[var(--side-hover)] hover:text-danger-ink pointer-coarse:size-10"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function Sidebar({
  collapsed = false,
  onToggle,
  onNavigate,
  onClose,
}: {
  collapsed?: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
  /** Shown as a close button when the sidebar opens as a drawer on smaller screens. */
  onClose?: () => void;
}) {
  const { user } = useAuth();
  return (
    <div data-side-role={user?.role} className="relative flex h-full flex-col overflow-hidden border-r border-[var(--side-border)] bg-[var(--side-bg)] text-[var(--side-fg)]">
      {/* A journal page: warm paper with a faint dot grain, and a compass rose in the corner. */}
      <div aria-hidden className="paper pointer-events-none absolute inset-0 !bg-transparent opacity-70" />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,var(--side-bg-2),transparent_40%)]" />
      <svg aria-hidden className="pointer-events-none absolute -bottom-16 -right-16 size-64 text-[var(--side-accent)] opacity-[0.07]" viewBox="0 0 200 200" fill="none" stroke="currentColor">
        <circle cx="100" cy="100" r="92" strokeWidth="1.5" />
        <circle cx="100" cy="100" r="78" strokeWidth="1" strokeDasharray="3 5" />
        <path d="M100 6 L112 100 L100 194 L88 100 Z M6 100 L100 88 L194 100 L100 112 Z" strokeWidth="1.5" fill="currentColor" fillOpacity="0.25" />
        <path d="M34 34 L104 96 L166 166 M166 34 L96 104 L34 166" strokeWidth="1" />
      </svg>
      <div className={cn('relative flex h-16 shrink-0 items-center', collapsed ? 'justify-center px-2' : 'justify-between px-4')}>
        {collapsed ? (
          <Link to="/admin" onClick={onNavigate} aria-label="TravelSphere Admin Panel home" className="rounded-md">
            <LogoMark className="size-9" />
          </Link>
        ) : (
          <Logo to="/admin" onClick={onNavigate} badge={user && <RoleTag role={user.role} />} />
        )}
        {onToggle && !collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="grid size-8 place-items-center rounded-full text-[var(--side-muted)] transition-colors hover:bg-[var(--side-hover)] hover:text-[var(--side-fg)] pointer-coarse:size-10"
          >
            <PanelLeftClose className="size-[18px]" />
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--side-muted)] transition-colors hover:bg-[var(--side-hover)] hover:text-[var(--side-fg)]"
          >
            <X className="size-5" />
          </button>
        )}
      </div>
      <div className={cn('relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-3 [scrollbar-color:var(--side-border)_transparent]', collapsed ? 'px-2' : 'px-3')}>
        <AdminNav collapsed={collapsed} onNavigate={onNavigate} />
      </div>
      {onToggle && collapsed && (
        <button
          type="button"
          onClick={onToggle}
          aria-label="Expand sidebar"
          title="Expand sidebar"
          className="relative mx-auto mb-2 grid size-9 place-items-center rounded-full text-[var(--side-muted)] transition-colors hover:bg-[var(--side-hover)] hover:text-[var(--side-fg)]"
        >
          <PanelLeftOpen className="size-[18px]" />
        </button>
      )}
      <div className="relative">
        <ProfileCard collapsed={collapsed} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

/**
 * The Admin Panel: a separate management interface for staff, with its own navigation. Nothing here is linked
 * from the Public Portal except a single "Admin Panel" entry for staff.
 */
export function AdminLayout() {
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const { pathname, hash } = useLocation();
  // The map fills the content area; every other page scrolls.
  const fullScreen = pathname === '/admin/map';
  // Content scrolls inside <main>: back to the top, or to the #section a link points at.
  usePageScroll(pathname, hash);
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? 'expanded' : 'collapsed');
      } catch {
        // remembered for this visit only
      }
      return !c;
    });
  return (
    <AreaContext.Provider value="admin">
      {/* The side padding keeps everything clear of the notch on phones held sideways (the viewport uses viewport-fit=cover). */}
      <div data-admin-panel data-app-shell className="flex h-dvh overflow-hidden bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <a href="#main" className="sr-only z-[1100] rounded-md bg-accent px-3 py-2 text-on-accent focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
          Skip to content
        </a>

        <aside
          className={cn('no-print hidden shrink-0 transition-[width] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] lg:block', collapsed ? 'w-[4.5rem]' : 'w-[16.5rem]')}
        >
          <Sidebar collapsed={collapsed} onToggle={toggle} />
        </aside>
        <Drawer open={navOpen} onClose={() => setNavOpen(false)} label="Admin navigation" className="border-0 bg-[var(--side-bg)]">
          <Sidebar onNavigate={() => setNavOpen(false)} onClose={() => setNavOpen(false)} />
        </Drawer>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-40 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-canvas/85 px-3 backdrop-blur-md sm:h-16 sm:px-6 short:h-12">
            <button
              type="button"
              onClick={() => setNavOpen(true)}
              aria-label="Open admin navigation"
              className="grid size-10 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-hover hover:text-ink lg:hidden"
            >
              <MenuIcon className="size-5" />
            </button>
            <Logo to="/admin" className="lg:hidden" compact />
            <QuickSearch className="ml-2 hidden max-w-md flex-1 md:block" />
            <div className="ml-auto flex items-center gap-0.5 sm:gap-1 [&>*]:shrink-0">
              <LinkButton to="/" size="sm" variant="ghost" icon={<ExternalLink />} className="max-sm:hidden">
                View site
              </LinkButton>
              <ThemeToggle />
              <NotificationsMenu />
              <div className="lg:hidden">
                <UserMenu />
              </div>
            </div>
          </header>
          <main id="main" tabIndex={-1} className={cn('relative min-h-0 flex-1 pb-[env(safe-area-inset-bottom)] outline-none', fullScreen ? 'overflow-hidden' : 'overflow-y-auto')}>
            <Suspense fallback={<LoadingPage />}>
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>
    </AreaContext.Provider>
  );
}
