// ============================================================================
//  MAIN — application entry point.
//
//  Wires the DOM/menus to the simulation and runs the requestAnimationFrame
//  loop. Holds the single authoritative `game` reference and passes it to the
//  AI and renderer each frame. Major sections (search the banners to jump):
//    DOM / WORLD / INIT INPUT ...... element refs, world setup, input model
//    HOMEPAGE / TUTORIAL / SETTINGS  menu and configuration wiring
//    BUILD UI / INFO PANEL / DIPLOMACY UI / COMBAT LOG ... in-game HUD
//    END-GAME ...................... victory/defeat presentation
//    MAIN LOOP ..................... input → game.update → updateAI → render
// ============================================================================
import './ui/channel.css';
import { pickMap, parseCode, encodeOpening } from './core/mapChoice.js';
import { objective, preview as placementReadout, forecast } from './ui/tactics.js';
import { reviewPlayer } from './core/replay.js';
import { initReview, sampleReview, summarize } from './core/review.js';
import { Hex, HexGrid, Camera } from './core/hexGrid.js';
import { getRealWorldMap, parseTemplate } from './data/realWorldMaps.js';
import { Game } from './core/game.js';
import { beginRecording, exportRecording, issue } from './core/commands.js';
import { unitMark } from './render/marks.js';
import { Renderer } from './render/renderer.js';
import {
    UNIT_STATS,
    GAME_CONFIG,
    getEffectiveMapRadius,
    VICTORY_MODES,
    COLORS,
    DIPLOMACY,
    govGoldBandLinesHtml,
} from './core/constants.js';
import { flag, portrait, openGuide, unitName, notes, placement, unitFacts, pairing } from './ui/fieldGuide.js';
import { FACTION_UNITS_BY_CODE, FACTION_UNIT_STATS } from './data/factionUnits.js';
import { TUTORIAL_PAGES } from './ui/tutorial.js';
import { capture, saveCheckpoint, readCheckpoint, clearCheckpoint, restore } from './data/checkpoint.js';
import { getMissionById, CAMPAIGN_MISSIONS, getTrainingOutcome } from './data/campaignData.js';
import {
    exportProgress,
    mergeProgress,
    loadCampaignProgress,
    canStartMission,
    markMissionBeaten,
} from './data/campaignProgress.js';
import { applyCampaignScenario, m1BuildTutorialCheckPlace, m1OnBuildPlaced } from './data/campaignScenarios.js';
import { OPENINGS } from './data/openings.js';
import { initSetup } from './ui/setup.js';
import { initDuel } from './ui/duel.js';
import { registerOffline } from './ui/offline.js';
import { Input } from './ui/input.js';
import { formatInstructions, keyLabel } from './ui/instructions.js';
import { updateAI, computeSharedAssessment } from './ai/ai.js';
import { offerReading, stopReading, radioHeader } from './ui/radio.js';
import { SFX } from './render/sfx.js';
import { FACTIONS, getFaction, describeModsList, getPlayerMods } from './data/factions.js';
import { getLeaderPerkText } from './ui/factionsDisplay.js';
// Side-effect import: wires up draggable/collapsible HUD panels once #app is shown.
import './ui/uiPanels.js';

// ============================================================================
//  DOM
// ============================================================================
const canvas = document.getElementById('gameCanvas');
const miniCanvas = document.getElementById('minimap');
const appEl = document.getElementById('app');
const homepageEl = document.getElementById('homepage');
const tutorialOverlay = document.getElementById('tutorial-overlay');
const tutBody = document.getElementById('tutorial-body');
const tutStepLabel = document.getElementById('tut-step-label');
const tutProgressFill = document.getElementById('tut-progress-fill');
const tutPrev = document.getElementById('tut-prev');
const tutNext = document.getElementById('tut-next');

const goldEl = document.getElementById('gold-count');
const tileEl = document.getElementById('tile-count');
const missileEl = document.getElementById('missile-count');
const goldRateEl = document.getElementById('gold-rate');
const missileRateEl = document.getElementById('missile-rate');
const buildBtns = document.querySelectorAll('.build-btn');
for (const button of buildBtns) {
    if (button.dataset.type) button.querySelector('.icon').innerHTML = unitMark(button.dataset.type);
}
const infoPanel = document.getElementById('info-panel');
const infoContent = document.getElementById('info-content');
const upgradeBtn = document.getElementById('upgrade-btn');
const rushBtn = document.getElementById('rush-btn');
const demolishBtn = document.getElementById('demolish-btn');
const closeInfoBtn = document.getElementById('close-info');
const clearTargetBtn = document.getElementById('clear-target-btn');
const upgradeAllBtn = document.getElementById('upgrade-all-btn');
const playerLabelEl = document.getElementById('player-label');
const threatEl = document.getElementById('threat-count');
const scoreboardEl = document.getElementById('scoreboard');
const minimapStatsLabelEl = document.getElementById('minimap-stats-label');
const minimapStatsLine1El = document.getElementById('minimap-stats-line1');
const minimapStatsLine2El = document.getElementById('minimap-stats-line2');
const minimapStatsPrevBtn = document.getElementById('minimap-stats-prev');
const minimapStatsNextBtn = document.getElementById('minimap-stats-next');
const endOverlay = document.getElementById('end-overlay');
const endTitle = document.getElementById('end-title');
const endSub = document.getElementById('end-sub');
const endStats = document.getElementById('end-stats');
const endRestart = document.getElementById('end-restart');
const campaignScreenEl = document.getElementById('campaign-screen');
const campaignMissionListEl = document.getElementById('campaign-mission-list');
const campaignBackBtn = document.getElementById('campaign-back');
const campaignBriefingOverlay = document.getElementById('campaign-briefing-overlay');
const campaignBriefingTitle = document.getElementById('campaign-briefing-title');
const campaignBriefingBody = document.getElementById('campaign-briefing-body');
const campaignBriefingBegin = document.getElementById('campaign-briefing-begin');
const campaignQuestEl = document.getElementById('campaign-quest');
const campaignQuestPrimary = document.getElementById('campaign-quest-primary');
const campaignQuestHint = document.getElementById('campaign-quest-hint');
const buildModeBanner = document.getElementById('build-mode-banner');
const hoverChip = document.getElementById('hover-chip');
const pauseOverlay = document.getElementById('pause-overlay');
const gameMenu = document.getElementById('game-menu');
const settingsOverlay = document.getElementById('settings-overlay');
const combatLogEntries = document.getElementById('combat-log-entries');
const buildTooltip = document.getElementById('build-tooltip');
const diplomacyBtn = document.getElementById('diplomacy-btn');
const diplomacyBadge = document.getElementById('diplomacy-badge');
const diplomacyPanel = document.getElementById('diplomacy-panel');
const diplomacyList = document.getElementById('diplomacy-list');
const diplomacyCapUsed = document.getElementById('diplomacy-cap-used');
const diplomacyCapMax = document.getElementById('diplomacy-cap-max');
const diplomacyCloseBtn = document.getElementById('diplomacy-close');
const playerPortraitEl = document.getElementById('player-portrait');

const TARGETABLE_TYPES = new Set(['CV', 'ICBM', 'RL', 'B', 'D', 'SU', 'M', 'AB', 'DDG', 'SSG']);

for (const [tid, def] of Object.entries(FACTION_UNIT_STATS)) {
    if (def.category === 'off' || def.category === 'gnd' || def.category === 'nav') TARGETABLE_TYPES.add(tid);
}

// ============================================================================
//  WORLD
// ============================================================================
let grid, game, renderer;
const camera = new Camera();

let selectedBuildType = null;
let selectedBuildLevel = 0;
let isDragging = false;
let dragStartPos = { x: 0, y: 0 };
let didDrag = false;
let lastMousePos = { x: 0, y: 0 };
let isRightClickDragging = false;
let gameMenuOpen = false;
let lastLogEntry = null;
let dragPaintedHexes = new Set();
let dragPaintWarned = false;
let multiSelected = [];
let loopRunning = false;
let prevSpeedBeforePause = 1;

/** @type {{ missionId: number } | null} */
let activeCampaign = null;
let endReturnTarget = 'home';
let trainingOutcome = null;

function campaignLineToHtml(line) {
    if (!line) return '';
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return esc(formatInstructions(line, Input.getKeybinds())).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

function showCampaignQuestPanel(m) {
    if (!campaignQuestEl) return;
    if (!m) {
        campaignQuestEl.classList.add('hidden');
        return;
    }
    campaignQuestEl.classList.remove('hidden');
    if (campaignQuestPrimary) {
        campaignQuestPrimary.innerHTML = campaignLineToHtml(m.objectivePrimary || '');
    }
    if (campaignQuestHint) {
        const h = m.objectiveHint || '';
        campaignQuestHint.innerHTML = h ? campaignLineToHtml(h) : '';
        campaignQuestHint.classList.toggle('hidden', !h);
    }
}

function hideCampaignQuestPanel() {
    campaignQuestEl?.classList.add('hidden');
}

function syncStoryControls(c) {
    const undo = document.getElementById('story-undo');
    const choices = document.getElementById('story-choices');
    undo.hidden = c.missionId !== 8;
    undo.disabled = !c.orders?.length;
    choices.hidden = c.objective?.phase !== 'petition';
    document.getElementById('story-accord').disabled = !c.objective?.canAccord;
    if (choices.hidden) document.getElementById('story-confirm').hidden = true;
}
document.getElementById('story-undo').onclick = () => {
    if (game?.campaign?.missionId !== 8 || game.ended) return;
    const s = capture(game, true);
    if (s) startCampaignMission(8, s);
};
for (const choice of ['mandate', 'accord']) {
    document.getElementById('story-' + choice).onclick = () => {
        const confirm = document.getElementById('story-confirm');
        confirm.hidden = false;
        confirm.textContent = choice === 'mandate' ? 'Confirm 55% land' : 'Confirm three relays';
        confirm.onclick = () => {
            if (issue(game, 'petition', null, choice)) syncCampaignBuildQuestPanel();
            else showNoti('That petition is unavailable.', 'error');
        };
    };
}

function syncCampaignBuildQuestPanel() {
    if (!game?.campaign || !campaignQuestPrimary) return;
    const c = game.campaign;
    syncStoryControls(c);
    const alt = c.missionId === 1 && c.buildTutorial?.active && c.buildTutorial.step === 1;
    byId('upgrade-first').classList.toggle('hidden', !alt);
    if (alt)
        byId('upgrade-first').textContent =
            'Upgrade first launcher · $' + Math.floor(UNIT_STATS.RL.levels[1].cost * GAME_CONFIG.UPGRADE_COST_MULT);
    if (c.objective) {
        if (c.lastPhase && c.lastPhase !== c.objective.phase) SFX.cue('phase');
        if (!c.lastReset && c.objective.reset) SFX.cue('loss');
        c.lastReset = c.objective.reset;
        c.lastPhase = c.objective.phase;
        const progress = c.objective.progress();
        campaignQuestPrimary.innerHTML = campaignLineToHtml(`**${progress}**`);
        campaignQuestHint.innerHTML = campaignLineToHtml(
            [c.objective.reset, c.objective.warning, c.mission.objectiveHint].filter(Boolean).join(' · ')
        );
        return;
    }
    const bt = c.buildTutorial;
    if (bt?.active) {
        const st = bt.steps[bt.step];
        if (st) {
            campaignQuestPrimary.innerHTML = campaignLineToHtml(st.questPrimary);
            if (campaignQuestHint) {
                campaignQuestHint.innerHTML = campaignLineToHtml(st.questHint);
                campaignQuestHint.classList.remove('hidden');
            }
        }
        return;
    }
    const op = c._objectivePrimary ?? c.mission?.objectivePrimary;
    if (op) campaignQuestPrimary.innerHTML = campaignLineToHtml(op);
    if (campaignQuestHint) {
        const h = c._objectiveHint ?? c.mission?.objectiveHint;
        campaignQuestHint.innerHTML = h ? campaignLineToHtml(h) : '';
        campaignQuestHint.classList.toggle('hidden', !h);
    }
}

function syncBuildKeyLabels() {
    const bindings = Input.getKeybinds();
    document.querySelectorAll('[data-key-action]').forEach((el) => {
        el.textContent = keyLabel(el.dataset.keyAction, bindings);
    });
    document.querySelectorAll('[data-key-actions]').forEach((el) => {
        el.textContent = el.dataset.keyActions
            .split(' ')
            .map((action) => keyLabel(action, bindings))
            .join(' / ');
    });
    buildBtns.forEach((btn) => {
        const action = `build_${btn.dataset.type}`;
        if (!(action in bindings)) return;
        const tag = btn.querySelector('.shortcut-tag');
        if (tag) tag.textContent = bindings[action] ? keyLabel(action, bindings) : '·';
        btn.removeAttribute('title');
    });
}

function updateSignatureBuildButton(factionId) {
    const btn = document.querySelector('.build-btn[data-type="SU"]');
    if (!btn) return;
    const sn = unitName('SU', factionId);
    btn.querySelector('.name').textContent = sn;
    btn.setAttribute('aria-label', sn + ' · Signature');
    document.getElementById('national-title').innerHTML =
        flag(factionId) + FACTIONS[factionId].code + ' · National units';
}

/**
 * Update the 5 NATIONAL-section faction-slot buttons (Economy / Defense / Offense
 * / Ground / Navy) to point at the player's faction-unique unit IDs. Called
 * after the human player's factionId becomes known.
 */
function updateFactionBuildButtons(factionId) {
    const faction = FACTIONS?.[((factionId | 0) + FACTIONS.length * 10) % FACTIONS.length];
    if (!faction) return;
    const slotMap = FACTION_UNITS_BY_CODE[faction.code];
    if (!slotMap) return;
    const slots = ['eco', 'def', 'off', 'gnd', 'nav'];
    for (const slot of slots) {
        const unitId = slotMap[slot];
        const def = FACTION_UNIT_STATS[unitId];
        const btn = document.getElementById(`fbtn-${slot}`);
        if (!btn || !def) continue;
        btn.dataset.type = unitId;
        const iconEl = btn.querySelector('.icon');
        const nameEl = btn.querySelector('.name');
        const costEl = btn.querySelector('.cost');
        if (iconEl) iconEl.innerHTML = unitMark(unitId);
        if (nameEl) nameEl.textContent = def.name;
        if (costEl) costEl.textContent = `$${def.levels[0].cost}`;
        btn.removeAttribute('title');
    }
}

function m1AutoselectBuild() {
    const st = game?.campaign?.buildTutorial?.steps[game.campaign?.buildTutorial?.step];
    if (!st) return;
    const btn = document.querySelector(`.build-btn[data-type="${st.type}"]`);
    if (btn && selectedBuildType !== st.type) btn.click();
    btn?.scrollIntoView({ block: 'nearest' });
    // Keep the next teaching target in view even on maps with distant capitals.
    const pos = grid.hexToPixel(st.q, st.r);
    camera.x = -pos.x;
    camera.y = -pos.y;
}

function updateM1BuildButtonLock() {
    const on = game?.campaign?.buildTutorial?.active;
    if (!on) {
        buildBtns.forEach((b) => b.classList.remove('campaign-locked'));
        return;
    }
    const st = game.campaign.buildTutorial.steps[game.campaign.buildTutorial.step];
    buildBtns.forEach((btn) => {
        const t = btn.dataset.type;
        btn.classList.toggle('campaign-locked', !!(st && t !== st.type));
    });
}

function showCampaignBriefingInGame(m) {
    if (!campaignBriefingOverlay || !m) return;
    if (campaignBriefingTitle) campaignBriefingTitle.textContent = m.briefingTitle || 'BRIEFING';
    if (campaignBriefingBody) {
        campaignBriefingBody.innerHTML = (m.briefingLines || [])
            .map((p) => `<p class="cb-line">${campaignLineToHtml(p)}</p>`)
            .join('');
    }
    document.getElementById('radio-credit').innerHTML = radioHeader(m.id);
    campaignBriefingBody.parentElement.scrollTop = 0;
    campaignBriefingOverlay.classList.remove('hidden');
    offerReading(document.getElementById('read-briefing'), campaignBriefingBody);
    SFX.cue([3, 9].includes(m.id) ? 'ferry' : 'call');
    if (game) {
        game.paused = true;
        pauseOverlay?.classList.remove('hidden');
    }
}

function closeCampaignBriefingInGame() {
    stopReading();
    campaignBriefingOverlay?.classList.add('hidden');
    if (game) {
        game.paused = false;
        if (!gameMenuOpen) pauseOverlay?.classList.add('hidden');
    }
    m1AutoselectBuild();
    updateM1BuildButtonLock();
}

function openCampaignScreen() {
    if (campaignScreenEl) {
        campaignScreenEl.classList.remove('hidden');
        renderCampaignMissionList();
    }
}

function closeCampaignScreen() {
    campaignScreenEl?.classList.add('hidden');
}

function startCampaignMission(missionId, checkpoint = null) {
    const m = getMissionById(missionId);
    if (!m || !m.implemented) {
        showNoti('That operation is not available yet.', 'info');
        return;
    }
    const prog = loadCampaignProgress();
    if (!canStartMission(missionId, prog.beaten)) {
        showNoti('Locked — clear the prior op first.', 'info');
        return;
    }
    const nameInput = document.getElementById('player-name');
    const playerName = ((nameInput?.value || '').trim() || 'ECLIPSE').toUpperCase();
    if (nameInput) nameInput.value = playerName;

    stopReading();
    activeCampaign = { missionId: m.id };
    endReturnTarget = 'campaign';
    endShown = false;
    endOutcomeAt = 0;
    gameMenuOpen = false;
    gameMenu?.classList.add('hidden');

    closeCampaignScreen();
    homepageEl.classList.add('hidden');
    appEl.classList.remove('hidden');

    SFX.init();
    SFX.setSfxVolume(Input.getSetting('sfxVolume') ?? 0.7);
    SFX.setMusicVolume(Input.getSetting('musicVolume') ?? 0.7);
    SFX.setSfxEnabled(Input.getSetting('sfxEnabled') !== false);
    SFX.setMusicEnabled(Input.getSetting('musicEnabled') !== false);

    const victoryConfig = { mode: m.victoryMode, param: m.victoryParam == null ? null : m.victoryParam };
    showLoadingThen(() => {
        initWorld(m.mapSize, m.mapStyle, m.playerCount, playerName, victoryConfig, m.difficulty, { missionId: m.id });

        if (checkpoint) {
            let ok = false;
            try {
                ok = restore(game, checkpoint);
            } catch {
                /* Incompatible with current rules. */
            }
            if (!ok) {
                clearCheckpoint(m.id);
                initWorld(m.mapSize, m.mapStyle, m.playerCount, playerName, victoryConfig, m.difficulty, {
                    missionId: m.id,
                });
                showNoti('Checkpoint could not be restored. Restarted the chapter.', 'info');
            }
        } else if (m.id >= 4) clearCheckpoint(m.id);
        showCampaignQuestPanel(m);
        syncCampaignBuildQuestPanel();
        showCampaignBriefingInGame(m);
        if (!loopRunning) {
            loopRunning = true;
            requestAnimationFrame(loop);
        }
    });
}

function renderCampaignMissionList() {
    if (!campaignMissionListEl) return;
    const prog = loadCampaignProgress();
    const complete = CAMPAIGN_MISSIONS.every((m) => prog.beaten[m.id]);
    const tagline = document.getElementById('campaign-tagline');
    if (tagline)
        tagline.textContent = complete
            ? 'Campaign complete — replay an operation or command your own skirmish.'
            : `The missing register · ${CAMPAIGN_MISSIONS.filter((m) => prog.beaten[m.id]).length} of 10 operations cleared`;
    campaignMissionListEl.innerHTML = '';
    for (const m of CAMPAIGN_MISSIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'campaign-mission-item';
        const can = canStartMission(m.id, prog.beaten) && m.implemented;
        const prefix = ['', 'I', 'II', 'III'][m.act];
        const done = !!prog.beaten[m.id];
        const label = m.implemented ? (done ? 'CLEARED' : can ? 'DEPLOY' : 'LOCKED') : 'SOON';
        btn.innerHTML = `
            <span class="cm-idx">${String(m.id).padStart(2, '0')} / ${prefix}</span>
            <span class="cm-name">${m.codename}</span>
            <span class="cm-st ${done ? 'cm-cleared' : can && m.implemented ? 'cm-ready' : 'cm-locked'}">${label}</span>
        `;
        if (can) {
            btn.addEventListener('click', () => startCampaignMission(m.id));
        } else if (!m.implemented) {
            btn.disabled = true;
            btn.classList.add('campaign-mission-dim');
        } else {
            btn.disabled = true;
            btn.classList.add('campaign-mission-dim');
        }
        campaignMissionListEl.appendChild(btn);
        const snapshot = can && readCheckpoint(m.id);
        if (snapshot) {
            const resume = document.createElement('button');
            resume.className = 'option-btn';
            resume.textContent = 'Resume ' + m.codename + ' · ' + Math.floor(snapshot.step / 60) + 's';
            resume.addEventListener('click', () => startCampaignMission(m.id, snapshot));
            campaignMissionListEl.appendChild(resume);
        }
    }
}

function openSentinelCampaignFromMenu(e) {
    if (e) {
        e.preventDefault();
        e.stopPropagation();
    }
    if (!campaignScreenEl) {
        console.error('RocketIO: #campaign-screen missing');
        return;
    }
    homepageEl?.classList.add('hidden');
    try {
        openCampaignScreen();
    } catch (err) {
        console.error('RocketIO: campaign open failed', err);
        showNoti('Campaign failed to load. Check the console (F12).', 'info');
        homepageEl?.classList.remove('hidden');
    }
}

function registerCampaignOnWindow() {
    if (!document.getElementById('campaign-btn')) {
        console.error('RocketIO: #campaign-btn not in DOM. Hard-refresh the page (Ctrl+Shift+R).');
        return;
    }
    window.rocketioOpenCampaign = (e) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        if (!homepageEl) return;
        openSentinelCampaignFromMenu(e);
    };
}
registerCampaignOnWindow();
if (campaignScreenEl && !campaignScreenEl.classList.contains('hidden')) {
    renderCampaignMissionList();
}

