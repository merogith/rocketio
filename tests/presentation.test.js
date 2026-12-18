import { describe, it, expect, vi } from 'vitest';
import { FACTIONS, describeModsList } from '../src/data/factions.js';
import { FACTION_UNIT_STATS } from '../src/data/factionUnits.js';
import { getLeaderPerkText, leaderInsignia } from '../src/ui/factionsDisplay.js';
import { radioHeader, offerReading, stopReading } from '../src/ui/radio.js';
import { unitMark } from '../src/render/marks.js';
import { Renderer } from '../src/render/renderer.js';
import { UNIT_STATS } from '../src/core/constants.js';

describe('roster and campaign presentation', () => {
    it('has a named perk, matching data and an individual insignia on all 42 leader cards', () => {
        const badges = new Set(),
            perks = new Set();
        for (const [fi, f] of FACTIONS.entries()) {
            for (const [li, l] of f.leaders.entries()) {
                const perk = getLeaderPerkText(fi, li);
                expect(perk).toContain(' — ');
                perks.add(perk.split(' — ')[0]);
                if (fi || li) expect(describeModsList(l.mods).length).toBeGreaterThan(0);
                else expect(perk).toContain('$80');
                badges.add(leaderInsignia(fi, li));
            }
        }
        expect(badges.size).toBe(42);
        expect(perks.size).toBe(42);
    });
    it('uses a distinct stencil for every choice in each build panel', () => {
        for (const faction of FACTIONS) {
            const ids = Object.keys(UNIT_STATS).filter(
                (id) => !FACTION_UNIT_STATS[id] || FACTION_UNIT_STATS[id].factionCode === faction.code
            );
            const icons = ids.map(unitMark);
            expect(icons).not.toContain('');
            expect(new Set(icons).size).toBe(ids.length);
        }
    });
    it('renders every national icon and role on the board, including remembered pieces', () => {
        vi.stubGlobal(
            'Path2D',
            class {
                constructor(path) {
                    this.path = path;
                }
            }
        );
        try {
            const ctx = new Proxy(
                { fillText: vi.fn(), fill: vi.fn() },
                { get: (target, k) => target[k] ?? (() => {}) }
            );
            const renderer = new Renderer({ getContext: () => ctx }, {}, {});
            const seen = new Set();
            for (const [id, def] of Object.entries(FACTION_UNIT_STATS)) {
                expect(def.icon).toBeTruthy();
                seen.add(def.name);
                const structure = { type: id, level: 0, stats: UNIT_STATS[id].levels[0] };
                for (const size of [10, 24, 52])
                    for (const visible of [true, false]) {
                        ctx.fillText.mockClear();
                        ctx.fill.mockClear();
                        renderer.drawStructure(10, 10, size, { owner: 1, structure }, structure, 100, 100, visible, {
                            players: [{}],
                        });
                        const words = ctx.fillText.mock.calls.map((args) => args[0]);
                        const drawn = ctx.fill.mock.calls.find(([, rule]) => rule === 'evenodd');
                        expect(drawn?.[0].path).toBeTruthy();
                        expect(unitMark(id)).toContain('d="' + drawn[0].path + '"');
                        expect(words).toContain(def.category[0].toUpperCase());
                        expect(words).not.toContain('❓');
                    }
            }
            expect(seen.size).toBe(70);
        } finally {
            vi.unstubAllGlobals();
        }
    });
    it('offers only local offline narration and cancels it when the player starts', () => {
        const synth = {
            getVoices: () => [{ lang: 'en-US', localService: false }],
            speak: vi.fn(),
            cancel: vi.fn(),
            addEventListener: vi.fn(),
        };
        vi.stubGlobal('speechSynthesis', synth);
        vi.stubGlobal(
            'SpeechSynthesisUtterance',
            class {
                constructor(text) {
                    this.text = text;
                }
            }
        );
        try {
            const b = document.createElement('button');
            b.textContent = 'Read';
            offerReading(b, { innerText: 'Test' });
            expect(b.classList.contains('hidden')).toBe(true);
            synth.getVoices = () => [{ lang: 'en-GB', localService: true }];
            offerReading(b, { innerText: 'Test' });
            b.click();
            expect(synth.speak.mock.calls[0][0].voice.localService).toBe(true);
            stopReading();
            expect(synth.cancel).toHaveBeenCalledOnce();
            expect(b.textContent).toBe('Read');
            for (let i = 1; i <= 10; i++) expect(radioHeader(i)).toContain('OF 10');
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
