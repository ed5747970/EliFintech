/* Money Plan website: works offline once opened. The app's files are kept in the browser's cache;
   a newer version is fetched in the background and used on the next visit. Data stays in localStorage. */
const CACHE = 'moneyplan-2.14.0';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'favicon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'js/i18n.js', 'js/core.js', 'js/gsync.js', 'js/xlsx.js', 'js/sample.js', 'js/planning.js', 'js/planning-ui.js', 'js/assistant.js', 'js/assistant-ask.js', 'js/assistant-ui.js', 'js/app.js', 'fonts/rubik-hebrew-wght-normal.woff2', 'fonts/rubik-latin-wght-normal.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('moneyplan-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
