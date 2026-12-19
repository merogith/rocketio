import { randomBytes } from 'node:crypto';
import { Game } from '../src/core/game.js';
import { HexGrid } from '../src/core/hexGrid.js';
import { applyOrder } from '../src/core/commands.js';
import { FACTIONS } from '../src/data/factions.js';
import { DUEL_MAPS, PROTOCOL, GRACE, COUNTDOWN } from '../src/data/duels.js';

const key = () => randomBytes(24).toString('base64url');
const actions = new Set(['build', 'demolish', 'upgrade', 'upgradeAll', 'rush', 'target', 'clear', 'surrender']);
const point = (p) => Number.isInteger(p?.q) && Number.isInteger(p?.r);
function profile(msg) {
    const { factionId, leaderIdx } = msg;
    if (!Number.isInteger(factionId) || !Number.isInteger(leaderIdx) || !FACTIONS[factionId]?.leaders[leaderIdx])
        return null;
    const name =
        typeof msg.name === 'string'
            ? msg.name
                  .replace(/[\p{Cc}<>]/gu, '')
                  .trim()
                  .slice(0, 20)
            : '';
    return { factionId, leaderIdx, name: name || 'Commander' };
}
function send(peer, msg) {
    if (peer?.readyState === 1 && peer.bufferedAmount < 262144) {
        peer.send(JSON.stringify(msg));
        return true;
    }
    return false;
}
function error(peer, reason) {
    send(peer, { type: 'error', reason });
}
function player(peer, identity) {
    return { peer, identity, wins: 0, token: key(), ready: false, grace: GRACE, away: null, seq: 0 };
}

// Never serialize game objects. Remembered observations live on the receiving client.
// Each row holds public coordinates and visible state, plus private fields only for the owner.
export function view(game, id) {
    const p = game.players[id - 1];
    const tiles = new Map();
    for (const tile of game.grid.tiles.values()) {
        const { q, r, owner, contested, structure: s } = tile;
        const own = owner === id;
        if (!own && !game.isVisibleTo(tile, id)) continue;
        const row = [q, r, owner, contested];
        if (s) {
            row.push(s.type, s.level, Math.ceil(tile.hp), tile.maxHp);
            if (own)
                row.push(
                    s.charge,
                    s.target,
                    game.demolitionRefund(tile),
                    tile.buildCooldownUntil || 0,
                    tile.buildCooldownStart || 0,
                    s.stats.range,
                    game.isInSupply(tile, id),
                    game.fireStatus(tile),
                    !!s.link
                );
        }
        tiles.set(q + ',' + r, row);
    }
    const effects = [];
    for (const shot of game.projectiles) {
        const hex = game.grid.pixelToHex(shot.x, shot.y);
        if (game.isVisibleTo(hex, id)) effects.push([Math.round(shot.x), Math.round(shot.y), shot.owner]);
    }
    return {
        tiles,
        effects,
        self: {
            gold: Math.floor(p.gold),
            missiles: p.missiles,
            landCount: p.landCount,
            goldRate: p.goldRate,
            units: { M: p.units.M },
        },
    };
}

function broadcast(room, now, full = false) {
    for (const [index, s] of room.players.entries()) {
        if (!s.peer) continue;
        const seat = index + 1;
        const data = {
            type: 'state',
            room: room.code,
            round: room.round,
            seat,
            map: room.map,
            phase: room.phase,
            players: room.players.map((v) => ({ ...v.identity, wins: v.wins, ready: v.ready, connected: !!v.peer })),
            remaining:
                room.phase === 'countdown'
                    ? Math.max(0, room.start - now)
                    : room.phase === 'paused'
                      ? Math.min(
                            ...room.players.filter((v) => !v.peer).map((v) => Math.max(0, v.grace - (now - v.away)))
                        )
                      : 0,
            seq: s.seq,
            reason: room.reason,
            winner: room.winner,
        };
        let next;
        if (room.game) {
            const g = room.game;
            const { tiles, effects, self } = view(g, seat);
            data.publicGoal = {
                mode: g.victoryConfig.mode,
                ferry: g.ferry,
                scores: g.players.map((p) => p.stats.structuresDestroyed),
            };
            data.time = g.gameTime;
            data.step = g.stepIndex;
            data.self = self;
            data.effects = effects;
            data.full = full || !s.cache;
            // A reloading tab has no local fog memory. Restore only this seat's
            // previously observed, currently unseen cells from the server.
            if (data.full) {
                data.remembered = [];
                for (const [key, record] of g.players[seat - 1].memory) {
                    if (!tiles.has(key)) data.remembered.push([key, record]);
                }
            }
            data.tiles = [];
            next = new Map();
            for (const [k, row] of tiles) {
                const sig = JSON.stringify(row);
                next.set(k, sig);
                if (data.full || s.cache.get(k) !== sig) data.tiles.push(row);
            }
            if (!data.full) for (const k of s.cache.keys()) if (!next.has(k)) data.tiles.push(k.split(',').map(Number));
        }
        if (send(s.peer, data)) s.cache = next;
        else s.cache = null;
    }
    room.next = now + (room.phase === 'live' ? 150 : 500);
}

