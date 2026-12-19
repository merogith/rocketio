import { Hex } from './hexGrid.js';
// Both seats see only the ownership and clocks of the public lamps.
export const FERRY_MAP = { name: 'Ferry Run', radius: 18, seed: 6 };
export function newCrossing() {
    return {
        piers: [
            { q: 3, r: -6, name: 'North' },
            { q: -3, r: 6, name: 'South' },
            { q: 0, r: 0, name: 'Channel' },
        ],
        owners: [0, 0, 0],
        score: [0, 0],
        control: [0, 0],
        overtime: false,
        round: 1,
        left: 60,
        results: [],
        tick: 0,
    };
}
export function refreshPiers(game) {
    const f = game.ferry;
    if (!f) return;
    f.piers.forEach((lamp, i) => {
        const t = game.grid.getTile(lamp.q, lamp.r);
        const id = t?.influenceOwner;
        // A working, uncontested port has to keep the route supplied.
        const owner =
            id &&
            !t.contested &&
            game._structureTiles.some(
                (s) =>
                    s.owner === id &&
                    s.structure?.type === 'PT' &&
                    !s.contested &&
                    Hex.distance(s, t) <= s.structure.stats.radius
            )
                ? id
                : 0;
        if (i === 2 && f.overtime && owner !== f.owners[i]) f.control = [0, 0];
        f.owners[i] = owner;
    });
}
export function scoreCrossing(game) {
    const f = game.ferry,
        now = Math.floor(game.gameTime / 1000);
    if (!f || now <= f.tick || game.ended) return;
    f.tick = now;
    refreshPiers(game);
    if (f.overtime) {
        const id = f.owners[2];
        if (id && ++f.control[id - 1] >= 10) game.winner = id;
        f.left = 225 - now;
        if (!game.winner && f.left <= 0) game.draw = true;
        return;
    }
    for (const id of f.owners.slice(0, 2)) if (id) f.control[id - 1]++;
    f.left = 60 * f.round - now;
    if (f.left > 0) return;
    const [a, b] = f.control;
    const seat = a === b ? 0 : a > b ? 1 : 2;
    f.results.push({ seat, points: [...f.control] });
    if (seat) f.score[seat - 1]++;
    f.control = [0, 0];
    if (Math.max(...f.score) >= 2 || f.round === 3) {
        if (f.score[0] !== f.score[1]) game.winner = f.score[0] > f.score[1] ? 1 : 2;
        else {
            f.overtime = true;
            f.left = 45;
        }
    } else {
        f.round++;
        f.left = 60;
    }
}
export function crossingText(f, id) {
    const us = id - 1,
        them = 1 - us;
    const owner = (i) => (!f.owners[i] ? 'open' : f.owners[i] === id ? 'yours' : 'rival');
    const name = f.overtime ? 'Overtime' : 'Crossing ' + f.round + '/3';
    return (
        name +
        ' · ' +
        f.left +
        's  |  Score ' +
        f.score[us] +
        '–' +
        f.score[them] +
        '  |  ' +
        (f.overtime
            ? 'Channel ' + owner(2) + ' · Hold ' + Math.max(...f.control) + '/10s'
            : 'Pier time ' + f.control[us] + '–' + f.control[them] + ' · North ' + owner(0) + ' · South ' + owner(1))
    );
}
