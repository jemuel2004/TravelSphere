import { useState, type CSSProperties, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Accessibility, ArrowRight, BedDouble, Compass, Map as MapIcon, MapPin, Plane, Route, Search, Ship } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { CATEGORY_THEME, DESTINATION_THEME_LABELS, DESTINATION_THEMES, MONTH_NAMES, themeCategories, type DestinationTheme } from '@shared/constants';
import type { ArticleSummary, DestinationSummary, EventSummary, Paginated, PublicStats } from '@shared/types';
import { DestinationCard } from '@/components/domain/DestinationCard';
import { DestinationImage } from '@/components/domain/DestinationCover';
import { Wave } from '@/components/illustrations/Wave';
import { LinkButton } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Page } from '@/components/ui/Layout';
import { CountUp, Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EventCard } from '@/features/events/EventCard';
import { ArticleCard } from '@/features/learn/ArticleCover';
import { useTitle } from '@/hooks';
import { useAuth } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { CATEGORY_ICONS, THEME_COLOR } from '@/lib/destinations';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';

/** What TravelSphere is for, in three hops – the first thing a visitor should understand. */
const HOW_IT_WORKS = [
  {
    icon: Compass,
    title: 'Discover places',
    text: 'Search beaches, mountains, heritage towns and festivals by theme, region, season, budget and activity – as a list or on the map.',
  },
  {
    icon: Accessibility,
    title: 'Check how easy they are to reach',
    text: 'Every destination has an accessibility grade from A to E: distance to airports, ports and hospitals, plus on-site checks of roads, facilities and features for persons with disability.',
  },
  {
    icon: Route,
    title: 'Plan and share your trip',
    text: 'Put places in order, see travel times between stops, split them into days and share the plan with a link or a QR code.',
  },
];

const roundNumber = (n: number) => fmt.number(Math.round(n));

/** A section title in the display serif with a short italic line above it, like a page of a travel journal. */
function SectionHeader({ eyebrow, title, description, to, linkLabel }: { eyebrow?: string; title: string; description?: string; to?: string; linkLabel?: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="max-w-2xl">
        {eyebrow && <p className="font-display text-[1.05rem] italic text-accent-ink">{eyebrow}</p>}
        <h2 className="mt-0.5 text-[1.75rem] font-semibold leading-tight text-ink sm:text-[2rem]">{title}</h2>
        {description && <p className="mt-1.5 text-[15px] leading-relaxed text-ink-2">{description}</p>}
      </div>
      {to && (
        <LinkButton to={to} size="sm" iconRight={<ArrowRight />}>
          {linkLabel ?? 'See all'}
        </LinkButton>
      )}
    </div>
  );
}

function HeroSearch() {
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = q.trim();
    void navigate(value ? `/destinations?q=${encodeURIComponent(value)}` : '/destinations');
  };
  return (
    <form role="search" onSubmit={submit} className="mt-7 max-w-xl">
      <label htmlFor="home-search" className="sr-only">
        Search for a destination
      </label>
      <div className="flex items-center gap-2 rounded-full border border-line bg-surface p-1.5 pl-5 shadow-lg focus-within:border-accent focus-within:ring-4 focus-within:ring-[color:var(--ring)]">
        <Search className="size-[19px] shrink-0 text-ink-3" aria-hidden />
        <input
          id="home-search"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Where to? Siargao, Vigan, Kawasan Falls…"
          className="h-11 min-w-0 flex-1 bg-transparent text-[15.5px] text-ink placeholder:text-ink-3 focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-accent px-5 text-[15px] font-semibold text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.2)] transition-colors hover:bg-accent-hover"
        >
          <span className="max-xs:sr-only">Let&apos;s go</span>
          <Plane className="size-4 -rotate-12" aria-hidden />
        </button>
      </div>
    </form>
  );
}

