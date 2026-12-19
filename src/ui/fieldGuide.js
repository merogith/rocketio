import { unitLevel } from '../core/unitLevel.js';
import { UNIT_STATS as U, GAME_CONFIG as C } from '../core/constants.js';
import { FACTIONS, describeModsList, getPlayerMods } from '../data/factions.js';
import { formation } from '../data/formations.js';
import { NOTES } from '../data/unitNotes.js';
import { unitMark } from '../render/marks.js';
import { getLeaderPerkText } from './factionsDisplay.js';
import license from './flags/LICENSE.txt?raw';

const files = import.meta.glob('./flags/*.svg', { eager: true, query: '?raw', import: 'default' });
const codes = 'us ru cn jp tr ir fi id ch sa pl vn gb it'.split(' ');
const flags = codes.map(
    (c) =>
        'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(files['./flags/' + c + '.svg']).replaceAll("'", '%27')
);
export const flag = (fi) => `<img class="country-flag" alt="${FACTIONS[fi].name}" src="${flags[fi]}">`;
export function portrait(fi, li) {
    const sheet = Math.floor(fi / 5),
        col = fi % 5;
    return `<span role="img" aria-label="${FACTIONS[fi].leaders[li].name}" class="leader-print sheet-${sheet + 1}" style="background-position:${(col * 100) / (sheet === 2 ? 3 : 4)}% ${li * 50}%"></span>`;
}
const groups = {
    Economy: ['G', 'MF', 'TH', 'PT'],
    Defense: ['AAS', 'EW', 'BUNK', 'RC'],
    Strike: ['RL', 'AB', 'ICBM'],
    Ground: ['B', 'M', 'D'],
    Fleet: ['DDG', 'AF', 'SSG', 'CV'],
};
const roles = { eco: 'Economy', def: 'Defense', off: 'Strike support', gnd: 'Ground', nav: 'Fleet' };
export const roster = (fi) => [
    'SU',
    ...Object.keys(U).filter((k) => U[k].factionCode === FACTIONS[fi].code),
    ...Object.values(groups).flat(),
];
export const unitName = (id, fi) => (id === 'SU' ? FACTIONS[fi].specialName : U[id].name);
export function placement(id) {
    if (id === 'M') return 'Visible friendly or neutral land';
    if (id === 'PT') return 'Your coastal land';
    if (id === 'POL_NAV') return 'Your water or coastal land';
    if (id === 'SUI_NAV') return 'Your water within 4 hexes of your land';
    return groups.Fleet.includes(id) || U[id].category === 'nav' ? 'Your water' : 'Your land';
}
export function pairing(id, fi) {
    const rule = formation(id, FACTIONS[fi].code);
    if (!rule) return '';
    const [k, r, axis, n] = rule;
    const place =
        {
            alone: 'with no friendly unit next to it',
            shore: 'on coastal land',
            coast: 'within 2 hexes of your land',
            shoreline: 'beside your land',
            deep: 'in deep water',
        }[k] || (r === 1 ? 'next to your ' : 'within ' + r + ' hexes of your ') + U[k]?.name;
    return (
        n +
        '% ' +
        { damage: 'more damage', cycle: 'shorter cycles', armor: 'less damage taken', income: 'more income' }[axis] +
        ' ' +
        place +
        '.'
    );
}
const signatures = {
    USA: 'A short-range rocket battery with its own ammo. Use a scout to pick off damaged enemies.',
    RUS: 'A close-range battery. Upgrade it to break through heavy anti-air coverage.',
    CHN: 'Fire beside your factories. Its extra shots can empty a full defense magazine.',
    JPN: 'Hold an exposed shoreline. Upgrades keep a damaged battery firing on time.',
    TUR: 'Use its drones to scout and finish wounded targets. Pick one manually if needed.',
    IRN: 'Free drone volleys punish tight clusters. Avoid firing into a fresh air defense line.',
    FIN: 'Guard an isolated flank. At level 3 it can keep firing beyond supply.',
    IDN: 'Defend a harbor. Pick a ship to make the most of its final upgrade.',
    SUI: 'Hold a disputed border. Let enemies enter your influence before committing.',
    KSA: 'A light interceptor. Back up your main Anti-Air System and earn gold from blocks.',
    POL: 'Open a fight with this battery. Aim its first shot at an undamaged unit.',
    VNM: 'Keep it on the coast. Its final upgrade rewards holding the same shoreline.',
    GBR: 'Save missile stock with short-range fire. Aim for expensive buildings at level 3.',
    ITA: 'An interceptor for a coastal district. At level 3 it also shields nearby units.',
};
export function notes(id, fi) {
    const f = FACTIONS[fi],
        national = id === 'SU',
        link = pairing(id, fi);
    const [why, where, third] = national ? [signatures[f.code], link, f.signatureL3.desc] : NOTES[id];
    return {
        why,
        where,
        third: [third, national ? '' : link].filter(Boolean).join(' '),
        role: national
            ? 'Signature'
            : U[id].category
              ? id === 'USA_OFF'
                  ? 'Launcher support'
                  : U[id].category === 'off'
                    ? 'Strike'
                    : roles[U[id].category]
              : Object.keys(groups).find((k) => groups[k].includes(id)),
    };
}
const pct = (n) => Math.round(n * 1000) / 10 + '%';
const sec = (n) => Number((n / 1000).toFixed(2)) + 's';
export function unitFacts(id, i, fi = 0) {
    const s = unitLevel(id, i, fi),
        out = [s.hp + ' HP', 'Sight ' + (s.vision + (id === 'SU' && fi === 4 && i === 2 ? 3 : 0))];
    const put = (ok, str) => {
        if (ok) out.push(str);
    };
    put(s.range && id !== 'CHN_DEF', 'Range ' + s.range);
    put(s.radius, 'Influence ' + s.radius + ' hexes');
    if (s.damage) {
        out.push(s.projectiles + (s.airWing ? 1 : 0) + ' × ' + s.damage + ' damage', sec(s.interval) + ' cycle');
        out.push(
            s.goldPerShot
                ? '$' + s.goldPerShot + ' per volley'
                : s.preStock
                  ? s.preStock + ' volleys total'
                  : s.missilesPerShot
                    ? s.missilesPerShot + ' missile' + (s.missilesPerShot > 1 ? 's' : '') + ' per volley'
                    : 'No ammo cost'
        );
        out.push(
            s.interceptable === false || (id === 'SU' && fi === 1 && i === 2)
                ? 'Bypasses interception'
                : id === 'ICBM'
                  ? 'Advanced defense only'
                  : s.airWing || s.stealthExtraProj
                    ? 'One stealth shot'
                    : 'Interceptable'
        );
        put(s.splashRadius, 'Splash radius ' + s.splashRadius);
        put(s.chargeUpMs, 'Startup ' + sec(s.chargeUpMs));
    }
    if (s.rechargeInterval)
        out.push(
            s.lifetimeShots
                ? s.lifetimeShots + ' charges total'
                : s.missilesRecharged + ' charges / ' + sec(s.rechargeInterval) + ' · Holds ' + s.chargeCap
        );
    put(s.produceInterval, s.missilesProduced + ' missiles / ' + sec(s.produceInterval));
    put(
        s.tradeBase,
        '$' + s.tradeBase + '/s + $' + s.tradePerGov + ' per extra Government + $' + s.tradePerPort + ' per Port'
    );
    put(s.seaGoldPerTile, '$' + s.seaGoldPerTile + '/s per water tile');
    put(s.ewDmgMult, pct(1 - s.ewDmgMult) + ' less damage');
    put(s.flatGoldPerSec, '$' + s.flatGoldPerSec + '/s');
    put(s.treasuryGoldCap, pct(s.treasuryGoldPctPerSec) + '/s up to $' + s.treasuryGoldCap + '/s');
    put(
        s.killRefundPct,
        pct(s.killRefundPct) + ' kill reward' + (s.killRefundRange ? ' within ' + s.killRefundRange : '')
    );
    put(
        s.aasAuraRange,
        'Anti-Air within ' +
            s.aasAuraRange +
            ' gains ' +
            s.aasAuraRangeBonus +
            ' range and ' +
            s.aasAuraCapBonus +
            ' capacity'
    );
    put(
        s.surveillanceDmgBonus,
        '+' + pct(s.surveillanceRangeBonus) + ' range, +' + pct(s.surveillanceDmgBonus) + ' damage'
    );
    if (s.paintAura)
        out.push(
            'Mark every ' +
                sec(s.interval) +
                ' · Barracks within ' +
                s.paintAura.radius +
                ' gain ' +
                pct(s.paintAura.dmgBonus) +
                ' damage and ' +
                pct(s.paintAura.rangeBonus) +
                ' shorter cycles'
        );
    put(s.mfRateBoost, '+' + pct(s.mfRateBoost) + ' factory output');
    put(s.pctHpDmg, '+' + pct(s.pctHpDmg) + ' of target HP');
    put(s.mfCostDiscount, pct(s.mfCostDiscount) + ' off factories within ' + s.mfCostDiscountRadius);
    put(s.launcherRofBoost, '+' + pct(s.launcherRofBoost) + ' attack rate');
    put(s.repairAura, s.repairAura + ' HP/s within ' + s.repairAuraRange);
    put(s.regenSelf, 'Repairs ' + s.regenSelf + ' HP/s');
    put(s.lowProfile, 'Detection ' + s.lowProfileRevealRange);
    put(s.koralSpoof, Math.round(s.koralSpoof * 100) + ' points per crossing');
    put(s.goldLumpOnBuild, '$' + s.goldLumpOnBuild + ' total refund');
    put(
        s.timeScaledGoldBase,
        '$' +
            s.timeScaledGoldBase +
            '/s + $' +
            s.timeScaledGoldPerMin +
            ' per minute, up to $' +
            s.timeScaledGoldCap +
            '/s'
    );
    put(s.timeScaleHpRange, 'Growth 2.5% per minute, up to 30%');
    put(s.buildingScaleDmg, '+2% per building, up to 60%');
    put(
        s.seaTileGoldRate,
        '$' +
            s.seaTileGoldRate +
            '/s per sea tile within ' +
            s.seaTileGoldRadius +
            ', up to $' +
            s.seaTileGoldCap +
            '/s'
    );
    put(s.pierceTargets, s.pierceTargets + ' extra hits');
    put(s.vaultCap, 'Pays out at $' + s.vaultCap);
    put(s.drAura, pct(1 - s.drAura) + ' less damage within ' + s.drAuraRange);
    put(s.vsFortMult, '×' + s.vsFortMult + ' vs fortifications');
    put(s.treasuryDmgPer500, '+1 per $500, up to +' + s.treasuryDmgCap);
    put(s.killBonusGold, '$' + s.killBonusGold + ' per kill within ' + s.killBonusRange);
    if (s.flagshipBuff)
        out.push('Factory +' + pct(s.flagshipBuff.hp) + ' HP and +' + pct(s.flagshipBuff.output) + ' output');
    put(s.firstShotBonusPct, 'First shot +' + pct(s.firstShotBonusPct));
    put(s.openingStrike, 'First shot +' + s.openingStrike);
    put(
        s.reflectIntercept,
        Math.round(100 * s.reflectIntercept) + ' points per block, returns ' + pct(s.reflectDmgMult)
    );
    return out.join(' · ');
}
export function unitCard(id, fi) {
    const { why, where, third, role } = notes(id, fi);
    return `<div class="guide-head">${unitMark(id)}<div><small>${U[id].category || id === 'SU' ? FACTIONS[fi].name : 'Shared'} / ${role}</small><h2>${unitName(id, fi)}</h2></div></div>
 <p class="guide-why">${why}</p>
 <p><b>Where</b> ${placement(id)}. ${where}</p>
 <p class="guide-perk"><b>Level 3</b> ${third}</p>
 <table aria-label="Base stats and upgrades"><tbody>${U[id].levels.map((s, i) => `<tr><th>${i ? 'Upgrade ' + (i + 1) : 'Build'} <strong>$${i ? Math.floor(C.UPGRADE_COST_MULT * s.cost) : s.cost}</strong></th><td>${unitFacts(id, i, fi)}</td></tr>`).join('')}</tbody></table>
 <small>Base values at full health and in supply. Your leader, nation and nearby units can change these numbers.</small>`;
}

