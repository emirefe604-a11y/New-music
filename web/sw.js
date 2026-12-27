// Build script replaces this version with a content hash.
const BUILD = '2.1.0-b246d7569fd5';
const PREFIX = 'sounddeep-shell-';
const CACHE = PREFIX + BUILD;
const SHELL = ['./index.html', './styles.css', './app.js', './core.js', './library.js', './player.js', './metadata.js', './update.js', './manifest.webmanifest', './assets/icon-512.png', './assets/logo.svg'];
const base = self.registration.scope;
const shellURLs = new Set(SHELL.map(path => new URL(path, base).href));
self.addEventListener('install', event => {
  // Atomic install. Do not activate over a running player without consent.
  event.waitUntil(caches.open(scopedCache).then(cache => cache.addAll(SHELL.map(path => new Request(new URL(path, base), {cache:'reload'})))));
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
  if (event.data?.type === 'GET_BUILD') event.ports[0]?.postMessage({version:BUILD});
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Limit deletion to this application's scope (CacheStorage is per origin).
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== scopedCache && key.endsWith('-' + scopeKey())) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
function scopeKey() { return encodeURIComponent(new URL(base).pathname); }
// Include scope in cache names, so two projects on one github.io origin are independent.
const scopedCache = CACHE + '-' + scopeKey();
self.addEventListener('fetch', event => {
  const request = event.request;
  // Never cache/handle Range, audio/video, user catalog, or requests to external hosts.
  if (request.method !== 'GET' || request.headers.has('Range') || ['audio','video'].includes(request.destination)) return;
  const url = new URL(request.url);
  if (url.origin !== new URL(base).origin || !url.href.startsWith(base)) return;
  if (request.mode === 'navigate' && (url.pathname === new URL(base).pathname || url.pathname === new URL('./index.html',base).pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(scopedCache);
      return await cache.match(new URL('./index.html',base).href) || fetch(request);
    })()); return;
  }
  if (!shellURLs.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(scopedCache);
    return await cache.match(request) || fetch(request);
  })());
});