function finish(room, winner, reason, now) {
    if (winner && room.phase !== 'result') room.players[winner - 1].wins++;
    room.winner = winner;
    room.phase = 'result';
    room.reason = reason;
    room.expires = now + 120000;
    room.queue.length = 0;
    for (const s of room.players) s.ready = false;
    broadcast(room, now, true);
}
function start(room, now) {
    const { radius, seed, style } = DUEL_MAPS[room.map];
    const game = new Game(new HexGrid(radius, 30, style || room.map, 2, seed));
    game.humanId = 0;
    game.diplomacyEnabled = false;
    game.start(
        2,
        '',
        room.map === 'short_blitz'
            ? { mode: 'blitz', param: 15 }
            : { mode: room.map === 'ferry_run' ? 'ferry_run' : 'regime_change', param: null },
        { seats: room.players.map((s) => s.identity) }
    );
    game.update(now);
    room.game = game;
    room.phase = 'live';
    room.expires = now + 60 * 60 * 1000;
    broadcast(room, now, true);
}

export class Rooms {
    rooms = new Map();
    constructor(maxRooms = 4) {
        if (!Number.isInteger(maxRooms) || maxRooms < 1 || maxRooms > 32)
            throw new RangeError('Set MAX_ROOMS between 1 and 32');
        this.maxRooms = maxRooms;
    }
    hasAvailableRoom() {
        return [...this.rooms.values()].filter((r) => r.phase !== 'result').length < this.maxRooms;
    }
    receive(peer, msg, now = Date.now()) {
        if (!msg || msg.version !== PROTOCOL) return error(peer, 'Refresh to use the current game version.');
        if (!peer.room) {
            const spec = profile(msg);
            let room = this.rooms.get(msg.code);
            let seat;
            if (msg.type === 'create' && spec && typeof msg.map === 'string' && Object.hasOwn(DUEL_MAPS, msg.map)) {
                if (!this.hasAvailableRoom() || this.rooms.size >= 32) return error(peer, 'All rooms are occupied.');
                const code = randomBytes(6).toString('hex').toUpperCase();
                room = { code, players: [], phase: 'lobby', map: msg.map, round: 1, queue: [], expires: now + 300000 };
                this.rooms.set(code, room);
                seat = player(peer, spec);
                room.players.push(seat);
            } else if (msg.type === 'join' && spec && room?.phase === 'lobby' && room.players.length === 1) {
                seat = player(peer, spec);
                room.players.push(seat);
            } else if (msg.type === 'resume' && room) {
                seat = room.players.find((v) => v.token === msg.token);
                if (!seat || seat.peer || seat.away === null || now - seat.away >= seat.grace)
                    return error(peer, 'Rejoin window closed.');
                seat.grace -= now - seat.away;
                seat.away = null;
                seat.peer = peer;
                if (room.phase === 'paused' && room.players.every((v) => v.peer)) {
                    room.phase = 'live';
                    room.game.paused = false;
                    room.game.update(now);
                }
            } else return error(peer, 'Room unavailable. Check the invite code or start another room.');
            peer.room = room;
            peer.seat = seat;
            send(peer, { type: 'session', code: room.code, token: seat.token });
            broadcast(room, now, true);
            return;
        }
        const { room, seat } = peer;
        if (msg.type === 'leave') {
            this.disconnect(peer, now, true);
            return;
        }
        if (msg.round !== room.round) return error(peer, 'This match has ended.');
        if (msg.type === 'ready' && ['lobby', 'result'].includes(room.phase)) {
            if (room.phase === 'result' && !this.hasAvailableRoom()) return error(peer, 'All rooms are occupied.');
            seat.ready = true;
            if (room.players.length === 2 && room.players.every((s) => s.ready && s.peer)) {
                if (room.phase === 'result') {
                    if (room.round % 2 === 0) for (const v of room.players) v.wins = 0;
                    room.players.reverse();
                    room.round++;
                    room.game = null;
                    room.winner = null;
                    room.reason = null;
                    for (const s of room.players) Object.assign(s, { seq: 0, grace: GRACE, cache: null });
                }
                room.phase = 'countdown';
                room.start = now + COUNTDOWN;
                room.expires = room.start + 300000;
            }
            broadcast(room, now);
            return;
        }
        if (msg.type === 'sync') {
            seat.cache = null;
            return;
        }
        if (msg.type !== 'order' || room.phase !== 'live') return error(peer, 'Wait for both seats to be live.');
        if (!Number.isSafeInteger(msg.seq) || msg.seq !== seat.seq + 1) {
            send(peer, {
                type: 'ack',
                seq: seat.seq,
                ok: false,
                resync: true,
                reason: 'Order ignored. Sequence already used or missing.',
            });
            return;
        }
        if (room.queue.length >= 64) {
            send(peer, { type: 'ack', seq: seat.seq, ok: false, resync: true, reason: 'Room busy. Wait a moment.' });
            return;
        }
        seat.seq = msg.seq;
        room.queue.push({ seat, order: msg.order, seq: msg.seq });
    }
    disconnect(peer, now = Date.now(), leave = false) {
        const { room, seat } = peer;
        if (!room || seat.peer !== peer) return;
        peer.room = null;
        seat.peer = null;
        seat.away = now;
        if (leave) seat.grace = 0;
        if (['live', 'paused'].includes(room.phase)) {
            room.phase = 'paused';
            room.game.paused = true;
            if (leave) return finish(room, 2 - room.players.indexOf(seat), 'Opponent left', now);
        } else if (room.phase === 'countdown') {
            room.phase = 'lobby';
            for (const s of room.players) s.ready = false;
        }
        if (leave && room.phase === 'lobby') return this.close(room);
        broadcast(room, now);
    }
    close(room) {
        this.rooms.delete(room.code);
        for (const s of room.players)
            if (s.peer) {
                s.peer.room = null;
                send(s.peer, { type: 'closed' });
            }
    }
    tick(now = Date.now()) {
        for (const room of this.rooms.values()) {
            if (now >= room.expires) {
                if (room.game && room.phase !== 'result') finish(room, null, 'Time limit · draw', now);
                else this.close(room);
                continue;
            }
            const expired = room.players.find((s) => !s.peer && now - s.away >= s.grace);
            if (expired && room.phase !== 'result') {
                if (room.phase === 'paused')
                    finish(
                        room,
                        room.players.every((v) => !v.peer) ? null : 2 - room.players.indexOf(expired),
                        'Rejoin time expired',
                        now
                    );
                else this.close(room);
                continue;
            }
            if (room.phase === 'countdown' && now >= room.start) start(room, now);
            if (room.phase === 'live') {
                const g = room.game;
                for (const { seat, order, seq } of room.queue.splice(0)) {
                    const id = room.players.indexOf(seat) + 1;
                    const valid =
                        order &&
                        actions.has(order.action) &&
                        (['upgradeAll', 'surrender'].includes(order.action) || point(order.at)) &&
                        (order.action !== 'target' || point(order.value));
                    const ok = !!valid && applyOrder(g, id, order) !== false;
                    send(seat.peer, { type: 'ack', seq, ok, step: g.stepIndex });
                    if (ok && order.action === 'surrender') {
                        finish(room, 3 - id, 'Surrender', now);
                        break;
                    }
                }
                if (room.phase !== 'live') continue;
                g.update(now);
                if (g.ended) {
                    finish(
                        room,
                        g.winner,
                        g.draw
                            ? 'Draw'
                            : g.ferry && g._govCount.every(Boolean)
                              ? g.ferry.overtime
                                  ? 'Channel held for 10 seconds'
                                  : 'Crossings won'
                              : g.victoryConfig.mode === 'blitz' &&
                                  g.players.some((p) => p.stats.structuresDestroyed >= 15)
                                ? '15 destroyed'
                                : 'Government lost',
                        now
                    );
                    continue;
                }
            }
            if (now >= room.next) broadcast(room, now);
        }
    }
}
