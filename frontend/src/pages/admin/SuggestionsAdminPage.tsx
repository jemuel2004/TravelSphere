import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardPlus, Lightbulb, MapPin, MapPinPlus, MessageSquareReply, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { SUGGESTION_KIND_LABELS, SUGGESTION_KINDS, type SuggestionKind, type SuggestionStatus } from '@shared/constants';
import { formatLatLng } from '@shared/geo';
import { suggestionReviewSchema } from '@shared/schemas';
import type { Paginated, SuggestionDTO } from '@shared/types';
import { SuggestionStatusBadge } from '@/components/domain/Badges';
import { MiniMap } from '@/components/map/MiniMap';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Field, Select, Textarea } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Modal';
import { Page, PageHeader, Pagination, Tabs } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { useManage } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { zodErrors } from '@/lib/forms';
import { api, errorMessage } from '@/services/api';

type View = 'submitted' | 'accepted' | 'rejected' | 'all';
const VIEWS: readonly View[] = ['submitted', 'accepted', 'rejected', 'all'];
const isView = (v: string | null): v is View => VIEWS.some((x) => x === v);
const isKind = (v: string | null): v is SuggestionKind => SUGGESTION_KINDS.some((k) => k === v);
type Listing = Paginated<SuggestionDTO> & { counts: Partial<Record<SuggestionStatus, number>> };

/**
 * Admin Panel → Suggestions: what travellers reported – missing places, corrections, closures, hazards and
 * accessibility information. Accept or decline with a short answer; the traveller is notified.
 */
export default function SuggestionsAdminPage() {
  const [params, setParams] = useSearchParams();
  const view: View = isView(params.get('view')) ? (params.get('view') as View) : 'submitted';
  const kind = isKind(params.get('kind')) ? (params.get('kind') as SuggestionKind) : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [answering, setAnswering] = useState<{ suggestion: SuggestionDTO; status: 'accepted' | 'rejected' } | null>(null);

  const query = { status: view === 'all' ? undefined : view, kind, page, pageSize: 20 };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-suggestions', query],
    queryFn: () => api.get<Listing>('/api/suggestions', query),
    placeholderData: keepPreviousData,
  });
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
  const counts = data?.counts;
  const items = data?.items ?? [];

  return (
    <Page>
      <PageHeader
        title="Suggestions from travellers"
        description="Missing places, corrections, closures, hazards and accessibility information. Accept or decline with a short answer – the traveller is notified."
      />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <Tabs<View>
          label="Suggestion status"
          value={view}
          onChange={(v) => update({ view: v === 'submitted' ? undefined : v })}
          tabs={[
            { value: 'submitted', label: 'Waiting', count: counts ? (counts.submitted ?? 0) : undefined },
            { value: 'accepted', label: 'Accepted', count: counts ? (counts.accepted ?? 0) : undefined },
            { value: 'rejected', label: 'Declined', count: counts ? (counts.rejected ?? 0) : undefined },
            { value: 'all', label: 'All' },
          ]}
        />
        <Select aria-label="Kind of suggestion" value={kind ?? ''} onChange={(e) => update({ kind: e.target.value || undefined })} className="md:w-60">
          <option value="">All kinds</option>
          {SUGGESTION_KINDS.map((k) => (
            <option key={k} value={k}>
              {SUGGESTION_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={5} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Lightbulb />}
          title={view === 'submitted' ? 'Nothing is waiting' : 'No suggestions here'}
          description={view === 'submitted' ? 'New suggestions from travellers appear here.' : 'Try another tab or kind.'}
        />
      ) : (
        <>
          <ul className={isFetching ? 'space-y-3 opacity-70 transition-opacity' : 'space-y-3'}>
            {items.map((s, i) => (
              <Reveal as="li" key={s.id} delay={Math.min(i, 6) * 40}>
                <SuggestionCard suggestion={s} onAnswer={(status) => setAnswering({ suggestion: s, status })} />
              </Reveal>
            ))}
          </ul>
          <Pagination page={page} pageSize={data!.pageSize} total={data!.total} onChange={(p) => update({ page: p > 1 ? String(p) : undefined })} />
        </>
      )}

      <AnswerModal answer={answering} onClose={() => setAnswering(null)} />
    </Page>
  );
}