/** Three real destinations as postcards pinned to the page, joined by a dashed flight path. */
function HeroPostcards() {
  const paths = usePaths();
  const spotlight = useQuery({
    queryKey: ['destinations', 'spotlight'],
    queryFn: () => api.get<{ items: DestinationSummary[] }>('/api/destinations/spotlight', { count: 3 }),
    staleTime: 10 * 60_000,
  });
  const cards = spotlight.data?.items ?? [];
  const spots: { className: string; tilt: string }[] = [
    { className: 'left-0 top-[8%] w-[52%]', tilt: '-6deg' },
    { className: 'right-0 top-0 w-[47%]', tilt: '5deg' },
    { className: 'bottom-0 left-[25%] w-[50%]', tilt: '-2deg' },
  ];
  return (
    <div className="relative mx-auto aspect-[10/9] w-full max-w-[34rem]">
      {/* A flight path behind the pile, off to the next island, with a small plane at its end. */}
      <svg aria-hidden viewBox="0 0 100 90" className="pointer-events-none absolute inset-0 size-full overflow-visible text-accent">
        <path d="M30 40 C 52 28, 74 34, 84 50 S 94 78, 99 84" fill="none" stroke="currentColor" strokeWidth="0.8" className="flight-path" />
      </svg>
      <Plane aria-hidden className="absolute right-[-3%] top-[88%] size-7 rotate-[100deg] fill-accent text-accent drop-shadow" />
      {spots.map((spot, i) => {
        const d = cards[i];
        return (
          <div key={i} className={cn('absolute z-[1] animate-intro', spot.className)} style={{ animationDelay: `${200 + i * 140}ms` }}>
            {d ? (
              <Link
                to={paths.destination(d)}
                className="postcard-photo group block outline-none focus-visible:outline-2 focus-visible:outline-accent"
                style={{ '--tilt': spot.tilt } as CSSProperties}
              >
                <span className="block aspect-[4/3] overflow-hidden rounded-[3px] bg-subtle">
                  <DestinationImage cover={d.cover} category={d.category} alt={d.name} eager sizes="(min-width: 1024px) 18rem, 45vw" />
                </span>
                <span className="absolute inset-x-2 bottom-1 truncate font-display text-[14px] italic text-[#10263b]">
                  {d.name}, <span className="not-italic text-[#5d6d7e]">{d.province}</span>
                </span>
              </Link>
            ) : (
              <div className="postcard-photo" style={{ '--tilt': spot.tilt } as CSSProperties}>
                <Skeleton className="aspect-[4/3] w-full rounded-[3px]" />
              </div>
            )}
          </div>
        );
      })}
      {/* A postmark on the corner of the pile. */}
      <span aria-hidden className="stamp absolute bottom-[14%] left-[2%] z-[2] size-[5.5rem] bg-surface/85 text-center text-[10px] font-bold uppercase leading-tight tracking-[0.12em] backdrop-blur-sm">
        Philippines
        <br />
        7,641 islands
      </span>
    </div>
  );
}

/** One theme as a round sticker: its symbol in the theme colour, its name and how many destinations it has. */
function ThemeTile({ theme, count }: { theme: DestinationTheme; count: number | undefined }) {
  const Icon = CATEGORY_ICONS[themeCategories(theme)[0]!];
  const color = THEME_COLOR[theme];
  return (
    <Link
      to={`/destinations?theme=${theme}`}
      className="group flex h-full flex-col items-center gap-3 rounded-xl border border-line bg-surface px-4 pb-5 pt-6 text-center shadow-sm transition-[box-shadow,transform] duration-300 hover:-translate-y-1 hover:shadow-lg"
    >
      <span
        className="relative grid size-16 place-items-center rounded-full transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105"
        style={{ background: `color-mix(in srgb, ${color} 15%, var(--surface))`, color: `color-mix(in srgb, ${color} 85%, var(--ink))` }}
      >
        <span aria-hidden className="absolute inset-1 rounded-full border-[1.5px] border-dashed" style={{ borderColor: `color-mix(in srgb, ${color} 45%, transparent)` }} />
        <Icon className="size-7" aria-hidden />
      </span>
      <span>
        <span className="block font-display text-[1.15rem] font-semibold text-ink group-hover:text-accent-ink">{DESTINATION_THEME_LABELS[theme]}</span>
        <span className="mt-0.5 block text-[13px] text-ink-3">{count == null ? ' ' : fmt.plural(count, 'destination')}</span>
      </span>
    </Link>
  );
}

