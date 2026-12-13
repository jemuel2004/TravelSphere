import { useQuery } from '@tanstack/react-query';
import { ArrowRight, MapPin } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { ARTICLE_CATEGORY_LABELS } from '@shared/constants';
import type { ArticleDetail } from '@shared/types';
import { CategoryBadge } from '@/components/domain/Badges';
import { Badge } from '@/components/ui/Badge';
import { Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';
import { ArticleFigure } from './ArticleCover';
import { categoryTone } from './articles';
import { Markdown } from './Markdown';

/** A published travel guide or advisory. Editors previewing a draft see its status; editing happens in the Admin Panel. */
export default function ArticlePage() {
  const slug = useParams().slug ?? '';
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['article', slug],
    queryFn: async () => (await api.get<{ article: ArticleDetail }>(`/api/articles/${encodeURIComponent(slug)}`)).article,
  });
  if (isLoading) return <LoadingPage />;
  if (error || !data) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  const a = data;
  return (
    <Page>
      <article className="mx-auto max-w-3xl">
        <PublishNotice type="articles" id={a.id} title={a.title} status={a.status} adminHref={`/admin/guides/${a.slug}/edit`} />
        <PageHeader
          back={{ to: '/guides', label: 'Travel guides' }}
          documentTitle={a.title}
          eyebrow={<Badge tone={categoryTone(a.category)}>{ARTICLE_CATEGORY_LABELS[a.category]}</Badge>}
          title={a.title}
          description={
            <span className="text-ink-3">
              {a.author?.fullName ?? 'TravelSphere'} · {fmt.date(a.publishedAt ?? a.updatedAt)} · {a.readingMinutes} min read
            </span>
          }
        />
        {a.cover && <ArticleFigure cover={a.cover} />}
        <p className="mb-6 border-l-[3px] border-accent-line pl-4 text-[16px] leading-relaxed text-ink-2">{a.summary}</p>
        <Markdown source={a.body} />
        {a.destination && (
          <Link
            to={`/destinations/${a.destination.slug}`}
            className="group mt-8 flex items-center gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-md"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
              <MapPin className="size-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] text-ink-3">This guide is about</span>
              <span className="block truncate text-[15px] font-semibold text-ink group-hover:text-accent-ink">{a.destination.name}</span>
            </span>
            <CategoryBadge category={a.destination.category} className="max-sm:hidden" />
            <ArrowRight className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
        )}
      </article>
    </Page>
  );
}
