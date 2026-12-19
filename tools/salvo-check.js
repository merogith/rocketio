// Fixed stress scene. It changes no match settings outside this Node process.
import { Game } from '../src/core/game.js';
import { HexGrid, Hex } from '../src/core/hexGrid.js';
import { GAME_CONFIG } from '../src/core/constants.js';
import assert from 'node:assert/strict';
const original = GAME_CONFIG.AUTO_INBOUND_LIMIT;
try {
    for (const cap of [4, 8, 12]) {
        GAME_CONFIG.AUTO_INBOUND_LIMIT = cap;
        for (const hp of [90, 2457]) {
            const g = new Game(new HexGrid(19, 30, 'pangaea', 2, 1));
            g.start(2, 'Test', { mode: 'conquest' });
            const a = g.grid.getTile(0, 0),
                b = g.grid.getTile(1, 0);
            const free = [...g.grid.tiles.values()].filter(
                (t) =>
                    t !== a &&
                    t !== b &&
                    !t.structure &&
                    t.buildable &&
                    Hex.distance(t, a) <= 6 &&
                    Hex.distance(t, b) <= 6
            );
            const build = (t, type, id) => {
                t.owner = id;
                t.contested = false;
                assert.ok(g.buildStructure(t, type, id, 0, true));
                t.contested = false;
            };
            for (const t of [a, b]) {
                build(t, 'BUNK', 2);
                t.hp = t.maxHp = hp;
            }
            const sources = free.slice(0, 50);
            assert.equal(sources.length, 50);
            for (const t of sources) build(t, 'RL', 1);
            const p = g.players[0];
            p.missiles = 100;
            p.fogVisible = new Set(['0,0', '1,0']);
            const volley = () => {
                for (const t of sources) g.fireRocket(t);
            };
            volley();
            const launched = g.projectiles.length;
            const distribution = [a, b].map((t) => g._incomingFor(1).get(t)?.count);
            const expected = hp === 90 ? 2 : cap;
            assert.deepEqual(distribution, [expected, expected]);
            assert.equal(100 - p.missiles, launched);
            g.projectiles.shift();
            volley();
            assert.equal(g.projectiles.length, launched);
            assert.equal(100 - p.missiles, launched + 1);
            console.log(
                JSON.stringify({ cap, hp, distribution, held: 50 - launched, replacements: 1, ammo: 100 - p.missiles })
            );
        }
    }
} finally {
    GAME_CONFIG.AUTO_INBOUND_LIMIT = original;
}
