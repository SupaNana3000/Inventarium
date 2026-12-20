// Inventarium : garde l'application disponible même sans réseau.
const CACHE = 'inventarium-v26';
const SHELL = ['./', './index.html', './collection.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
// Ressources externes qui ne changent jamais : polices, bibliothèques, modèle de l'oracle.
const STATIC = /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|tfhub\.dev|kaggle\.com|storage\.googleapis\.com/;
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('inventarium-v') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return r; }).catch(() => caches.match(req).then(r => r || caches.match('./index.html'))));
    return;
  }
  // Tout le reste (comptes, Wikipédia, OpenStreetMap) passe en direct, jamais en cache.
  if (!STATIC.test(url.hostname)) return;
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return r; })));
});
