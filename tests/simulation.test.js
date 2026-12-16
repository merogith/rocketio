import { describe, it, expect } from 'vitest';
import { UNIT_STATS, GAME_CONFIG } from '../src/core/constants.js';
import { Game } from '../src/core/game.js';
import { HexGrid, Hex } from '../src/core/hexGrid.js';
import { updateAI, computeSharedAssessment } from '../src/ai/ai.js';
import { FACTION_UNIT_STATS } from '../src/data/factionUnits.js';
import { FACTIONS, getPlayerMods } from '../src/data/factions.js';

function match(mode = 'conquest', n = 2, code = 'USA') {
    const g = new Game(new HexGrid(19, 30, 'pangaea', n, 42));
    g.start(n, 'TEST', { mode, param: null }, { humanFactionId: FACTIONS.findIndex((f) => f.code === code) });
    return g;
}
function owned(g, type, id = 1) {
    return [...g.grid.tiles.values()].find(
        (t) => t.owner === id && t.buildable && !t.contested && t.structure?.type === type
    );
}
function place(g, type, level = 0) {
    const t = owned(g, undefined);
    if (type.endsWith('_NAV')) t.buildable = false;
    expect(g.buildStructure(t, type, 1, level, true)).toBe(true);
    return t;
}
describe('fixed simulation steps', () => {
    it('runs identical bot decisions, travel and stock movement at multiple frame rates and speeds', () => {
        function play(fps, speed) {
            const g = match();
            g.speedMultiplier = speed;
            const a = owned(g, 'G'),
                b = owned(g, 'G', 2);
            g.spawnProjectile(a, b, { type: 'rocket', speed: 3, damage: 13, interceptable: false });
            const shot = g.projectiles[0];
            let arrival;
            const frames = (12 * fps) / speed;
            for (let i = 0; i <= frames; i++)
                g.update((i * 1000) / fps, (sim, time) => {
                    if (!sim.projectiles.includes(shot)) arrival ??= time;
                    updateAI(sim, time);
                });
            expect(g.stepIndex).toBe(720);
            expect(arrival).toBeGreaterThan(0);
            return {
                arrival,
                time: g.gameTime,
                events: g.combatLog,
                stock: g.players.map((p) => [p.missiles, p.gold, p.stats]),
                board: [...g.grid.tiles.values()]
                    .filter((t) => t.structure)
                    .map((t) => [t.q, t.r, t.owner, t.hp, t.structure.type, t.structure.level]),
            };
        }
        const base = play(60, 1);
        for (const [fps, speed] of [
            [30, 1],
            [120, 1],
            [60, 2],
            [30, 3],
        ])
            expect(play(fps, speed)).toEqual(base);
    }, 15000);
    it('discards hidden time with and without paused callbacks', () => {
        const g = match();
        g.update(0);
        g.update(100);
        expect(g.gameTime).toBe(100);
        for (const tick of [true, false]) {
            const before = g.gameTime;
            g.paused = true;
            if (tick) g.update(120100, updateAI);
            g.paused = false;
            g.update(120200);
            expect(g.gameTime).toBe(before);
            g.update(120300);
            expect(g.gameTime).toBe(before + 100);
        }
    });
    it('freezes the full result including the final clock and pending events', () => {
        const g = match('blitz');
        g.players[0].stats.structuresDestroyed = 25;
        g.update(0);
        g.update(2000, updateAI);
        expect(g.winner).toBe(1);
        expect(g.gameTime).toBe(1000);
        const snapshot = JSON.stringify(g.players);
        g.update(9000, updateAI);
        updateAI(g, 9000);
        expect(JSON.stringify(g.players)).toBe(snapshot);
        expect(g.gameTime).toBe(1000);
    });
    it('draws simultaneous finishes without awarding the first seat', () => {
        for (const mode of ['regime_change', 'domination', 'blitz']) {
            const g = match(mode);
            for (const p of g.players) {
                if (mode === 'regime_change') g.destroyStructure(owned(g, 'G', p.id));
                else if (mode === 'blitz') p.stats.structuresDestroyed = 25;
                else {
                    g.victoryConfig.param = 0.5;
                    p.landCount = g.grid.landTileCount / 2;
                }
            }
            g.checkVictory();
            expect(g.draw).toBe(true);
            expect(g.winner).toBeNull();
        }
    });
    it('teams rivals in Last Stand and requires a surviving government', () => {
        const g = match('last_stand', 3);
        expect(g.areAllied(2, 3)).toBe(true);
        expect(g.areAllied(1, 2)).toBe(false);
        expect(g.diplomacyEnabled).toBe(false);
        g.gameTime = 600000;
        g.checkVictory();
        expect(g.winner).toBe(1);
        const loss = match('last_stand', 3);
        loss.destroyStructure(owned(loss, 'G'));
        loss.gameTime = 600000;
        loss.checkVictory();
        expect(loss.defeated.has(1)).toBe(true);
        expect(loss.ended).toBe(true);
    });
});
describe('stock and income contracts', () => {
    it('pays fractional factory output for all 42 leader profiles over 100 cycles', () => {
        const g = match(),
            p = g.players[0],
            mf = owned(g, 'MF');
        for (const [i, faction] of FACTIONS.entries())
            for (const j of faction.leaders.keys()) {
                p.factionId = i;
                p.leaderIdx = j;
                p.missiles = 0;
                mf.structure.productionRemainder = 0;
                const rate = getPlayerMods(i, j).mfMult;
                for (let cycle = 1; cycle <= 100; cycle++) {
                    g.gameTime += 20000;
                    g.updateStructures();
                    expect(p.missiles).toBe(Math.round(rate * cycle + 1e-8));
                }
            }
    });
    it('preserves fractional credit through upgrades and includes adjacency in the HUD rate', () => {
        const g = match('conquest', 2, 'CHN'),
            mf = owned(g, 'MF');
        g.gameTime = 20000;
        g.updateStructures();
        const carry = mf.structure.productionRemainder;
        expect(carry).toBeGreaterThan(0);
        g.upgradeStructure(mf);
        expect(mf.structure.productionRemainder).toBe(carry);
        const neighbor = g.grid.getTilesInRadius(mf, 1).find((t) => t.owner === 1 && !t.structure && t.buildable);
        g.buildStructure(neighbor, 'MF', 1, 2, true);
        expect(g.factoryBatch(mf).average).toBeCloseTo(3 * 1.12 * 1.3);
        const rate = [mf, neighbor].reduce(
            (acc, t) => acc + (g.factoryBatch(t).average * 1000) / (t.structure.stats.produceInterval * g.effFor(t)),
            0
        );
        expect(computeSharedAssessment(g).missileProd.get(1)).toBeCloseTo(rate);
    });
    it('declares all 84 national cycle costs including support and internal stock', () => {
        let count = 0;
        for (const [id, unit] of Object.entries(FACTION_UNIT_STATS)) {
            if (!['nav', 'off'].includes(unit.category)) continue;
            for (const level of unit.levels) {
                count++;
                expect(level.missilesPerShot).toBe(['IRN_OFF', 'USA_OFF'].includes(id) ? 0 : 1);
            }
        }
        expect(count).toBe(84);
    });
    it('never overspends the final shared unit and never charges a failed action', () => {
        const g = match('conquest', 2, 'CHN'),
            p = g.players[0];
        const a = place(g, 'CHN_OFF'),
            b = place(g, 'CHN_NAV');
        g.gameTime = 100000;
        owned(g, 'MF').lastAction = g.gameTime;
        p.missiles = 1;
        g.resolveTarget = () => null;
        g.updateStructures();
        expect(p.missiles).toBe(1);
        g.resolveTarget = () => owned(g, 'G', 2);
        g.updateStructures();
        expect(p.missiles).toBe(0);
        expect([a, b].filter((t) => t.structure.lastFiredAt > 0)).toHaveLength(1);
        const count = g.projectiles.length;
        g.updateStructures();
        expect(g.projectiles.length).toBe(count);
        expect(computeSharedAssessment(g).missileCons.get(1)).toBeGreaterThan(0);
    });
    it('honors finite local stock at zero shared stock', () => {
        const g = match('conquest', 2, 'IRN'),
            t = place(g, 'IRN_OFF');
        g.players[0].missiles = 0;
        g.resolveTarget = () => owned(g, 'G', 2);
        for (let i = 0; i < t.structure.stats.preStock; i++) expect(g.fireFactionUnit(t)).toBe(true);
        expect(g.fireFactionUnit(t)).toBe(false);
        expect(g.players[0].missiles).toBe(0);
    });
    it('pays held funds on sale but never debits the wallet on destruction', () => {
        const g = match('conquest', 2, 'SUI'),
            p = g.players[0];
        for (const sell of [false, true]) {
            const t = place(g, 'SUI_ECO');
            g.tick();
            const held = t.structure._vaultStored,
                before = p.gold;
            expect(held).toBeGreaterThan(0);
            if (sell) {
                const refund = g.demolishStructure(t, 1);
                expect(p.gold).toBeCloseTo(before + held + refund);
            } else {
                g.destroyStructure(t, 2);
                expect(p.gold).toBe(before);
            }
        }
    });
    it('keeps only the best live flagship link through upgrades, sale and rebuild', () => {
        const g = match('conquest', 2, 'GBR'),
            mf = owned(g, 'MF'),
            base = mf.maxHp;
        g.players[0].gold = 10000;
        const a = place(g, 'GBR_ECO'),
            b = place(g, 'GBR_ECO');
        expect(mf.maxHp).toBe(126);
        g.upgradeStructure(a);
        expect(mf.maxHp).toBe(128);
        g.demolishStructure(a, 1);
        expect(mf.maxHp).toBe(126);
        g.destroyStructure(b, 2);
        expect(mf.maxHp).toBe(base);
        place(g, 'GBR_ECO');
        expect(mf.maxHp).toBe(126);
        expect(g.factoryBatch(mf).average).toBeCloseTo(1.04 * 1.15);
    });
    it('indexes the Belltower, repairs early forts and keeps finite charges spent across upgrades', () => {
        const italy = match('conquest', 2, 'ITA'),
            bell = place(italy, 'ITA_ECO');
        italy._ensureIndex();
        expect(italy._aasTiles).toContain(bell);
        const g = match('conquest', 2, 'IDN'),
            fort = place(g, 'IDN_DEF');
        fort.hp -= 10;
        g.tick();
        expect(fort.maxHp - fort.hp).toBe(9);
        const iran = match('conquest', 2, 'IRN'),
            reserve = place(iran, 'IRN_DEF');
        reserve.structure.charge -= 2;
        iran.upgradeStructure(reserve);
        iran.upgradeStructure(reserve);
        expect(reserve.structure.charge).toBe(6);
    });
});

