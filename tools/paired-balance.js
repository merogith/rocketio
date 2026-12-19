// Fixed fixtures for comparing releases. One observation per pairing is not a fairness verdict.
import { HexGrid } from '../src/core/hexGrid.js';
import { Game } from '../src/core/game.js';
import { AI_DOCTRINES } from '../src/core/constants.js';
import { FACTIONS } from '../src/data/factions.js';
import { DUEL_MAPS } from '../src/data/duels.js';
import { updateAI } from '../src/ai/ai.js';
const sprint = process.argv[3] === 'blitz';
const part = Number(process.argv[4] || 0),
    parts = Number(process.argv[5] || 1);
if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 0 || part >= parts) throw new Error('Invalid shard');
let pair = 0;
const seconds = Number(process.argv[2] || 60);
if (!Number.isInteger(seconds) || seconds < 1) throw new Error('Provide a duration in whole seconds');
console.log('map,first,second,opening,leader,seconds,winner,land1,land2,national1,national2');
for (const [map, spec] of Object.entries(DUEL_MAPS)) {
    if (!['pangaea', 'inland_sea'].includes(map)) continue;
    for (let i = 0; i < FACTIONS.length; i++)
        for (let j = i + 1; j < FACTIONS.length; j++) {
            if (pair++ % parts !== part) continue;
            const opening = Number(map === 'inland_sea'),
                leaderIdx = (i + j + opening) % 3;
            for (const ids of [
                [i, j],
                [j, i],
            ]) {
                const g = new Game(new HexGrid(spec.radius, 30, map, 2, spec.seed));
                g.humanId = 0;
                g.diplomacyEnabled = false;
                g.start(2, '', sprint ? { mode: 'blitz', param: 15 } : { mode: 'regime_change', param: null }, {
                    seats: ids.map((factionId) => ({ bot: true, factionId, leaderIdx, opening })),
                });
                for (const p of g.players) p.doctrine = Object.values(AI_DOCTRINES)[0];
                for (let t = 0; t <= seconds && !g.ended; t++) g.update(t * 1000, updateAI);
                if (!g.players.every((p) => Number.isFinite(p.gold) && Number.isFinite(p.missiles)))
                    throw new Error('Invalid economy');
                console.log(
                    [
                        map,
                        ...ids.map((id) => FACTIONS[id].code),
                        opening,
                        leaderIdx,
                        g.gameTime / 1000,
                        g.draw ? 'draw' : g.winner || 0,
                        ...g.players.map((p) => p.landCount),
                        ...g.players.map((p) => p.nationalCount || 0),
                    ].join(',')
                );
            }
        }
}
