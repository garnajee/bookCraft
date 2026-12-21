// Service worker minimal : installation de l'app et fonctionnement hors ligne de l'interface.
// Les couvertures ont leur propre cache limité (dans l'app) : elles ne sont pas mises en cache ici.
const CACHE = 'biblio-v2'
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin) return
  if (/^\/(config\.js|notifications\.json|img-proxy\/|dav-proxy\/)/.test(url.pathname)) return
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
      return res
    }).catch(() => caches.match(req).then((r) => r || caches.match('/index.html')))
  )
})
