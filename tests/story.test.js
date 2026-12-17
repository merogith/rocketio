import { describe, it, expect } from 'vitest';
import { HexGrid } from '../src/core/hexGrid.js';
import { getEffectiveMapRadius } from '../src/core/constants.js';
import { Game } from '../src/core/game.js';
import { getMissionById } from '../src/data/campaignData.js';
import { applyCampaignScenario } from '../src/data/campaignScenarios.js';
import { issue } from '../src/core/commands.js';
import { capture, restore } from '../src/data/checkpoint.js';

function fresh(id) {
    const mission = getMissionById(id);
    const { playerCount, mapStyle, mapSize, seed } = mission;
    const grid = new HexGrid(getEffectiveMapRadius(mapSize, playerCount), 30, mapStyle, playerCount, seed);
    const g = new Game(grid);
    g.diplomacyEnabled = false;
    g.start(playerCount, 'ECLIPSE', { mode: mission.victoryMode, param: null }, { training: true });
    g.campaign = { missionId: id, mission, freezeEnemyAi: true };
    applyCampaignScenario(g, grid, id);
    return g;
}

// Numbers are absolute seconds. Every build and upgrade goes through the same order as the UI.
function play(g, steps) {
    g.paused = false;
    g.update(g.gameTime);
    for (const step of steps) {
        if (typeof step === 'number') {
            for (let i = g.gameTime / 1000; i < step && !g.ended; i++) g.update((i + 1) * 1000);
        } else if (typeof step === 'string') expect(issue(g, 'petition', null, step)).toBe(true);
        else {
            const [type, q, r] = step,
                t = g.grid.getTile(q, r);
            const action = ['upgrade', 'demolish'].includes(type) ? type : 'build';
            expect(issue(g, action, t, action === 'build' ? type : null), step.join(' ')).not.toBe(false);
        }
    }
    return g;
}
const north = [
        ['B', -5, -7],
        ['B', -5, -10],
    ],
    south = [
        ['B', -10, 11],
        ['B', -10, 14],
    ],
    east = [
        ['B', 1, 2],
        ['B', 4, 2],
    ];
const routes = [
    [4, 'raise output', [...[-6, -5, -4, -3, -2, -1].map((q) => ['MF', q, 2]), 135]],
    [4, 'reduce demand', [['B', -9, 6], ['B', -4, 1], ['B', -6, -4], ['MF', -5, 2], 135]],
    [5, 'scout from the east and north', [['RC', 1, 2], ['RC', -5, -7], 21]],
    [5, 'expand south', [['B', 1, 2], ['B', -10, 11], 21]],
    [6, 'extend by land', [['B', 8, 1], ['B', 10, 1], ['B', -9, 10], ['B', -12, 10], 90]],
    [6, 'link the Halls with Ports', [['PT', 7, 1], ['upgrade', 7, 1], ['PT', -7, 8], 18, ['upgrade', -7, 8], 90]],
    [7, 'overlap in the west', [['B', 0, -1], ['B', -5, 4], ['B', -5, 5], 150]],
    [7, 'retake the east', [['B', 0, -1], ['B', 7, 0], ['B', 8, -1], ['B', 9, -2], 170]],
    [8, 'use chains', [...north, ...south, ...east, 2]],
    [8, 'upgrade the hub', [['B', 1, 2], ['upgrade', 1, 2], ...north, ...south, 2]],
    [9, 'cover both shores', [['B', 8, 1], ['B', 11, -1], ['B', -9, 10], ['B', -12, 10], 600]],
    [
        9,
        'adapt after confirmation',
        [['RC', -9, 10], 183, ['PT', -7, 8], ['upgrade', -7, 8], 333, ['PT', 7, 1], ['upgrade', 7, 1], 600],
    ],
    [10, 'accord', [...east, 1, ...north, 2, 'accord', 10, ...south, 75]],
    [
        10,
        'mandate',
        [
            ...east,
            1,
            ...north,
            2,
            'mandate',
            15,
            ...south,
            38,
            ['G', 3, 4],
            65,
            ['G', -3, -9],
            98,
            ['upgrade', 3, 4],
            ['upgrade', 3, 4],
            160,
        ],
    ],
];
describe('The missing register', () => {
    it.each(routes)(
        'chapter %i · %s',
        (id, name, steps) => {
            const g = play(fresh(id), steps);
            expect(g.winner, g.campaign.objective.progress()).toBe(1);
            if (id === 10) expect(g.campaign.objective.ending).toContain(name === 'accord' ? 'Ferry 6' : 'pen');
        },
        30000
    );
    it.each([4, 5, 6, 7, 8, 9, 10])('chapter %i blocks invalid input and requires the original home', (id) => {
        const g = fresh(id);
        expect(issue(g, 'petition', null, 'accord')).toBe(false);
        expect(issue(g, 'build', null, 'B')).toBe(false);
        expect(g.campaign.orders).toEqual([]);
        const { q, r } = g.grid.starts[0];
        play(g, [['demolish', q, r], 1]);
        expect(g.defeated.has(1)).toBe(true);
        expect(fresh(id).ended).toBe(false);
    });
    it('resets the live timer on a lost sighting even if the image is remembered', () => {
        const g = play(fresh(5), [['RC', 1, 2], ['RC', -5, -7], 20, ['demolish', 1, 2], 21]);
        expect(g.ended).toBe(false);
        expect(g.campaign.objective.reset).toContain('out of sight');
        play(g, [['RC', 1, 2], 42]);
        expect(g.winner).toBe(1);
    });
    it('charges only accepted costs, returns the sale value and rewinds the last order', () => {
        const g = play(fresh(8), [['G', 1, 2], 5]);
        const o = g.campaign.objective;
        expect(o.budget).toBe(1475);
        expect(issue(g, 'upgrade', g.grid.getTile(1, 2))).toBe(false);
        expect(g.buildPreview(g.grid.getTile(0, 2), 'G', 1).reason).toMatch(/allowance/);
        const refund = issue(g, 'demolish', g.grid.getTile(1, 2));
        expect(o.budget).toBe(1475 + refund);
        const retry = fresh(8);
        expect(restore(retry, capture(g, true))).toBe(true);
        expect(retry.campaign.objective.budget).toBe(1475);
        expect(retry.grid.getTile(1, 2).structure.type).toBe('G');
    });
    it('restores a pre-choice checkpoint and locks either outcome after confirmation', () => {
        const g = play(fresh(10), [...east, 1, ...north, 2]);
        const snapshot = JSON.parse(JSON.stringify(capture(g)));
        expect(issue(g, 'petition', null, 'accord')).toBe(true);
        expect(issue(g, 'petition', null, 'mandate')).toBe(false);
        const retry = fresh(10);
        expect(restore(retry, snapshot)).toBe(true);
        expect(retry.players[0].gold).toEqual(g.players[0].gold);
        expect(issue(retry, 'petition', null, 'mandate')).toBe(true);
        expect(restore(fresh(6), snapshot)).toBe(false);
        expect(restore(fresh(10), { ...snapshot, step: -1 })).toBe(false);
    });
    it.each([
        [4, 90],
        [5, 480],
        [6, 480],
        [7, 540],
        [8, 600],
        [9, 225],
        [10, 180],
    ])(
        'chapter %i cannot win by waiting',
        (id, deadline) => {
            const g = play(fresh(id), [deadline]);
            expect(g.defeated.has(1)).toBe(true);
            expect(g.winner).toBeNull();
        },
        30000
    );
});
