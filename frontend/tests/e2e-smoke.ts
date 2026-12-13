/**
 * Browser smoke test for the Public Portal and the Admin Panel, run in the locally installed Microsoft Edge (or Chrome)
 * through playwright-core – no browser download needed.
 *
 *  - Every public page as a visitor, at desktop, tablet and phone sizes, in the light and dark themes. A page fails on
 *    console errors (CSP and CORS violations included), uncaught errors, failed requests to the website or the API,
 *    horizontal overflow, anything but exactly one <h1>, and any link into the Admin Panel.
 *  - Scroll animations: on the home page every section that eases in is shown once it has been scrolled into view.
 *  - Access: a visitor opening /admin or /trips is asked to sign in; a traveller (registered by the test through the
 *    form, deleted at the end) stays on the public site, is refused by the Admin Panel and the admin API, and can use
 *    their own pages (saved places, a trip); an administrator lands on the dashboard.
 *  - Every Admin Panel module as the administrator, at every size and theme.
 *  - Publishing: a new destination is a draft that visitors cannot see; Publish in the Admin Panel makes it public and
 *    Unpublish takes it down again. The test destination is deleted at the end.
 *  - Logging out of the Admin Panel returns to the public home page.
 *
 *   E2E_EMAIL=<administrator email> E2E_PASSWORD=<password> npm run test:e2e        (website at http://localhost:5173)
 *
 * Options: E2E_BASE_URL (another address, e.g. the deployed website), E2E_API_URL (only for an API on its own
 * address), E2E_VIEWPORTS=desktop,mobile, E2E_THEMES=light, E2E_STEPS=public,motion,access,admin,publishing (a part of
 * the run), E2E_SCREENSHOTS=home,map (saved in tests/.artifacts; E2E_SCREENSHOTS= for none), E2E_CHANNEL=chrome,
 * E2E_HEADED=1.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';

const BASE = (process.env.E2E_BASE_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
const API = (process.env.E2E_API_URL ?? BASE).replace(/\/+$/, '');
const EMAIL = process.env.E2E_EMAIL ?? '';
const PASSWORD = process.env.E2E_PASSWORD ?? '';
const OUT = path.resolve(process.env.E2E_OUT ?? 'tests/.artifacts');
const RUN = Date.now().toString(36);
const SHOTS = new Set(
  (
    process.env.E2E_SCREENSHOTS ??
    'home,map,destinations,destination,accessibility,events,statistics,trip,admin-dashboard,admin-destination,admin-assessments,admin-map,admin-reports'
  )
    .split(',')
    .filter(Boolean),
);

const ALL_VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 820, height: 1180 },
  mobile: { width: 390, height: 844 },
} as const;
type ViewportName = keyof typeof ALL_VIEWPORTS;
type Theme = 'light' | 'dark';
const STEPS = new Set((process.env.E2E_STEPS ?? 'public,motion,access,admin,publishing').split(','));
const VIEWPORTS = (process.env.E2E_VIEWPORTS ?? 'desktop,tablet,mobile').split(',').filter((v): v is ViewportName => v in ALL_VIEWPORTS);
const THEMES = (process.env.E2E_THEMES ?? 'light,dark').split(',').filter((t): t is Theme => t === 'light' || t === 'dark');

// ── Findings ─────────────────────────────────────────────────────────────────
interface Problem {
  where: string;
  kind: string;
  detail: string;
}
const problems: Problem[] = [];
const note = (where: string, kind: string, detail: string) => problems.push({ where, kind, detail });
let checks = 0;
function expect(condition: unknown, where: string, what: string): void {
  checks++;
  if (!condition) note(where, 'check', what);
}

// ── API helpers ──────────────────────────────────────────────────────────────
/** A request without cookies – what any visitor gets. */
async function visitorGet<T>(p: string): Promise<{ status: number; body: T | null }> {
  const res = await fetch(`${API}${p}`, { headers: { Accept: 'application/json' } });
  return { status: res.status, body: res.ok ? ((await res.json()) as T) : null };
}

