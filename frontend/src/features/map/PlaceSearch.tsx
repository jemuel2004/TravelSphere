import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MapPin, Search, X } from 'lucide-react';
import type { PlaceResult } from '@shared/types';
import { api, errorMessage } from '@/services/api';

/**
 * Place search on the map (towns, barangays, landmarks – OpenStreetMap). A search field with a search key on phone
 * keyboards and no autofill bar; after a search the phone keyboard closes so the results are not hidden behind it.
 * The list closes on Escape or a tap anywhere else.
 */
export function PlaceSearch({ onPick }: { onPick: (r: PlaceResult) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PlaceResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const open = results !== null || error !== null;
  const close = () => {
    setResults(null);
    setError(null);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) {
        setResults(null);
        setError(null);
      }
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 2) return;
    if (window.matchMedia('(pointer: coarse)').matches) input.current?.blur();
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ results: PlaceResult[] }>('/api/geo/search', { q: q.trim() });
      setResults(data.results);
    } catch (err) {
      setError(errorMessage(err));
      setResults(null);
    } finally {
      setLoading(false);
    }
  };
  return (
    <div
      ref={root}
      className="pointer-events-auto"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
          input.current?.focus();
        }
      }}
    >
      <form onSubmit={(e) => void submit(e)} role="search" className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          ref={input}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (!e.target.value) close();
          }}
          placeholder="Search a town or place (e.g. El Nido)"
          aria-label="Search a town or place"
          className="h-11 w-full rounded-lg border border-line bg-surface pl-9 pr-11 text-[14px] text-ink shadow-md placeholder:text-ink-3 focus:border-accent focus:outline-none focus:ring-3 focus:ring-[color:var(--ring)] [&::-webkit-search-cancel-button]:hidden"
        />
        {loading ? (
          <span className="absolute right-3.5 top-1/2 size-4 -translate-y-1/2 animate-spin rounded-full border-2 border-ink-3 border-t-transparent" aria-label="Searching" />
        ) : (
          q && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQ('');
                close();
                input.current?.focus();
              }}
              className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
            >
              <X className="size-4" />
            </button>
          )
        )}
      </form>
      <p className="sr-only" aria-live="polite">
        {results ? (results.length ? `${results.length} ${results.length === 1 ? 'place' : 'places'} found` : 'No places found') : ''}
      </p>
      {open && (
        <ul className="mt-1.5 max-h-[min(18rem,45dvh)] overflow-y-auto overscroll-contain rounded-lg border border-line bg-surface py-1 shadow-lg">
          {error && <li className="px-3 py-2.5 text-[13px] text-danger-ink">{error}</li>}
          {results?.length === 0 && <li className="px-3 py-2.5 text-[13px] text-ink-3">No places found in the Philippines.</li>}
          {results?.map((r) => (
            <li key={`${r.lat},${r.lng},${r.name}`}>
              <button
                type="button"
                onClick={() => {
                  onPick(r);
                  setResults(null);
                }}
                className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-[13.5px] text-ink hover:bg-hover"
              >
                <MapPin className="size-4 shrink-0 text-ink-3" aria-hidden />
                <span className="line-clamp-2">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
