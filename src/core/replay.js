// For reproducing local playtest recordings against the same game revision.
import { Game } from './game.js';
import { HexGrid } from './hexGrid.js';
import { applyOrder } from './commands.js';
import { updateAI } from '../ai/ai.js';

// The review player reconstructs the match in short slices. It shares no live objects or input state.
export function reviewPlayer({ setup, orders, steps }) {
    const { radius, hexSize, style, playerCount, seed, humanId, aiDifficulty, diplomacyEnabled, victoryConfig } = setup;
    const game = new Game(new HexGrid(radius, hexSize, style, playerCount, seed));
    Object.assign(game, { humanId, aiDifficulty, diplomacyEnabled });
    game.start(playerCount, 'PLAYER', victoryConfig, setup);
    let index = 0,
        ms = 0;
    function consume() {
        while (index < orders.length && orders[index].step === game.stepIndex) {
            if (applyOrder(game, humanId, orders[index++]) === false) throw Error('Replay order mismatch');
        }
    }
    consume();
    game.update(0);
    function advance(count) {
        if (game.stepIndex >= steps || game.ended) return false;
        ms = Math.min((steps * 1000) / 60, ms + (Math.min(count, 60) * 1000) / 60);
        const before = game.stepIndex;
        game.update(ms, (g, t) => {
            updateAI(g, t);
            consume();
        });
        if (game.stepIndex === before) throw Error('Playback stopped');
        return true;
    }
    return { game, advance, steps };
}
export function replay(recording, fps = 60, speed = 1) {
    const { version, setup, orders, steps, result } = recording;
    if (
        version !== 1 ||
        !Number.isSafeInteger(steps) ||
        steps < 0 ||
        !Number.isFinite(fps) ||
        fps < 1 ||
        ![1, 2, 3].includes(speed)
    )
        throw new Error('Invalid recording or playback rate');
    const { radius, hexSize, style, playerCount, seed, humanId, aiDifficulty, diplomacyEnabled, victoryConfig } = setup;
    const game = new Game(new HexGrid(radius, hexSize, style, playerCount, seed));
    Object.assign(game, { humanId, aiDifficulty, diplomacyEnabled });
    game.start(playerCount, 'PLAYER', victoryConfig, setup);
    game.speedMultiplier = speed;
    let i = 0;
    function consume() {
        while (i < orders.length && orders[i].step === game.stepIndex) {
            if (applyOrder(game, humanId, orders[i]) === false)
                throw new Error(`Order ${i} rejected at step ${game.stepIndex}`);
            i++;
        }
    }
    consume();
    game.update(0);
    const endMs = (steps * 1000) / (60 * speed);
    const onStep = (sim, time) => {
        updateAI(sim, time);
        consume();
    };
    for (let frame = 1; game.stepIndex < steps && !game.ended; frame++) {
        const ms = Math.min((frame * 1000) / fps, endMs);
        game.update(ms, onStep);
        if (ms === endMs && game.stepIndex < steps && !game.ended) {
            // A long frame can have pending steps beyond the per-frame budget.
            const before = game.stepIndex;
            game.update(ms, onStep);
            if (before === game.stepIndex) break;
        }
    }
    if (
        game.stepIndex !== steps ||
        i !== orders.length ||
        game.winner !== result.winner ||
        game.draw !== result.draw ||
        JSON.stringify(game.coWinners) !== JSON.stringify(result.coWinners) ||
        JSON.stringify([...game.defeated]) !== JSON.stringify(result.defeated)
    )
        throw new Error(`Replay diverged at step ${game.stepIndex}`);
    return game;
}
