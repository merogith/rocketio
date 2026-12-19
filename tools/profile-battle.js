// Run with CHROMIUM_PATH set. Same seeded board and commands for each quality setting.
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'no-preference' });
    await page.goto(server.resolvedUrls.local[0]);
    const modes = process.argv.slice(2);
    let reference;
    for (const mode of modes.length ? modes : ['auto', 'minimal', 'full']) {
        const result = await page.evaluate(async (mode) => {
            const { Game } = await import('/src/core/game.js');
            const { HexGrid, Camera } = await import('/src/core/hexGrid.js');
            const { Renderer } = await import('/src/render/renderer.js');
            const g = new Game(new HexGrid(24, 30, 'pangaea', 2, 19));
            g.start(2, 'Test', { mode: 'conquest' });
            const grid = g.grid;
            const land = [...grid.tiles.values()]
                .filter((t) => t.buildable && !t.structure)
                .sort((a, b) => a.q * a.q + a.r * a.r - b.q * b.q - b.r * b.r)
                .slice(0, 480);
            for (const [i, t] of land.entries()) {
                t.owner = t.q < 0 ? 1 : 2;
                t.contested = false;
                const type = ['RL', 'AAS', 'MF', 'B', 'RL', 'AB', 'D', 'BUNK'][i % 8];
                if (!g.buildStructure(t, type, t.owner, i % 3, true, true)) throw Error(type);
                t.structure.charge = type === 'AAS' ? 3 : 0;
                t.lastAction = -(i % 10) * 850;
            }
            for (const p of g.players) {
                p.fogVisible = new Set(grid.tiles.keys());
                p.fogExplored = new Set(grid.tiles.keys());
                p.missiles = 3000;
            }
            g._ensureIndex();
            const canvas = document.createElement('canvas'),
                mini = document.createElement('canvas');
            canvas.width = 1280;
            canvas.height = 720;
            mini.width = 210;
            mini.height = 150;
            document.body.replaceChildren(canvas, mini);
            const camera = new Camera();
            camera.scale = 0.36;
            const view = new Renderer(canvas, grid, camera);
            view.settings.effects = mode;
            view.render(g);
            const west = land.filter((t) => t.q <= -8),
                east = land.filter((t) => t.q >= 8);
            for (let i = 0; i < 320; i++) {
                const a = west[i % west.length],
                    b = east[(i * 7) % east.length];
                g.spawnProjectile(i % 3 ? a : b, i % 3 ? b : a, {
                    type: 'rocket',
                    damage: 33,
                    speed: 3.4,
                    interceptable: true,
                    trail: true,
                });
            }
            const n = g._structureTiles.length;
            const samples = { shots: [], buildings: [], draw: [], minimap: [], frames: [] };
            let last;
            for (let i = 0; i < 80; i++) {
                const now = await new Promise((resolve) => requestAnimationFrame(resolve));
                const a = performance.now();
                g.gameTime = ((i + 1) * 1000) / 60;
                g.updateProjectiles();
                const b = performance.now();
                g.updateStructures();
                g.updateParticles();
                g.pruneEvents();
                const c = performance.now();
                view.render(g);
                const d = performance.now();
                view.renderMinimap(mini, g);
                const e = performance.now();
                if (i >= 10) {
                    samples.shots.push(b - a);
                    samples.buildings.push(c - b);
                    samples.draw.push(d - c);
                    samples.minimap.push(e - d);
                    samples.frames.push(now - last);
                }
                last = now;
            }
            const ms = {};
            for (const [key, vals] of Object.entries(samples)) {
                vals.sort((a, b) => a - b);
                ms[key] = [vals.reduce((s, v) => s + v, 0) / vals.length, vals[Math.floor(vals.length * 0.95)]].map(
                    (x) => +x.toFixed(2)
                );
            }
            return {
                mode,
                structures: n,
                startingShots: 320,
                msMeanAndP95: ms,
                state: [
                    g.projectiles.length,
                    ...g.players.flatMap((p) => [p.missiles, p.stats.missilesIntercepted, p.stats.damageDealt]),
                    land.reduce((s, t) => s + t.hp, 0),
                ],
            };
        }, mode);
        console.log(JSON.stringify(result));
        assert.deepEqual(result.state, (reference ??= result.state));
    }
} finally {
    await browser.close();
    await server.close();
}
