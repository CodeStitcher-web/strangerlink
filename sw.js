const CACHE_NAME = 'strangerlink-v21';
const DB_URL = 'https://codestitcher-strangers-default-rtdb.asia-southeast1.firebasedatabase.app';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=14',
  './app.js?v=37',
  './icon.svg',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== 'sl-meta').map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = event.request.url;
  if (event.request.method !== 'GET') return;
  if (url.includes('firebasedatabase.app') || url.includes('workers.dev') || url.includes('googleapis.com')) {
    return;
  }
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});

self.addEventListener('push', (event) => {
  const show = async () => {
    let title = 'StrangerLink';
    let body = 'You have a new message waiting!';
    try {
      const metaCache = await caches.open('sl-meta');
      const uidRes = await metaCache.match('/__my_uid__');
      const myUid = uidRes ? await uidRes.text() : '';
      if (myUid) {
        const res = await fetch(`${DB_URL}/rooms/__inbox__/${encodeURIComponent(myUid)}.json`);
        const inbox = await res.json();
        if (inbox && typeof inbox === 'object') {
          const items = Object.values(inbox).sort((a, b) => (b.ts || 0) - (a.ts || 0));
          if (items[0] && items[0].text) {
            body = items[0].text;
          }
        }
      }
    } catch (_) {}
    return self.registration.showNotification(title, {
      body,
      icon: './icon.svg',
      badge: './icon.svg',
      tag: 'sl-bg-push',
      renotify: true,
      silent: false,
      vibrate: [200, 100, 200],
      actions: [{ action: 'open', title: 'Open Chat' }]
    });
  };
  event.waitUntil(show());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./');
    })
  );
});
