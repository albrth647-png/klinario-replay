const VERSION = '__KLINARIO_BUILD_VERSION__';
const CACHE_PREFIX = 'klinario-replay-';
const CACHE = `${CACHE_PREFIX}${VERSION}`;
const SHELL = __KLINARIO_PRECACHE__;
const TIMEOUT_RED_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all(SHELL.map((url) => cache.add(url).catch(() => undefined))),
      ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }
});

function guardar(request, response) {
  if (!response || !response.ok) return;
  const copia = response.clone();
  caches
    .open(CACHE)
    .then((cache) => cache.put(request, copia))
    .catch(() => undefined);
}

async function redPrimero(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_RED_MS);
  try {
    const response = await fetch(request, { signal: controller.signal });
    guardar(request, response);
    return response;
  } catch {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request);
    return hit ?? (await cache.match('./index.html')) ?? Response.error();
  } finally {
    clearTimeout(timer);
  }
}

async function cachePrimero(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  guardar(request, response);
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  if (request.mode === 'navigate') {
    event.respondWith(redPrimero(request));
    return;
  }

  event.respondWith(cachePrimero(request));
});
