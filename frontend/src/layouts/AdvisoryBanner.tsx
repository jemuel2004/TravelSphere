import { useState } from 'react';
import { ArrowRight, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { usePublicConfig } from '@/services/queries';

const DISMISS_KEY = 'travelsphere-advisory-dismissed';

function dismissedVersion(): string | null {
  try {
    return localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

/**
 * The travel advisory an administrator sets in Settings (a typhoon signal, a closure, new entry rules), shown on top
 * of every public page. Visitors can close it; a new or changed advisory appears again.
 */
export function AdvisoryBanner() {
  const advisory = usePublicConfig().data?.advisory;
  const [dismissed, setDismissed] = useState(dismissedVersion);
  if (!advisory || dismissed === advisory.updatedAt) return null;
  const warning = advisory.tone === 'warning';
  const Icon = warning ? TriangleAlert : Info;
  return (
    <div
      role={warning ? 'alert' : 'status'}
      className={cn('no-print animate-slide-up border-b', warning ? 'border-warning-ink/25 bg-warning-soft text-warning-ink' : 'border-info-ink/20 bg-info-soft text-info-ink')}
    >
      <div className="mx-auto flex max-w-[1400px] items-start gap-3 px-3 py-2 text-[13.5px] sm:px-6 lg:px-8">
        <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1 py-0.5">
          <span className="font-semibold">{warning ? 'Travel advisory: ' : 'Notice: '}</span>
          {advisory.message}
          {advisory.link && (
            <a href={advisory.link} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center gap-1 font-semibold underline underline-offset-2">
              Details <ArrowRight className="size-3.5" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          )}
        </p>
        <button
          type="button"
          aria-label="Close the advisory"
          onClick={() => {
            try {
              localStorage.setItem(DISMISS_KEY, advisory.updatedAt);
            } catch {
              // closed for this visit only
            }
            setDismissed(advisory.updatedAt);
          }}
          className="-my-0.5 grid size-7 shrink-0 place-items-center rounded-md hover:bg-black/5 dark:hover:bg-white/10 pointer-coarse:size-9"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
