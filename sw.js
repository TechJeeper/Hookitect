// Makes Hookitect work offline. scripts/build-site.sh replaces the version on every deploy.
// Published copy: files come from the cache, and a new version is swapped in as a whole.
// Unstamped copy (local work, or Pages "deploy from a branch"): network first, cache when offline.
const VERSION = 'dev';
// github.io sites of one account share storage, so only ever touch caches with our own prefix.
const PREFIX = `hookitect:${new URL(self.registration.scope).pathname}:`, CACHE = PREFIX + VERSION;
const FILES = [
  './', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/backdrop.js', 'js/chart.js', 'js/colors.js', 'js/codec.js', 'js/dnd.js', 'js/engine.js', 'js/import.js', 'js/layout.js', 'js/docx.js', 'js/notation.js', 'js/pattern.js', 'js/pdf.js', 'js/pwa.js', 'js/reader.js', 'js/stitches.js', 'js/store.js', 'js/templates.js', 'js/themes.js', 'js/sides.js', 'js/ui.js', 'js/view3d.js', 'js/web.js',
  'vendor/three.core.js', 'vendor/three.module.js', 'vendor/addons/OrbitControls.js', 'vendor/addons/TransformControls.js',
  'fonts/figtree-latin-wght-normal.woff2', 'fonts/gabarito-latin-wght-normal.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  const key = request.mode === 'navigate' ? './' : request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), saved = () => cache.match(key, { ignoreSearch: true });
    if (VERSION !== 'dev') return (await saved()) || fetch(request);
    try { return await fetch(request); } catch (err) { const hit = await saved(); if (hit) return hit; throw err; }
  })());
});
