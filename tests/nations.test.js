import { describe, it, expect } from 'vitest';
import { Game } from '../src/core/game.js';
import { HexGrid } from '../src/core/hexGrid.js';
import { FACTIONS } from '../src/data/factions.js';
import { OPENINGS } from '../src/data/openings.js';
import { UNIT_STATS } from '../src/core/constants.js';
import { issue } from '../src/core/commands.js';
import { updateAI } from '../src/ai/ai.js';
function match(factionId = 0, leaderIdx = 0, opening = 0) {
    const game = new Game(new HexGrid(19, 30, 'inland_sea', 2, 3));
    game.start(
        2,
        'TEST',
        { mode: 'conquest' },
        {
            humanFactionId: factionId,
            humanLeaderIdx: leaderIdx,
            seats: [null, { factionId, leaderIdx, opening, bot: true }],
        }
    );
    return game;
}
const free = (g) =>
    [...g.grid.tiles.values()].filter((t) => t.owner === 1 && t.buildable && !t.contested && !t.structure);
describe('national identity', () => {
    it('runs both national bot openings in each of the 14 rosters', () => {
        for (const [id, faction] of FACTIONS.entries()) {
            const plans = OPENINGS[faction.code];
            expect(plans[0]).not.toBe(plans[1]);
            for (const opening of [0, 1]) {
                const g = match(id, 1, opening);
                updateAI(g, 0);
                expect(
                    [...g.grid.tiles.values()].some(
                        (t) => t.owner === 2 && t.structure?.type === faction.code + '_' + plans[opening]
                    ),
                    faction.code
                ).toBe(true);
            }
        }
    }, 15000);
    it('grants public works funding once on two paid projects and only for the selected leader', () => {
        for (const leader of [0, 1, 2]) {
            const g = match(0, leader),
                p = g.players[0];
            p.gold = 5000;
            const earned = p.stats.goldEarned;
            for (const type of ['TH', 'MF', 'TH', 'MF']) expect(issue(g, 'build', free(g)[0], type)).toBe(true);
            expect(p.stats.goldEarned - earned).toBeCloseTo(leader === 0 ? 80 : 0);
        }
    });
    it('links only one launcher and restores original stats after removal', () => {
        const g = match(),
            [hub, a, b] = free(g);
        for (const t of [a, b]) expect(issue(g, 'build', t, 'RL')).toBe(true);
        expect(issue(g, 'build', hub, 'USA_OFF')).toBe(true);
        const links = [a, b].filter((t) => !!t.structure.link);
        expect(links).toHaveLength(1);
        const linked = links[0];
        expect(linked.structure.stats.damage).toBeCloseTo(UNIT_STATS.RL.levels[0].damage * 1.1);
        expect(linked.structure.stats.range).toBeGreaterThan(UNIT_STATS.RL.levels[0].range);
        issue(g, 'demolish', hub);
        expect(linked.structure.stats).toBe(UNIT_STATS.RL.levels[0]);
    });
    it('caps growth, keeps damage and applies the patrol recovery only at its final tier', () => {
        const g = match(6),
            t = free(g)[0];
        expect(g.buildStructure(t, 'FIN_DEF', 1)).toBe(true);
        const hp = t.hp;
        g.gameTime = 1200000;
        g.tick();
        expect(t.maxHp).toBe(Math.floor(1.3 * hp));
        t.hp -= 10;
        t.lastDamageTime = g.gameTime;
        g.tick();
        expect(t.hp).toBe(t.maxHp - 10);
        const h = match(8),
            water = [...h.grid.tiles.values()].find((x) => !x.buildable && h.buildPreview(x, 'SUI_NAV', 1).ok);
        expect(h.buildStructure(water, 'SUI_NAV', 1, 2)).toBe(true);
        water.hp -= 10;
        h.gameTime = 30000;
        h.tick();
        expect(water.hp).toBeGreaterThan(water.maxHp - 10 + 0.8);
    });
});
it('saves for the alternate national role during ordinary bot play', () => {
    for (const [id, opening] of [
        [0, 0],
        [6, 1],
        [9, 0],
    ]) {
        const g = match(id, 0, opening);
        for (let sec = 0; sec <= 36; sec++) g.update(sec * 1000, updateAI);
        expect(g.players[1].nationalCount, FACTIONS[id].code).toBeGreaterThanOrEqual(2);
    }
}, 20000);
it('applies the friendly port bonus to national and shared navy', () => {
    const g = match(0);
    const port = free(g).find((t) => g.isCoastalLand(t));
    expect(g.buildStructure(port, 'PT', 1, 2, true)).toBe(true);
    for (const type of ['CV', 'USA_NAV']) {
        const site = [...g.grid.getTilesInRadius(port, 3)].find((t) => g.buildPreview(t, type, 1, 0, true).ok);
        expect(g.buildStructure(site, type, 1, 0, true)).toBe(true);
        g.recomputeSupply();
        const boosted = g.effFor(site);
        const owner = port.owner;
        port.owner = 2;
        expect(g.effFor(site)).toBeGreaterThan(boosted);
        port.owner = owner;
    }
});
