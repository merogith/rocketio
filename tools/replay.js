import { readFileSync } from 'node:fs';
import { replay } from '../src/core/replay.js';

if (!process.argv[2]) {
    console.error('Usage: node tools/replay.js path/to/rocketio-seed.json [fps] [speed]');
    process.exitCode = 1;
} else {
    const file = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    const game = replay(file, Number(process.argv[3] ?? 60), Number(process.argv[4] ?? 1));
    console.log(
        JSON.stringify(
            {
                seed: game.grid.seed,
                steps: game.stepIndex,
                orders: file.orders.length,
                winner: game.winner,
                draw: game.draw,
                coWinners: game.coWinners,
                defeated: [...game.defeated],
            },
            null,
            2
        )
    );
}