/**
 * Show the loading overlay, then run `work` once the browser has painted it.
 * World generation is synchronous and blocks the main thread, so we yield across
 * two animation frames first to guarantee the spinner actually renders.
 * @param {() => void} work
 */
function showLoadingThen(work) {
    const ov = document.getElementById('loading-overlay');
    if (!ov) {
        work();
        return;
    }
    ov.classList.remove('hidden');
    requestAnimationFrame(() =>
        requestAnimationFrame(() => {
            try {
                work();
            } finally {
                ov.classList.add('hidden');
            }
        })
    );
}

const byId = (id) => document.getElementById(id);
function initWorld(
    mapSize,
    mapStyle,
    playerCount,
    playerName,
    victoryConfig,
    difficulty = 'normal',
    campaign = null,
    playerOptions = null
) {
    // Discard the keys used to navigate setup before accepting battlefield orders.
    Input.clearFrame();
    if (!campaign && victoryConfig.mode === 'ferry_run') {
        playerCount = 2;
        mapStyle = 'ferry_run';
    }
    const rwMap = getRealWorldMap(mapStyle);
    const radius = rwMap ? parseTemplate(rwMap.rows).naturalRadius : getEffectiveMapRadius(mapSize, playerCount);
    grid = campaign
        ? new HexGrid(radius, 30, mapStyle, playerCount, getMissionById(campaign?.missionId)?.seed)
        : pickMap(radius, mapStyle, playerCount, playerOptions?.seed, byId('fair-start').checked);
    game = new Game(grid);
    resetSelection();
    multiSelected = [];
    prevSpeedBeforePause = 1;
    setSpeed(1);
    infoPanel.classList.add('hidden');
    buildBtns.forEach((btn) => btn.classList.remove('campaign-locked'));
    game.aiDifficulty = difficulty;
    game.diplomacyEnabled = campaign ? false : Input.getSetting('diplomacyEnabled') !== false;
    syncBuildKeyLabels();
    renderer = new Renderer(canvas, grid, camera);
    Object.assign(renderer.settings, Input.visualSettings());

    camera.x = 0;
    camera.y = 0;
    camera.scale = 0.6;

    const po = playerOptions && typeof playerOptions === 'object' ? playerOptions : {};
    const startOpt = {
        training: !!campaign,
        swap: !!po.swap,
        balanced: po.balanced,
        humanFactionId: po.humanFactionId != null ? po.humanFactionId | 0 : 0,
        humanLeaderIdx: po.humanLeaderIdx != null ? po.humanLeaderIdx | 0 : 0,
    };
    if (mapStyle === 'ferry_run') {
        const selected = byId('ferry-rival').value;
        const rival = po.rival ?? (selected === '' ? Math.floor(Math.random() * FACTIONS.length) : Number(selected));
        game.rival = rival;
        startOpt.seats = [
            null,
            {
                bot: true,
                factionId: rival,
                leaderIdx: (rival + startOpt.humanLeaderIdx) % 3,
                opening: (rival + startOpt.humanFactionId) % 2,
            },
        ];
    }
    game.start(playerCount, playerName, victoryConfig, startOpt);
    game.campaign = null;
    byId('dispatch').classList.add('hidden');
    if (!campaign) {
        beginRecording(game, mapStyle);
        game.mapSize = mapSize;
        game.planning = !!po.plan;
        initReview(game, Input.getSetting('collect-stats'));
        if (game.planning) {
            game.paused = true;
            for (const o of po.queue || []) {
                const t = grid.getTile(o.at.q, o.at.r);
                if (!t || !issue(game, 'build', t, o.value)) showNoti('Skipped an unavailable opening site', 'info');
            }
        }
    }

    byId('race').classList.toggle('hidden', !!campaign);
    byId('race-guide').classList.toggle('hidden', !game.ferry && victoryConfig.mode !== 'domination');
    byId('race-guide').textContent = game.ferry ? 'Show piers' : 'Find border';
    byId('blueprint').classList.toggle('hidden', !game.planning);
    byId('upgrade-first').classList.add('hidden');
    if (!campaign) refreshObjective();

    if (campaign && campaign.missionId != null) {
        const m = getMissionById(campaign.missionId);
        if (m && m.implemented) {
            game.campaign = {
                missionId: m.id,
                mission: m,
                freezeEnemyAi: !!m.freezeEnemyAi,
                _objectivePrimary: m.objectivePrimary,
                _objectiveHint: m.objectiveHint,
            };
            applyCampaignScenario(game, grid, m.id);
            game.combatLog.length = 0;
            game.lastOwnDamageTile = null;

            // Defensive guard: if the scenario somehow left the human player without a Government
            // (e.g. an old/buggy scenario script destroyed the starter without rebuilding),
            // restore a Gov L3 + adjacent MF L1 so we can't get instant-defeated by checkVictory.
            const humanHasGov = Array.from(grid.tiles.values()).some((t) => t.owner === 1 && t.structure?.type === 'G');
            if (!humanHasGov) {
                console.warn('[RocketIO] Scenario left the human without a Government — restoring starter.');
                const rebuildAt = Array.from(grid.tiles.values()).find(
                    (t) => t.buildable && !t.structure && (t.owner === 1 || t.owner == null)
                );
                if (rebuildAt) {
                    rebuildAt.owner = 1;
                    rebuildAt.contested = false;
                    game.buildStructure(rebuildAt, 'G', 1, 2, true);
                    const neighbor = new Hex(rebuildAt.q, rebuildAt.r)
                        .getNeighbors()
                        .map((h) => grid.getTile(h.q, h.r))
                        .find((t) => t && t.buildable && !t.structure);
                    if (neighbor) {
                        neighbor.owner = 1;
                        game.buildStructure(neighbor, 'MF', 1, 0, true, true);
                    }
                    if (game.campaign) game.campaign.buildTutorial = null;
                    game._markStructuresDirty();
                    game.updateBorders();
                    game.recomputeSupply();
                    game.recomputeFog();
                }
            }
        }
    }

    const p1Start =
        game.campaign?.objective?.focus ??
        Array.from(grid.tiles.values()).find((t) => t.owner === 1 && t.structure?.type === 'G');
    if (game.ferry) {
        camera.x = -45;
        camera.y = game.planning ? 0 : 35;
        camera.scale = game.planning ? Math.max(0.32, Math.min(0.59, (window.innerHeight - 396) / 540)) : 0.59;
    } else if (p1Start) {
        const pos = grid.hexToPixel(p1Start.q, p1Start.r);
        camera.x = -pos.x;
        camera.y = -pos.y;
    }

    {
        const p0 = game.players[0];
        const f0 = getFaction(p0.factionId);
        const l0 = f0.leaders[p0.leaderIdx] || f0.leaders[0];
        playerLabelEl.textContent = p0.name;
        const identity = document.createElement('small');
        identity.textContent = game.campaign ? 'Sentinel Command' : `${f0.code} · ${l0.name}`;
        if (!game.campaign) identity.insertAdjacentHTML('afterbegin', flag(p0.factionId));
        playerLabelEl.append(identity);
        if (game.campaign) game.players[1].name = 'Iron Compact';
        for (const element of document.querySelectorAll('#faction-build-group,#national-title,[data-type="SU"]'))
            element.classList.toggle('hidden', !!game.campaign);
        updateSignatureBuildButton(p0.factionId);
        updateFactionBuildButtons(p0.factionId);
    }
    if (playerPortraitEl) {
        const player = game.players[0];
        playerPortraitEl.innerHTML = game.campaign
            ? '<img src="./assets/signal.svg" alt="" />'
            : portrait(player.factionId, player.leaderIdx);
        playerPortraitEl.classList.remove('hidden');
    }
    updateDiplomacyBtnVisibility();
    lastLogEntry = null;
    lastDiploEventsLength = 0;
    _notifiedLockExpired.clear();
    combatLogEntries.innerHTML = '';
    lastDamageTakenSample = 0;
    musicIntensitySmoothed = 0;
    missileStarvedSince = 0;
    endShown = false;
    endOutcomeAt = 0;
}

function resize() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function isAttacker(tile) {
    if (!tile?.structure) return false;
    if (!TARGETABLE_TYPES.has(tile.structure.type)) return false;
    const s = tile.structure.stats;
    return !!(s.damage && s.range);
}

// ============================================================================
//  INIT INPUT
// ============================================================================
Input.init();
registerOffline();
initSetup();
initDuel();
for (const button of document.querySelectorAll('.open-reference'))
    button.onclick = () => openGuide(Number(document.getElementById('faction-select').value) || 0);
document.getElementById('battle-guide').onclick = () => {
    if (!game) return;
    const active = game;
    const resume = !active.paused;
    if (resume) setPaused(true);
    const tile = active.selectedTile;
    const fi = active.players[(tile?.owner || 1) - 1]?.factionId || 0;
    openGuide(
        selectedBuildType ? active.players[0].factionId : fi,
        selectedBuildType || tile?.structure?.type || (active.campaign ? 'RL' : 'SU'),
        () => {
            if (resume && active === game && !active.ended) setPaused(false);
        }
    );
};

// ============================================================================
//  HOMEPAGE WIRING
// ============================================================================
let selectedPlayerCount = 4;
let selectedMapSize = 'medium';
let selectedMapStyle = 'pangaea';
let selectedVictoryMode = 'conquest';
let selectedVictoryParam = null;
let selectedDifficulty = 'normal';
let commanderName = 'COMMANDER';

function wireOptionRow(rowId, callback) {
    document.querySelectorAll(`#${rowId} .option-btn`).forEach((btn) => {
        btn.setAttribute('aria-pressed', btn.classList.contains('selected'));
        btn.addEventListener('click', () => {
            document.querySelectorAll(`#${rowId} .option-btn`).forEach((b) => {
                b.classList.toggle('selected', b === btn);
                b.setAttribute('aria-pressed', b === btn);
            });
            callback(btn.dataset.value);
        });
    });
}

function updatePlayerCountDiplomacyHint() {
    const el = document.getElementById('diplomacy-player-hint');
    if (!el) return;
    const show = selectedPlayerCount < 3;
    el.classList.toggle('hidden', !show);
}
wireOptionRow('player-count-row', (v) => {
    selectedPlayerCount = parseInt(v, 10);
    updatePlayerCountDiplomacyHint();
});
updatePlayerCountDiplomacyHint();
wireOptionRow('map-size-row', (v) => {
    selectedMapSize = v;
});
wireOptionRow('map-style-row', (v) => {
    selectedMapStyle = v;
    document.getElementById('map-size-row').parentElement.classList.toggle('hidden', !!getRealWorldMap(v));
});
wireOptionRow('difficulty-row', (v) => {
    selectedDifficulty = v;
});
wireOptionRow('victory-mode-row', (v) => {
    selectedVictoryMode = v;
    const ferry = v === 'ferry_run';
    for (const k of ['player-count-row', 'map-style-row', 'map-size-row'])
        byId(k).parentElement.classList.toggle(
            'hidden',
            ferry || (k === 'map-size-row' && !!getRealWorldMap(selectedMapStyle))
        );
    byId('crossing-brief').classList.toggle('hidden', !ferry);
    byId('fair-label').classList.toggle('hidden', ferry);
    byId('chart-help').textContent = ferry ? 'Fixed channel · two seats · seed 6' : '';

    updateVictorySubPicker(v);
});

function updateVictorySubPicker(mode) {
    const sub = document.getElementById('victory-sub-picker');
    sub.innerHTML = '';
    sub.classList.add('hidden');
    selectedVictoryParam = null;

    const modeDef = VICTORY_MODES[mode.toUpperCase()];
    if (!modeDef) return;

    if (modeDef.options) {
        sub.classList.remove('hidden');
        modeDef.options.forEach((opt, i) => {
            const btn = document.createElement('button');
            btn.className = `option-btn${i === modeDef.options.indexOf(modeDef.defaultPct || modeDef.defaultN || modeDef.defaultMin) ? ' selected' : ''}`;
            if (mode === 'domination') {
                btn.textContent = `${Math.round(opt * 100)}%`;
                btn.dataset.value = opt;
                if (opt === modeDef.defaultPct) {
                    btn.classList.add('selected');
                    selectedVictoryParam = opt;
                }
            } else if (mode === 'blitz') {
                btn.textContent = opt;
                btn.dataset.value = opt;
                if (opt === modeDef.defaultN) {
                    btn.classList.add('selected');
                    selectedVictoryParam = opt;
                }
            } else if (mode === 'last_stand') {
                btn.textContent = `${opt}m`;
                btn.dataset.value = opt;
                if (opt === modeDef.defaultMin) {
                    btn.classList.add('selected');
                    selectedVictoryParam = opt;
                }
            }
            btn.addEventListener('click', () => {
                sub.querySelectorAll('.option-btn').forEach((b) => b.classList.remove('selected'));
                btn.classList.add('selected');
                selectedVictoryParam = parseFloat(btn.dataset.value);
            });
            sub.appendChild(btn);
        });
    }
}

document.getElementById('play-btn')?.addEventListener('click', () => {
    const code = parseCode(byId('seed-code').value.trim());
    if (!code) {
        byId('chart-help').textContent = 'Use a whole-number seed or an opening copied from results.';
        return;
    }

    const nameInput = document.getElementById('player-name');
    commanderName = (nameInput.value || '').trim().toUpperCase() || 'COMMANDER';
    activeCampaign = null;
    endReturnTarget = 'home';
    endShown = false;
    endOutcomeAt = 0;
    closeCampaignScreen();
    hideCampaignQuestPanel();
    closeCampaignBriefingInGame();
    homepageEl.classList.add('hidden');
    appEl.classList.remove('hidden');

    SFX.init();
    SFX.setSfxVolume(Input.getSetting('sfxVolume') ?? 0.7);
    SFX.setMusicVolume(Input.getSetting('musicVolume') ?? 0.7);
    SFX.setSfxEnabled(Input.getSetting('sfxEnabled') !== false);
    SFX.setMusicEnabled(Input.getSetting('musicEnabled') !== false);

    const victoryConfig = code.mode
        ? { mode: code.mode, param: code.param }
        : { mode: selectedVictoryMode, param: selectedVictoryParam };
    const fSel = document.getElementById('faction-select');
    const lSel = document.getElementById('leader-select');
    const hF = fSel ? parseInt(fSel.value, 10) || 0 : 0;
    const hL = lSel ? parseInt(lSel.value, 10) || 0 : 0;
    showLoadingThen(() => {
        initWorld(
            code.size || selectedMapSize,
            code.style || selectedMapStyle,
            code.count || selectedPlayerCount,
            commanderName,
            victoryConfig,
            code.level || selectedDifficulty,
            null,
            {
                humanFactionId: code.faction ?? hF,
                humanLeaderIdx: code.leader ?? hL,
                seed: code.seed,
                swap: code.swap,
                balanced: code.balanced,
                rival: code.rival,
                plan: byId('plan-start').checked || !!code.actions,
                queue: code.actions
                    ?.split(',')
                    .filter(Boolean)
                    .map((a) => {
                        const [value, q, r] = a.split('.');
                        return { value, at: { q: +q, r: +r } };
                    }),
            }
        );
        if (!loopRunning) {
            loopRunning = true;
            requestAnimationFrame(loop);
        }
    });
});

