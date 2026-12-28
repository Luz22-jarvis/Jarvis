// Abre o JARVIS mesmo sem internet. Com internet, usa sempre a versão mais nova.
const CACHE = 'jarvis-v8';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/style.css', 'vendor/anthropic.js', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  ...['app', 'brain', 'calc', 'free', 'local', 'markdown', 'memory', 'mic', 'mic-worklet', 'reactor', 'secrets', 'server', 'sounds', 'store', 'sync', 'tools', 'voice', 'wake'].map((f) => `js/${f}.js`)];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith('jarvis-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await fetch(request);
      if (r.ok) e.waitUntil(cache.put(request, r.clone()));
      return r;
    } catch (err) {
      const hit = await cache.match(request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
