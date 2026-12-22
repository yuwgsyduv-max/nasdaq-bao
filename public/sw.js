// Self-cleaning Service Worker v2: purges stale v1 caches that trapped older index.html references
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.registration.unregister();
      const clientsList = await self.clients.matchAll({ type: 'window' });
      for (const client of clientsList) {
        if ('navigate' in client) {
          client.navigate(client.url).catch(() => {});
        }
      }
    })()
  );
});