document.getElementById('quick-start-btn')?.addEventListener('click', () => startCampaignMission(1));

const progressFile = document.getElementById('progress-file');
const progressNotice = document.getElementById('progress-notice');
document.getElementById('save-progress').onclick = () => {
    const link = document.createElement('a');
    link.download = 'Sentinel-progress.json';
    link.href = URL.createObjectURL(new Blob([exportProgress()], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
document.getElementById('load-progress').onclick = () => progressFile.click();
progressFile.onchange = async () => {
    const file = progressFile.files[0];
    if (!file) return;
    try {
        if (file.size > 4096) throw new Error('Oversized progress file');
        const count = mergeProgress(await file.text());
        renderCampaignMissionList();
        progressNotice.textContent = 'Progress merged · ' + count + ' of 10 chapters cleared in sequence.';
    } catch {
        progressNotice.textContent = 'Choose a Sentinel progress file. Your existing chapters are unchanged.';
    } finally {
        progressFile.value = '';
    }
};
campaignBackBtn?.addEventListener('click', () => {
    closeCampaignScreen();
    homepageEl.classList.remove('hidden');
});

campaignBriefingBegin?.addEventListener('click', () => {
    closeCampaignBriefingInGame();
});

document.getElementById('tutorial-btn')?.addEventListener('click', () => {
    tutorialOverlay.classList.remove('hidden');
    renderTutorial(0);
});

document.getElementById('settings-btn-home')?.addEventListener('click', () => openSettings());

// ============================================================================
//  TUTORIAL
// ============================================================================
let tutStep = 0;
function renderTutorial(step) {
    tutStep = Math.max(0, Math.min(TUTORIAL_PAGES.length - 1, step));
    tutBody.innerHTML = formatInstructions(TUTORIAL_PAGES[tutStep], Input.getKeybinds());
    tutStepLabel.textContent = `${tutStep + 1} / ${TUTORIAL_PAGES.length}`;
    tutProgressFill.style.width = `${((tutStep + 1) / TUTORIAL_PAGES.length) * 100}%`;
    tutPrev.disabled = tutStep === 0;
    tutNext.textContent = tutStep === TUTORIAL_PAGES.length - 1 ? 'CLOSE' : 'NEXT';
}
tutPrev.addEventListener('click', () => renderTutorial(tutStep - 1));
tutNext.addEventListener('click', () => {
    if (tutStep === TUTORIAL_PAGES.length - 1) tutorialOverlay.classList.add('hidden');
    else renderTutorial(tutStep + 1);
});

// ============================================================================
//  SETTINGS
// ============================================================================
let settingsOpen = false;

function openSettings() {
    if (settingsOpen) return;
    settingsOpen = true;

    // Always hide the game menu so settings sits on top.
    if (gameMenu) gameMenu.classList.add('hidden');
    gameMenuOpen = false;

    // Always pause while in settings (no-op on homepage / post-game).
    if (game && !game.paused) setPaused(true);

    settingsOverlay.classList.remove('hidden');
    document.getElementById('settings-body').scrollTop = 0;
    renderKeybindList();
    syncSettingsToggles();
}

function closeSettings() {
    if (!settingsOpen) {
        settingsOverlay.classList.add('hidden');
        Input.stopRebind();
        return;
    }
    settingsOverlay.classList.add('hidden');
    Input.stopRebind();
    settingsOpen = false;

    syncCampaignBuildQuestPanel();
    syncBuildKeyLabels();
    if (!tutorialOverlay.classList.contains('hidden')) renderTutorial(tutStep);

    // Return directly to the game (no forced trip through Resume).
    if (game) setPaused(false);
}
document.getElementById('settings-close')?.addEventListener('click', closeSettings);

settingsOverlay.querySelector('.tutorial-backdrop')?.addEventListener('click', closeSettings);

function renderKeybindList() {
    const list = document.getElementById('keybind-list');
    if (!list) return;
    list.innerHTML = '';
    const binds = Input.getKeybinds();
    for (const [action, code] of Object.entries(binds)) {
        const label = document.createElement('span');
        label.className = 'keybind-action';
        const unit = action.startsWith('build_') ? action.slice(6) : null;
        if (unit && UNIT_STATS[unit]) {
            label.innerHTML = unitMark(unit);
            label.append('Build ' + UNIT_STATS[unit].name);
        } else label.textContent = action.replace(/_/g, ' ');
        const keyBtn = document.createElement('button');
        keyBtn.className = 'keybind-key';
        keyBtn.textContent = Input.getDisplayName(code);
        keyBtn.addEventListener('click', () => {
            keyBtn.classList.add('listening');
            keyBtn.textContent = '...';
            Input.startRebind(action, (act, newCode) => {
                keyBtn.classList.remove('listening');
                if (act) {
                    keyBtn.textContent = Input.getDisplayName(newCode);
                    renderKeybindList();
                } else {
                    keyBtn.textContent = Input.getDisplayName(binds[action]);
                }
            });
        });
        list.appendChild(label);
        list.appendChild(keyBtn);
    }
}
document.getElementById('reset-keybinds-btn')?.addEventListener('click', () => {
    Input.resetKeybinds();
    renderKeybindList();
});

const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const effectSwitches = {
    'opt-screen-shake': 'screenShake',
    'opt-trails': 'projectileTrails',
    'opt-particles': 'combatParticles',
    'opt-idle': 'idleAnimations',
};
const effectRows = {
    'opt-effects-row': 'effects',
    'opt-projectile-visual-row': 'projectileVisual',
};

function syncEffects() {
    const choices = Input.visualSettings();
    if (renderer) Object.assign(renderer.settings, choices);
    const system = motionPreference?.matches;
    const minimal = system || choices.effects === 'minimal';
    document.body.classList.toggle('minimal-effects', minimal);
    for (const [id, key] of Object.entries(effectRows)) {
        document
            .getElementById(id)
            .querySelectorAll('button')
            .forEach((button) => {
                const selected = button.dataset.value === choices[key];
                button.classList.toggle('selected', selected);
                button.setAttribute('aria-pressed', String(selected));
            });
    }
    for (const [id, key] of Object.entries(effectSwitches)) {
        const control = document.getElementById(id);
        const noTrails = key === 'projectileTrails' && choices.projectileVisual === 'none';
        control.disabled = minimal || noTrails;
        control.checked = !control.disabled && !!choices[key];
    }
    document.getElementById('effects-hint').textContent = system
        ? 'Your device requests reduced motion. Minimal effects stay on while that preference is active.'
        : choices.effects === 'minimal'
          ? 'Stops decorative motion and flashes. Build timers and defense charges stay visible.'
          : choices.effects === 'full'
            ? 'Keeps your chosen effects in large battles. May slow down busy maps.'
            : 'Busy battles use fewer sparks and pause idle animations and trails. Your choices return when the map quiets down.';
    const density = {
        none: 'Hide missiles and volley counts. Threat rings have their own switch under Visuals.',
        low: 'Show up to 16 missiles, one per group.',
        medium: minimal
            ? 'Show up to 16 missiles.'
            : choices.effects === 'auto'
              ? 'Show up to 48 missiles, or 24 in busy battles.'
              : 'Show up to 48 missiles.',
        high: 'Show up to 100 missiles.',
        unlimited: 'Draw every visible missile. Heavy volleys can slow down the game.',
    };
    document.getElementById('density-hint').textContent =
        density[choices.projectileVisual] + ' Every shot still counts.';
}

for (const [id, key] of Object.entries(effectRows)) {
    document
        .getElementById(id)
        .querySelectorAll('button')
        .forEach((button) => {
            button.addEventListener('click', () => {
                Input.setSetting(key, button.dataset.value);
                syncEffects();
            });
        });
}
for (const [id, key] of Object.entries(effectSwitches)) {
    const control = document.getElementById(id);
    control.addEventListener('change', () => {
        Input.setSetting(key, control.checked);
        syncEffects();
    });
}
motionPreference?.addEventListener('change', syncEffects);
syncEffects();

function syncSettingsToggles() {
    const qb = document.getElementById('opt-quick-build');
    const hu = document.getElementById('opt-hover-upgrade');
    const dp = document.getElementById('opt-drag-paint');

    const tr = document.getElementById('opt-threat-rings');
    const hr = document.getElementById('opt-hover-range');
    const fs = document.getElementById('opt-fullscreen');
    const dipl = document.getElementById('opt-diplomacy');
    const sx = document.getElementById('opt-sfx');
    const mx = document.getElementById('opt-music');
    const sVol = document.getElementById('opt-sfx-volume');
    const mVol = document.getElementById('opt-music-volume');
    if (qb) qb.checked = Input.getSetting('quickBuild');
    if (hu) hu.checked = Input.getSetting('hoverUpgrade');
    if (dp) dp.checked = Input.getSetting('dragPaintBuild');

    if (tr) tr.checked = Input.getSetting('threatRings') !== false;
    if (hr) hr.checked = Input.getSetting('hoverRange') !== false;
    if (fs) fs.checked = !!document.fullscreenElement;
    const aph = document.getElementById('opt-auto-pause-hidden');
    if (aph) aph.checked = Input.getSetting('autoPauseOnHidden') !== false;
    if (dipl) dipl.checked = Input.getSetting('diplomacyEnabled') !== false;
    if (sx) sx.checked = Input.getSetting('sfxEnabled') !== false;
    if (mx) mx.checked = Input.getSetting('musicEnabled') !== false;
    if (sVol) sVol.value = Math.round((Input.getSetting('sfxVolume') ?? 0.7) * 100);
    if (mVol) mVol.value = Math.round((Input.getSetting('musicVolume') ?? 0.7) * 100);
    syncEffects();
}
[
    'opt-quick-build',
    'opt-hover-upgrade',
    'opt-drag-paint',
    'opt-auto-pause-hidden',
    'opt-threat-rings',
    'opt-hover-range',
    'opt-diplomacy',
    'opt-sfx',
    'opt-music',
].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const key = {
        'opt-quick-build': 'quickBuild',
        'opt-hover-upgrade': 'hoverUpgrade',
        'opt-drag-paint': 'dragPaintBuild',
        'opt-auto-pause-hidden': 'autoPauseOnHidden',
        'opt-threat-rings': 'threatRings',
        'opt-hover-range': 'hoverRange',
        'opt-diplomacy': 'diplomacyEnabled',
        'opt-sfx': 'sfxEnabled',
        'opt-music': 'musicEnabled',
    }[id];
    el.addEventListener('change', () => {
        Input.setSetting(key, el.checked);
        if (renderer) Object.assign(renderer.settings, Input.visualSettings());
        if (key === 'diplomacyEnabled' && game) {
            issue(game, 'diplomacy', null, el.checked);
            updateDiplomacyBtnVisibility();
            if (!el.checked) closeDiplomacyPanel();
        }
        if (key === 'sfxEnabled') SFX.setSfxEnabled(el.checked);
        if (key === 'musicEnabled') SFX.setMusicEnabled(el.checked);
    });
});
function _wireVolumeSlider(id, settingKey, apply) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
        const v = Math.max(0, Math.min(100, parseInt(el.value, 10) || 0)) / 100;
        Input.setSetting(settingKey, v);
        apply(v);
    });
}
_wireVolumeSlider('opt-sfx-volume', 'sfxVolume', (v) => SFX.setSfxVolume(v));
_wireVolumeSlider('opt-music-volume', 'musicVolume', (v) => SFX.setMusicVolume(v));

const fsToggle = document.getElementById('opt-fullscreen');
if (fsToggle) {
    fsToggle.addEventListener('change', () => {
        if (fsToggle.checked) {
            document.documentElement.requestFullscreen().catch(() => {
                fsToggle.checked = false;
            });
        } else if (document.fullscreenElement) {
            document.exitFullscreen();
        }
    });
}
document.addEventListener('fullscreenchange', () => {
    const fs = document.getElementById('opt-fullscreen');
    if (fs) fs.checked = !!document.fullscreenElement;
});

// ============================================================================
//  INPUT
// ============================================================================
canvas.addEventListener('mousedown', (e) => {
    if (!game) return;
    if (game.ended) return;
    if (game.review?.metrics) {
        const m = game.review.metrics;
        m.inputs ??= [];
        if (m.inputs.length < 5000)
            m.inputs.push({
                step: game.stepIndex,
                delay: Math.max(0, Math.round(performance.now() - e.timeStamp)),
                action: selectedBuildType || 'inspect',
            });
    }
    // While paused, allow build placement (and right-click to cancel build mode);
    // construction progress is naturally frozen because game.gameTime doesn't advance.
    if (game.paused && !selectedBuildType && !(e.button === 2)) return;
    if (e.button === 0) {
        const worldPos = camera.screenToWorld(e.clientX, e.clientY, canvas.clientWidth, canvas.clientHeight);
        const hex = grid.pixelToHex(worldPos.x, worldPos.y);
        const tile = grid.getTile(hex.q, hex.r);

        if (tile) {
            if (selectedBuildType) {
                const m1c = m1BuildTutorialCheckPlace(game, selectedBuildType, tile);
                if (!m1c.ok) {
                    showNoti(m1c.msg, 'error');
                } else {
                    if (game.planning && game.recording.orders.length >= 3) {
                        showNoti('Three placed · Undo or Start', 'info');
                        return;
                    }
                    const success = issue(game, 'build', tile, selectedBuildType);
                    if (!success) {
                        showNoti(game.buildPreview(tile, selectedBuildType, 1).reason, 'error');
                    } else {
                        const m1n = m1OnBuildPlaced(game, selectedBuildType, tile, true);
                        if (m1n?.nudge === 'next') {
                            const next = game.campaign.buildTutorial.steps[game.campaign.buildTutorial.step];
                            if (game.campaign.missionId === 1)
                                showNoti('Choose a second site or upgrade the first launcher.', 'info');
                            else
                                showNoti(
                                    `Next: ${next.label} — ${keyLabel(next.action, Input.getKeybinds())}, then the pulsing hex.`,
                                    'info'
                                );
                        }
                        if (m1n?.nudge === 'complete' && game.campaign.missionId === 1) finishLesson();
                        else if (m1n?.nudge === 'complete') {
                            showNoti(
                                'Build drill complete. Main objective is in the op panel — take their Government.',
                                'success'
                            );
                        }
                        syncCampaignBuildQuestPanel();
                        updateM1BuildButtonLock();
                        m1AutoselectBuild();
                    }
                }
                if (m1c.ok && !game.campaign?.buildTutorial?.active && !Input.getSetting('quickBuild'))
                    resetSelection();
                dragPaintedHexes = new Set();
                dragPaintWarned = false;
                if (tile) dragPaintedHexes.add(`${tile.q},${tile.r}`);
            } else if (e.ctrlKey) {
                if (tile.owner === 1 && tile.structure) {
                    const idx = multiSelected.findIndex((t) => t.q === tile.q && t.r === tile.r);
                    if (idx >= 0) {
                        multiSelected.splice(idx, 1);
                    } else {
                        multiSelected.push(tile);
                    }
                    if (multiSelected.length > 0) {
                        showMultiSelectPanel();
                    } else {
                        infoPanel.classList.add('hidden');
                    }
                }
            } else if (isAttacker(tile) && tile.owner === 1) {
                multiSelected = [];
                game.isTargeting = true;
                game.currentTargetSource = tile;
                selectTile(tile);
            } else {
                multiSelected = [];
                selectTile(tile);
            }
        }
        isDragging = true;
        didDrag = false;
        dragStartPos = { x: e.clientX, y: e.clientY };
    } else if (e.button === 2) {
        if (selectedBuildType) {
            resetSelection();
        } else if (game.isTargeting) {
            game.isTargeting = false;
            game.currentTargetSource = null;
            isDragging = false;
        } else {
            isRightClickDragging = true;
        }
    }
    lastMousePos = { x: e.clientX, y: e.clientY };
});

canvas.addEventListener('mousemove', (e) => {
    const dx = e.clientX - lastMousePos.x;
    const dy = e.clientY - lastMousePos.y;
    if (isRightClickDragging) camera.pan(dx, dy);
    if (isDragging && !selectedBuildType && !game?.isTargeting) {
        const ddx = e.clientX - dragStartPos.x;
        const ddy = e.clientY - dragStartPos.y;
        if (Math.hypot(ddx, ddy) > 5) {
            didDrag = true;
            camera.pan(dx, dy);
        }
    }
    if (isDragging && selectedBuildType) {
        const ddx = e.clientX - dragStartPos.x;
        const ddy = e.clientY - dragStartPos.y;
        if (Math.hypot(ddx, ddy) > 5) didDrag = true;
    }

    if (game) {
        game.mousePos = { x: e.clientX, y: e.clientY };
        const worldPos = camera.screenToWorld(e.clientX, e.clientY, canvas.clientWidth, canvas.clientHeight);
        const hex = grid.pixelToHex(worldPos.x, worldPos.y);
        const tile = grid.getTile(hex.q, hex.r);
        if (renderer) {
            renderer.hoverTile = tile || null;
            renderer.buildGhostType = selectedBuildType;
            renderer.buildGhostLevel = selectedBuildLevel;
            if (selectedBuildType) {
                const help = document.getElementById('placement-tip');
                const preview = game.buildPreview(tile, selectedBuildType, 1);
                const pair = pairing(selectedBuildType, game.players[0].factionId);
                if (help) {
                    const on = preview.ok && pair && game.formationActive(tile, selectedBuildType, 2, 1);
                    help.classList.toggle('ready', !!on);
                    help.textContent = placementReadout(game, tile, selectedBuildType) || placement(selectedBuildType);
                }
                const price = document.getElementById('placement-price');
                const { cost, rebate = 0 } = preview;
                const amount = cost ?? UNIT_STATS[selectedBuildType].levels[0].cost;
                const remaining = (game.campaign?.objective?.budget ?? Infinity) - amount + rebate;
                if (price)
                    price.textContent =
                        `$${amount}` +
                        (rebate ? ` (+$${rebate} back)` : '') +
                        (remaining < 0 ? ' · Over allowance' : remaining < 425 ? ' · Below $425 for another post' : '');
            }
        }

        if (
            isDragging &&
            selectedBuildType &&
            !game.campaign?.buildTutorial?.active &&
            Input.getSetting('dragPaintBuild') &&
            tile
        ) {
            const key = `${tile.q},${tile.r}`;
            if (!dragPaintedHexes.has(key)) {
                dragPaintedHexes.add(key);
                if (game.planning) return;
                const ok = issue(game, 'build', tile, selectedBuildType);
                if (!ok && !dragPaintWarned) {
                    const { cost } = game.buildPreview(tile, selectedBuildType, 1);
                    if (cost != null && game.players[0].gold < cost) {
                        showNoti('Out of gold', 'error');
                        dragPaintWarned = true;
                    }
                }
            }
        }

        updateHoverChip(tile, e.clientX, e.clientY);

        // Edge-of-screen pan while in build mode
        if (selectedBuildType) {
            const margin = 40;
            const edgeSpeed = 12 / camera.scale;
            if (e.clientX < margin) camera.x += edgeSpeed;
            if (e.clientX > canvas.clientWidth - margin) camera.x -= edgeSpeed;
            if (e.clientY < margin) camera.y += edgeSpeed;
            if (e.clientY > canvas.clientHeight - margin) camera.y -= edgeSpeed;
        }
    }
    lastMousePos = { x: e.clientX, y: e.clientY };
});

