// ECU-Perfect installed as an app on a computer (PWA): this service worker only makes the portal installable.
// It caches nothing and does not touch requests - pages and data always come from the server.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
