import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import type { AuditEntry, Paginated } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { SearchInput, Select } from '@/components/ui/Form';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { api } from '@/services/api';
import { fmt } from '@/lib/format';
import { useDebounced } from '@/hooks';

const PAGE_SIZE = 50;

export default function AuditPage() {
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const debouncedAction = useDebounced(action, 300);
  const query = { entity, action: debouncedAction, page, pageSize: PAGE_SIZE };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['audit', query],
    queryFn: () => api.get<Paginated<AuditEntry> & { entities: string[] }>('/api/audit', query),
    placeholderData: keepPreviousData,
  });
  return (
    <Page wide>
      <PageHeader title="Audit log" />
      <div className="mb-4 grid gap-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
        <Select aria-label="Entity" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }}>
          <option value="">All records</option>
          {data?.entities.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </Select>
        <SearchInput value={action} onChange={(v) => { setAction(v); setPage(1); }} placeholder="Action starts with… (e.g. destinations.publish)" label="Filter by action" />
      </div>
      <Card padded={false}>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <LoadingRows className="p-5" />
        ) : !data?.items.length ? (
          <EmptyState icon={<History />} title="No entries" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13px]">
              <thead className="border-b border-line bg-subtle/60 text-left text-ink-3">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">When</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Who</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Action</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Summary</th>
                  <th scope="col" className="px-5 py-2.5 font-medium">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((a) => (
                  <tr key={a.id} className="align-top">
                    <td className="tabular whitespace-nowrap px-5 py-2.5 text-ink-2">{fmt.dateTime(a.createdAt)}</td>
                    <td className="px-3 py-2.5 text-ink">{a.actor?.fullName ?? <span className="text-ink-3">System</span>}</td>
                    <td className="px-3 py-2.5">
                      <Badge>{a.action}</Badge>
                    </td>
                    <td className="px-3 py-2.5 text-ink">
                      {a.summary}
                      {a.entityId && <span className="text-ink-3"> · {a.entity} #{a.entityId}</span>}
                    </td>
                    <td className="tabular px-5 py-2.5 text-ink-3">{a.ip ?? '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />}
    </Page>
  );
}