describe('placement and refunds', () => {
    it('rechecks funds at purchase and refunds only net payments, including upgrades', () => {
        const g = match('conquest', 2, 'CHN'),
            p = g.players[0],
            starter = owned(g, 'MF');
        expect(g.demolishStructure(starter, 1)).toBe(0);
        const support = g.grid.getTilesInRadius(starter, 1).find((t) => t.owner === 1 && t.buildable && !t.structure);
        expect(g.buildStructure(support, 'CHN_ECO', 1, 0, true)).toBe(true);
        p.gold = 0;
        const quote = g.buildPreview(starter, 'MF', 1);
        expect(quote.ok).toBe(false);
        expect(quote.cost).toBeLessThan(UNIT_STATS.MF.levels[0].cost);
        expect(quote.rebate).toBeGreaterThan(0);
        expect(g.buildStructure(starter, 'MF', 1)).toBe(false);
        p.gold = quote.cost;
        expect(g.buildPreview(starter, 'MF', 1).ok).toBe(true);
        expect(g.buildStructure(starter, 'MF', 1)).toBe(true);
        expect(p.gold).toBe(quote.rebate);
        expect(g.buildPreview(starter, 'MF', 1).ok).toBe(false);
        p.gold = 5000;
        expect(g.upgradeStructure(starter)).toBe(true);
        const paid = quote.cost - quote.rebate + 5000 - p.gold,
            before = p.gold;
        const refund = Math.floor(paid * GAME_CONFIG.DEMOLISH_REFUND_MULT);
        expect(g.demolitionRefund(starter)).toBe(refund);
        expect(g.demolishStructure(starter, 1)).toBe(refund);
        expect(p.gold).toBe(before + refund);
        expect(g.demolishStructure(starter, 1)).toBe(false);
    });
    it('limits paid builds to the selected roster and honors coastal exceptions', () => {
        const g = match('conquest', 2, 'POL'),
            tile = owned(g, undefined);
        g.players[0].gold = 5000;
        const neighbor = g.grid.getTilesInRadius(tile, 1).find((t) => t !== tile && !t.structure);
        neighbor.buildable = false;
        expect(g.buildPreview(tile, 'POL_NAV', 1).ok).toBe(true);
        expect(g.buildPreview(tile, 'DDG', 1).ok).toBe(false);
        expect(g.buildStructure(tile, 'USA_ECO', 1)).toBe(false);
        expect(g.buildStructure(tile, 'POL_NAV', 1)).toBe(true);
        expect(g.buildStructure(owned(g, undefined, 2), 'MF', 1)).toBe(false);
    });
    it('applies the friendly land constraint to both preview and purchase', () => {
        const g = match('conquest', 2, 'SUI'),
            tile = owned(g, undefined);
        g.players[0].gold = 5000;
        for (const t of g.grid.getTilesInRadius(tile, 4)) t.buildable = false;
        expect(g.buildPreview(tile, 'SUI_NAV', 1).ok).toBe(false);
        expect(g.buildStructure(tile, 'SUI_NAV', 1)).toBe(false);
        const near = g.grid.getTilesInRadius(tile, 4).find((t) => Hex.distance(t, tile) === 4);
        near.buildable = true;
        near.owner = 1;
        expect(g.buildPreview(tile, 'SUI_NAV', 1).ok).toBe(true);
        expect(g.buildStructure(tile, 'SUI_NAV', 1)).toBe(true);
    });
});