/**
 * Public Portal home. In order: the welcome with real destinations as postcards and the key numbers on a boarding
 * pass, how it works, the themes, places at their best this month, what the open data adds (where to stay and how to
 * get there), upcoming festivals and the latest travel guides – each section only when it has something to show.
 * Full figures live on /statistics.
 */
export default function HomePage() {
  useTitle(null);
  const { user } = useAuth();
  const month = new Date().getMonth() + 1;
  const stats = useQuery({ queryKey: ['stats', 'public'], queryFn: () => api.get<PublicStats>('/api/stats/public') });
  const seasonal = useQuery({
    queryKey: ['destinations', 'home-season', month],
    queryFn: () => api.get<Paginated<DestinationSummary>>('/api/destinations', { month, sort: 'featured', pageSize: 6 }),
  });
  const events = useQuery({
    queryKey: ['events', 'home-upcoming'],
    queryFn: () => api.get<Paginated<EventSummary>>('/api/events', { upcoming: 'true', pageSize: 4 }),
  });
  const guides = useQuery({
    queryKey: ['articles', 'home-latest'],
    queryFn: () => api.get<Paginated<ArticleSummary>>('/api/articles', { pageSize: 3 }),
  });

  const t = stats.data?.totals;
  const facts = t
    ? [
        { label: 'destinations', value: t.destinations, to: '/destinations' },
        { label: 'places to stay & eat', value: t.places, to: '/map' },
        { label: 'transport & safety points', value: t.facilities, to: '/map' },
        { label: 'provinces', value: t.provinces, to: '/statistics' },
      ]
    : null;
  const themeCounts = stats.data
    ? stats.data.byCategory.reduce<Partial<Record<DestinationTheme, number>>>((acc, c) => {
        const theme = CATEGORY_THEME[c.category];
        acc[theme] = (acc[theme] ?? 0) + c.count;
        return acc;
      }, {})
    : null;

  return (
    <div>
      {/* Welcome */}
      <section className="paper relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute -left-40 top-10 size-[28rem] rounded-full bg-sun-soft opacity-90 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-32 size-[26rem] rounded-full bg-accent-soft opacity-70 blur-3xl" />
        <div className="relative mx-auto grid max-w-[1400px] items-center gap-10 px-4 pb-6 pt-10 sm:px-6 sm:pt-14 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-6 lg:px-8 lg:pb-10 lg:pt-16">
          <div>
            <p className="animate-intro font-display text-[1.2rem] italic text-accent-ink">Mabuhay! Welcome to the islands.</p>
            <h1 className="mt-2 max-w-2xl animate-intro text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.02em] text-ink [animation-delay:80ms] sm:text-[3.6rem] xl:text-[4.1rem]">
              Find your next <span className="italic text-accent-ink">island</span>&nbsp;– and the way there.
            </h1>
            <p className="mt-5 max-w-xl animate-intro text-[16.5px] leading-relaxed text-ink-2 [animation-delay:160ms]">
              Beaches, volcanoes, heritage towns and fiestas across the Philippines on one map – with how easy each place is to reach,
              where to stay nearby and when it is at its best.
            </p>
            <div className="animate-intro [animation-delay:240ms]">
              <HeroSearch />
            </div>
            <div className="mt-5 flex animate-intro flex-wrap gap-2.5 [animation-delay:320ms]">
              <LinkButton to="/map" size="lg" variant="primary" icon={<MapIcon />}>
                Explore the map
              </LinkButton>
              <LinkButton to="/trips" size="lg" icon={<Route />}>
                Plan a trip
              </LinkButton>
            </div>
          </div>
          <div className="animate-intro [animation-delay:200ms] max-lg:mx-auto max-lg:w-full max-lg:max-w-md">
            <HeroPostcards />
          </div>
        </div>

        {/* The key numbers on a boarding pass. */}
        <div className="relative mx-auto max-w-[1400px] px-4 pb-4 sm:px-6 lg:px-8">
          <div className="ticket flex min-h-[5.5rem] animate-intro flex-wrap items-stretch overflow-hidden rounded-xl border border-line bg-surface shadow-md [--notch-at:50%] [animation-delay:400ms]">
            <div className="flex items-center gap-3 bg-navy px-6 py-4 text-on-navy max-sm:w-full">
              <Plane className="size-5 -rotate-12 text-[#ffb08a]" aria-hidden />
              <div className="leading-tight">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-on-navy-2">Boarding pass</p>
                <p className="font-display text-[1.1rem] font-semibold">PH · Open data</p>
              </div>
            </div>
            {facts ? (
              <ul className="grid flex-1 grid-cols-2 sm:grid-cols-4">
                {facts.map((f, i) => (
                  <li key={f.label} className={cn('flex', i > 0 && 'sm:border-l-2 sm:border-dashed sm:border-line', i % 2 === 1 && 'max-sm:border-l-2 max-sm:border-dashed max-sm:border-line')}>
                    <Link to={f.to} className="group flex w-full flex-col justify-center px-5 py-3.5 transition-colors hover:bg-hover">
                      <span className="font-display text-[1.75rem] font-semibold leading-none text-ink group-hover:text-accent-ink">
                        <CountUp value={f.value} format={roundNumber} />
                      </span>
                      <span className="mt-1.5 text-[12.5px] font-medium text-ink-3">{f.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : stats.isLoading ? (
              <div className="flex flex-1 items-center px-5">
                <Skeleton className="h-10 w-full" />
              </div>
            ) : null}
          </div>
        </div>
        <Wave className="text-canvas" />
      </section>

      <Page wide>
        <div className="space-y-16 py-2 lg:py-4">
          {/* How it works */}
          <Reveal as="section">
            <SectionHeader eyebrow="Three hops to your next trip" title="How TravelSphere works" />
            <ol className="relative grid gap-4 md:grid-cols-3">
              {/* The route between the steps. */}
              <span aria-hidden className="pointer-events-none absolute left-[16%] right-[16%] top-9 hidden border-t-2 border-dashed border-accent-line md:block" />
              {HOW_IT_WORKS.map((step, i) => (
                <Reveal as="li" key={step.title} delay={i * 90} className="relative rounded-xl border border-line bg-surface p-6 shadow-sm">
                  <span className="relative mb-4 grid size-12 place-items-center rounded-full bg-accent text-on-accent shadow-[0_8px_18px_-10px_rgb(194_65_12/0.8)]">
                    <step.icon className="size-5" aria-hidden />
                    <span className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-navy font-display text-[12px] font-bold text-on-navy ring-2 ring-surface">
                      {i + 1}
                    </span>
                  </span>
                  <span className="block font-display text-[1.2rem] font-semibold text-ink">{step.title}</span>
                  <span className="mt-1.5 block text-[14px] leading-relaxed text-ink-2">{step.text}</span>
                </Reveal>
              ))}
            </ol>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              {user ? (
                <>
                  <LinkButton to="/trips" variant="primary">
                    My trips
                  </LinkButton>
                  <LinkButton to="/suggest">Suggest a place</LinkButton>
                </>
              ) : (
                <>
                  <LinkButton to="/register" variant="primary">
                    Create a free account
                  </LinkButton>
                  <LinkButton to="/accessibility" variant="ghost" iconRight={<ArrowRight />}>
                    How accessibility is rated
                  </LinkButton>
                </>
              )}
            </div>
          </Reveal>

          {/* Themes */}
          <Reveal as="section">
            <SectionHeader eyebrow="Sun, summits or stories?" title="What are you in the mood for?" />
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {DESTINATION_THEMES.map((theme, i) => (
                <Reveal as="li" key={theme} delay={i * 60}>
                  <ThemeTile theme={theme} count={themeCounts ? (themeCounts[theme] ?? 0) : undefined} />
                </Reveal>
              ))}
            </ul>
          </Reveal>

          {/* At their best this month */}
          {seasonal.isLoading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-96 rounded-xl" />
              ))}
            </div>
          ) : (seasonal.data?.items.length ?? 0) > 0 ? (
            <Reveal as="section">
              <SectionHeader
                eyebrow={`In season · ${MONTH_NAMES[month - 1]}`}
                title={`At their best in ${MONTH_NAMES[month - 1]}`}
                description="Good weather, the right season or the harvest – and easy to reach. Pack your bags."
                to={`/destinations?month=${month}`}
              />
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {seasonal.data!.items.map((d, i) => (
                  <Reveal key={d.id} delay={(i % 3) * 90} className="h-full">
                    <DestinationCard destination={d} />
                  </Reveal>
                ))}
              </div>
            </Reveal>
          ) : null}

          {/* Stay, eat and get around – what the open data adds. */}
          {t && (
            <Reveal as="section" className="relative overflow-hidden rounded-2xl bg-navy px-6 py-9 text-on-navy shadow-lg sm:px-10">
              <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[#e2552a] opacity-25 blur-3xl" />
              <div aria-hidden className="pointer-events-none absolute -bottom-24 left-1/3 size-72 rounded-full bg-[#0e7490] opacity-30 blur-3xl" />
              <div className="relative grid items-center gap-8 lg:grid-cols-[1.1fr_1fr]">
                <div>
                  <p className="font-display text-[1.05rem] italic text-[#ffb08a]">Beyond the postcard</p>
                  <h2 className="mt-1 text-[1.9rem] font-semibold leading-tight">Where to sleep, eat and catch the next boat</h2>
                  <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-on-navy-2">
                    Every destination page lists the hotels, inns, restaurants and ATMs around it, and the map shows them with the
                    airports, ports, terminals, hospitals and police stations – {fmt.number(t.places + t.facilities)} places from open
                    data, kept up to date by tourism officers with the import tools.
                  </p>
                  <LinkButton to="/map" variant="primary" className="mt-5" icon={<MapIcon />}>
                    Open the map
                  </LinkButton>
                </div>
                <ul className="grid grid-cols-3 gap-3">
                  {[
                    { icon: BedDouble, label: 'to stay & eat', value: t.places },
                    { icon: Ship, label: 'transport, health & safety points', value: t.facilities },
                    { icon: MapPin, label: 'destinations with their surroundings', value: t.destinations },
                  ].map((item) => (
                    <li key={item.label} className="rounded-xl border border-white/10 bg-white/5 p-4 backdrop-blur-sm">
                      <item.icon className="size-5 text-[#ffb08a]" aria-hidden />
                      <p className="mt-3 font-display text-[1.5rem] font-semibold leading-none">{fmt.compact(item.value)}</p>
                      <p className="mt-1.5 text-[12px] leading-snug text-on-navy-2">{item.label}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          )}

          {/* Festivals & events */}
          {(events.data?.items.length ?? 0) > 0 && (
            <Reveal as="section">
              <SectionHeader
                eyebrow="Fiesta season"
                title="Festivals & events"
                description="Fiestas, cultural shows and sports events coming up across the islands."
                to="/events"
                linkLabel="All events"
              />
              <div className="grid gap-4 md:grid-cols-2">
                {events.data!.items.map((e, i) => (
                  <Reveal key={e.id} delay={(i % 2) * 90} className="h-full">
                    <EventCard event={e} />
                  </Reveal>
                ))}
              </div>
            </Reveal>
          )}

          {/* Travel guides */}
          {(guides.data?.items.length ?? 0) > 0 && (
            <Reveal as="section">
              <SectionHeader eyebrow="Before you go" title="Travel guides" description="Tips, itineraries and stories for travelling the Philippines." to="/guides" />
              <div className="grid gap-4 md:grid-cols-3">
                {guides.data!.items.map((a, i) => (
                  <Reveal key={a.id} delay={i * 90} className="h-full">
                    <ArticleCard article={a} />
                  </Reveal>
                ))}
              </div>
            </Reveal>
          )}
        </div>
      </Page>
    </div>
  );
}
