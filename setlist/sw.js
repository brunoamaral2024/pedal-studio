/* pedal-studio · service worker (offline first) */
const CACHE = 'pedal-studio-v2';
const ASSETS = [
  './',
  './index.html',
  './assets/style.css',
  './src/app.js',
  './src/core.js',
  './src/midi.js',
  './src/store.js',
  './src/tonex/protocol.js',
  './src/tonex/usb.js',
  './src/tonex/labels.js',
  './src/tonex/parameters.js',
  './src/editor.js',
  './editor.html',
  './assets/editor.css',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ||
        fetch(request)
          .then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
            return res;
          })
          .catch(() => caches.match('./index.html')),
    ),
  );
});
