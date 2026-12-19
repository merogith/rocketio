import { Game } from '../src/core/game.js';
import { pickMap, inspectMap } from '../src/core/mapChoice.js';
import { getEffectiveMapRadius } from '../src/core/constants.js';
import { getRealWorldMap, parseTemplate } from '../src/data/realWorldMaps.js';
for (const style of ['british_isles', 'archipelago']) {
    const map = getRealWorldMap(style),
        radius = map ? parseTemplate(map.rows).naturalRadius : getEffectiveMapRadius('medium', 4);
    for (let seed = 1; seed <= 100; seed++)
        for (const fair of [false, true]) {
            const grid = pickMap(radius, style, 4, null, fair, seed),
                g = new Game(grid);
            g.start(
                4,
                '',
                { mode: 'conquest' },
                { seats: Array.from({ length: 4 }, () => ({ factionId: 0, leaderIdx: 0 })) }
            );
            const incomes = g.players.map((p) => p.goldRate);
            const ports = g.players.map(
                (p) =>
                    [...grid.tiles.values()].filter((t) => t.owner === p.id && g.buildPreview(t, 'PT', p.id).ok).length
            );
            console.log(
                JSON.stringify({
                    style,
                    seed,
                    fair,
                    pick: grid.seed,
                    gap: Math.max(...incomes) / Math.min(...incomes) - 1,
                    incomes,
                    ports,
                    ...{ routes: inspectMap(grid).lanes },
                })
            );
        }
}
