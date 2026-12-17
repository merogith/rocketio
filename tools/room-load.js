import { Rooms } from '../server/rooms.js';
import { PROTOCOL } from '../src/data/duels.js';
import assert from 'node:assert/strict';
const count = Number(process.argv[2] || 4);
const seconds = Number(process.argv[3] || 30);
if (!Number.isInteger(count) || count < 1 || count > 32 || !Number.isInteger(seconds) || seconds < 10)
    throw new Error('Choose 1–32 rooms and at least 10 seconds');
const rooms = new Rooms(count);
let total = 0,
    largest = 0;
const peer = () => ({
    readyState: 1,
    bufferedAmount: 0,
    send(text) {
        const bytes = Buffer.byteLength(text);
        total += bytes;
        largest = Math.max(largest, bytes);
    },
});
const send = (p, type, msg, now = 0) => rooms.receive(p, { type, version: PROTOCOL, round: 1, ...msg }, now);
for (let i = 0; i < count; i++) {
    const a = peer(),
        b = peer();
    send(a, 'create', { map: i % 2 ? 'pangaea' : 'inland_sea', factionId: i % 14, leaderIdx: i % 3 });
    send(b, 'join', { code: a.room.code, factionId: (i + 3) % 14, leaderIdx: i % 3 });
    send(a, 'ready');
    send(b, 'ready');
}
rooms.tick(3000);
assert.equal(rooms.rooms.size, count);
const costs = [];
for (let frame = 1; frame <= 30 * seconds; frame++) {
    const time = 3000 + (frame * 1000) / 30;
    if (frame % 30 === 0)
        for (const room of rooms.rooms.values())
            for (const [i, s] of room.players.entries()) {
                const type = ['RC', 'B', 'MF', 'TH'][(frame / 30) % 4];
                const at = [...room.game.grid.tiles.values()].find(
                    (t) => t.owner === i + 1 && t.buildable && !t.structure && !t.contested
                );
                if (at && room.game.players[i].gold > 500)
                    send(
                        s.peer,
                        'order',
                        { seq: s.seq + 1, order: { action: 'build', value: type, at: { q: at.q, r: at.r } } },
                        time
                    );
            }
    const start = performance.now();
    rooms.tick(time);
    costs.push(performance.now() - start);
}
for (const room of rooms.rooms.values()) assert.equal(room.phase, 'live');
costs.sort((a, b) => a - b);
console.log({
    rooms: count,
    seconds,
    serverTickMs: [0.5, 0.95, 0.99, 1].map((q) => Number(costs[Math.floor(q * (costs.length - 1))].toFixed(2))),
    largestPacket: largest,
    bytesPerSeatPerSecond: Math.round(total / (count * 2 * seconds)),
});
