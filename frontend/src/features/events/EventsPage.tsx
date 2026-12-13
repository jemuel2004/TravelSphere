import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarDays, X } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { EVENT_CATEGORIES, EVENT_CATEGORY_LABELS, MONTHS, REGION_CODES, regionLabel, type EventCategory, type RegionCode } from '@shared/constants';
import type { EventSummary, Paginated } from '@shared/types';
import { cn } from '@/components/ui/cn';
import { SearchInput, Select } from '@/components/ui/Form';
import { Page, PageHeader, Pagination, Tabs } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useDebounced } from '@/hooks';
import { toDate } from '@/lib/format';
import { api } from '@/services/api';
import { useStatusScope } from '@/services/queries';
import { EventCard } from './EventCard';

const monthHeading = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' });
const PAGE_SIZE = 24;

const isCategory = (v: string | null): v is EventCategory => EVENT_CATEGORIES.some((c) => c === v);
const isRegion = (v: string | null): v is RegionCode => REGION_CODES.some((r) => r === v);

/**
 * Public Portal → Festivals & events: what is on across the islands, grouped by month. The month chips work like a
 * festival calendar (most fiestas return on similar dates every year).
 */
export default function EventsPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'all' ? 'all' : 'upcoming';
  const category = isCategory(params.get('category')) ? (params.get('category') as EventCategory) : undefined;
  const region = isRegion(params.get('region')) ? (params.get('region') as RegionCode) : undefined;
  const monthParam = Number(params.get('month'));
  const month = Number.isInteger(monthParam) && monthParam >= 1 && monthParam <= 12 ? monthParam : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const q = useDebounced((params.get('q') ?? '').trim(), 300);
  const scope = useStatusScope('events');

  const query = { upcoming: view === 'upcoming' || undefined, category, region, month, q: q || undefined, status: scope, page, pageSize: PAGE_SIZE };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['events', query],
    queryFn: () => api.get<Paginated<EventSummary>>('/api/events', query),
    placeholderData: keepPreviousData,
  });

  const set = (patch: Record<string, string | null>, push = false) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: !push });
  };
  const filtered = !!(category || region || month || params.get('q'));

  // Group the page by the month the events start in.
  const groups: { key: string; label: string; items: EventSummary[] }[] = [];
  for (const e of data?.items ?? []) {
    const key = e.startsOn.slice(0, 7);
    const last = groups.at(-1);
    if (last?.key === key) last.items.push(e);
    else groups.push({ key, label: monthHeading.format(toDate(`${key}-01`)), items: [e] });
  }

  return (
    <Page wide>
      <PageHeader
        title="Festivals & events"
        description="Fiestas, cultural shows, food fairs and races across the islands – most return every year around the same dates."
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Tabs
          label="Which events"
          value={view}
          onChange={(v) => set({ view: v === 'all' ? 'all' : null })}
          tabs={[
            { value: 'upcoming', label: 'Upcoming' },
            { value: 'all', label: 'All events' },
          ]}
        />
        <div className="flex flex-1 flex-col gap-2 sm:flex-row lg:justify-end">
          <SearchInput value={params.get('q') ?? ''} onChange={(v) => set({ q: v || null })} placeholder="Search by name or town" label="Search events" className="sm:flex-1 lg:max-w-xs" />
          <Select aria-label="Kind of event" value={category ?? ''} onChange={(e) => set({ category: e.target.value || null })} className="sm:w-44">
            <option value="">Every kind</option>
            {EVENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EVENT_CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
          <Select aria-label="Region" value={region ?? ''} onChange={(e) => set({ region: e.target.value || null })} className="sm:w-48">
            <option value="">All regions</option>
            {REGION_CODES.map((r) => (
              <option key={r} value={r}>
                {regionLabel(r)}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div role="group" aria-label="Month" className="-mx-1 mb-5 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button
          type="button"
          aria-pressed={!month}
          onClick={() => set({ month: null })}
          className={cn(
            'shrink-0 rounded-full border px-3 py-1.5 text-[13px] transition-colors pointer-coarse:min-h-10',
            !month ? 'border-accent bg-accent-soft font-medium text-accent-ink' : 'border-line bg-surface text-ink-2 hover:bg-hover',
          )}
        >
          Any month
        </button>
        {MONTHS.map((m, i) => (
          <button
            key={m}
            type="button"
            aria-pressed={month === i + 1}
            onClick={() => set({ month: month === i + 1 ? null : String(i + 1) })}
            className={cn(
              'shrink-0 rounded-full border px-3 py-1.5 text-[13px] transition-colors pointer-coarse:min-h-10',
              month === i + 1 ? 'border-accent bg-accent-soft font-medium text-accent-ink' : 'border-line bg-surface text-ink-2 hover:bg-hover',
            )}
          >
            {m}
          </button>
        ))}
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : !data?.items.length ? (
        <EmptyState
          icon={<CalendarDays />}
          title={filtered ? 'No events match' : view === 'upcoming' ? 'No upcoming events yet' : 'No events yet'}
          description={filtered ? 'Try another month or region.' : 'Check back soon – the tourism offices add festivals throughout the year.'}
          action={
            filtered ? (
              <button type="button" onClick={() => set({ q: null, category: null, region: null, month: null })} className="inline-flex items-center gap-1 text-[13.5px] font-medium text-accent-ink hover:underline">
                <X className="size-4" aria-hidden /> Clear the filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className={cn('space-y-8 transition-opacity', isFetching && 'opacity-70')}>
          {groups.map((g) => (
            <section key={g.key} aria-labelledby={`month-${g.key}`}>
              <h2 id={`month-${g.key}`} className="mb-3 flex items-center gap-3 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-3">
                {g.label}
                <span className="h-px flex-1 bg-line" aria-hidden />
              </h2>
              <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {g.items.map((e, i) => (
                  <Reveal as="li" key={e.id} delay={(i % 3) * 60} className="h-full">
                    <EventCard event={e} showStatus={scope === 'all'} />
                  </Reveal>
                ))}
              </ul>
            </section>
          ))}
          <Pagination
            page={page}
            pageSize={data.pageSize}
            total={data.total}
            onChange={(p) => {
              set({ page: p > 1 ? String(p) : null }, true);
              document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </div>
      )}
    </Page>
  );
}
