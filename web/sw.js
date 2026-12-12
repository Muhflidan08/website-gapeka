// GAPEKA service worker: keeps the app shell and the last timetable pages you opened available
// offline. Bump CACHE_VERSION whenever the shell changes so old caches are dropped on activate.
//
// Strategy summary:
//   - App shell / static files  -> cache first, refreshed in the background (stale-while-revalidate)
//   - Public read-only API      -> network first, cached copy as the offline fallback
//   - Everything else           -> untouched, so auth, uploads and mutations keep their normal
//                                  behaviour and nothing private ever lands in a shared cache.
const CACHE_VERSION = 'gapeka-v34';
const SHELL_CACHE = CACHE_VERSION + '-shell';
const DATA_CACHE = CACHE_VERSION + '-data';
const MEDIA_CACHE = CACHE_VERSION + '-media';
// Explicitly saved offline routes live here. They are never trimmed automatically, so a route the
// reader prepared stays available no matter how much else they browse afterwards.
const PINNED_CACHE = CACHE_VERSION + '-pinned';

const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/css/style.css', '/js/app.js', '/js/theme-init.js', '/js/prefs.js',
  '/img/icon.svg', '/img/icon-maskable.svg', '/fonts/inter.woff2', '/fonts/pjs.woff2',
];

// Read-only endpoints whose responses are public and safe to cache. Anything else under /api
// (auth, users, posts, notifications, favorites, admin, …) is left to the browser.
const PUBLIC_API = ['/api/trains', '/api/stations', '/api/stats', '/api/categories', '/api/classes', '/api/areas', '/api/autocomplete', '/api/resolve', '/api/journeys', '/api/versions', '/api/operators', '/api/crossings'];
const isPublicApi = (path) => PUBLIC_API.some((p) => path === p || path.startsWith(p + '/') || path.startsWith(p + '?'));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Add entries one by one: a single missing file must not abort the whole install.
    await Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.map((name) => (name.startsWith('gapeka-') && ![SHELL_CACHE, DATA_CACHE, MEDIA_CACHE, PINNED_CACHE].includes(name) ? caches.delete(name) : null)));
    await self.clients.claim();
  })());
});

async function revalidate(request, cache) {
  try {
    const res = await fetch(request);
    if (res && res.ok) await cache.put(request, res.clone());
  } catch { /* offline: keep what we have */ }
}

async function cacheFirst(request, cacheName, max) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) {
    // Refresh quietly so the next visit has newer bytes without slowing this one down.
    revalidate(request, cache);
    return hit;
  }
  const res = await fetch(request);
  if (res && res.ok) { await cache.put(request, res.clone()); if (max) trim(cache, max); }
  return res;
}

// Network first, falling back to the last successful response for the exact same URL (query
// included), so "GMR → SLO at 09:00" is still there when the connection drops. Used for the public
// API and for code assets: a deploy is picked up immediately instead of mixing old and new modules.
async function networkFirst(request, cacheName, max) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && res.ok) { await cache.put(request, res.clone()); if (max) trim(cache, max); }
    return res;
  } catch (err) {
    const hit = await cache.match(request);
    if (hit) return hit;
    throw err;
  }
}

// Keep the data cache bounded: every search URL is its own entry, so trim the oldest ones once the
// list grows past `max`. Cache keys come back in insertion order.
async function trim(cache, max) {
  try {
    const keys = await cache.keys();
    if (keys.length <= max) return;
    await Promise.all(keys.slice(0, keys.length - max).map((k) => cache.delete(k)));
  } catch { /* best effort */ }
}

async function handleNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put('/index.html', res.clone());
    return res;
  } catch {
    // Deep links (/komunitas, /jadwal/…) all render the same SPA shell.
    return (await cache.match('/index.html')) || (await cache.match('/')) || Response.error();
  }
}

