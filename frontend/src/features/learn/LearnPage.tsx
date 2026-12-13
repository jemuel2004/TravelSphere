import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BookOpen } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { ARTICLE_CATEGORIES, ARTICLE_CATEGORY_LABELS, type ArticleCategory } from '@shared/constants';
import type { ArticleSummary, Paginated } from '@shared/types';
import { SearchInput } from '@/components/ui/Form';
import { Page, PageHeader, Pagination, Tabs } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useDebounced } from '@/hooks';
import { api } from '@/services/api';
import { ArticleCard, FeaturedArticle } from './ArticleCover';

const isCategory = (v: string | null): v is ArticleCategory => ARTICLE_CATEGORIES.includes(v as ArticleCategory);

/** Public Portal → Travel guides: published guides, travel advisories, culture and food stories, and news. */
export default function LearnPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('category');
  const category: ArticleCategory | 'all' = isCategory(raw) ? raw : 'all';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [q, setQ] = useState('');
  const debounced = useDebounced(q, 300);
  const query = { category: category === 'all' ? undefined : category, q: debounced || undefined, page, pageSize: 12 };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['articles', query],
    queryFn: () => api.get<Paginated<ArticleSummary>>('/api/articles', query),
    placeholderData: keepPreviousData,
  });
  const items = data?.items ?? [];
  const featured = category === 'all' && !debounced && page === 1 && items.length > 1 ? items[0] : undefined;
  const rest = featured ? items.slice(1) : items;
  return (
    <Page wide>
      <PageHeader
        title="Travel guides"
        description="Itineraries and tips, travel advisories, festivals and heritage, and where to eat – written by tourism officers."
      />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <Tabs<ArticleCategory | 'all'>
          label="Categories"
          className="border-b-0"
          value={category}
          onChange={(c) => setParams(c === 'all' ? {} : { category: c }, { replace: true })}
          tabs={[{ value: 'all', label: 'All' }, ...ARTICLE_CATEGORIES.map((c) => ({ value: c, label: ARTICLE_CATEGORY_LABELS[c] }))]}
        />
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            if (page > 1) setParams(category === 'all' ? {} : { category }, { replace: true });
          }}
          placeholder="Search guides"
          label="Search guides"
          className="sm:w-72"
        />
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : !data?.items.length ? (
        <EmptyState icon={<BookOpen />} title="Nothing published here yet" description="Try another category or search." />
      ) : (
        <>
          {/* Browsing everything: the newest story leads, large. */}
          {featured && (
            <Reveal className="mb-4">
              <FeaturedArticle article={featured} />
            </Reveal>
          )}
          {rest.length > 0 && (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {rest.map((a, i) => (
                <Reveal as="li" key={a.id} delay={(i % 3) * 80} className="h-full">
                  <ArticleCard article={a} heading="h2" />
                </Reveal>
              ))}
            </ul>
          )}
          <Pagination
            page={page}
            pageSize={data.pageSize}
            total={data.total}
            onChange={(p) => {
              const next = new URLSearchParams(params);
              if (p > 1) next.set('page', String(p));
              else next.delete('page');
              setParams(next);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </>
      )}
    </Page>
  );
}
