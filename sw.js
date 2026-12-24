/**
 * ============================================================
 *  TaniAI — Service Worker sederhana
 *  - App shell (halaman, js, ikon) di-cache supaya bisa dibuka
 *    saat sinyal mati.
 *  - CDN (Tailwind) pakai jaringan dulu, cache sebagai cadangan.
 *  - Google Identity Services TIDAK di-cache (harus selalu fresh).
 * ============================================================
 */

const CACHE_NAME = 'taniai-cache-v1';

const APP_SHELL = [
  './',
  './index.html',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-256.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return; // POST ke Apps Script tidak di-cache

  const url = new URL(req.url);

  // Halaman/aset milik app → cache dulu, offline tetap jalan
  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirst(req));
    return;
  }

  // Jangan pernah cache Google Identity Services (token/sesi)
  if (url.hostname.includes('accounts.google.com') || url.hostname.includes('gstatic.com')) {
    return;
  }

  // CDN lain (mis. Tailwind) → jaringan dulu biar selalu update, cache cadangan
  event.respondWith(networkFirst(req));
});

async function cacheFirst(req) {
  const cached = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
  if (cached) return cached;
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(req, fresh.clone());
    }
    return fresh;
  } catch (err) {
    // offline & belum ada cache → sajikan halaman utama untuk navigasi
    if (req.mode === 'navigate') {
      const shell = await caches.match('./index.html');
      if (shell) return shell;
    }
    throw err;
  }
}

async function networkFirst(req) {
  try {
    const fresh = await fetch(req);
    if (fresh && (fresh.ok || fresh.type === 'opaque')) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(req, fresh.clone());
    }
    return fresh;
  } catch (err) {
    const cached = await caches.match(req);
    if (cached) return cached;
    throw err;
  }
}
