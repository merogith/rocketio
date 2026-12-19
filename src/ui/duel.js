import { preview } from './tactics.js';
import { crossingText } from '../core/ferry.js';
import { unitLevel } from '../core/unitLevel.js';
import { openGuide, unitName, notes, placement } from './fieldGuide.js';
import { Game } from '../core/game.js';
import { HexGrid, Camera } from '../core/hexGrid.js';
import { unitMark } from '../render/marks.js';
import { Renderer } from '../render/renderer.js';
import { DUEL_MAPS, PROTOCOL } from '../data/duels.js';
import { UNIT_STATS, GAME_CONFIG } from '../core/constants.js';
import { FACTIONS } from '../data/factions.js';
import { FACTION_UNIT_STATS } from '../data/factionUnits.js';
import { Input } from './input.js';

export function initDuel() {
    const el = (id) => document.getElementById(id);
    const canvas = el('duel-board'),
        info = el('duel-info'),
        panel = el('duel-panel'),
        code = el('invite');
    const key = 'rocketio.room.v1';
    let state = null,
        ws,
        session,
        seq = 0,
        game,
        camera,
        renderer,
        round,
        build = null,
        drag = null,
        feedback = '',
        retry,
        deadline,
        confirming = false;
    const point = (t) => ({ q: t.q, r: t.r });
    const visible = (id, on) => el(id).classList.toggle('hidden', !on);
    const store = () => {
        try {
            if (session) sessionStorage.setItem(key, JSON.stringify(session));
            else sessionStorage.removeItem(key);
        } catch {
            /* A live seat still works. */
        }
    };
    const send = (msg) => {
        if (ws?.readyState !== 1) return false;
        ws.send(JSON.stringify({ version: PROTOCOL, round: state?.round, ...msg }));
        return true;
    };
    function reset() {
        clearTimeout(retry);
        deadline = 0;
        session = null;
        store();
        if (ws) {
            ws.onclose = null;
            ws.onmessage = null;
            ws.close();
        }
        ws = state = game = round = renderer = build = null;
        confirming = false;
        seq = 0;
        feedback = '';
        visible('duel', false);
        visible('homepage', true);
    }
    function error(text) {
        el('duel-error').textContent = text;
        visible('room-setup', true);
    }
    function connect(type) {
        if (ws && ws.readyState < 2) return;
        if (location.protocol === 'file:')
            return error('Private matches need the room server. Open the game from the server to host or join.');
        const profile = {
            name: el('player-name').value,
            factionId: Number(el('faction-select').value),
            leaderIdx: Number(el('leader-select').value),
        };
        if (type === 'join' && !code.value.trim()) return error('Enter the invite code first.');
        const url = new URL('/room', location.href);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(url);
        const socket = ws;
        socket.onopen = () =>
            send(
                type === 'resume'
                    ? { type, ...session }
                    : { type, ...profile, map: el('duel-map').value, code: code.value.trim().toUpperCase() }
            );
        socket.onmessage = (event) => {
            if (ws !== socket) return;
            const m = JSON.parse(event.data);
            if (m.type === 'session') {
                session = { code: m.code, token: m.token };
                store();
                visible('duel', true);
                visible('homepage', false);
                el('duel-error').textContent = '';
            } else if (m.type === 'closed') {
                reset();
                error('Room closed. Create or join another room.');
            } else if (m.type === 'error') {
                if (!state || (type === 'resume' && !state?.connected)) {
                    reset();
                    error(m.reason);
                } else {
                    feedback = m.reason;
                    if (state.phase !== 'live') el('duel-rule').textContent = feedback;
                    seq = state.seq;
                    send({ type: 'sync' });
                }
            } else if (m.type === 'ack') {
                if (!m.ok) {
                    feedback = m.reason || 'Order unavailable. Check your territory, vision and gold.';
                    if (m.resync) seq = m.seq;
                } else feedback = 'Order accepted · ' + m.seq;
                el('duel-feedback').textContent = feedback;
            } else if (m.type === 'state') {
                clearTimeout(retry);
                deadline = 0;
                if (m.round !== round || m.room !== state?.room) {
                    seq = 0;
                    round = m.round;
                    game = null;
                    renderer = null;
                    build = null;
                    confirming = false;
                    feedback = '';
                }
                if (m.full) seq = m.seq;
                seq = Math.max(seq, m.seq);
                state = m;
                state.connected = true;
                render();
            }
        };
        socket.onclose = () => {
            if (ws !== socket) return;
            if (!session)
                return error(
                    'Room server unavailable. Open the game from a running room server. Solo play stays available.'
                );
            if (state) state.connected = false;
            if (!deadline) deadline = Date.now() + 30000;
            visible('duel', true);
            visible('homepage', false);
            panel.classList.remove('hidden');
            el('duel-heading').textContent = 'Reconnecting…';
            el('duel-players').textContent = 'Waiting for the room server. Your seat is reserved for up to 30 seconds.';
            visible('duel-ready', false);
            visible('duel-hud', false);
            if (Date.now() > deadline) {
                reset();
                error('Unable to restore the room. No local result was awarded.');
                return;
            }
            retry = setTimeout(() => connect('resume'), 900);
        };
    }
    function order(action, tile, value) {
        if (!state?.connected || state.phase !== 'live') return;
        if (send({ type: 'order', seq: seq + 1, order: { action, at: tile ? point(tile) : undefined, value } })) {
            seq++;
            feedback = 'Pending · ' + seq;
            el('duel-feedback').textContent = feedback;
        }
    }
    function selectBuild(id) {
        build = build === id ? null : id;
        renderer.buildGhostType = build;
        for (const b of el('duel-cards').children) b.classList.toggle('selected', b.dataset.unit === build);
        game.selectedTile = null;
        details();
        paint();
    }
    function initialize() {
        const spec = DUEL_MAPS[state.map];
        const grid = new HexGrid(spec.radius, 30, spec.style || state.map, 2, spec.seed);
        game = new Game(grid);
        game.humanId = state.seat;
        game.players = state.players.map((profile, i) => ({
            ...profile,
            id: i + 1,
            fogVisible: new Set(),
            fogExplored: new Set(),
            memory: new Map(),
        }));
        game.diplomacyEnabled = false;
        camera = new Camera();
        camera.scale = 0.62;
        center();
        renderer = new Renderer(canvas, grid, camera);
        Object.assign(renderer.settings, Input.visualSettings());
        renderer.settings.screenShake = false;

        const cards = el('duel-cards');
        cards.replaceChildren();
        const f = FACTIONS[game.players[state.seat - 1].factionId];
        for (const [id, def] of Object.entries(UNIT_STATS)) {
            const national = FACTION_UNIT_STATS[id];
            if (national && national.factionCode !== f.code) continue;
            const b = document.createElement('button');
            b.dataset.unit = id;
            b.className = 'option-btn';
            b.textContent = (id === 'SU' ? f.specialName : def.name) + ' · $' + def.levels[0].cost;
            const desc = notes(id, game.players[state.seat - 1].factionId);
            b.title = `${desc.why} ${placement(id)}. ${desc.where} Level 3 · ${desc.third}`;
            b.insertAdjacentHTML('afterbegin', unitMark(id));
            b.onclick = () => selectBuild(id);
            cards.append(b);
        }
        resize();
    }
    function center() {
        const home = state.map === 'ferry_run' ? { q: 0, r: 0 } : game.grid.starts[state.seat - 1],
            p = game.grid.hexToPixel(home.q, home.r);
        camera.x = -p.x;
        camera.y = -p.y;
    }
    function receiveBoard() {
        if (!game) initialize();
        const p = game.players[state.seat - 1];
        game.gameTime = state.time;
        game.ferry = state.publicGoal?.ferry || null;
        const totals = state.publicGoal?.scores;
        el('duel-goal').textContent = game.ferry
            ? crossingText(game.ferry, state.seat)
            : state.map === 'short_blitz'
              ? 'Blitz · ' + totals[state.seat - 1] + '–' + totals[2 - state.seat] + ' / 15'
              : 'Destroy the last rival Government';
        Object.assign(p, state.self);
        if (state.full) {
            p.fogVisible.clear();
            p.memory = new Map(state.remembered || []);
            p.fogExplored = new Set(p.memory.keys());
            for (const t of game.grid.tiles.values()) {
                t.owner = null;
                t.structure = null;
                t.contested = false;
            }
        }
        for (const row of state.tiles) {
            const [
                q,
                r,
                owner,
                contested,
                type,
                level,
                hp,
                maxHp,
                charge,
                target,
                refund,
                cooldown,
                start,
                range,
                supplied,
                fire,
                linked,
            ] = row;
            const t = game.grid.getTile(q, r),
                k = q + ',' + r;
            if (row.length === 2) {
                p.fogVisible.delete(k);
                t.owner = null;
                t.structure = null;
                t.contested = false;
                continue;
            }
            p.fogVisible.add(k);
            p.fogExplored.add(k);
            p.memory.set(k, { owner, contested, type, level, hp, maxHp });
            Object.assign(t, {
                owner,
                contested,
                hp,
                maxHp,
                refund,
                supplied,
                buildCooldownUntil: cooldown,
                buildCooldownStart: start,
            });
            const stats = unitLevel(type, level, game.players[owner - 1]?.factionId);
            t.structure = type
                ? { type, level, stats: range ? { ...stats, range } : stats, charge, target, fire, link: linked }
                : null;
        }
        game._markStructuresDirty();
        game._ensureIndex();
        game.recomputeSupply();
        details();
        paint();
    }
    function details() {
        const t = game.selectedTile,
            s = t?.structure;
        visible('duel-actions', !!s && t.owner === state.seat);
        info.textContent = build
            ? 'Place ' +
              unitName(build, game.players[state.seat - 1].factionId) +
              ' · ' +
              (preview(game, renderer.hoverTile, build) || 'Right-click to cancel')
            : s
              ? `${unitName(s.type, game.players[t.owner - 1]?.factionId ?? 0)} · L${s.level + 1} · ${t.hp}/${t.maxHp} HP${t.contested ? ' · contested' : t.supplied === false ? ' · outside supply' : ''}`
              : 'Drag to pan · Wheel to zoom · Select a unit to inspect';
        if (!build && s?.fire) info.textContent += ' · ' + s.fire;
        if (s && t.owner === state.seat) {
            const next = UNIT_STATS[s.type].levels[s.level + 1];
            el('duel-upgrade').disabled = !next;
            el('duel-upgrade').textContent = next
                ? 'Upgrade $' + Math.floor(next.cost * GAME_CONFIG.UPGRADE_COST_MULT)
                : 'Max level';
            el('duel-sell').textContent = 'Sell +$' + t.refund;
            visible('duel-rush', t.buildCooldownUntil > game.gameTime);
            visible('duel-clear', !!s.target);
            if (s.stats.damage) info.textContent += ' · Right-click a visible rival to assign';
        }
    }
    function render() {
        const live = state.phase === 'live';
        const result = state.phase === 'result';
        const p = state.players[state.seat - 1];
        const seconds = Math.ceil(state.remaining / 1000);
        panel.toggleAttribute('data-loss', result && state.winner !== state.seat);
        visible('duel-panel', !live);
        visible('duel-hud', live);
        visible('duel-board', !!state.self);
        el('duel-heading').textContent = result
            ? state.winner === null
                ? 'Draw'
                : state.winner === state.seat
                  ? 'Victory'
                  : 'Defeat'
            : state.phase === 'paused'
              ? 'Rejoin window · ' + seconds + 's'
              : state.phase === 'countdown'
                ? 'Starting in ' + seconds
                : 'Private match';
        el('duel-players').textContent = state.players
            .map(
                (v, i) =>
                    `${i + 1} · ${v.name} (${v.wins} ${v.wins === 1 ? 'win' : 'wins'}) · ${FACTIONS[v.factionId].code} · ${!v.connected ? 'offline' : v.ready ? 'ready' : 'waiting'}`
            )
            .join('   /   ');
        el('duel-rule').textContent = [
            state.reason,
            result && state.round % 2 === 0
                ? 'Two-game score ' + p.wins + '–' + state.players[2 - state.seat].wins
                : 'Game ' + (state.round % 2 ? 1 : 2) + ' of 2',
            DUEL_MAPS[state.map].name,
            state.map === 'ferry_run'
                ? 'Supply piers with Ports · most time each minute wins · first to two or defeat the Government'
                : state.map === 'short_blitz'
                  ? 'First to destroy 15 structures · 1×'
                  : 'Regime Change · 1× · 60 minute limit',
        ]
            .filter(Boolean)
            .join(' · ');
        el('invite-label').textContent = state.room;
        visible('invite-row', state.phase === 'lobby');
        visible('duel-ready', state.phase === 'lobby' || result);
        el('duel-ready').textContent = p.ready
            ? 'Waiting for opponent'
            : result
              ? state.round % 2
                  ? 'Rematch · switch sides'
                  : 'Play a new pair'
              : 'Ready';
        el('duel-ready').disabled = p.ready;
        if (state.self) {
            receiveBoard();
            const t = Math.floor(state.time / 1000);
            el('duel-economy').textContent =
                `Seat ${state.seat} · ${p.name} · $${state.self.gold} (+${state.self.goldRate.toFixed(1)}/s) · Stock ${state.self.missiles} · ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
            el('duel-feedback').textContent = feedback;
        }
    }
    function paint() {
        if (!renderer || !state?.self) return;
        renderer.render(game);
        const ctx = renderer.ctx;
        let remaining = renderer.budget.shots;
        for (const [x, y, owner] of state.effects) {
            if (!remaining) break;
            const pt = camera.worldToScreen(x, y, canvas.width, canvas.height);
            if (pt.x < 0 || pt.y < 0 || pt.x > canvas.width || pt.y > canvas.height) continue;
            remaining--;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
            ctx.fillStyle = owner === state.seat ? '#79f8ff' : '#ffb760';
            ctx.fill();
        }
    }
    function resize() {
        canvas.width = innerWidth;
        canvas.height = innerHeight;
        paint();
    }
    window.addEventListener('resize', () => {
        if (game) resize();
    });
    const tileAt = (e) => {
        const p = camera.screenToWorld(e.clientX, e.clientY, canvas.width, canvas.height),
            h = game.grid.pixelToHex(p.x, p.y);
        return game.grid.getTile(h.q, h.r);
    };
    canvas.onwheel = (e) => {
        e.preventDefault();
        camera.zoom(e.deltaY < 0 ? 1.12 : 0.89, e.clientX, e.clientY, canvas.width, canvas.height);
        paint();
    };
    canvas.onpointerdown = (e) => {
        if (e.button !== 0) return;
        const from = tileAt(e);
        drag = {
            x: e.clientX,
            y: e.clientY,
            moved: false,
            source: !build && from?.owner === state.seat && from.structure?.stats?.damage ? from : null,
        };
        canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = (e) => {
        if (drag && (drag.moved || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4)) {
            if (!drag.source) camera.pan(e.clientX - drag.x, e.clientY - drag.y);
            drag = { x: e.clientX, y: e.clientY, moved: true, source: drag.source };
        }
        renderer.hoverTile = tileAt(e);
        if (build) details();
        paint();
    };
    canvas.onpointerup = (e) => {
        if (!drag) return;
        const { moved, source } = drag;
        drag = null;
        const t = tileAt(e);
        if (moved && source && t?.structure && t.owner !== state.seat) order('target', source, point(t));
        if (moved || !t) return;
        if (build) order('build', t, build);
        else {
            game.selectedTile = t;
            details();
            paint();
        }
    };
    canvas.onpointercancel = () => (drag = null);
    canvas.oncontextmenu = (e) => {
        e.preventDefault();
        if (build) selectBuild(null);
        else if (game.selectedTile && tileAt(e)) order('target', game.selectedTile, point(tileAt(e)));
    };
    window.addEventListener('keydown', (e) => {
        if (state?.phase !== 'live' || !state.connected || e.repeat) return;
        const action = Input.getActionForCode(e.code);
        if (e.code === 'Escape') selectBuild(null);
        else if (action?.startsWith('build_') && UNIT_STATS[action.slice(6)]) {
            e.preventDefault();
            selectBuild(action.slice(6));
        } else if (action === 'upgrade' && game.selectedTile) {
            e.preventDefault();
            order('upgrade', game.selectedTile);
        }
    });
    el('duel-guide').onclick = () => {
        if (game) openGuide(game.players[state.seat - 1].factionId, build || 'SU', null, true);
    };
    el('create-duel').onclick = () => connect('create');
    el('join-duel').onclick = () => connect('join');
    el('duel-ready').onclick = () => send({ type: 'ready' });
    el('duel-exit').onclick = () => {
        send({ type: 'leave' });
        reset();
    };
    el('duel-surrender').onclick = () => {
        if (confirming) {
            sendSurrender();
            return;
        }
        confirming = true;
        el('duel-surrender').textContent = 'Confirm surrender';
        setTimeout(() => {
            confirming = false;
            el('duel-surrender').textContent = 'Surrender';
        }, 3000);
    };
    function sendSurrender() {
        confirming = false;
        order('surrender');
    }
    el('duel-center').onclick = () => {
        center();
        paint();
    };
    for (const [suffix, action] of Object.entries({
        sell: 'demolish',
        upgrade: 'upgrade',
        rush: 'rush',
        clear: 'clear',
    }))
        el('duel-' + suffix).onclick = () => order(action, game.selectedTile);
    try {
        session = JSON.parse(sessionStorage.getItem(key));
    } catch {
        /* start without a reserved seat */
    }
    if (session?.token) connect('resume');
}
