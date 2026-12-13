import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router/dom';
import { meQueryKey } from '@/hooks/auth';
import { ApiError } from '@/services/api';
import { FeedbackProvider } from '@/components/ui/FeedbackProvider';
import { router } from './router';
// Fraunces (titles, with italics for accents) and Plus Jakarta Sans (text), served with the site – no font CDN.
import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource-variable/fraunces/opsz-italic.css';
import '@fontsource-variable/plus-jakarta-sans/index.css';
import '@/styles/index.css';

/**
 * A 401 means the session ended elsewhere (signed out in another tab, expired, or the account was deactivated):
 * check the session again so every screen switches to the signed-out view instead of showing stale data.
 */
const sessionEnded = (err: unknown) => err instanceof ApiError && err.status === 401;
const recheckSession = () => void queryClient.invalidateQueries({ queryKey: meQueryKey });

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err, query) => {
      if (sessionEnded(err) && query.queryKey[0] !== meQueryKey[0]) recheckSession();
    },
  }),
  mutationCache: new MutationCache({
    onError: (err) => {
      if (sessionEnded(err)) recheckSession();
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Never retry client errors (403/404/422…); retry transient failures once.
      retry: (count, err) => count < 1 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
    },
    mutations: { retry: false },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <FeedbackProvider>
        <RouterProvider router={router} />
      </FeedbackProvider>
    </QueryClientProvider>
  </StrictMode>,
);
