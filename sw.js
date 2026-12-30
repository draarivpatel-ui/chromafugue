/* ChromaFugue Service Worker */
/* Scoped cache: chromafugue- prefix only. Offline-first. */

const CACHE_NAME = 'chromafugue-v22-static';

const PRECACHE_URLS = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'src/app.js',
  'src/engine/prng.js',
  'src/engine/generators.js',
  'src/engine/sonifier.js',
  'src/engine/harmony.js',
  'src/engine/presets.js',
  'src/engine/export.js',
  'src/engine/share.js',
  'src/engine/scorestrip.js',
  'src/engine/mixer.js',
  'src/engine/audit.js',
  'src/engine/tonnetz.js',
  'src/engine/playhead.js',
  'src/engine/exhibition.js',
  'src/engine/voiceleading.js',
  'src/engine/counterpoint.js',
  'src/engine/envelope.js',
  'src/engine/choir.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('chromafugue-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  // Only handle same-origin GET requests within scope.
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Navigations: serve the precached shell when present, otherwise the
  // network, with a strict offline fallback to the precached index.html.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      caches.match(event.request, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).catch(() =>
          caches.match('index.html', { ignoreSearch: true })
        );
      })
    );
    return;
  }

  // Static assets: serve only precached same-origin files (ignoreSearch so a
  // query string still matches); otherwise fetch from the network without
  // caching, so the cache never grows with arbitrary queries.
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      return cached || fetch(event.request);
    })
  );
});