/** An API call made by the page itself, so its session cookie, CORS and the CSP apply exactly as in the app. */
async function call<T = Record<string, unknown>>(page: Page, method: string, p: string, data?: unknown): Promise<{ status: number; body: T | null }> {
  return (await page.evaluate(
    async ({ url, method, data }) => {
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: data === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      const text = await res.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        /* not JSON */
      }
      return { status: res.status, body };
    },
    { url: `${API}${p}`, method, data },
  )) as { status: number; body: T | null };
}

// ── Browser helpers ──────────────────────────────────────────────────────────
const THIRD_PARTY = /tile\.openstreetmap\.org|opentopomap\.org|arcgisonline\.com|nominatim|open-meteo/;
const ours = (url: string) => url.startsWith(BASE) || url.startsWith(API);
const short = (url: string) => url.replace(API, '').replace(BASE, '');

async function newContext(browser: Browser, viewport: ViewportName, theme: Theme, extra: { storageState?: string; motion?: boolean } = {}): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    viewport: ALL_VIEWPORTS[viewport],
    colorScheme: theme,
    // Calm pages for steady screenshots; the scroll-animation check runs in its own context with motion on.
    reducedMotion: extra.motion ? 'no-preference' : 'reduce',
    // The service worker would serve cached files between runs; every run should see the current build.
    serviceWorkers: 'block',
    locale: 'en-PH',
    timezoneId: 'Asia/Manila',
    storageState: extra.storageState,
  });
  await ctx.addInitScript((t) => {
    try {
      localStorage.setItem('travelsphere-theme', t);
    } catch {
      /* storage unavailable */
    }
  }, theme);
  return ctx;
}

/**
 * Records console errors and warnings, uncaught errors and failed requests to the website or the API. `expected`
 * names responses a step provokes on purpose (a refused request); those are checked by the step itself.
 */
function watch(page: Page, where: () => string, expected: (url: string, status: number) => boolean = () => false): void {
  page.on('console', (msg) => {
    const type = msg.type();
    if (type !== 'error' && type !== 'warning') return;
    const text = msg.text();
    if (THIRD_PARTY.test(text) || THIRD_PARTY.test(msg.location().url)) return;
    // Production builds register the service worker; the test blocks it on purpose (see newContext).
    if (text.includes('Service Worker registration blocked by Playwright')) return;
    // Every non-2xx response is also logged by the browser; responses are checked below, with their URL.
    if (/^Failed to load resource: the server responded with a status of \d+/.test(text)) return;
    note(where(), `console.${type}`, text.slice(0, 300));
  });
  page.on('pageerror', (err) => note(where(), 'uncaught error', err.message.slice(0, 300)));
  page.on('requestfailed', (req) => {
    const failure = req.failure()?.errorText ?? '';
    // Leaving a page cancels its pending requests – not an error.
    if (!ours(req.url()) || /ERR_ABORTED/.test(failure)) return;
    note(where(), 'request failed', `${req.method()} ${short(req.url())} ${failure}`);
  });
  page.on('response', (res) => {
    const url = res.url();
    if (ours(url) && res.status() >= 400 && !expected(url, res.status())) note(where(), `http ${res.status()}`, `${res.request().method()} ${short(url)}`);
  });
}

/** Opens a page and waits until it has rendered: network quiet, no loading placeholders. */
async function open(page: Page, url: string, ready?: string): Promise<void> {
  await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
  await settle(page, ready);
}

async function settle(page: Page, ready?: string): Promise<void> {
  if (ready) await page.waitForSelector(ready, { timeout: 20_000 }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]:not(button)'), undefined, { timeout: 15_000 }).catch(() => undefined);
}

