const version = "08e96df1bc9332195e41";
const manifest = {"assets/crew.webp":"sha256-1PQCE+x+LzggCZ5AHAaQbTcABYGjnQxxrbhHM0BiN/8=","assets/crossing.webp":"sha256-mHhG1GbO4J0zGfFaJazLJXpbdMqL4EMgyX0NtMtu0OM=","assets/jetbrains-mono-latin-400-normal-6-qcROiO.woff":"sha256-ZYue4HsCSc+RCo1vPYEtRsliuugdc3mgNVsds1xhWG8=","assets/jetbrains-mono-latin-400-normal-V6pRDFza.woff2":"sha256-FEJbqcaVdjwVR/SKIGt6pgNQozriPeCfBAeHfz/Nies=","assets/jetbrains-mono-latin-500-normal-BWZEU5yA.woff2":"sha256-yxgv7u1NeY/2lh08efcCYnlEj8oGdkOKrssh8/w5VTo=","assets/jetbrains-mono-latin-500-normal-CJOVTJB7.woff":"sha256-onDdC/E9kQU7iZm3wSD/rbWWgM/WP+Gms4ihO/KAn+E=","assets/jetbrains-mono-latin-700-normal-BYuf6tUa.woff2":"sha256-0NToGICPKgujmysJ0ZiTZvY0lOKV8APH70NmlzeFB+g=","assets/jetbrains-mono-latin-700-normal-D3wTyLJW.woff":"sha256-XnMZ8lpe+J0sAcMjAp7wvt760gQQjmAUVf9viuEso/8=","assets/jetbrains-mono-license.txt":"sha256-QDWBtp2sXP9AeSBeAca0Z+Vq9EnsvXJHaT3bG6r6AFs=","assets/leaders1.webp":"sha256-oKu6OyUO4ktt6vjsQnSV1TeQZR8Z4bmA36Q1To1gMLs=","assets/leaders2.webp":"sha256-m5m5KUrAHzGbxShosJq5KcVRSEBDpGJe8i/XOO2Bm00=","assets/leaders3.webp":"sha256-nlKKge0icWG0/J8ah7J2fdUzZaKQNBVl/oKMPW9oYxI=","assets/main-B5-YDzcG.css":"sha256-71DYuTn1in0x0iykw1nHdY3q+iHbkgyEmoXM8FBQFEU=","assets/main-Bas628c6.js":"sha256-hUWR9Xvvl97qyHulHaXtvJPC4Tz5XcE23oxSSyalIrA=","assets/orbitron-latin-700-normal-4jsRXGGJ.woff2":"sha256-7mrMWtU0kBj5ynH6uBGBRBYOEQg4kxh0FQoaw/l9s40=","assets/orbitron-latin-700-normal-DmYOh-W9.woff":"sha256-8Bz1z0MebZ3RDbcpG8IoTrEjmE50eFoF704DSu6CxVg=","assets/orbitron-license.txt":"sha256-B1sBN7ehm+UhAxRCABR4NC66/Bkj8BCSuNxRr8Q0EEE=","assets/placeholders/leader.svg":"sha256-QWphavy7IDHjUHhCcFPNhc90WOcLNyT41i3a2JomZis=","assets/rajdhani-latin-400-normal-C6_q4usG.woff":"sha256-RS/PsoO4OSV34EhF8SxsawbWfyVvstobhXtj3LzHjdQ=","assets/rajdhani-latin-400-normal-CurJOxDW.woff2":"sha256-dZqQAOR7AoeZ16TKYCY0p6x630FXdd8HCjNdGNm2bzg=","assets/rajdhani-latin-500-normal-ByNUCHrt.woff2":"sha256-I6/bm1uJuHj6sE2AzDC/QbtPP36L6I5fFqfMdnHNstw=","assets/rajdhani-latin-500-normal-DfvNI-Td.woff":"sha256-dMME7v6bOddtY01HnyCnMy793RIPt2q5K77+nrRyhiU=","assets/rajdhani-latin-600-normal-CXCVEoA9.woff2":"sha256-QzpwB+R0egKnkBZ6bvomJYVfATlwukm5tzml09uLJgE=","assets/rajdhani-latin-600-normal-Dx02qI2_.woff":"sha256-nZ2QA1iBmipxAIWlYw2QJKE56lfpMWSZ1tnrMoFnTzo=","assets/rajdhani-latin-700-normal-BPDUZo87.woff2":"sha256-W35Kb5cWPCY2ck1N6QME/IlWU9z+ZMZ6eiLyYzHKXF8=","assets/rajdhani-latin-700-normal-e0Uj8ZlN.woff":"sha256-5OUnIFGjiClD+jvfXNqOyowYU6xmwVcuuQ/ahgjZvTE=","assets/rajdhani-license.txt":"sha256-B44yfrAFJSFM3Ol4DP3xVhQfE38aCVvsl5j0cHA9fS0=","assets/rocketio.svg":"sha256-QF67vDG9ASk7l18Ot/GIoDeDPjzfuOl24798Em1+aEM=","assets/signal.svg":"sha256-Gv7Yd881X8H83Biq5XWFjk6qeRHoezWtBBcbfOOrj4M=","assets/watch.webp":"sha256-GM6U1L682hud1xSMDckHmCPEhozC9pivIGag3amnPt0=","index.html":"sha256-6IYymrkoE+6+g909kddpYWd2J3NK33q47Bxl9aR0Rf8="};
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
