// Fixed fixtures for comparing releases. One observation per pairing is not a fairness verdict.
import { HexGrid } from '../src/core/hexGrid.js';
import { Game } from '../src/core/game.js';
import { AI_DOCTRINES } from '../src/core/constants.js';
import { FACTIONS } from '../src/data/factions.js';
import { DUEL_MAPS } from '../src/data/duels.js';
import { updateAI } from '../src/ai/ai.js';
// Swap starting seats in every matchup. Run this from the repository root.
const map = 'inland_sea';
const spec = DUEL_MAPS[map];
const seconds = 150;
const half = FACTIONS.length / 2;
if (!Number.isInteger(half)) throw new Error('Add a second opponent for the unpaired nation.');
console.log('map,first,second,opening,leader,seconds,winner,land1,land2,national1,national2');
for (let i = 0; i < half; i++) {
    const j = i + half;
    const opening = 1,
        leaderIdx = (i + j + opening) % 3;
    for (const ids of [
        [i, j],
        [j, i],
    ]) {
        const g = new Game(new HexGrid(spec.radius, 30, map, 2, spec.seed));
        g.humanId = 0;
        g.diplomacyEnabled = false;
        g.start(
            2,
            '',
            { mode: 'blitz', param: 15 },
            {
                seats: ids.map((factionId) => ({ bot: true, factionId, leaderIdx, opening })),
            }
        );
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
