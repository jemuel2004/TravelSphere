import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Accessibility, Eye, EyeOff, MessageSquareText } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import type { DestinationRef, Paginated, ReviewDTO } from '@shared/types';
import { Stars } from '@/components/domain/StarRating';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { SearchInput } from '@/components/ui/Form';
import { Page, PageHeader, Pagination, Tabs } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { useDebounced } from '@/hooks';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';
import { useAdminSummary } from '@/services/queries';

type ModeratedReview = ReviewDTO & { destination: DestinationRef };
type View = 'all' | 'visible' | 'hidden';

/**
 * Admin Panel → Reviews: every visitor review, newest first. Hide one that breaks the rules (insults, personal details,
 * advertising); it stays on record, leaves the rating, and can be shown again.
 */
export default function ReviewsAdminPage() {
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'hidden' ? 'hidden' : params.get('view') === 'visible' ? 'visible' : 'all';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [q, setQ] = useState('');
  const debounced = useDebounced(q.trim(), 300);
  const summary = useAdminSummary();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();

  const query = { hidden: view === 'all' ? undefined : String(view === 'hidden'), q: debounced || undefined, page, pageSize: 20 };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-reviews', query],
    queryFn: () => api.get<Paginated<ModeratedReview>>('/api/reviews', query),
    placeholderData: keepPreviousData,
  });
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

  const moderate = useMutation({
    mutationFn: ({ review, hidden }: { review: ModeratedReview; hidden: boolean }) => api.patch(`/api/reviews/${review.id}/visibility`, { hidden }),
    onSuccess: async (_d, { review, hidden }) => {
      await qc.invalidateQueries({ predicate: (x) => ['admin-reviews', 'reviews', 'destination', 'destinations', 'admin-summary', 'stats'].includes(String(x.queryKey[0])) });
      toast.success(hidden ? `The review of ${review.destination.name} is hidden.` : `The review of ${review.destination.name} is shown again.`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const toggle = async (review: ModeratedReview) => {
    if (!review.isHidden) {
      const ok = await confirm({
        title: 'Hide this review?',
        message: 'Visitors no longer see it and it no longer counts towards the rating. The writer is told; you can show it again later.',
        confirmLabel: 'Hide review',
      });
      if (!ok) return;
    }
    moderate.mutate({ review, hidden: !review.isHidden });
  };

  const items = data?.items ?? [];
  const hiddenCount = summary.data?.reviews?.hidden;

  return (
    <Page>
      <PageHeader title="Visitor reviews" description="Hide reviews that break the rules – insults, personal details or advertising. Hidden reviews stay on record and can be shown again." />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <Tabs<View>
          label="Which reviews"
          value={view}
          onChange={(v) => setParams(v === 'all' ? {} : { view: v }, { replace: true })}
          tabs={[
            { value: 'all', label: 'All' },
            { value: 'visible', label: 'Visible' },
            { value: 'hidden', label: 'Hidden', count: hiddenCount },
          ]}
        />
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            if (page > 1) setPage(1);
          }}
          placeholder="Search text, places or writers"
          label="Search reviews"
          className="md:w-72"
        />
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={5} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<MessageSquareText />}
          title={debounced ? 'No reviews match' : view === 'hidden' ? 'No hidden reviews' : 'No reviews yet'}
          description={debounced ? 'Try other words.' : undefined}
        />
      ) : (
        <>
          <ul className={isFetching ? 'space-y-3 opacity-70 transition-opacity' : 'space-y-3'}>
            {items.map((r, i) => (
              <Reveal as="li" key={r.id} delay={Math.min(i, 6) * 40}>
                <article className={r.isHidden ? 'rounded-xl border border-dashed border-line-strong bg-subtle/60 p-4 sm:p-5' : 'rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-5'}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <Link to={`/admin/destinations/${r.destination.id}`} className="font-medium text-ink hover:text-accent-ink">
                      {r.destination.name}
                    </Link>
                    <Stars value={r.rating} size="sm" />
                    {r.accessRating != null && (
                      <span className="inline-flex items-center gap-1 text-[12.5px] text-ink-3" title="How easy it was to get there and around">
                        <Accessibility className="size-3.5" aria-hidden /> {r.accessRating}/5
                      </span>
                    )}
                    {r.isHidden && (
                      <Badge tone="warning" icon={<EyeOff />}>
                        Hidden
                      </Badge>
                    )}
                    <span className="ml-auto text-[12.5px] text-ink-3" title={fmt.dateTime(r.createdAt)}>
                      {r.author?.fullName ?? 'Deleted account'} · {fmt.relative(r.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-[13.5px] leading-relaxed text-ink-2">{r.body}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {r.visitedOn && <span className="text-[12.5px] text-ink-3">Visited {fmt.date(r.visitedOn)}</span>}
                    <Button
                      size="sm"
                      className="ml-auto"
                      variant={r.isHidden ? 'secondary' : 'ghost'}
                      icon={r.isHidden ? <Eye /> : <EyeOff />}
                      disabled={moderate.isPending && moderate.variables?.review.id === r.id}
                      onClick={() => void toggle(r)}
                    >
                      {r.isHidden ? 'Show again' : 'Hide'}
                    </Button>
                  </div>
                </article>
              </Reveal>
            ))}
          </ul>
          <Pagination page={page} pageSize={data!.pageSize} total={data!.total} onChange={setPage} />
        </>
      )}
    </Page>
  );
}
