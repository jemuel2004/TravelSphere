import type { ReactNode } from 'react';
import { CircleAlert, RefreshCw, WifiOff } from 'lucide-react';
import { ApiError, errorMessage } from '@/services/api';
import { Button } from './Button';
import { cn } from './cn';
import { Skeleton } from './Spinner';

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  heading: Heading = 'h3',
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** The heading level – h1 when the empty state is the whole page (e.g. "page not found"). */
  heading?: 'h1' | 'h2' | 'h3';
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      {icon && <div className="mb-3 grid size-12 place-items-center rounded-full bg-subtle text-ink-3 [&_svg]:size-6">{icon}</div>}
      <Heading className="text-[15px] font-semibold text-ink">{title}</Heading>
      {description && <p className="mt-1 max-w-md text-[14px] text-ink-3">{description}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const offline = error instanceof ApiError && error.isNetwork;
  const notFound = error instanceof ApiError && error.status === 404;
  return (
    <EmptyState
      className={className}
      icon={offline ? <WifiOff /> : <CircleAlert />}
      title={offline ? 'You are offline' : notFound ? 'Not found' : 'Something went wrong'}
      description={errorMessage(error)}
      action={
        onRetry && !notFound ? (
          <Button size="sm" icon={<RefreshCw />} onClick={onRetry}>
            Try again
          </Button>
        ) : undefined
      }
    />
  );
}

export function LoadingRows({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-3', className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

export function LoadingPage() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-36" />
        ))}
      </div>
    </div>
  );
}