/** The checks every page gets: one <h1>, no sideways scrolling, and (for visitors) no way into the Admin Panel. */
async function inspect(page: Page, where: string, opts: { visitor: boolean; ready?: string }): Promise<void> {
  const r = await page.evaluate((ready) => {
    const pending = !!document.querySelector('[aria-busy="true"]:not(button)');
    return {
      h1: [...document.querySelectorAll('h1')].map((h) => (h.textContent ?? '').trim().slice(0, 60)),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      adminLinks: [...document.querySelectorAll<HTMLAnchorElement>('a[href^="/admin"]')].map((a) => a.getAttribute('href') ?? ''),
      pending,
      ready: ready ? !!document.querySelector(ready) : true,
      errorState: [...document.querySelectorAll('h3, h1')].some((h) => /something went wrong|you are offline/i.test(h.textContent ?? '')),
    };
  }, opts.ready ?? null);
  checks++;
  if (r.h1.length !== 1) note(where, 'heading', `${r.h1.length} <h1>${r.h1.length ? `: ${r.h1.join(' | ')}` : ''}`);
  if (r.overflow > 1) note(where, 'overflow', `the page is ${r.overflow}px wider than the window`);
  if (opts.visitor && r.adminLinks.length) note(where, 'admin link', r.adminLinks.slice(0, 3).join(', '));
  if (r.pending) note(where, 'still loading', 'a loading placeholder was still shown after 15 s');
  if (!r.ready) note(where, 'not rendered', `${opts.ready} never appeared`);
  if (r.errorState) note(where, 'error state', 'the page shows an error message');
}

async function shot(page: Page, name: string, viewport: ViewportName, theme: Theme, fullPage = true): Promise<void> {
  if (!SHOTS.has(name)) return;
  fs.mkdirSync(OUT, { recursive: true });
  // The app scrolls inside <main>, so for a whole-page picture it grows to its content for a moment.
  const grown =
    fullPage &&
    (await page.evaluate(() => {
      const saved: [HTMLElement, string][] = [];
      for (let el = document.getElementById('main'); el && el !== document.body; el = el.parentElement) {
        saved.push([el, el.style.cssText]);
        Object.assign(el.style, { height: 'auto', maxHeight: 'none', overflow: 'visible' });
      }
      (window as { restoreShot?: () => void }).restoreShot = () => saved.forEach(([el, css]) => (el.style.cssText = css));
      return saved.length > 0;
    }));
  if (grown) await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `${name}-${viewport}-${theme}.png`), fullPage });
  if (grown) await page.evaluate(() => (window as { restoreShot?: () => void }).restoreShot?.());
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await open(page, '/login');
  await page.fill('#email', email);
  await page.fill('#password', password);
  await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/auth/login')), page.click('form button[type="submit"]')]);
}

const pathOf = (page: Page) => {
  const u = new URL(page.url());
  return u.pathname + u.search;
};
async function waitForPath(page: Page, test: (p: string) => boolean, timeout = 10_000): Promise<boolean> {
  return page
    .waitForURL((u) => test(u.pathname + u.search), { timeout })
    .then(() => true)
    .catch(() => false);
}

// ── The run ──────────────────────────────────────────────────────────────────
interface Ref {
  id: number;
  slug: string;
}
interface Sample {
  destination: Ref;
  event: Ref;
  article: Ref;
}

async function sampleContent(): Promise<Sample> {
  const health = await visitorGet<{ status: string; database: string }>('/api/health');
  if (health.body?.database !== 'ok') throw new Error(`The API is not ready at ${API}/api/health (HTTP ${health.status}). Start it with npm run dev.`);
  const pick = async (p: string, key: string): Promise<Ref> => {
    const { body } = await visitorGet<Record<string, unknown>>(p);
    const item = (body?.[key] as Ref[] | undefined)?.[0] ?? (body?.[key] as Ref | undefined);
    if (!item || typeof item !== 'object' || !('slug' in item)) throw new Error(`No published content at ${p} – load the open data with npm run db:seed.`);
    return { id: item.id, slug: item.slug };
  };
  return {
    destination: await pick('/api/destinations/chocolate-hills', 'destination'),
    event: await pick('/api/events?pageSize=1', 'items'),
    article: await pick('/api/articles?pageSize=1', 'items'),
  };
}

