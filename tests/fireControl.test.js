import { describe, it, expect } from 'vitest';
import { Game } from '../src/core/game.js';
import { HexGrid } from '../src/core/hexGrid.js';
import { UNIT_STATS } from '../src/core/constants.js';

function battle() {
    const g = new Game(new HexGrid(19, 30, 'pangaea', 2, 42));
    g.start(2, 'TEST', { mode: 'conquest' }, { humanFactionId: 0 });
    for (const t of g.grid.tiles.values()) {
        t.structure = null;
        t.owner = 1;
        t.contested = false;
        t.buildable = true;
    }
    g.players[0].fogVisible.clear();
    g.players[0].gold = 50000;
    g.players[0].missiles = 100;
    const unit = (q, r, type, owner = 1, level = 0) => {
        const t = g.grid.getTile(q, r),
            stats = UNIT_STATS[type].levels[level];
        Object.assign(t, {
            owner,
            hp: stats.hp,
            maxHp: stats.hp,
            structure: { type, level, stats, charge: 0 },
            lastAction: -100000,
        });
        g.players[0].fogVisible.add(q + ',' + r);
        g._markStructuresDirty();
        return t;
    };
    return { g, unit };
}
describe('automatic fire', () => {
    it('uses distance, remaining HP, lower health fraction and then axial coordinates in that order', () => {
        const { g, unit } = battle(),
            a = unit(0, 0, 'RL'),
            b = unit(3, 0, 'RC', 2),
            c = unit(0, 3, 'G', 2),
            d = unit(4, 0, 'ICBM', 2);
        c.hp = 50;
        expect(g.autoTarget(a, 7)).toBe(b);
        c.hp = 70;
        expect(g.autoTarget(a, 7)).toBe(c);
        c.maxHp = 70;
        expect(g.autoTarget(a, 7)).toBe(c);
        g.players[0].fogVisible.delete('0,3');
        expect(g.autoTarget(a, 7)).toBe(b);
        expect(d.hp).toBe(800);
    });
    it('reserves damage across 50 launchers, saves stock, reopens on interception and honors explicit orders', () => {
        const { g, unit } = battle(),
            a = unit(0, 0, 'RL'),
            b = unit(2, 0, 'RC', 2),
            c = unit(3, 0, 'RC', 2);
        const guns = [a];
        for (let q = -3; q <= 3; q++)
            for (let r = -3; r <= 3; r++) if (!g.grid.getTile(q, r).structure) guns.push(unit(q, r, 'RL', 1, 2));
        guns.push(unit(4, -2, 'RL', 1, 2), unit(4, -3, 'RL', 1, 2), unit(4, -1, 'RL', 1, 2));
        expect(guns).toHaveLength(50);
        b.hp = c.hp = 10;
        for (const gun of guns) g.fireRocket(gun);
        expect(g.projectiles.map((p) => p.targetQR.q).sort()).toEqual([2, 3]);
        expect(g.players[0].missiles).toBe(97);
        g.projectiles.shift();
        expect(g.fireRocket(a)).toBe(true);
        expect(g.fireRocket(a)).toBe(false);
        expect(g.setAssignedTarget(a, c)).toBe(true);
        expect(g.fireRocket(a)).toBe(true);
        expect(g.projectiles.at(-1).targetQR.q).toBe(3);
    });
    it('bounds simultaneous arrivals even on a very tough target', () => {
        const { g, unit } = battle(),
            a = unit(0, 0, 'RL');
        unit(2, 0, 'G', 2, 2);
        for (let i = 0; i < 50; i++) g.fireRocket(a);
        expect(g.projectiles).toHaveLength(8);
    });
    it('keeps drones ready when nothing is in sight', () => {
        const { g, unit } = battle();
        unit(0, 0, 'SU');
        g.updateStructures();
        unit(3, 0, 'RC', 2);
        g.updateStructures();
        expect(g.projectiles).toHaveLength(1);
    });
});
describe('point defense', () => {
    it('spends the last charge on the soonest arrival, then the heavier shot, regardless of insertion order', () => {
        for (const flip of [true, false]) {
            const { g, unit } = battle(),
                a = unit(0, 0, 'RL', 2),
                b = unit(2, 0, 'AAS'),
                c = unit(3, 0, 'RC');
            b.structure.charge = 1;
            const shots = [
                [b, 40],
                [b, 20],
                [c, 100],
            ];
            for (const [target, damage] of flip ? shots.reverse() : shots)
                g.spawnProjectile(a, target, { type: 'rocket', damage, speed: 3, interceptable: true });
            const heavy = g.projectiles.find((p) => p.damage > 30 && p.damage < 60);
            g.updateProjectiles();
            expect(g.projectiles).not.toContain(heavy);
            expect(g.projectiles).toHaveLength(2);
            expect(b.structure.charge).toBe(0);
        }
    });
    it('does not reroll electronic defense on every frame of a crossing', () => {
        const { g, unit } = battle(),
            a = unit(0, 0, 'RL', 2),
            b = unit(3, 0, 'TUR_DEF', 1, 2);
        unit(2, 0, 'G');
        g.spawnProjectile(a, b, { type: 'rocket', damage: 60, speed: 1, interceptable: true });
        for (let i = 0; i < 80; i++) g.updateProjectiles();
        expect(g.projectiles[0]?.targetQR).toEqual({ q: 3, r: 0 });
    });
});
describe('level three upgrades', () => {
    it('retains the Japanese garrison placement benefit on upgrade', () => {
        const { g, unit } = battle(),
            t = unit(0, 0, 'JPN_GND', 1, 1);
        expect(g.upgradeStructure(t)).toBe(true);
        expect(t.structure.stats.range).toBe(7);
        expect(t.maxHp).toBe(Math.floor(1.5 * UNIT_STATS.JPN_GND.levels[2].hp));
    });
    it('lets advanced recon expose hidden units out to four hexes', () => {
        const { g, unit } = battle(),
            t = unit(0, 0, 'RC', 1, 1),
            foe = unit(4, 0, 'VNM_DEF', 2, 2);
        g.recomputeFog();
        expect(g.isVisibleTo(foe, 1)).toBe(false);
        g.upgradeStructure(t);
        g.recomputeFog();
        expect(g.isVisibleTo(foe, 1)).toBe(true);
    });
    it('can finish upgrading a silo and hit the outer ring only at level three', () => {
        const { g, unit } = battle(),
            t = unit(0, 0, 'ICBM'),
            foe = unit(4, 0, 'G', 2, 2),
            edge = unit(6, 0, 'G', 2, 2);
        expect(g.upgradeStructure(t)).toBe(true);
        expect(g.upgradeStructure(t)).toBe(true);
        expect(g.fireIcbm(t)).toBe(true);
        g.impact(g.projectiles[0]);
        expect(foe.hp).toBeLessThan(foe.maxHp);
        expect(edge.hp).toBeLessThan(edge.maxHp);
        expect(edge.hp).toBeGreaterThan(edge.maxHp - 1500);
    });
});

