/* global manifest, version */
// Version and manifest are written by offline-build.js after Vite emits the files.
const scope = self.registration.scope;
const prefix = 'rocketio:' + scope + ':';
const cacheName = prefix + version;
const files = new Map(Object.entries(manifest).map(([file, integrity]) => [new URL(file, scope).href, integrity]));

self.addEventListener('install', (event) => {
    // addAll is atomic. Integrity checks also reject an HTML fallback served for a missing asset.
    const requests = Array.from(files, ([url, integrity]) => new Request(url, { integrity, cache: 'reload' }));
    event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(requests)));
    // Keep serving the last complete build until the player closes all game tabs.
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            for (const name of await caches.keys())
                if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
            await self.clients.claim();
        })()
    );
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    url.search = '';
    if (url.href === scope) url.pathname += 'index.html';
    const integrity = files.get(url.href);
    if (!integrity) return;
    event.respondWith(
        (async () => {
            const cache = await caches.open(cacheName);
            const hit = await cache.match(url.href);
            if (hit) return hit;
            const response = await fetch(url.href, { integrity });
            if (response.ok) await cache.put(url.href, response.clone());
            return response;
        })()
    );
});

self.addEventListener('message', (event) => {
    if (event.data !== 'offline-status' || !event.ports[0]) return;
    event.waitUntil(
        (async () => {
            const cache = await caches.open(cacheName);
            const urls = new Set((await cache.keys()).map((request) => request.url));
            event.ports[0].postMessage({ complete: [...files.keys()].every((url) => urls.has(url)), version });
        })()
    );
});
