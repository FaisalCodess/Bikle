// Keeps a copy of the game, so that an installed Bikle also starts without a connection.
// The page itself is always asked for first, so nobody is stuck on an old version. The files in
// assets/ have their contents in their names and never change. The leaderboard is never kept.
const KEEP = 'bikle-1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k !== KEEP).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/') || url.pathname.endsWith('/paid.html')) return;
  e.respondWith(url.pathname.includes('/assets/') ? kept(request) : fresh(request));
});

async function kept(request) {
  const cache = await caches.open(KEEP);
  const have = await cache.match(request);
  if (have) return have;
  const got = await fetch(request);
  if (got.ok) await cache.put(request, got.clone());
  return got;
}

async function fresh(request) {
  const cache = await caches.open(KEEP);
  try {
    const got = await fetch(request);
    if (got.ok) {
      await cache.put(request, got.clone());
      if (request.mode === 'navigate') tidy(cache, await got.clone().text());
    }
    return got;
  } catch (err) {
    const have = await cache.match(request, { ignoreSearch: true });
    if (have) return have;
    throw err;
  }
}

/** A new version has files with new names. Drop what the old one left behind. */
async function tidy(cache, page) {
  const main = /assets\/index-[\w-]+\.js/.exec(page)?.[0];
  if (!main || (await cache.match(new URL(main, location.href).href))) return;
  for (const r of await cache.keys()) if (r.url.includes('/assets/')) await cache.delete(r);
}
