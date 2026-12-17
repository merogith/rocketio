import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    markMissionBeaten,
    canStartMission,
    loadCampaignProgress,
    clearCampaignProgress,
} from '../src/data/campaignProgress.js';
import { Input } from '../src/ui/input.js';
import { readLocal, writeLocal } from '../src/core/storage.js';

const blocked = () => {
    throw new DOMException('Storage denied', 'QuotaExceededError');
};
afterEach(() => {
    vi.restoreAllMocks();
    clearCampaignProgress();
    for (const key of ['rocketio.settings', 'rocketio.keybinds.v2']) writeLocal(key, null);
    document.body.replaceChildren();
});

describe('storage failures', () => {
    it('keeps new progress and settings in this tab after writes are blocked', () => {
        document.body.innerHTML = '<div id="storage-warning" hidden></div>';
        localStorage.setItem('rocketio_campaign_v1', JSON.stringify({ v: 1, beaten: [false, false, false] }));
        const failed = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
        markMissionBeaten(1);
        expect(document.getElementById('storage-warning').hidden).toBe(false);
        expect(canStartMission(2, loadCampaignProgress().beaten)).toBe(true);
        Input.setKeybind('build_MF', 'KeyP');
        Input.setSetting('musicEnabled', false);
        expect(JSON.parse(readLocal('rocketio.keybinds.v2')).build_MF).toBe('KeyP');
        expect(JSON.parse(readLocal('rocketio.settings')).musicEnabled).toBe(false);
        failed.mockRestore();
        markMissionBeaten(2);
        expect(JSON.parse(localStorage.getItem('rocketio_campaign_v1')).beaten.slice(1, 3)).toEqual([true, true]);
    });
    it('does not resurrect a cleared save when deletion fails', () => {
        markMissionBeaten(1);
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
        clearCampaignProgress();
        expect(canStartMission(2, loadCampaignProgress().beaten)).toBe(false);
    });
    it('starts fresh when reads fail and retains the next write in memory', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
        expect(loadCampaignProgress().beaten[1]).toBe(false);
        markMissionBeaten(1);
        expect(loadCampaignProgress().beaten[1]).toBe(true);
    });
});
