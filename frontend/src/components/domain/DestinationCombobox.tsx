import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, X } from 'lucide-react';
import type { DestinationOption } from '@shared/types';
import { cn } from '@/components/ui/cn';
import { useDebounced } from '@/hooks';
import { CATEGORY_ICONS, themeColor } from '@/lib/destinations';
import { api } from '@/services/api';
import { useDestinationOptions } from '@/services/queries';

/**
 * Searchable destination picker (WAI-ARIA combobox). The search runs on the server and forgives typos, so it works
 * for every destination without loading them all.
 */
export function DestinationCombobox({
  value,
  onChange,
  id,
  invalid,
  placeholder = 'Search a destination…',
  allowClear = true,
  exclude,
}: {
  value: number | null | undefined;
  onChange: (id: number | null, option?: DestinationOption) => void;
  id?: string;
  invalid?: boolean;
  placeholder?: string;
  allowClear?: boolean;
  /** Destinations not to offer (e.g. stops already in a trip). */
  exclude?: ReadonlySet<number>;
}) {
  const auto = useId();
  const inputId = id ?? auto;
  const listId = `${inputId}-list`;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const debounced = useDebounced(query.trim(), 200);
  const options = useDestinationOptions(debounced, open);
  const selected = useQuery({
    queryKey: ['destination-options', 'id', value],
    queryFn: async () => (await api.get<{ items: DestinationOption[] }>('/api/destinations/options', { ids: String(value) })).items[0] ?? null,
    enabled: value != null,
    staleTime: 5 * 60_000,
  }).data;
  const filtered = (options.data ?? []).filter((o) => !exclude?.has(o.id));

  const choose = (o: DestinationOption) => {
    onChange(o.id, o);
    setQuery('');
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      const next = Math.min(filtered.length - 1, active + 1);
      setActive(next);
      listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.max(0, active - 1);
      setActive(next);
      listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && open && filtered[active]) {
      e.preventDefault();
      choose(filtered[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  const shown = value != null && selected ? `${selected.name} — ${selected.municipality}, ${selected.province}` : '';
  return (
    <div className="relative">
      <input
        id={inputId}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered[active] ? `${listId}-${filtered[active].id}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        value={open ? query : shown || query}
        placeholder={placeholder}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        className={cn(
          'h-10 w-full rounded-md border border-line bg-surface pl-3 pr-16 text-[14px] text-ink shadow-xs placeholder:text-ink-3 hover:border-line-strong focus:border-accent focus:outline-none focus:ring-3 focus:ring-[color:var(--ring)]',
          invalid && 'border-danger',
        )}
      />
      <div className="absolute inset-y-0 right-2 flex items-center gap-1">
        {allowClear && value != null && (
          <button
            type="button"
            aria-label="Clear destination"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChange(null)}
            className="grid size-7 place-items-center rounded text-ink-3 hover:bg-hover hover:text-ink pointer-coarse:size-8"
          >
            <X className="size-4" />
          </button>
        )}
        <ChevronDown className="size-4 text-ink-3" aria-hidden />
      </div>
      {open && (
        <ul ref={listRef} id={listId} role="listbox" className="absolute z-50 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-lg">
          {options.isLoading && <li className="px-3 py-2 text-[13px] text-ink-3">Searching…</li>}
          {!options.isLoading && filtered.length === 0 && (
            <li className="px-3 py-2 text-[13px] text-ink-3">{query ? `No destination matches “${query}”.` : 'Type to search destinations.'}</li>
          )}
          {filtered.map((o, i) => {
            const Icon = CATEGORY_ICONS[o.category];
            return (
              <li
                key={o.id}
                id={`${listId}-${o.id}`}
                role="option"
                aria-selected={o.id === value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(o)}
                onMouseEnter={() => setActive(i)}
                className={cn('flex cursor-pointer items-center gap-2.5 px-2.5 py-1.5 text-[14px]', i === active && 'bg-hover', o.id === value && 'font-medium')}
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-full text-white" style={{ background: themeColor(o.category) }} aria-hidden>
                  <Icon className="size-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-ink">{o.name}</span>
                  <span className="block truncate text-[12px] text-ink-3">
                    {o.municipality}, {o.province}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