describe('national tactics', () => {
    it('pairs HIMARS with a spotter from level one, without buffing a regular drone', () => {
        const { g, unit } = battle(),
            a = unit(0, 0, 'SU'),
            b = unit(0, 1, 'D');
        unit(2, 0, 'G', 2);
        g.fireDrone(a);
        g.fireDrone(b);
        const scout = unit(1, 0, 'RC');
        g.fireDrone(a);
        g.fireDrone(b);
        const shots = g.projectiles;
        expect(shots[2].damage).toBeCloseTo(shots[0].damage * 1.1);
        expect(shots[3].damage).toBe(shots[1].damage);
        scout.contested = true;
        g.fireDrone(a);
        expect(g.projectiles.at(-1).damage).toBe(shots[0].damage);
    });
    it('requires an active, owned partner to speed up an Italian frigate', () => {
        const { g, unit } = battle(),
            ship = unit(0, 0, 'ITA_NAV', 1, 2),
            escort = unit(1, 0, 'AF', 2);
        const base = g.effFor(ship);
        escort.owner = 1;
        expect(g.effFor(ship)).toBeCloseTo(base * 0.8);
        escort.contested = true;
        expect(g.effFor(ship)).toBe(base);
    });
    it('keeps only the largest cash bounty for overlapping exchanges', () => {
        const { g, unit } = battle(),
            a = unit(0, 0, 'RL'),
            b = unit(2, 0, 'RC', 2);
        unit(0, 1, 'USA_ECO');
        unit(1, 0, 'USA_ECO', 1, 2);
        g.spawnProjectile(a, b, { type: 'rocket', damage: 300, speed: 3 });
        const before = g.players[0].gold;
        g.impact(g.projectiles[0]);
        expect(g.players[0].gold - before).toBe(14);
    });
    it('charges only one salvo per magazine and reserves strategic defense for capable units', () => {
        const { g, unit } = battle(),
            a = unit(0, 0, 'ICBM', 2),
            b = unit(2, 0, 'JPN_DEF', 1, 2);
        b.structure.charge = 1;
        g.spawnProjectile(a, b, { type: 'icbm', damage: 300, speed: 3, interceptable: true });
        g.updateProjectiles();
        expect(b.structure.charge).toBe(1);
        const aa = unit(1, 0, 'AAS', 1, 2);
        aa.structure.charge = 1;
        g.updateProjectiles();
        expect(aa.structure.charge).toBe(0);
        expect(g.projectiles).toHaveLength(0);
    });
    it('does not let a magazine park accelerate its own missile factory', () => {
        const { g, unit } = battle(),
            a = unit(0, 0, 'MF');
        const base = g.effFor(a);
        unit(1, 0, 'CHN_DEF', 1, 2);
        expect(g.effFor(a)).toBe(base);
    });
    it('gives a fortified Swiss garrison a defensive niche next to a bunker', () => {
        const { g, unit } = battle(),
            a = unit(0, 0, 'RL', 2),
            b = unit(2, 0, 'SUI_GND', 1, 2);
        g._applyDamage({ owner: a.owner }, b, 100);
        const dmg = b.maxHp - b.hp;
        unit(2, 1, 'BUNK');
        g._applyDamage({ owner: a.owner }, b, 100);
        expect(b.maxHp - b.hp).toBeCloseTo(1.75 * dmg);
    });
});

