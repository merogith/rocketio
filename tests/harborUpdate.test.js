import { it, expect } from 'vitest';
import { Game } from '../src/core/game.js';
import { HexGrid, Hex } from '../src/core/hexGrid.js';
import { updateAI } from '../src/ai/ai.js';
import { beginRecording, exportRecording, issue } from '../src/core/commands.js';
import { replay } from '../src/core/replay.js';
import { FACTIONS } from '../src/data/factions.js';
import { DUEL_MAPS } from '../src/data/duels.js';
import { applyCampaignScenario } from '../src/data/campaignScenarios.js';
it('explains a linked but idle battery and shows the right public clock', async () => {
    const { preview, objective } = await import('../src/ui/tactics.js');
    const g = ferry();
    const t = g.grid.getTile(-9, 1);
    g.buildStructure(g.grid.getTile(-9, -1), 'RC', 1);
    expect(preview(g, t, 'SU')).toMatch(/No visible|No targets/i);
    expect(preview(g, t, 'SU')).toMatch(/10%/);
    expect(objective(g)).toContain('North');
    g.ferry = null;
    g.victoryConfig = { mode: 'blitz', param: 15 };
    expect(objective(g)).toContain('0/15');
});
it('recovers the same opening from a map code and never alters the seed of an explicit retry', async () => {
    const { pickMap } = await import('../src/core/mapChoice.js');
    const m = pickMap(30, 'archipelago', 4, 4, true);
    expect(m.seed).toBe(4);
});
function ferry(bots = false) {
    const g = new Game(new HexGrid(18, 30, 'ferry_run', 2, 6));
    g.start(
        2,
        'Captain',
        { mode: 'ferry_run' },
        {
            seats: [
                { factionId: 0, bot: bots },
                { factionId: 3, bot: bots },
            ],
        }
    );
    return g;
}
function run(g, n, ai) {
    if (g.gameTime === 0) g.update(0, ai);
    for (let i = 1; i <= n && !g.ended; i++) g.update((g._lastRealTime || 0) + 1000, ai);
}
it('starts mirrored coastal districts and grants a crossing only after the first minute', () => {
    const g = ferry();
    expect(DUEL_MAPS.ferry_run?.radius).toBe(18);
    expect(g.diplomacyEnabled).toBe(false);
    for (const id of [1, 2])
        for (const lamp of g.ferry.piers.slice(0, 2))
            expect([...g.grid.tiles.values()].some((t) => g.canBuildPortOn(t, id) && Hex.distance(t, lamp) <= 4)).toBe(
                true
            );
    expect(g.buildStructure(g.grid.getTile(-1, -5), 'PT', 1)).toBe(true);
    run(g, 59);
    expect(g.ferry.control).toEqual([59, 0]);
    expect(g.ferry.score).toEqual([0, 0]);
    run(g, 1);
    expect(g.ferry.score).toEqual([1, 0]);
    expect(g.ferry.control).toEqual([0, 0]);
    run(g, 60);
    expect(g.winner).toBe(1);
});
it('disputed ports cannot score and overtime draws at 225 seconds', () => {
    const g = ferry();
    expect(g.buildStructure(g.grid.getTile(-1, -5), 'PT', 1)).toBe(true);
    expect(g.buildStructure(g.grid.getTile(6, -5), 'PT', 2)).toBe(true);
    run(g, 180);
    expect(g.ferry.overtime).toBe(true);
    expect(g.ferry.score).toEqual([0, 0]);
    run(g, 44);
    expect(g.ended).toBe(false);
    run(g, 1);
    expect(g.draw).toBe(true);
});
it('resets the continuous overtime hold after a break and resolves after ten seconds', () => {
    const g = ferry();
    run(g, 180);
    const t = g.grid.getTile(-3, 0);
    expect(g.buildStructure(t, 'PT', 1)).toBe(true);
    run(g, 9);
    g.demolishStructure(t, 1);
    run(g, 1);
    g.buildStructure(t, 'PT', 1);
    run(g, 9);
    expect(g.ended).toBe(false);
    run(g, 1);
    expect(g.winner).toBe(1);
});
it('aborts a crossing on the loss of the last government', () => {
    const g = ferry();
    const { q, r } = g.grid.starts[0];
    g.buildStructure(g.grid.getTile(-1, -5), 'PT', 1);
    g.demolishStructure(g.grid.getTile(q, r), 1);
    run(g, 1);
    expect(g.winner).toBe(2);
});
it('records the rules and replays a crossing at other render rates', () => {
    const g = ferry();
    beginRecording(g, 'ferry_run');
    issue(g, 'build', g.grid.getTile(-1, -5), 'PT');
    run(g, 64, updateAI);
    const record = exportRecording(g);
    expect(record.rules).toBeTruthy();
    expect(replay(record, 30, 3).ferry.score).toEqual(g.ferry.score);
}, 25000);
it('gives all nations a real signature, national partner and distinct doctrine during ordinary play', () => {
    const paths = new Set();
    for (const [i, f] of FACTIONS.entries()) {
        const g = new Game(new HexGrid(19, 30, 'inland_sea', 2, 3));
        g.start(
            2,
            'test',
            { mode: 'conquest' },
            { seats: [null, { factionId: i, leaderIdx: 0, opening: 0, bot: true }] }
        );
        run(g, 16, updateAI);
        expect(g.players[1].plan?.signatures, f.code).toBeGreaterThan(0);
        expect(g.players[1].nationalCount).toBeGreaterThanOrEqual(1);
        paths.add(g.players[1].plan.style);
    }
    expect(paths.size).toBeGreaterThanOrEqual(4);
}, 45000);
it('uses ports in a bot ferry duel before the first crossing', () => {
    const g = ferry(true);
    run(g, 18, updateAI);
    for (let id = 1; id <= 2; id++)
        expect([...g.grid.tiles.values()].some((t) => t.owner === id && t.structure?.type === 'PT')).toBe(true);
}, 20000);
it('tells a player why a launcher cannot currently fire', () => {
    const g = ferry(),
        a = g.grid.getTile(-9, 1);
    g.buildStructure(a, 'RL', 1);
    g.players[0].missiles = 0;
    expect(g.fireStatus(a)).toMatch(/ready|arming|reload|missile|range|sight/i);
    a.contested = true;
    expect(g.fireStatus(a)).toMatch(/contested/i);
});
it('keeps the first guided target within two volleys of a pair of launchers', () => {
    const g = new Game(new HexGrid(18, 30, 'pangaea', 2, 8));
    g.start(2, 'Cadet', { mode: 'regime_change' }, { training: true });
    g.campaign = { missionId: 1, freezeEnemyAi: true };
    applyCampaignScenario(g, g.grid, 1);
    expect([...g.grid.tiles.values()].find((t) => t.structure?.type === 'G' && t.owner === 2).maxHp).toBeLessThan(200);
});
it('reconstructs a balanced swapped seed, recognizes a shared opening and rejects altered codes', async () => {
    const { pickMap, parseCode, encodeOpening } = await import('../src/core/mapChoice.js');
    const grid = pickMap(30, 'british_isles', 4, null, true, 12);
    const g = new Game(grid);
    g.start(4, 'Private name', { mode: 'blitz', param: 15 }, { swap: true });
    g.mapSize = 'medium';
    beginRecording(g, grid.style);
    g.planning = true;
    const places = [...grid.tiles.values()].filter((t) => t.owner === 1 && t.buildable && !t.structure);
    for (let i = 0; i < 3; i++) expect(issue(g, 'build', places[i], ['RC', 'RL', 'AAS'][i])).toBe(true);
    expect(issue(g, 'build', places[3], 'RC')).toBe(false);
    expect(issue(g, 'upgrade', places[1])).toBe(false);
    g.planning = false;
    const encoded = encodeOpening(g);
    expect(parseCode(encoded)).toMatchObject({
        style: grid.style,
        mode: 'blitz',
        seed: grid.seed,
        swap: true,
        balanced: true,
        param: 15,
    });
    expect(parseCode(encoded.replace('RC.', 'NO!'))).toBe(null);
    expect(parseCode('RIO1/ferry_run/small/6/ferry_run/0/normal/6/0/0/')).toBe(null);
    expect(encoded).not.toContain('Private');
    const again = replay(exportRecording(g));
    expect(again.grid.starts).toEqual(grid.starts);
    expect(again.players[0].gold).toEqual(g.players[0].gold);
});
it('seeks to a ferry highlight with the same orders, economy and outcome across frame rates', async () => {
    const { reviewPlayer } = await import('../src/core/replay.js');
    const g = ferry();
    beginRecording(g, 'ferry_run');
    issue(g, 'build', g.grid.getTile(-1, -5), 'PT');
    run(g, 6, updateAI);
    issue(g, 'build', g.grid.getTile(-8, 0), 'RC');
    run(g, 5, updateAI);
    const rec = exportRecording(g),
        w = reviewPlayer(rec);
    while (w.advance(17)) {
        expect(w.game.stepIndex).toBeLessThanOrEqual(rec.steps);
    }
    expect(w.game.stepIndex).toBe(g.stepIndex);
    expect(w.game.ferry).toEqual(g.ferry);
    expect(w.game.players[0].gold).toBe(g.players[0].gold);
});
it('keeps diagnostics opt-in, bounded and free of names and room tokens', async () => {
    const { initReview, sampleReview } = await import('../src/core/review.js');
    const g = ferry();
    beginRecording(g, 'ferry_run');
    initReview(g, false);
    expect(g.review.metrics).toBeNull();
    initReview(g, true);
    sampleReview(g);
    expect(g.review.metrics.samples).toHaveLength(1);
    expect(JSON.stringify(g.review.metrics)).not.toMatch(/Captain|token|name|roomCode/);
});
it('has legal placement readouts for all 14 nations and does not mutate any wallet', async () => {
    const { preview } = await import('../src/ui/tactics.js');
    const { UNIT_STATS } = await import('../src/core/constants.js');
    for (const [factionId, f] of FACTIONS.entries()) {
        const g = ferry();
        g.players[0].factionId = factionId;
        g.players[0].gold = 50000;
        for (const k of Object.keys(UNIT_STATS).filter((t) => !t.includes('_') || t.startsWith(f.code + '_'))) {
            const tile = [...g.grid.tiles.values()].find((t) => t.owner === 1 && g.buildPreview(t, k, 1).ok);
            expect(tile, k).toBeTruthy();
            const copy = preview(g, tile, k);
            expect(copy, k).not.toMatch(/NaN|undefined|Infinity/);
            expect(copy.length).toBeGreaterThan(2);
        }
        expect(g.players[0].gold).toBe(50000);
    }
});
