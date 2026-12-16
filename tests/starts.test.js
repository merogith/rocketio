import { describe, it, expect } from 'vitest';
import { Game } from '../src/core/game.js';
import { HexGrid, Hex } from '../src/core/hexGrid.js';
import { getEffectiveMapRadius } from '../src/core/constants.js';
import { REAL_WORLD_MAPS } from '../src/data/realWorldMaps.js';

describe('legal opening positions', () => {
    for (const style of [
        'pangaea',
        'continents',
        'archipelago',
        'fractal',
        'inland_sea',
        ...Object.keys(REAL_WORLD_MAPS),
    ]) {
        it(
            style + ' reserves distinct pairs and starts below every Domination threshold',
            () => {
                for (const n of [2, 7]) {
                    const grid = new HexGrid(getEffectiveMapRadius('small', n), 30, style, n, 42);
                    const g = new Game(grid);
                    g.start(n, 'TEST', { mode: 'domination', param: 0.5 });
                    expect(g.winner).toBeNull();
                    expect(g.defeated.size).toBe(0);
                    for (const p of g.players) {
                        const own = [...grid.tiles.values()].filter((t) => t.owner === p.id);
                        const gov = own.find((t) => t.structure?.type === 'G'),
                            mf = own.find((t) => t.structure?.type === 'MF');
                        expect(gov).toBeDefined();
                        expect(mf).toBeDefined();
                        expect(Hex.distance(gov, mf)).toBe(1);
                        expect(p.landCount).toBe(own.filter((t) => t.buildable && !t.contested).length);
                        expect(p.landCount).toBeLessThan(grid.landTileCount / 2);
                        expect(p.goldRate).toBeGreaterThan(0);
                    }
                }
            },
            15000
        );
    }
    it('does not count shore income toward domination and awards real land', () => {
        const g = new Game(new HexGrid(19, 30, 'archipelago', 2, 3));
        g.start(2, 'TEST', { mode: 'domination', param: 0.6 });
        const p = g.players[0];
        p.tileCount = g.grid.landTileCount;
        g.checkVictory();
        expect(g.winner).toBeNull();
        p.landCount = Math.ceil(g.grid.landTileCount * 0.6);
        g.checkVictory();
        expect(g.winner).toBe(1);
    });
    it('rejects duplicate seats before modifying tiles', () => {
        const grid = new HexGrid(19, 30, 'pangaea', 2, 7);
        grid.starts[1] = grid.starts[0];
        expect(() => new Game(grid).start(2)).toThrow(/occupied/);
        expect([...grid.tiles.values()].some((t) => t.structure || t.owner)).toBe(false);
    });
});

describe('two-seat reference openings', () => {
    for (const [style, size, seed] of [
        ['pangaea', 'medium', 1],
        ['inland_sea', 'small', 3],
    ]) {
        it(style + ' keeps neutral income within 5% and preserves access after a seat swap', () => {
            function sample(reverse) {
                const grid = new HexGrid(getEffectiveMapRadius(size, 2), 30, style, 2, seed);
                if (reverse) grid.starts.reverse();
                const g = new Game(grid);
                g.aiDifficulty = 'normal';
                g.start(2, 'TEST', { mode: 'domination', param: 0.5 });
                expect(g.ended).toBe(false);
                return grid.starts.map((c, i) => {
                    const p = g.players[i],
                        disk = grid.getTilesInRadius(c, 7);
                    const coast = disk.filter((t) => g.isCoastalLand(t));
                    return {
                        income: p.goldRate / g.getPlayerModsForOwner(p.id).goldMult,
                        free: disk.filter((t) => t.buildable && !t.structure && t.owner === p.id && !t.contested)
                            .length,
                        coast: coast.length,
                        nearest: Math.min(...coast.map((t) => Hex.distance(t, c))),
                    };
                });
            }
            const [a, b] = sample(false),
                [otherB, otherA] = sample(true);
            expect(a.income).toBeCloseTo(otherA.income);
            expect(b.income).toBeCloseTo(otherB.income);
            expect(Math.min(a.income, b.income) / Math.max(a.income, b.income)).toBeGreaterThanOrEqual(0.95);
            expect(Math.min(a.free, b.free) / Math.max(a.free, b.free)).toBeGreaterThanOrEqual(0.95);
            expect(a.free).toBe(otherA.free);
            expect(b.free).toBe(otherB.free);
            expect(a.nearest).toEqual(b.nearest);
            expect(a.coast).toBe(b.coast);
            if (style === 'inland_sea') expect(a.nearest).toBeLessThanOrEqual(2);
        });
    }
});
