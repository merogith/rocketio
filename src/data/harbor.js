import { Hex } from '../core/hexGrid.js';

// No-Sky uses the ordinary sea influence calculation on Inland Sea seed 3.
// The two clocks stay independent, including between one-second economy ticks.
export function createHarborObjective(game) {
    const home = game.grid.getTile(0, 10);
    const government = home?.structure;
    const lamps = [
        { label: 'A', q: 2, r: -3 },
        { label: 'B', q: -2, r: 1 },
    ].map((pos) => ({ ...pos, since: null }));
    if (
        home?.owner !== 1 ||
        government?.type !== 'G' ||
        lamps.some((lamp) => !game.isSeaTile(game.grid.getTile(lamp.q, lamp.r)))
    )
        throw new Error('No-Sky requires the authored Inland Sea opening');
    const deadline = 360000,
        duration = 30000;
    return {
        lamps,
        deadline,
        duration,
        reset: '',
        focus: { q: 0, r: 4 },
        onBorders() {
            const ports = [...game.grid.tiles.values()].filter(
                (t) => t.owner === 1 && !t.contested && t.structure?.type === 'PT'
            );
            for (const lamp of lamps) {
                const water = game.grid.getTile(lamp.q, lamp.r);
                const reached = ports.some((t) => Hex.distance(t, lamp) <= t.structure.stats.radius);
                if (reached && water.influenceOwner === 1 && !water.contested) {
                    if (lamp.since === null) {
                        lamp.since = game.gameTime;
                        if (this.reset.startsWith(lamp.label)) this.reset = '';
                    }
                } else if (lamp.since !== null) {
                    lamp.since = null;
                    const reason = !reached ? 'no Port in range' : water.contested ? 'contested water' : 'control lost';
                    this.reset = `${lamp.label} reset · ${reason}`;
                }
            }
        },
        outcome() {
            if (home.structure !== government || home.owner !== 1) return 'loss';
            if (lamps.some((lamp) => lamp.since !== null && lamp.since + duration <= Math.min(deadline, game.gameTime)))
                return 'win';
            return game.gameTime >= deadline ? 'loss' : null;
        },
        progress() {
            const remaining = Math.max(0, Math.ceil((deadline - game.gameTime) / 1000));
            const timer = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
            const holds = lamps.map(
                (l) =>
                    `${l.label}  ${l.since === null ? 0 : Math.min(30, Math.floor((game.gameTime - l.since) / 1000))}/30s`
            );
            return `FERRY 6 · ${timer} left · ${holds.join(' · ')}`;
        },
    };
}
