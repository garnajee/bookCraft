// Service worker: app install and offline use of the interface.
// Covers have their own size-limited cache (in the app): they are not cached here.
// The three constants below are rewritten at build time (see swBuildInfo in vite.config.js): the cache name changes
// with every build, so files of old versions are deleted when the new worker activates (no pile-up).
const BUILD = 'dev'
const PRECACHE = [] // small files of the build: fetched when the worker installs, so every page works offline
const HEAVY = [] // big files (wasm, spreadsheet library…): only kept if a previous version already downloaded them
const CACHE = 'biblio-' + BUILD

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    const reuse = async (url, fetchIfMissing) => {
      try {
        const old = await caches.match(url, { ignoreSearch: true })
        if (old) return await cache.put(url, old)
        if (fetchIfMissing) await cache.add(new Request(url, { cache: 'reload' }))
      } catch { /* retried when the file is first used */ }
    }
    await Promise.all([...PRECACHE.map((u) => reuse(u, true)), ...HEAVY.map((u) => reuse(u, false))])
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin) return
  if (/^\/(config\.js|notifications\.json|img-proxy\/|dav-proxy\/|bookfinder-proxy\/)/.test(url.pathname)) return
  const store = (res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) } return res }
  if (url.pathname.startsWith('/assets/')) {
    // Hashed file name = content never changes: cache first, no network request.
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then(store)))
    return
  }
  e.respondWith(
    fetch(req).then(store).catch(() => caches.match(req).then((r) => r || caches.match('/index.html')))
  )
})
