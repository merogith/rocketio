// Isolate a single firing lane. Full supply, no healing or new purchases.
// Both sides are neutral training seats, with the same $1,350 attacking budget.
import { Game } from '../src/core/game.js';
import { HexGrid, Hex } from '../src/core/hexGrid.js';
import { UNIT_STATS } from '../src/core/constants.js';
import assert from 'node:assert/strict';
function trial(attack, range, ammo) {
    const g = new Game(new HexGrid(19, 30, 'pangaea', 2, 1));
    g.start(2, 'Test', { mode: 'conquest' }, { training: true });
    const cost = attack.reduce((n, k) => n + UNIT_STATS[k].levels[0].cost, 0);
    assert.ok(cost <= 1350);
    const target = g.grid.getTile(0, 0),
        battery = g.grid.getTile(1, 0);
    const place = (t, k, id) => {
        t.owner = id;
        t.contested = false;
        assert.ok(g.buildStructure(t, k, id, 0, true), k);
        return t;
    };
    place(target, 'BUNK', 2);
    place(battery, 'AAS', 2);
    const sites = [...g.grid.tiles.values()].filter(
        (t) => t.buildable && !t.structure && Hex.distance(t, target) === range && Hex.distance(t, battery) > range
    );
    assert.ok(sites.length >= attack.length);
    const guns = attack.map((k, i) => place(sites[i], k, 1));
    for (const t of g.grid.tiles.values()) t.contested = false;
    g._ensureIndex();
    battery.structure.charge = 4;
    g.players[0].fogVisible = new Set(['0,0', '1,0']);
    g.players[0].missiles = ammo;
    g.isInSupply = () => true;
    let first = null,
        used = 0,
        stopped = 0;
    const spawn = g.spawnProjectile.bind(g);
    g.spawnProjectile = (a, b, o) => {
        if (guns.includes(a)) used++;
        return spawn(a, b, o);
    };
    for (let i = 1; i <= 1800; i++) {
        g.gameTime = (i * 1000) / 60;
        g.updateProjectiles();
        g.updateStructures();
        if (first == null && target.hp < target.maxHp) first = Math.ceil(g.gameTime) / 1000;
        stopped = g.players[1].stats.missilesIntercepted;
        if (!target.structure) break;
    }
    const result = {
        attack: attack.join(' '),
        range,
        ammo,
        cost,
        first,
        used,
        stopped,
        damage: 1200 - Math.max(0, target.hp),
        stock: g.players[0].missiles,
    };
    console.log(JSON.stringify(result));
    return result;
}
for (const [range, ammo] of [
    [4, 30],
    [4, 2],
    [5, 30],
    [6, 30],
]) {
    const rockets = trial(Array(6).fill('RL'), range, ammo);
    const mix = trial(['D', 'D', 'D', 'D', 'RL', 'RL', 'RL'], range, ammo);
    const ground = trial(['B', 'B', 'B'], range, ammo);
    assert.equal(ground.stopped, 0);
    if (range === 4) assert.ok(ground.damage > 0);
    if (range === 6) {
        assert.equal(ground.damage, 0);
        assert.ok(rockets.damage > mix.damage);
    }
    if (ammo === 2) assert.ok(mix.damage > rockets.damage);
}
