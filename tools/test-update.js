import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';

// Serve two synthetic follow-up versions without modifying the production build.
const worker = readFileSync('dist/sw.js', 'utf8');
const version = worker.match(/const version = "([0-9a-f]+)"/)[1];
const files = JSON.parse(worker.split('\n')[1].slice('const manifest = '.length, -1));
const assets = new Map(Object.keys(files).map((name) => [name, readFileSync('dist/' + name)]));
const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
};
let stage = 'original';
const server = createServer((req, res) => {
    const name = req.url.slice(1).split('?')[0] || 'index.html';
    const bytes =
        name === 'sw.js'
            ? worker.replace(version, stage === 'original' ? version : stage.padEnd(20, '0'))
            : assets.get(name);
    if (!bytes) return res.writeHead(404).end();
    res.writeHead(200, {
        'Content-Type': types[extname(name)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
    });
    res.end(stage === 'bad' && name === 'index.html' ? 'incomplete build' : bytes);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port + '/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const tab = await ctx.newPage();
    tab.setDefaultTimeout(15000);
    await tab.goto(origin);
    await tab.getByText('Available offline', { exact: true }).waitFor();
    await tab.waitForFunction(() => navigator.serviceWorker.controller);
    const update = () =>
        tab.evaluate(async () => {
            const reg = await navigator.serviceWorker.ready;
            await reg.update();
            const w = reg.installing || reg.waiting;
            if (!w) return 'redundant';
            return new Promise((resolve) => {
                const check = () => {
                    if (['redundant', 'installed'].includes(w.state)) resolve(w.state);
                };
                w.addEventListener('statechange', check);
                check();
            });
        });
    stage = 'bad';
    assert.equal(await update(), 'redundant');
    await ctx.setOffline(true);
    await tab.reload();
    await tab.getByText('Available offline', { exact: true }).waitFor();
    assert.equal(await tab.locator('#offline-status').getAttribute('title'), 'Build ' + version);
    await ctx.setOffline(false);
    stage = 'cafe';
    assert.equal(await update(), 'installed');
    assert.equal(await tab.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting), true);
    await tab.click('#quick-start-btn');
    await tab.locator('#campaign-briefing-begin').waitFor();
    await tab.close();
    const next = await ctx.newPage();
    await next.goto(origin);
    await next.getByText('Available offline', { exact: true }).waitFor();
    await next.locator('[title="Build ' + stage.padEnd(20, '0') + '"]').waitFor();
    console.log('A corrupt update kept the old offline build. A valid update waited for the game tab to close.');
} finally {
    await browser.close();
    server.close();
}
