// Solfa service worker: the app keeps working offline once it has been opened online.
// No build step and no list of files: pages are network-first, everything else is cached as it is used.
const CACHE = 'solfa-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.add(new Request('./', { cache: 'reload' })))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('solfa-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// the page hands over what it loaded before this worker took control, so the first visit is enough
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'cache' || !Array.isArray(e.data.urls)) return;
  const mine = e.data.urls.filter((u) => typeof u === 'string' && u.startsWith(self.location.origin));
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(mine.map((u) => c.match(u, { ignoreVary: true }).then((hit) => hit || c.add(u).catch(() => undefined))))));
});

// servers that answer with `Vary: Origin` must not hide a kept copy from a request made another way
const kept = (req) => caches.match(req, { ignoreVary: true });

const keep = (req, res) => {
  if (res.ok && res.status === 200 && res.type === 'basic') {
    const copy = res.clone();
    void caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;

  // the page itself: fresh when online (so a new release is picked up at once), the kept copy when not
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => keep('./', res))
        .catch(() => kept('./').then((hit) => hit || Response.error())),
    );
    return;
  }
  // built files carry a hash in their name and never change: the kept copy is always right
  if (url.pathname.includes('/assets/')) {
    e.respondWith(kept(req).then((hit) => hit || fetch(req).then((res) => keep(req, res))));
    return;
  }
  // samples, scores, icons: answer from the kept copy and refresh it behind
  e.respondWith(
    kept(req).then((hit) => {
      const fresh = fetch(req).then((res) => keep(req, res));
      if (!hit) return fresh;
      fresh.catch(() => undefined);
      return hit;
    }),
  );
});
