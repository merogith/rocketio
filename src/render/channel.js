import { Hex } from '../core/hexGrid.js';
export function drawChannel(view, g) {
    const { ctx: c, camera, grid, _cw: w, _ch: h, time } = view,
        me = g.humanId;
    const at = (t) => {
        const p = grid.hexToPixel(t.q, t.r);
        return camera.worldToScreen(p.x, p.y, w, h);
    };
    const size = grid.hexSize * camera.scale;
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    const label = (x, y, text, ink = '#fff2ca') => {
        c.font = '700 13px Rajdhani,sans-serif';
        const length = c.measureText(text).width + 14;
        c.fillStyle = '#061d2af2';
        c.fillRect(x - length / 2, y - 10, length, 20);
        c.fillStyle = ink;
        c.fillText(text, x, y + 0.5);
    };
    const line = (a, b, color, width = 1) => {
        c.strokeStyle = color;
        c.lineWidth = width;
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
    };
    const f = g.ferry;
    if (f) {
        const [north, south, mid] = f.piers.map(at);
        c.setLineDash([2, 6]);
        line(north, south, '#fbd991b0', 2);
        c.setLineDash([]);
        if (!f.overtime) {
            // Ferry 6 runs towards the scoring pier. Motion has no effect on the clock.
            const y =
                mid.y +
                (south.y - north.y) *
                    ((view.reducedMotion ? 0.5 : (time % 60000) / 60000) - 0.5) *
                    (f.round % 2 ? 1 : -1);
            const x = mid.x + 15;
            c.fillStyle = '#081f31';
            c.beginPath();
            c.moveTo(x - 9, y - 7);
            c.lineTo(x + 9, y - 7);
            c.lineTo(x + 7, y + 6);
            c.lineTo(x, y + 11);
            c.lineTo(x - 7, y + 6);
            c.closePath();
            c.fill();
            c.strokeStyle = '#ffdd91';
            c.lineWidth = 1.5;
            c.stroke();
            c.fillStyle = '#ffdd91';
            c.fillRect(x - 4, y - 4, 8, 7);
        }
        for (const i of f.overtime ? [2] : [0, 1]) {
            const lamp = f.piers[i],
                { x, y } = at(lamp),
                owner = f.owners[i],
                color = !owner ? '#ffcd79' : owner === me ? '#6cffe2' : '#ff8469';
            const selected = view.buildGhostType === 'PT' && view.hoverTile && Hex.distance(view.hoverTile, lamp) <= 4;
            const progress = f.overtime ? Math.max(...f.control) / 10 : 1 - f.left / 60;
            c.save();
            c.translate(x, y);
            c.fillStyle = '#072130';
            c.strokeStyle = color;
            c.lineWidth = selected ? 4 : 1.5;
            c.beginPath();
            c.arc(0, 0, 17, 0, Math.PI * 2);
            c.fill();
            c.stroke();
            c.beginPath();
            c.arc(0, 0, 21, -Math.PI / 2, Math.PI * 2 * progress - Math.PI / 2);
            c.lineWidth = 3;
            c.stroke();
            c.fillStyle = color;
            c.fillRect(-9, 8, 18, 2);
            c.fillRect(-3, -4, 6, 12);
            c.fillRect(-5, -5, 10, 2);
            c.shadowBlur = 8 + Math.sin(time / 460) * 3;
            c.shadowColor = color;
            c.fillRect(-3, -11, 6, 5);
            c.restore();
            label(
                x,
                y + (i === 0 && h < 660 ? 35 : -35),
                lamp.name.toUpperCase() + '  ' + (!owner ? '○ OPEN' : owner === me ? '✓ OURS' : '× RIVAL'),
                color
            );
        }
    }
    if (view.suggested && !view.suggested.structure) {
        const { x, y } = at(view.suggested);
        c.setLineDash([5, 3]);
        c.strokeStyle = '#ffe2a1';
        c.lineWidth = 3;
        view.hexPath(x, y, size + 3 + Math.sin(time / 280) * 2);
        c.stroke();
        c.setLineDash([]);
        label(x, y + size + 17, 'Suggested site');
    }
    const ghost = view.hoverTile,
        k = view.buildGhostType;
    if (ghost && k === 'PT' && g.buildPreview(ghost, k, me).ok) {
        for (const t of grid.getTilesInRadius(ghost, 4)) {
            if (
                t.lamp ||
                t.buildable ||
                !g.isVisibleTo(t, me) ||
                t.structure ||
                t.contested ||
                (t.owner && t.owner !== me)
            )
                continue;
            const { x, y } = at(t);
            c.fillStyle = '#85f8e388';
            c.fillRect(x - 2, y - 2, 4, 4);
        }
    }
    const focus = g.selectedTile;
    if (focus?.owner === me && focus.structure?.stats?.damage && !focus.structure.target) {
        const target = g.autoTarget(focus, g.displayRange(focus));
        if (target) {
            c.setLineDash([2, 5]);
            line(at(focus), at(target), '#ffdf9c', 2);
            c.setLineDash([]);
        }
    }
    for (const t of g._structureTiles) {
        if (t.owner !== me || !t.structure) continue;
        const s = t.structure,
            { x, y } = at(t);
        if (x < 0 || y < 0 || x > w || y > h) continue;
        if (s.charge != null && (s.stats.chargeCap || s.stats.lifetimeShots) && size >= 10) {
            const cap = s.stats.lifetimeShots || g.chargeCapacity(t),
                step = Math.min(5, (size * 1.6) / cap);
            for (let i = 0; i < cap; i++) {
                c.fillStyle = i < s.charge ? '#c2fff1' : s.charge ? '#183d49' : '#ff965e';
                c.fillRect(x + (i - cap / 2) * step, y + size * 0.66, step - 1, 3);
            }
            if (!s.charge)
                line({ x: x - 5, y: y + size * 0.65 - 2 }, { x: x + 5, y: y + size * 0.65 + 4 }, '#ff7347', 2);
        }
        if (size >= 14 && (s.level === 2 || s.type === 'SU') && g.formationActive(t)) {
            c.save();
            c.translate(x + size * 0.64, y - size * 0.34);
            c.rotate(Math.PI / 4);
            c.fillStyle = '#80ffcf';
            c.fillRect(-3, -3, 6, 6);
            c.restore();
        }
        if (s.type === 'PT' && size > 22) {
            c.fillStyle = '#ffcb73';
            for (const n of [-1, 1]) {
                c.fillRect(x + n * size * 0.61, y - 5, 2, 11);
                c.fillRect(x + n * size * 0.61 - 2, y - 7, 6, 2);
            }
        }
        if (s.type === 'ICBM' && t.buildCooldownUntil > g.gameTime)
            label(x, y + size + 9, 'Arming ' + Math.ceil((t.buildCooldownUntil - g.gameTime) / 1000) + 's');
    }
    let flashes = view.budget.particles ? (view.budget.light ? 3 : 10) : 0;
    for (const ev of g.events) {
        if (ev.kind === 'elite' && g.gameTime - ev.t < 1300) {
            const { x, y } = at(ev);
            label(x, y - 27, 'LEVEL 3', '#70ffca');
        }
        if (!flashes || ev.kind !== 'block') continue;
        const age = (g.gameTime - ev.t) / 440;
        if (age >= 1) continue;
        const p = camera.worldToScreen(ev.x, ev.y, w, h);
        if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue;
        flashes--;
        c.globalAlpha = 1 - age;
        line(at(ev), p, ev.empty ? '#ffcb71' : '#91f7ef', 1.8);
        for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3;
            const point = (n) => ({ x: p.x + Math.cos(a) * n, y: p.y + Math.sin(a) * n });
            line(point(2), point(view.reducedMotion ? 9 : 8 + age * 10), '#fff', 2);
        }
        c.globalAlpha = 1;
    }
    let labels = view.budget.minimal ? 0 : view.budget.light ? 4 : 10;
    for (const { shot, count, drawn } of view.groups?.values() || []) {
        if (!labels) break;
        if (!drawn || count < 4) continue;
        labels--;
        const { x, y } = camera.worldToScreen(shot.x, shot.y, w, h);
        label(x + 12, y - 11, '×' + count);
    }
    c.restore();
}
