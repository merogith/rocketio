import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { replay } from '../src/core/replay.js';
import { readFile } from 'node:fs/promises';

const profile = mkdtempSync(join(tmpdir(), 'rocketio-test-'));
const errors = [];
let context;
const server = await preview({ base: '/rocketio/', preview: { host: '127.0.0.1', port: 0 } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
const url = origin + '/rocketio/';

async function launch() {
    context = await chromium.launchPersistentContext(profile, {
        executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
        viewport: { width: 1280, height: 720 },
    });
    const page = context.pages()[0];
    page.setDefaultTimeout(15000);
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('request', (req) => {
        if (new URL(req.url()).origin !== origin) errors.push(req.url());
    });
    return page;
}

try {
    const install = await launch();
    await install.goto(url);
    const ready = install.getByText('Available offline', { exact: true });
    await ready.waitFor();
    const version = await ready.getAttribute('title');
    assert.match(version, /^Build [0-9a-f]{20}$/);
    // Simulate an existing two-operation save, then shut down both processes.
    await install.evaluate(() =>
        localStorage.setItem('rocketio_campaign_v1', JSON.stringify({ v: 1, beaten: [false, true, true] }))
    );
    await context.close();
    const closed = once(server.httpServer, 'close');
    server.httpServer.close();
    await closed;

    const page = await launch();
    await context.setOffline(true);
    await page.goto(url);
    await page.getByText('Available offline', { exact: true }).waitFor();
    assert.equal(await page.locator('#offline-status').getAttribute('title'), version);
    await page.click('#skirmish-btn');
    await page.keyboard.press('Escape');
    await page.locator('#title-screen').waitFor();
    await page.click('#campaign-btn');
    const [backup] = await Promise.all([page.waitForEvent('download'), page.click('#save-progress')]);
    await page.evaluate(() => localStorage.removeItem('rocketio_campaign_v1'));
    await page.setInputFiles('#progress-file', await backup.path());
    await page.getByText('Progress merged', { exact: false }).waitFor();
    await page.locator('.campaign-mission-item').nth(2).click();
    await page.click('#campaign-briefing-begin');
    assert.match(await page.locator('#campaign-quest-primary').innerText(), /FERRY 6/);

    // Older progress survives the full arc. Restore legal orders through the built
    // app, exercise undo, then verify the finale requires explicit confirmation.
    await page.evaluate(() => {
        localStorage.setItem('rocketio_campaign_v1', JSON.stringify({ v: 1, beaten: [false, ...Array(9).fill(true)] }));
        const orders = [
            [1, 2],
            [4, 2],
            [-5, -7],
            [-5, -10],
        ].map(([q, r]) => ({ step: 0, action: 'build', value: 'B', at: { q, r } }));
        localStorage.setItem(
            'rocketio.story.v1.8',
            JSON.stringify({ missionId: 8, step: 0, orders: orders.slice(0, 1) })
        );
        localStorage.setItem('rocketio.story.v1.10', JSON.stringify({ missionId: 10, step: 120, orders }));
    });
    for (const [index, name] of [
        'OVERMATCH',
        'DAGGER',
        'BREACH',
        'KEYSTONE',
        'EMPTY BELT',
        'BAIT',
        'LAST REGIME',
    ].entries()) {
        await page.reload();
        await page.click('#campaign-btn');
        if (index === 4 || index === 6) await page.getByText('Resume ' + name, { exact: false }).click();
        else
            await page
                .locator('.campaign-mission-item')
                .nth(index + 3)
                .click();
        await page.click('#campaign-briefing-begin');
        const status = page.locator('#campaign-quest-primary');
        await status.waitFor();
        assert.ok((await status.innerText()).length > 8);
        if (index === 4) {
            assert.match(await status.innerText(), /2575/);
            await page.click('#story-undo');
            await page.click('#campaign-briefing-begin');
            assert.match(await status.innerText(), /3000/);
        }
        if (index === 6) {
            await page.click('#story-accord');
            assert.match(await status.innerText(), /petition/i);
            await page.click('#story-confirm');
            assert.match(await status.innerText(), /Accord/i);
            assert.ok(await page.locator('#story-choices').isHidden());
        }
    }
    // Check an offline reload, a complete skirmish result and the exported orders.
    await page.reload();
    await page.click('#skirmish-btn');
    await page.click('#player-count-row [data-value="2"]');
    await page.click('#victory-mode-row [data-value="regime_change"]');
    await page.click('#play-btn');
    await page.locator('#loading-overlay').waitFor({ state: 'hidden' });
    await page.locator('#gameCanvas').click({ position: { x: 640, y: 360 } });
    await page.getByText('DEMOLISH (+$0)', { exact: true }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export-replay')]);
    const file = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(file.orders[0].action, 'demolish');
    assert.equal(replay(file, 120, 3).winner, 2);
    assert.deepEqual(errors, []);
    console.log(
        `${version} passed offline restart, migration, story, checkpoints, ending choice, skirmish and replay.`
    );
} finally {
    await context?.close();
    if (server.httpServer.listening) server.httpServer.close();
    rmSync(profile, { recursive: true, force: true });
}
