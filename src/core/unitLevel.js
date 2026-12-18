import { UNIT_STATS } from './constants.js';
import { getFaction } from '../data/factions.js';

// Two national signatures are point defenses. Prices, health and sight match
// other signatures, but they have independent magazines and no attack order.
const defensive = {};
for (const code of ['KSA', 'ITA']) {
    defensive[code] = UNIT_STATS.SU.levels.map(({ id, hp, cost, vision }, i) => ({
        id,
        hp,
        cost,
        vision,
        range: i + 4,
        chargeCap: i + 1,
        missilesRecharged: 1,
        rechargeInterval: [13000, 10000, 7500][i],
        interceptRefundGold: code === 'KSA' && i === 2 ? 10 : 0,
    }));
}
export function unitLevel(type, level, factionId) {
    if (type === 'SU') {
        const battery = defensive[getFaction(factionId).code];
        if (battery) return battery[level];
    }
    return UNIT_STATS[type]?.levels?.[level];
}
