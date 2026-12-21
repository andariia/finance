// Кеш оболонки застосунку: відкривається миттєво, оновлюється у фоні.
const CACHE = 'money-v17';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'vendor/supabase.js',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/onest-cyrillic-400-normal.woff2', 'fonts/onest-cyrillic-500-normal.woff2', 'fonts/onest-cyrillic-600-normal.woff2', 'fonts/onest-cyrillic-700-normal.woff2', 'fonts/onest-cyrillic-800-normal.woff2', 'fonts/onest-latin-400-normal.woff2', 'fonts/onest-latin-500-normal.woff2', 'fonts/onest-latin-600-normal.woff2', 'fonts/onest-latin-700-normal.woff2', 'fonts/onest-latin-800-normal.woff2', 'fonts/onest-latin-ext-400-normal.woff2', 'fonts/onest-latin-ext-500-normal.woff2', 'fonts/onest-latin-ext-600-normal.woff2', 'fonts/onest-latin-ext-700-normal.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // Спершу мережа (щоб оновлення приходили одразу), кеш лише коли немає інтернету.
  e.respondWith(
    caches.open(CACHE).then(cache =>
      fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => cache.match(req).then(hit => hit || Response.error())))
  );
});
