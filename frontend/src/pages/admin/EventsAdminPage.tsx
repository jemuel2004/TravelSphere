import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarDays, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import type { EventSummary, Paginated } from '@shared/types';
import { EventCategoryBadge, PublishStatusBadge } from '@/components/domain/Badges';
import { Badge } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { SearchInput } from '@/components/ui/Form';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { PublishButtons } from '@/features/publishing/PublishControls';
import { StatusTabs } from '@/features/publishing/StatusTabs';
import { useStatusParam } from '@/features/publishing/usePublish';
import { useDebounced } from '@/hooks';
import { useManage } from '@/hooks/auth';
import { fmt, todayIso } from '@/lib/format';
import { api } from '@/services/api';

/** Admin Panel → Festivals & events: from draft to published. Current and coming events are listed first. */
export default function EventsAdminPage() {
  const [status, setStatus] = useStatusParam();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [q, setQ] = useState('');
  const debounced = useDebounced(q.trim(), 300);
  const { canPublish } = useManage();
  const query = { status, q: debounced || undefined, page, pageSize: 25 };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-events', query],
    queryFn: () => api.get<Paginated<EventSummary>>('/api/events', query),
    placeholderData: keepPreviousData,
  });
  const today = todayIso();
  const items = data?.items ?? [];
  const setPage = (p: number) =>
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        if (p > 1) n.set('page', String(p));
        else n.delete('page');
        return n;
      },
      { replace: true },
    );

  return (
    <Page wide>
      <PageHeader
        title="Festivals & events"
        description="Fiestas, cultural shows, food fairs and races travellers can plan a trip around."
        actions={
          <LinkButton to="/admin/events/new" variant="primary" icon={<Plus />}>
            New event
          </LinkButton>
        }
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <StatusTabs type="events" value={status} onChange={setStatus} />
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            if (page > 1) setPage(1);
          }}
          placeholder="Search events or places"
          label="Search events"
          className="lg:w-72"
        />
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={6} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<CalendarDays />}
          title={debounced ? 'No events match the search' : 'No events'}
          description={debounced ? 'Try another name or place.' : 'Add a festival, a fiesta or a cultural event.'}
        />
      ) : (
        <>
          <Card padded={false} className={isFetching ? 'opacity-70 transition-opacity' : undefined}>
            <DataTable
              caption="Festivals and events"
              rows={items}
              rowKey={(e) => e.id}
              columns={[
                {
                  key: 'title',
                  header: 'Event',
                  cell: (e) => (
                    <span className="block min-w-0">
                      <Link to={`/admin/events/${e.id}`} className="-my-1.5 block truncate py-1.5 font-medium text-ink hover:text-accent-ink">
                        {e.title}
                      </Link>
                      <span className="block truncate text-[12.5px] text-ink-3">
                        {e.locationName}, {e.province}
                      </span>
                    </span>
                  ),
                },
                { key: 'when', header: 'When', cell: (e) => <span className="whitespace-nowrap text-ink">{fmt.dateRange(e.startsOn, e.endsOn)}</span> },
                { key: 'category', header: 'Category', mobile: false, cell: (e) => <EventCategoryBadge category={e.category} /> },
                {
                  key: 'destination',
                  header: 'Destination',
                  wideOnly: true,
                  cell: (e) =>
                    e.destination ? (
                      <Link to={`/admin/destinations/${e.destination.id}`} className="text-ink-2 hover:text-accent-ink">
                        {e.destination.name}
                      </Link>
                    ) : (
                      <span className="text-ink-3">–</span>
                    ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  cell: (e) => (
                    <span className="flex flex-wrap gap-1">
                      <PublishStatusBadge status={e.status} />
                      {e.endsOn < today ? <Badge>Ended</Badge> : e.startsOn <= today ? <Badge tone="success">Happening now</Badge> : null}
                    </span>
                  ),
                },
              ]}
              actions={(e) => (
                <>
                  <LinkButton to={`/admin/events/${e.id}`} size="sm">
                    Manage
                  </LinkButton>
                  {(e.status !== 'published' || canPublish) && (
                    <LinkButton to={`/admin/events/${e.id}/edit`} size="sm" variant="ghost">
                      Edit
                    </LinkButton>
                  )}
                  <PublishButtons type="events" id={e.id} title={e.title} status={e.status} />
                </>
              )}
            />
          </Card>
          <Pagination page={page} pageSize={data!.pageSize} total={data!.total} onChange={setPage} />
        </>
      )}
    </Page>
  );
}