canvas.addEventListener('mouseup', (e) => {
    if (!game) return;
    if (game.isTargeting && game.currentTargetSource && didDrag) {
        const src = game.currentTargetSource;
        const worldPos = camera.screenToWorld(e.clientX, e.clientY, canvas.clientWidth, canvas.clientHeight);
        const hex = grid.pixelToHex(worldPos.x, worldPos.y);
        const targetTile = grid.getTile(hex.q, hex.r);

        if (src?.structure && targetTile && targetTile !== src) {
            if (Hex.distance(src, targetTile) <= src.structure.stats.range) {
                if (issue(game, 'target', src, targetTile)) {
                    showNoti(`Target locked: (${targetTile.q}, ${targetTile.r})`, 'success');
                    selectTile(src);
                } else showNoti('Choose a visible enemy structure', 'error');
            } else {
                showNoti('Target out of range', 'error');
            }
        }
    }
    isDragging = false;
    isRightClickDragging = false;
    game.isTargeting = false;
    dragPaintedHexes = new Set();
});

canvas.addEventListener(
    'wheel',
    (e) => {
        e.preventDefault();
        const delta = e.deltaY > 0 ? 0.88 : 1.14;
        camera.zoom(delta, e.clientX, e.clientY, canvas.clientWidth, canvas.clientHeight);
    },
    { passive: false }
);

canvas.addEventListener('dblclick', (e) => {
    if (!game) return;
    const worldPos = camera.screenToWorld(e.clientX, e.clientY, canvas.clientWidth, canvas.clientHeight);
    const hex = grid.pixelToHex(worldPos.x, worldPos.y);
    const tile = grid.getTile(hex.q, hex.r);
    if (tile && tile.owner === 1 && tile.structure && !selectedBuildType) {
        const sType = tile.structure.type;
        multiSelected = [];
        for (const t of grid.tiles.values()) {
            if (t.owner === 1 && t.structure?.type === sType) {
                multiSelected.push(t);
            }
        }
        if (multiSelected.length > 0) {
            showNoti(`Selected all ${multiSelected.length} ${UNIT_STATS[sType]?.name || sType}`, 'success');
            showMultiSelectPanel();
        }
    }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

let minimapDragging = false;
function centerCameraFromMinimapEvent(e) {
    if (!game || !renderer || !miniCanvas) return;
    const rect = miniCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const sx = miniCanvas.width / rect.width;
    const sy = miniCanvas.height / rect.height;
    const px = mx * sx,
        py = my * sy;
    const scale = renderer._miniScale;
    const cx = renderer._miniCx,
        cy = renderer._miniCy;
    if (!scale) return;
    camera.x = -(px - cx) / scale;
    camera.y = -(py - cy) / scale;
}
miniCanvas?.addEventListener('mousedown', (e) => {
    minimapDragging = true;
    centerCameraFromMinimapEvent(e);
    e.preventDefault();
    e.stopPropagation();
});
window.addEventListener('mousemove', (e) => {
    if (minimapDragging) centerCameraFromMinimapEvent(e);
});
window.addEventListener('mouseup', () => {
    minimapDragging = false;
});

function clearDragState() {
    isDragging = false;
    isRightClickDragging = false;
    didDrag = false;
    dragPaintedHexes = new Set();
    if (game) {
        game.isTargeting = false;
        game.currentTargetSource = null;
    }
}

window.addEventListener('mouseup', (e) => {
    if (e.target === canvas) return;
    clearDragState();
});
window.addEventListener('blur', clearDragState);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        clearDragState();
        stopReading();
        if (
            game &&
            !game.paused &&
            !game.winner &&
            !game.defeated.has(1) &&
            Input.getSetting('autoPauseOnHidden') !== false
        ) {
            setPaused(true);
        }
    }
});

// ============================================================================
//  KEYBOARD via Input module
// ============================================================================
function handleInput() {
    if (settingsOpen) {
        if (Input.consumePress('cancel')) closeSettings();
        return;
    }
    if (!game || document.getElementById('field-guide') || !campaignBriefingOverlay.classList.contains('hidden'))
        return;

    const speed = 18;
    if (Input.isDown('pan_up')) camera.y += speed / camera.scale;
    if (Input.isDown('pan_down')) camera.y -= speed / camera.scale;
    if (Input.isDown('pan_left')) camera.x += speed / camera.scale;
    if (Input.isDown('pan_right')) camera.x -= speed / camera.scale;

    if (Input.consumePress('cancel')) {
        if (diplomacyOpen) {
            closeDiplomacyPanel();
        } else if (game.isTargeting) {
            game.isTargeting = false;
            game.currentTargetSource = null;
            isDragging = false;
        } else if (selectedBuildType) {
            resetSelection();
        } else if (multiSelected.length > 0) {
            multiSelected = [];
            infoPanel.classList.add('hidden');
        } else if (!infoPanel.classList.contains('hidden')) {
            infoPanel.classList.add('hidden');
        } else {
            toggleGameMenu();
        }
    }

    if (game.planning && Input.consumePress('pause')) {
        startPlan();
        return;
    }
    if (Input.consumePress('pause')) {
        setPaused(!game.paused);
    }

    if (Input.consumePress('speed_up') && !game.paused) setSpeed(Math.min(3, game.speedMultiplier + 1));
    if (Input.consumePress('speed_down') && !game.paused) setSpeed(Math.max(1, game.speedMultiplier - 1));

    if (Input.consumePress('toggle_log')) {
        const entries = document.getElementById('combat-log-entries');
        const log = document.getElementById('combat-log');
        if (entries && log) {
            document.getElementById('combat-log-toggle').click();
        }
    }

    if (Input.consumePress('cycle_minimap_stats')) {
        minimapStatPage = (minimapStatPage + 1) % MINIMAP_STAT_PAGE_COUNT;
    }

    if (Input.consumePress('upgrade') && !isDragging) {
        if (game.campaign?.buildTutorial?.active) {
            showNoti('Finish the training builds first (pulsing hexes).', 'error');
        } else if (multiSelected.length > 0) {
            let upgraded = 0;
            for (const tile of multiSelected) {
                if (issue(game, 'upgrade', tile)) upgraded++;
            }
            if (upgraded > 0) {
                showNoti(`Upgraded ${upgraded} structures!`, 'success');
                showMultiSelectPanel();
            } else {
                showNoti("Can't upgrade", 'error');
            }
        } else {
            const target =
                Input.getSetting('hoverUpgrade') && renderer?.hoverTile?.owner === 1
                    ? renderer.hoverTile
                    : game.selectedTile;
            if (target && target.owner === 1 && target.structure) {
                if (issue(game, 'upgrade', target)) {
                    showNoti('Upgraded!', 'success');
                    if (target === game.selectedTile) selectTile(target);
                } else {
                    showNoti("Can't upgrade", 'error');
                }
            }
        }
    }

    if (Input.consumePress('upgrade_all')) {
        if (game.campaign?.buildTutorial?.active) {
            showNoti('Finish the training builds first.', 'error');
        } else {
            const count = issue(game, 'upgradeAll');
            if (count > 0) showNoti(`Upgraded ${count} structures!`, 'success');
            else showNoti('Nothing to upgrade', 'error');
            if (multiSelected.length > 0) showMultiSelectPanel();
            if (game.selectedTile && !infoPanel.classList.contains('hidden')) selectTile(game.selectedTile);
        }
    }

    if (Input.consumePress('demolish')) {
        if (game.campaign?.buildTutorial?.active) {
            showNoti('No demolitions during training — follow the pulsing hexes.', 'error');
        } else if (multiSelected.length > 0) {
            let totalRefund = 0;
            const count = multiSelected.length;
            for (const tile of [...multiSelected]) {
                const r = issue(game, 'demolish', tile);
                if (r !== false) totalRefund += r;
            }
            if (totalRefund > 0) showNoti(`Demolished ${count} (+$${totalRefund})`, 'success');
            multiSelected = [];
            infoPanel.classList.add('hidden');
        } else {
            const target = renderer?.hoverTile?.owner === 1 ? renderer.hoverTile : game.selectedTile;
            if (target && target.owner === 1 && target.structure) {
                const refund = issue(game, 'demolish', target);
                if (refund !== false) {
                    showNoti(`Demolished (+$${refund})`, 'success');
                    infoPanel.classList.add('hidden');
                }
            }
        }
    }

    if (Input.consumePress('center_cap')) {
        const gov = Array.from(grid.tiles.values()).find((t) => t.owner === 1 && t.structure?.type === 'G');
        if (gov) {
            const pos = grid.hexToPixel(gov.q, gov.r);
            camera.x = -pos.x;
            camera.y = -pos.y;
        }
    }

    if (Input.consumePress('center_last_hit')) {
        if (game.lastOwnDamageTile) {
            const pos = grid.hexToPixel(game.lastOwnDamageTile.q, game.lastOwnDamageTile.r);
            camera.x = -pos.x;
            camera.y = -pos.y;
        } else {
            showNoti('No recent hits', 'info');
        }
    }

    if (Input.consumePress('settings')) openSettings();

    // Build hotkeys
    // Resolve by unit ID because the signature lives in the national section.
    const buildTypes = [
        'G',
        'MF',
        'TH',
        'PT',
        'AAS',
        'EW',
        'BUNK',
        'RC',
        'RL',
        'AB',
        'ICBM',
        'SU',
        'B',
        'M',
        'D',
        'CV',
        'DDG',
        'AF',
        'SSG',
    ];
    buildTypes.forEach((type) => {
        if (Input.consumePress(`build_${type}`)) {
            if (game.campaign?.buildTutorial?.active) {
                const st = game.campaign.buildTutorial.steps[game.campaign.buildTutorial.step];
                if (st && type !== st.type) {
                    showNoti(
                        `Training: use the ${st.label} hotkey (key ${keyLabel(st.action, Input.getKeybinds())}) first.`,
                        'error'
                    );
                    return;
                }
            }
            const btn = document.querySelector(`.build-btn[data-type="${type}"]`);
            if (btn) btn.click();
        }
    });

    if (Input.consumePress('select_all_type')) {
        const hover = renderer?.hoverTile;
        const ref = hover?.owner === 1 && hover?.structure ? hover : game.selectedTile;
        if (ref && ref.owner === 1 && ref.structure) {
            const sType = ref.structure.type;
            multiSelected = [];
            for (const tile of grid.tiles.values()) {
                if (tile.owner === 1 && tile.structure?.type === sType) {
                    multiSelected.push(tile);
                }
            }
            if (multiSelected.length > 0) {
                showNoti(`Selected ${multiSelected.length} ${UNIT_STATS[sType]?.name || sType}`, 'success');
                showMultiSelectPanel();
            }
        }
    }
}

// ============================================================================
//  SPEED CONTROLS
// ============================================================================
function setSpeed(mult) {
    if (!game || game.planning) return;
    if (mult > 0) prevSpeedBeforePause = mult;
    game.speedMultiplier = mult;
    game.paused = mult === 0;
    pauseOverlay.classList.toggle('hidden', !game.paused);
    document.getElementById('speed-pause').classList.toggle('active', mult === 0);
    document.getElementById('speed-1x').classList.toggle('active', mult === 1);
    document.getElementById('speed-2x').classList.toggle('active', mult === 2);
    document.getElementById('speed-3x').classList.toggle('active', mult === 3);
}

function setPaused(pause) {
    if (!game) return;
    if (pause) {
        setSpeed(0);
    } else {
        setSpeed(prevSpeedBeforePause || 1);
    }
}
document.getElementById('speed-pause')?.addEventListener('click', () => setSpeed(0));
document.getElementById('speed-1x')?.addEventListener('click', () => setSpeed(1));
document.getElementById('speed-2x')?.addEventListener('click', () => setSpeed(2));
document.getElementById('speed-3x')?.addEventListener('click', () => setSpeed(3));

// ============================================================================
//  GAME MENU
// ============================================================================
function toggleGameMenu() {
    gameMenuOpen = !gameMenuOpen;
    gameMenu.classList.toggle('hidden', !gameMenuOpen);
    if (game) setPaused(gameMenuOpen);
}
document.getElementById('gear-btn')?.addEventListener('click', toggleGameMenu);

const helpToggleBtn = document.getElementById('help-toggle');
const helpPanel = document.getElementById('instructions');
helpToggleBtn?.addEventListener('click', () => {
    const willShow = helpPanel.classList.contains('hidden');
    helpPanel.classList.toggle('hidden', !willShow);
    helpToggleBtn.classList.toggle('active', willShow);
});
document.addEventListener('click', (e) => {
    if (!helpPanel || helpPanel.classList.contains('hidden')) return;
    if (helpPanel.contains(e.target) || helpToggleBtn?.contains(e.target)) return;
    helpPanel.classList.add('hidden');
    helpToggleBtn?.classList.remove('active');
});
document.getElementById('menu-resume')?.addEventListener('click', () => {
    gameMenuOpen = false;
    gameMenu.classList.add('hidden');
    if (game) setPaused(false);
});
document.getElementById('menu-settings')?.addEventListener('click', openSettings);
document.getElementById('menu-restart')?.addEventListener('click', () => {
    gameMenuOpen = false;
    gameMenu.classList.add('hidden');
    if (game) {
        endShown = false;
        endOutcomeAt = 0;
        endOverlay.classList.add('hidden');
        setPaused(false);
        if (activeCampaign) {
            startCampaignMission(activeCampaign.missionId);
        } else {
            retryMap(game.swap, game.planning);
        }
    }
});
let surrenderArmed = false;
let surrenderArmTimer = null;
document.getElementById('menu-surrender')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    if (!surrenderArmed) {
        surrenderArmed = true;
        btn.textContent = 'CONFIRM SURRENDER';
        btn.classList.add('armed');
        clearTimeout(surrenderArmTimer);
        surrenderArmTimer = setTimeout(() => {
            surrenderArmed = false;
            btn.textContent = 'SURRENDER';
            btn.classList.remove('armed');
        }, 3000);
        return;
    }
    clearTimeout(surrenderArmTimer);
    surrenderArmed = false;
    btn.textContent = 'SURRENDER';
    btn.classList.remove('armed');
    gameMenuOpen = false;
    gameMenu.classList.add('hidden');
    if (game) {
        issue(game, 'surrender');
        setPaused(false);
    }
});
document.getElementById('menu-quit')?.addEventListener('click', () => {
    gameMenuOpen = false;
    gameMenu.classList.add('hidden');
    endShown = false;
    endOutcomeAt = 0;
    appEl.classList.add('hidden');
    closeCampaignBriefingInGame();
    hideCampaignQuestPanel();
    if (activeCampaign) {
        homepageEl.classList.add('hidden');
        endReturnTarget = 'campaign';
        openCampaignScreen();
    } else {
        homepageEl.classList.remove('hidden');
    }
});

// ============================================================================
//  BUILD UI
// ============================================================================
let tooltipTimer = null;
buildBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
        const type = btn.dataset.type;
        if (game?.campaign && (type === 'SU' || FACTION_UNIT_STATS[type])) return;
        if (game?.campaign?.buildTutorial?.active) {
            const st = game.campaign.buildTutorial.steps[game.campaign.buildTutorial.step];
            if (st && type !== st.type) {
                showNoti(
                    `Training: select ${st.label} only (key ${keyLabel(st.action, Input.getKeybinds())}).`,
                    'error'
                );
                return;
            }
        }
        if (selectedBuildType === type) {
            // Guided builds are preselected; pressing the displayed shortcut must keep them selected.
            if (!game?.campaign?.buildTutorial?.active) resetSelection();
            return;
        }
        buildBtns.forEach((b) => b.classList.remove('active'));
        selectedBuildType = type;
        btn.classList.add('active');
        infoPanel.classList.add('hidden');

        const def = UNIT_STATS[type];
        const lvl = def.levels[0];
        const label = unitName(type, game.players[0].factionId);
        buildModeBanner.innerHTML = `<b>${label}</b> · <span id="placement-price">$${lvl.cost}</span> <span id="placement-tip">${placement(type)}</span> <span class="dim"> · Esc to cancel</span>`;
        buildModeBanner.classList.remove('hidden');
    });

    btn.addEventListener('focus', () => {
        if (game && btn.matches(':focus-visible')) showBuildTooltip(btn);
    });
    btn.addEventListener('blur', () => buildTooltip.classList.add('hidden'));
    btn.addEventListener('mouseenter', () => {
        tooltipTimer = setTimeout(() => showBuildTooltip(btn), 100);
    });
    btn.addEventListener('mouseleave', () => {
        clearTimeout(tooltipTimer);
        buildTooltip.classList.add('hidden');
    });
});

function infoStatRow(label, val) {
    return `<div class="info-row"><span class="info-label">${label}</span><span class="info-val">${val}</span></div>`;
}

function computeStructureDps(stats) {
    if (!stats.damage || !stats.interval) return null;
    const volley = stats.damage * ((stats.projectiles || 1) + (stats.airWing ? 1 : 0));
    return volley / (stats.interval / 1000);
}