function publicPages(s: Sample): { name: string; path: string; ready?: string }[] {
  return [
    { name: 'home', path: '/' },
    { name: 'map', path: '/map', ready: '.dest-pin, .marker-cluster' },
    { name: 'destinations', path: '/destinations' },
    { name: 'destination', path: `/destinations/${s.destination.slug}`, ready: '.leaflet-container' },
    { name: 'accessibility', path: '/accessibility' },
    { name: 'events', path: '/events' },
    { name: 'event', path: `/events/${s.event.slug}` },
    { name: 'guides', path: '/guides' },
    { name: 'guide', path: `/guides/${s.article.slug}` },
    { name: 'statistics', path: '/statistics' },
    { name: 'about', path: '/about' },
    { name: 'privacy', path: '/privacy' },
    { name: 'login', path: '/login' },
    { name: 'register', path: '/register' },
    { name: 'not-found', path: '/no-such-page' },
  ];
}

function adminPages(s: Sample): { name: string; path: string; ready?: string }[] {
  const d = s.destination.id;
  return [
    { name: 'admin-dashboard', path: '/admin' },
    { name: 'admin-destinations', path: '/admin/destinations' },
    { name: 'admin-destination-new', path: '/admin/destinations/new' },
    { name: 'admin-destination', path: `/admin/destinations/${d}`, ready: '.leaflet-container' },
    { name: 'admin-destination-edit', path: `/admin/destinations/${d}/edit` },
    { name: 'admin-assessments', path: '/admin/assessments' },
    { name: 'admin-assessments-due', path: '/admin/assessments?due=true' },
    { name: 'admin-facilities', path: '/admin/facilities', ready: '.leaflet-container' },
    { name: 'admin-places', path: '/admin/places', ready: '.leaflet-container' },
    { name: 'admin-suggestions', path: '/admin/suggestions?view=all' },
    { name: 'admin-reviews', path: '/admin/reviews' },
    { name: 'admin-guides', path: '/admin/guides' },
    { name: 'admin-guide-new', path: '/admin/guides/new' },
    { name: 'admin-guide-edit', path: `/admin/guides/${s.article.slug}/edit` },
    { name: 'admin-events', path: '/admin/events' },
    { name: 'admin-event-new', path: '/admin/events/new' },
    { name: 'admin-event', path: `/admin/events/${s.event.id}` },
    { name: 'admin-import', path: '/admin/import' },
    { name: 'admin-import-history', path: '/admin/import?tab=history' },
    { name: 'admin-layers', path: '/admin/layers' },
    { name: 'admin-map', path: '/admin/map', ready: '.dest-pin, .marker-cluster' },
    { name: 'admin-reports', path: '/admin/reports' },
    { name: 'admin-reports-accessibility', path: '/admin/reports?type=accessibility' },
    { name: 'admin-users', path: '/admin/users' },
    { name: 'admin-audit', path: '/admin/audit' },
    { name: 'admin-settings', path: '/admin/settings' },
    { name: 'admin-settings-advisory', path: '/admin/settings?section=advisory' },
    { name: 'admin-settings-system', path: '/admin/settings?section=system' },
  ];
}

/** Every public page as a visitor, at every size and in both themes. */
async function visitorPages(browser: Browser, s: Sample): Promise<void> {
  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      const ctx = await newContext(browser, viewport, theme);
      const page = await ctx.newPage();
      let current = '';
      watch(page, () => `${current} (${viewport}, ${theme})`);
      for (const p of publicPages(s)) {
        current = p.path;
        await open(page, p.path, p.ready);
        await inspect(page, `${p.path} (${viewport}, ${theme})`, { visitor: true, ready: p.ready });
        await shot(page, p.name, viewport, theme, !p.name.includes('map'));
      }
      await ctx.close();
      console.info(`  ✓ public pages – ${viewport}, ${theme}`);
    }
  }
}

