import { it, expect } from 'vitest';
import { FACTIONS } from '../src/data/factions.js';
import { unitCard, roster, unitFacts } from '../src/ui/fieldGuide.js';
it('offers one signature and five national choices alongside the common roster', () => {
    const seen = new Set();
    for (const [fi, f] of FACTIONS.entries()) {
        const ids = roster(fi);
        expect(ids).toHaveLength(24);
        expect(ids.filter((k) => k.startsWith(f.code + '_'))).toHaveLength(5);
        expect(unitCard('SU', fi)).toContain(f.specialName);
        for (const id of ids) {
            const html = unitCard(id, fi);
            expect(html).not.toMatch(/undefined|NaN|null/);
            expect(html).toContain('Level 3');
            expect(html).toContain('Where');
            seen.add(id === 'SU' ? f.code + '_SU' : id);
        }
    }
    expect(seen.size).toBe(102);
});
it('shows actual upgrade costs, multiple shots and limited ammunition', () => {
    expect(unitCard('RL', 0)).toContain('$250');
    expect(unitFacts('USA_GND', 0)).not.toContain('0 damage');
    expect(unitFacts('IRN_DEF', 2)).not.toContain('9999');
    expect(unitFacts('IRN_DEF', 2)).toContain('8');
    expect(unitFacts('CV', 2)).toContain('5 × 190');
    expect(unitFacts('KSA_OFF', 2)).toContain('8 × 80');
});