function showBuildTooltip(btn) {
    const type = btn.dataset.type;
    if (!UNIT_STATS[type] || !game || !btn.matches(':hover')) return;
    const fi = game.players[0].factionId;
    const { role, why, where, third } = notes(type, fi);
    const html = `<small>${role} · $${UNIT_STATS[type].levels[0].cost}</small><h4>${unitName(type, fi)}</h4><p>${why}</p>
 <p><b>Where</b> ${placement(type)}. ${where}</p>
 <p class="unit-facts">${unitFacts(type, 0, fi)}</p><p><b>Level 3</b> ${third}</p>`;
    buildTooltip.innerHTML = html;
    buildTooltip.classList.remove('hidden');
    const rect = btn.getBoundingClientRect();
    const tw = buildTooltip.offsetWidth || 220;
    const th = buildTooltip.offsetHeight || 120;
    let left = rect.right + 8;
    if (left + tw > window.innerWidth - 8) left = Math.max(8, rect.left - tw - 8);
    let top = rect.top;
    if (top + th > window.innerHeight - 8) top = Math.max(8, window.innerHeight - th - 8);
    buildTooltip.style.left = `${left}px`;
    buildTooltip.style.top = `${top}px`;
}

function resetSelection() {
    if (renderer) renderer.suggested = null;
    selectedBuildType = null;
    selectedBuildLevel = 0;
    if (renderer) renderer.buildGhostType = null;
    buildBtns.forEach((b) => b.classList.remove('active'));
    buildModeBanner.classList.add('hidden');
}

function refreshBuildAffordability() {
    if (!game) return;
    const p = game.players[0];
    buildBtns.forEach((btn) => {
        const type = btn.dataset.type;
        const def = UNIT_STATS[type];
        if (!def) return;
        const lvl = def.levels[0];
        const canAfford = p.gold >= lvl.cost;
        btn.classList.toggle('cannot-afford', !canAfford);
        const costEl = btn.querySelector('.cost');
        if (costEl) costEl.textContent = `$${lvl.cost}`;
    });
    updateM1BuildButtonLock();
}

// ============================================================================
//  HOVER UPGRADE CHIP
// ============================================================================
function updateHoverChip(tile, mx, my) {
    if (!Input.getSetting('hoverUpgrade') || !tile || tile.owner !== 1 || !tile.structure) {
        hoverChip.classList.add('hidden');
        return;
    }
    const def = UNIT_STATS[tile.structure.type];
    const next = def?.levels?.[tile.structure.level + 1];
    if (!next) {
        hoverChip.classList.add('hidden');
        return;
    }

    const discCost = Math.floor(next.cost * GAME_CONFIG.UPGRADE_COST_MULT);
    const canAfford = game.players[0].gold >= discCost;
    const keyName = Input.getDisplayName(Input.getKeybinds().upgrade);
    hoverChip.textContent = `[${keyName}] Upgrade to Lv${tile.structure.level + 2} ($${discCost})`;
    hoverChip.className = canAfford ? '' : 'dim';
    hoverChip.style.left = `${mx + 16}px`;
    hoverChip.style.top = `${my + 20}px`;
    hoverChip.classList.remove('hidden');
}

// ============================================================================
//  INFO PANEL
// ============================================================================
function selectTile(tile) {
    game.selectedTile = tile;
    rushBtn?.classList.add('hidden');

    if (!game.isExploredBy(tile, 1) && tile.owner !== 1) {
        infoPanel.classList.add('hidden');
        return;
    }

    if (tile.owner !== 1 && !game.isVisibleTo(tile, 1)) {
        const mem = game.players[0].memory.get(`${tile.q},${tile.r}`);
        infoPanel.classList.remove('hidden');
        let name = 'Unknown';
        if (mem?.type) {
            const def = UNIT_STATS[mem.type];
            const lv = mem.level != null ? def?.levels?.[mem.level] : null;
            name = lv?.displayName || def?.name || mem.type;
        }
        infoContent.innerHTML = `<h4>${name.toUpperCase()} — LAST SEEN</h4><p>Outside fog. Information may be outdated.</p>`;
        upgradeBtn.classList.add('hidden');
        upgradeAllBtn.classList.add('hidden');
        demolishBtn.classList.add('hidden');
        clearTargetBtn.classList.add('hidden');
        return;
    }

    if (!tile.structure) {
        if (tile.contested && game.isVisibleTo(tile, 1)) {
            infoPanel.classList.remove('hidden');
            infoContent.innerHTML = `<h4>CONTESTED GROUND</h4>
                <p>Structures here are paralyzed. Break the contest to regain control.</p>`;
            upgradeBtn.classList.add('hidden');
            upgradeAllBtn.classList.add('hidden');
            demolishBtn.classList.add('hidden');
            clearTargetBtn.classList.add('hidden');
            return;
        }
        if (game.isVisibleTo(tile, 1) || game.isExploredBy(tile, 1)) {
            const owner = tile.owner;
            const name = owner ? game.players[owner - 1]?.name || `Player ${owner}` : 'Neutral';
            const kind = tile.buildable ? 'Land' : tile.shoreIncome ? 'Shore water' : 'Open sea';
            const g = game.previewGoldPerSecOnTile(tile);
            const gStr = g > 0 ? `+$${g.toFixed(2)}/s` : '$0/s';
            const lineCont = tile.contested ? '<p class="supply-line bad">Contested — no income while tied.</p>' : '';
            const seaNote =
                !tile.buildable && !tile.shoreIncome
                    ? `<p class="hint dim">Open sea: earns <b>+$${GAME_CONFIG.SEA_TRADE_GOLD_PER_TILE_TICK}/s sea trade</b> per owned tile (no Gov needed). Build navy only on <b>water you control</b>.</p>`
                    : '';
            infoPanel.classList.remove('hidden');
            infoContent.innerHTML = `
                <h4>${kind.toUpperCase()}</h4>
                <p class="info-owner">Controller: <b>${escapeXml(name)}</b></p>
                <div class="info-card-stats">${infoStatRow('Gold (this tile)', gStr)}</div>
                <p class="hint dim">Land &amp; shore pay Gov/M3 within range. Overlapping govs: diminishing returns.</p>
                ${seaNote}
                ${lineCont}`;
            upgradeBtn.classList.add('hidden');
            upgradeAllBtn.classList.add('hidden');
            demolishBtn.classList.add('hidden');
            clearTargetBtn.classList.add('hidden');
            return;
        }
        infoPanel.classList.add('hidden');
        return;
    }

    infoPanel.classList.remove('hidden');
    const stats = tile.structure.stats;
    const isOwn = tile.owner === 1;
    const attacker = isAttacker(tile);
    const inSupply = game.isInSupply(tile, tile.owner);

    let targetLine = '';
    if (attacker && isOwn) {
        const tgt = tile.structure.target;
        if (tgt) {
            const live = grid.getTile(tgt.q, tgt.r);
            const valid = live && game.canTarget(tile, live, stats.range);
            targetLine =
                '<p class="target-line">' +
                (valid ? 'Focus · ' : 'Auto · focus lost at ') +
                tgt.q +
                ', ' +
                tgt.r +
                '</p>';
        } else {
            const next = game.autoTarget(tile, stats.range);
            if (next)
                targetLine =
                    '<p class="target-line">Auto · ' +
                    unitName(next.structure.type, game.players[next.owner - 1].factionId) +
                    ' (' +
                    next.q +
                    ', ' +
                    next.r +
                    ')</p>';
        }
    }

    if (isOwn) {
        const status = game.fireStatus(tile);
        if (tile.structure.link)
            targetLine += '<p class="target-line">Linked to Signal Cell · enhanced range and damage</p>';
        if (status)
            targetLine += '<p class="target-line">' + status + (inSupply ? '' : ' · slower outside supply') + '</p>';
        if (stats.missilesPerShot || stats.produceInterval)
            targetLine += '<p class="target-line">' + forecast(game, tile.owner) + '</p>';
    }
    const stype = tile.structure.type;
    const levelIdx = tile.structure.level;
    const effectiveRadius = tile.structure._lockedRadius ?? stats.radius;

    let govWarmupBlock = '';
    const statRows = [];
    statRows.push(infoStatRow('HP', `${Math.round(tile.hp)} / ${tile.maxHp}`));
    if (stats.goldPerTile) {
        const warmingUp = tile.govWarmupUntil && game.gameTime < tile.govWarmupUntil;
        if (warmingUp) {
            const secsLeft = Math.ceil((tile.govWarmupUntil - game.gameTime) / 1000);
            govWarmupBlock = `<p class="supply-line bad">GOV WARMUP — ${secsLeft}s (no gold yet)</p>`;
        } else if (stype === 'G') {
            // Ring detail is in govRingHtml
        } else {
            statRows.push(infoStatRow('Gold/tile', `+${stats.goldPerTile}/s`));
        }
    }
    if (game.displayRange(tile)) statRows.push(infoStatRow('Range', String(game.displayRange(tile))));
    if (tile.structure.progress != null) statRows.push(infoStatRow('Special', tile.structure.progress + ' / 100'));
    if (stats.damage) statRows.push(infoStatRow('Base hit', String(+stats.damage.toFixed(1))));
    const dps = computeStructureDps(stats);
    if (dps != null) statRows.push(infoStatRow('Base DPS', dps.toFixed(1)));
    if (stats.missilesPerShot > 0) {
        statRows.push(infoStatRow('Missiles / shot', String(stats.missilesPerShot)));
    }
    if (stats.projectiles > 1)
        statRows.push(infoStatRow('Projectiles / volley', String(stats.projectiles + (stats.airWing ? 1 : 0))));
    if (
        effectiveRadius != null &&
        (stype === 'G' || stype === 'B' || stype === 'PT' || (stype === 'M' && stats.radius))
    ) {
        const rv = String(effectiveRadius);
        const label =
            stype === 'G'
                ? 'Inf. range'
                : stype === 'PT'
                  ? 'Sea inf. range'
                  : stype === 'M'
                    ? 'Inf. radius'
                    : 'Cmd radius';
        statRows.push(infoStatRow(label, rv));
    }
    if (stats.influence) statRows.push(infoStatRow('Influence', String(stats.influence)));
    if (stats.seaGoldPerTile) statRows.push(infoStatRow('Gold / sea-tile', `+$${stats.seaGoldPerTile}/s`));
    if (stats.vision)
        statRows.push(
            infoStatRow(
                'Vision',
                String(
                    stats.vision +
                        (stype === 'SU' && levelIdx === 2 && game.players[tile.owner - 1].factionId === 4 ? 3 : 0)
                )
            )
        );
    if (stats.interval)
        statRows.push(
            infoStatRow('Cycle', ((stats.interval * (isOwn ? game.effFor(tile) : 1)) / 1000).toFixed(1) + 's')
        );
    else if (stats.rechargeInterval && !stats.lifetimeShots) {
        statRows.push(
            infoStatRow(
                'Recharge',
                `${((stats.rechargeInterval * (isOwn ? game.effFor(tile) : 1)) / 1000).toFixed(1)}s ×${stats.missilesRecharged || 1}`
            )
        );
    } else if (stats.produceInterval && stype === 'MF') {
        const batch = game.factoryBatch(tile);
        statRows.push(infoStatRow('Cycle', ((stats.produceInterval * game.effFor(tile)) / 1000).toFixed(1) + 's'));
        statRows.push(infoStatRow('Average / cycle', batch.average.toFixed(2)));
        statRows.push(infoStatRow('Next batch', String(batch.next)));
    } else if (stats.produceInterval) {
        statRows.push(infoStatRow('Cycle', `${(stats.produceInterval / 1000).toFixed(1)}s`));
    }
    if (tile.structure.link) statRows.push(infoStatRow('Signal cell', 'Linked'));
    if (stats.preStock != null)
        statRows.push(infoStatRow('Local cycles left', String(stats.preStock - (tile.structure._preStockUsed ?? 0))));
    if (stats.vaultCap)
        statRows.push(
            infoStatRow(
                'Stored until full or sold',
                Math.floor(tile.structure._vaultStored ?? 0) + ' / ' + stats.vaultCap
            )
        );
    if (stats.chargeCap) {
        statRows.push(infoStatRow('Charges', `${tile.structure.charge || 0} / ${game.chargeCapacity(tile)}`));
    }

    const supplyLine =
        stats.interval || stats.produceInterval || stats.rechargeInterval
            ? `<p class="supply-line ${inSupply ? 'ok' : 'bad'}">${inSupply ? 'IN SUPPLY' : 'OUT OF SUPPLY'}</p>`
            : '';
    const contestLine = tile.contested
        ? stype === 'M' && levelIdx === 2
            ? '<p class="supply-line">Still active on contested land</p>'
            : '<p class="supply-line bad">Contested · offline</p>'
        : '';
    const hint = attacker && isOwn ? '<p class="hint">Fires automatically. Drag to focus.</p>' : '';
    let doctrineLine = '';
    if (!isOwn && stype === 'G' && game.isVisibleTo(tile, 1)) {
        const owner = game.players[tile.owner - 1];
        if (owner?.doctrine?.name) {
            doctrineLine =
                '<p class="hint" style="color:' +
                owner.doctrine.color +
                '">' +
                owner.doctrine.name +
                ' · ' +
                (owner.plan?.style || 'Scouting') +
                '</p>';
        }
    }
    let facPlayerLine = '';
    {
        const fo = game.players[tile.owner - 1];
        if (fo && !game.campaign) {
            const f = getFaction(fo.factionId);
            const l = f.leaders[fo.leaderIdx] || f.leaders[0];
            facPlayerLine = `<p class="hint dim">${flag(fo.factionId)}${l.name}${stype === 'SU' ? ' · Signature' : ''}</p>`;
        }
    }

    const owner = game.players[tile.owner - 1];
    const fi = owner?.factionId ?? 0;
    const desc = notes(stype, fi);
    const active =
        pairing(stype, fi) && isOwn
            ? game.formationActive(tile, stype, 2, tile.owner)
                ? levelIdx === 2 || stype === 'SU'
                    ? '✓ Position bonus active'
                    : '✓ Ready here at level 3'
                : levelIdx === 2 || stype === 'SU'
                  ? 'Bonus inactive here'
                  : 'Level 3 needs a different position'
            : '';
    const perk = `<p class="info-perk">${desc.why} ${desc.where}</p><p class="info-perk"><b>Level 3</b> ${desc.third}</p>${active ? '<p class="supply-line">' + active + '</p>' : ''}`;
    const govRingHtml = stype === 'G' && !govWarmupBlock ? govGoldBandLinesHtml(levelIdx) : '';
    const titleName = (tile.structure.displayName || stats.displayName || unitName(stype, fi)).toUpperCase();
    infoContent.innerHTML = `
        <h4>${titleName} · LVL ${levelIdx + 1}</h4>
        <p class="info-owner">Owner: ${escapeXml(game.players[tile.owner - 1]?.name || 'P' + tile.owner)}</p>
        ${facPlayerLine}
        ${govWarmupBlock}
        <div class="info-card-stats">${statRows.join('')}</div>
        ${govRingHtml}
        ${perk}
        ${supplyLine}${contestLine}${targetLine}${doctrineLine}${hint}
    `;

    if (attacker && isOwn && tile.structure.target) {
        clearTargetBtn.classList.remove('hidden');
        clearTargetBtn.onclick = () => {
            issue(game, 'clear', tile);
            showNoti('Target cleared', 'success');
            selectTile(tile);
        };
    } else {
        clearTargetBtn.classList.add('hidden');
    }

    const def = UNIT_STATS[tile.structure.type];
    const nextLevel = def?.levels?.[tile.structure.level + 1];
    if (nextLevel && isOwn) {
        const discountedCost = Math.floor(nextLevel.cost * GAME_CONFIG.UPGRADE_COST_MULT);
        upgradeBtn.classList.remove('hidden');
        upgradeBtn.innerText = `UPGRADE ($${discountedCost})`;
        upgradeBtn.onclick = () => {
            if (issue(game, 'upgrade', tile)) {
                selectTile(tile);
                showNoti('Upgraded!', 'success');
            } else {
                showNoti('Not enough gold', 'error');
            }
        };
    } else {
        upgradeBtn.classList.add('hidden');
    }

    if (isOwn) {
        // RUSH: appears while the structure is still in its build cooldown.
        // Cost scales with remaining time, so it gets cheaper the longer you wait.
        if (rushBtn && tile.buildCooldownUntil && game.gameTime < tile.buildCooldownUntil) {
            const remaining = tile.buildCooldownUntil - game.gameTime;
            const cost = Math.max(20, Math.ceil(remaining / 30));
            rushBtn.classList.remove('hidden');
            rushBtn.innerText = `RUSH ($${cost} · ${(remaining / 1000).toFixed(1)}s)`;
            rushBtn.onclick = () => {
                const spent = issue(game, 'rush', tile);
                if (spent !== false) {
                    showNoti(`Rushed (-$${spent})`, 'success');
                    selectTile(tile);
                } else {
                    showNoti("Can't rush", 'error');
                }
            };
        } else if (rushBtn) {
            rushBtn.classList.add('hidden');
        }

        upgradeAllBtn.classList.remove('hidden');
        upgradeAllBtn.onclick = () => {
            const count = issue(game, 'upgradeAll');
            if (count > 0) {
                showNoti(`Upgraded ${count} structures!`, 'success');
                selectTile(tile);
            } else {
                showNoti('Nothing to upgrade', 'error');
            }
        };

        demolishBtn.classList.remove('hidden');
        const refund = game.demolitionRefund(tile);
        demolishBtn.innerText = `DEMOLISH (+$${refund})`;
        demolishBtn.onclick = () => {
            const r = issue(game, 'demolish', tile);
            if (r !== false) {
                showNoti(`Demolished (+$${r})`, 'success');
                infoPanel.classList.add('hidden');
            }
        };
    } else {
        upgradeAllBtn.classList.add('hidden');
        demolishBtn.classList.add('hidden');
    }
}

