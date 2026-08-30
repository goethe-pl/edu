const VERSION = 'goethe-shell-v4.1.0';
const CORE = [
  './',
  './index.php',
  './offline.html',
  './manifest.webmanifest',
  './assets/css/app.css',
  './assets/js/app.js',
  './assets/js/core/utils.js',
  './assets/js/core/uris.js',
  './assets/js/core/state-migrations.js',
  './assets/js/core/event-store.js',
  './assets/js/core/api-client.js',
  './assets/js/core/feature-registry.js',
  './assets/js/core/session-engine.js',
  './config/features.json',
  './config/profiles.json',
  './data/cards-b1.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './features/dashboard/feature.json', './features/dashboard/index.js',
  './features/modes/feature.json', './features/modes/index.js',
  './features/audio/feature.json', './features/audio/index.js',
  './features/analytics/feature.json', './features/analytics/index.js',
  './features/topics/feature.json', './features/topics/index.js',
  './features/onboarding/feature.json', './features/onboarding/index.js',
  './features/experiments/feature.json', './features/experiments/index.js',
  './features/recovery/feature.json', './features/recovery/index.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.includes('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      const copy = response.clone();
      caches.open(VERSION).then((cache) => cache.put('./index.php', copy));
      return response;
    }).catch(async () => (await caches.match('./index.php')) || caches.match('./offline.html')));
    return;
  }

  event.respondWith(caches.match(request, { ignoreSearch: true }).then((cached) => {
    const update = fetch(request).then((response) => {
      if (response.ok) caches.open(VERSION).then((cache) => cache.put(request, response.clone()));
      return response;
    }).catch(() => cached);
    return cached || update;
  }));
});
