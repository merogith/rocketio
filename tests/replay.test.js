import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game.js';
import { HexGrid } from '../src/core/hexGrid.js';
import { applyOrder, beginRecording, exportRecording, issue } from '../src/core/commands.js';
import { replay } from '../src/core/replay.js';
import { updateAI } from '../src/ai/ai.js';

function setup() {
    const game = new Game(new HexGrid(19, 30, 'pangaea', 2, 42));
    game.aiDifficulty = 'normal';
    game.start(2, 'Private Name', { mode: 'last_stand', param: 0.5 });
    beginRecording(game, 'pangaea');
    return game;
}
function state(g) {
    return {
        time: g.gameTime,
        winner: g.winner,
        seats: g.players.map((p) => [p.gold, p.missiles, p.stats, p.landCount]),
        tiles: [...g.grid.tiles.values()].map((t) => [
            t.q,
            t.r,
            t.owner,
            t.hp,
            t.structure?.type,
            t.structure?.level,
            t.structure?.target,
        ]),
        shots: g.projectiles.map((p) => [p.owner, p.targetQR, p.x, p.y]),
    };
}
describe('skirmish recordings', () => {
    it('replays a full result with paused, same-step and later orders at different display rates', () => {
        const g = setup();
        const site = [...g.grid.tiles.values()].find((t) => t.buildable && t.owner === 1 && !t.structure);
        g.paused = true;
        expect(issue(g, 'build', site, 'MF')).toBe(true);
        expect(issue(g, 'upgrade', site)).toBe(true);
        expect(issue(g, 'build', site, 'B')).toBe(false);
        g.paused = false;
        for (let t = 0; t <= 31000; t += 100) {
            g.update(t, updateAI);
            if (t === 5000) {
                expect(issue(g, 'demolish', site)).toBeGreaterThan(0);
                expect(issue(g, 'build', site, 'RL')).toBe(true);
            }
        }
        expect(g.winner).toBe(1);
        const file = JSON.stringify(exportRecording(g));
        expect(file).not.toContain('Private Name');
        const record = JSON.parse(file);
        expect(record.orders.map((o) => o.step)).toEqual([0, 0, 300, 300]);
        for (const [fps, speed] of [
            [30, 3],
            [60, 1],
            [120, 2],
        ])
            expect(state(replay(record, fps, speed))).toEqual(state(g));
        record.orders[0].value = 'POL_NAV';
        expect(() => replay(record)).toThrow(/rejected/);
    }, 20000);
    it('records an early finish and the exact rush price', () => {
        const g = setup();
        const site = [...g.grid.tiles.values()].find((t) => t.buildable && t.owner === 1 && !t.structure);
        expect(issue(g, 'build', site, 'RL')).toBe(true);
        g.update(0, updateAI);
        g.update(100, updateAI);
        expect(issue(g, 'rush', site)).toBeGreaterThan(0);
        expect(issue(g, 'surrender')).toBe(true);
        const result = replay(exportRecording(g));
        expect(result.defeated.has(1)).toBe(true);
        expect(state(result)).toEqual(state(g));
    });
    it('prevents cross-seat edits, invalid orders and writes after the result', () => {
        const g = setup();
        const foe = [...g.grid.tiles.values()].find((t) => t.owner === 2 && t.structure?.type === 'MF');
        const initial = state(g);
        for (const action of ['upgrade', 'demolish', 'target', 'clear', 'build', 'unknown'])
            expect(issue(g, action, foe, action === 'target' ? foe : 'MF')).toBe(false);
        expect(applyOrder(g, 4, { action: 'upgradeAll' })).toBe(false);
        expect(state(g)).toEqual(initial);
        g.draw = true;
        expect(issue(g, 'upgradeAll')).toBe(false);
        expect(g.recording.orders).toHaveLength(0);
    });
});