it('treats a bot focus order as a preference once allied fire covers the target', () => {
    const { g, unit } = battle(),
        a = unit(0, 0, 'RL'),
        b = unit(2, 0, 'RC', 2),
        c = unit(3, 0, 'RC', 2);
    g.players[0].bot = true;
    b.hp = 3;
    expect(g.setAssignedTarget(a, b)).toBe(true);
    g.fireRocket(a);
    expect(g.resolveTarget(a, a.structure.stats)).toBe(c);
});
it('keeps the two air defense signatures defensive after upgrades and pays the PAC-3 bonus', () => {
    for (const id of [9, 13]) {
        const { g, unit } = battle(),
            t = g.grid.getTile(0, 0);
        const owner = g.players[0];
        owner.factionId = id;
        expect(g.buildStructure(t, 'SU', 1)).toBe(true);
        expect(g.upgradeStructure(t)).toBe(true);
        expect(g.upgradeStructure(t)).toBe(true);
        const enemy = unit(3, 0, 'RL', 2);
        expect(g.setAssignedTarget(t, enemy)).toBe(false);
        g.gameTime = 20000;
        enemy.lastAction = g.gameTime;
        g.updateStructures();
        expect(g.projectiles).toHaveLength(0);
        expect(t.structure.charge).toBe(1);
        const before = owner.gold;
        g.spawnProjectile(enemy, t, { type: 'rocket', damage: 50, speed: 3, interceptable: true });
        g.updateProjectiles();
        expect(t.structure.charge).toBe(0);
        expect(owner.gold - before).toBe(id === 9 ? 10 : 0);
    }
});
it('pays back a dedicated oil derrick within three minutes at full efficiency', () => {
    const { g, unit } = battle();
    const t = unit(0, 0, 'KSA_ECO');
    const start = g.players[0].gold;
    for (let i = 0; i < 180; i++) g.tick();
    expect(g.players[0].gold - start).toBeGreaterThanOrEqual(t.structure.stats.cost);
});
it('limits multi-hit healing to the best local repair crew', () => {
    const { g, unit } = battle(),
        t = unit(0, 0, 'G');
    unit(0, 1, 'JPN_ECO', 1, 2);
    unit(1, 0, 'JPN_ECO', 1, 2);
    t.hp = 100;
    t.lastDamageTime = g.gameTime;
    g.tick();
    expect(t.hp).toBe(114);
});