describe('sight and area effects', () => {
    it('shares reveal, loss of contact and reacquisition between manual and automatic orders', () => {
        const g = match(),
            src = place(g, 'RL'),
            stats = src.structure.stats;
        const target = g.grid
            .getTilesInRadius(src, 3)
            .find(
                (t) =>
                    !t.structure &&
                    Hex.distance(src, t) === 3 &&
                    Hex.distance(t, owned(g, 'G')) > 2 &&
                    Hex.distance(t, owned(g, 'MF')) > 2
            );
        target.owner = 2;
        target.buildable = false;
        expect(g.buildStructure(target, 'JPN_NAV', 2, 0, true)).toBe(true);
        g.recomputeFog();
        expect(g.isVisibleTo(target, 1)).toBe(false);
        expect(g.setAssignedTarget(src, target)).toBe(false);
        expect(g._pickMultiTargets(src, stats, 3)).not.toContain(target);
        const observer = g.grid.getTilesInRadius(target, 1).find((t) => !t.structure);
        function reveal() {
            observer.owner = 1;
            observer.contested = false;
            observer.buildable = true;
            expect(g.buildStructure(observer, 'BUNK', 1, 0, true)).toBe(true);
            g.recomputeFog();
        }
        reveal();
        expect(g.autoTarget(src, stats.range)).toBe(target);
        expect(g.setAssignedTarget(src, target)).toBe(true);
        g.destroyStructure(observer);
        g.recomputeFog();
        expect(g.isExploredBy(target, 1)).toBe(true);
        expect(g.resolveTarget(src, stats)).not.toBe(target);
        reveal();
        expect(g._resolveTargetWithFlags(src, stats).fromManual).toBe(true);
        g.destroyStructure(target);
        g.recomputeFog();
        g.resolveTarget(src, stats);
        expect(src.structure.target).toBeNull();
    });
    it('uses the declared area, excludes friends and credits secondary damage once', () => {
        const g = match('last_stand', 3),
            center = owned(g, 'G');
        const ring = (d) =>
            g.grid.getTilesInRadius(center, d).filter((t) => Hex.distance(center, t) === d && !t.structure);
        const [near, ally, self] = ring(1),
            [far] = ring(2),
            [outside] = ring(3);
        for (const t of [near, ally, self, far, outside]) {
            t.buildable = true;
            t.contested = false;
            t.owner = t === ally ? 3 : t === self ? 2 : 1;
            expect(g.buildStructure(t, 'BUNK', t.owner, 0, true)).toBe(true);
        }
        far.structure.stats = { ...far.structure.stats, splashResist: 0.5 };
        const before = g.players[0].stats.damageTaken;
        g.impact({
            type: 'ground',
            owner: 2,
            targetQR: center,
            targetX: 0,
            targetY: 0,
            splash: true,
            splashRadius: 2,
            damage: 20,
        });
        expect(near.hp).toBeLessThan(near.maxHp);
        expect(far.maxHp - far.hp).toBeCloseTo((near.maxHp - near.hp) / 2);
        for (const t of [ally, self, outside]) expect(t.hp).toBe(t.maxHp);
        expect(g.players[1].stats.damageDealt).toBeCloseTo(g.players[0].stats.damageTaken - before);
    });
});