function showMultiSelectPanel() {
    multiSelected = multiSelected.filter((t) => t && t.structure && t.owner === 1);
    if (multiSelected.length === 0) {
        infoPanel.classList.add('hidden');
        return;
    }
    infoPanel.classList.remove('hidden');
    const count = multiSelected.length;
    const types = {};
    let allUpgradable = true;
    let totalUpgradeCost = 0;
    let totalDemolishRefund = 0;

    for (const tile of multiSelected) {
        if (!tile.structure) continue;
        const t = tile.structure.type;
        types[t] = (types[t] || 0) + 1;

        const def = UNIT_STATS[t];
        const next = def?.levels?.[tile.structure.level + 1];
        if (next) {
            totalUpgradeCost += Math.floor(next.cost * GAME_CONFIG.UPGRADE_COST_MULT);
        } else {
            allUpgradable = false;
        }

        totalDemolishRefund += game.demolitionRefund(tile);
    }

    const typeList = Object.entries(types)
        .map(([t, n]) => `${n}× ${UNIT_STATS[t]?.name || t}`)
        .join(', ');
    infoContent.innerHTML = `
        <h4>MULTI-SELECT · ${count} STRUCTURES</h4>
        <p class="info-owner">${typeList}</p>
        <p class="hint">Select a single structure for full stats, DPS, and Lv3 ability text.</p>
    `;

    if (allUpgradable && totalUpgradeCost > 0) {
        upgradeBtn.classList.remove('hidden');
        upgradeBtn.innerText = `UPGRADE SELECTED ($${totalUpgradeCost})`;
        upgradeBtn.onclick = () => {
            let upgraded = 0;
            for (const tile of multiSelected) {
                if (issue(game, 'upgrade', tile)) upgraded++;
            }
            if (upgraded > 0) showNoti(`Upgraded ${upgraded} structures!`, 'success');
            else showNoti("Can't upgrade", 'error');
            showMultiSelectPanel();
        };
    } else {
        upgradeBtn.classList.add('hidden');
    }

    upgradeAllBtn.classList.remove('hidden');
    upgradeAllBtn.onclick = () => {
        const count = issue(game, 'upgradeAll');
        if (count > 0) {
            showNoti(`Upgraded ${count} structures!`, 'success');
            showMultiSelectPanel();
        } else {
            showNoti('Nothing to upgrade', 'error');
        }
    };

    demolishBtn.classList.remove('hidden');
    demolishBtn.innerText = `DEMOLISH ALL (+$${totalDemolishRefund})`;
    demolishBtn.onclick = () => {
        let totalRefund = 0;
        for (const tile of [...multiSelected]) {
            const r = issue(game, 'demolish', tile);
            if (r !== false) totalRefund += r;
        }
        if (totalRefund > 0) showNoti(`Demolished ${multiSelected.length} (+$${totalRefund})`, 'success');
        multiSelected = [];
        infoPanel.classList.add('hidden');
    };

    clearTargetBtn.classList.add('hidden');
}

closeInfoBtn.onclick = () => {
    infoPanel.classList.add('hidden');
    multiSelected = [];
};

// ============================================================================
//  NOTIFICATIONS
// ============================================================================
const NOTI_MAX = 5;
const NOTI_DURATION = 3000;
const _notiTimers = new Map();

function showNoti(msg, type) {
    const container = document.getElementById('notis');
    const key = `${type}::${msg}`;

    const existing = _notiTimers.get(key);
    if (existing && existing.el.parentNode) {
        clearTimeout(existing.timeout);
        existing.count++;
        existing.el.innerText = existing.count > 1 ? `${msg} (x${existing.count})` : msg;
        existing.el.style.animation = 'none';
        existing.el.offsetHeight;
        existing.el.style.animation = '';
        existing.timeout = setTimeout(() => {
            existing.el.remove();
            _notiTimers.delete(key);
        }, NOTI_DURATION);
        return;
    }

    while (container.children.length >= NOTI_MAX) {
        const oldest = container.firstElementChild;
        const oldKey = oldest?.dataset.notiKey;
        if (oldKey) {
            clearTimeout(_notiTimers.get(oldKey)?.timeout);
            _notiTimers.delete(oldKey);
        }
        oldest?.remove();
    }

    const noti = document.createElement('div');
    noti.className = `noti ${type} glass`;
    noti.innerText = msg;
    noti.dataset.notiKey = key;
    container.appendChild(noti);

    const timeout = setTimeout(() => {
        noti.remove();
        _notiTimers.delete(key);
    }, NOTI_DURATION);
    _notiTimers.set(key, { el: noti, timeout, count: 1 });
}

