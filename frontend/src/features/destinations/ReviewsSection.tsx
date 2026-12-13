import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Accessibility, EyeOff, MessageSquareText, Pencil, Trash2 } from 'lucide-react';
import { useLocation } from 'react-router';
import { reviewInputSchema, type ReviewInput } from '@shared/schemas';
import type { DestinationDetail, Paginated, ReviewDTO, ReviewStats } from '@shared/types';
import { Stars, StarInput } from '@/components/domain/StarRating';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Field, Input, Textarea } from '@/components/ui/Form';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { useAuth, useManage } from '@/hooks/auth';
import { ratingText } from '@/lib/destinations';
import { fmt, todayIso } from '@/lib/format';
import { apiFieldErrors, zodErrors } from '@/lib/forms';
import { api, errorMessage } from '@/services/api';

type ReviewPage = Paginated<ReviewDTO> & { stats: ReviewStats };

function Distribution({ stats }: { stats: ReviewStats }) {
  const max = Math.max(1, ...stats.distribution);
  return (
    <ol className="space-y-1" aria-label="Reviews by number of stars">
      {[5, 4, 3, 2, 1].map((stars) => {
        const n = stats.distribution[stars - 1] ?? 0;
        return (
          <li key={stars} className="flex items-center gap-2 text-[12.5px] text-ink-2">
            <span className="tabular w-3 text-right">{stars}</span>
            <span className="sr-only">stars:</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden>
              <span className="block h-full rounded-full bg-sun transition-[width] duration-500" style={{ width: `${(n / max) * 100}%` }} />
            </span>
            <span className="tabular w-6 text-right">{n}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Write or edit the signed-in person's review. */
function ReviewForm({ destination, mine, onDone }: { destination: DestinationDetail; mine: ReviewDTO | null; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [rating, setRating] = useState<number | null>(mine?.rating ?? null);
  const [accessRating, setAccessRating] = useState<number | null>(mine?.accessRating ?? null);
  const [body, setBody] = useState(mine?.body ?? '');
  const [visitedOn, setVisitedOn] = useState(mine?.visitedOn ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (input: ReviewInput) =>
      mine
        ? api.put<{ review: ReviewDTO; stats: ReviewStats }>(`/api/destinations/${destination.id}/reviews/mine`, input)
        : api.post<{ review: ReviewDTO; stats: ReviewStats }>(`/api/destinations/${destination.id}/reviews`, input),
    onSuccess: async () => {
      toast.success(mine ? 'Your review was updated.' : 'Thank you – your review is published.');
      await qc.invalidateQueries({ predicate: (q) => ['destination', 'reviews', 'destinations', 'my-summary', 'my-reviews'].includes(String(q.queryKey[0])) });
      onDone();
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });
  const submit = () => {
    const input: ReviewInput = { rating: rating ?? 0, accessRating, body, visitedOn: visitedOn || null };
    const parsed = reviewInputSchema.safeParse(input);
    if (!parsed.success) return setErrors(zodErrors(parsed.error));
    setErrors({});
    save.mutate(input);
  };
  return (
    <form
      className="animate-enter space-y-4 rounded-lg border border-line bg-subtle/60 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
    >
      <Field label="Your rating" error={errors.rating} required>
        <StarInput id="review-rating" label="Your rating" value={rating} onChange={setRating} invalid={!!errors.rating} />
      </Field>
      <Field label="Getting there and getting around" optional hint="Roads, transport, paths, steps – how easy was it?">
        <StarInput
          id="review-access"
          label="How easy it was to get there"
          value={accessRating}
          onChange={setAccessRating}
          hints={['', 'Very hard', 'Hard', 'Manageable', 'Easy', 'Very easy']}
        />
      </Field>
      <Field label="Your review" htmlFor="review-body" required error={errors.body} hint="What should other travellers know? At least 10 characters.">
        <Textarea id="review-body" rows={4} maxLength={2000} value={body} invalid={!!errors.body} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <Field label="When did you visit?" htmlFor="review-visited" optional error={errors.visitedOn}>
        <Input id="review-visited" type="date" max={todayIso()} value={visitedOn} invalid={!!errors.visitedOn} onChange={(e) => setVisitedOn(e.target.value)} className="sm:w-48" />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" loading={save.isPending}>
          {mine ? 'Save changes' : 'Publish review'}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ReviewItem({ review: r, moderate }: { review: ReviewDTO; moderate: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const visibility = useMutation({
    mutationFn: (hidden: boolean) => api.patch(`/api/reviews/${r.id}/visibility`, { hidden }),
    onSuccess: async (_d, hidden) => {
      toast.success(hidden ? 'Review hidden from the public site.' : 'Review visible again.');
      await qc.invalidateQueries({ predicate: (q) => ['reviews', 'destination', 'admin-reviews'].includes(String(q.queryKey[0])) });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <li className={r.isHidden ? 'py-4 opacity-60' : 'py-4'}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Stars value={r.rating} size="sm" />
        <span className="text-[13.5px] font-semibold text-ink">{r.author?.fullName ?? 'Former member'}</span>
        {r.isMine && <Badge tone="accent">You</Badge>}
        {r.isHidden && (
          <Badge tone="warning" icon={<EyeOff />}>
            Hidden
          </Badge>
        )}
        <span className="text-[12.5px] text-ink-3">
          · {fmt.date(r.createdAt)}
          {r.visitedOn && ` · visited ${fmt.month(r.visitedOn)}`}
        </span>
      </div>
      {r.accessRating != null && (
        <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-ink-2">
          <Accessibility className="size-3.5" aria-hidden /> Getting there: <Stars value={r.accessRating} size="sm" />
        </p>
      )}
      <p className="mt-1.5 whitespace-pre-line text-[14px] leading-relaxed text-ink-2">{r.body}</p>
      {moderate && (
        <Button size="sm" variant="ghost" className="mt-1.5" icon={<EyeOff />} loading={visibility.isPending} onClick={() => visibility.mutate(!r.isHidden)}>
          {r.isHidden ? 'Show again' : 'Hide'}
        </Button>
      )}
    </li>
  );
}

/**
 * Visitor reviews of a destination: the rating summary, the signed-in person's own review (write, edit, delete) and
 * the newest reviews. Staff who moderate reviews can hide or restore them from the Admin Panel page.
 */
export function ReviewsSection({ destination: d }: { destination: DestinationDetail }) {
  const { user } = useAuth();
  const { can } = useManage();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const location = useLocation();
  const [editing, setEditing] = useState(false);
  const reviews = useInfiniteQuery({
    queryKey: ['reviews', d.id],
    queryFn: ({ pageParam }) => api.get<ReviewPage>(`/api/destinations/${d.id}/reviews`, { page: pageParam, pageSize: 10 }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/api/destinations/${d.id}/reviews/mine`),
    onSuccess: async () => {
      toast.success('Your review was deleted.');
      await qc.invalidateQueries({ predicate: (q) => ['destination', 'reviews', 'destinations', 'my-summary', 'my-reviews'].includes(String(q.queryKey[0])) });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const stats = reviews.data?.pages[0]?.stats ?? d.reviewStats;
  const items = (reviews.data?.pages ?? []).flatMap((p) => p.items).filter((r) => !r.isMine);
  const mine = d.myReview;
  const canWrite = d.status === 'published';
  const moderate = can('reviews.moderate');

  return (
    <Card title="Visitor reviews" description={stats.count ? `${fmt.plural(stats.count, 'review')} from travellers` : undefined}>
      {stats.count > 0 && (
        <div className="mb-5 grid gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
          <div className="text-center sm:pr-4">
            <p className="tabular text-[2.4rem] font-semibold leading-none text-ink">{ratingText(stats.average)}</p>
            <Stars value={stats.average} className="mt-1.5 justify-center" />
            <p className="mt-1 text-[12.5px] text-ink-3">{fmt.plural(stats.count, 'review')}</p>
          </div>
          <div className="space-y-2">
            <Distribution stats={stats} />
            {stats.accessAverage != null && (
              <p className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
                <Accessibility className="size-3.5" aria-hidden /> Getting there, according to visitors: <strong className="tabular">{ratingText(stats.accessAverage)} / 5</strong>
              </p>
            )}
          </div>
        </div>
      )}

      {canWrite &&
        (!user ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-subtle p-3.5 text-[13.5px] text-ink-2">
            <span>Been here? Help other travellers with a review.</span>
            <LinkButton to={`/login?next=${encodeURIComponent(location.pathname)}`} size="sm" variant="primary">
              Log in to review
            </LinkButton>
          </div>
        ) : editing ? null : mine ? (
          <div className="mb-4 rounded-lg border border-accent-line/60 bg-accent-soft/40 p-3.5">
            <ul>
              <ReviewItem review={mine} moderate={false} />
            </ul>
            <div className="flex gap-2">
              <Button size="sm" icon={<Pencil />} onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 />}
                loading={remove.isPending}
                onClick={() =>
                  void confirm({ title: 'Delete your review?', message: 'Your rating and text will be removed.', confirmLabel: 'Delete', tone: 'danger' }).then(
                    (ok) => ok && remove.mutate(),
                  )
                }
              >
                Delete
              </Button>
            </div>
          </div>
        ) : (
          <Button className="mb-4" variant="primary" icon={<MessageSquareText />} onClick={() => setEditing(true)}>
            Write a review
          </Button>
        ))}
      {editing && user && <ReviewForm destination={d} mine={mine} onDone={() => setEditing(false)} />}

      {reviews.error ? (
        <ErrorState error={reviews.error} onRetry={() => void reviews.refetch()} />
      ) : reviews.isLoading ? (
        <LoadingRows rows={3} />
      ) : items.length === 0 && !mine ? (
        <EmptyState icon={<MessageSquareText />} title="No reviews yet" description={canWrite ? 'Be the first to share how your visit went.' : undefined} className="py-6" />
      ) : (
        <>
          <ul className="divide-y divide-line">
            {items.map((r) => (
              <ReviewItem key={r.id} review={r} moderate={moderate} />
            ))}
          </ul>
          {reviews.hasNextPage && (
            <Button variant="ghost" onClick={() => void reviews.fetchNextPage()} loading={reviews.isFetchingNextPage}>
              More reviews
            </Button>
          )}
        </>
      )}
    </Card>
  );
}
