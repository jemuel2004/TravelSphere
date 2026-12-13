import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarClock, ClipboardCheck, ClipboardPlus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { regionLabel } from '@shared/constants';
import type { AssessmentWorkItem } from '@shared/types';
import { GradeBadge, PublishStatusBadge } from '@/components/domain/Badges';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { SearchInput } from '@/components/ui/Form';
import { Page, PageHeader, Tabs } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { AssessmentFormModal } from '@/features/destinations/AssessmentForm';
import { useDestination } from '@/features/destinations/queries';
import { useDebounced } from '@/hooks';
import { networkComponents } from '@/lib/destinations';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';
import { useAdminSummary } from '@/services/queries';

type View = 'due' | 'all';

/**
 * Admin Panel → Assessments: the assessors' work list. Destinations never assessed come first, then those whose latest
 * assessment is more than a year old. "Record" opens the assessment form right here.
 */
export default function AssessmentsPage() {
  const [params, setParams] = useSearchParams();
  const view: View = params.get('due') === 'true' ? 'due' : 'all';
  const [q, setQ] = useState('');
  const debounced = useDebounced(q.trim(), 300);
  const summary = useAdminSummary();
  const query = { q: debounced || undefined, due: view === 'due' ? 'true' : undefined };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['assessment-overview', query],
    queryFn: async () => (await api.get<{ items: AssessmentWorkItem[] }>('/api/assessments/overview', query)).items,
    placeholderData: keepPreviousData,
  });
  const [recordFor, setRecordFor] = useState<number | null>(null);
  const target = useDestination(recordFor ?? undefined);
  const items = data ?? [];
  const a = summary.data?.assessments;

  return (
    <Page wide>
      <PageHeader
        title="Accessibility assessments"
        description="Visit a destination, check the road, the effort to get there, its facilities and its features for persons with disability – the grade stops being provisional."
        actions={
          <LinkButton to="/admin/map?color=grade" icon={<ClipboardCheck />}>
            Grades on the map
          </LinkButton>
        }
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <Tabs<View>
          label="Which destinations"
          value={view}
          onChange={(v) => setParams(v === 'due' ? { due: 'true' } : {}, { replace: true })}
          tabs={[
            { value: 'all', label: 'All destinations' },
            { value: 'due', label: 'Due', count: a ? a.unassessed + a.stale : undefined },
          ]}
        />
        <SearchInput value={q} onChange={setQ} placeholder="Search by name or province" label="Search destinations" className="lg:w-72" />
      </div>
      {a && (
        <p className="mb-3 text-[13px] text-ink-3">
          {fmt.plural(a.unassessed, 'destination')} never assessed · {fmt.number(a.stale)} assessed more than a year ago ·{' '}
          {fmt.plural(a.recordedLast30Days, 'assessment')} recorded in the last 30 days
        </p>
      )}
      {target.error && recordFor != null && (
        <p role="alert" className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger-ink">
          The destination could not be opened: {errorMessage(target.error)}
        </p>
      )}

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={8} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck />}
          title={debounced ? 'No destinations match' : view === 'due' ? 'Nothing is due' : 'No destinations yet'}
          description={debounced ? 'Try another name or province.' : view === 'due' ? 'Every destination has an assessment from the last twelve months.' : undefined}
        />
      ) : (
        <Card padded={false} className={isFetching ? 'opacity-70 transition-opacity' : undefined}>
          <DataTable
            caption="Destinations and their latest assessment"
            rows={items}
            rowKey={(i) => i.destination.id}
            columns={[
              {
                key: 'name',
                header: 'Destination',
                cell: (i) => (
                  <span className="block min-w-0">
                    <Link to={`/admin/destinations/${i.destination.id}`} className="-my-1.5 block truncate py-1.5 font-medium text-ink hover:text-accent-ink">
                      {i.destination.name}
                    </Link>
                    <span className="block truncate text-[12.5px] text-ink-3">
                      {i.destination.municipality}, {i.destination.province}
                    </span>
                  </span>
                ),
              },
              { key: 'region', header: 'Region', wideOnly: true, cell: (i) => <span className="text-ink-2">{regionLabel(i.regionCode)}</span> },
              {
                key: 'grade',
                header: 'Grade',
                cell: (i) => <GradeBadge grade={i.destination.access.grade} score={i.destination.access.score} provisional={i.destination.access.provisional} size="sm" />,
              },
              {
                key: 'last',
                header: 'Last assessed',
                cell: (i) =>
                  i.lastAssessedOn ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5 whitespace-nowrap">
                      <span className="text-ink">{fmt.date(i.lastAssessedOn)}</span>
                      {i.due && (
                        <Badge tone="warning" icon={<CalendarClock />}>
                          Due again
                        </Badge>
                      )}
                    </span>
                  ) : (
                    <Badge tone="warning">Never</Badge>
                  ),
              },
              { key: 'count', header: 'Assessments', align: 'right', wideOnly: true, cell: (i) => <span className="tabular text-ink-2">{fmt.number(i.assessmentCount)}</span> },
              { key: 'status', header: 'Listing', mobile: false, cell: (i) => <PublishStatusBadge status={i.status} /> },
            ]}
            actions={(i) => (
              <Button
                size="sm"
                variant={i.due ? 'primary' : 'secondary'}
                icon={<ClipboardPlus />}
                loading={recordFor === i.destination.id && target.isLoading}
                onClick={() => setRecordFor(i.destination.id)}
              >
                Record
              </Button>
            )}
          />
        </Card>
      )}

      {recordFor != null && target.data?.id === recordFor && (
        <AssessmentFormModal
          open
          onClose={() => setRecordFor(null)}
          destination={{ id: target.data.id, name: target.data.name, networkComponents: networkComponents(target.data.access.components) }}
        />
      )}
    </Page>
  );
}
