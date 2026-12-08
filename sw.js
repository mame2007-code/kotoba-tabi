// ことばの旅 service worker: オンライン時は常に最新を取得し、圏外ではキャッシュから表示する
const CACHE = 'kotoba-tabi-v1';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/data-en.js', 'js/data-es.js', 'js/data-ru.js', 'js/data-ko.js', 'js/data-zh.js',
  'js/gloss.js', 'js/dialogs.js', 'js/app.js', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return; // YouGlish などは素通し
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match(req, { ignoreSearch: true })).then(r => r || (req.mode === 'navigate' ? caches.match('./') : Response.error())))
  );
});
