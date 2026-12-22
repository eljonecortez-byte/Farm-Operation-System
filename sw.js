// Service Worker for Coconut Farm Operations & KPI Management System
const CACHE_NAME = 'farmops-kpi-v5.8.2';

const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './css/styles.css',
  './js/db.js',
  './js/auth.js',
  './js/sync.js',
  './js/app.js',
  './js/cycle.js',
  './js/jo.js',
  './js/weather.js',
  './js/validator.js',
  './js/progress.js',
  './js/photo.js',
  './js/avatar.js',
  './js/palmsum.js',
  './js/pchist.js',
  './js/productivity.js',
  './js/production.js',
  './js/planting.js',
  './js/again.js',
  './js/travel.js',
  './js/route.js',
  './js/messages.js',
  './js/attendance.js',
  './js/theme.js',
  './manifest.json',
  './icons/icon.svg'
];

// Background photos (v4.9): cached when available — a missing photo never stops the app from installing
const IMAGE_ASSETS = [
  './images/farm-1.jpg',
  './images/farm-1-thumb.jpg',
  './images/farm-2.jpg',
  './images/farm-2-thumb.jpg',
  './images/farm-3.jpg',
  './images/farm-3-thumb.jpg',
  './images/farm-4.jpg',
  './images/farm-4-thumb.jpg',
  './images/farm-5.jpg',
  './images/farm-5-thumb.jpg',
  './images/farm-6.jpg',
  './images/farm-6-thumb.jpg',
];

// Install Event - Pre-cache core application shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] Pre-caching offline assets for FarmOps');
      // cache: 'reload' = always take the newest files from the server (not the browser's HTTP cache)
      return cache.addAll(ASSETS_TO_CACHE.map((url) => new Request(url, { cache: 'reload' })))
        .then(() => Promise.allSettled(IMAGE_ASSETS.map((url) => cache.add(new Request(url, { cache: 'reload' })))));
    }).then(() => self.skipWaiting())
  );
});

// Activate Event - Clean up obsolete caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            console.log('[SW] Deleting legacy cache:', cache);
            return caches.delete(cache);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event - Stale-While-Revalidate for app assets, Network-only/fallback for GAS API
self.addEventListener('fetch', (event) => {
  const requestUrl = new URL(event.request.url);

  // External Google Apps Script API calls bypass local asset cache
  if (requestUrl.hostname.includes('script.google.com') || requestUrl.hostname.includes('googleapis.com')) {
    event.respondWith(
      fetch(event.request).catch(() => {
        return new Response(JSON.stringify({
          success: false,
          offline: true,
          error: 'Offline: Network request to Google Apps Script failed. Report queued in local IndexedDB.'
        }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }

  // other sites (map tiles, map library) go straight to the network, not into the app cache
  if (requestUrl.origin !== self.location.origin) return;

  // Local app files: NETWORK FIRST (always the newest version when online), cache when offline
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request, { cache: 'no-cache' }).then((networkResponse) => {
      if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache));
      }
      return networkResponse;
    }).catch(() =>
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        if (event.request.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      })
    )
  );
});

// Background Sync Event (Supported in Chrome/Android)
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-farm-reports') {
    console.log('[SW] Background sync event triggered');
    event.waitUntil(
      self.clients.matchAll().then((clients) => {
        clients.forEach((client) => {
          client.postMessage({ type: 'TRIGGER_BACKGROUND_SYNC' });
        });
      })
    );
  }
});
