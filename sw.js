/* Lambda Studio — Path-Agnostic Offline Service Worker */
/* Works identically at root (/) or any nested static subpath (/sicp/, /courses/cs/sicp/). */

const CACHE_PREFIX = 'lambda-studio-cache-';
const CACHE_VERSION = "static-8ad8c49234";
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

const PRECACHE_URLS = [
  "./",
  "./apple-touch-icon.png",
  "./assets/static/chunks/143.85bd4e30c58e1ccc.js",
  "./assets/static/chunks/255-59c6bd2e9ada8e79.js",
  "./assets/static/chunks/363642f4-39627de775e147e5.js",
  "./assets/static/chunks/4bd1b696-21f374d1156f834a.js",
  "./assets/static/chunks/95-ced4b4620ae0b727.js",
  "./assets/static/chunks/app/_not-found/page-d31278e1204f1451.js",
  "./assets/static/chunks/app/layout-d65fc5be8525a8c7.js",
  "./assets/static/chunks/app/not-found-d31278e1204f1451.js",
  "./assets/static/chunks/app/page-9963740a504a4cf4.js",
  "./assets/static/chunks/d3ac728e-75221fa8d98c5950.js",
  "./assets/static/chunks/main-app-5ddb3cb0b61e0850.js",
  "./assets/static/chunks/polyfills-42372ed130431b0a.js",
  "./assets/static/chunks/webpack-5cbe89997102b2c9.js",
  "./assets/static/css/0ecde67d20fa6851.css",
  "./assets/static/media/636a5ac981f94f8b-s.p.woff2",
  "./assets/static/media/67957d42bae0796d-s.woff2",
  "./assets/static/media/bb3ef058b751a6ad-s.p.woff2",
  "./assets/static/media/ddcc54618477386d-s.p.woff2",
  "./favicon.ico",
  "./icon.svg",
  "./index.html",
  "./manifest.webmanifest",
  "./pwa-192x192.png",
  "./pwa-512x512.png",
  "./pwa-maskable-512x512.png"
];

function toScopedUrl(relPath) {
  return new URL(relPath, self.registration.scope).href;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const urls = PRECACHE_URLS.map(toScopedUrl);
      await Promise.allSettled(
        urls.map(async (url) => {
          try {
            const res = await fetch(url, { cache: 'reload' });
            if (res && res.ok) {
              await cache.put(url, res);
            }
          } catch {
            // Non-fatal: runtime fetch handler will cache when fetched online
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isHashedStaticAsset(pathname) {
  return (
    pathname.includes('/_next/static/') ||
    pathname.includes('/assets/static/')
  );
}

function isCacheableStaticAsset(pathname) {
  return /\.(?:js|mjs|css|woff2|woff|png|svg|ico|webmanifest|json)$/i.test(
    pathname
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache downloadable zip bundles, API routes, or the service worker script itself
  if (
    url.pathname.endsWith('.zip') ||
    url.pathname.endsWith('/sw.js') ||
    url.pathname.includes('/api/')
  ) {
    return;
  }

  const scopeUrl = self.registration.scope;
  const inScope =
    req.url.startsWith(scopeUrl) || url.pathname.startsWith('/_next/static/');
  if (!inScope) return;

  // 1. HTML Navigation: Network-First so online users get fresh updates, offline users get instant cached app
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const networkRes = await fetch(req);
          if (networkRes && networkRes.ok) {
            cache.put(req, networkRes.clone());
            cache.put(scopeUrl, networkRes.clone());
          }
          return networkRes;
        } catch {
          const cached =
            (await cache.match(req, { ignoreSearch: true })) ||
            (await cache.match(scopeUrl)) ||
            (await cache.match(toScopedUrl('./index.html')));
          if (cached) return cached;
          return new Response(
            '<!doctype html><meta charset="utf-8"><title>Lambda Studio Offline</title><body style="font-family:system-ui,sans-serif;padding:2rem;max-width:34rem;margin:0 auto"><h1>Lambda Studio is offline</h1><p>Open Lambda Studio once while online to cache the workbench for offline study.</p></body>',
            {
              status: 503,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            }
          );
        }
      })()
    );
    return;
  }

  // 2. Content-hashed JS / Worker / CSS / Font bundles: Cache-First (instant offline & reload)
  if (isHashedStaticAsset(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(req);
        if (cached) return cached;
        const networkRes = await fetch(req);
        if (networkRes && networkRes.ok) {
          cache.put(req, networkRes.clone());
        }
        return networkRes;
      })()
    );
    return;
  }

  // 3. Other static assets (icons, manifest, non-hashed chunks): Stale-While-Revalidate
  if (isCacheableStaticAsset(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              cache.put(req, res.clone());
            }
            return res;
          })
          .catch(() => null);
        return cached || (await networkPromise) || Response.error();
      })()
    );
  }
});
