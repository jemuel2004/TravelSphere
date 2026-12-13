import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/components/ui/Button';

/** Registers the service worker (production only) and offers a reload when a new version is ready. */
export function PwaUpdater() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({ immediate: true });

  if (!needRefresh) return null;
  return (
    <div
      role="status"
      className="no-print fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-4 right-4 z-[1000] flex max-w-sm animate-rise items-center gap-3 rounded-lg border border-line bg-surface py-3 pl-4 pr-2 shadow-lg sm:right-auto"
    >
      <RefreshCw className="size-5 shrink-0 text-accent-ink" aria-hidden />
      <p className="text-[13.5px] text-ink">A new version of TravelSphere is available.</p>
      <Button size="sm" variant="primary" onClick={() => void updateServiceWorker(true)}>
        Reload
      </Button>
      <button type="button" aria-label="Dismiss" onClick={() => setNeedRefresh(false)} className="grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover">
        <X className="size-4" />
      </button>
    </div>
  );
}
