import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const folder = process.argv[2];
if (!folder) throw new Error('Provide the extracted offline package directory.');
const root = 'http://127.0.0.1:4178/';
const host = spawn('python3', ['-u', 'play.py'], {
    cwd: resolve(folder),
    env: { ...process.env, BROWSER: '/bin/true' },
    stdio: ['ignore', 'pipe', 'pipe'],
});
let browser;
try {
    const first = await Promise.race([once(host.stdout, 'data'), once(host, 'exit')]);
    assert.match(String(first[0]), /127\.0\.0\.1:4178/);
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    const errors = [];
    page.setDefaultTimeout(15000);
    page.on('pageerror', (err) => errors.push(err.message));
    await page.route('**/*', (route) => {
        if (route.request().url().startsWith(root)) return route.continue();
        errors.push(route.request().url());
        return route.abort();
    });
    await page.goto(root);
    await page.getByText('Available offline', { exact: true }).waitFor();
    await page.click('#quick-start-btn');
    await page.click('#campaign-briefing-begin');
    await page.locator('#campaign-quest-primary').waitFor();
    assert.match(await page.locator('#campaign-quest-primary').innerText(), /1\/2/);
    assert.deepEqual(errors, []);
    console.log('Extracted launcher reached playable Cold Spool on a fresh profile with external requests blocked.');
} finally {
    await browser?.close();
    if (host.exitCode === null) {
        host.kill();
        await once(host, 'exit');
    }
}
