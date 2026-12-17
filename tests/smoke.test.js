import { describe, it, expect } from 'vitest';
import { HexGrid } from '../src/core/hexGrid.js';
import { Game } from '../src/core/game.js';
import { updateAI } from '../src/ai/ai.js';
import { getEffectiveMapRadius, AI_DOCTRINES } from '../src/core/constants.js';

describe('headless game simulation', () => {
    it('finishes a seeded bot match with a real result before timeout', () => {
        const grid = new HexGrid(getEffectiveMapRadius('small', 2), 30, 'pangaea', 2, 42);
        const game = new Game(grid);
        game.humanId = -1;
        game.aiDifficulty = 'normal';
        game.diplomacyEnabled = false;
        game.start(2, 'BOT-1', { mode: 'blitz', param: 3 });
        for (const p of game.players) p.doctrine = Object.values(AI_DOCTRINES)[p.id - 1];
        for (let time = 0; time <= 120000 && !game.ended; time += 1000) game.update(time, updateAI);
        expect(game.ended).toBe(true);
        expect(game.gameTime).toBeGreaterThan(0);
        expect([1, 2]).toContain(game.winner);
        expect(game.players.find((p) => p.id !== game.winner).stats.structuresDestroyed).toBeLessThan(3);
        expect(game.players[game.winner - 1].stats.structuresDestroyed).toBeGreaterThanOrEqual(3);
    }, 15000);
});
