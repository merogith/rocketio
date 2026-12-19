// Run from the checkout with Node 20+. One JSON line per deterministic game.
import { Game } from '../src/core/game.js';
import { HexGrid } from '../src/core/hexGrid.js';
import { AI_DOCTRINES, getEffectiveMapRadius } from '../src/core/constants.js';
import { DUEL_MAPS } from '../src/data/duels.js';
import { FACTIONS } from '../src/data/factions.js';
import { updateAI } from '../src/ai/ai.js';
const add = (counts, k) => (counts[k] = (counts[k] || 0) + 1);
function fixture(style, seed, radius, n, ids, opening, leaderIdx, seconds) {
    const g = new Game(new HexGrid(radius, 30, style, n, seed));
    g.humanId = 0;
    g.diplomacyEnabled = n === 4;
    g.start(
        n,
        '',
        name === 'blitz' ? { mode: 'blitz', param: 15 } : { mode: style === 'ferry_run' ? 'ferry_run' : 'conquest' },
        ids ? { seats: ids.map((factionId) => ({ bot: true, factionId, leaderIdx, opening })) } : {}
    );
    if (ids)
        for (const p of g.players)
            p.doctrine =
                name === 'ferry-varied'
                    ? Object.values(AI_DOCTRINES)[(p.factionId * 3 + leaderIdx) % Object.keys(AI_DOCTRINES).length]
                    : AI_DOCTRINES.AGGRESSOR;
    const players = g.players.map((p) => ({
        code: FACTIONS[p.factionId].code,
        doctrine: p.doctrine?.name,
        leaderIdx: p.leaderIdx,
        opening: p.opening,
        build: {},
        up: {},
        l3: {},
        fires: {},
        linked: 0,
        active: 0,
        intercepts: 0,
        minutes: [],
        damage: 0,
    }));
    function watch(k, fn) {
        const prior = g[k].bind(g);
        g[k] = (...args) => fn(prior, ...args);
    }
    watch('buildStructure', (old, t, k, id, ...a) => {
        const ok = old(t, k, id, ...a);
        if (ok) add(players[id - 1].build, k);
        return ok;
    });
    watch('upgradeStructure', (old, t, ...a) => {
        const ok = old(t, ...a);
        if (ok) {
            const p = players[t.owner - 1];
            add(p.up, t.structure.type);
            if (t.structure.level === 2) add(p.l3, t.structure.type);
        }
        return ok;
    });
    watch('spawnProjectile', (old, t, d, o) => {
        const a = old(t, d, o);
        const s = g.projectiles.at(-1),
            p = players[s.owner - 1];
        s.auditKey = t.structure?.type ?? 'other';
        add(p.fires, s.auditKey);
        if (s.auditKey === 'SU' && g.formationActive(t)) p.linked++;
        return a;
    });
    watch('_applyDamage', (old, s, t, ...a) => {
        const p = players[s.owner - 1],
            prev = g.players[s.owner - 1].stats.damageDealt;
        const r = old(s, t, ...a);
        if (s.auditKey === 'SU') p.damage += g.players[s.owner - 1].stats.damageDealt - prev;
        return r;
    });
    const rec = {
        style,
        seed,
        mode: g.victoryConfig.mode,
        players,
        crossings: [],
        thresholds: {},
        maxShots: 0,
        leadChanges: 0,
        firstLead: 0,
    };
    let leader = 0;
    for (let i = 0; i <= seconds && !g.ended; i++) {
        g.update(i * 1000, updateAI);
        rec.maxShots = Math.max(rec.maxShots, g.projectiles.length);
        for (const p of g.players) {
            const target = players[p.id - 1];
            if (g._structureTiles.some((t) => t.owner === p.id && t.structure?.type === 'SU' && g.formationActive(t)))
                target.active++;
            target.intercepts = p.stats.signatureBlocks || 0;
            target.kills = p.stats.structuresDestroyed;
            target.damage = Math.round(target.damage * 100) / 100;
            if (i % 30 === 0) target.minutes.push([i, target.kills, Math.round(p.gold), p.missiles]);
            if (!Number.isFinite(p.gold + p.missiles)) throw Error('Nonfinite economy');
        }
        if (n === 2) {
            const totals = g.ferry ? g.ferry.control : players.map((p) => p.kills);
            const current = totals[0] === totals[1] ? 0 : totals[0] > totals[1] ? 1 : 2;
            if (current) {
                rec.firstLead ||= current;
                if (leader && leader !== current) rec.leadChanges++;
                leader = current;
            }
        }
        for (const k of [5, 15, 25, 40]) {
            const win = g.players.filter((p) => p.stats.structuresDestroyed >= k);
            if (win.length && !rec.thresholds[k])
                rec.thresholds[k] = [i, win.length > 1 ? 0 : win[0].id, ...players.map((p) => p.kills)];
        }
    }
    rec.end = g.gameTime / 1000;
    rec.result = g.draw ? 'draw' : g.winner;
    rec.crossings = g.ferry?.results || [];
    console.log(JSON.stringify(rec));
}
const name = process.argv[2] || 'all';
for (const style of ['ferry_run', 'inland_sea', 'pangaea']) {
    if (!['all', style, 'duels'].includes(name) || (name === 'duels' && style === 'ferry_run')) continue;
    const { seed, radius } = DUEL_MAPS[style];
    for (let i = 0; i < 7; i++)
        for (const order of [
            [i, i + 7],
            [i + 7, i],
        ])
            fixture(style, seed, radius, 2, order, 1, (2 * i + 8) % 3, style === 'ferry_run' ? 225 : 150);
}
if (name === 'blitz')
    for (let i = 0; i < 7; i++)
        for (const order of [
            [i, i + 7],
            [i + 7, i],
        ])
            fixture(
                DUEL_MAPS.short_blitz.style,
                DUEL_MAPS.short_blitz.seed,
                DUEL_MAPS.short_blitz.radius,
                2,
                order,
                1,
                (2 * i + 8) % 3,
                150
            );
if (name === 'ferry-varied')
    for (let i = 0; i < 7; i++)
        for (const order of [
            [i, 13 - i],
            [13 - i, i],
        ])
            fixture('ferry_run', 6, 18, 2, order, 0, i % 3, 225);
if (name === 'islands')
    for (const seed of [17, 42])
        fixture('archipelago', seed, getEffectiveMapRadius('medium', 4), 4, null, null, null, 120);
if (['all', 'mixed'].includes(name))
    for (const seed of [17, 42])
        for (const style of ['pangaea', 'continents', 'archipelago'])
            fixture(style, seed, getEffectiveMapRadius('medium', 4), 4, null, null, null, 120);
