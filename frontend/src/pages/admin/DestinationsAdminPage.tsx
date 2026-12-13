import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, MapPinned, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { EXPORT_FORMAT_LABELS, EXPORT_FORMATS, REGION_CODES, regionLabel, type RegionCode } from '@shared/constants';
import type { DestinationSummary, Paginated } from '@shared/types';
import { CategoryBadge, GradeBadge, PublishStatusBadge } from '@/components/domain/Badges';
import { Stars } from '@/components/domain/StarRating';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { SearchInput, Select } from '@/components/ui/Form';
import { Menu } from '@/components/ui/Menu';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { PublishButtons } from '@/features/publishing/PublishControls';
import { StatusTabs } from '@/features/publishing/StatusTabs';
import { useStatusParam } from '@/features/publishing/usePublish';
import { useDebounced } from '@/hooks';
import { useManage } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { api, buildUrl } from '@/services/api';

const SORTS = { name: 'Name', recent: 'Recently changed', access: 'Most accessible', rating: 'Best rated' } as const;
type Sort = keyof typeof SORTS;
const isSort = (v: string | null): v is Sort => !!v && v in SORTS;
const isRegion = (v: string | null): v is RegionCode => REGION_CODES.some((r) => r === v);
const ASSESSED = { all: 'Any accessibility', no: 'Provisional grade only', yes: 'Assessed on site' } as const;
type Assessed = keyof typeof ASSESSED;

