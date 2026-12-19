// @antigravity-doc:start
// File        : sw.js (Platform & Config)
// Peran       : Service Worker PWA untuk caching aset & dukungan mode offline
// Fungsi/Class: (Script / Konfigurasi Langsung)
// Mengimpor   : -
// Dipakai Oleh: Entry point / HTML / Eksekusi langsung
// @antigravity-doc:end

const CACHE_NAME = 'hunterdrop-pwa-v3';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './store.js',
  './cycle.js',
  './sync.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Jangan cache request API eksternal (misal Supabase)
  if (url.origin !== self.location.origin || event.request.method !== 'GET') {
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
