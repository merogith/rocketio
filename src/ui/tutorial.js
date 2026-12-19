import { unitMark } from '../render/marks.js';
import { UNIT_STATS as U, GAME_CONFIG as C } from '../core/constants.js';

const step = (id, title, body) =>
    `<div class="unit-card"><div class="uc-icon">${unitMark(id)}</div><div class="uc-info"><div class="uc-name">${title}</div><div class="uc-desc">${body}</div></div></div>`;
const key = (id) => `<span class="key-badge">{key:${id}}</span>`;
const build = (id) => U[id].name + ' · $' + U[id].levels[0].cost + ' ' + key('build_' + id);
const tip = (text) => `<div class="tip-box">${text}</div>`;
export const TUTORIAL_PAGES = [
    `<h3>Your first skirmish</h3>
<div class="tut-hero">Protect your Government and keep your weapons supplied. Your units fire on their own.</div>
${step('RL', build('RL'), 'Choose Rocket, then click your land near the border. The colored area shows range. A gold line points to the first visible target.')}
${step('RC', build('RC'), 'No target in sight? Put a scout near the edge of your territory. Dim areas show what you last saw there.')}
${step('MF', build('MF'), 'You start with one factory. Add another if you spend missiles faster than you make them.')}
${step('AAS', build('AAS'), 'Cover your Government and factories. Each charge stops one incoming shot.')}
${tip('Right-click to cancel a build. Drag the map to move, scroll to zoom and press ' + key('center_cap') + ' to return to your capital.')}`,
    `<h3>How fire works</h3>
${step('RL', 'Find the next target', 'Weapons pick the closest visible enemy in range. Ties go to the most HP left, then the lowest percentage of full health, then map coordinates.')}
${step('D', 'Split a volley', 'If friendly shots in flight already cover an enemy’s HP, other units switch targets or wait. One burst stays together. Interceptions make room for more shots.')}
${step('AF', 'Get through air defense', 'Defense checks the soonest arrival first. Equal arrival times favor heavier hits. Use free drones to drain charges, or use Barracks to bypass air defense.')}
${step('AB', 'Pick a target yourself', 'Drag from an attacker to a visible enemy. A manual order lets several weapons focus on one target. Select Clear Target to restore automatic aim. In a private match, select your weapon and right-click the enemy.')}
${tip('Open Guide in the build panel for the complete rules. Reading it pauses solo play. Private matches keep running.')}`,
    `<h3>Land, money and supply</h3>
${step('G', 'Spread out your Governments', 'They claim territory and earn gold from land and nearby coastal waters. A new Government takes ' + C.GOV_WARMUP_MS / 1000 + ' seconds to earn gold. Overlapping areas pay less.')}
${step('PT', 'Build on the coast', 'Ports spread influence across water and pay for nearby sea tiles. Build your navy on water you own.')}
${step('B', 'Keep supply close', 'Government, Barracks, Ports and level 3 Militia supply units in reach. Outside supply, a normal cycle takes 60% longer.')}
${step('M', 'Watch the frontier', 'When two sides have nearly equal influence, a tile becomes contested. Most units there stop working. A Militia HQ keeps fighting.')}
${tip('Damaged units act more slowly. Five quiet seconds let them start repairing.')}`,
    `<h3>Build around your nation</h3>
${step('SU', 'One signature and five national units', 'Each nation has six choices alongside the shared roster. Your signature has a placement bonus from level one. Campaign missions use shared units.')}
${step('RC', 'Example · United States', 'Place HIMARS within two hexes of Recon for 10% more damage. A Joint Signal Cell boosts the nearest regular Rocket Launcher instead.')}
${step('MF', 'Upgrade a unit', 'Select a unit and press ' + key('upgrade') + ' to improve it. Level 3 unlocks its special ability. The guide lists the exact prices and any placement requirements.')}
${step('BUNK', 'Move a defensive line', 'Sell with ' + key('demolish') + ' to recover ' + Math.round(C.DEMOLISH_REFUND_MULT * 100) + '% of your investment. Build a replacement before the enemy arrives.')}
${tip('Hover a build button for its purpose and placement. Search the Field guide to compare all three levels.')}`,
    `<h3>Choose how to win</h3>
${step('G', 'Conquest', 'A nation falls when it has no Government and no territory left. Rebuild on friendly land. If all survivors are at peace they share victory.')}
${step('B', 'Domination', 'Control the chosen share of the map’s land.')}
${step('AB', 'Regime Change', 'Destroy every enemy Government.')}
${step('PT', 'Ferry Run', 'Supply North or South with a Port. Earn a second per uncontested pier each second. Most time at each minute wins a crossing. First to two wins. Tied rounds give no points. If tied after three, hold Channel for ten uninterrupted seconds in 45 or draw. Losing your last Government ends the match.')}
${step('RC', 'Planning', 'Plan first freezes both sides. Choose up to three purchases, undo or start at any time. H centers your capital. Fair starts tries up to six maps. Paste an opening code to try its first three builds where legal.')}
${step('RL', 'Blitz', 'Be first to destroy the required number of enemy structures.')}
${step('BUNK', 'Last Stand', 'Hold out against the other players.')}
${tip('Pause with ' + key('pause') + ', jump to the last hit with ' + key('center_last_hit') + ' and open the combat log with ' + key('toggle_log') + '. Change shortcuts in Settings.')}`,
];
