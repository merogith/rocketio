import { describe, expect, it } from 'vitest';
import { Rooms, view } from '../server/rooms.js';
import { PROTOCOL } from '../src/data/duels.js';
const peer = () => ({
    readyState: 1,
    bufferedAmount: 0,
    log: [],
    send(raw) {
        this.log.push(JSON.parse(raw));
    },
});
function match(map = 'pangaea') {
    const a = peer(),
        b = peer(),
        rooms = new Rooms();
    const send = (p, type, msg = {}, time = 0) => rooms.receive(p, { type, version: PROTOCOL, round: 1, ...msg }, time);
    send(a, 'create', { map, factionId: 0, leaderIdx: 0, name: '<Test>' });
    const room = a.room,
        code = room.code;
    send(b, 'join', { code, factionId: 2, leaderIdx: 2, name: 'Beta' });
    send(a, 'ready');
    send(b, 'ready');
    expect(room.phase).toBe('countdown');
    rooms.tick(3000);
    expect(room.phase).toBe('live');
    return { a, b, rooms, room, code, send, g: room.game };
}
const site = (g, id) =>
    [...g.grid.tiles.values()].find((t) => t.owner === id && t.buildable && !t.structure && !t.contested);
describe('authoritative rooms', () => {
    it('hosts a ferry and a short Blitz without leaking opponent orders', () => {
        for (const [map, mode] of [
            ['ferry_run', 'ferry_run'],
            ['short_blitz', 'blitz'],
        ]) {
            const { a, b, g, send, room, rooms } = match(map);
            expect(g.victoryConfig.mode).toBe(mode);
            expect(a.log.at(-1).publicGoal.mode).toBe(mode);
            expect(a.log.at(-1).publicGoal).not.toHaveProperty('players');
            if (mode === 'ferry_run') expect(a.log.at(-1).publicGoal.ferry.left).toBe(60);
            send(a, 'order', { seq: 1, order: { action: 'surrender' } });
            rooms.tick(3150);
            expect(room.players[1].wins).toBe(1);
            send(a, 'ready');
            send(b, 'ready');
            expect(room.players[0].wins).toBe(1);
        }
    });
    it('limits concurrent lobbies and releases capacity after a voluntary exit', () => {
        const instance = new Rooms(1);
        const first = peer(),
            second = peer();
        const open = { type: 'create', version: PROTOCOL, map: 'inland_sea', factionId: 0, leaderIdx: 0 };
        instance.receive(first, open);
        instance.receive(second, open);
        expect(second.log.at(-1).type).toBe('error');
        instance.disconnect(first, 100, true);
        instance.receive(second, open);
        expect(second.room.phase).toBe('lobby');
        expect(() => new Rooms(0)).toThrow();
    });
    it('runs 20 complete matches and rematches across both maps, with stale orders and duplicate delivery', () => {
        for (let i = 0; i < 20; i++) {
            const { a, b, room, g, rooms, send } = match(i % 2 ? 'pangaea' : 'inland_sea');
            expect(g.players.every((p) => !p.bot)).toBe(true);
            const t = site(g, 2);
            const order = { action: 'build', value: 'MF', at: { q: t.q, r: t.r } };
            const spent = g.players[1].stats.goldSpent;
            send(a, 'order', { seq: 1, order });
            send(b, 'order', { seq: 1, order });
            send(b, 'order', { seq: 1, order });
            rooms.tick(3040);
            expect(t.structure.type).toBe('MF');
            expect(g.players[1].stats.goldSpent - spent).toBe(t.structure.stats.cost);
            expect(a.log.find((x) => x.type === 'ack').ok).toBe(false);
            send(b, 'order', { seq: 2, order: { action: 'surrender' } });
            rooms.tick(3080);
            expect(room.winner).toBe(1);
            expect(a.log.at(-1).winner).toBe(b.log.at(-1).winner);
            send(a, 'ready', {}, 3200);
            send(b, 'ready', {}, 3200);
            rooms.tick(6200);
            expect(room.round).toBe(2);
            expect(room.players[0]).toBe(b.seat);
            send(a, 'order', { seq: 1, order: { action: 'surrender' } });
            rooms.tick(6240);
            expect(room.phase).toBe('live');
            send(b, 'order', { round: 2, seq: 1, order: { action: 'surrender' } });
            rooms.tick(6280);
            expect(room.winner).toBe(2);
            expect(room.phase).toBe('result');
        }
    }, 20000);
    it('keeps hidden buildings, resources, events, orders and effects out of the other snapshot', () => {
        const { g, a, b, room, rooms } = match(),
            t = site(g, 2);
        expect(g.buildStructure(t, 'CHN_ECO', 2)).toBe(true);
        g.recomputeFog();
        g.players[1].gold = 874635;
        g.logEvent(2, null, 'build', 'not-for-other-seat');
        const hidden = view(g, 1);
        expect(hidden.tiles.has(t.q + ',' + t.r)).toBe(false);
        rooms.tick(3210);
        const packet = JSON.stringify(a.log);
        for (const value of ['874635', 'CHN_ECO', 'not-for-other-seat', b.seat.token])
            expect(packet).not.toContain(value);
        expect(JSON.stringify(b.log)).toContain('CHN_ECO');
        expect(room.players[0].identity.name).toBe('Test');
    });
    it('pauses server time and restores a reserved seat and sequence only with its token', () => {
        const { rooms, room, a, b, code, send, g } = match();
        rooms.tick(4020);
        const elapsed = g.gameTime;
        send(a, 'order', { seq: 1, order: { action: 'upgradeAll' } });
        rooms.tick(4020);
        rooms.disconnect(a, 4020);
        rooms.tick(20000);
        expect(g.gameTime).toBe(elapsed);
        expect(room.phase).toBe('paused');
        const fresh = peer();
        send(fresh, 'resume', { code, token: 'invalid' }, 20000);
        expect(fresh.room).toBeUndefined();
        send(fresh, 'resume', { code, token: a.seat.token }, 20000);
        expect(fresh.log.at(-1)).toMatchObject({ seat: 1, phase: 'live', full: true, seq: 1 });
        rooms.tick(21000);
        expect(g.gameTime).toBeCloseTo(elapsed + 1000);
        rooms.disconnect(fresh, 21000);
        rooms.tick(36000);
        expect(b.log.at(-1).winner).toBe(2);
    });
    it('does not award an absent seat after a double disconnect', () => {
        const { rooms, room, a, b } = match();
        rooms.disconnect(a, 4000);
        rooms.disconnect(b, 4050);
        rooms.tick(35000);
        expect(room.phase).toBe('result');
        expect(room.winner).toBe(null);
    });
    it('restores only previously seen information and recovers after a dropped snapshot', () => {
        const { g, a, b, rooms, send, code } = match();
        const t = site(g, 2);
        const key = t.q + ',' + t.r;
        expect(g.isVisibleTo(t, 1)).toBe(false);
        g.players[0].memory.set(key, { owner: 2, type: 'TH', level: 0 });
        g.players[1].memory.set('private', { owner: 2, type: 'OLD' });
        expect(g.buildStructure(t, 'CHN_ECO', 2)).toBe(true);
        a.bufferedAmount = 300000;
        rooms.tick(3200);
        a.bufferedAmount = 0;
        rooms.tick(3400);
        expect(a.log.at(-1)).toMatchObject({ full: true, remembered: [[key, { owner: 2, type: 'TH' }]] });
        rooms.disconnect(a, 3500);
        const reloaded = peer();
        send(reloaded, 'resume', { code, token: a.seat.token }, 3600);
        expect(JSON.stringify(reloaded.log)).not.toContain('CHN_ECO');
        expect(JSON.stringify(reloaded.log)).not.toContain('private');
        expect(JSON.stringify(b.log)).toContain('CHN_ECO');
    });
    it('applies the same rules to a normal government loss', () => {
        const { rooms, room, g, send, b } = match();
        const { q, r } = g.grid.starts[1];
        send(b, 'order', { seq: 1, order: { action: 'demolish', at: { q, r } } });
        rooms.tick(4001);
        expect(room.winner).toBe(1);
    });
});
