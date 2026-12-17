import { COLORS, UNIT_STATS, PROJECTILE_VISUAL_PRESETS } from '../core/constants.js';
import { getSpecialUnitIcon } from '../data/factions.js';
import { FACTION_UNIT_STATS } from '../data/factionUnits.js';

// Pointy-top hex corners and outward neighbors, clockwise from the right edge.
const edges = [
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
    [1, -1],
];
const corners = edges.map((_, i) => [Math.cos(((i - 0.5) * Math.PI) / 3), Math.sin(((i - 0.5) * Math.PI) / 3)]);
const TARGETABLE_TYPES = new Set(['RL', 'B', 'D', 'SU', 'M', 'AB', 'DDG', 'SSG']);
for (const [tid, def] of Object.entries(FACTION_UNIT_STATS)) {
    if (def.category === 'off' || def.category === 'gnd' || def.category === 'nav') TARGETABLE_TYPES.add(tid);
}

export class Renderer {
    constructor(canvas, grid, camera) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.grid = grid;
        this.camera = camera;
        this.hoverTile = null;
        this.buildGhostType = null;
        this.buildGhostLevel = 0;
        this.motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
        this.radarAngle = 0;
        this.time = 0;
        this.settings = { screenShake: true, threatRings: true, hoverRange: true, projectileVisual: 'medium' };
        this.multiSelected = [];
    }

    render(gameState) {
        const { ctx, canvas } = this;
        this.reducedMotion = !!this.motion?.matches;
        this.time = this.reducedMotion ? 0 : (gameState.gameTime ?? 0);

        this._cw = canvas.clientWidth || canvas.width;
        this._ch = canvas.clientHeight || canvas.height;

        this._computeVisibleTiles();

        const shake = (!this.reducedMotion && this.settings.screenShake && gameState.screenShake) || 0;
        const sx = shake ? (Math.random() - 0.5) * shake : 0;
        const sy = shake ? (Math.random() - 0.5) * shake : 0;
        ctx.save();
        ctx.translate(sx, sy);

        ctx.clearRect(-10, -10, this._cw + 20, this._ch + 20);
        this.drawGridBackdrop();
        this.drawTiles(gameState);
        this.drawRangeRing(gameState);
        this.drawBuildGhost(gameState);
        this.drawAllTargetLines(gameState);
        this.drawProjectiles(gameState);
        if (!this.reducedMotion) this.drawParticles(gameState);
        this.drawSelection(gameState);
        this.drawTargetDragPreview(gameState);
        this.drawHitCallouts(gameState);
        this.drawCampaignBuildTutorialRing(gameState);
        if (gameState.campaign?.objective) this.drawObjectives(gameState);
        if (this.settings.threatRings) this.drawThreatIndicators(gameState);

        ctx.restore();
        this.radarAngle = (this.radarAngle + 0.015) % (Math.PI * 2);
    }

    _computeVisibleTiles() {
        const { canvas, camera, grid } = this;
        const buffer = grid.hexSize * 2 * camera.scale;
        const w = canvas.clientWidth || canvas.width;
        const h = canvas.clientHeight || canvas.height;
        const list = this._visibleTiles || (this._visibleTiles = []);
        list.length = 0;
        for (const tile of grid.tiles.values()) {
            const pos = grid.hexToPixel(tile.q, tile.r);
            const sp = camera.worldToScreen(pos.x, pos.y, w, h);
            if (sp.x < -buffer || sp.x > w + buffer || sp.y < -buffer || sp.y > h + buffer) continue;
            list.push({ tile, sx: sp.x, sy: sp.y });
        }
    }

    drawGridBackdrop() {
        const { ctx } = this;
        const W = this._cw,
            H = this._ch;
        const grad = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.9);
        grad.addColorStop(0, '#0e1520');
        grad.addColorStop(1, '#05070c');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        ctx.save();
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.04)';
        ctx.lineWidth = 1;
        const step = 40;
        for (let x = 0; x < W; x += step) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, H);
            ctx.stroke();
        }
        for (let y = 0; y < H; y += step) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
            ctx.stroke();
        }
        ctx.restore();
    }

    // ------------------------------------------------------------------ TILES
    drawTiles(gameState) {
        const { grid, camera } = this;
        const humanId = gameState.humanId;
        const human = gameState.players[humanId - 1];
        const size = grid.hexSize * camera.scale;

        for (const v of this._visibleTiles) {
            const tile = v.tile;
            const key = `${tile.q},${tile.r}`;
            const visible = human?.fogVisible.has(key);
            const explored = human?.fogExplored.has(key);

            this.drawHex(v.sx, v.sy, size, tile, { visible, explored, human }, gameState);
        }
    }

    drawHex(x, y, size, tile, fog, gameState) {
        const { ctx } = this;

        // ---- WATER ----
        if (!tile.buildable) {
            this.hexPath(x, y, size);
            const depth = tile.waterDepth || 0;
            const df = Math.min(1, depth / 6);
            ctx.fillStyle = `rgb(${Math.round(10 - df * 4)}, ${Math.round(22 + (1 - df) * 16)}, ${Math.round(40 + (1 - df) * 25)})`;
            ctx.globalAlpha = 0.75;
            ctx.fill();
            ctx.globalAlpha = 1;

            if (depth <= 2) {
                this.hexPath(x, y, size);
                ctx.fillStyle = `rgba(35, 85, 140, ${(0.25 - depth * 0.08).toFixed(2)})`;
                ctx.fill();
            }

            if (depth <= 2 && size > 12) {
                ctx.fillStyle = 'rgba(165,213,255,0.28)';
                ctx.fillRect(x - size * 0.36, y - size * 0.2, 1.5, 1.5);
                ctx.fillRect(x + size * 0.23, y + size * 0.33, 1.5, 1.5);
            }
            ctx.strokeStyle = COLORS.WATER_BORDER;
            ctx.lineWidth = 0.5;
            this.hexPath(x, y, size);
            ctx.stroke();

            const wave = Math.sin(this.time * 0.001 + tile.q * 0.5 + tile.r * 0.3) * 0.08 + 0.05;
            this.hexPath(x, y, size);
            ctx.fillStyle = `rgba(30, 100, 180, ${wave.toFixed(3)})`;
            ctx.fill();

            let waterStructure = tile.structure;
            let waterHp = tile.hp,
                waterMax = tile.maxHp;
            if (fog.explored) {
                let ro = tile.owner,
                    rc = tile.contested;
                if (!fog.visible && fog.human) {
                    const mem = fog.human.memory.get(`${tile.q},${tile.r}`);
                    if (mem) {
                        ro = mem.owner;
                        rc = mem.contested;
                        waterStructure = mem.type ? { type: mem.type, level: mem.level, stats: {} } : null;
                        waterHp = mem.hp;
                        waterMax = mem.maxHp;
                    } else {
                        waterStructure = null;
                    }
                }
                const ownerColor = rc ? COLORS.CONTESTED : ro ? COLORS[`PLAYER${ro}`] || null : null;
                if (ownerColor) {
                    this.hexPath(x, y, size);
                    ctx.fillStyle = ownerColor;
                    ctx.globalAlpha = ro ? (fog.visible ? 0.38 : 0.2) : 0.2;
                    ctx.fill();
                }
            } else {
                waterStructure = null;
            }
            ctx.globalAlpha = 1;
            if (waterStructure) {
                this.drawStructure(x, y, size, tile, waterStructure, waterHp, waterMax, fog.visible, gameState);
            }
            return;
        }

        // ---- UNDISCOVERED ----
        if (!fog.explored) {
            this.hexPath(x, y, size);
            ctx.fillStyle = COLORS.UNDISCOVERED;
            ctx.globalAlpha = 0.9;
            ctx.fill();
            ctx.globalAlpha = 1;
            const hash = Math.sin(tile.q * 127.1 + tile.r * 311.7) * 43758.5453;
            if (hash - Math.floor(hash) > 0.92) {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
                ctx.beginPath();
                ctx.arc(
                    x + (((hash * 3) % 2) - 1) * size * 0.3,
                    y + (((hash * 7) % 2) - 1) * size * 0.3,
                    1,
                    0,
                    Math.PI * 2
                );
                ctx.fill();
            }
            return;
        }

        // ---- MEMORY LAYER ----
        let renderOwner = tile.owner;
        let renderContested = tile.contested;
        let renderStructure = tile.structure;
        let renderHp = tile.hp,
            renderMax = tile.maxHp;

        if (!fog.visible && fog.human) {
            const mem = fog.human.memory.get(`${tile.q},${tile.r}`);
            if (mem) {
                renderOwner = mem.owner;
                renderContested = mem.contested;
                renderStructure = mem.type ? { type: mem.type, level: mem.level, stats: {} } : null;
                renderHp = mem.hp;
                renderMax = mem.maxHp;
            } else {
                renderOwner = null;
                renderContested = false;
                renderStructure = null;
            }
        }

        // ---- TERRAIN BASE ----
        const biome = tile.biome || 'plains';
        const biomeColor = COLORS.TERRAIN?.[biome] || '#263d22';
        this.hexPath(x, y, size);
        ctx.fillStyle = biomeColor;
        ctx.globalAlpha = fog.visible ? 0.4 : 0.22;
        ctx.fill();

        if (tile.elevation !== undefined) {
            const ev = (tile.elevation - 0.5) * 0.08;
            if (Math.abs(ev) > 0.005) {
                this.hexPath(x, y, size);
                ctx.fillStyle = ev > 0 ? `rgba(255,255,255,${ev.toFixed(3)})` : `rgba(0,0,0,${(-ev).toFixed(3)})`;
                ctx.fill();
            }
        }

        // ---- OWNER OVERLAY ----
        const ownerColor = renderContested ? COLORS.CONTESTED : renderOwner ? COLORS[`PLAYER${renderOwner}`] : null;

        if (ownerColor) {
            this.hexPath(x, y, size);
            ctx.fillStyle = ownerColor;
            ctx.globalAlpha = renderOwner ? (fog.visible ? 0.48 : 0.28) : fog.visible ? 0.4 : 0.22;
            ctx.fill();
        }

        // Contested shimmer
        if (renderContested) {
            ctx.save();
            this.hexPath(x, y, size);
            ctx.clip();
            const shimmer = Math.sin(this.time * 0.003 + tile.q + tile.r) * 0.1 + 0.2;
            ctx.globalAlpha = shimmer;
            ctx.strokeStyle = '#ffcc00';
            ctx.lineWidth = 2;
            const step = Math.max(4, size * 0.4);
            for (let i = -size * 2; i < size * 2; i += step) {
                ctx.beginPath();
                ctx.moveTo(x - size + i, y - size);
                ctx.lineTo(x - size + i + size * 2, y + size);
                ctx.stroke();
            }
            ctx.restore();
        }

        ctx.globalAlpha = 1.0;
        ctx.strokeStyle = renderContested
            ? '#ffcc00'
            : renderOwner
              ? 'rgba(207,249,255,0.22)'
              : 'rgba(255,255,255,0.05)';
        ctx.lineWidth = renderContested ? 1.8 : 0.65;
        this.hexPath(x, y, size);
        ctx.stroke();
        if (renderOwner && !renderContested) {
            // Draw only the perimeter brightly. Never consult a hidden rival's
            // live ownership to infer the shape of an unseen border.
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const q = tile.q + edges[i][0],
                    r = tile.r + edges[i][1],
                    key = q + ',' + r;
                const visible = !fog.human || fog.human.fogVisible.has(key);
                const adjacent = visible ? this.grid.getTile(q, r) : fog.human.memory.get(key);
                if (adjacent?.owner === renderOwner && !adjacent.contested) continue;
                const a = corners[i],
                    b = corners[(i + 1) % 6];
                ctx.moveTo(x + size * a[0], y + size * a[1]);
                ctx.lineTo(x + size * b[0], y + size * b[1]);
            }
            ctx.strokeStyle = fog.visible ? 'rgba(231,252,255,.92)' : 'rgba(197,218,234,.45)';
            ctx.lineWidth = 1.8;
            ctx.stroke();
        }

        // Ally tint: secondary inner ring when this tile belongs to a human ally
        if (
            fog.human &&
            renderOwner &&
            renderOwner !== fog.human.id &&
            !renderContested &&
            gameState.areAllied &&
            gameState.areAllied(renderOwner, fog.human.id)
        ) {
            ctx.save();
            ctx.strokeStyle = COLORS[`PLAYER${fog.human.id}`] || '#00e5ff';
            ctx.globalAlpha = fog.visible ? 0.55 : 0.3;
            ctx.lineWidth = 1.2;
            ctx.setLineDash([4, 3]);
            this.hexPath(x, y, size * 0.82);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
        }

        if (renderStructure)
            this.drawStructure(x, y, size, tile, renderStructure, renderHp, renderMax, fog.visible, gameState);

        // Handshake badge on ally capitals
        if (
            fog.visible &&
            fog.human &&
            renderOwner &&
            renderOwner !== fog.human.id &&
            renderStructure &&
            renderStructure.type === 'G' &&
            gameState.areAllied &&
            gameState.areAllied(renderOwner, fog.human.id)
        ) {
            ctx.save();
            ctx.font = `${size * 0.45}px Arial`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('\uD83E\uDD1D', x + size * 0.55, y - size * 0.55);
            ctx.restore();
        }

        // Fog overlay for explored-but-not-visible
        if (!fog.visible) {
            this.hexPath(x, y, size);
            ctx.fillStyle = COLORS.MEMORY_TINT;
            ctx.fill();
        }
    }

    hexPath(x, y, size) {
        const { ctx } = this;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const px = x + size * corners[i][0];
            const py = y + size * corners[i][1];
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
    }

    drawStructure(x, y, size, tile, structure, hp, maxHp, isVisible, gameState) {
        const { ctx } = this;

        // ----- Special: procedural bunker for Barracks -----
        if (structure.type === 'B') {
            this.drawBarracksBunker(x, y, size, tile, structure, isVisible, gameState);
        } else {
            const isNavy =
                ['DDG', 'AF', 'SSG', 'CV'].includes(structure.type) ||
                FACTION_UNIT_STATS[structure.type]?.category === 'nav';
            const isPort = structure.type === 'PT';

            // Contrast backdrop for naval icons (dark water) and Ports (coastal).
            // Ensures the emoji stands out and gives a strong owner cue even
            // when the platform-default emoji renders thin or low-contrast.
            if (isNavy || isPort) {
                const owner = COLORS[`PLAYER${tile.owner}`] || '#00e5ff';
                ctx.save();
                ctx.globalAlpha = isVisible ? 0.78 : 0.4;
                ctx.fillStyle = 'rgba(8, 14, 24, 0.78)';
                ctx.beginPath();
                ctx.arc(x, y, size * 0.55, 0, Math.PI * 2);
                ctx.fill();
                ctx.lineWidth = Math.max(1.2, size * 0.06);
                ctx.strokeStyle = owner;
                ctx.stroke();
                ctx.restore();
            }

            const iconPx = Math.max(10, size * 0.8);
            ctx.fillStyle = 'white';
            ctx.font = `${iconPx}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",Arial,sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            let icon = FACTION_UNIT_STATS[structure.type]?.icon || '❓';
            switch (structure.type) {
                case 'G':
                    icon = '🏛️';
                    break;
                case 'RL':
                    icon = '🚀';
                    break;
                case 'AAS':
                    icon = '🛡️';
                    break;
                case 'MF':
                    icon = '🏭';
                    break;
                case 'M':
                    icon = structure.level === 2 ? '🎖️' : '🔫';
                    break;
                case 'D':
                    icon = '🚁';
                    break;
                case 'SU': {
                    const fid = gameState?.players?.[tile.owner - 1]?.factionId ?? 0;
                    icon = getSpecialUnitIcon(fid);
                    break;
                }
                case 'AB':
                    icon = '✈️';
                    break;
                case 'PT':
                    icon = '⚓';
                    break;
                case 'DDG':
                    icon = '🚢';
                    break;
                case 'AF':
                    icon = '📡';
                    break;
                case 'SSG':
                    icon = '🫧';
                    break;
                case 'BUNK':
                    icon = '🧱';
                    break;
                case 'RC':
                    icon = '🛰️';
                    break;
                case 'TH':
                    icon = '💰';
                    break;
                case 'EW':
                    icon = '📶';
                    break;
                case 'CV':
                    icon = '🛩️';
                    break;
                case 'ICBM':
                    icon = '☢️';
                    break;
            }
            // Signature (SU): dashed ring under icon (distinct from Drone)
            if (structure.type === 'SU') {
                ctx.save();
                ctx.globalAlpha = isVisible ? 0.5 : 0.22;
                ctx.strokeStyle = COLORS[`PLAYER${tile.owner}`] || '#00c8e8';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([4, 3]);
                ctx.beginPath();
                ctx.arc(x, y, size * 0.95, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }
            ctx.globalAlpha = isVisible ? 1 : 0.55;
            ctx.fillText(icon, x, y);
            const national = FACTION_UNIT_STATS[structure.type];
            if (national) {
                // A role letter remains readable if the OS lacks the emoji glyph.
                const radius = Math.max(5, size * 0.32),
                    bx = x + size * 0.48,
                    by = y - size * 0.37;
                ctx.save();
                ctx.fillStyle = '#061322';
                ctx.strokeStyle = COLORS['PLAYER' + tile.owner] || '#acefff';
                ctx.beginPath();
                ctx.arc(bx, by, radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.lineWidth = 1;
                ctx.stroke();
                ctx.font = 'bold ' + Math.ceil(radius * 1.52) + 'px monospace';
                ctx.fillStyle = '#ffffff';
                ctx.fillText(national.category[0].toUpperCase(), bx, by);
                ctx.restore();
            }
            ctx.globalAlpha = 1;

            // Naval procedural marks: a tiny hull line under icon for DDG,
            // a periscope tick for SSG, a sweep arc badge for AF — guarantees
            // a recognizable silhouette even if the emoji font is missing.
            if (isNavy) {
                ctx.save();
                ctx.globalAlpha = isVisible ? 0.9 : 0.5;
                ctx.strokeStyle = '#e8f4ff';
                ctx.lineWidth = Math.max(1, size * 0.06);
                ctx.lineCap = 'round';
                if (structure.type !== 'SSG' && structure.type !== 'AF') {
                    ctx.beginPath();
                    ctx.moveTo(x - size * 0.42, y + size * 0.38);
                    ctx.quadraticCurveTo(x, y + size * 0.55, x + size * 0.42, y + size * 0.38);
                    ctx.stroke();
                } else if (structure.type === 'SSG') {
                    ctx.beginPath();
                    ctx.moveTo(x - size * 0.42, y + size * 0.3);
                    ctx.lineTo(x + size * 0.42, y + size * 0.3);
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.moveTo(x, y + size * 0.3);
                    ctx.lineTo(x, y + size * 0.05);
                    ctx.stroke();
                } else if (structure.type === 'AF') {
                    ctx.beginPath();
                    ctx.arc(x, y, size * 0.42, -Math.PI * 0.85, -Math.PI * 0.15);
                    ctx.stroke();
                }
                ctx.restore();
            }
        }

        // Level pips
        const lvl = (structure.level || 0) + 1;
        if (lvl > 1) {
            ctx.fillStyle = 'gold';
            for (let i = 0; i < lvl; i++) {
                ctx.beginPath();
                ctx.arc(x - size * 0.5 + i * 5, y - size * 0.55, 2, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        // HP bar
        if (isVisible && hp < maxHp && maxHp > 0) {
            const barW = size * 1.2;
            const barH = 3;
            ctx.fillStyle = 'rgba(255,0,0,0.85)';
            ctx.fillRect(x - barW / 2, y + size * 0.6, barW, barH);
            ctx.fillStyle = hp / maxHp > 0.5 ? '#2ecc71' : '#ffcc00';
            ctx.fillRect(x - barW / 2, y + size * 0.6, barW * (hp / maxHp), barH);
        }

        // Idle animations (only for visible tiles on screen)
        if (isVisible && gameState) {
            this.drawIdleAnim(x, y, size, tile, structure, gameState);
        }
    }

    // ------------------------------------------------------------------ BARRACKS BUNKER
    // Procedural "FOB" look: dark rounded footprint with hazard chevrons,
    // central turret that rotates to aim at current target. All canvas primitives.
    drawBarracksBunker(x, y, size, tile, structure, isVisible, gameState) {
        const { ctx, grid } = this;
        const owner = COLORS[`PLAYER${tile.owner}`] || '#888';
        const alpha = isVisible ? 1 : 0.55;

        // -- FOOTPRINT (rounded rect) --
        const w = size * 1.55;
        const h = size * 1.15;
        const bx = x - w / 2,
            by = y - h / 2;
        const r = size * 0.22;

        ctx.save();
        ctx.globalAlpha = alpha;

        ctx.beginPath();
        ctx.moveTo(bx + r, by);
        ctx.lineTo(bx + w - r, by);
        ctx.quadraticCurveTo(bx + w, by, bx + w, by + r);
        ctx.lineTo(bx + w, by + h - r);
        ctx.quadraticCurveTo(bx + w, by + h, bx + w - r, by + h);
        ctx.lineTo(bx + r, by + h);
        ctx.quadraticCurveTo(bx, by + h, bx, by + h - r);
        ctx.lineTo(bx, by + r);
        ctx.quadraticCurveTo(bx, by, bx + r, by);
        ctx.closePath();

        ctx.fillStyle = 'rgba(18, 20, 24, 0.92)';
        ctx.fill();

        // Chevron hazard stripes clipped inside footprint
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = owner;
        ctx.globalAlpha = alpha * 0.22;
        ctx.lineWidth = 4;
        const step = 8;
        for (let off = -h; off < w + h; off += step * 2) {
            ctx.beginPath();
            ctx.moveTo(bx + off, by + h);
            ctx.lineTo(bx + off + h, by);
            ctx.stroke();
        }
        ctx.restore();

        // Outline
        ctx.strokeStyle = owner;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = alpha;
        ctx.stroke();

        // Corner rivets
        ctx.fillStyle = owner;
        const pad = size * 0.14;
        for (const [cx, cy] of [
            [bx + pad, by + pad],
            [bx + w - pad, by + pad],
            [bx + pad, by + h - pad],
            [bx + w - pad, by + h - pad],
        ]) {
            ctx.beginPath();
            ctx.arc(cx, cy, 1.4, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();

        // -- TURRET (rotates toward target or slowly idles) --
        let angle;
        const tgt = structure.target;
        let aiming = false;
        if (tgt) {
            const tgtTile = grid.getTile(tgt.q, tgt.r);
            if (tgtTile) {
                const tp = grid.hexToPixel(tgt.q, tgt.r);
                const mp = grid.hexToPixel(tile.q, tile.r);
                angle = Math.atan2(tp.y - mp.y, tp.x - mp.x);
                aiming = true;
            }
        }
        if (!aiming) angle = (this.time * 0.0006) % (Math.PI * 2);

        const barrelLen = size * 0.62;
        const barrelW = size * 0.12;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x, y);
        ctx.rotate(angle);

        // Barrel
        ctx.fillStyle = '#2a2d33';
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.lineWidth = 1;
        ctx.fillRect(size * 0.05, -barrelW / 2, barrelLen, barrelW);
        ctx.strokeRect(size * 0.05, -barrelW / 2, barrelLen, barrelW);

        // Turret dome
        ctx.fillStyle = owner;
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1a1d22';
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.15, 0, Math.PI * 2);
        ctx.fill();

        // Tiny highlight when aiming
        if (aiming) {
            ctx.fillStyle = 'rgba(255, 80, 80, 0.8)';
            ctx.beginPath();
            ctx.arc(size * 0.04, 0, 1.4, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    drawIdleAnim(x, y, size, tile, structure, gameState) {
        const { ctx } = this;
        const t = this.time;

        // AAS radar sweep
        if ((structure.type === 'AAS' || structure.type === 'AF') && structure.charge !== undefined) {
            const cap = structure.stats?.chargeCap || 10;
            const chargeRatio = (structure.charge || 0) / cap;
            const angle = (t * 0.002) % (Math.PI * 2);
            ctx.save();
            ctx.globalAlpha = 0.15 + chargeRatio * 0.2;
            ctx.strokeStyle = COLORS[`PLAYER${tile.owner}`] || '#00e5ff';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(x, y);
            const radarLen = size * 0.8;
            ctx.lineTo(x + Math.cos(angle) * radarLen, y + Math.sin(angle) * radarLen);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(x, y, radarLen, angle - 0.6, angle, false);
            ctx.stroke();
            ctx.restore();
        }

        // Build cooldown "warming up" arc
        if (tile.buildCooldownUntil && gameState && gameState.gameTime < tile.buildCooldownUntil) {
            const total = tile.buildCooldownUntil - tile.buildCooldownStart;
            const elapsed = gameState.gameTime - tile.buildCooldownStart;
            const progress = Math.min(1, elapsed / total); // 0 → 1 as cooldown expires
            const startAngle = -Math.PI / 2; // top of circle
            const endAngle = startAngle + Math.PI * 2 * progress;
            ctx.save();
            // Dim track (full ring)
            ctx.globalAlpha = 0.18;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(x, y, size * 0.72, 0, Math.PI * 2);
            ctx.stroke();
            // Bright fill arc (progress)
            ctx.globalAlpha = 0.75;
            ctx.strokeStyle = COLORS[`PLAYER${tile.owner}`] || '#00e5ff';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(x, y, size * 0.72, startAngle, endAngle);
            ctx.stroke();
            // "WARMING UP" text at low zoom doesn't render well; skip label
            ctx.restore();
        }

        // Gov pulse ring
        if (structure.type === 'G') {
            const pulse = Math.sin(t * 0.003) * 0.5 + 0.5;
            ctx.save();
            ctx.globalAlpha = 0.08 + pulse * 0.07;
            ctx.strokeStyle = COLORS[`PLAYER${tile.owner}`] || '#00e5ff';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(x, y, size * (1.2 + pulse * 0.3), 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }

        // Damaged structure sparks
        if (tile.hp < tile.maxHp * 0.5 && tile.hp > 0) {
            if (Math.random() < 0.03) {
                const sx = x + (Math.random() - 0.5) * size * 0.8;
                const sy = y + (Math.random() - 0.5) * size * 0.8;
                ctx.save();
                ctx.fillStyle = '#ffcc00';
                ctx.globalAlpha = 0.8;
                ctx.beginPath();
                ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
        }

        // Contested freeze indicator
        if (tile.contested && tile.structure) {
            ctx.save();
            const freezePulse = Math.sin(t * 0.005) * 0.3 + 0.4;
            ctx.strokeStyle = `rgba(255, 200, 0, ${freezePulse})`;
            ctx.lineWidth = 2;
            ctx.setLineDash([3, 3]);
            this.hexPath(x, y, size * 0.95);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
        }
    }

    // ------------------------------------------------------------------ RANGE RING
    drawRangeRing(gameState) {
        if (
            this.settings.hoverRange &&
            this.hoverTile?.structure &&
            this.hoverTile.owner === gameState.humanId &&
            this.hoverTile !== gameState.selectedTile
        ) {
            const t = this.hoverTile;
            const s = t.structure.stats;
            if (s.range) {
                const col = s.damage ? 'rgba(255, 61, 0, 0.10)' : 'rgba(255, 255, 255, 0.08)';
                this.drawHexRing(t.q, t.r, s.range, col);
            }
            const hoverInfR = t.structure._lockedRadius ?? s.radius;
            if (hoverInfR) {
                this.drawHexRing(t.q, t.r, hoverInfR, 'rgba(0, 229, 255, 0.08)');
            }
        }

        const tile = gameState.selectedTile;
        if (!tile?.structure) return;
        const s = tile.structure.stats;
        if (s.range) {
            const color = s.damage ? 'rgba(255, 61, 0, 0.22)' : 'rgba(255, 255, 255, 0.18)';
            this.drawHexRing(tile.q, tile.r, s.range, color);
        }
        const effectiveRadius = tile.structure._lockedRadius ?? s.radius;
        if (effectiveRadius) {
            this.drawHexRing(tile.q, tile.r, effectiveRadius, 'rgba(0, 229, 255, 0.18)');
        }
    }

    drawBuildGhost(gameState) {
        if (!this.hoverTile || !this.buildGhostType) return;
        const { ctx, camera, grid } = this;
        const tile = this.hoverTile;
        const pos = grid.hexToPixel(tile.q, tile.r);
        const sp = camera.worldToScreen(pos.x, pos.y, this._cw, this._ch);
        const size = grid.hexSize * camera.scale;

        const { ok: valid } = gameState.buildPreview(
            tile,
            this.buildGhostType,
            gameState.humanId,
            this.buildGhostLevel ?? 0
        );
        let color = 'rgba(0, 229, 255, 0.85)';
        let fill = 'rgba(0, 229, 255, 0.08)';
        if (!valid) {
            color = 'rgba(255, 61, 0, 0.8)';
            fill = 'rgba(255, 61, 0, 0.1)';
        }

        this.hexPath(sp.x, sp.y, size);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        if (valid) {
            const ghostDef = UNIT_STATS[this.buildGhostType];
            const lv = ghostDef?.levels?.[this.buildGhostLevel ?? 0];
            // Influence-radius structures show their inf-range ring.
            const auraTypes = new Set(['G', 'B', 'PT']);
            if (auraTypes.has(this.buildGhostType) && lv?.radius) {
                this.drawHexRing(tile.q, tile.r, lv.radius, 'rgba(0, 229, 255, 0.08)');
            }
            // EW jammer uses `range` instead of `radius`; show its soft-kill coverage at placement time.
            if (this.buildGhostType === 'EW' && lv?.range) {
                this.drawHexRing(tile.q, tile.r, lv.range, 'rgba(180, 120, 255, 0.10)');
            }
        }
    }

    drawHexRing(centerQ, centerR, radius, fillColor) {
        const { ctx, camera, grid } = this;
        ctx.save();
        for (let dq = -radius; dq <= radius; dq++) {
            for (let dr = Math.max(-radius, -dq - radius); dr <= Math.min(radius, -dq + radius); dr++) {
                if (dq === 0 && dr === 0) continue;
                const q = centerQ + dq;
                const r = centerR + dr;
                if (!grid.tiles.has(`${q},${r}`)) continue;
                const pos = grid.hexToPixel(q, r);
                const sp = camera.worldToScreen(pos.x, pos.y, this._cw, this._ch);
                const size = grid.hexSize * camera.scale;
                this.hexPath(sp.x, sp.y, size * 0.92);
                ctx.fillStyle = fillColor;
                ctx.fill();
            }
        }
        ctx.restore();
    }

    // ------------------------------------------------------------------ TARGETS
    drawAllTargetLines(gameState) {
        const { ctx, camera, grid } = this;
        const humanId = gameState.humanId;
        ctx.save();
        for (const tile of grid.tiles.values()) {
            if (!tile.structure || tile.owner !== humanId) continue;
            if (!TARGETABLE_TYPES.has(tile.structure.type)) continue;
            const tgt = tile.structure.target;
            if (!tgt) continue;
            const live = grid.getTile(tgt.q, tgt.r);
            if (!live) continue;

            const a = grid.hexToPixel(tile.q, tile.r);
            const b = grid.hexToPixel(live.q, live.r);
            const pa = camera.worldToScreen(a.x, a.y, this._cw, this._ch);
            const pb = camera.worldToScreen(b.x, b.y, this._cw, this._ch);

            ctx.strokeStyle = 'rgba(0, 229, 255, 0.55)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.moveTo(pa.x, pa.y);
            ctx.lineTo(pb.x, pb.y);
            ctx.stroke();

            ctx.setLineDash([]);
            const s = 8;
            ctx.beginPath();
            ctx.moveTo(pb.x - s, pb.y);
            ctx.lineTo(pb.x + s, pb.y);
            ctx.moveTo(pb.x, pb.y - s);
            ctx.lineTo(pb.x, pb.y + s);
            ctx.stroke();
        }
        ctx.restore();
    }

    /**
     * Visual-only subset: thins same-target same-type stacks and caps global draw count.
     * Game logic still uses full `gameState.projectiles`.
     */
    _visibleProjectilesForRender(gameState) {
        const projs = gameState.projectiles;
        const mode =
            this.settings.projectileVisual &&
            Object.prototype.hasOwnProperty.call(PROJECTILE_VISUAL_PRESETS, this.settings.projectileVisual)
                ? this.settings.projectileVisual
                : 'medium';
        const preset = PROJECTILE_VISUAL_PRESETS[mode];
        if (preset == null) return projs;

        const { global: G, perTargetType: K } = preset;
        const groupKey = (p) => `${p.targetQR.q},${p.targetQR.r}|${p.type}`;
        const groups = new Map();
        for (const p of projs) {
            const k = groupKey(p);
            if (!groups.has(k)) groups.set(k, []);
            groups.get(k).push(p);
        }

        const picked = [];
        for (const arr of groups.values()) {
            const n = arr.length;
            if (n <= K) {
                picked.push(...arr);
                continue;
            }
            const byProgress = arr.slice().sort((a, b) => {
                const da = Math.hypot(a.targetX - a.x, a.targetY - a.y);
                const db = Math.hypot(b.targetX - b.x, b.targetY - b.y);
                return da - db;
            });
            if (K === 1) {
                picked.push(byProgress[Math.floor((n - 1) / 2)]);
                continue;
            }
            for (let j = 0; j < K; j++) {
                const idx = Math.round((j * (n - 1)) / (K - 1));
                picked.push(byProgress[idx]);
            }
        }

        if (picked.length <= G) return picked;

        const byTarget = new Map();
        for (const p of picked) {
            const tk = `${p.targetQR.q},${p.targetQR.r}`;
            if (!byTarget.has(tk)) byTarget.set(tk, []);
            byTarget.get(tk).push(p);
        }
        const queues = Array.from(byTarget.values());
        const out = [];
        let qi = 0;
        while (out.length < G && queues.some((q) => q.length)) {
            const q = queues[qi % queues.length];
            if (q.length) out.push(q.shift());
            qi++;
        }
        return out;
    }

    // ------------------------------------------------------------------ PROJECTILES (per-type visuals)
    drawProjectiles(gameState) {
        const { ctx, camera } = this;
        const visible = this._visibleProjectilesForRender(gameState);
        for (const p of visible) {
            const sp = camera.worldToScreen(p.x, p.y, this._cw, this._ch);
            const sc = camera.scale;

            // Trail
            if (p.trail && p.trailPts.length > 1) {
                ctx.save();
                for (let i = 0; i < p.trailPts.length - 1; i++) {
                    const a = p.trailPts[i],
                        b = p.trailPts[i + 1];
                    const pa = camera.worldToScreen(a.x, a.y, this._cw, this._ch);
                    const pb = camera.worldToScreen(b.x, b.y, this._cw, this._ch);
                    const alpha = (i / p.trailPts.length) * 0.6;
                    ctx.globalAlpha = alpha;

                    if (p.type === 'rocket') {
                        ctx.strokeStyle = '#ff6a00';
                        ctx.lineWidth = 2.5 * sc;
                    } else if (p.type === 'airstrike') {
                        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
                        ctx.lineWidth = 1.5 * sc;
                    } else if (p.type === 'drone') {
                        ctx.strokeStyle = 'rgba(120, 200, 255, 0.7)';
                        ctx.lineWidth = 1 * sc;
                    } else if (p.type === 'navy') {
                        ctx.strokeStyle = 'rgba(80, 160, 200, 0.8)';
                        ctx.lineWidth = 2 * sc;
                    } else if (p.type === 'cruise') {
                        ctx.strokeStyle = 'rgba(140, 180, 210, 0.75)';
                        ctx.lineWidth = 1.5 * sc;
                    } else {
                        ctx.strokeStyle = p.color || 'white';
                        ctx.lineWidth = 2 * sc;
                    }
                    ctx.beginPath();
                    ctx.moveTo(pa.x, pa.y);
                    ctx.lineTo(pb.x, pb.y);
                    ctx.stroke();
                }
                ctx.globalAlpha = 1;
                ctx.restore();
            }

            // Projectile head
            ctx.save();
            if (p.type === 'rocket') {
                // Cone shape oriented along velocity
                const dx = p.targetX - p.x,
                    dy = p.targetY - p.y;
                const angle = Math.atan2(dy, dx);
                const len = 6 * sc,
                    w = 3 * sc;
                ctx.translate(sp.x, sp.y);
                ctx.rotate(angle);
                ctx.fillStyle = p.color || '#ff6a00';
                ctx.beginPath();
                ctx.moveTo(len, 0);
                ctx.lineTo(-len * 0.3, -w);
                ctx.lineTo(-len * 0.3, w);
                ctx.closePath();
                ctx.fill();
                // Orange glow
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = 'rgba(255, 120, 0, 0.3)';
                ctx.beginPath();
                ctx.arc(0, 0, 5 * sc, 0, Math.PI * 2);
                ctx.fill();
            } else if (p.type === 'airstrike') {
                // Fast streak with white tip
                const dx = p.targetX - p.x,
                    dy = p.targetY - p.y;
                const angle = Math.atan2(dy, dx);
                const len = 8 * sc,
                    w = 2 * sc;
                ctx.translate(sp.x, sp.y);
                ctx.rotate(angle);
                ctx.fillStyle = 'white';
                ctx.beginPath();
                ctx.moveTo(len, 0);
                ctx.lineTo(-len * 0.5, -w);
                ctx.lineTo(-len * 0.5, w);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = p.color || '#ff3d00';
                ctx.globalAlpha = 0.6;
                ctx.beginPath();
                ctx.ellipse(-len * 0.3, 0, len * 0.4, w * 0.8, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
                ctx.beginPath();
                ctx.arc(0, 0, 6 * sc, 0, Math.PI * 2);
                ctx.fill();
            } else if (p.type === 'navy' || p.type === 'cruise') {
                const dx = p.targetX - p.x,
                    dy = p.targetY - p.y;
                const angle = Math.atan2(dy, dx);
                const len = p.type === 'cruise' ? 7 * sc : 5 * sc;
                const w = 2.2 * sc;
                ctx.translate(sp.x, sp.y);
                ctx.rotate(angle);
                ctx.fillStyle = p.type === 'cruise' ? '#a8b8c8' : '#5aa0c0';
                ctx.beginPath();
                ctx.moveTo(len, 0);
                ctx.lineTo(-len * 0.4, -w);
                ctx.lineTo(-len * 0.4, w);
                ctx.closePath();
                ctx.fill();
            } else if (p.type === 'drone') {
                // Tiny zigzagging dart
                const jitter = Math.sin(this.time * 0.02 + p.x * 0.1) * 2 * sc;
                ctx.fillStyle = 'rgba(120, 200, 255, 0.9)';
                ctx.beginPath();
                ctx.arc(sp.x + jitter, sp.y, 2.5 * sc, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = 'rgba(120, 200, 255, 0.2)';
                ctx.beginPath();
                ctx.arc(sp.x + jitter, sp.y, 5 * sc, 0, Math.PI * 2);
                ctx.fill();
            } else if (p.type === 'militia') {
                // Scrappy, dim tracer (deterministic — avoids RNG cost + flicker with many shots)
                const jitter = (Math.sin(this.time * 0.02 + p.x * 0.11 + p.y * 0.09) - 0.5) * 2 * sc;
                ctx.fillStyle = p.color || 'rgba(255,255,200,0.6)';
                ctx.globalAlpha = 0.6;
                ctx.beginPath();
                ctx.arc(sp.x + jitter, sp.y + jitter, 2 * sc, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
            } else {
                // Ground (Barracks) - bullet dash
                const dx = p.targetX - p.x,
                    dy = p.targetY - p.y;
                const angle = Math.atan2(dy, dx);
                ctx.translate(sp.x, sp.y);
                ctx.rotate(angle);
                ctx.fillStyle = 'rgba(255, 255, 200, 0.9)';
                ctx.beginPath();
                ctx.ellipse(0, 0, 4 * sc, 1.5 * sc, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = 'rgba(255, 200, 100, 0.25)';
                ctx.beginPath();
                ctx.arc(0, 0, 4 * sc, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }
    }

    drawParticles(gameState) {
        const { ctx, camera } = this;
        for (const p of gameState.particles) {
            const sp = camera.worldToScreen(p.x, p.y, this._cw, this._ch);
            const alpha = 1 - p.age / p.life;
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, (2 + (p.size || 0)) * camera.scale, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    // ------------------------------------------------------------------ SELECTION + DRAG PREVIEW
    drawSelection(gameState) {
        const { ctx } = this;

        if (this.multiSelected && this.multiSelected.length > 0) {
            for (const tile of this.multiSelected) {
                const pos = this.grid.hexToPixel(tile.q, tile.r);
                const sp = this.camera.worldToScreen(pos.x, pos.y, this._cw, this._ch);
                ctx.strokeStyle = 'rgba(255, 215, 0, 0.85)';
                ctx.lineWidth = 3;
                this.hexPath(sp.x, sp.y, this.grid.hexSize * 1.1 * this.camera.scale);
                ctx.stroke();
            }
            return;
        }

        if (!gameState.selectedTile) return;
        const pos = this.grid.hexToPixel(gameState.selectedTile.q, gameState.selectedTile.r);
        const sp = this.camera.worldToScreen(pos.x, pos.y, this._cw, this._ch);
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.8)';
        ctx.lineWidth = 3;
        this.hexPath(sp.x, sp.y, this.grid.hexSize * 1.1 * this.camera.scale);
        ctx.stroke();
    }

    drawObjectives(game) {
        const { grid, camera, ctx } = this;
        const project = (t) => {
            const p = grid.hexToPixel(t.q, t.r);
            return camera.worldToScreen(p.x, p.y, this._cw, this._ch);
        };
        const size = grid.hexSize * camera.scale;
        ctx.save();
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 1.6;
        if (game.campaign.missionId === 3)
            for (const { tile: t, sx, sy } of this._visibleTiles) {
                if (t.owner !== 1 || t.structure || t.contested || !game.isCoastalLand(t)) continue;
                this.hexPath(sx, sy, size * 0.8);
                ctx.stroke();
            }
        for (const lamp of game.campaign.objective.lamps) {
            const { x, y: cy } = project(lamp);
            const y = grid.getTile(lamp.q, lamp.r).structure ? cy - size * 1.35 : cy;
            const radius = Math.max(14, size * 0.9);
            const active = lamp.since !== null;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fillStyle = '#061322';
            ctx.fill();
            ctx.strokeStyle = active ? '#51ffc1' : '#ffd36a';
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.font = 'bold 15px monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = ctx.strokeStyle;
            ctx.fillText(lamp.label, x, y);
            if (lamp.pulse) {
                const phase = this.time % 1600;
                ctx.fillText(phase < 300 || (phase >= 500 && phase < 800) ? '••' : '·', x, y - radius - 8);
            }
            if (active && game.campaign.objective.duration) {
                ctx.beginPath();
                ctx.arc(
                    x,
                    y,
                    radius + 4,
                    -Math.PI / 2,
                    Math.PI * 2 * Math.min(1, (game.gameTime - lamp.since) / game.campaign.objective.duration) -
                        Math.PI / 2
                );
                ctx.lineWidth = 4;
                ctx.stroke();
            }
        }
        ctx.restore();
    }

    drawCampaignBuildTutorialRing(gameState) {
        const bt = gameState.campaign?.buildTutorial;
        if (!bt?.active) return;
        const step = bt.steps[bt.step];
        if (!step) return;
        const tile = this.grid.getTile(step.q, step.r);
        if (!tile) return;
        const pos = this.grid.hexToPixel(tile.q, tile.r);
        const sp = this.camera.worldToScreen(pos.x, pos.y, this._cw, this._ch);
        const sz = this.grid.hexSize * this.camera.scale;
        const t = this.time;
        const pulse = 0.4 + 0.35 * Math.sin(t * 0.006);
        const { ctx } = this;
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 2.2 + pulse * 1.4;
        ctx.strokeStyle = `rgba(0, 229, 255, ${0.55 + pulse * 0.3})`;
        this.hexPath(sp.x, sp.y, sz * (1.2 + 0.08 * pulse));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sz * 0.35, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 229, 255, 0.2)';
        ctx.fill();
        ctx.restore();
    }

    drawTargetDragPreview(gameState) {
        const { ctx } = this;
        if (!gameState.isTargeting || !gameState.currentTargetSource) return;
        const startPos = this.grid.hexToPixel(gameState.currentTargetSource.q, gameState.currentTargetSource.r);
        const ss = this.camera.worldToScreen(startPos.x, startPos.y, this._cw, this._ch);
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = 'rgba(255, 61, 0, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ss.x, ss.y);
        ctx.lineTo(gameState.mousePos.x, gameState.mousePos.y);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // ------------------------------------------------------------------ CALLOUTS + THREAT
    drawHitCallouts(gameState) {
        const { ctx, camera, grid } = this;
        const now = gameState.gameTime || performance.now();
        for (const ev of gameState.events) {
            if (ev.kind !== 'hit') continue;
            const tile = grid.getTile(ev.tile.q, ev.tile.r);
            if (!tile) continue;
            const pos = grid.hexToPixel(tile.q, tile.r);
            const sp = camera.worldToScreen(pos.x, pos.y, this._cw, this._ch);
            const age = (now - ev.t) / 1500;
            if (age > 1) continue;
            const alpha = 1 - age;
            const radius = this.reducedMotion ? 30 : 30 + age * 50;
            ctx.save();
            ctx.strokeStyle = `rgba(255, 61, 0, ${alpha})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
    }

    drawThreatIndicators(gameState) {
        const { ctx, camera, grid } = this;
        const now = gameState.gameTime || performance.now();
        const humanId = gameState.humanId;
        const sz = grid.hexSize * camera.scale;

        for (const v of this._visibleTiles) {
            const tile = v.tile;
            if (tile.owner !== humanId || !tile.structure) continue;
            const timeSinceDmg = now - (tile.lastDamageTime || 0);
            if (timeSinceDmg > 2000 || timeSinceDmg <= 0) continue;

            const pulse = Math.sin(this.time * 0.008) * 0.3 + 0.5;
            ctx.save();
            ctx.strokeStyle = `rgba(255, 61, 0, ${pulse * (1 - timeSinceDmg / 2000)})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(v.sx, v.sy, sz * 1.3, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }

        // Incoming projectile threat preview — directional arrows from each projectile to its human-owned target.
        // Telegraphs WHO is being hit and FROM WHERE, so the player has a couple seconds to react.
        const projectiles = gameState.projectiles;
        if (projectiles && projectiles.length) {
            const pulse = 0.55 + Math.sin(this.time * 0.012) * 0.35;
            for (const p of projectiles) {
                if (!p.targetQR) continue;
                const tile = grid.getTile(p.targetQR.q, p.targetQR.r);
                if (!tile || tile.owner !== humanId) continue;

                const targetScreen = camera.worldToScreen(p.targetX, p.targetY, this._cw, this._ch);
                const projScreen = camera.worldToScreen(p.x, p.y, this._cw, this._ch);

                const dx = targetScreen.x - projScreen.x;
                const dy = targetScreen.y - projScreen.y;
                const dist = Math.hypot(dx, dy);
                if (dist < 4) continue;

                // Pull the arrow tip slightly off the target so it points AT the hex, not into it.
                const ux = dx / dist,
                    uy = dy / dist;
                const tipX = targetScreen.x - ux * sz * 0.6;
                const tipY = targetScreen.y - uy * sz * 0.6;

                ctx.save();
                ctx.strokeStyle = `rgba(255, 80, 40, ${0.85 * pulse})`;
                ctx.fillStyle = `rgba(255, 80, 40, ${0.85 * pulse})`;
                ctx.lineWidth = 2.5;
                ctx.setLineDash([8, 5]);
                ctx.beginPath();
                ctx.moveTo(projScreen.x, projScreen.y);
                ctx.lineTo(tipX, tipY);
                ctx.stroke();
                ctx.setLineDash([]);

                // Arrowhead
                const head = Math.max(8, sz * 0.35);
                const ang = Math.atan2(uy, ux);
                ctx.beginPath();
                ctx.moveTo(tipX, tipY);
                ctx.lineTo(tipX - Math.cos(ang - 0.45) * head, tipY - Math.sin(ang - 0.45) * head);
                ctx.lineTo(tipX - Math.cos(ang + 0.45) * head, tipY - Math.sin(ang + 0.45) * head);
                ctx.closePath();
                ctx.fill();

                // Target hex pulse outline
                ctx.strokeStyle = `rgba(255, 80, 40, ${0.5 * pulse})`;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(targetScreen.x, targetScreen.y, sz * 1.12, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }
        }
    }

    // ------------------------------------------------------------------ MINIMAP
    renderMinimap(miniCanvas, gameState) {
        const mctx = miniCanvas.getContext('2d');
        const W = miniCanvas.width,
            H = miniCanvas.height;
        mctx.clearRect(0, 0, W, H);

        mctx.fillStyle = '#060a12';
        mctx.fillRect(0, 0, W, H);
        mctx.strokeStyle = 'rgba(0, 229, 255, 0.25)';
        mctx.strokeRect(0.5, 0.5, W - 1, H - 1);

        const r = this.grid.radius;
        const ex = this.grid.hexSize * Math.sqrt(3) * (r + r / 2);
        const ey = ((this.grid.hexSize * 3) / 2) * r;
        const scale = Math.min(W, H) / (Math.max(ex, ey) * 2.2);
        const cx = W / 2,
            cy = H / 2;
        this._miniScale = scale;
        this._miniCx = cx;
        this._miniCy = cy;

        const humanId = gameState.humanId;
        const human = gameState.players[humanId - 1];

        for (const tile of this.grid.tiles.values()) {
            const pos = this.grid.hexToPixel(tile.q, tile.r);
            const px = cx + pos.x * scale;
            const py = cy + pos.y * scale;

            if (!tile.buildable) {
                const depth = tile.waterDepth || 0;
                const df = Math.min(1, depth / 5);
                mctx.fillStyle = `rgb(${Math.round(10 - df * 3)}, ${Math.round(22 + (1 - df) * 12)}, ${Math.round(40 + (1 - df) * 18)})`;
                mctx.globalAlpha = 0.5;
                mctx.fillRect(px - 1.5, py - 1.5, 3, 3);
                mctx.globalAlpha = 1;
                continue;
            }

            const key = `${tile.q},${tile.r}`;
            if (!human?.fogExplored.has(key)) continue;
            const fromMem = !human.fogVisible.has(key);
            const mem = human.memory.get(key);

            let owner = tile.owner,
                contested = tile.contested,
                hasStruct = !!tile.structure;
            if (fromMem && mem) {
                owner = mem.owner;
                contested = mem.contested;
                hasStruct = !!mem.type;
            } else if (fromMem) {
                owner = null;
                contested = false;
                hasStruct = false;
            }

            let color = COLORS.TERRAIN?.[tile.biome] || '#1a1f2e';
            if (contested) color = '#5d4037';
            else if (owner) color = COLORS[`PLAYER${owner}`];

            mctx.fillStyle = color;
            mctx.globalAlpha = fromMem ? 0.45 : 0.9;
            mctx.fillRect(px - 1.5, py - 1.5, 3, 3);

            if (hasStruct) {
                mctx.globalAlpha = 1;
                mctx.fillStyle = 'white';
                mctx.fillRect(px - 0.5, py - 0.5, 1, 1);
            }
        }
        mctx.globalAlpha = 1;

        // Viewport rectangle
        const mainW = this.canvas.clientWidth || this.canvas.width;
        const mainH = this.canvas.clientHeight || this.canvas.height;
        const vw = (mainW / this.camera.scale) * scale;
        const vh = (mainH / this.camera.scale) * scale;
        const vx = cx + -this.camera.x * scale - vw / 2;
        const vy = cy + -this.camera.y * scale - vh / 2;
        mctx.strokeStyle = 'rgba(0, 229, 255, 0.8)';
        mctx.lineWidth = 1;
        mctx.strokeRect(vx, vy, vw, vh);

        // Radar sweep
        mctx.save();
        const sweepGrad = mctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) / 2);
        sweepGrad.addColorStop(0, 'rgba(0, 229, 255, 0.22)');
        sweepGrad.addColorStop(1, 'rgba(0, 229, 255, 0)');
        mctx.fillStyle = sweepGrad;
        mctx.beginPath();
        mctx.moveTo(cx, cy);
        mctx.arc(cx, cy, Math.max(W, H), this.radarAngle - 0.4, this.radarAngle);
        mctx.closePath();
        mctx.fill();
        mctx.restore();
    }
}