// Saved offline routes: messages from the page. `precache` fetches every URL and stores it in the
// pinned cache (never trimmed); `uncache` removes specific URLs again. Both answer on the supplied
// MessageChannel port so the page can show an accurate result instead of a hopeful toast.
self.addEventListener('message', (event) => {
  const data = event.data || {};
  const port = event.ports && event.ports[0];
  if (data.type === 'precache' && Array.isArray(data.urls)) {
    event.waitUntil((async () => {
      const cache = await caches.open(PINNED_CACHE);
      let ok = 0, fail = 0;
      await Promise.all(data.urls.map(async (url) => {
        try {
          const res = await fetch(url, { cache: 'no-cache' });
          if (res && res.ok) { await cache.put(url, res.clone()); ok++; }
          else fail++;
        } catch { fail++; }
      }));
      if (port) port.postMessage({ ok, fail });
    })());
    return;
  }
  if (data.type === 'uncache' && Array.isArray(data.urls)) {
    event.waitUntil((async () => {
      const cache = await caches.open(PINNED_CACHE);
      await Promise.all(data.urls.map((url) => cache.delete(url)));
      if (port) port.postMessage({ ok: data.urls.length, fail: 0 });
    })());
    return;
  }
  if (data.type === 'clearPinned') {
    event.waitUntil(caches.delete(PINNED_CACHE).then(() => { if (port) port.postMessage({ ok: 1, fail: 0 }); }));
  }
  if (data.type === 'pinnedCount') {
    event.waitUntil(caches.open(PINNED_CACHE).then((c) => c.keys()).then((keys) => { if (port) port.postMessage({ count: keys.length }); }));
  }
});

async function handleApi(request) {
  try {
    return await networkFirst(request, DATA_CACHE, 120);
  } catch {
    // Pinned (explicitly saved) responses are consulted next, so a saved route survives even after
    // the opportunistic data cache has been trimmed.
    try {
      const pinned = await caches.open(PINNED_CACHE);
      const exact = await pinned.match(request, { ignoreSearch: false });
      if (exact) return exact;
      const relaxed = await pinnedFallback(pinned, request);
      if (relaxed) return relaxed;
    } catch { /* pinned cache unavailable */ }
    return new Response(JSON.stringify({ error: 'Anda sedang offline dan data ini belum pernah dimuat di perangkat ini. Buka halaman ini saat terhubung untuk menyimpannya.' }), {
      status: 503, headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }
}

// A saved package stores the exact URLs it downloaded, but the page may ask again with a few extra
// options (a station's `dinas` flag, a journey re-opened with another `after`). For a single-resource
// path the query is irrelevant, so match on the path alone; a journey answer must keep its from/to
// pair, otherwise one saved route would answer for another.
async function pinnedFallback(cache, request) {
  const url = new URL(request.url);
  const isJourney = url.pathname === '/api/journeys';
  const want = url.searchParams;
  const keys = await cache.keys();
  for (const key of keys) {
    const k = new URL(key.url);
    if (k.pathname !== url.pathname) continue;
    if (isJourney) {
      if (norm(k.searchParams.get('from')) !== norm(want.get('from'))) continue;
      if (norm(k.searchParams.get('to')) !== norm(want.get('to'))) continue;
    }
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
  }
  return null;
}
const norm = (s) => String(s || '').trim().toUpperCase();

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api')) {
    // Only the public timetable endpoints are cached; everything else reaches the network directly.
    if (isPublicApi(url.pathname)) event.respondWith(handleApi(req));
    return;
  }
  if (req.mode === 'navigate') { event.respondWith(handleNavigation(req)); return; }

  // User uploads grow over time: their own bounded cache, so trimming can never evict the app shell.
  if (url.pathname.startsWith('/uploads/')) { event.respondWith(cacheFirst(req, MEDIA_CACHE, 120)); return; }

  // Scripts and styles must never be served stale: a cached app.js next to a fresh module would
  // break imports. Network first, cache only as the offline fallback.
  if (req.destination === 'script' || req.destination === 'style' || url.pathname === '/manifest.webmanifest') {
    event.respondWith(networkFirst(req, SHELL_CACHE));
    return;
  }
  // Anything not in the shell and not an upload is still same-origin app code: keep the offline
  // copy for modules the shell list does not enumerate (e.g. web/js/paginate.js).
  event.respondWith(cacheFirst(req, SHELL_CACHE));
});
