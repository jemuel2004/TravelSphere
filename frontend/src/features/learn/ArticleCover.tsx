import { BookOpen, Clock, ExternalLink, Landmark, Newspaper, TriangleAlert, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { ARTICLE_CATEGORY_LABELS, PHOTO_THUMB_PX, type ArticleCategory, type DestinationTheme } from '@shared/constants';
import type { ArticleCover, ArticleSummary } from '@shared/types';
import { ThemeLandscape } from '@/components/domain/DestinationCover';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/components/ui/cn';
import { fmt } from '@/lib/format';
import { assetUrl } from '@/services/api';
import { categoryTone } from './articles';

const CATEGORY_ICONS: Record<ArticleCategory, LucideIcon> = {
  guide: BookOpen,
  advisory: TriangleAlert,
  culture: Landmark,
  food: UtensilsCrossed,
  news: Newspaper,
};

/** The landscape drawn for a guide without a cover picture. */
const CATEGORY_SCENES: Record<ArticleCategory, DestinationTheme> = {
  guide: 'coast',
  advisory: 'nature',
  culture: 'culture',
  food: 'farm',
  news: 'city',
};

/** Width of the small copy the server keeps of a picture. */
const thumbWidth = (c: ArticleCover) => Math.round(c.width * Math.min(1, PHOTO_THUMB_PX / Math.max(c.width, c.height)));

/**
 * Card picture of an article: its cover (the small copy, or the large one on wide or sharp screens), or a landscape
 * for its category, so cards with and without a picture line up.
 */
export function ArticleThumb({
  article,
  sizes = '(min-width: 1280px) 400px, (min-width: 768px) 50vw, 100vw',
  compact = false,
  className,
}: {
  article: Pick<ArticleSummary, 'cover' | 'category'>;
  sizes?: string;
  /** A small square (lists in the Admin Panel): a smaller icon. */
  compact?: boolean;
  className?: string;
}) {
  const cover = article.cover;
  if (cover) {
    const small = thumbWidth(cover);
    return (
      <img
        src={assetUrl(cover.thumbUrl)}
        srcSet={small < cover.width ? `${assetUrl(cover.thumbUrl)} ${small}w, ${assetUrl(cover.url)} ${cover.width}w` : undefined}
        sizes={small < cover.width ? sizes : undefined}
        alt=""
        loading="lazy"
        decoding="async"
        className={cn('size-full object-cover', className)}
      />
    );
  }
  if (!compact) return <ThemeLandscape theme={CATEGORY_SCENES[article.category]} className={className} />;
  const Icon = CATEGORY_ICONS[article.category];
  return (
    <div
      className={cn(
        'grid size-full place-items-center',
        article.category === 'advisory' ? 'bg-warning-soft text-warning-ink' : 'bg-accent-soft text-accent-ink',
        className,
      )}
      aria-hidden
    >
      <Icon className="size-5 opacity-60" />
    </div>
  );
}

/** Credit line of a picture: who made it and the licence, linked to the page it came from. */
export function CoverCredit({ cover, className }: { cover: Pick<ArticleCover, 'credit' | 'sourceUrl'>; className?: string }) {
  if (!cover.credit && !cover.sourceUrl) return null;
  return (
    <p className={cn('text-[12.5px] leading-snug text-ink-3', className)}>
      {cover.credit}
      {cover.sourceUrl && (
        <>
          {cover.credit && ' · '}
          <a href={cover.sourceUrl} target="_blank" rel="noopener noreferrer" className="-my-2 inline-flex items-center gap-0.5 py-2 font-medium text-accent-ink hover:underline">
            Source
            <ExternalLink className="size-3" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </>
      )}
    </p>
  );
}

/** The cover at the top of an article, with its credit. */
export function ArticleFigure({ cover }: { cover: ArticleCover }) {
  return (
    <figure className="mb-6">
      <div className="overflow-hidden rounded-xl border border-line bg-subtle">
        <img
          src={assetUrl(cover.url)}
          alt={cover.alt ?? ''}
          width={cover.width}
          height={cover.height}
          decoding="async"
          className="h-auto max-h-[min(70vh,520px)] w-full object-cover"
        />
      </div>
      {(cover.credit || cover.sourceUrl) && (
        <figcaption className="mt-2">
          <CoverCredit cover={cover} />
        </figcaption>
      )}
    </figure>
  );
}

/** A guide as a page of a travel journal: the picture inset in a paper frame, then the title and summary. */
export function ArticleCard({ article: a, heading: Heading = 'h3' }: { article: ArticleSummary; heading?: 'h2' | 'h3' }) {
  return (
    <Link
      to={`/guides/${a.slug}`}
      className="group flex h-full flex-col rounded-xl border border-line bg-surface p-2 shadow-sm transition-[box-shadow,transform] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:-translate-y-1 hover:shadow-lg"
    >
      <div className="relative aspect-[16/9] overflow-hidden rounded-[15px] bg-subtle">
        <ArticleThumb article={a} className="transition-transform duration-700 ease-out group-hover:scale-[1.05]" />
        <Badge tone={categoryTone(a.category)} className="absolute left-2.5 top-2.5 shadow-sm">
          {ARTICLE_CATEGORY_LABELS[a.category]}
        </Badge>
      </div>
      <div className="flex flex-1 flex-col px-2.5 pb-1.5 pt-3">
        <Heading className="font-display text-[18px] font-semibold leading-snug text-ink group-hover:text-accent-ink">{a.title}</Heading>
        <p className="mt-1.5 line-clamp-3 text-[13.5px] leading-relaxed text-ink-2">{a.summary}</p>
        <div className="mt-auto pt-3" />
        <p className="ticket-tear flex items-center gap-1.5 pt-2.5 text-[12.5px] text-ink-3">
          <Clock className="size-3.5" aria-hidden /> {fmt.date(a.publishedAt ?? a.updatedAt)} · {a.readingMinutes} min read
        </p>
      </div>
    </Link>
  );
}

/** The newest guide, large, above the other cards on the guides page. */
export function FeaturedArticle({ article: a }: { article: ArticleSummary }) {
  return (
    <Link
      to={`/guides/${a.slug}`}
      className="group grid rounded-xl border border-line bg-surface p-2 shadow-sm transition-[box-shadow] duration-300 hover:shadow-lg md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
    >
      {/* On wide screens the picture fills the card beside the text instead of setting the card's height. */}
      <div className="relative aspect-[16/9] overflow-hidden rounded-[15px] bg-subtle md:aspect-auto md:min-h-[320px]">
        <ArticleThumb
          article={a}
          sizes="(min-width: 768px) 60vw, 100vw"
          className="transition-transform duration-500 ease-out group-hover:scale-[1.03] md:absolute md:inset-0"
        />
      </div>
      <div className="flex flex-col justify-center gap-3 p-6 md:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={categoryTone(a.category)}>{ARTICLE_CATEGORY_LABELS[a.category]}</Badge>
          <span className="text-[12.5px] font-medium text-ink-3">Latest</span>
        </div>
        <h2 className="font-display text-[clamp(1.45rem,2.6vw,1.95rem)] font-semibold leading-tight text-ink group-hover:text-accent-ink">{a.title}</h2>
        <p className="line-clamp-4 text-[15px] leading-relaxed text-ink-2">{a.summary}</p>
        <p className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
          <Clock className="size-3.5" aria-hidden /> {fmt.date(a.publishedAt ?? a.updatedAt)} · {a.readingMinutes} min read
        </p>
      </div>
    </Link>
  );
}
