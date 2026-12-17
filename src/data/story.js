import { ENDINGS } from './storyChapters.js';

const districts = [
    [5, 2],
    [-5, -11],
    [-10, 16],
];
const boards = {
    4: [
        [-9, 6],
        [-4, 1],
        [-6, -4],
    ],
    5: [
        [-4, -12],
        [6, 2],
        [-9, 16],
    ],
    6: [
        [12, 0],
        [-13, 10],
    ],
    7: [
        [-6, 4],
        [0, -2],
        [9, -3],
    ],
    8: districts,
    9: [
        [13, -3],
        [-13, 10],
    ],
    10: districts,
};
const clock = (seconds) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
const sum = (list) => list.reduce((n, x) => n + Number(x), 0);

export function createStoryObjective(g, id) {
    const p = g.players[0],
        grid = g.grid;
    const at = ({ q, r }) => grid.getTile(q, r);
    const homes = grid.starts.map(at);
    const originals = homes.map((t) => t.structure);
    const lamps = boards[id].map(([q, r], i) => ({ label: 'ABC'[i], q, r, since: null }));
    const sites = lamps.map(at);
    if (sites.some((t) => !t?.buildable || t.structure)) throw new Error('Invalid story board ' + id);
    const land = [...grid.tiles.values()].filter((t) => t.buildable);
    const supplied = () => sites.map((t) => g.isInSupply(t, 1));
    const visible = () => sites.map((t) => g.isVisibleTo(t, 1));
    const claims = () => sites.map((t) => t.influenceOwner === 1);
    const seen = new Set();
    const served = () => sites.map((t) => t.owner === 1 && t.structure?.type === 'B');
    const now = () => g.gameTime / 1000;
    const deadline = { 4: 135, 5: 480, 6: 480, 7: 540, 8: 600, 9: 600, 10: 840 }[id];
    const waves = [8, 20, 30];
    let wave = 0,
        since = null,
        outage = null,
        shift = 0,
        phaseEnd = 180;
    const place = (q, r, owner, type) => {
        const t = grid.getTile(q, r);
        if (t.structure) return null; // An occupied site blocks a rival's arrival.
        t.owner = owner;
        t.contested = false;
        if (!g.buildStructure(t, type, owner, 0, true)) throw new Error('Invalid scripted site');
        return t.structure;
    };
    g.players[1].name = 'IRON COMPACT';
    if (g.players[2]) g.players[2].name = 'COUNCIL';
    p.gold = id === 8 ? 3000 : 2200;
    if (id === 4) p.missiles = 0;
    if (id === 5) for (const t of sites) p.fogExplored.add(t.q + ',' + t.r);
    const halls = id === 6 ? sites.map((t) => place(t.q, t.r, 1, 'TH')) : [];
    const post = id === 6 ? place(9, 1, 1, 'B') : null;
    const target = () => Math.max(0, (waves[wave] ?? 0) - sum(served()) * 6);
    const government = (i) => homes[i].owner === i + 1 && homes[i].structure === originals[i];
    const tides = [180, 330, 480];
    const genuine = () => shift % 2;
    const percent = () => Math.floor((100 * land.filter((t) => t.influenceOwner === 1).length) / land.length);
    const duration = () => ({ 5: 20, 6: 45, 7: 60, 10: o.choice === 'mandate' ? 45 : 60 })[id];
    const holding = () => {
        switch (id) {
            case 5:
                return seen.size >= 2 && visible()[1];
            case 6:
                return shift > 0 && supplied().every(Boolean);
            case 7:
                return shift === 2 && sum(claims()) >= 2;
            case 10:
                return o.choice === 'mandate' ? percent() >= 55 : o.choice === 'accord' && supplied().every(Boolean);
            default:
                return false;
        }
    };
    function refresh() {
        const states = id === 4 ? served() : id === 5 ? visible() : id === 7 ? claims() : supplied();
        lamps.forEach((lamp, i) => {
            lamp.since = states[i] ? (lamp.since ?? g.gameTime) : null;
            lamp.pulse = id === 9 && visible()[i] && i !== genuine();
        });
        if (since !== null && !holding()) {
            since = null;
            o.reset =
                'Timer reset · ' +
                {
                    5: 'archive out of sight',
                    6: 'supply interrupted',
                    7: 'district disputed',
                    10: 'petition conditions lost',
                }[id];
        }
    }
    function fail(reason) {
        o.failure = reason;
        return 'loss';
    }
    function phase(value) {
        o.phase = value;
        o.checkpoint = true;
    }
    const o = {
        lamps,
        focus: {
            4: homes[0],
            5: { q: -3, r: 2 },
            6: { q: 0, r: 6 },
            7: { q: 1, r: 2 },
            8: { q: -3, r: 2 },
            9: { q: 0, r: 5 },
            10: { q: -3, r: 2 },
        }[id],
        phase: 'start',
        choice: null,
        reset: '',
        budget: id === 8 ? 3000 : null,
        choose(value) {
            if (id !== 10 || o.phase !== 'petition' || typeof value !== 'string' || !Object.hasOwn(ENDINGS, value))
                return false;
            if (value === 'accord' && !government(1)) return false;
            o.choice = value;
            o.phase = 'ratify';
            return true;
        },
        onBorders() {
            // Re-evaluate immediately so a sale and rebuild in one tick cannot bridge a broken hold.
            g.recomputeSupply();
            g.recomputeFog();
            refresh();
        },
        outcome() {
            const time = now();
            if (!government(0)) return fail('Original Government lost.');
            if (id === 6 && sites.some((t, i) => t.structure !== halls[i])) return fail('Relay Hall lost.');
            if (o.choice === 'accord' && !government(1)) return fail('The other signatory is gone.');
            if (time > deadline) return fail('Deadline missed.');
            if (id === 4) {
                if (time >= 45 * (wave + 1)) {
                    const due = target();
                    if (wave > 0 && p.missiles < due) return fail('Collection short by ' + (due - p.missiles) + '.');
                    p.missiles = Math.max(0, p.missiles - due);
                    wave++;
                    if (wave === 3) {
                        if (p.missiles >= 10) o.medal = 'Surplus';
                        return 'win';
                    }
                    phase('collection' + wave);
                }
            } else if (id === 5) {
                visible().forEach((v, i) => {
                    if (v) seen.add(i);
                });
                if (seen.size >= 2 && o.phase === 'start') phase('identified');
            } else if (id === 6 && time >= 45 && !shift) {
                shift = 1;
                const t = grid.getTile(9, 1);
                if (t.structure === post) g.destroyStructure(t, null, true);
                phase('closure');
            } else if (id === 7) {
                if (time >= 45 && shift === 0) {
                    shift = 1;
                    place(-7, 3, 2, 'B');
                    phase('west');
                }
                if (time >= 90 && shift === 1) {
                    shift = 2;
                    place(10, -4, 3, 'B');
                    phase('east');
                }
            } else if (id === 8 && supplied().every(Boolean)) return 'win';
            else if (id === 9 && time >= 180) {
                if (time >= tides[shift]) {
                    shift++;
                    phase('tide' + shift);
                }
                outage = supplied()[genuine()] ? null : (outage ?? time);
                if (outage !== null && time - outage >= 45)
                    return fail('Ferry link lost at bay ' + lamps[genuine()].label + '.');
                if (time === deadline) return 'win';
            } else if (id === 10) {
                const [a, b] = supplied();
                if (o.phase === 'start' && a) {
                    phase('shore');
                    phaseEnd = time + 120;
                } else if (o.phase === 'shore' && a && b) phase('petition');
                else if (['start', 'shore'].includes(o.phase) && time >= phaseEnd)
                    return fail('Archive handover missed.');
            }
            refresh();
            if (holding()) {
                since ??= time;
                o.reset = '';
                if (time - since >= duration()) return 'win';
            }
            return time >= deadline ? fail('Deadline missed.') : null;
        },
        progress() {
            const t = Math.floor(now()),
                left = clock(Math.max(0, deadline - t)) + ' left';
            const hold = (since === null ? 0 : Math.floor(now() - since)) + '/' + duration() + 's';
            const links = supplied()
                .map((ok, i) => lamps[i].label + (ok ? ' ✓' : ' ×'))
                .join('  ');
            switch (id) {
                case 4:
                    return (
                        'Collection ' +
                        Math.min(3, wave + 1) +
                        '/3 · ' +
                        Math.max(0, 45 * (wave + 1) - t) +
                        's · ' +
                        p.missiles +
                        '/' +
                        target() +
                        ' stock · ' +
                        sum(served()) +
                        ' posts'
                    );
                case 5:
                    return (seen.size < 2 ? 'Survey ' + seen.size + '/2' : 'Archive B · ' + hold) + ' · ' + left;
                case 6:
                    return links + ' · ' + (shift ? hold : 'Post closes in ' + (45 - t) + 's') + ' · ' + left;
                case 7:
                    return (
                        sum(claims()) +
                        '/2 · ' +
                        (shift === 2
                            ? hold
                            : shift
                              ? 'C shifts in ' + (90 - t) + 's'
                              : 'A shifts in ' + (45 - t) + 's') +
                        ' · ' +
                        left
                    );
                case 8:
                    return links + ' · $' + o.budget + ' allowance · ' + left;
                case 9:
                    return (
                        visible()
                            .map((v, i) => lamps[i].label + ' ' + (!v ? '?' : i === genuine() ? 'live' : '•• repeat'))
                            .join(' · ') +
                        ' · ' +
                        (outage !== null
                            ? 'Outage ' + (t - outage) + '/45s'
                            : (shift ? 'Linked · ' : '') +
                              (shift < tides.length ? 'Tide in ' + (tides[shift] - t) + 's' : 'Final crossing')) +
                        ' · ' +
                        left
                    );
                case 10:
                    if (o.phase === 'start' || o.phase === 'shore')
                        return (
                            (o.phase === 'start' ? 'Archive A' : 'Connect A + B') +
                            ' · ' +
                            Math.max(0, phaseEnd - t) +
                            's · ' +
                            links
                        );
                    if (!o.choice) return 'Confirm a petition · ' + left;
                    return (
                        (o.choice === 'mandate' ? 'Mandate ' + percent() + '/55%' : 'Accord ' + links) +
                        ' · ' +
                        hold +
                        ' · ' +
                        left
                    );
            }
        },
        get warning() {
            if (id !== 8) return '';
            // Cheapest new supply source costs $425. An existing first-tier
            // Barracks upgrade costs more. A sale or undo can recover a route.
            if (o.budget < 425 && !supplied().every(Boolean))
                return 'No budget for another post. Sell or undo an order.';
            return '';
        },
        get ending() {
            return ENDINGS[o.choice];
        },
        get canAccord() {
            return government(1);
        },
    };
    return o;
}
