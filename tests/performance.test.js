import { it, expect, describe, vi } from 'vitest';
import { effectBudget, selectShots } from '../src/render/effects.js';
import { Renderer } from '../src/render/renderer.js';
import { Game } from '../src/core/game.js';
import { HexGrid, Camera } from '../src/core/hexGrid.js';
import { DEFAULT_SETTINGS } from '../src/core/constants.js';

const shot = (q, x = 50, owner = 1) => ({
    x,
    y: 50,
    owner,
    targetQR: { q, r: 0 },
    targetX: 100,
    targetY: 50,
    type: 'rocket',
});
const view = (mode = 'medium') => ({
    camera: { scale: 1, worldToScreen: (x, y) => ({ x, y }) },
    grid: { pixelToHex: (x, y) => ({ x, y }) },
    _cw: 100,
    _ch: 100,
    budget: effectBudget({ ...DEFAULT_SETTINGS, projectileVisual: mode }, false, true),
});

describe('busy board', () => {
    it('does no shot or fog work in None, including stack labels', () => {
        const v = view('none'),
            g = { projectiles: [shot(1, 50, 2)], humanId: 1, isVisibleTo: vi.fn() };
        expect(selectShots(v, g)).toEqual([]);
        expect(v.groups.size).toBe(0);
        expect(g.isVisibleTo).not.toHaveBeenCalled();
    });
    it('filters fog and the viewport before sharing slots between stacks', () => {
        const v = view();
        const g = {
            humanId: 1,
            isVisibleTo: () => false,
            projectiles: [
                shot(1, 10, 2),
                shot(2, 180),
                ...Array.from({ length: 200 }, (_, i) => shot(0, i % 80)),
                ...Array.from({ length: 40 }, (_, i) => shot(i + 1)),
            ],
        };
        const picked = selectShots(v, g);
        expect(picked).toHaveLength(24);
        expect(picked[0].x).toBe(79);
        expect(new Set(picked.map((p) => p.targetQR.q)).size).toBe(24);
        expect([...v.groups.values()][0].count).toBe(200);
        expect(selectShots(view('unlimited'), g)).toHaveLength(240);
        expect(g.projectiles.length).toBe(242);
    });
    it('keeps preferences while Auto adapts and honors reduced motion', () => {
        const settings = { ...DEFAULT_SETTINGS, combatParticles: false };
        expect(effectBudget(settings, false, false)).toMatchObject({
            idle: true,
            trails: true,
            particles: 0,
            shots: 48,
        });
        expect(effectBudget(settings, false, true)).toMatchObject({
            idle: false,
            trails: false,
            particles: 0,
            shots: 24,
        });
        expect(effectBudget({ ...DEFAULT_SETTINGS, effects: 'full' }, false, true).idle).toBe(true);
        expect(effectBudget({ ...DEFAULT_SETTINGS, effects: 'full' }, true, false)).toMatchObject({
            idle: false,
            trails: false,
            particles: 0,
            warnings: 0,
        });
        expect(effectBudget({ ...DEFAULT_SETTINGS, effects: 'minimal' }, false, false).particles).toBe(0);
    });
    it('draws one warning ring for a stack, even when tracers are off', () => {
        const ctx = new Proxy({ arc: vi.fn(), lineTo: vi.fn() }, { get: (t, k) => t[k] ?? (() => {}) });
        const grid = { hexSize: 30, getTile: () => target },
            target = { owner: 1 };
        const v = new Renderer({ getContext: () => ctx }, grid, new Camera());
        Object.assign(v, { _cw: 800, _ch: 600, _visibleTiles: [], budget: view('none').budget });
        v.drawThreatIndicators({
            gameTime: 50,
            humanId: 1,
            projectiles: Array.from({ length: 200 }, () => shot(1, 0, 2)),
        });
        expect(ctx.arc).toHaveBeenCalledTimes(1);
        expect(ctx.lineTo).not.toHaveBeenCalled();
    });
    it('matches an exhaustive interceptor scan across sector edges, depletions and contested land', () => {
        const run = (indexed) => {
            const g = new Game(new HexGrid(19, 30, 'pangaea', 2, 27));
            g.start(2, 'Test', { mode: 'conquest' });
            const at = (q, r) => g.grid.getTile(q, r);
            for (const t of g.grid.tiles.values()) {
                t.buildable = true;
                t.structure = null;
                t.contested = false;
                t.owner = t.q < 0 ? 1 : 2;
            }
            const shields = [];
            for (const q of [-9, -7, 7, 9])
                for (const r of [-6, -2, 2, 6]) {
                    const t = at(q, r);
                    expect(g.buildStructure(t, 'AAS', t.owner, 1, true, true)).toBe(true);
                    t.structure.charge = 3;
                    shields.push(t);
                }
            if (!indexed) g._interceptorsAt = () => g._aasTiles;
            const source = at(0, 0),
                target = at(-13, 0);
            source.owner = 2;
            for (let i = 0; i < 80; i++)
                g.spawnProjectile(source, at(target.q, (i % 7) - 3), {
                    damage: 20,
                    speed: 14,
                    interceptable: true,
                    type: 'rocket',
                });
            const sectors = vi.spyOn(g, '_interceptorsAt');
            for (let i = 0; i < 32; i++) {
                shields[5].contested = i < 9;
                g.updateProjectiles();
            }
            expect(sectors).toHaveBeenCalled();
            expect(g.players[0].stats.missilesIntercepted).toBeGreaterThan(0);
            return [
                g.projectiles.map((p) => [p.x, p.y]),
                shields.map((t) => t.structure.charge),
                g.players[0].stats.missilesIntercepted,
            ];
        };
        expect(run(true)).toEqual(run(false));
    });
    it('updates health every frame but repaints the board only for visible changes', () => {
        const makeCanvas = () => ({
            width: 800,
            height: 600,
            getContext: () => ({ drawImage: vi.fn(), setTransform: vi.fn() }),
        });
        const canvas = { ...makeCanvas(), ownerDocument: { createElement: makeCanvas } };
        const v = new Renderer(canvas, { hexSize: 30 }, new Camera());
        const tile = { owner: 1, structure: { type: 'G', level: 0 }, hp: 90, maxHp: 100 };
        const human = { id: 1, fogVisible: new Set(['0,0']), fogExplored: new Set(['0,0']), memory: new Map() };
        const g = { humanId: 1, players: [human] };
        Object.assign(v, {
            budget: view().budget,
            _cw: 800,
            _ch: 600,
            _visibleTiles: [{ key: '0,0', tile }],
            drawTiles: vi.fn(),
            drawGridBackdrop: vi.fn(),
            drawStatus: vi.fn(),
        });
        v.drawBoard(g);
        tile.hp = 70;
        v.drawBoard(g);
        expect(v.drawStatus).toHaveBeenCalledTimes(2);
        expect(v.drawTiles).toHaveBeenCalledTimes(1);
        tile.structure.level++;
        v.drawBoard(g);
        expect(v.drawTiles).toHaveBeenCalledTimes(2);
        human.fogVisible.clear();
        human.memory.set('0,0', { owner: 1, type: 'G', level: 1 });
        v.drawBoard(g);
        tile.owner = 2;
        tile.structure = null;
        v.drawBoard(g);
        expect(v.drawTiles).toHaveBeenCalledTimes(3);
        human.fogVisible.add('0,0');
        v.drawBoard(g);
        expect(v.drawTiles).toHaveBeenCalledTimes(4);
    });

    it('does not allocate new sparks if disabled or over budget', () => {
        const game = new Game({});
        game.particleLimit = 0;
        game.spawnBurst(0, 0, 'blue', 500);
        expect(game.particles).toHaveLength(0);
        game.particleLimit = 12;
        game.spawnBurst(0, 0, 'blue', 500);
        expect(game.particles).toHaveLength(12);
        for (let i = 0; i < 50; i++) game.updateParticles();
        expect(game.particles).toHaveLength(0);
    });
});