/** Sections that ease in as they scroll into view must all end up shown. */
async function scrollAnimations(browser: Browser): Promise<void> {
  const ctx = await newContext(browser, 'desktop', 'light', { motion: true });
  const page = await ctx.newPage();
  watch(page, () => '/ (scroll animations)');
  await open(page, '/');
  await page.evaluate(async () => {
    // The layout scrolls inside <main> on some screens and the whole document on others.
    const main = document.getElementById('main');
    const scroller = main && main.scrollHeight > main.clientHeight ? main : (document.scrollingElement ?? document.documentElement);
    for (let y = 0; y <= scroller.scrollHeight; y += 300) {
      scroller.scrollTo(0, y);
      // Visibility is checked when the browser draws a frame: wait for two, like a person scrolling would give it.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 80));
    }
  });
  await page.waitForTimeout(1200);
  const { total, hidden } = await page.evaluate(() => ({
    total: document.querySelectorAll('.reveal').length,
    hidden: [...document.querySelectorAll('.reveal:not([data-revealed])')].map((el) => `“${(el.textContent ?? '').trim().slice(0, 40)}”`),
  }));
  expect(total > 0, '/ (scroll animations)', 'the home page has sections that ease in');
  expect(hidden.length === 0, '/ (scroll animations)', `${hidden.length} of ${total} sections stayed hidden after scrolling past them: ${hidden.slice(0, 6).join(', ')}`);
  await ctx.close();
  console.info(`  ✓ scroll animations – ${total} sections`);
}

/** Visitors are asked to sign in; a traveller stays on the public site, uses their own pages, and is refused staff areas. */
async function travellerJourney(browser: Browser, s: Sample): Promise<void> {
  const ctx = await newContext(browser, 'desktop', 'light');
  const page = await ctx.newPage();
  let where = 'traveller';
  const refused = new Set(['/api/users', '/api/audit']);
  watch(
    page,
    () => where,
    (url, status) => (status === 403 && [...refused].some((r) => short(url).startsWith(r))) || (status === 401 && short(url).startsWith('/api/auth/login')),
  );

  where = 'visitor → /admin';
  await open(page, '/admin');
  expect(await waitForPath(page, (p) => p.startsWith('/login?next=%2Fadmin')), where, `asked to sign in (at ${pathOf(page)})`);
  where = 'visitor → /trips';
  await open(page, '/trips');
  expect(await waitForPath(page, (p) => p.startsWith('/login?next=%2Ftrips')), where, `asked to sign in (at ${pathOf(page)})`);

  // Register through the form, like a visitor would.
  where = 'register';
  const email = `e2e-traveller-${RUN}@example.com`;
  const password = `Smoke-Run-${RUN}-Pass!`;
  await open(page, '/register');
  await page.fill('#fullName', 'E2E Traveller');
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.locator('form input[type="checkbox"]').check();
  await page.click('form button[type="submit"]');
  expect(await waitForPath(page, (p) => p === '/'), where, `lands on the home page (at ${pathOf(page)})`);
  await settle(page);

  where = 'traveller → /admin';
  await open(page, '/admin');
  expect(await page.getByText('The Admin Panel is for TravelSphere staff').isVisible(), where, 'refused by the Admin Panel');
  for (const p of refused) expect((await call(page, 'GET', p)).status === 403, where, `GET ${p} is refused`);

  where = 'traveller: save a place';
  const fav = await call(page, 'PUT', `/api/destinations/${s.destination.id}/favorite`);
  expect(fav.status === 200, where, `PUT favorite → ${fav.status}`);
  const trip = await call<{ trip: { id: number } }>(page, 'POST', '/api/trips', { name: 'E2E trip', destinationId: s.destination.id });
  expect(trip.status === 201 && trip.body?.trip.id, 'traveller: plan a trip', `POST /api/trips → ${trip.status}`);

  const own: { name: string; path: string; ready?: string; text?: string }[] = [
    { name: 'account', path: '/account' },
    { name: 'account-reviews', path: '/account?tab=reviews' },
    { name: 'account-privacy', path: '/account?tab=privacy' },
    { name: 'saved', path: '/account/saved', text: 'Chocolate Hills' },
    { name: 'my-suggestions', path: '/account/suggestions' },
    { name: 'trips', path: '/trips', text: 'E2E trip' },
    { name: 'trip', path: `/trips/${trip.body?.trip.id ?? 0}`, ready: '.leaflet-container', text: 'E2E trip' },
    { name: 'suggest', path: '/suggest' },
  ];
  for (const p of own) {
    where = `traveller ${p.path}`;
    await open(page, p.path, p.ready);
    await inspect(page, where, { visitor: true, ready: p.ready });
    if (p.text) expect(await page.getByText(p.text).first().isVisible(), where, `shows “${p.text}”`);
    await shot(page, p.name, 'desktop', 'light');
  }

  // Delete the account (its trips and saved places go with it); signing in again then fails.
  where = 'traveller: delete account';
  const del = await call(page, 'DELETE', '/api/account', { password });
  expect(del.status === 204, where, `DELETE /api/account → ${del.status}`);
  const again = await call(page, 'POST', '/api/auth/login', { email, password });
  expect(again.status === 401, where, `the deleted account cannot sign in (HTTP ${again.status})`);
  await ctx.close();
  console.info('  ✓ visitor and traveller access');
}

