/* App-shell cache + network-first data.json.
   A stale shell is harmless; stale prices are labelled by the header timestamp. */

const VER = 'market-pulse-v11';
const SHELL = [
  './', './index.html', './app.css?v=10', './app.js?v=10',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VER);
    await cache.addAll(SHELL);
    // Best-effort: the app still installs if data.json is momentarily absent.
    await cache.add('./data.json').catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VER).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;

  if (url.pathname.endsWith('/data.json')) {
    e.respondWith(
      fetch(e.request, { cache: 'no-store' })
        .then((res) => {
          const copy = res.clone();
          caches.open(VER).then((c) => c.put('./data.json', copy));
          return res;
        })
        .catch(() => caches.match('./data.json')),
    );
    return;
  }

  e.respondWith(
    caches.match(e.request, { ignoreSearch: true })
      .then((hit) => hit || fetch(e.request)),
  );
});
