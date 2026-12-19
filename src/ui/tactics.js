import { Hex } from '../core/hexGrid.js';
import { unitLevel } from '../core/unitLevel.js';
import { pairing } from './fieldGuide.js';
import { crossingText } from '../core/ferry.js';
export function clock(ms) {
    const t = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}
export function objective(g) {
    const id = g.humanId,
        p = g.players[id - 1],
        { mode, param } = g.victoryConfig;
    if (g.ferry) return crossingText(g.ferry, id);
    const rivals = g.players.filter((a) => a !== p && !g.defeated.has(a.id));
    if (mode === 'blitz')
        return (
            'Blitz · ' +
            p.stats.structuresDestroyed +
            '/' +
            (param || 25) +
            '   |   Top rival ' +
            Math.max(0, ...rivals.map((a) => a.stats.structuresDestroyed))
        );
    if (mode === 'domination')
        return (
            'Domination · ' +
            Math.floor((100 * p.landCount) / g.grid.landTileCount) +
            '% of ' +
            Math.round((param || 0.6) * 100) +
            '%  ·  ' +
            Math.max(0, Math.ceil(g.grid.landTileCount * (param || 0.6)) - p.landCount) +
            ' land needed'
        );
    if (mode === 'regime_change')
        return (
            'Regime Change · ' +
            rivals.reduce((n, a) => n + (g._govCount[a.id - 1] || 0), 0) +
            ' enemy Governments left'
        );
    if (mode === 'last_stand')
        return 'Last Stand · Protect a Government for ' + clock((param || 10) * 60000 - g.gameTime);
    return (
        'Conquest · ' +
        rivals.length +
        ' rival' +
        (rivals.length === 1 ? '' : 's') +
        ' left  ·  ' +
        (!g._govCount[id - 1]
            ? 'Rebuild your Government'
            : g.diplomacyEnabled && g.playerCount > 2
              ? 'Survive alone or with allies'
              : 'Take all rival territory')
    );
}
export function forecast(g, id, newUnit = null) {
    let prod = 0,
        need = 0;
    g._ensureIndex();
    for (const t of g._structureTiles) {
        if (t.owner !== id || t.contested) continue;
        const s = t.structure.stats,
            eff = g.effFor(t);
        if (s.produceInterval) prod += (30000 * (s.missilesProduced || 1)) / (s.produceInterval * eff);
        if (s.missilesPerShot && s.interval) need += (30000 * s.missilesPerShot) / (s.interval * eff);
    }
    if (newUnit?.missilesPerShot) need += (30000 * newUnit.missilesPerShot) / newUnit.interval;
    if (newUnit?.produceInterval) prod += (30000 * newUnit.missilesProduced) / newUnit.produceInterval;
    return '30s est. +' + prod.toFixed(1) + ' / −' + need.toFixed(1) + ' missiles at full fire';
}
export function preview(g, t, k, id = g.humanId) {
    if (!t || !k) return '';
    if (!g.isVisibleTo(t, id) && t.owner !== id) return 'Outside sight · scout here first';
    const test = g.buildPreview(t, k, id);
    if (!test.ok) return test.reason;
    const p = g.players[id - 1],
        v = unitLevel(k, 0, p.factionId),
        a = [];
    g._ensureIndex();
    const friendly = g._structureTiles.filter((x) => x.owner === id);
    const area = g.grid.getTilesInRadius(t, Math.min(v.radius || v.range || v.vision || 3, 12));
    const pair = pairing(k, p.factionId);
    if (v.damage) {
        const seen = g._structureTiles.filter((x) => g.canTarget({ q: t.q, r: t.r, owner: id }, x, v.range));
        a.push(seen.length ? seen.length + ' visible in range' : 'No visible target · try the frontier');
        if (v.preStock) a.push(v.preStock + ' volleys');
        if (!v.preStock && !v.missilesPerShot && !v.goldPerShot) a.push('No ammo cost');
        if (v.interceptable === false) a.push('Bypasses air defense');
        if (v.icbm) a.push('Blast hits adjacent hexes');
        if (v.goldPerShot) a.push('$' + v.goldPerShot + ' per volley');
    } else if (v.rechargeInterval || v.lifetimeShots) {
        a.push(
            friendly.filter((x) => Hex.distance(t, x) <= v.range).length +
                ' allies covered · ' +
                (v.chargeCap || v.lifetimeShots) +
                ' charges' +
                (v.lifetimeShots ? ' · no refill' : v.ballisticOnly ? ' · rockets only' : '')
        );
    } else if (k === 'RC') {
        const newly = area.filter((x) => !g.isVisibleTo(x, id));
        const ready = friendly.filter(
            (x) => x.structure.stats.damage && newly.some((n) => Hex.distance(n, x) <= g.displayRange(x))
        );
        a.push(newly.length + ' new hexes in sight · ' + ready.length + ' weapons can reach them');
    } else if (k === 'USA_OFF')
        a.push(
            friendly.some(
                (x) => x.structure.type === 'RL' && !x.structure.link && !x.contested && Hex.distance(t, x) <= v.range
            )
                ? 'Links one regular launcher'
                : 'Needs a regular Rocket Launcher'
        );
    if (k === 'EW')
        a.push(
            '−' +
                Math.round(100 * (1 - v.ewDmgMult)) +
                '% incoming damage · ' +
                friendly.filter((x) => Hex.distance(x, t) <= v.range).length +
                ' sites'
        );
    if (k === 'BUNK') {
        const draws = g._structureTiles.filter(
            (x) =>
                x.owner !== id &&
                g.isVisibleTo(x, id) &&
                !g.areAllied(x.owner, id) &&
                x.structure.stats.damage &&
                Hex.distance(x, t) <= x.structure.stats.range &&
                friendly.every((a) => Hex.distance(x, a) >= Hex.distance(x, t))
        );
        a.push('Closest or tied for ' + draws.length + ' visible weapons');
    }
    if (k === 'TH')
        a.push('Base +$' + (v.tradeBase + Math.max(0, g._govCount[id - 1] - 1) * v.tradePerGov).toFixed(1) + '/s');
    if (v.radius) {
        const cells = area.filter((x) => k !== 'PT' || !x.buildable);
        const claim = cells.filter((x) => !x.lamp && (!g.isVisibleTo(x, id) || (!x.owner && !x.contested)));
        a.push(
            'Up to ' +
                claim.length +
                ' new ' +
                (k === 'PT' ? 'water' : 'territory') +
                ' hexes · ' +
                friendly.filter((x) => area.includes(x)).length +
                ' allies supplied'
        );
        if (k === 'PT' && g.ferry) {
            const hit = g.ferry.piers.filter(
                (lamp, i) => (g.ferry.overtime ? i === 2 : i < 2) && Hex.distance(t, lamp) <= v.radius
            );
            a.unshift(hit.length ? hit.map((l) => l.name).join(' + ') + ' in reach' : 'No active pier · move closer');
        }
        if (k === 'G' || k === 'PT') {
            const gov = k === 'G',
                prior = gov ? g._buildGovGoldSources() : g._buildPortGoldSources();
            const after = [
                ...prior,
                { kind: 'G', tile: t, owner: id, radius: v.radius, level: 0, rate: v.seaGoldPerTile },
            ];
            const fun = gov ? g._stackedTileGovIncome.bind(g) : g._stackedPortSeaIncome.bind(g);
            let delta = 0;
            for (const x of cells) {
                if (
                    (g.isVisibleTo(x, id) && (x.contested || (x.owner && x.owner !== id))) ||
                    (gov && !g._incomeTileEligible(x))
                )
                    continue;
                const temp = { ...x, owner: id };
                delta += fun(temp, after) - fun(temp, prior);
            }
            a.push('Est. +$' + delta.toFixed(1) + '/s' + (gov ? ' after 5s' : ''));
        }
    }
    if (pair) a.push((k === 'SU' ? '' : 'L3 ') + (g.formationActive(t, k, 2, id) ? '✓ ' : '') + pair);
    if (v.missilesPerShot || v.produceInterval) a.push(forecast(g, id, v));
    if (!a.length) a.push('Sight ' + v.vision);
    if (p.factionId === 0 && p.leaderIdx === 0 && !p.grantPaid && (k === 'TH' || k === 'MF')) {
        const other = k === 'TH' ? 'MF' : 'TH';
        a.push(
            Hex.distance(t, g.grid.starts[id - 1]) <= 9
                ? p.projects?.[other]
                    ? 'Completes $80 grant'
                    : 'Grant also needs ' + (other === 'MF' ? 'a new Factory' : 'a Trade Hub')
                : 'Outside grant district'
        );
    }
    if (!v.radius && !g.isInSupply(t, id)) a.push('Outside supply');
    return a.join(' · ');
}
