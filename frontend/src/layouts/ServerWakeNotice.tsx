import { useSyncExternalStore } from 'react';
import { Loader2 } from 'lucide-react';
import { serverWait } from '@/services/api';

/**
 * Explains a long wait for the server – usually a free hosting plan starting the API again after a quiet period,
 * which takes up to a minute. Disappears as soon as the server answers.
 */
export function ServerWakeNotice() {
  const waiting = useSyncExternalStore(serverWait.subscribe, serverWait.isWaiting, () => false);
  if (!waiting) return null;
  return (
    <div className="no-print pointer-events-none fixed inset-x-0 top-20 z-[1000] flex justify-center px-4">
      <div role="status" className="pointer-events-auto flex max-w-md animate-rise items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 shadow-lg">
        <Loader2 className="size-5 shrink-0 animate-spin text-accent-ink" aria-hidden />
        <p className="text-[13.5px] text-ink">
          <span className="font-medium">Waking up the server…</span> After a quiet period this can take up to a minute. Please wait – your page
          will load on its own.
        </p>
      </div>
    </div>
  );
}
