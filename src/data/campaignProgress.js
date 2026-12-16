import { readLocal, writeLocal } from '../core/storage.js';
// ============================================================================
//  Same-PC campaign progress (localStorage)
// ============================================================================

import { CAMPAIGN_MISSIONS } from './campaignData.js';

const STORAGE_KEY = 'rocketio_campaign_v1';
const MAX_ID = Math.max(...CAMPAIGN_MISSIONS.map((m) => m.id));

/**
 * @returns {{ v: number, beaten: boolean[] }}
 */
function defaultState() {
    const beaten = new Array(MAX_ID + 1).fill(false);
    return { v: 1, beaten };
}

/**
 * @returns {{ v: number, beaten: boolean[] }}
 */
export function loadCampaignProgress() {
    try {
        const raw = readLocal(STORAGE_KEY);
        if (!raw) return defaultState();
        const o = JSON.parse(raw);
        if (!o || o.v !== 1 || !Array.isArray(o.beaten)) return defaultState();
        const beaten = new Array(MAX_ID + 1).fill(false);
        for (let i = 1; i <= MAX_ID; i++) {
            beaten[i] = !!o.beaten[i];
        }
        return { v: 1, beaten };
    } catch {
        return defaultState();
    }
}

function saveCampaignProgress(state) {
    writeLocal(STORAGE_KEY, JSON.stringify(state));
}

/**
 * Longest prefix 1..k all beaten (k may be 0).
 */
export function getClearedPrefixLength(beaten) {
    let k = 0;
    for (let i = 1; i <= MAX_ID; i++) {
        if (beaten[i]) k = i;
        else break;
    }
    return k;
}

/**
 * May start mission m: next in line, or any already cleared (replay).
 */
export function canStartMission(m, beaten) {
    if (!CAMPAIGN_MISSIONS.some((mission) => mission.id === m && mission.implemented)) return false;
    const prefix = getClearedPrefixLength(beaten);
    if (m <= prefix + 1) return true;
    if (beaten[m]) return true;
    return false;
}

/**
 * Call on victory. Idempotent.
 * @param {number} missionId
 */
export function markMissionBeaten(missionId) {
    const state = loadCampaignProgress();
    if (missionId < 1 || missionId > MAX_ID) return state;
    if (!state.beaten[missionId]) {
        state.beaten[missionId] = true;
        saveCampaignProgress(state);
    }
    return state;
}

// Portable unlocks contain no player identity, browser settings, or room data.
// Device-specific mid-chapter checkpoints stay on that device.
export function exportProgress() {
    return JSON.stringify({ game: 'RocketIO', campaign: 'sentinel', ...loadCampaignProgress() });
}
export function mergeProgress(text) {
    const data = JSON.parse(text);
    if (
        data?.game !== 'RocketIO' ||
        data.campaign !== 'sentinel' ||
        data.v !== 1 ||
        !Array.isArray(data.beaten) ||
        data.beaten.length > MAX_ID + 1 ||
        !data.beaten.length ||
        data.beaten.some((v) => typeof v !== 'boolean')
    )
        throw new Error('Unrecognized progress');
    const local = loadCampaignProgress();
    for (let i = 1; i <= MAX_ID; i++) local.beaten[i] ||= data.beaten[i] === true;
    saveCampaignProgress(local);
    return getClearedPrefixLength(local.beaten);
}

export function clearCampaignProgress() {
    writeLocal(STORAGE_KEY, null);
}

export function getAllMissionMetas() {
    return CAMPAIGN_MISSIONS.map((m) => ({
        id: m.id,
        codename: m.codename,
        act: m.act,
        implemented: m.implemented,
    }));
}
