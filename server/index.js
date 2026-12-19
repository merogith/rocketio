import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Rooms } from './rooms.js';
const root = fileURLToPath(new URL('../dist/', import.meta.url));
const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain',
};

export function roomServer() {
    const server = createServer(async (req, res) => {
        const path = req.url.split('?')[0];
        if (path === '/health') return res.writeHead(200).end('ok');
        const file = path === '/' ? 'index.html' : path.slice(1);
        if (
            !['GET', 'HEAD'].includes(req.method) ||
            !/^[a-zA-Z0-9._/-]+$/.test(file) ||
            file.includes('..') ||
            !types[extname(file)]
        )
            return res.writeHead(404).end();
        try {
            const bytes = await readFile(resolve(root, './' + file));
            res.writeHead(200, {
                'Content-Type': types[extname(file)],
                'X-Content-Type-Options': 'nosniff',
                'Cache-Control': 'no-cache',
            }).end(bytes);
        } catch {
            res.writeHead(404).end();
        }
    });
    const rooms = new Rooms(Number(process.env.MAX_ROOMS || 4));
    const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
    server.on('upgrade', (req, socket, head) => {
        const allowed = process.env.PUBLIC_ORIGIN;
        if (
            req.url !== '/room' ||
            sockets.clients.size >= 100 ||
            (allowed
                ? req.headers.origin !== allowed
                : !['https://' + req.headers.host, 'http://' + req.headers.host].includes(req.headers.origin))
        )
            return socket.destroy();
        sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req));
    });
    sockets.on('connection', (peer) => {
        let since = Date.now(),
            received = 0;
        peer.alive = true;
        peer.on('pong', () => (peer.alive = true));
        peer.on('close', () => rooms.disconnect(peer));
        peer.on('error', () => peer.terminate());
        peer.on('message', (bytes, binary) => {
            const now = Date.now();
            if (now - since >= 1000) {
                since = now;
                received = 0;
            }
            if (binary || ++received > 36) return peer.close(1008);
            let message;
            try {
                message = JSON.parse(bytes.toString());
            } catch {
                return peer.close(1007);
            }
            rooms.receive(peer, message, now);
        });
    });
    const timer = setInterval(() => rooms.tick(), 1000 / 30);
    const heartbeat = setInterval(() => {
        for (const peer of sockets.clients) {
            if (!peer.alive || peer.bufferedAmount > 1048576) {
                peer.terminate();
                continue;
            }
            peer.alive = false;
            peer.ping();
        }
    }, 10000);
    server.on('close', () => {
        clearInterval(timer);
        clearInterval(heartbeat);
        sockets.close();
    });
    return { server, rooms, sockets };
}
if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
    const host = process.env.HOST || '127.0.0.1';
    const port = Number(process.env.PORT || 4179);
    roomServer().server.listen(port, host, () => console.log(`RocketIO rooms listening at http://${host}:${port}/`));
}