function SuggestionCard({ suggestion: s, onAnswer }: { suggestion: SuggestionDTO; onAnswer: (status: 'accepted' | 'rejected') => void }) {
  const { can } = useManage();
  const [showMap, setShowMap] = useState(false);
  const located = s.latitude != null && s.longitude != null;
  const createUrl =
    s.kind === 'new_place' && located
      ? `/admin/destinations/new?${new URLSearchParams({ lat: String(s.latitude), lng: String(s.longitude), name: s.title }).toString()}`
      : null;

  return (
    <article className="rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={s.kind === 'hazard' || s.kind === 'closure' ? 'warning' : 'neutral'}>{SUGGESTION_KIND_LABELS[s.kind]}</Badge>
        <SuggestionStatusBadge status={s.status} />
        <span className="ml-auto text-[12.5px] text-ink-3" title={fmt.dateTime(s.createdAt)}>
          {s.author ? `${s.author.fullName} · ` : ''}
          {fmt.relative(s.createdAt)}
        </span>
      </div>
      <h2 className="mt-2 text-[15.5px] font-semibold text-ink">{s.title}</h2>
      {s.destination && (
        <p className="mt-0.5 flex items-center gap-1 text-[13px] text-ink-3">
          <MapPin className="size-3.5" aria-hidden />
          <Link to={`/admin/destinations/${s.destination.id}`} className="hover:text-accent-ink hover:underline">
            {s.destination.name}
          </Link>
        </p>
      )}
      <p className="mt-2 whitespace-pre-line text-[13.5px] leading-relaxed text-ink-2">{s.details}</p>

      {located && (
        <div className="mt-3">
          <button type="button" onClick={() => setShowMap((v) => !v)} aria-expanded={showMap} className="text-[12.5px] font-medium text-accent-ink hover:underline">
            {showMap ? 'Hide the location' : `Show the location (${formatLatLng(s.latitude!, s.longitude!)})`}
          </button>
          {showMap && <MiniMap lat={s.latitude!} lng={s.longitude!} zoom={14} className="mt-2 h-48" />}
        </div>
      )}

      {s.status !== 'submitted' ? (
        <div className="mt-3 rounded-lg bg-subtle px-3.5 py-3 text-[13.5px]">
          <p className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
            <MessageSquareReply className="size-4 text-ink-3" aria-hidden />
            {s.status === 'accepted' ? 'Accepted' : 'Declined'}
            {s.reviewedBy && <span className="font-normal text-ink-3">by {s.reviewedBy.fullName}</span>}
            {s.reviewedAt && <span className="font-normal text-ink-3">· {fmt.date(s.reviewedAt)}</span>}
          </p>
          {s.response && <p className="mt-1 whitespace-pre-line text-ink-2">{s.response}</p>}
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <Button size="sm" variant="primary" icon={<Check />} onClick={() => onAnswer('accepted')}>
            Accept
          </Button>
          <Button size="sm" icon={<X />} onClick={() => onAnswer('rejected')}>
            Decline
          </Button>
          <span className="ml-auto flex flex-wrap gap-2">
            {createUrl && can('destinations.edit') && (
              <LinkButton size="sm" variant="ghost" icon={<MapPinPlus />} to={createUrl}>
                Create the destination
              </LinkButton>
            )}
            {s.kind === 'accessibility' && s.destination && can('assessments.record') && (
              <LinkButton size="sm" variant="ghost" icon={<ClipboardPlus />} to={`/admin/destinations/${s.destination.id}#assessments`}>
                Record an assessment
              </LinkButton>
            )}
            {s.destination && (s.kind === 'update' || s.kind === 'closure') && can('destinations.edit') && (
              <LinkButton size="sm" variant="ghost" to={`/admin/destinations/${s.destination.id}/edit`}>
                Edit the destination
              </LinkButton>
            )}
          </span>
        </div>
      )}
    </article>
  );
}

function AnswerModal({ answer, onClose }: { answer: { suggestion: SuggestionDTO; status: 'accepted' | 'rejected' } | null; onClose: () => void }) {
  return (
    <Modal
      open={answer != null}
      onClose={onClose}
      title={answer?.status === 'accepted' ? 'Accept the suggestion' : 'Decline the suggestion'}
      description={answer ? `“${answer.suggestion.title}”` : undefined}
    >
      {answer && <AnswerFields key={`${answer.suggestion.id}-${answer.status}`} answer={answer} onDone={onClose} />}
    </Modal>
  );
}

function AnswerFields({ answer, onDone }: { answer: { suggestion: SuggestionDTO; status: 'accepted' | 'rejected' }; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [response, setResponse] = useState('');
  const [error, setError] = useState<string | undefined>();
  const accept = answer.status === 'accepted';
  const send = useMutation({
    mutationFn: () => api.patch(`/api/suggestions/${answer.suggestion.id}`, { status: answer.status, response: response.trim() || null }),
    onSuccess: async () => {
      await qc.invalidateQueries({ predicate: (q) => ['admin-suggestions', 'admin-summary'].includes(String(q.queryKey[0])) });
      toast.success(accept ? 'Accepted – the traveller was notified.' : 'Declined – the traveller was notified.');
      onDone();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = suggestionReviewSchema.safeParse({ status: answer.status, response: response.trim() || null });
        if (!parsed.success) {
          setError(zodErrors(parsed.error).response);
          return;
        }
        send.mutate();
      }}
      className="space-y-4"
    >
      <Field
        label="Answer to the traveller"
        htmlFor="sg-response"
        optional
        error={error}
        hint={accept ? 'e.g. Thank you – the fee is updated.' : 'Say why, e.g. the place is on private land and closed to visitors.'}
      >
        <Textarea id="sg-response" rows={4} maxLength={1000} value={response} onChange={(e) => setResponse(e.target.value)} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>Cancel</Button>
        <Button type="submit" variant={accept ? 'primary' : 'danger'} loading={send.isPending}>
          {accept ? 'Accept' : 'Decline'}
        </Button>
      </div>
    </form>
  );
}