/** Signs the administrator in through the form and returns the session for the other contexts. */
async function adminSession(browser: Browser): Promise<string> {
  const ctx = await newContext(browser, 'desktop', 'light');
  const page = await ctx.newPage();
  watch(page, () => 'admin sign-in');
  await signIn(page, EMAIL, PASSWORD);
  if (!(await waitForPath(page, (p) => p === '/admin'))) throw new Error(`Signing in as ${EMAIL} did not open the Admin Panel (at ${pathOf(page)}). Check E2E_EMAIL and E2E_PASSWORD.`);
  const file = path.join(OUT, `.session-${RUN}.json`);
  fs.mkdirSync(OUT, { recursive: true });
  await ctx.storageState({ path: file });
  await ctx.close();
  return file;
}

async function adminModules(browser: Browser, s: Sample, session: string): Promise<void> {
  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      const ctx = await newContext(browser, viewport, theme, { storageState: session });
      const page = await ctx.newPage();
      let current = '';
      watch(page, () => `${current} (${viewport}, ${theme})`);
      for (const p of adminPages(s)) {
        current = p.path;
        await open(page, p.path, p.ready);
        await inspect(page, `${p.path} (${viewport}, ${theme})`, { visitor: false, ready: p.ready });
        await shot(page, p.name, viewport, theme, !p.name.includes('map'));
      }
      await ctx.close();
      console.info(`  ✓ Admin Panel – ${viewport}, ${theme}`);
    }
  }
}

