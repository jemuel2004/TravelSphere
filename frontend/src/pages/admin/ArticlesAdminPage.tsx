import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ARTICLE_CATEGORIES, ARTICLE_CATEGORY_LABELS, type ArticleCategory } from '@shared/constants';
import type { ArticleSummary, Paginated } from '@shared/types';
import { PublishStatusBadge } from '@/components/domain/Badges';
import { Badge } from '@/components/ui/Badge';
import { IconButton, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { SearchInput, Select } from '@/components/ui/Form';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { ArticleThumb } from '@/features/learn/ArticleCover';
import { categoryTone } from '@/features/learn/articles';
import { PublishButtons } from '@/features/publishing/PublishControls';
import { StatusTabs } from '@/features/publishing/StatusTabs';
import { useStatusParam } from '@/features/publishing/usePublish';
import { useDebounced } from '@/hooks';
import { useManage } from '@/hooks/auth';
import { useRemoval } from '@/hooks/motion';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';

const isCategory = (v: string | null): v is ArticleCategory => ARTICLE_CATEGORIES.includes(v as ArticleCategory);

/** Admin Panel → Guides & advisories. */
export default function ArticlesAdminPage() {
  const [status, setStatus] = useStatusParam();
  const [params, setParams] = useSearchParams();
  const rawCategory = params.get('category');
  const category = isCategory(rawCategory) ? rawCategory : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const setPage = (n: number) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (n > 1) next.set('page', String(n));
        else next.delete('page');
        return next;
      },
      { replace: true },
    );
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim(), 250);
  const { canPublish } = useManage();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const removal = useRemoval();
  const highlight = (useLocation().state as { highlight?: number } | null)?.highlight ?? null;
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-articles', status, category, search, page],
    queryFn: () => api.get<Paginated<ArticleSummary>>('/api/articles', { status, category, q: search || undefined, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
  });
  const askRemove = async (a: ArticleSummary) => {
    if (!(await confirm({ title: 'Delete this guide?', message: `“${a.title}” will be deleted permanently.`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await removal.run(
        a.id,
        () => api.del(`/api/articles/${a.id}`),
        () => qc.invalidateQueries({ predicate: (query) => ['admin-articles', 'articles', 'admin-summary', 'destination-guides'].includes(String(query.queryKey[0])) }),
      );
      toast.success('Guide deleted.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Page wide>
      <PageHeader
        title="Guides & advisories"
        description="Travel guides, advisories, culture and food stories for the public site."
        actions={
          <>
            <LinkButton to="/admin/guides/new?category=advisory">New advisory</LinkButton>
            <LinkButton to="/admin/guides/new" variant="primary" icon={<Plus />}>
              New guide
            </LinkButton>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <StatusTabs type="articles" value={status} onChange={setStatus} className="lg:flex-1" />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select
            aria-label="Category"
            value={category ?? ''}
            onChange={(e) =>
              setParams((p) => {
                const n = new URLSearchParams(p);
                if (e.target.value) n.set('category', e.target.value);
                else n.delete('category');
                n.delete('page');
                return n;
              }, { replace: true })
            }
            className="sm:w-48"
          >
            <option value="">All categories</option>
            {ARTICLE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {ARTICLE_CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              if (page > 1) setPage(1);
            }}
            placeholder="Search title or text"
            label="Search guides"
            className="sm:w-64"
          />
        </div>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={6} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState icon={<BookOpen />} title="No guides found" description="Write the first one, or change the filters." />
      ) : (
        <>
        <Card padded={false} className={isFetching ? 'opacity-70 transition-opacity' : undefined}>
          <DataTable
            caption="Guides and advisories"
            rows={data.items}
            rowKey={(a) => a.id}
            exiting={(a) => removal.isExiting(a.id)}
            highlight={highlight}
            columns={[
              {
                key: 'title',
                header: 'Title',
                cell: (a) => (
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-10 w-16 shrink-0 overflow-hidden rounded-md border border-line bg-subtle sm:block" title={a.cover ? undefined : 'No cover picture'}>
                      <ArticleThumb article={a} sizes="64px" compact />
                    </span>
                    <span className="block min-w-0">
                      <Link to={`/admin/guides/${a.slug}/edit`} className="-my-1.5 block truncate py-1.5 font-medium text-ink hover:text-accent-ink">
                        {a.title}
                      </Link>
                      <span className="block truncate text-[12.5px] text-ink-3">{a.summary}</span>
                    </span>
                  </span>
                ),
              },
              { key: 'category', header: 'Category', cell: (a) => <Badge tone={categoryTone(a.category)}>{ARTICLE_CATEGORY_LABELS[a.category]}</Badge> },
              { key: 'destination', header: 'About', wideOnly: true, cell: (a) => <span className="text-ink-2">{a.destination?.name ?? '–'}</span> },
              { key: 'author', header: 'Author', mobile: false, wideOnly: true, cell: (a) => <span className="text-ink-2">{a.author?.fullName ?? '–'}</span> },
              { key: 'updated', header: 'Updated', cell: (a) => <span className="text-ink-2">{fmt.date(a.updatedAt)}</span> },
              { key: 'status', header: 'Status', cell: (a) => <PublishStatusBadge status={a.status} /> },
            ]}
            actions={(a) => (
              <>
                {(a.status !== 'published' || canPublish) && (
                  <LinkButton to={`/admin/guides/${a.slug}/edit`} size="sm">
                    Edit
                  </LinkButton>
                )}
                <LinkButton
                  to={`/guides/${a.slug}`}
                  size="sm"
                  variant="ghost"
                  icon={<ExternalLink />}
                  target="_blank"
                  rel="noopener"
                  aria-label={`${a.status === 'published' ? 'View' : 'Preview'} on the public site`}
                  title={a.status === 'published' ? 'View on the public site' : 'Preview'}
                  className="w-8 px-0 [&_svg]:size-4"
                />
                <PublishButtons type="articles" id={a.id} title={a.title} status={a.status} />
                {(a.status !== 'published' || canPublish) && (
                  <IconButton label={`Delete ${a.title}`} icon={<Trash2 />} size="sm" onClick={() => void askRemove(a)} />
                )}
              </>
            )}
          />
        </Card>
        <Pagination page={page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
        </>
      )}
    </Page>
  );
}
