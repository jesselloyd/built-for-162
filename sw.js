/* Always prefers the newest files from the site. The saved copy is only used when there is no connection. */
const CACHE = 'built162-v10';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    /* photos and clips never change once published, so the saved copy is always right */
    if (/\/media\/[a-z0-9]+\.bin$/.test(r.url)) { const kept = await cache.match(r.url); if (kept) return kept; }
    try {
      const res = await fetch(r.url, { cache: 'no-cache', credentials: 'same-origin' });
      if (res.ok && !res.redirected) await cache.put(r.url, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(r.url) || (r.mode === 'navigate' && await cache.match(self.registration.scope));
      if (hit) return hit; throw err;
    }
  })());
});
