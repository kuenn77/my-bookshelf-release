// Keeps the web app on the phone so it opens without internet. A new build replaces it on the next launch
const NOW = 'spine-e0a7e5600ef0', FONT = 'spine-font';
const FILES = ['./', 'web.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
addEventListener('install', e => e.waitUntil((async () => {
  const font = await caches.open(FONT);
  if (!await font.match('Pretendard.woff2')) await font.add('Pretendard.woff2');
  await (await caches.open(NOW)).addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  await skipWaiting();
})()));
addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('spine-') && k !== NOW && k !== FONT) await caches.delete(k);
  await clients.claim();
})()));
addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(registration.scope)) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
