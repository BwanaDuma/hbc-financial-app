// Caches the app's own files so it opens offline. Nothing else is ever cached:
// any request that isn't in FILES goes straight to the network, untouched.
const CACHE = 'ngoliba-shell-__VERSION__';
const FILES = __FILES__;

const scope = new URL(self.registration.scope);
const shell = new Set(FILES.map((file) => new URL(file, scope).href));
const home = new URL('index.html', scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Other apps on the same github.io address have their own caches. Leave those alone.
      .then((keys) => keys.filter((key) => key.startsWith('ngoliba-shell-') && key !== CACHE))
      .then((old) => Promise.all(old.map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  // Opening the app: newest version if online, saved copy if not.
  if (request.mode === 'navigate') {
    const { href, origin, pathname } = new URL(request.url);
    if (origin !== scope.origin || (pathname !== scope.pathname && href.split(/[?#]/)[0] !== home)) return;
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then((cache) => cache.match(home))));
    return;
  }

  if (!shell.has(request.url)) return;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(request))
      .then((hit) => hit ?? fetch(request)),
  );
});
