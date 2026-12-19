import { Hex } from '../core/hexGrid.js';
import { GAME_CONFIG, UNIT_STATS } from '../core/constants.js';
import { unitLevel } from '../core/unitLevel.js';
import { getFaction } from '../data/factions.js';
import { formation } from '../data/formations.js';

const distance = Hex.distance;
// The order is a preference. Availability, targets, stock and costs are checked again every time.
const plans = {
    USA: ['Spot and strike', 'RL', 'GND', 'DEF', 'RC'],
    RUS: ['Bunker line', 'DEF', 'RL', 'OFF', 'MF'],
    CHN: ['Factory district', 'DEF', 'GND', 'RL', 'MF'],
    JPN: ['Coastal garrison', 'OFF', 'DEF', 'B', 'NAV'],
    TUR: ['Swarm screen', 'OFF', 'DEF', 'D', 'AB'],
    IRN: ['Magazine rush', 'DEF', 'GND', 'M', 'OFF'],
    FIN: ['Reserve flank', 'GND', 'OFF', 'B', 'RC'],
    IDN: ['Island chain', 'NAV', 'DEF', 'OFF', 'PT'],
    SUI: ['Fortified district', 'GND', 'OFF', 'BUNK', 'B'],
    KSA: ['Layered defense', 'OFF', 'DEF', 'RL', 'AAS'],
    POL: ['First strike', 'DEF', 'OFF', 'B', 'GND'],
    VNM: ['Hidden flank', 'OFF', 'DEF', 'RC', 'GND'],
    GBR: ['Air corridor', 'AB', 'DEF', 'GND', 'MF'],
    ITA: ['Escort group', 'DEF', 'NAV', 'B', 'OFF'],
};
export function threatRole(s) {
    if (s.stats?.rechargeInterval) return 'AAS';
    if (s.type === 'SU') return s.stats?.damage ? 'SU' : 'support';
    if (s.type.includes('_') && s.stats?.damage) return s.stats.interceptable === false ? 'B' : 'RL';
    return s.type;
}
export function planFor(p) {
    const code = getFaction(p.factionId).code;
    return (p.plan ??= {
        code,
        style: plans[code][0],
        signatures: 0,
        links: 0,
        next: 0,
        watch: 0,
        step: 0,
        nextPier: 0,
        pier: (p.opening + p.leaderIdx + p.factionId) % 2,
        deployments: 0,
    });
}
function selectSite(g, p, s, type, near = null, reach = 0) {
    const stats = unitLevel(type, 0, p.factionId),
        home = g.grid.starts[p.id - 1],
        port = type === 'PT',
        nav = type.endsWith('_NAV') || ['AF', 'DDG', 'SSG', 'CV'].includes(type);
    const vulnerable = s.visibleEnemies.filter((t) => t.structure);
    const rear = type.endsWith('_ECO') && !['VNM_ECO', 'POL_ECO', 'JPN_ECO'].includes(type);
    const friendly = s.structures;
    const f = g.ferry;
    let best = null,
        high = -Infinity;
    // If a formation needs water, save a legal partner site before committing the signature.
    const partner = type === 'SU' && !f ? formation('SU', getFaction(p.factionId).code) : null;
    const waterSites =
        partner && ['PT', 'AF'].includes(partner[0])
            ? s.emptyOwn.filter((t) => g.buildPreview(t, partner[0], p.id, 0, true).ok)
            : [];
    const focus = f ? f.piers[f.overtime ? 2 : p.plan.pier] : null;
    for (const t of s.emptyOwn) {
        if (
            t.structure ||
            t.contested ||
            t.lamp ||
            (!nav && !t.buildable) ||
            !g.buildPreview(t, type, p.id, 0, true).ok
        )
            continue;
        if (near && distance(t, near) > reach) continue;
        let nearest = Infinity,
            hits = 0;
        for (const e of vulnerable) {
            const d = distance(t, e);
            nearest = Math.min(nearest, d);
            if (d <= stats.range) hits++;
        }
        const dist = distance(t, home),
            front = focus
                ? 12 - distance(t, focus)
                : dist + (t.q - home.q) * s.enemyDirQ * 0.6 + (t.r - home.r) * s.enemyDirR * 0.6;
        let score = rear ? -dist : front;
        if (!rear && Number.isFinite(nearest)) score += Math.max(-12, 10 - Math.abs(nearest - (stats.range || 4))) * 2;
        if (hits && stats.damage) score += 40 + Math.min(5, hits) * 2;
        if (type === 'SU' && g.formationActive(t, 'SU', 0, p.id)) score += 12;
        if (waterSites.length && waterSites.some((a) => a !== t && distance(t, a) <= partner[1])) score += 23;
        if (stats.rechargeInterval) score += friendly.filter((a) => distance(t, a) <= stats.range).length * 2;
        if (port || nav || type === 'IDN_ECO' || type === 'VNM_ECO') score += g.isCoastalLand(t) ? 9 : 0;
        if (port || type === 'IDN_ECO') score += g.grid.getTilesInRadius(t, 3).filter((a) => !a.buildable).length;
        if (near) score -= distance(t, near) * 2;
        if (!g.isInSupply(t, p.id)) score -= 5;
        if (type === 'ITA_GND') score += 6 * g._countFriendlyAdjGroundUnits(t, p.id);
        if (type === 'JPN_GND' && g._countFriendlyAdjTiles(t, p.id) >= 2) score += 12;
        if (type === 'FIN_ECO' && friendly.every((a) => distance(t, a) > 1)) score += 12;
        if (type === 'USA_OFF' || type === 'GBR_ECO' || type === 'CHN_ECO' || type === 'RUS_ECO') {
            const link = type === 'USA_OFF' ? 'RL' : 'MF';
            if (s.ownByType[link]?.some((a) => distance(t, a) <= 1)) score += 25;
        }
        if (score > high) {
            high = score;
            best = t;
        }
    }
    return best;
}
export function nationalSite(g, p, s, type) {
    return selectSite(g, p, s, type);
}
function pierOrder(g, p, s, plan, time) {
    const f = g.ferry;
    if (!f || time < plan.nextPier) return false;
    // Split the lanes on a stalemate. Continue to defend a lead instead of buying a redundant Port.
    if (!f.overtime && f.owners[0] === 0 && f.owners[1] === 0 && f.tick >= 12) {
        plan.pier = (p.id - 1 + f.round) % 2;
    }
    const candidates = f.overtime ? [2] : [plan.pier, 1 - plan.pier];
    const ports = s.ownByType.PT || [];
    // Prefer an uncovered route. If losing, try to take back the contested route.
    const target = candidates.find((i) => f.owners[i] !== p.id);
    if (target == null) {
        plan.nextPier = time + 1800;
        return false;
    }
    const lamp = f.piers[target];
    const nearby = ports.filter((t) => distance(t, lamp) <= t.structure.stats.radius && !t.contested);
    const t = selectSite(g, p, s, 'PT', lamp, 4);
    let improve = nearby.filter((a) => a.structure.level < 2).sort((a, b) => distance(a, lamp) - distance(b, lamp))[0];
    const behind = f.overtime || f.score[p.id - 1] < f.score[2 - p.id] || f.control[p.id - 1] + 6 < f.control[2 - p.id];
    // Challenge a lead with a second route while the opponent is busy upgrading.
    // Save at most one Port's price, once every 20 seconds, unless home is threatened.
    if (t && (!nearby.length || (behind && nearby.length === 1))) improve = null;
    if (
        behind &&
        t &&
        nearby.length < 3 &&
        !improve &&
        p.gold < UNIT_STATS.PT.levels[0].cost &&
        time >= (plan.retryHarbor || 0) &&
        !s.ownByType.G?.some((a) => a.hp < a.maxHp * 0.6)
    ) {
        plan.saveHarbor ??= time;
        if (time - plan.saveHarbor < 9000) return true;
        plan.saveHarbor = null;
        plan.retryHarbor = time + 11000;
    }
    if (!behind || p.gold >= UNIT_STATS.PT.levels[0].cost) plan.saveHarbor = null;
    if ((!t && !improve) || nearby.length >= 3) {
        plan.pier = 1 - plan.pier;
        plan.nextPier = time + 3500;
        return false;
    }
    const price = improve
        ? Math.floor(UNIT_STATS.PT.levels[improve.structure.level + 1].cost * GAME_CONFIG.UPGRADE_COST_MULT)
        : UNIT_STATS.PT.levels[0].cost;
    if (price > p.gold) {
        plan.nextPier = time + 600;
        return time < 6000 || reserve(p, plan, 'pier', price, time, 5500);
    }
    const ok = improve ? g.upgradeStructure(improve) : g.buildStructure(t, 'PT', p.id);
    plan.nextPier = time + (ok ? 6500 : 1600);
    plan.pier = 1 - plan.pier;
    return ok;
}
// A short commitment prevents the cheapest available unit winning every auction.
// If the planned purchase stays out of reach, let the rest of the AI take over.
function reserve(p, plan, key, price, time, window = 3000) {
    if (!p.goldRate || price > p.gold + (p.goldRate * window) / 1000) return false;
    if (plan.saving !== key) {
        plan.saving = key;
        plan.until = time + window;
    }
    return time < plan.until;
}
// With no contact, explore along a connected stretch of water. Only visible neutral land is a legal landing.
function islandOrder(g, p, s, time, plan) {
    if (
        !['archipelago', 'japan', 'british_isles', 'caribbean'].includes(g.grid.style) ||
        time < 6500 ||
        time < (plan.islandAt || 0)
    )
        return false;
    plan.islandAt = time + 2200;
    const home = g.grid.starts[p.id - 1],
        dest = g.grid.starts
            .filter((a, i) => i !== p.id - 1 && !g.defeated.has(i + 1) && !g.areAllied(p.id, i + 1))
            .sort((a, b) => distance(a, home) - distance(b, home))[0];
    if (!dest) return false;
    const near = (a, b) => distance(a, dest) - distance(b, dest);
    const order = (t, k) => {
        if (!t) return false;
        const ok = k ? g.buildStructure(t, k, p.id) : g.upgradeStructure(t);
        if (ok) {
            plan.landings = (plan.landings || 0) + 1;
            return true;
        }
        const cost = k
            ? UNIT_STATS[k].levels[0].cost
            : Math.floor(
                  UNIT_STATS[t.structure.type].levels[t.structure.level + 1].cost * GAME_CONFIG.UPGRADE_COST_MULT
              );
        if (p.gold < cost && reserve(p, plan, k || 'fleet', cost, time, 3600)) {
            plan.islandAt = time + 300;
            return true;
        }
        return false;
    };
    const port = s.ownByType.PT?.slice().sort(near)[0];
    const own = s.emptyOwn.filter((t) => !t.contested).sort(near);
    const ships = own.filter((t) => !t.buildable);
    const coast = own.find((t) => t.buildable && g.isCoastalLand(t));
    const seen = s.visibleEnemies.filter((t) => t.structure);
    if (seen.length) {
        const targets = ships.find((t) => seen.some((a) => distance(t, a) <= 6));
        if (targets && (s.ownByType.DDG?.length || 0) < 3 && p.missiles > 1) return order(targets, 'DDG');
        if (
            port &&
            seen.some((a) => distance(a, port) <= 10) &&
            !(s.ownByType.AAS || []).some((a) => distance(a, port) <= 4)
        )
            return order(
                own.find((t) => t.buildable && distance(t, port) <= 4),
                'AAS'
            );
        return false;
    }
    if (
        own[0] &&
        own[0].buildable &&
        (!s.ownByType.RC?.length ||
            distance(own[0], dest) + 4 < Math.min(...s.ownByType.RC.map((t) => distance(t, dest))))
    )
        return order(own[0], 'RC');
    const neutral = [...g.grid.tiles.values()]
        .filter((t) => t.buildable && t.owner == null && !t.contested && g.isVisibleTo(t, p.id) && !t.structure)
        .sort(near)[0];
    const foot = s.structures.filter((t) => t.buildable).sort(near)[0];
    if (
        foot?.structure.type === 'M' &&
        foot.structure.level < 2 &&
        !foot.contested &&
        distance(foot, dest) + 3 < distance(home, dest)
    )
        return order(foot, null);
    if (
        neutral &&
        foot &&
        distance(neutral, dest) + 2 < distance(foot, dest) &&
        g.buildPreview(neutral, 'M', p.id, 0, true).ok
    )
        return order(neutral, 'M');
    if (coast && (!port || distance(coast, dest) + 4 < distance(port, dest))) return order(coast, 'PT');
    if (port && port.structure.level < 2 && !port.contested) return order(port, null);
    const scout = s.ownByType.RC?.slice().sort(near)[0];
    if (scout && scout.structure.level < 2) return order(scout, null);
    const carrier = s.ownByType.CV?.slice().sort(near)[0];
    if (ships[0] && (!carrier || distance(ships[0], dest) + 5 < distance(carrier, dest))) return order(ships[0], 'CV');
    if (carrier && carrier.structure.level < 2) return order(carrier, null);
    return false;
}
export function tryPlan(g, p, s, time) {
    if (g.training || g.campaign) return false;
    const plan = planFor(p),
        code = plan.code,
        units = s.ownByType;
    if (pierOrder(g, p, s, plan, time) || islandOrder(g, p, s, time, plan)) return true;
    if (time < plan.next) return false;
    const has = (k) => units[k]?.length || 0;
    const naval = !!s.emptyOwn.find((t) => !t.buildable && !t.contested);
    const [mate, radius] = formation('SU', code);
    const sig = units.SU?.find((t) => !t.contested);
    const local = s.visibleEnemies.some((t) => t.structure);
    const navy = code + '_NAV';
    const buy = (type, near = null, reach = 0, delay = 3500) => {
        const stats = unitLevel(type, 0, p.factionId);
        if (!stats) return false;
        if (p.gold < stats.cost) {
            if (reserve(p, plan, type, stats.cost, time)) return true;
            return false;
        }
        const pos = selectSite(g, p, s, type, near, reach);
        if (!pos || !g.buildStructure(pos, type, p.id)) return false;
        plan.saving = null;
        plan.next = time + delay;
        plan.deployments++;
        if (type === 'SU') plan.signatures++;
        if ((type === 'SU' && g.formationActive(pos)) || (sig && g.formationActive(sig) && type === mate)) plan.links++;
        return true;
    };
    const defend = code === 'ITA' || code === 'KSA';
    if (
        !sig &&
        (plan.signatures === 0 || time >= plan.rebuild) &&
        (defend || local || s.frontier.length || naval || g.ferry)
    ) {
        const prior = plan.signatures;
        if (buy('SU', null, 0, 1100)) {
            if (plan.signatures > prior) plan.rebuild = time + 14000;
            return true;
        }
    }
    if (sig && !g.formationActive(sig) && !['alone', 'shore'].includes(mate) && time >= (plan.tryMate || 0)) {
        if (buy(mate, sig, radius, 2200)) return true;
        plan.tryMate = time + 18000;
    }
    if (code === 'USA' && has('USA_OFF') && !has('RL') && buy('RL', null, 0, 4000)) return true;
    if (time < 11500) {
        plan.next = time + 2000;
        return false;
    }
    if (!local && naval && !has(navy) && time > 12000 && buy(navy)) return true;
    if (!local && !has('RC') && buy('RC')) return true;
    const elite = s.structures
        .filter(
            (t) =>
                !t.contested &&
                t.structure.level < 2 &&
                (t.structure.type === 'SU' || t.structure.type.startsWith(code + '_'))
        )
        .sort((a, b) => {
            const merit = (t) =>
                (t.structure.type === 'SU' ? 4 : 0) +
                t.structure.level +
                Number(g.formationActive(t, t.structure.type, 2, p.id)) * 2 +
                Number(t.structure.stats.damage && g.autoTarget(t, g.displayRange(t)) != null) * 4;
            return merit(b) - merit(a);
        });
    if (time >= (plan.improve || 12000) && elite.length) {
        const t = elite[0],
            k = t.structure.type,
            cost = Math.floor(UNIT_STATS[k].levels[t.structure.level + 1].cost * GAME_CONFIG.UPGRADE_COST_MULT);
        if (p.gold < cost && reserve(p, plan, 'upgrade', cost, time)) return true;
        if (p.gold >= cost && g.upgradeStructure(t)) {
            plan.saving = null;
            plan.improve = time + (t.structure.level === 1 ? 6500 : 14000);
            plan.next = time + 2100;
            return true;
        }
    }
    const options = plans[code].slice(1);
    for (let i = 0; i < options.length; i++) {
        const index = (plan.step + p.opening + p.leaderIdx) % options.length;
        const slot = options[index],
            type = ['OFF', 'DEF', 'NAV', 'GND', 'ECO'].includes(slot) ? code + '_' + slot : slot;
        if (
            has(type) < (slot === 'GND' || slot === 'NAV' || slot === 'RL' ? 3 : 1) &&
            (slot !== 'NAV' || naval || code === 'POL') &&
            buy(type, null, 0, 6500)
        ) {
            if (plan.saving === null) plan.step++;
            return true;
        }
        plan.step++;
    }
    if (local && has('SU') < 2 && !defend && buy('SU', null, 0, 10000)) return true;
    plan.next = time + 4000;
    return false;
}