/** A new destination is a draft; Publish shows it to visitors, Unpublish takes it down. */
async function publishing(browser: Browser, session: string): Promise<void> {
  const ctx = await newContext(browser, 'desktop', 'light', { storageState: session });
  const page = await ctx.newPage();
  let where = 'publishing';
  watch(page, () => where);
  await open(page, '/admin');
  const name = `E2E Falls ${RUN}`;
  const created = await call<{ destination: { id: number; slug: string; status: string } }>(page, 'POST', '/api/destinations', {
    name,
    category: 'waterfall',
    summary: 'A test waterfall created by the browser smoke test – not a real place.',
    description: 'Created by the automated browser test and deleted at its end.',
    province: 'Bohol',
    municipality: 'Carmen',
    latitude: 9.84,
    longitude: 124.15,
    bestMonths: [3, 4, 5],
    activities: ['swimming'],
    entranceFee: 40,
  });
  const d = created.body?.destination;
  if (created.status !== 201 || !d) {
    note(where, 'check', `POST /api/destinations → ${created.status}`);
    await ctx.close();
    return;
  }
  try {
    expect(d.status === 'draft', where, 'a new destination starts as a draft');
    expect((await visitorGet(`/api/destinations/${d.slug}`)).status === 404, where, 'visitors cannot open a draft');

    const flip = async (label: 'Publish' | 'Unpublish') => {
      where = `publishing: ${label}`;
      await open(page, `/admin/destinations/${d.id}`);
      await page.getByRole('button', { name: label, exact: true }).first().click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ timeout: 5000 });
      await Promise.all([
        page.waitForResponse((r) => r.url().endsWith(`/api/destinations/${d.id}/status`) && r.request().method() === 'PATCH'),
        dialog.getByRole('button', { name: label, exact: true }).click(),
      ]);
      await settle(page);
    };

    await flip('Publish');
    expect((await visitorGet(`/api/destinations/${d.slug}`)).status === 200, where, 'visitors can open it after Publish');
    const visitor = await newContext(browser, 'desktop', 'light');
    const vp = await visitor.newPage();
    watch(vp, () => 'publishing: public page');
    await open(vp, `/destinations/${d.slug}`);
    expect(await vp.getByRole('heading', { level: 1, name }).isVisible(), where, 'the public page shows the new destination');
    await visitor.close();

    await flip('Unpublish');
    expect((await visitorGet(`/api/destinations/${d.slug}`)).status === 404, where, 'visitors cannot open it after Unpublish');
  } finally {
    const del = await call(page, 'DELETE', `/api/destinations/${d.id}`);
    expect(del.status < 300, 'publishing: clean-up', `DELETE /api/destinations/${d.id} → ${del.status}`);
  }

  where = 'logout';
  await open(page, '/admin');
  await page.getByRole('button', { name: /^log ?out$/i }).first().click();
  expect(await waitForPath(page, (p) => p === '/'), where, `logging out returns to the home page (at ${pathOf(page)})`);
  const me = await call<{ user: unknown }>(page, 'GET', '/api/auth/me');
  expect(me.body && me.body.user === null, where, 'the session has ended');
  await ctx.close();
  console.info('  ✓ publishing and logout');
}

async function main(): Promise<void> {
  if ((STEPS.has('admin') || STEPS.has('publishing')) && (!EMAIL || !PASSWORD)) throw new Error('Set E2E_EMAIL and E2E_PASSWORD to an administrator account.');
  const sample = await sampleContent();
  const channel = process.env.E2E_CHANNEL ?? 'msedge';
  const browser = await chromium.launch({ channel, headless: !process.env.E2E_HEADED });
  console.info(`TravelSphere smoke test – ${BASE} in ${channel} (${VIEWPORTS.join(', ')} · ${THEMES.join(', ')})`);
  let session = '';
  try {
    if (STEPS.has('public')) await visitorPages(browser, sample);
    if (STEPS.has('motion')) await scrollAnimations(browser);
    if (STEPS.has('access')) await travellerJourney(browser, sample);
    if (STEPS.has('admin') || STEPS.has('publishing')) session = await adminSession(browser);
    if (STEPS.has('admin')) await adminModules(browser, sample, session);
    if (STEPS.has('publishing')) await publishing(browser, session);
  } finally {
    await browser.close();
    if (session) fs.rmSync(session, { force: true });
  }

  if (problems.length) {
    console.error(`\n✖ ${problems.length} problem(s):`);
    for (const p of problems) console.error(`  ${p.where} – ${p.kind}: ${p.detail}`);
    process.exitCode = 1;
  } else {
    console.info(`\n✔ No problems (${checks} checks).${SHOTS.size ? ` Screenshots: ${OUT}` : ''}`);
  }
}

main().catch((err: unknown) => {
  console.error(`\n✖ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