const rules = `<h2>Automatic fire</h2>
<p><b>Find a target</b> Each weapon checks visible enemies in range. Closest comes first. At equal distance it picks the most HP left, then the lowest percentage of full health. Exact ties use the lower map coordinates, first q then r. A gold line previews automatic aim. When missiles run low, the weapon that last acted longest ago goes first.</p>
<p><b>Share the work</b> Once friendly shots in flight cover the target’s HP or reach ${C.AUTO_INBOUND_LIMIT} shots, other weapons look elsewhere. A volley can finish above the limit. If all targets are covered, weapons hold their ammo. An interception frees the spot immediately.</p>
<p><b>Example</b> Two 52-damage shots cover a 90 HP building. A third launcher looks for another target. If one shot gets stopped, the building is eligible again.</p>
<p><b>Focus fire</b> In solo play, drag from a weapon to a visible enemy to override automatic aim and the limit. Clear Target restores automatic fire. Losing sight temporarily switches back to automatic aim. In a private room you can also select a unit and right-click the enemy. Bots can favor priority targets but still respect the limit.</p>
<h3>Defense</h3>
<p>Each step, the shot due to land soonest gets checked first. More damage breaks a tie. The nearest eligible defense along the path spends one charge. Equal distances use map coordinates. A hit can only be stopped once. A swarm can drain several charges. Ordinary splash hits adjacent enemies for half damage. Only the strongest overlapping repair crew heals each unit.</p>
<p>Effects that earn points trigger at 100 and carry the rest forward. A launcher gaining 30 points per shot splashes on shots 4, 7 and 10. ICBMs need level 3 Anti-Air, Aegis or THAAD. Stealth shots bypass interception.</p>
<p>Green bars show charges. A crossed orange bar means empty. A white spark traces each interception. A diamond around a shot means it bypasses defense. A green diamond on a site marks its active formation.</p>
<h3>Ferry Run</h3>
<p>Build a Port on your coast within four hexes of North or South. Upgrades reach six or eight. Each supplied, uncontested pier earns one second per second. A stronger competing claim can cut your route. Ties score nothing. Win two crossings or lead after three minutes. A tied match moves to the center for 45 seconds. Hold for ten uninterrupted seconds to win. A lost Government still eliminates you.</p>
<h3>Challenges</h3><p>Win after controlling both piers together for Both Shores. For Night Watch, block 12 shots and win. Drain an enemy battery and win without losing a Rocket Launcher for Clean Breach. Medals give no combat bonus.</p>
<h3>Supply and recovery</h3>
<p>Government, Barracks, Ports and Militia HQ provide supply within their influence. Outside it, cycles take 60% longer before nation and leader bonuses. Damage adds 25% to cycle time. Below half HP the normal time doubles. After five seconds without a hit, units heal 0.8% of maximum HP per second.</p>
<p>Build on uncontested tiles. A level 3 Militia HQ can still fight on contested ground. Upgrade an existing unit to unlock its third-level ability. Selling returns 20% of your net investment.</p>
<details><summary>Artwork credits</summary><p>Original illustrated leader portraits. Flag icons by Panayiotis Lipiridis, github.com/lipis/flag-icons.</p><pre>${license}</pre></details>`;
function leaders(fi) {
    const f = FACTIONS[fi];
    return (
        `<div class="guide-head">${flag(fi)}<h2>${f.name}</h2></div><p>${describeModsList(f.nation).join(' · ')}</p>
 <p>Each leader gets the ${f.specialName} and five national units. The numbers below include the nation’s bonuses.</p>` +
        f.leaders
            .map(
                (l, i) =>
                    `<div class="guide-leader">${portrait(fi, i)}<div><h3>${l.name}</h3><p>${getLeaderPerkText(fi, i)}</p><small>${describeModsList(getPlayerMods(fi, i)).join(' · ')}</small></div></div>`
            )
            .join('')
    );
}
export function openGuide(fi = 0, initial = 'SU', onClose, live = false) {
    const dialog = document.createElement('dialog');
    dialog.id = 'field-guide';
    dialog.setAttribute('aria-label', 'Field guide');
    dialog.innerHTML = `<header><h2>Field guide</h2><span>${live ? 'Live match continues' : ''}</span><button aria-label="Close guide">Close ×</button></header>
 <section><aside><label><span></span><select aria-label="Nation">${FACTIONS.map((f, i) => `<option value="${i}">${f.name}</option>`).join('')}</select></label>
 <input type="search" placeholder="Find a unit or ability" aria-label="Find a unit or ability"><nav></nav></aside>
 <div class="guide-content"><div class="guide-tabs"><button data-page="unit">Units</button><button data-page="leaders">Leaders</button><button data-page="rules">Combat rules</button></div><article></article></div></section>`;
    document.body.append(dialog);
    const q = (sel) => dialog.querySelector(sel),
        nav = q('nav'),
        article = q('article'),
        select = q('select'),
        search = q('input');
    let chosen = initial,
        page = 'unit';
    function show() {
        article.innerHTML =
            page === 'rules'
                ? rules
                : page === 'leaders'
                  ? leaders(fi)
                  : chosen
                    ? unitCard(chosen, fi)
                    : '<p>No matching units. Try another nation or a shorter search.</p>';
        article.scrollTop = 0;
        for (const el of dialog.querySelectorAll('button[data-page]'))
            el.setAttribute('aria-pressed', el.dataset.page === page);
        for (const el of nav.querySelectorAll('button'))
            el.setAttribute('aria-pressed', el.dataset.unit === chosen && page === 'unit');
    }
    function list() {
        const term = search.value.toLowerCase().trim();
        const items = roster(fi).filter((k) =>
            [k, unitName(k, fi), ...Object.values(notes(k, fi))].join(' ').toLowerCase().includes(term)
        );
        if (!items.includes(chosen)) chosen = items[0];
        let last = '';
        nav.innerHTML = items
            .map((k) => {
                const label = k === 'SU' || U[k].category ? 'National units' : notes(k, fi).role;
                const section = label !== last ? `<h4>${label}</h4>` : '';
                last = label;
                return section + `<button data-unit="${k}">${unitMark(k)}<span>${unitName(k, fi)}</span></button>`;
            })
            .join('');
        q('label span').innerHTML = flag(fi);
        show();
    }
    select.value = fi;
    select.onchange = () => {
        fi = Number(select.value);
        chosen = 'SU';
        search.value = '';
        list();
        nav.scrollTop = 0;
    };
    search.oninput = () => {
        page = 'unit';
        list();
        nav.scrollTop = 0;
    };
    dialog.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.unit) {
            chosen = b.dataset.unit;
            page = 'unit';
            show();
        } else if (b.dataset.page) {
            page = b.dataset.page;
            show();
        } else dialog.close();
    };
    dialog.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
            e.preventDefault();
            dialog.close();
        }
    });
    dialog.onclose = () => {
        dialog.remove();
        onClose?.();
    };
    list();
    dialog.showModal();
    nav.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
}
