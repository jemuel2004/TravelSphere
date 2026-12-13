import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const FRONTEND_ROOT = fileURLToPath(new URL('.', import.meta.url));

/** Map tile hosts the browser may load (and the service worker may cache for offline use). */
const TILE_HOSTS = ['https://tile.openstreetmap.org', 'https://*.tile.opentopomap.org', 'https://server.arcgisonline.com'];
const TILE_PATTERN = /^https:\/\/(?:tile\.openstreetmap\.org|(?:[a-c]\.)?tile\.opentopomap\.org|server\.arcgisonline\.com)\//;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * The API address baked into the build (VITE_API_URL). Empty means the API is reached on the same origin
 * (a host rewrite or reverse proxy sends /api and /uploads to the backend).
 */
function apiLocation(raw: string | undefined): { base: string; origin: string | null } {
  const base = (raw ?? '').trim().replace(/\/+$/, '');
  if (!base) return { base: '', origin: null };
  try {
    const url = new URL(base);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('unsupported protocol');
    return { base, origin: url.origin };
  } catch {
    if (base.startsWith('/')) return { base, origin: null }; // a path on the same origin, e.g. /backend
    throw new Error(`VITE_API_URL must be an absolute http(s) URL or a path starting with "/", got "${base}".`);
  }
}

/**
 * Content-Security-Policy for the static site, as a <meta> tag so it works on any static host. It allows the
 * API origin from VITE_API_URL. Clickjacking protection (frame-ancestors) cannot be set in a meta tag; the host
 * sends it as a header – see public/_headers and vercel.json.
 */
function contentSecurityPolicy(apiOrigin: string | null): Plugin {
  const extra = [...TILE_HOSTS, ...(apiOrigin ? [apiOrigin] : [])].join(' ');
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${extra}`,
    `connect-src 'self' ${extra}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
  return {
    name: 'travelsphere-content-security-policy',
    apply: 'build',
    // Right after <meta charset>, before any script, so the policy covers the whole page.
    transformIndexHtml: (html) => {
      const tag = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`;
      if (!/<meta charset[^>]*>/i.test(html)) throw new Error('index.html needs a <meta charset> tag for the CSP to follow.');
      return html.replace(/(<meta charset[^>]*>)/i, `$1\n    ${tag}`);
    },
  };
}

export default defineConfig(({ mode }) => {
  // VITE_* settings reach the browser; API_PROXY_TARGET is only read here (envPrefix stays VITE_).
  const env = loadEnv(mode, FRONTEND_ROOT, ['VITE_', 'API_PROXY_TARGET']);
  const api = apiLocation(env.VITE_API_URL);
  /** Where `npm run dev` forwards /api and /uploads (the backend's dev server). Not used by production builds. */
  const apiTarget = env.API_PROXY_TARGET || 'http://localhost:3000';
  // Same-origin API: match the path anywhere. API on another origin: Workbox needs the pattern to match from the
  // start of the URL for cross-origin requests.
  const apiPrefix = api.origin ? `^${escapeRegExp(api.base)}` : escapeRegExp(api.base);

  return {
    envDir: FRONTEND_ROOT,
    plugins: [
      react(),
      tailwindcss(),
      contentSecurityPolicy(api.origin),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'theme-init.js'],
        manifest: {
          name: 'TravelSphere – Philippine Tourism GIS',
          short_name: 'TravelSphere',
          description: 'Discover Philippine destinations, analyse them on the map and check how accessible they are before you go.',
          theme_color: '#10263b',
          background_color: '#fbf6ee',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/pwa-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/uploads\//],
          globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: TILE_PATTERN,
              handler: 'CacheFirst',
              options: {
                cacheName: 'travelsphere-tiles',
                expiration: { maxEntries: 2500, maxAgeSeconds: 60 * 60 * 24 * 21 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              urlPattern: new RegExp(`${apiPrefix}/uploads/[\\w-]+\\.webp$`),
              handler: 'CacheFirst',
              options: {
                cacheName: 'travelsphere-photos',
                expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              // Published content for reading while offline (destination pages, guides, events, map layers). Requests
              // for drafts (?status=…, Admin Panel only) are never stored.
              urlPattern: new RegExp(`${apiPrefix}/api/(?:destinations|articles|events|layers)(?!.*[?&]status=)(?:[/?]|$)`),
              handler: 'NetworkFirst',
              method: 'GET',
              options: {
                cacheName: 'travelsphere-content',
                networkTimeoutSeconds: 5,
                expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 7 },
                cacheableResponse: { statuses: [200] },
              },
            },
          ],
        },
        devOptions: { enabled: false },
      }),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@shared': fileURLToPath(new URL('../shared', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      strictPort: true,
      fs: { allow: ['..'] },
      proxy: {
        '/api': { target: apiTarget, changeOrigin: false },
        '/uploads': { target: apiTarget, changeOrigin: false },
      },
    },
    preview: { port: 4173, strictPort: true },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      chunkSizeWarningLimit: 900,
    },
  };
});
