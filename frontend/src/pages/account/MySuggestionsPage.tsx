import { useQuery } from '@tanstack/react-query';
import { Lightbulb, MapPin, MessageSquareReply, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { SUGGESTION_KIND_LABELS } from '@shared/constants';
import type { MySuggestion } from '@shared/types';
import { SuggestionStatusBadge } from '@/components/domain/Badges';
import { Badge } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { Page, PageHeader } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';

/** Public Portal → My suggestions: what you reported and how the tourism office answered. */
export default function MySuggestionsPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['my-suggestions'],
    queryFn: async () => (await api.get<{ items: MySuggestion[] }>('/api/suggestions/mine')).items,
  });

  return (
    <Page>
      <div className="mx-auto max-w-3xl">
        <PageHeader
          title="My suggestions"
          description="Places, corrections and hazards you reported, and the answers from the tourism office."
          actions={
            !!data?.length && (
              <LinkButton to="/suggest" variant="primary" icon={<Plus />}>
                Suggest something
              </LinkButton>
            )
          }
        />
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <LoadingRows />
        ) : !data?.length ? (
          <EmptyState
            icon={<Lightbulb />}
            title="No suggestions yet"
            description="Know a place we are missing, or information that changed? Tell us – it helps the next traveller."
            action={
              <LinkButton to="/suggest" variant="primary">
                Make a suggestion
              </LinkButton>
            }
          />
        ) : (
          <ul className="space-y-3">
            {data.map((s, i) => (
              <Reveal as="li" key={s.id} delay={Math.min(i, 6) * 50} className="rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge>{SUGGESTION_KIND_LABELS[s.kind]}</Badge>
                  <SuggestionStatusBadge status={s.status} />
                  <span className="ml-auto text-[12.5px] text-ink-3">{fmt.date(s.createdAt)}</span>
                </div>
                <h2 className="mt-2 text-[15.5px] font-semibold text-ink">{s.title}</h2>
                {s.destination && (
                  <p className="mt-0.5 flex items-center gap-1 text-[13px] text-ink-3">
                    <MapPin className="size-3.5" aria-hidden />
                    {s.destination.isPublished ? (
                      <Link to={`/destinations/${s.destination.slug}`} className="hover:text-accent-ink hover:underline">
                        {s.destination.name}
                      </Link>
                    ) : (
                      <span>{s.destination.name} (not listed at the moment)</span>
                    )}
                  </p>
                )}
                <p className="mt-2 line-clamp-4 whitespace-pre-line text-[13.5px] text-ink-2">{s.details}</p>
                {s.status !== 'submitted' && (
                  <div className="mt-3 rounded-lg bg-subtle px-3.5 py-3 text-[13.5px]">
                    <p className="flex items-center gap-1.5 font-medium text-ink">
                      <MessageSquareReply className="size-4 text-ink-3" aria-hidden />
                      {s.status === 'accepted' ? 'Accepted' : 'Declined'} by the tourism office
                      {s.reviewedAt && <span className="font-normal text-ink-3">· {fmt.date(s.reviewedAt)}</span>}
                    </p>
                    {s.response ? (
                      <p className="mt-1 whitespace-pre-line text-ink-2">{s.response}</p>
                    ) : (
                      <p className="mt-1 text-ink-3">{s.status === 'accepted' ? 'Thank you – the information will be updated.' : 'No reason was given.'}</p>
                    )}
                  </div>
                )}
              </Reveal>
            ))}
          </ul>
        )}
      </div>
    </Page>
  );
}
