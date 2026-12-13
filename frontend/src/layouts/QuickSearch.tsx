import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Search } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '@/components/ui/cn';
import { useDebounced } from '@/hooks';
import { usePaths } from '@/lib/area';
import { CATEGORY_ICONS, themeColor } from '@/lib/destinations';
import { useDestinationOptions } from '@/services/queries';

/**
 * Header search for destinations. Suggestions appear while typing (similar spellings match too); Enter without a
 * chosen suggestion opens the destination list with the search. Stays inside the current area.
 */
export function QuickSearch({ className, onDone }: { className?: string; onDone?: () => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const navigate = useNavigate();
  const paths = usePaths();
  const term = useDebounced(q.trim(), 200);
  const options = useDestinationOptions(term, open && term.length >= 2);
  const items = term.length >= 2 ? (options.data ?? []).slice(0, 6) : [];
  const showList = open && items.length > 0;

  const go = (to: string) => {
    void navigate(to);
    setQ('');
    setOpen(false);
    setActive(-1);
    onDone?.();
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const chosen = showList ? items[active] : undefined;
    if (chosen) return go(paths.destination(chosen));
    const value = q.trim();
    if (value) go(paths.destinations({ q: value }));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      setActive((i) => Math.max(-1, i - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <form role="search" onSubmit={onSubmit} className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <input
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        placeholder="Search destinations"
        aria-label="Search destinations"
        className="h-9 w-full rounded-md border border-line bg-subtle pl-9 pr-3 text-[13.5px] text-ink placeholder:text-ink-3 transition-[border-color,box-shadow,background-color] focus:border-accent focus:bg-surface focus:outline-none focus:ring-3 focus:ring-[color:var(--ring)] pointer-coarse:h-10"
      />
      {showList && (
        <ul id={listId} role="listbox" aria-label="Destinations" className="absolute inset-x-0 z-50 mt-1 animate-scale-in overflow-hidden rounded-lg border border-line bg-surface py-1 shadow-lg">
          {items.map((o, i) => {
            const Icon = CATEGORY_ICONS[o.category];
            return (
              <li
                key={o.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(paths.destination(o))}
                onMouseEnter={() => setActive(i)}
                className={cn('flex cursor-pointer items-center gap-2.5 px-2.5 py-1.5', i === active && 'bg-hover')}
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-full text-white" style={{ background: themeColor(o.category) }} aria-hidden>
                  <Icon className="size-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] text-ink">{o.name}</span>
                  <span className="block truncate text-[12px] text-ink-3">
                    {o.municipality}, {o.province}
                  </span>
                </span>
              </li>
            );
          })}
          <li role="presentation" className="border-t border-line px-3 pb-1 pt-1.5 text-[12px] text-ink-3">
            Enter to see every result
          </li>
        </ul>
      )}
    </form>
  );
}
