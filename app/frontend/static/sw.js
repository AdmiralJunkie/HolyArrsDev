// The installed app's service worker. Chrome only offers to install a site on
// its own when a service worker answers its page loads, so this one does, by
// asking the server as usual. Nothing is stored, and every other request
// (data, pictures, video) never passes through it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
	if (event.request.mode === 'navigate') event.respondWith(fetch(event.request));
});
