import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const { roomServer } = await import(pathToFileURL(resolve(process.argv[2] || '.', 'server/index.js')).href);

const { server, sockets } = roomServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
const errors = [];
async function player(name) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(35000);
    page.on('pageerror', (err) => {
        errors.push(err.message);
        console.error(err.message);
    });
    await page.goto(origin);
    await page.click('#rooms-toggle');
    await page.fill('#player-name', name);
    return page;
}
try {
    const a = await player('Amber'),
        b = await player('Teal');
    const mode = process.argv[3] || 'inland_sea';
    const ferry = mode === 'ferry_run';
    await a.selectOption('#duel-map', mode);
    await a.click('#create-duel');
    await a.locator('#invite-row').waitFor();
    const code = await a.locator('#invite-label').innerText();
    await b.fill('#invite', code);
    await b.click('#join-duel');
    for (const p of [a, b]) await p.click('#duel-ready');
    for (const p of [a, b]) await p.locator('#duel-economy').waitFor();
    if (ferry) {
        assert.match(await a.locator('#duel-goal').innerText(), /Crossing/);
        await a.locator('[data-unit="PT"]').click();
        await a.mouse.move(527, 221);
        await a.locator('#duel-info').filter({ hasText: 'North in reach' }).waitFor();
        await a.mouse.click(527, 221);
    } else {
        if (mode === 'short_blitz') assert.match(await a.locator('#duel-goal').innerText(), /15/);
        await a.locator('[data-unit="MF"]').click();
        await a.mouse.click(609, 360);
    }
    await a.getByText('Order accepted · 1', { exact: true }).waitFor();
    const seat = await a.locator('#duel-economy').innerText();
    assert.match(seat, /Seat 1/);
    await a.reload();
    await a.locator('#duel-economy').waitFor();
    assert.match(await a.locator('#duel-economy').innerText(), /Seat 1/);
    await b.click('#duel-surrender');
    await b.click('#duel-surrender');
    await a.locator('#duel-heading').filter({ hasText: 'Victory' }).waitFor();
    assert.equal(await b.locator('#duel-heading').innerText(), 'Defeat');
    for (const p of [a, b]) await p.click('#duel-ready');
    await a.locator('#duel-economy').waitFor();
    assert.match(await a.locator('#duel-economy').innerText(), /Seat 2/);
    if (mode === 'inland_sea') {
        await a.mouse.click(640, 360);
        await a.click('#duel-sell');
    } else {
        await a.click('#duel-surrender');
        await a.click('#duel-surrender');
    }
    await b.locator('#duel-panel').waitFor();
    assert.equal(await b.locator('#duel-heading').innerText(), 'Victory');
    assert.match(await b.locator('#duel-players').innerText(), /1 win.*1 win/);
    for (const p of [a, b]) await p.click('#duel-exit');
    assert.deepEqual(errors, []);
    console.log(
        'Two profiles passed invitation, readiness, construction, reload, surrender, seat swap and final result.'
    );
} finally {
    await browser.close();
    for (const ws of sockets.clients) ws.terminate();
    server.close();
}
