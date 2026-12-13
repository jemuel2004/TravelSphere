import { useState } from 'react';
import { Heart } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { useFavorites, useToggleFavorite } from './queries';

/** A heart that saves the place; it fills (with a little pop) when saved. */
export function FavoriteButton({
  id,
  name,
  saved,
  variant = 'overlay',
  className,
}: {
  id: number;
  name: string;
  /** Known state (detail pages); omitted, it is read from the favourites list. */
  saved?: boolean;
  variant?: 'overlay' | 'button';
  className?: string;
}) {
  const favorites = useFavorites();
  const { toggle, pendingId, pendingSave } = useToggleFavorite();
  const known = saved ?? favorites.ids.has(id);
  const isSaved = pendingId === id ? !!pendingSave : known;
  const [bump, setBump] = useState(0);
  const label = isSaved ? `Remove ${name} from saved places` : `Save ${name}`;
  return (
    <button
      type="button"
      aria-pressed={isSaved}
      aria-label={label}
      title={isSaved ? 'Saved – tap to remove' : 'Save this place'}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isSaved) setBump((b) => b + 1);
        toggle(id, name, isSaved);
      }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 transition-[background-color,color,transform] active:scale-90',
        variant === 'overlay'
          ? 'size-9 rounded-full bg-black/40 text-white backdrop-blur-sm hover:bg-black/55 pointer-coarse:size-10'
          : 'h-10 rounded-md border border-line bg-surface px-4 text-sm font-medium text-ink shadow-xs hover:border-line-strong hover:bg-hover',
        className,
      )}
    >
      <Heart key={bump} className={cn('size-[18px]', isSaved && 'animate-pop fill-current text-[#e0445a]', variant === 'overlay' && isSaved && 'text-[#ff6b81]')} aria-hidden />
      {variant === 'button' && <span>{isSaved ? 'Saved' : 'Save'}</span>}
    </button>
  );
}
