import { CircleAlert } from 'lucide-react';
import { isRouteErrorResponse, useRouteError } from 'react-router';

/** Last-resort error screen (render errors, failed lazy chunks after a deploy). */
export function RouteError() {
  const error = useRouteError();
  const chunkFailed = error instanceof Error && /dynamically imported module|Importing a module script failed/i.test(error.message);
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : chunkFailed
      ? 'A newer version of TravelSphere is available.'
      : 'An unexpected error occurred.';
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas p-6 text-center">
      <div className="max-w-md">
        <div className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-danger-soft text-danger-ink">
          <CircleAlert className="size-6" aria-hidden />
        </div>
        <h1 className="text-xl font-semibold text-ink">Something went wrong</h1>
        <p className="mt-2 text-[14px] text-ink-2">{message}</p>
        <div className="mt-5 flex justify-center gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-10 rounded-md bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-hover"
          >
            Reload page
          </button>
          <a href="/" className="inline-flex h-10 items-center rounded-md border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-hover">
            Go to overview
          </a>
        </div>
      </div>
    </div>
  );
}