/** Admin Panel → Destinations: every profile from draft to published, with its grade, rating and status. */
export default function DestinationsAdminPage() {
  const [status, setStatus] = useStatusParam();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const sort: Sort = isSort(params.get('sort')) ? (params.get('sort') as Sort) : 'name';
  const region = isRegion(params.get('region')) ? (params.get('region') as RegionCode) : undefined;
  const assessed: Assessed = params.get('assessed') === 'yes' ? 'yes' : params.get('assessed') === 'no' ? 'no' : 'all';
  const [q, setQ] = useState(params.get('q') ?? '');
  const debounced = useDebounced(q.trim(), 300);
  const { canPublish, can } = useManage();

  const filters = {
    status,
    q: debounced || undefined,
    region,
    assessed: assessed === 'all' ? undefined : String(assessed === 'yes'),
  };
  const query = { ...filters, sort, page, pageSize: 25 };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-destinations', query],
    queryFn: () => api.get<Paginated<DestinationSummary>>('/api/destinations', query),
    placeholderData: keepPreviousData,
  });
  const items = data?.items ?? [];
  /** Changes URL parameters; any change other than the page goes back to page 1. */
  const update = (patch: Record<string, string | undefined>) =>
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v) n.set(k, v);
          else n.delete(k);
        }
        if (!('page' in patch)) n.delete('page');
        return n;
      },
      { replace: true },
    );

  return (
    <Page wide>
      <PageHeader
        title="Destinations"
        description="Destination profiles from draft to published. Staff prepare them; an administrator publishes."
        actions={
          <>
            <Menu
              items={EXPORT_FORMATS.map((f) => ({
                key: f,
                label: EXPORT_FORMAT_LABELS[f],
                icon: <Download />,
                onSelect: () => window.location.assign(buildUrl('/api/destinations/export', { ...filters, format: f })),
              }))}
              header={<p className="text-[12.5px] text-ink-3">The destinations in this list (all pages)</p>}
              trigger={({ open, toggle, id }) => (
                <Button icon={<Download />} onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}>
                  Download
                </Button>
              )}
            />
            <LinkButton to="/admin/destinations/new" variant="primary" icon={<Plus />}>
              New destination
            </LinkButton>
          </>
        }
      />
      <StatusTabs type="destinations" value={status} onChange={setStatus} className="mb-4" />
      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_12rem_12rem_11rem]">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            update({ q: v.trim() || undefined });
          }}
          placeholder="Search by name or town"
          label="Search destinations"
        />
        <Select aria-label="Region" value={region ?? ''} onChange={(e) => update({ region: e.target.value || undefined })}>
          <option value="">All regions</option>
          {REGION_CODES.map((r) => (
            <option key={r} value={r}>
              {regionLabel(r)}
            </option>
          ))}
        </Select>
        <Select aria-label="Accessibility assessment" value={assessed} onChange={(e) => update({ assessed: e.target.value === 'all' ? undefined : e.target.value })}>
          {(Object.keys(ASSESSED) as Assessed[]).map((k) => (
            <option key={k} value={k}>
              {ASSESSED[k]}
            </option>
          ))}
        </Select>
        <Select aria-label="Sort by" value={sort} onChange={(e) => update({ sort: e.target.value === 'name' ? undefined : e.target.value })}>
          {(Object.keys(SORTS) as Sort[]).map((k) => (
            <option key={k} value={k}>
              {SORTS[k]}
            </option>
          ))}
        </Select>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={8} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<MapPinned />}
          title={debounced || region || assessed !== 'all' ? 'No destinations match' : 'No destinations yet'}
          description={debounced || region || assessed !== 'all' ? 'Try another search or filter.' : 'Add the first destination profile.'}
          action={
            !debounced && !region && assessed === 'all' ? (
              <LinkButton to="/admin/destinations/new" variant="primary" icon={<Plus />}>
                New destination
              </LinkButton>
            ) : undefined
          }
        />
      ) : (
        <>
          <p className="mb-2 text-[13px] text-ink-3" aria-live="polite">
            {fmt.plural(data!.total, 'destination')}
          </p>
          <Card padded={false} className={isFetching ? 'opacity-70 transition-opacity' : undefined}>
            <DataTable
              caption="Destinations"
              rows={items}
              rowKey={(d) => d.id}
              columns={[
                {
                  key: 'name',
                  header: 'Destination',
                  cell: (d) => (
                    <span className="block min-w-0">
                      <Link to={`/admin/destinations/${d.id}`} className="-my-1.5 block truncate py-1.5 font-medium text-ink hover:text-accent-ink">
                        {d.name}
                      </Link>
                      <span className="block truncate text-[12.5px] text-ink-3">
                        {d.municipality}, {d.province}
                      </span>
                    </span>
                  ),
                },
                { key: 'category', header: 'Type', mobile: false, cell: (d) => <CategoryBadge category={d.category} /> },
                {
                  key: 'access',
                  header: 'Accessibility',
                  cell: (d) => <GradeBadge grade={d.access.grade} score={d.access.score} provisional={d.access.provisional} size="sm" showLabel />,
                },
                {
                  key: 'rating',
                  header: 'Rating',
                  wideOnly: true,
                  cell: (d) =>
                    d.ratingCount ? (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-ink-3">
                        <Stars value={d.ratingAvg} size="sm" /> <span className="tabular">({d.ratingCount})</span>
                      </span>
                    ) : (
                      <span className="text-ink-3">–</span>
                    ),
                },
                { key: 'updated', header: 'Changed', wideOnly: true, cell: (d) => <span className="whitespace-nowrap text-ink-3">{fmt.relative(d.updatedAt)}</span> },
                { key: 'status', header: 'Status', cell: (d) => <PublishStatusBadge status={d.status} /> },
              ]}
              actions={(d) => (
                <>
                  <LinkButton to={`/admin/destinations/${d.id}`} size="sm">
                    Manage
                  </LinkButton>
                  {can('destinations.edit') && (d.status !== 'published' || canPublish) && (
                    <LinkButton to={`/admin/destinations/${d.id}/edit`} size="sm" variant="ghost">
                      Edit
                    </LinkButton>
                  )}
                  <PublishButtons type="destinations" id={d.id} title={d.name} status={d.status} />
                </>
              )}
            />
          </Card>
          <Pagination page={page} pageSize={data!.pageSize} total={data!.total} onChange={(p) => update({ page: p > 1 ? String(p) : undefined })} />
        </>
      )}
    </Page>
  );
}