// ============================================================================
//  PORTRAITS
// ============================================================================
function buildPortraitSvg(player, size = 48) {
    if (!player || !player.portrait) return '';
    const color = COLORS[player.portrait.colorKey] || '#888';
    const glyph = player.portrait.glyph || '';
    const initial = player.portrait.initial || '';
    return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
        <defs>
            <linearGradient id="pg${player.id}" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="${color}" stop-opacity="0.95"/>
                <stop offset="100%" stop-color="#0a0f18" stop-opacity="0.95"/>
            </linearGradient>
        </defs>
        <path d="M50 4 L92 18 L92 58 Q92 86 50 96 Q8 86 8 58 L8 18 Z" fill="url(#pg${player.id})" stroke="${color}" stroke-width="3"/>
        <text x="50" y="42" text-anchor="middle" font-size="28" font-family="Orbitron, sans-serif" font-weight="700" fill="#fff" opacity="0.95">${escapeXml(initial)}</text>
        <text x="50" y="78" text-anchor="middle" font-size="30" fill="${color}" opacity="0.95">${escapeXml(glyph)}</text>
    </svg>`;
}
function escapeXml(s) {
    return String(s).replace(
        /[&<>"']/g,
        (c) =>
            ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&apos;',
            })[c]
    );
}

// ============================================================================
//  DIPLOMACY UI
// ============================================================================
let diplomacyOpen = false;
let lastDiploEventsLength = 0;

function updateDiplomacyBtnVisibility() {
    if (!diplomacyBtn || !game) return;
    const shouldShow = game.diplomacyEnabled && game.playerCount >= 3 && !game.defeated.has(1);
    diplomacyBtn.classList.toggle('hidden', !shouldShow);
}

function countIncomingRequestsForHuman() {
    if (!game) return 0;
    let n = 0;
    for (const rel of Object.values(game.relations || {})) {
        if (rel.status !== 'pending') continue;
        if (rel.lastRequestFrom === 1) continue;
        if (rel.a === 1 || rel.b === 1) n++;
    }
    return n;
}

function refreshDiplomacyBadge() {
    if (!diplomacyBadge || !game) return;
    const n = countIncomingRequestsForHuman();
    if (n > 0) {
        diplomacyBadge.textContent = n;
        diplomacyBadge.classList.remove('hidden');
    } else {
        diplomacyBadge.classList.add('hidden');
    }
}

function openDiplomacyPanel() {
    if (!game || !game.diplomacyEnabled) return;
    diplomacyOpen = true;
    diplomacyPanel.classList.remove('hidden');
    renderDiplomacyPanel();
}
function closeDiplomacyPanel() {
    diplomacyOpen = false;
    diplomacyPanel.classList.add('hidden');
}
diplomacyBtn?.addEventListener('click', () => {
    if (diplomacyOpen) closeDiplomacyPanel();
    else openDiplomacyPanel();
});
diplomacyCloseBtn?.addEventListener('click', closeDiplomacyPanel);
diplomacyPanel?.querySelector('.tutorial-backdrop')?.addEventListener('click', closeDiplomacyPanel);

function fmtSec(ms) {
    return `${Math.max(0, Math.ceil(ms / 1000))}s`;
}

function renderDiplomacyPanel() {
    if (!game || !diplomacyList) return;
    const human = game.players[0];
    const cap = game.maxPeacesAllowed();
    const used = game.peaceCountFor(human.id);
    diplomacyCapMax.textContent = cap;
    diplomacyCapUsed.textContent = used;

    const rows = [];
    for (const p of game.players) {
        if (p.id === human.id) continue;
        const met = game.haveMet(human.id, p.id);
        const defeated = game.defeated.has(p.id);
        const rel = game.getRelation(human.id, p.id);
        const status = rel?.status || 'none';
        const color = COLORS[`PLAYER${p.id}`] || '#888';
        const portraitSvg = buildPortraitSvg(p, 44);

        let stanceHtml;
        let actionsHtml = '';

        if (defeated) {
            stanceHtml = `<span class="stance-chip dead">DEFEATED</span>`;
        } else if (!met) {
            stanceHtml = `<span class="stance-chip unknown">UNKNOWN</span>`;
        } else if (status === 'peace') {
            const elapsed = game.gameTime - (rel.formedAt || 0);
            const remaining = DIPLOMACY.PEACE_LOCK_MS - elapsed;
            if (remaining > 0) {
                stanceHtml = `<span class="stance-chip allied">ALLIED · LOCKED ${fmtSec(remaining)}</span>`;
                actionsHtml = `<button class="action-btn diplo-btn disabled" disabled>FORFEIT (LOCKED)</button>`;
            } else {
                stanceHtml = `<span class="stance-chip allied">ALLIED</span>`;
                actionsHtml = `<button class="action-btn diplo-btn danger" data-act="forfeit" data-id="${p.id}">FORFEIT</button>`;
            }
        } else if (status === 'pending') {
            if (rel.lastRequestFrom === human.id) {
                const remaining = game.remainingCooldown(human.id, p.id);
                stanceHtml = `<span class="stance-chip pending">REQUEST SENT</span>`;
                actionsHtml = `<button class="action-btn diplo-btn disabled" disabled>WAITING ${fmtSec(remaining)}</button>`;
            } else {
                stanceHtml = `<span class="stance-chip pending">2 min peace · ${p.landCount > human.landCount ? 'Larger rival' : 'Smaller or equal rival'}${game.players.every((a) => a.id === human.id || a.id === p.id || game.defeated.has(a.id) || (game.areAllied(a.id, human.id) && game.areAllied(a.id, p.id))) ? ' · Can end in shared victory' : ''}</span>`;
                actionsHtml = `
                    <button class="action-btn diplo-btn accept" data-act="accept" data-id="${p.id}">ACCEPT</button>
                    <button class="action-btn diplo-btn danger" data-act="reject" data-id="${p.id}">REJECT</button>
                `;
            }
        } else {
            stanceHtml = `<span class="stance-chip hostile">HOSTILE</span>`;
            const chk = game.canPropose(human.id, p.id);
            if (chk.ok) {
                actionsHtml = `<button class="action-btn diplo-btn" data-act="propose" data-id="${p.id}">PROPOSE PEACE</button>`;
            } else {
                const cd = game.remainingCooldown(human.id, p.id);
                let label = 'UNAVAILABLE';
                if (cd > 0) label = `COOLDOWN ${fmtSec(cd)}`;
                else if (chk.reason === 'you at cap' || chk.reason === 'target at cap') label = 'CAP REACHED';
                else if (chk.reason === 'cap zero') label = 'NO PEACE IN 2P';
                else if (chk.reason === 'not met') label = 'NOT MET';
                actionsHtml = `<button class="action-btn diplo-btn disabled" disabled>${label}</button>`;
            }
        }

        const power = Math.round(game._aiShared?.power?.get(p.id) || 0);
        const displayName = met ? p.name || `P${p.id}` : 'UNKNOWN COMMANDER';
        rows.push(`
            <div class="diplo-row ${defeated ? 'dead' : ''} ${!met ? 'unmet' : ''}" style="--player-color: ${color}">
                <div class="diplo-portrait">${portraitSvg}</div>
                <div class="diplo-info">
                    <div class="diplo-name"><span class="diplo-dot" style="background:${color}"></span>${escapeXml(displayName)}</div>
                    <div class="diplo-sub">Power: ${power}</div>
                    ${stanceHtml}
                </div>
                <div class="diplo-actions">${actionsHtml}</div>
            </div>
        `);
    }

    diplomacyList.innerHTML = rows.join('') || `<div class="diplo-empty">No other commanders.</div>`;

    diplomacyList.querySelectorAll('[data-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = parseInt(btn.dataset.id, 10);
            const act = btn.dataset.act;
            let ok = false;
            if (act === 'propose') ok = issue(game, 'propose', null, id);
            else if (act === 'accept') ok = issue(game, 'accept', null, id);
            else if (act === 'reject') ok = issue(game, 'reject', null, id);
            else if (act === 'forfeit') {
                if (!window.confirm('End this peace? Both sides can immediately target each other.')) return;
                ok = issue(game, 'forfeit', null, id);
            }
            if (ok) {
                const targetName = game.players[id - 1]?.name || `P${id}`;
                if (act === 'propose') showNoti(`Peace proposal sent to ${targetName}`, 'success');
                else if (act === 'accept') showNoti(`Peace formed with ${targetName}`, 'success');
                else if (act === 'reject') showNoti(`Rejected peace with ${targetName}`, 'info');
                else if (act === 'forfeit') showNoti(`Peace broken with ${targetName}`, 'error');
                renderDiplomacyPanel();
            } else {
                showNoti('Action unavailable', 'error');
            }
        });
    });
}

function showIncomingRequestNoti(fromId) {
    const fromName = game.players[fromId - 1]?.name || `P${fromId}`;
    showNoti(fromName + ' offered peace · Open Diplomacy to review', 'info');
    refreshDiplomacyBadge();
}

const _notifiedLockExpired = new Set();

function processDiplomacyEvents() {
    if (!game || !game.diploEvents) return;
    // Watch for peace locks expiring
    for (const rel of Object.values(game.relations || {})) {
        if (rel.status !== 'peace') continue;
        if (rel.a !== 1 && rel.b !== 1) continue;
        const other = rel.a === 1 ? rel.b : rel.a;
        const key = `${Math.min(rel.a, rel.b)}:${Math.max(rel.a, rel.b)}:${rel.formedAt}`;
        if (_notifiedLockExpired.has(key)) continue;
        if (game.gameTime - rel.formedAt >= DIPLOMACY.PEACE_LOCK_MS) {
            _notifiedLockExpired.add(key);
            const name = game.players[other - 1]?.name || `P${other}`;
            showNoti(`You may now forfeit peace with ${name}`, 'info');
        }
    }
    const evts = game.diploEvents;
    for (let i = lastDiploEventsLength; i < evts.length; i++) {
        const ev = evts[i];
        if (ev.kind === 'propose' && ev.to === 1) {
            showIncomingRequestNoti(ev.from);
        } else if (ev.kind === 'accept' && (ev.from === 1 || ev.to === 1)) {
            const other = ev.from === 1 ? ev.to : ev.from;
            const name = game.players[other - 1]?.name || `P${other}`;
            showNoti(`Peace formed with ${name}`, 'success');
        } else if (ev.kind === 'reject' && ev.to === 1) {
            const name = game.players[ev.from - 1]?.name || `P${ev.from}`;
            showNoti(`${name} rejected your peace offer`, 'error');
        } else if (ev.kind === 'forfeit' && (ev.from === 1 || ev.to === 1)) {
            const other = ev.from === 1 ? ev.to : ev.from;
            const name = game.players[other - 1]?.name || `P${other}`;
            const initiator = ev.from === 1 ? 'You' : name;
            showNoti(`${initiator} broke the peace`, 'error');
        }
    }
    lastDiploEventsLength = evts.length;
}

// ============================================================================
//  COMBAT LOG
// ============================================================================
function updateCombatLog() {
    if (!game) return;
    const log = game.combatLog;
    if (!log.length || log.at(-1) === lastLogEntry) return;
    const start = lastLogEntry ? log.lastIndexOf(lastLogEntry) + 1 : 0;

    const humanId = game.humanId;
    for (let i = start; i < log.length; i++) {
        const entry = log[i];
        const div = document.createElement('div');
        const mins = Math.floor(entry.t / 60000);
        const secs = Math.floor((entry.t % 60000) / 1000);
        const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

        let cls = 'build';
        if (entry.kind === 'hit' && entry.defenderId === humanId) cls = 'hit-own';
        else if (entry.kind === 'hit' && entry.attackerId === humanId) cls = 'hit-enemy';
        else if (entry.kind === 'kill' && entry.defenderId === humanId) cls = 'lost-own';
        else if (entry.kind === 'kill') cls = 'kill';
        else if (entry.kind === 'intercepted') cls = 'intercepted';
        else if (entry.kind === 'upgrade') cls = 'upgrade';
        else if (entry.kind === 'demolish') cls = 'demolish';
        else if (entry.kind === 'incoming') cls = 'incoming';
        else if (entry.kind === 'low-gold') cls = 'low-gold';
        else if (entry.kind === 'build-ready') cls = 'build-ready';
        else if (entry.kind === 'rush') cls = 'rush';

        div.className = `log-entry ${cls}`;
        div.textContent = `[${timeStr}] ${entry.message}`;
        combatLogEntries.appendChild(div);
    }
    lastLogEntry = log.at(-1);
    while (combatLogEntries.childElementCount > log.length) combatLogEntries.firstElementChild.remove();
    combatLogEntries.scrollTop = combatLogEntries.scrollHeight;
}

document.getElementById('combat-log-toggle')?.addEventListener('click', () => {
    const hidden = combatLogEntries.classList.toggle('hidden');
    document.getElementById('combat-log-toggle').textContent = hidden ? '+' : '−';
});

// ============================================================================
//  THREAT METRIC
// ============================================================================
function computeThreat() {
    if (!game) return 0;
    let n = 0;
    for (const proj of game.projectiles) {
        if (proj.owner === 1) continue;
        const tile = grid.getTile(proj.targetQR.q, proj.targetQR.r);
        if (tile && tile.owner === 1) n++;
    }
    return n;
}

// ============================================================================
//  END-GAME
// ============================================================================
let endShown = false;
let endOutcomeAt = 0;
const END_DELAY_MS = 1200;
function maybeShowEndGame() {
    if (!game || endShown) return;
    const nowReal = performance.now();
    const outcome = game.draw ? 'draw' : game.winner ? 'over' : game.defeated.has(1) ? 'defeat' : null;
    if (!outcome) {
        endOutcomeAt = 0;
        return;
    }
    if (endOutcomeAt === 0) {
        endOutcomeAt = nowReal;
        showNoti(outcome === 'defeat' ? 'Your forces have fallen.' : 'The theatre is decided. Final sweep…', 'info');
        return;
    }
    if (nowReal - endOutcomeAt < END_DELAY_MS) return;

    if (game.draw) {
        endShown = true;
        endTitle.textContent = 'DRAW';
        endTitle.className = 'end-title';
        endSub.textContent = 'Simultaneous result.';
        applyTrainingOutcome(false);
        renderEndStats();
        endOverlay.classList.remove('hidden');
    } else if (game.winner) {
        endShown = true;
        const coWinners = Array.isArray(game.coWinners) ? game.coWinners : null;
        const humanWon = coWinners ? coWinners.includes(1) : game.winner === 1;
        endTitle.textContent = coWinners ? (humanWon ? 'SHARED VICTORY' : 'STANDOFF') : humanWon ? 'VICTORY' : 'DEFEAT';
        endTitle.className = humanWon ? 'end-title win' : 'end-title loss';
        if (coWinners) {
            const names = coWinners.map((id) => game.players[id - 1]?.name || `P${id}`).join(' \u2194 ');
            endSub.textContent = humanWon
                ? `Allied victory secured with ${names}.`
                : `The remaining coalition (${names}) holds the theatre.`;
        } else {
            if (game.campaign?.mission && humanWon) {
                endSub.textContent =
                    game.campaign.mission.debrief || `Commander ${game.players[0].name} dominates the theatre.`;
            } else {
                endSub.textContent = humanWon
                    ? `Commander ${game.players[0].name} dominates the theatre.`
                    : `Forces overrun. ${game.players[game.winner - 1].name} takes the field.`;
            }
        }
        if (game.campaign && humanWon) {
            markMissionBeaten(game.campaign.missionId);
        }
        applyTrainingOutcome(humanWon);
        renderEndStats();
        endOverlay.classList.remove('hidden');
    } else if (game.defeated.has(1)) {
        endShown = true;
        endTitle.textContent = 'DEFEAT';
        endTitle.className = 'end-title loss';
        endSub.textContent = game.campaign?.mission?.defeat || 'Your government has fallen.';
        applyTrainingOutcome(false);
        renderEndStats();
        endOverlay.classList.remove('hidden');
    }
}

function applyTrainingOutcome(won) {
    trainingOutcome = game.campaign ? getTrainingOutcome(game.campaign.missionId, won) : null;
    if (game.campaign) SFX.cue(won ? 'finish' : 'loss');
    const checkpointButton = document.getElementById('story-resume');
    const snapshot = !won && game.campaign && readCheckpoint(game.campaign.missionId);
    checkpointButton.classList.toggle('hidden', !snapshot);
    checkpointButton.onclick = () => {
        endOverlay.classList.add('hidden');
        startCampaignMission(snapshot.missionId, snapshot);
    };
    if (won && game.campaign) clearCheckpoint(game.campaign.missionId);
    const objective = game.campaign?.objective;
    if (won && objective?.ending) trainingOutcome.message = objective.ending;
    if (won && objective?.medal) trainingOutcome.title += ' · ' + objective.medal;
    if (!won && objective?.failure) trainingOutcome.message = objective.failure + ' ' + trainingOutcome.message;
    endRestart.textContent = trainingOutcome?.action || 'RETURN TO MENU';
    const readEnd = document.getElementById('read-debrief');
    readEnd.classList.add('hidden');
    if (trainingOutcome) {
        offerReading(readEnd, endSub);
        endTitle.textContent = trainingOutcome.title;
        endSub.textContent = trainingOutcome.message.replace(/\*\*/g, '');
    }
}

function renderEndStats() {
    endTitle.parentElement.scrollTop = 0;
    showReview();
    const p = game.players[0];
    const s = p.stats;
    const elapsed = game.gameTime / 1000;
    const mins = Math.floor(elapsed / 60);
    const secs = Math.floor(elapsed % 60);

    const coalition =
        Array.isArray(game.coWinners) && game.coWinners.length > 1
            ? `<div class="end-stat-card end-stat-wide"><div class="stat-label">Coalition</div><div class="stat-value">${game.coWinners.map((id) => escapeXml(game.players[id - 1]?.name || `P${id}`)).join(' · ')}</div></div>`
            : '';

    document.getElementById('export-replay').classList.toggle('hidden', !game.recording);
    endStats.innerHTML = `
        ${coalition}
        <div class="end-stat-card"><div class="stat-label">Time</div><div class="stat-value">${mins}:${String(secs).padStart(2, '0')}</div></div>
        <div class="end-stat-card"><div class="stat-label">Placed</div><div class="stat-value">${game.recording ? game.recording.orders.filter((o) => o.action === 'build').length : Math.max(0, s.structuresBuilt - 2)}</div></div>
        <div class="end-stat-card"><div class="stat-label">Destroyed</div><div class="stat-value">${s.structuresDestroyed}</div></div>
        <div class="end-stat-card"><div class="stat-label">Lost</div><div class="stat-value">${s.structuresLost}</div></div>
        <div class="end-stat-card"><div class="stat-label">Gold Earned</div><div class="stat-value">${Math.floor(s.goldEarned)}</div></div>
        <div class="end-stat-card"><div class="stat-label">Gold Spent</div><div class="stat-value">${Math.floor(s.goldSpent)}</div></div>
        <div class="end-stat-card"><div class="stat-label">Damage Dealt</div><div class="stat-value">${Math.floor(s.damageDealt)}</div></div>
        <div class="end-stat-card"><div class="stat-label">Intercepted</div><div class="stat-value">${Math.floor(s.missilesIntercepted)}</div></div>
        <div class="end-stat-card"><div class="stat-label">Peak Tiles</div><div class="stat-value">${s.peakTiles}</div></div>
    `;
}

document.getElementById('export-replay').addEventListener('click', () => {
    if (!game?.recording) return;
    const link = document.createElement('a');
    link.download = `rocketio-${game.grid.seed}.json`;
    link.href = URL.createObjectURL(new Blob([JSON.stringify(exportRecording(game))], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

endRestart.addEventListener('click', () => {
    stopReading();
    const nextMissionId = trainingOutcome?.nextMissionId;
    const finishedTraining = trainingOutcome && nextMissionId === null;
    trainingOutcome = null;
    endOverlay.classList.add('hidden');
    if (nextMissionId) {
        startCampaignMission(nextMissionId);
        return;
    }
    endShown = false;
    endOutcomeAt = 0;
    appEl.classList.add('hidden');
    closeCampaignBriefingInGame();
    hideCampaignQuestPanel();
    if (!finishedTraining && endReturnTarget === 'campaign' && activeCampaign) {
        homepageEl.classList.add('hidden');
        openCampaignScreen();
    } else {
        activeCampaign = null;
        endReturnTarget = 'home';
        homepageEl.classList.remove('hidden');
    }
});

// ============================================================================
//  MAIN LOOP
// ============================================================================
let lastInfoRefresh = 0;
let _lastInfoHash = '';
let missileStarvedSince = 0;
let lastScoreboardRefresh = 0;
let lastMusicIntensityUpdate = 0;
let musicIntensitySmoothed = 0;
let lastDamageTakenSample = 0;

const MINIMAP_STAT_PAGE_COUNT = 4;
let minimapStatPage = 0;

function sumStructureCount(shared, pid) {
    const o = shared?.structuresByPlayer?.get(pid);
    if (!o) return 0;
    let n = 0;
    for (const v of Object.values(o)) n += v;
    return n;
}

function fmtCompactGold(n) {
    const x = Math.floor(Math.abs(n));
    if (x >= 10000) return `${(x / 1000).toFixed(1)}k`;
    return String(x);
}

function refreshMinimapStatsOverlay() {
    if (!minimapStatsLabelEl || !minimapStatsLine1El || !minimapStatsLine2El || !game) return;
    const p = game.players[game.humanId - 1];
    if (!p) return;
    const shared = game._aiShared;
    const mp = shared?.missileProd?.get(p.id) ?? 0;
    const mc = shared?.missileCons?.get(p.id) ?? 0;
    const bld = sumStructureCount(shared, p.id);
    const s = p.stats;
    const page = ((minimapStatPage % MINIMAP_STAT_PAGE_COUNT) + MINIMAP_STAT_PAGE_COUNT) % MINIMAP_STAT_PAGE_COUNT;
    switch (page) {
        case 0:
            minimapStatsLabelEl.textContent = 'ECONOMY';
            minimapStatsLine1El.textContent = `$${Math.floor(p.gold)}`;
            minimapStatsLine2El.textContent = `+${p.goldRate.toFixed(1)}/s`;
            break;
        case 1:
            minimapStatsLabelEl.textContent = 'MISSILES';
            minimapStatsLine1El.textContent = String(Math.floor(p.missiles));
            minimapStatsLine2El.textContent = `+${mp.toFixed(1)}/s · -${mc.toFixed(1)}/s`;
            break;
        case 2:
            minimapStatsLabelEl.textContent = 'TERRITORY';
            {
                const s = p.seaTileCount | 0;
                minimapStatsLine1El.textContent = s > 0 ? `${p.tileCount} + ${s} sea` : `${p.tileCount} tiles`;
            }
            minimapStatsLine2El.textContent = `${bld} structures`;
            break;
        case 3:
        default:
            minimapStatsLabelEl.textContent = 'COMBAT';
            minimapStatsLine1El.textContent = `${Math.floor(s.damageDealt)} dmg`;
            minimapStatsLine2El.textContent = `${Math.floor(s.missilesIntercepted)} intercepted`;
            break;
    }
}

function refreshScoreboard() {
    if (!scoreboardEl || !game) return;
    const shared = game._aiShared;
    const humanId = game.humanId;

    const rows = game.players.map((p) => {
        const alive = !game.defeated.has(p.id);
        const color = COLORS[`PLAYER${p.id}`] || '#888';
        const name = p.id === humanId ? p.name || 'YOU' : p.name || `CPU-${p.id}`;
        const mp = shared?.missileProd?.get(p.id) ?? 0;
        const mc = shared?.missileCons?.get(p.id) ?? 0;
        const bld = sumStructureCount(shared, p.id);
        const s = p.stats;
        let stance = '';
        if (p.id !== humanId && alive && game.diplomacyEnabled) {
            if (game.areAllied(humanId, p.id))
                stance = '<span class="sb-stance allied" title="Allied">\uD83E\uDD1D</span>';
            else {
                const rel = game.getRelation(humanId, p.id);
                if (rel && rel.status === 'pending')
                    stance = '<span class="sb-stance pending" title="Pending">\u29D6</span>';
            }
        }
        const metrics = alive
            ? (() => {
                  const s = p.seaTileCount | 0;
                  const t = s > 0 ? `${p.tileCount}+${s}` : String(p.tileCount);
                  return `<span class="sb-tiles" title="Land/shore + sea">${t}</span><span class="sb-sep">·</span><span class="sb-gold">$${fmtCompactGold(p.gold)}</span><span class="sb-sep">·</span><span class="sb-miss">M${Math.floor(p.missiles)}</span>`;
              })()
            : `<span class="sb-tiles">\u2014</span><span class="sb-sep">·</span><span class="sb-gold">\u2014</span><span class="sb-sep">·</span><span class="sb-miss">\u2014</span>`;
        const detail = alive
            ? `+${p.goldRate.toFixed(1)}/s · M +${mp.toFixed(1)}/-${mc.toFixed(1)}/s · DMG ${Math.floor(s.damageDealt)} · INT ${Math.floor(s.missilesIntercepted)} · BLD ${bld}`
            : '\u2014';
        return { id: p.id, alive, color, name, stance, metrics, detail, tileSort: alive ? p.tileCount : -1 };
    });
    rows.sort((a, b) => {
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        if (a.id === humanId) return -1;
        if (b.id === humanId) return 1;
        return b.tileSort - a.tileSort;
    });
    scoreboardEl.innerHTML = rows
        .map(
            (r) =>
                `<div class="sb-row ${r.alive ? '' : 'dead'}" data-pid="${r.id}">` +
                `<div class="sb-line1">` +
                `<span class="sb-dot" style="background:${r.color}"></span>` +
                `<div class="sb-identity"><span class="sb-name">${game.campaign ? '' : flag(game.players[r.id - 1].factionId)}${escapeXml(r.name)}</span>${r.stance}</div>` +
                `<div class="sb-metrics">${r.metrics}</div>` +
                `</div>` +
                `<div class="sb-line2">${escapeXml(r.detail)}</div>` +
                `</div>`
        )
        .join('');
    scoreboardEl.querySelectorAll('.sb-row').forEach((row) => {
        const pid = parseInt(row.dataset.pid, 10);
        if (pid && pid !== humanId && game.diplomacyEnabled && game.playerCount >= 3) {
            row.addEventListener('click', () => openDiplomacyPanel());
            row.style.cursor = 'pointer';
        }
    });
}

minimapStatsPrevBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    minimapStatPage = (minimapStatPage + MINIMAP_STAT_PAGE_COUNT - 1) % MINIMAP_STAT_PAGE_COUNT;
});
minimapStatsNextBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    minimapStatPage = (minimapStatPage + 1) % MINIMAP_STAT_PAGE_COUNT;
});

let lastBuildRefresh = 0;
function loop(time) {
    if (SFX.reviewing) {
        Input.clearFrame();
        requestAnimationFrame(loop);
        return;
    }
    if (!appEl.classList.contains('hidden') && !game?.ended) handleInput();
    Input.clearFrame();

    if (game && !settingsOpen && !appEl.classList.contains('hidden')) {
        const perf = game.review?.metrics;
        const started = perf ? performance.now() : 0;
        game.update(time, updateAI);
        if (
            game.campaign?.missionId === 1 &&
            game.campaign.buildTutorial?.active &&
            game.campaign.buildTutorial.step === 1 &&
            game.players[0].stats.damageDealt > 0 &&
            !game.campaign.firstImpact
        ) {
            game.campaign.firstImpact = true;
            game.paused = true;
            campaignQuestHint.textContent =
                'First hit. Time is paused while you choose. Place a second launcher for two shots or upgrade to deal more damage per missile.';
        }
        if (perf && game.paused) game.frameTime = 0;
        if (perf && !game.paused && !game.ended) {
            const bucket = (perf.frames[game.speedMultiplier] ??= { frames: 0, ms: 0, simulation: 0, slow: 0 });
            const elapsed = game.frameTime ? time - game.frameTime : 0;
            bucket.frames++;
            bucket.ms += elapsed;
            bucket.simulation += performance.now() - started;
            if (elapsed > 34) bucket.slow++;
            game.frameTime = time;
        }
        if (game.campaign?.orders) saveCheckpoint(game);
        if (
            (game.campaign?.objective && game.campaign.lastDisplay !== game.lastTick) ||
            (game.campaign?.orders && game.campaign.displayOrders !== game.campaign.orders.length)
        ) {
            game.campaign.lastDisplay = game.lastTick;
            game.campaign.displayOrders = game.campaign.orders?.length;
            syncCampaignBuildQuestPanel();
        }
        // Refresh economy estimates at the same cadence as the build panel.
        if (!game._aiShared || time - lastBuildRefresh > 150) computeSharedAssessment(game);
        renderer.multiSelected = multiSelected;
        renderer.render(game);
        renderer.renderMinimap(miniCanvas, game);

        const p1 = game.players[0];
        goldEl.innerText = Math.floor(p1.gold);
        {
            const s = p1.seaTileCount | 0;
            tileEl.innerText = s > 0 ? `${p1.tileCount}+${s}` : String(p1.tileCount);
            tileEl.title = s > 0 ? 'Land + near-shore (economy) + open-sea hexes' : 'Land + near-shore (economy tiles)';
            if (game.victoryConfig.mode === 'domination') {
                tileEl.innerText = p1.landCount + '/' + game.grid.landTileCount;
                tileEl.title =
                    'Uncontested land / total land. Goal ' + Math.round((game.victoryConfig.param || 0.6) * 100) + '%';
            }
        }
        missileEl.innerText = p1.missiles;
        goldRateEl.innerText = `+${p1.goldRate.toFixed(1)}/s`;

        const shared = game._aiShared;
        const mp = shared?.missileProd?.get(p1.id) ?? 0;
        const mc = shared?.missileCons?.get(p1.id) ?? 0;
        missileRateEl.innerText = `+${mp.toFixed(1)}/s · -${mc.toFixed(1)}/s`;
        missileRateEl.title =
            'Average missiles per second from active factories · maximum shared demand at continuous use';

        if (time - lastBuildRefresh > 150) refreshMinimapStatsOverlay();

        const ownStructCounts = shared?.structuresByPlayer?.get(p1.id);
        const hasMissileLauncher = (ownStructCounts?.RL || 0) > 0 || (ownStructCounts?.AB || 0) > 0;
        if (p1.missiles === 0 && hasMissileLauncher) {
            if (missileStarvedSince === 0) missileStarvedSince = time;
            missileEl.parentElement.classList.toggle('live', time - missileStarvedSince > 5000);
        } else {
            missileStarvedSince = 0;
            missileEl.parentElement.classList.remove('live');
        }

        if (
            game.campaign?.missionId === 1 &&
            game.campaign.mission?.tutorialNags &&
            !game._m1MfNag &&
            p1.missiles === 0 &&
            hasMissileLauncher
        ) {
            game._m1MfNag = true;
            showNoti(
                `Missile Factories (key ${keyLabel('build_MF', Input.getKeybinds())}) resupply launchers. No missiles = your rockets sit idle.`,
                'info'
            );
        }

        const threat = computeThreat();
        threatEl.parentElement.classList.toggle('live', threat > 0);
        threatEl.innerText = threat;

        if (time - lastMusicIntensityUpdate > 500) {
            const dmgSnap = game.players[0].stats.damageTaken;
            const rawDamage = Math.max(0, dmgSnap - lastDamageTakenSample);
            lastDamageTakenSample = dmgSnap;
            const combatBusy =
                Math.min(1, threat / 6) * 0.7 +
                Math.min(1, game.projectiles.filter((projectile) => projectile.owner === game.humanId).length / 24) *
                    0.3;
            const recentHit = rawDamage > 0 ? 0.4 : 0;
            musicIntensitySmoothed = musicIntensitySmoothed * 0.7 + Math.min(1, combatBusy + recentHit) * 0.3;
            SFX.setMusicIntensity(musicIntensitySmoothed);
            lastMusicIntensityUpdate = time;
        }

        if (
            time - lastBuildRefresh > 150 &&
            game.campaign?.missionId === 1 &&
            game.campaign.buildTutorial?.active &&
            game.campaign.buildTutorial.step === 1
        ) {
            const plan = game.campaign.buildTutorial.steps,
                first = grid.getTile(plan[0].q, plan[0].r);
            const target = game._structureTiles.find((t) => t.owner === 2 && t.structure?.type === 'G');
            if (first?.structure && target) {
                const impact = (site, launch) => {
                    const a = grid.hexToPixel(site.q, site.r),
                        b = grid.hexToPixel(target.q, target.r);
                    return (Math.max(0, launch) / 1000 + Math.hypot(a.x - b.x, a.y - b.y) / 180).toFixed(1) + 's';
                };
                const up =
                    first.buildCooldownUntil > game.gameTime
                        ? first.buildCooldownUntil - game.gameTime - 1000
                        : first.lastAction + UNIT_STATS.RL.levels[1].interval * game.effFor(first) - game.gameTime;
                campaignQuestHint.textContent =
                    (game.campaign.firstImpact ? 'First hit · paused. ' : '') +
                    'Estimated impact if built now · second launcher ' +
                    impact(plan[1], GAME_CONFIG.BUILD_COOLDOWNS.RL) +
                    ' · upgrade ' +
                    impact(first, up) +
                    '. Upgrade hits harder per missile.';
            }
        }
        if (time - lastBuildRefresh > 150 && !game.campaign) {
            refreshObjective();
            sampleReview(game);
        }
        if (time - lastBuildRefresh > 150) {
            refreshBuildAffordability();
            lastBuildRefresh = time;
        }

        if (time - lastScoreboardRefresh > 500) {
            refreshScoreboard();
            refreshDiplomacyBadge();
            if (diplomacyOpen) renderDiplomacyPanel();
            lastScoreboardRefresh = time;
        }

        processDiplomacyEvents();

        if (game.selectedTile && !infoPanel.classList.contains('hidden') && time - lastInfoRefresh > 250) {
            const t = game.selectedTile;
            const hash = t.structure
                ? `${t.owner}|${t.contested ? 1 : 0}|${t.structure.type}|${t.structure.level}|${Math.round(t.hp)}|${t.maxHp}|${t.structure.target ? t.structure.target.q + ',' + t.structure.target.r : '-'}|${t.structure.charge ?? ''}|${t.structure.productionRemainder ?? t.structure._vaultStored ?? t.structure._preStockUsed ?? ''}|${t.structure.displayName || ''}|${t.structure.progress}|${Math.floor(game.gameTime / 1000)}`
                : `${t.owner}|${t.contested ? 1 : 0}|empty`;
            if (hash !== _lastInfoHash) {
                selectTile(t);
                _lastInfoHash = hash;
            }
            lastInfoRefresh = time;
        }

        updateCombatLog();
        maybeShowEndGame();
    }
    requestAnimationFrame(loop);
}

let _homeFactionUiBound = false;

function refreshHomeFactionBrief() {
    const brief = document.getElementById('faction-brief');
    const fs = document.getElementById('faction-select');
    const ls = document.getElementById('leader-select');
    if (!brief || !fs || !ls) return;
    const fi = Math.max(0, Math.min(FACTIONS.length - 1, parseInt(fs.value, 10) || 0));
    const li = Math.max(0, Math.min(2, parseInt(ls.value, 10) || 0));
    const f = FACTIONS[fi] || FACTIONS[0];
    const L = f.leaders[li] || f.leaders[0];
    const fl = document.getElementById('fb-flag');
    if (fl) fl.innerHTML = flag(fi);
    const fline = document.getElementById('fb-faction-line');
    if (fline) fline.textContent = `${f.name} · ${f.code}`;
    const sub = document.getElementById('fb-subline');
    if (sub) sub.textContent = OPENINGS[f.code][2];

    const ulN = document.getElementById('fb-nation');
    if (ulN) {
        ulN.innerHTML = '';
        for (const line of describeModsList(f.nation)) {
            const li0 = document.createElement('li');
            li0.textContent = line;
            ulN.appendChild(li0);
        }
    }
    const lore = document.getElementById('fb-leader-lore');
    if (lore) {
        lore.textContent = getLeaderPerkText(fi, li);
    }
    const su = document.getElementById('fb-special');
    if (su) {
        su.innerHTML = `<b>${f.specialName}</b> · ${pairing('SU', fi)}<br>Level 3 · ${f.signatureL3.desc}`;
    }
    const holder = document.getElementById('fb-portrait');
    holder.innerHTML = f.leaders
        .map(
            (l, i) =>
                `<button type="button" aria-label="Select ${l.name}" title="${l.name}" data-leader="${i}" aria-pressed="${i === li}">${portrait(fi, i)}</button>`
        )
        .join('');
    for (const button of holder.querySelectorAll('button'))
        button.onclick = () => {
            ls.value = button.dataset.leader;
            ls.dispatchEvent(new Event('change'));
            holder.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
        };
    const lname = document.getElementById('fb-lname');
    if (lname) {
        lname.textContent = L.name;
    }
    const comb = getPlayerMods(fi, li);
    const effLines = describeModsList({ ...comb, startMissiles: comb.startMissiles });
    if (fi === 0 && li === 0) effLines.push('+$80 project grant');
    const mrg = document.getElementById('fb-merged');
    if (mrg) {
        mrg.textContent = effLines.length ? 'Combined · ' + effLines.join(' · ') : 'Standard base rates';
    }
}

function initHomePageFactionUI() {
    if (_homeFactionUiBound) return;
    const fs = document.getElementById('faction-select');
    const ls = document.getElementById('leader-select');
    if (!fs || !ls) {
        return;
    }
    try {
        fs.innerHTML = '';
        for (let i = 0; i < FACTIONS.length; i++) {
            const f = FACTIONS[i];
            const o = document.createElement('option');
            o.value = String(i);
            o.textContent = `${f.code} — ${f.name}`;
            fs.appendChild(o);
            byId('ferry-rival').appendChild(o.cloneNode(true));
        }
        fs.selectedIndex = 0;
        const refill = () => {
            const idx = Math.max(0, Math.min(FACTIONS.length - 1, parseInt(fs.value, 10) || 0));
            const fact = FACTIONS[idx] || FACTIONS[0];
            ls.innerHTML = '';
            fact.leaders.forEach((le, j) => {
                const o = document.createElement('option');
                o.value = String(j);
                o.textContent = le.name;
                ls.appendChild(o);
            });
            ls.selectedIndex = 0;
        };
        fs.addEventListener('change', () => {
            refill();
            refreshHomeFactionBrief();
        });
        ls.addEventListener('change', refreshHomeFactionBrief);
        refill();
        refreshHomeFactionBrief();
        _homeFactionUiBound = true;
    } catch (err) {
        console.error('RocketIO: initHomePageFactionUI failed', err);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHomePageFactionUI);
} else {
    initHomePageFactionUI();
}
function finishLesson() {
    const bt = game.campaign.buildTutorial;
    Object.assign(bt, { active: false, prematureFogReveal: false, step: bt.steps.length, seedHexes: [] });
    resetSelection();
    updateM1BuildButtonLock();
    syncCampaignBuildQuestPanel();
    setSpeed(3);
    showNoti('Rockets away · automatic fire at 3×', 'success');
}
byId('upgrade-first').onclick = () => {
    const bt = game?.campaign?.buildTutorial;
    if (!bt?.active || bt.step !== 1) return;
    const { q, r } = bt.steps[0];
    if (issue(game, 'upgrade', grid.getTile(q, r))) finishLesson();
    else showNoti('Need $250 for the upgrade', 'info');
};
for (const key of ['large-hud', 'contrast-rings', 'collect-stats']) {
    const input = byId(key);
    input.checked = !!Input.getSetting(key);
    input.onchange = () => {
        Input.setSetting(key, input.checked);
        document.body.classList.toggle(key, input.checked);
        if (renderer && key === 'contrast-rings') renderer.settings.contrast = input.checked;
        if (key === 'collect-stats' && !input.checked && game?.review) game.review.metrics = null;
    };
    document.body.classList.toggle(key, input.checked);
}
function focusHex(t) {
    if (!t) return;
    const pos = grid.hexToPixel(t.q, t.r);
    camera.x = -pos.x - 45;
    camera.y = -pos.y + 50;
}
function retryMap(swap, plan = true, queue = []) {
    const {
        mapSize,
        recording: { setup: s },
    } = game;
    endOverlay.classList.add('hidden');
    initWorld(mapSize, s.style, s.playerCount, commanderName, { ...s.victoryConfig }, s.aiDifficulty, null, {
        humanFactionId: s.humanFactionId,
        humanLeaderIdx: s.humanLeaderIdx,
        seed: s.seed,
        swap,
        plan,
        queue,
        balanced: s.balanced,
        rival: game.rival,
    });
}
byId('plan-undo').onclick = () => retryMap(game.swap, true, game.recording.orders.slice(0, -1));
byId('retry-seed').onclick = () => retryMap(game.swap);
byId('swap-side').onclick = () => retryMap(!game.swap);
function startPlan() {
    game.planning = false;
    byId('blueprint').classList.add('hidden');
    resetSelection();
    setSpeed(1);
    game._lastRealTime = null;
    refreshObjective();
}
byId('plan-go').onclick = startPlan;
byId('race-guide').onclick = () => {
    if (game.ferry) {
        camera.scale = 0.59;
        focusHex({ q: 0, r: 0 });
        if (selectedBuildType !== 'PT') document.querySelector('[data-type="PT"]').click();
        return;
    }
    const t = [...grid.tiles.values()].find((x) => x.contested && x.buildable && game.isVisibleTo(x, 1));
    if (t) {
        focusHex(t);
        renderer.suggested = t;
    } else showNoti('No contested land in sight', 'info');
};
function suggestion(k) {
    const list = [...grid.tiles.values()].filter((t) => t.owner === 1 && game.buildPreview(t, k, 1, 0, true).ok);
    const rank = (t) => {
        if (k === 'AAS') return -Hex.distance(t, grid.starts[0]);
        if (k === 'PT' && game.ferry) return -Math.min(...game.ferry.piers.slice(0, 2).map((p) => Hex.distance(t, p)));
        return grid
            .getTilesInRadius(t, k === 'PT' ? 4 : UNIT_STATS.RC.levels[0].vision)
            .filter((x) => (k === 'PT' ? !x.buildable : !game.isVisibleTo(x, 1))).length;
    };
    return list.map((t) => [rank(t), t]).sort((a, b) => b[0] - a[0])[0]?.[1];
}
for (const [id, k] of [
    ['scout', 'RC'],
    ['defense', 'AAS'],
    ['port', 'PT'],
]) {
    byId('plan-' + id).onclick = () => {
        const t = suggestion(k);
        if (!t) return showNoti('No free site on this coast', 'info');
        resetSelection();
        document.querySelector('.build-btn[data-type="' + k + '"]').click();
        renderer.suggested = t;
        focusHex(t);
    };
}
function dispatch(text) {
    game.caption = text;
    byId('dispatch').textContent = text;
    byId('dispatch').classList.remove('hidden');
    game.captionUntil = game.gameTime + 5200;
    SFX.cue('phase');
}
byId('repeat-dispatch').onclick = () => {
    if (game.caption) dispatch(game.caption);
};
function refreshObjective() {
    const g = game,
        f = g.ferry,
        p = g.players[0],
        { mode, param } = g.victoryConfig;
    const race = byId('race-text');
    race.textContent = objective(g);
    race.title = 'Map seed ' + grid.seed;
    if (g.planning) {
        const n = g.recording.orders.length;
        byId('plan-label').textContent = 'Plan · ' + n + '/3 · Seed ' + grid.seed;
        byId('plan-help').textContent =
            n === 3
                ? 'Ready to start. Undo to change a site.'
                : {
                      RC: 'More sight gives your weapons targets.',
                      PT: 'Ports supply water. Keep them inside your defenses.',
                      AAS: 'Cover your capital against air attacks.',
                  }[selectedBuildType] || 'Both sides paused. Choose a site or start now.';
        byId('plan-undo').disabled = !n;
        if (g.planCount !== n) {
            byId('plan-port').hidden = !suggestion('PT');
            g.planCount = n;
        }
    }
    const grant = p.factionId === 0 && p.leaderIdx === 0;
    byId('grant-status').textContent = grant
        ? p.grantPaid
            ? 'Grant paid +$80'
            : 'Home grant · ' +
              (p.projects?.MF ? '✓' : '□') +
              ' Factory  ' +
              (p.projects?.TH ? '✓' : '□') +
              ' Trade Hub  +$80'
        : 'Seed ' + grid.seed;
    if (f) {
        const key = f.owners.slice(f.overtime ? 2 : 0, f.overtime ? 3 : 2).join(',') + f.round + f.overtime;
        if (key !== g.lampKey) {
            if (f.overtime) dispatch('Overtime · hold the center lamp for 10 seconds');
            else if (f.results.length > (g.calls || 0)) {
                g.calls = f.results.length;
                const last = f.results.at(-1);
                dispatch(
                    (last.seat === 0 ? 'Tied crossing' : last.seat === 1 ? 'Crossing won' : 'Crossing lost') +
                        ' · ' +
                        last.points.join('–') +
                        ' seconds · clocks reset'
                );
            } else if (g.lampKey)
                dispatch(
                    f.piers
                        .slice(0, 2)
                        .map(
                            (l, i) =>
                                l.name + (f.owners[i] === 1 ? ' supplied' : f.owners[i] ? ' held by rival' : ' dark')
                        )
                        .join(' · ')
                );
            else dispatch('Supply North or South with a Port. Most time wins the crossing.');
            g.lampKey = key;
        }
    } else if (mode === 'blitz') {
        const left = (param || 25) - Math.max(...g.players.map((x) => x.stats.structuresDestroyed));
        if (left <= 3 && !g.finalCall) {
            g.finalCall = true;
            dispatch('Final stretch · ' + left + ' more to win');
        }
    } else if (mode === 'last_stand') {
        const seconds = Math.floor(g.gameTime / 1000) % 60;
        const wave =
            seconds >= 45
                ? 'Surge · enemy orders accelerate'
                : seconds >= 40
                  ? 'Surge in five seconds'
                  : seconds < 15
                    ? 'Regroup · enemy orders slow down'
                    : '';
        if (g.wave !== wave && wave) dispatch(wave);
        g.wave = wave;
    }
    if (!g.firstBreach && g.review?.turn?.kind === 'breach') {
        g.firstBreach = true;
        dispatch('A defense is empty. Check the orange charge bar.');
    }
    if (!g.routeChecked) {
        g.routeChecked = true;
        if (!f && !suggestion('PT') && ['IDN', 'JPN', 'GBR', 'ITA'].includes(getFaction(p.factionId).code))
            dispatch('Inland start · claim coastal land before buying a Port.');
    }
    if (g.captionUntil < g.gameTime) byId('dispatch').classList.add('hidden');
    byId('repeat-dispatch').hidden = !g.caption;
}
function showReview() {
    byId('share-code').textContent = 'Copy opening';
    byId('review-tools').classList.toggle('hidden', !game.review);
    if (!game.review) return;
    sampleReview(game);
    if (game.recording.orders.at(-1)?.action === 'surrender') endSub.textContent = 'You surrendered.';
    else if (game.ferry)
        endSub.textContent = game.draw
            ? 'Neither side held the channel for ten seconds.'
            : game._govCount.some((n) => n === 0)
              ? 'The last Government fell.'
              : game.ferry.overtime
                ? 'Ten seconds of uninterrupted control decided overtime.'
                : 'The final horn sounded over the channel.';
    const r = summarize(game);
    const s = game.players[0].stats;
    const line = game.ferry
        ? game.ferry.overtime && game.draw
            ? 'Time expired'
            : game._govCount.some((n) => n === 0)
              ? 'Government fell'
              : 'Crossings ' + game.ferry.score.join('–')
        : objective(game);
    byId('after-action').textContent = [
        line,
        r.result,
        r.moment,
        ...r.medals.map((m) => '★ ' + m),
        s.structuresLost > 0 ? 'Try a new opening on this map.' : 'Swap sides to test the other start.',
    ]
        .filter(Boolean)
        .join(' · ');
    byId('watch-last').disabled = !game.stepIndex;
    byId('export-data').classList.toggle('hidden', !game.review.metrics);
}
byId('export-data').onclick = () => {
    const m = game.review.metrics;
    if (!m) return;
    const link = document.createElement('a');
    link.download = 'match-' + grid.seed + '.json';
    link.href = URL.createObjectURL(
        new Blob([JSON.stringify({ ...m, orders: game.recording.orders, result: exportRecording(game).result })], {
            type: 'application/json',
        })
    );
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
byId('share-code').onclick = async () => {
    const code = encodeOpening(game);
    try {
        await navigator.clipboard.writeText(code);
        byId('share-code').textContent = 'Opening copied';
    } catch {
        window.prompt('Copy this opening', code);
    }
};
let watchFrame;
byId('stop-watch').onclick = () => {
    cancelAnimationFrame(watchFrame);
    SFX.reviewing = false;
    byId('stop-watch').classList.add('hidden');
    byId('review-canvas')?.remove();
    endOverlay.classList.remove('hidden');
};
byId('watch-last').onclick = () => {
    const { focus, stamp } = summarize(game);
    const review = reviewPlayer(exportRecording(game));
    const cam = new Camera();
    const pos = grid.hexToPixel(focus.q, focus.r);
    cam.x = -pos.x;
    cam.y = -pos.y;
    cam.scale = 0.78;
    const cv = document.createElement('canvas');
    cv.id = 'review-canvas';
    cv.width = window.innerWidth;
    cv.height = window.innerHeight;
    document.body.append(cv);
    const view = new Renderer(cv, review.game.grid, cam);
    Object.assign(view.settings, Input.visualSettings());
    view.settings.screenShake = false;
    endOverlay.classList.add('hidden');
    const stop = byId('stop-watch');
    stop.classList.remove('hidden');
    stop.textContent = 'Preparing replay · Return';
    const from = Math.max(0, Math.floor(stamp * 0.06) - 600),
        to = Math.min(review.steps, Math.floor(stamp * 0.06) + 180);
    SFX.reviewing = true;
    let last = 0;
    function frame(t) {
        try {
            const start = performance.now();
            while (review.game.stepIndex < from && performance.now() - start < 20)
                if (!review.advance(from - review.game.stepIndex)) break;
            if (review.game.stepIndex >= from || review.game.ended) {
                if (!last || t - last >= 16) {
                    const count = last ? Math.max(1, Math.min(4, Math.round((t - last) * 0.06))) : 1;
                    last = t;
                    if (review.game.stepIndex < to) review.advance(count);
                    view.render(review.game);
                    stop.textContent = 'Replay · ' + (review.game.gameTime / 1000).toFixed(1) + 's · Return to results';
                    if (review.game.ended || review.game.stepIndex >= to) return;
                }
            }
            watchFrame = requestAnimationFrame(frame);
        } catch {
            stop.textContent = 'Replay unavailable · Return to results';
        }
    }
    watchFrame = requestAnimationFrame(frame);
};
