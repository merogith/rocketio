// Home menu / UI copy: banners, leader flavor text. Logic stays in factions.js.
import { FACTIONS, describeModsList } from '../data/factions.js';

// Original monograms for the in-game cards. Never load a third-party portrait.
export function leaderInsignia(fi, li) {
    const f = FACTIONS[fi],
        name = f.leaders[li].name.split(' ');
    const initials = name[0][0] + name.at(-1)[0];
    const [base, mid, accent] = FACTION_BANNERS[fi].accent.match(/#[a-f0-9]{6}/gi);
    const marks = Array.from({ length: li + 1 }, (_, i) => `<circle cx="${40 + 8 * i - li * 4}" cy="18" r="2"/>`).join(
        ''
    );
    return `<svg width="80" height="80" viewBox="0 0 80 80" fill="#effaff">
    <rect width="80" height="80" fill="${base}"/>
    <path fill="${mid}" d="M0 64L80 0V80H0Z"/><path fill="${accent}" d="M0 70L80 6V16L0 80Z"/>
    <path stroke="#bce3f9" stroke-width="1.5" fill="${base}" d="M40 5L70 20V57L40 74L10 57V20Z"/>
    ${marks}
    <g text-anchor="middle" font-family="Rajdhani,sans-serif" font-weight="700">
    <text x="40" y="47" font-size="29">${initials}</text>
    <text x="40" y="60" font-size="10" letter-spacing="2">${f.code}</text></g></svg>`;
}

/**
 * Parallel to FACTIONS order — country flag-ish emoji + header accent gradient
 * tuned to each nation's flag/regional palette while staying readable on the
 * game's dark UI. Each entry is unique per faction.
 */
export const FACTION_BANNERS = [
    // 1. USA — Statue of Liberty, navy blue → crimson
    { flag: '🗽', accent: 'linear-gradient(120deg, #0a1430 0%, #15295a 45%, #c4202e 100%)' },
    // 2. Russia — bear, red over deep blue
    { flag: '🐻', accent: 'linear-gradient(120deg, #14070a 0%, #1f3470 50%, #d62433 100%)' },
    // 3. China — castle/pagoda silhouette, deep red → gold
    { flag: '🏯', accent: 'linear-gradient(120deg, #1a0606 0%, #5b0a0a 50%, #f5c600 100%)' },
    // 4. Japan — torii gate, ink black → hinomaru red
    { flag: '⛩️', accent: 'linear-gradient(120deg, #100a0a 0%, #3a1a1a 50%, #bc002d 100%)' },
    // 5. Türkiye — crescent, dark → flag red
    { flag: '☪️', accent: 'linear-gradient(120deg, #16060a 0%, #4a0a14 50%, #e30a17 100%)' },
    // 6. Iran — crescent moon, green → red
    { flag: '🌙', accent: 'linear-gradient(120deg, #0a160a 0%, #1a3a14 50%, #c8313e 100%)' },
    // 7. Finland — snowflake, dark → flag blue
    { flag: '❄️', accent: 'linear-gradient(120deg, #0a1530 0%, #1a3a78 50%, #5fbef0 100%)' },
    // 8. Indonesia — palm/island, jungle → flag red
    { flag: '🏝️', accent: 'linear-gradient(120deg, #0a160a 0%, #1a3a0a 50%, #d22020 100%)' },
    // 9. Switzerland — alpine mountain, dark → flag red w/ white-cross hint
    { flag: '🏔️', accent: 'linear-gradient(120deg, #100a0a 0%, #2a1a1a 50%, #d52b1e 100%)' },
    // 10. Saudi Arabia — sun, dark → flag green
    { flag: '☀️', accent: 'linear-gradient(120deg, #0a160a 0%, #0a3a14 50%, #00853f 100%)' },
    // 11. Poland — eagle, white → flag red (Polish hussar palette)
    { flag: '🦅', accent: 'linear-gradient(120deg, #14080a 0%, #3a0e10 50%, #dc143c 100%)' },
    // 12. Vietnam — gold star on red field
    { flag: '⭐', accent: 'linear-gradient(120deg, #14080a 0%, #5a0a0a 50%, #ffcd00 100%)' },
    // 13. United Kingdom — royal lion, royal blue → Union flag red
    //    (was ⚓; changed to avoid menu↔map conflict with the Port structure icon)
    { flag: '🦁', accent: 'linear-gradient(120deg, #0a0e1c 0%, #112050 50%, #c8102e 100%)' },
    // 14. Italy — gem, dark → green/gold (Renaissance gold accent)
    { flag: '💎', accent: 'linear-gradient(120deg, #0a140a 0%, #0a3a1a 50%, #d4af37 100%)' },
];

// Keep the names distinct. Read the actual bonuses directly from the roster.
const PERKS = {
    USA: ['Infrastructure Bill', 'Maximum Pressure', 'Digital Government'],
    RUS: ['Strategic Reserve', 'Modernization Commission', 'Emergency Ministry'],
    CHN: ['Central Commission', 'Business Corridor', 'Silk Road Diplomacy'],
    JPN: ['New Capitalism', 'Abenomics', 'Regional Revitalization'],
    TUR: ['Century of Türkiye', 'Family Support Insurance', 'Joint Command'],
    IRN: ['Strategic Autonomy', 'Economic Renewal', 'Regional Network'],
    FIN: ['Alliance Integration', 'Welfare Budget', 'Preparedness'],
    IDN: ['Readiness Fund', 'Maritime Highway', 'Archipelago Strategy'],
    SUI: ['Federal Reform', 'Good Offices', 'Cantonal Budget'],
    KSA: ['Royal Coordination', 'Vision 2030', 'Gulf Partnerships'],
    POL: ['Atlantic Partnership', 'European Investment', 'Responsible Development'],
    VNM: ['Administrative Reform', 'Industrial Corridors', 'Collective Resolve'],
    GBR: ['Fiscal Rules', 'Spending Review', 'Get It Done'],
    ITA: ['Made in Italy', 'Institutional Continuity', 'Whatever It Takes'],
};

/**
 * @param {number} factionIdx
 * @param {number} leaderIdx
 */
export function getLeaderPerkText(factionIdx, leaderIdx) {
    const len = FACTIONS.length;
    const f = FACTIONS[(((factionIdx | 0) % len) + len) % len] || FACTIONS[0];
    const index = (((leaderIdx | 0) % 3) + 3) % 3;
    const bonus =
        f.code === 'USA' && index === 0
            ? 'Build a new Missile Factory and Trade Hub within nine hexes of your starting capital to earn $80 once.'
            : describeModsList(f.leaders[index].mods).join(' · ');
    return PERKS[f.code][index] + ' — ' + bonus;
}
