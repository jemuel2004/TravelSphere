import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { IMPORT_DATASET_INFO, IMPORT_STATUS_LABELS, type ImportStatus } from '@shared/imports';
import type { ImportJobDTO } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';
import { bytes, seconds, STATUS_TONE } from './format';

const WORKING: ImportStatus[] = ['uploading', 'analyzing', 'committing'];

/** The latest imports, newest first: what they changed, how long they took, and a way back to each. */
export function ImportHistory({ onOpen }: { onOpen: (id: number) => void }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['imports'],
    queryFn: async () => (await api.get<{ items: ImportJobDTO[] }>('/api/imports')).items,
    refetchInterval: (query) => (query.state.data?.some((j) => WORKING.includes(j.status) || (j.status === 'completed' && j.phase)) ? 2000 : false),
  });

  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (isLoading) return <LoadingRows rows={6} />;
  if (!data?.length)
    return <EmptyState icon={<History />} title="No imports yet" description="Imports you and other staff run appear here, with what each one changed." />;

  return (
    <Card padded={false}>
      <DataTable
        caption="Latest imports"
        rows={data}
        rowKey={(j) => j.id}
        columns={[
          {
            key: 'file',
            header: 'File',
            cell: (j) => (
              <button type="button" onClick={() => onOpen(j.id)} className="group block w-full min-w-0 text-left">
                <span className="block truncate font-medium text-ink group-hover:text-accent-ink">{j.fileName}</span>
                <span className="block truncate text-[12.5px] text-ink-3">
                  {IMPORT_DATASET_INFO[j.dataset].label} · {bytes(j.fileBytes)} · #{j.id}
                </span>
              </button>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            cell: (j) => (
              <Badge tone={STATUS_TONE[j.status]}>
                {j.status === 'completed' && j.phase ? 'Downloading photos' : IMPORT_STATUS_LABELS[j.status]}
              </Badge>
            ),
          },
          {
            key: 'result',
            header: 'Result',
            mobile: false,
            cell: (j) => (
              <span className="whitespace-nowrap tabular text-ink-2">
                {j.status === 'completed' || j.status === 'undone'
                  ? `+${fmt.number(j.inserted)} new · ${fmt.number(j.updated)} updated`
                  : `${fmt.number(j.rowsRead)} rows read`}
              </span>
            ),
          },
          {
            key: 'time',
            header: 'Time',
            mobile: false,
            wideOnly: true,
            cell: (j) => <span className="whitespace-nowrap tabular text-ink-3">{j.readMs != null ? seconds(j.readMs + (j.mergeMs ?? 0)) : '–'}</span>,
          },
          {
            key: 'when',
            header: 'Started',
            mobile: false,
            cell: (j) => (
              <span className="block whitespace-nowrap text-[13px] text-ink-2">
                {fmt.relative(j.createdAt)}
                <span className="block text-[12px] text-ink-3">{j.createdBy?.fullName ?? 'Command line'}</span>
              </span>
            ),
          },
        ]}
        actions={(j) => (
          <Button size="sm" onClick={() => onOpen(j.id)}>
            Open
          </Button>
        )}
      />
    </Card>
  );
}
