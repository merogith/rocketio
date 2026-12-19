import { GAME_CONFIG, PROJECTILE_VISUAL_PRESETS } from '../core/constants.js';

// Only display decisions belong here. Never use frame timing to advance combat.
export function effectBudget(settings, reduced, busy) {
    const minimal = settings.effects === 'minimal' || reduced;
    const light = minimal || (settings.effects !== 'full' && busy);
    const density = settings.projectileVisual;
    const preset = Object.hasOwn(PROJECTILE_VISUAL_PRESETS, density)
        ? PROJECTILE_VISUAL_PRESETS[density]
        : PROJECTILE_VISUAL_PRESETS.medium;
    const compact = light && density === 'medium';
    return {
        minimal,
        light,
        idle: !light && settings.idleAnimations !== false,
        trails: !light && settings.projectileTrails !== false,
        particles:
            minimal || settings.combatParticles === false
                ? 0
                : light
                  ? 32
                  : settings.effects === 'full'
                    ? GAME_CONFIG.MAX_PARTICLES
                    : 120,
        shots: compact ? (minimal ? 16 : 24) : (preset?.global ?? Infinity),
        perGroup: compact ? 1 : (preset?.perTargetType ?? Infinity),
        warnings: minimal ? 0 : light ? 8 : 18,
    };
}

// Keep the leading visible shot for each owner, destination and type. Distribute
// the remaining slots in rounds, so one large volley cannot fill the whole view.
export function selectShots(view, game) {
    const { shots, perGroup } = view.budget;
    const visible = [],
        groups = new Map();
    view.groups = groups;
    if (!shots) return visible;
    const { camera, grid, _cw: w, _ch: h } = view;
    const margin = 16 * Math.max(1, camera.scale);
    for (const p of game.projectiles) {
        const { x, y } = camera.worldToScreen(p.x, p.y, w, h);
        if (x < -margin || x > w + margin || y < -margin || y > h + margin) continue;
        if (p.owner !== game.humanId && game.isVisibleTo && !game.isVisibleTo(grid.pixelToHex(p.x, p.y), game.humanId))
            continue;
        if (shots === Infinity) {
            visible.push(p);
            continue;
        }
        const key = p.owner + ',' + p.targetQR.q + ',' + p.targetQR.r + ',' + p.type;
        let group = groups.get(key);
        const d = (p.targetX - p.x) ** 2 + (p.targetY - p.y) ** 2;
        if (!group) {
            group = { shot: p, d, count: 1, extra: [] };
            groups.set(key, group);
        } else {
            group.count++;
            let extra = p;
            if (d < group.d) {
                extra = group.shot;
                group.shot = p;
                group.d = d;
            }
            if (group.extra.length < perGroup - 1) group.extra.push(extra);
        }
    }
    if (shots === Infinity) return visible;
    for (const group of groups.values()) {
        if (visible.length === shots) break;
        visible.push(group.shot);
        group.drawn = true;
    }
    for (let i = 0; i < perGroup - 1 && visible.length < shots; i++) {
        for (const group of groups.values()) {
            if (visible.length === shots) break;
            if (group.extra[i]) visible.push(group.extra[i]);
        }
    }
    return visible;
}
