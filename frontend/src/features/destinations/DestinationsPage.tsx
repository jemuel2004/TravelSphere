import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, Map as MapIcon, MapPinned, SlidersHorizontal, X } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { EXPORT_FORMAT_LABELS, EXPORT_FORMATS } from '@shared/constants';
import type { DestinationSummary, Paginated } from '@shared/types';
import { DestinationCard } from '@/components/domain/DestinationCard';
import { Button, LinkButton } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { SearchInput, Select } from '@/components/ui/Form';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { Menu } from '@/components/ui/Menu';
import { Drawer } from '@/components/ui/Modal';
import { Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useDebounced } from '@/hooks';
import { usePaths } from '@/lib/area';
import { fmt } from '@/lib/format';
import { getPosition } from '@/lib/geolocation';
import { buildUrl, api } from '@/services/api';
import { useStatusScope } from '@/services/queries';
import { FilterFields } from './FilterFields';
import { CLEAR_FILTERS, activeFilterCount, filterQuery, readFilters, withFilters, type Filters } from './filters';

const SORTS = [
  ['featured', 'Featured'],
  ['name', 'Name (A–Z)'],
  ['rating', 'Top rated'],
  ['access', 'Most accessible'],
  ['recent', 'Newest'],
  ['distance', 'Nearest to me'],
] as const;
type Sort = (typeof SORTS)[number][0];
const isSort = (v: string | null): v is Sort => SORTS.some(([s]) => s === v);
const PAGE_SIZE = 24;

/**
 * Public Portal → Destinations: search (typos forgiven), filters beside the list (a drawer on phones), sorting –
 * including by distance from the visitor – and downloads of the filtered list for spreadsheets and GIS.
 */
export default function DestinationsPage() {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  // Featured first (profiles by tourism officers, with photos); a search lists the closest names first instead.
  const sort: Sort = isSort(params.get('sort')) ? (params.get('sort') as Sort) : 'featured';
  const near = params.get('near');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const paths = usePaths();
  const toast = useToast();
  const scope = useStatusScope('destinations');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [locating, setLocating] = useState(false);

  // The search text lives in the URL (replaced, not pushed, while typing); the API is asked after a short pause.
  const q = useDebounced((filters.q ?? '').trim(), 300);
  const apiSort = (sort === 'distance' && !near) || (sort === 'featured' && q) ? 'name' : sort;
  const query = { ...filterQuery(filters, scope), q: q || undefined, sort: apiSort, near: sort === 'distance' ? (near ?? undefined) : undefined, page, pageSize: PAGE_SIZE };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['destinations', query],
    queryFn: () => api.get<Paginated<DestinationSummary>>('/api/destinations', query),
    placeholderData: keepPreviousData,
  });

  const update = (patch: Filters) => setParams(withFilters(params, patch), { replace: true });
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: key !== 'page' });
  };
  const chooseSort = async (next: Sort) => {
    if (next !== 'distance') {
      const p = new URLSearchParams(params);
      if (next === 'featured') p.delete('sort');
      else p.set('sort', next);
      p.delete('near');
      p.delete('page');
      setParams(p, { replace: true });
      return;
    }
    setLocating(true);
    try {
      const pos = await getPosition();
      const p = new URLSearchParams(params);
      p.set('sort', 'distance');
      p.set('near', `${pos.lat.toFixed(4)},${pos.lng.toFixed(4)}`);
      p.delete('page');
      setParams(p, { replace: true });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLocating(false);
    }
  };

  const count = activeFilterCount(filters);
  const exportQuery = filterQuery(filters, scope);
  const filterPanel = <FilterFields filters={filters} onChange={update} count={data?.total ?? null} />;

  return (
    <Page wide>
      <PageHeader
        title="Destinations"
        description="Beaches, mountains, heritage towns and more across the Philippines – with how easy each one is to reach."
        actions={
          <>
            <LinkButton to={paths.map(filters)} icon={<MapIcon />}>
              Show on map
            </LinkButton>
            <Menu
              items={EXPORT_FORMATS.map((f) => ({
                key: f,
                label: EXPORT_FORMAT_LABELS[f],
                icon: <Download />,
                onSelect: () => window.location.assign(buildUrl('/api/destinations/export', { ...exportQuery, format: f })),
              }))}
              header={<p className="text-[12.5px] text-ink-3">The destinations that match the filters</p>}
              trigger={({ open, toggle, id }) => (
                <Button icon={<Download />} onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}>
                  Download
                </Button>
              )}
            />
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[18.5rem_minmax(0,1fr)]">
        <aside aria-label="Filters" className="hidden lg:block">
          <div className="sticky top-4 max-h-[calc(100dvh-8rem)] overflow-y-auto rounded-xl border border-line bg-surface p-4 shadow-xs">{filterPanel}</div>
        </aside>

        <div className="min-w-0">
          <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <SearchInput
              value={filters.q ?? ''}
              onChange={(v) => update({ q: v || undefined })}
              placeholder="Search by name, town or province"
              label="Search destinations"
              className="sm:flex-1"
            />
            <div className="flex gap-2">
              <Button icon={<SlidersHorizontal />} onClick={() => setFiltersOpen(true)} className="lg:hidden">
                Filters{count > 0 && <span className="tabular rounded-full bg-accent px-1.5 text-[11px] font-semibold text-on-accent">{count}</span>}
              </Button>
              <Select aria-label="Sort by" value={sort} disabled={locating} onChange={(e) => void chooseSort(e.target.value as Sort)} className="sm:w-48">
                {SORTS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {value === 'distance' && locating ? 'Finding your location…' : label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {(count > 0 || filters.q) && (
            <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px] text-ink-2" aria-live="polite">
              <span>{data ? `${fmt.plural(data.total, 'destination')} found` : 'Searching…'}</span>
              {count > 0 && (
                <button type="button" onClick={() => update(CLEAR_FILTERS)} className="inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 font-medium text-accent-ink hover:bg-accent-soft">
                  <X className="size-3.5" aria-hidden /> Clear {fmt.plural(count, 'filter')}
                </button>
              )}
            </div>
          )}

          {error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : isLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-80" />
              ))}
            </div>
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={<MapPinned />}
              title="No destinations match"
              description="Try a shorter search, or remove a filter or two."
              action={
                count > 0 ? (
                  <Button onClick={() => update(CLEAR_FILTERS)} icon={<X />}>
                    Clear the filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <ul className={isFetching ? 'grid gap-4 opacity-70 transition-opacity sm:grid-cols-2 xl:grid-cols-3' : 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3'}>
                {data.items.map((d, i) => (
                  <Reveal as="li" key={d.id} delay={(i % 3) * 60} className="h-full">
                    <DestinationCard destination={d} heading="h2" showStatus={scope === 'all'} />
                  </Reveal>
                ))}
              </ul>
              <Pagination
                page={page}
                pageSize={data.pageSize}
                total={data.total}
                onChange={(p) => {
                  setParam('page', p > 1 ? String(p) : null);
                  document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </>
          )}
        </div>
      </div>

      <Drawer open={filtersOpen} onClose={() => setFiltersOpen(false)} label="Filters" side="bottom">
        <div className="flex max-h-[85dvh] flex-col">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-[15px] font-semibold text-ink">Filters</h2>
            <Button size="sm" variant="primary" onClick={() => setFiltersOpen(false)}>
              Show {data ? fmt.plural(data.total, 'result') : 'results'}
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">{filterPanel}</div>
        </div>
      </Drawer>
    </Page>
  );
}
