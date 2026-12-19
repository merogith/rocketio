import { Hex } from './hexGrid.js';
import { UNIT_STATS } from './constants.js';
import { RULES } from './commands.js';
export function initReview(g, enabled) {
    // Only the current game's highlights are retained. The optional series has no identity or session fields.
    const { seed, style, aiDifficulty, humanId, victoryConfig, humanFactionId, humanLeaderIdx, swap } =
        g.recording.setup;
    g.review = {
        next: 0,
        turn: null,
        two: false,
        firstHit: null,
        breakthrough: false,
        last: [],
        metrics: enabled
            ? {
                  rules: RULES,
                  seed,
                  style,
                  aiDifficulty,
                  humanId,
                  victoryConfig,
                  humanFactionId,
                  humanLeaderIdx,
                  swap,
                  balanced: g.recording.setup.balanced,
                  seats: g.recording.setup.seats,
                  playerCount: g.playerCount,
                  diplomacy: g.diplomacyEnabled,
                  events: [],
                  samples: [],
                  frames: {},
              }
            : null,
    };
}
export function event(g, kind, t, detail = 0) {
    const r = g.review;
    if (!r || !t) return;
    const ms = Math.round(g.gameTime),
        s = t.structure;
    const e = { ms, kind, q: t.q, r: t.r, unit: s?.type, level: s?.level, detail };
    if ((kind === 'hit' || kind === 'splash') && !r.firstHit) r.firstHit = e;
    if (kind === 'drain') r.breakthrough = true;
    if (['loss', 'destroy', 'crossing', 'drain', 'breach'].includes(kind)) r.turn = e;
    if (r.metrics && r.metrics.events.length < 20000) r.metrics.events.push(e);
}
export function sampleReview(g) {
    const r = g.review;
    if (!r || (g.gameTime < r.next && !g.ended)) return;
    if (g.ended && r.finished) return;
    r.finished = g.ended;
    g._ensureIndex();
    r.next = g.gameTime + 950;
    if (g.ferry) {
        if (g.ferry.owners[0] === 1 && g.ferry.owners[1] === 1 && !g.ferry.overtime) r.two = true;
        if (g.ferry.results.length > r.last.length) {
            r.last = g.ferry.results.slice();
            event(g, 'crossing', g.ferry.piers[2], r.last.at(-1).points);
        }
    }
    const m = r.metrics;
    if (!m || m.samples.length >= 3600) return;
    const p = g.players[0],
        holds = {},
        roles = {},
        own = g._structureTiles.filter((t) => t.owner === 1),
        seen = g._structureTiles.filter((t) => t.owner !== 1 && g.isVisibleTo(t, 1));
    for (const t of own) {
        const k = t.structure.type,
            v = t.structure.stats;
        const a = (roles[k] ??= { sites: 0, inSupply: 0, covered: 0, inSight: 0, active: 0 });
        a.sites++;
        if (g.isInSupply(t, 1)) a.inSupply++;
        if (v.radius) a.covered += own.filter((x) => x !== t && Hex.distance(x, t) <= v.radius).length;
        if (v.vision) a.inSight += seen.filter((x) => Hex.distance(x, t) <= v.vision).length;
        if ((t.structure.level === 2 || k === 'SU') && g.formationActive(t)) a.active++;
        if (v.damage) {
            const key = g.fireStatus(t).split(' · ')[0];
            holds[key] = (holds[key] || 0) + 1;
            if (m.firstTarget == null && g.autoTarget(t, g.displayRange(t))) m.firstTarget = Math.round(g.gameTime);
        }
    }
    m.samples.push({
        t: Math.round(g.gameTime),
        speed: g.speedMultiplier,
        score: g.players.map((x) => x.stats.structuresDestroyed),
        sight: p.fogVisible.size,
        seen: seen.length,
        roles,
        holds,
        missiles: p.missiles,
        damage: p.stats.damageDealt,
        blocks: p.stats.missilesIntercepted,
        piers: g.ferry?.owners.slice(),
        publicTime: g.ferry?.control.slice(),
    });
}
export function summarize(g) {
    const r = g.review,
        p = g.players[0],
        f = g.ferry,
        win = g.winner === 1 || g.coWinners?.includes(1);
    const medals = [];
    if (win && r.two) medals.push('Both shores');
    if (win && r.breakthrough && !r.launcherLost) medals.push('Clean breach');
    if (win && p.stats.missilesIntercepted >= 12) medals.push('Night watch');
    const e = r.turn || r.firstHit;
    const name = UNIT_STATS[e?.unit]?.name || 'site';
    const when = e
        ? Math.floor(e.ms / 60000) + ':' + String(Math.floor(e.ms / 1000) % 60).padStart(2, '0') + ' · '
        : '';
    const moment = e
        ? when +
          {
              crossing: 'Crossing ended ' + (Array.isArray(e.detail) ? e.detail.join('–') : ''),
              destroy: 'You destroyed a rival ' + name,
              loss: 'You lost a ' + name,
              drain: 'Your shot drew the last charge',
              splash: 'Your first splash hit landed',
              hit: 'Your first hit landed',
              breach: 'Your defense ran out of charges',
          }[e.kind]
        : '';
    const result = f
        ? f.results.map((a, i) => 'R' + (i + 1) + ' ' + a.points.join('–')).join(' · ') +
          (f.overtime ? ' · Overtime ' + Math.max(...f.control) + '/10s' : '')
        : '';
    return { moment, result, medals, focus: e || g.grid.starts[0], stamp: e?.ms ?? g.gameTime };
}
