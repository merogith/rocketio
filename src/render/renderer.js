import { drawChannel } from './channel.js';
import { effectBudget, selectShots } from './effects.js';
import { COLORS, DEFAULT_SETTINGS } from '../core/constants.js';
import { paintMark } from './marks.js';
import { paintRelief, seaColor } from './chart.js';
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
import { unitLevel } from '../core/unitLevel.js';
const TARGETABLE_TYPES = new Set(['RL', 'B', 'D', 'SU', 'M', 'AB', 'DDG', 'SSG', 'CV', 'ICBM']);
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
        this.settings = { ...DEFAULT_SETTINGS };
        this.budget = effectBudget(this.settings, !!this.motion?.matches, false);
        this.multiSelected = [];
    }

    render(gameState) {
        const { ctx, canvas } = this;
        const now = performance.now();
        // Hysteresis prevents detail from flickering on and off as a volley ends.
        const ms = now - (this._frameAt ?? now);
        this._frameAt = now;
        if (ms > 0 && ms < 250 && !gameState.paused) this._frameMs = (this._frameMs ?? 16) * 0.9 + ms * 0.1;
        const shots = gameState.projectiles.length;
        const buildings = gameState._structureTiles.length;
        if (shots >= 64 || buildings >= 160 || this._frameMs > 27) this.busy = true;
        else if (shots < 36 && buildings < 120 && (this._frameMs ?? 16) < 21) this.busy = false;
        this.budget = effectBudget(this.settings, !!this.motion?.matches, this.busy);
        gameState.particleLimit = this.budget.particles;
        if (gameState.particles.length > gameState.particleLimit) gameState.particles.length = gameState.particleLimit;
        this.reducedMotion = this.budget.minimal;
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
        this.drawBoard(gameState);
        this.drawRangeRing(gameState);
        this.drawBuildGhost(gameState);
        this.drawAllTargetLines(gameState);
        this.drawProjectiles(gameState);
        if (this.budget.particles) this.drawParticles(gameState);
        this.drawSelection(gameState);
        this.drawTargetDragPreview(gameState);
        if (this.settings.threatRings && !this.budget.light) this.drawHitCallouts(gameState);
        drawChannel(this, gameState);
        this.drawCampaignBuildTutorialRing(gameState);
        if (gameState.campaign?.objective) this.drawObjectives(gameState);
        if (this.settings.threatRings) this.drawThreatIndicators(gameState);

        ctx.restore();
        if (this.budget.idle) this.radarAngle = (this.radarAngle + 0.015) % (Math.PI * 2);
    }

    _computeVisibleTiles() {
        const { canvas, camera, grid } = this;
        const buffer = grid.hexSize * 2 * camera.scale;
        const w = canvas.clientWidth || canvas.width;
        const h = canvas.clientHeight || canvas.height;
        const key = [w, h, canvas.width, canvas.height, camera.x, camera.y, camera.scale].join(',');
        if (this._viewport === key) return;
        this._viewport = key;
        this._boardValid = false;
        const list = this._visibleTiles || (this._visibleTiles = []);
        list.length = 0;
        for (const tile of grid.tiles.values()) {
            const pos = grid.hexToPixel(tile.q, tile.r);
            const sp = camera.worldToScreen(pos.x, pos.y, w, h);
            if (sp.x < -buffer || sp.x > w + buffer || sp.y < -buffer || sp.y > h + buffer) continue;
            list.push({ tile, key: tile.q + ',' + tile.r, sx: sp.x, sy: sp.y });
        }
    }

    // Cache one viewport, never an entire world. Keep HP, reloads, build timers,
    // selection, aiming and combat on top. Hidden tiles only read fog memory.
    drawBoard(g) {
        if (this.budget.idle || !this.canvas.ownerDocument) {
            this._boardValid = false;
            this.drawGridBackdrop();
            this.drawTiles(g);
            return;
        }
        const human = g.players[g.humanId - 1];
        const allies = g.players.map((p) => (g.areAllied?.(p.id, g.humanId) ? 1 : 0)).join('');
        let dirty = !this._boardValid || this._allies !== allies;
        this._allies = allies;
        for (const v of this._visibleTiles) {
            const visible = human.fogVisible.has(v.key),
                explored = human.fogExplored.has(v.key);
            const t = visible ? v.tile : explored ? human.memory.get(v.key) : null;
            const s = visible ? t.structure : t;
            const target = s?.target;
            if (
                v.visible !== visible ||
                v.explored !== explored ||
                v.owner !== t?.owner ||
                v.contested !== t?.contested ||
                v.type !== s?.type ||
                v.level !== s?.level ||
                v.tq !== target?.q ||
                v.tr !== target?.r
            ) {
                dirty = true;
                v.visible = visible;
                v.explored = explored;
                v.owner = t?.owner;
                v.contested = t?.contested;
                v.type = s?.type;
                v.level = s?.level;
                v.tq = target?.q;
                v.tr = target?.r;
            }
        }
        const { canvas, ctx } = this;
        const board = (this._board ??= canvas.ownerDocument.createElement('canvas'));
        if (dirty) {
            if (board.width !== canvas.width || board.height !== canvas.height) {
                board.width = canvas.width;
                board.height = canvas.height;
            }
            const clock = this.time;
            this.ctx = board.getContext('2d');
            this.ctx.setTransform(canvas.width / this._cw, 0, 0, canvas.height / this._ch, 0, 0);
            this.time = 0;
            this._staticPass = true;
            try {
                this.drawGridBackdrop();
                this.drawTiles(g);
                this._boardValid = true;
            } finally {
                this.ctx = ctx;
                this.time = clock;
                this._staticPass = false;
            }
        }
        ctx.drawImage(board, 0, 0, this._cw, this._ch);
        const size = this.grid.hexSize * this.camera.scale;
        for (const { tile, visible, sx, sy } of this._visibleTiles) {
            if (visible && tile.structure) this.drawStatus(sx, sy, size, tile, tile.structure, tile.hp, tile.maxHp, g);
        }
    }

    drawGridBackdrop() {
        const { ctx } = this;
        const W = this._cw,
            H = this._ch;
        const grad = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.9);
        grad.addColorStop(0, '#153647');
        grad.addColorStop(1, '#071621');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        ctx.save();
        ctx.strokeStyle = 'rgba(135, 192, 199, 0.10)';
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
            ctx.fillStyle = seaColor(depth);
            ctx.fill();
            ctx.strokeStyle = COLORS.WATER_BORDER;
            ctx.lineWidth = 0.6;
            ctx.stroke();

            let waterStructure = tile.structure;
            let waterHp = tile.hp,
                waterMax = tile.maxHp;
            let ro = tile.owner,
                rc = tile.contested;
            if (fog.explored) {
                if (!fog.visible && fog.human) {
                    const mem = fog.human.memory.get(`${tile.q},${tile.r}`);
                    if (mem) {
                        ro = mem.owner;
                        rc = mem.contested;
                        waterStructure = mem.type ? { type: mem.type, level: mem.level, stats: {} } : null;
                        waterHp = mem.hp;
                        waterMax = mem.maxHp;
                    } else {
                        ro = null;
                        rc = false;
                        waterStructure = null;
                    }
                }
                const ownerColor = rc ? COLORS.CONTESTED : ro ? COLORS[`PLAYER${ro}`] || null : null;
                if (ownerColor) {
                    this.hexPath(x, y, size);
                    ctx.fillStyle = ownerColor;
                    ctx.globalAlpha = ro ? (fog.visible ? 0.23 : 0.12) : 0.2;
                    ctx.fill();
                }
            } else {
                waterStructure = null;
            }
            ctx.globalAlpha = 1;
            // Surf stays legible where a single territory spans both sides of the coast.
            if (!waterStructure) paintRelief(ctx, tile, x, y, size, 'water');
            if (depth <= 1 && size > 9) {
                ctx.beginPath();
                const radius = size * (0.84 + 0.045 * Math.sin(this.time * 0.0016 + tile.r * 0.7));
                for (let i = 0; i < 6; i++) {
                    if (!this.grid.getTile(tile.q + edges[i][0], tile.r + edges[i][1])?.buildable) continue;
                    const a = corners[i],
                        b = corners[(i + 1) % 6];
                    ctx.moveTo(x + radius * a[0], y + radius * a[1]);
                    ctx.lineTo(x + radius * b[0], y + radius * b[1]);
                }
                ctx.strokeStyle = 'rgba(207,239,213,.78)';
                ctx.lineWidth = Math.max(1.25, size * 0.065);
                ctx.stroke();
            }
            if (waterStructure) {
                this.drawStructure(
                    x,
                    y,
                    size,
                    fog.visible ? tile : { owner: ro },
                    waterStructure,
                    waterHp,
                    waterMax,
                    fog.visible,
                    gameState
                );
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
            if (size > 11 && tile.q % 3 === 0 && tile.r % 3 === 0) {
                ctx.fillStyle = 'rgba(170,215,223,.22)';
                ctx.fillRect(x - 2.5, y - 0.5, 5, 1);
                ctx.fillRect(x - 0.5, y - 2.5, 1, 5);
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
        this.hexPath(x, y, size);
        ctx.fillStyle = COLORS.TERRAIN[biome] || COLORS.TERRAIN.plains;
        // Preserve the original height variation under both territory and terrain.
        const elevation = tile.elevation ?? 0.5;
        ctx.globalAlpha = (renderOwner ? 0.59 : 0.79) + (elevation - 0.5) * 0.32;
        ctx.fill();

        // ---- OWNER OVERLAY ----
        const ownerColor = renderContested ? COLORS.CONTESTED : renderOwner ? COLORS[`PLAYER${renderOwner}`] : null;

        if (ownerColor) {
            this.hexPath(x, y, size);
            ctx.fillStyle = ownerColor;
            ctx.globalAlpha = renderOwner ? 0.47 : 0.4;
            ctx.fill();
        }

        ctx.globalAlpha = 1;
        if (!renderStructure && !renderContested) paintRelief(ctx, tile, x, y, size, biome);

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
        ctx.strokeStyle = renderContested ? '#ffcc00' : renderOwner ? 'rgba(12,40,44,0.34)' : 'rgba(41,49,41,0.25)';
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
            ctx.lineJoin = 'round';
            ctx.strokeStyle = '#0b2132';
            ctx.lineWidth = size > 12 ? 4 : 2;
            ctx.stroke();
            ctx.strokeStyle = fog.visible ? '#fff1cc' : '#9eb6b4';
            ctx.lineWidth = size > 12 ? 2 : 1;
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
            this.drawStructure(
                x,
                y,
                size,
                fog.visible ? tile : { owner: renderOwner },
                renderStructure,
                renderHp,
                renderMax,
                fog.visible,
                gameState
            );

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
            const national = FACTION_UNIT_STATS[structure.type];
            const ink = COLORS['PLAYER' + tile.owner] || '#dfebea';
            const capital = structure.type === 'G';
            const r = Math.max(6, size * (capital ? 0.86 : 0.74));
            ctx.save();
            ctx.globalAlpha = isVisible ? 1 : 0.68;
            this.hexPath(x, y + Math.max(1, r * 0.14), r);
            ctx.fillStyle = '#04131d99';
            ctx.fill();
            this.hexPath(x, y, r);
            ctx.fillStyle = '#0b2031';
            ctx.fill();
            ctx.strokeStyle = capital ? '#ffdb87' : ink;
            ctx.lineWidth = Math.max(1, r * 0.1);
            if (structure.type === 'SU') ctx.setLineDash([3, 2]);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = capital ? '#ffdb87' : national ? '#9aebdb' : '#fff1d2';
            paintMark(ctx, structure.type, x, y, r * 1.22);
            if (national) {
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                const radius = Math.max(5, size * 0.31),
                    bx = x + size * 0.48,
                    by = y - size * 0.37;
                ctx.fillStyle = '#061322';
                ctx.strokeStyle = ink;
                ctx.beginPath();
                ctx.arc(bx, by, radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.lineWidth = 1;
                ctx.stroke();
                ctx.font = 'bold ' + Math.ceil(radius * 1.52) + 'px monospace';
                ctx.fillStyle = '#fff';
                ctx.fillText(national.category[0].toUpperCase(), bx, by);
            }
            ctx.restore();
        }

        // Level pips
        const lvl = (structure.level || 0) + 1;
        if (lvl > 1) {
            const dot = Math.max(1.35, Math.min(3, size * 0.105));
            for (let i = 0; i < lvl; i++) {
                ctx.fillStyle = '#ffcf70';
                ctx.strokeStyle = '#142434';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(x + (i - (lvl - 1) / 2) * dot * 2.7, y - size * 0.72, dot, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            }
        }

        if (!this._staticPass && isVisible && gameState)
            this.drawStatus(x, y, size, tile, structure, hp, maxHp, gameState);
    }

    drawStatus(x, y, size, tile, structure, hp, maxHp, gameState) {
        const { ctx } = this;
        if (hp < maxHp && maxHp > 0) {
            const barW = size * 1.2;
            const barH = 3;
            ctx.fillStyle = 'rgba(255,0,0,0.85)';
            ctx.fillRect(x - barW / 2, y + size * 0.6, barW, barH);
            ctx.fillStyle = hp / maxHp > 0.5 ? '#2ecc71' : '#ffcc00';
            ctx.fillRect(x - barW / 2, y + size * 0.6, barW * (hp / maxHp), barH);
        }

        this.drawIdleAnim(x, y, size, tile, structure, gameState);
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
        if (this.budget.idle && structure.stats?.chargeCap && structure.charge !== undefined) {
            const cap = gameState.chargeCapacity(tile);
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

        if (!this.budget.idle) return;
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
            if (this.budget.particles && Math.random() < 0.03) {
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
            const reach = gameState.displayRange(t);
            if (reach) {
                const col = s.damage ? 'rgba(255, 61, 0, 0.10)' : 'rgba(255, 255, 255, 0.08)';
                this.drawHexRing(t.q, t.r, reach, col);
            }
            const hoverInfR = t.structure._lockedRadius ?? s.radius;
            if (hoverInfR) {
                this.drawHexRing(t.q, t.r, hoverInfR, 'rgba(0, 229, 255, 0.08)');
            }
        }

        const tile = gameState.selectedTile;
        if (!tile?.structure) return;
        const s = tile.structure.stats;
        const reach = tile.owner === gameState.humanId ? gameState.displayRange(tile) : s.range;
        if (reach) {
            const color = s.damage ? 'rgba(255, 61, 0, 0.22)' : 'rgba(255, 255, 255, 0.18)';
            this.drawHexRing(tile.q, tile.r, reach, color);
        }
        if (tile.owner === gameState.humanId && s.damage && !tile.structure.target && !this.buildGhostType) {
            this.drawAimPreview(gameState, tile, reach);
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
            const lv = unitLevel(
                this.buildGhostType,
                this.buildGhostLevel ?? 0,
                gameState.players[gameState.humanId - 1].factionId
            );
            // Influence-radius structures show their inf-range ring.
            const auraTypes = new Set(['G', 'B', 'PT']);
            if (auraTypes.has(this.buildGhostType) && lv?.radius) {
                this.drawHexRing(tile.q, tile.r, lv.radius, 'rgba(0, 229, 255, 0.08)');
            }
            const source = {
                q: tile.q,
                r: tile.r,
                owner: gameState.humanId,
                structure: { type: this.buildGhostType, stats: lv, level: 0 },
            };
            const reach = gameState.displayRange(source);
            if (reach)
                this.drawHexRing(tile.q, tile.r, reach, lv?.damage ? 'rgba(255,154,92,.13)' : 'rgba(115,210,255,.15)');
            if (lv?.damage) this.drawAimPreview(gameState, source, reach);
        }
    }

    drawAimPreview(game, source, range) {
        const target = game.autoTarget(source, range);
        if (!target) return;
        const { grid, camera, ctx } = this;
        const screen = (t) => {
            const p = grid.hexToPixel(t.q, t.r);
            return camera.worldToScreen(p.x, p.y, this._cw, this._ch);
        };
        const a = screen(source),
            b = screen(target);
        ctx.save();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffcb74';
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        this.hexPath(b.x, b.y, grid.hexSize * camera.scale * 0.9);
        ctx.stroke();
        ctx.restore();
    }

    drawHexRing(centerQ, centerR, radius, fillColor) {
        const { ctx, camera, grid } = this;
        if (radius > grid.radius * 2) return;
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
                if (this.settings.contrast && Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr)) === radius) {
                    ctx.setLineDash([5, 2]);
                    ctx.lineWidth = 1.7;
                    ctx.strokeStyle = '#fff4a8';
                    ctx.stroke();
                }
            }
        }
        ctx.restore();
    }

    // ------------------------------------------------------------------ TARGETS
    drawAllTargetLines(gameState) {
        const { ctx, camera, grid } = this;
        const humanId = gameState.humanId;
        ctx.save();
        for (const tile of gameState._structureTiles) {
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

    // ------------------------------------------------------------------ PROJECTILES (per-type visuals)
    drawProjectiles(gameState) {
        const { ctx, camera } = this;
        const visible = selectShots(this, gameState);
        for (const p of visible) {
            const sp = camera.worldToScreen(p.x, p.y, this._cw, this._ch);
            const sc = camera.scale;

            if (p.interceptable === false) {
                ctx.save();
                ctx.translate(sp.x, sp.y);
                ctx.rotate(Math.PI / 4);
                ctx.strokeStyle = '#fff3c7';
                ctx.strokeRect(-5, -5, 10, 10);
                ctx.restore();
            }
            // Shots move in a straight line. Derive a short trail at draw time
            // instead of storing a moving array of points for every missile.
            if (this.budget.trails && p.trail && p.originX != null) {
                const dx = p.originX - p.x,
                    dy = p.originY - p.y;
                const f = Math.min(1, (p.speed * 9) / (Math.hypot(dx, dy) || 1)) * sc;
                ctx.globalAlpha = 0.46;
                ctx.strokeStyle = p.type === 'rocket' ? '#ffcf93' : p.color || '#fff';
                ctx.lineWidth = Math.max(1, 2 * sc);
                ctx.beginPath();
                ctx.moveTo(sp.x, sp.y);
                ctx.lineTo(sp.x + dx * f, sp.y + dy * f);
                ctx.stroke();
                ctx.globalAlpha = 1;
            }
            if (this.budget.light && p.type !== 'rocket' && p.type !== 'icbm') {
                ctx.fillStyle = p.color || '#fff';
                ctx.fillRect(sp.x - 2, sp.y - 2, 4, 4);
                continue;
            }

            // Projectile head
            ctx.save();
            if (p.type === 'rocket') {
                const angle = Math.atan2(p.targetY - p.y, p.targetX - p.x);
                ctx.translate(sp.x, sp.y);
                ctx.rotate(angle);
                const scale = Math.max(0.85, sc);
                ctx.scale(scale, scale);
                ctx.fillStyle = '#ff773c';
                ctx.beginPath();
                ctx.moveTo(-2, -2.5);
                ctx.lineTo(-13, 0);
                ctx.lineTo(-2, 2.5);
                ctx.fill();
                ctx.fillStyle = '#fff4d5';
                ctx.strokeStyle = '#162433';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(8, 0);
                ctx.lineTo(3, -2.2);
                ctx.lineTo(-3, -2.2);
                ctx.lineTo(-5, -4);
                ctx.lineTo(-5, 4);
                ctx.lineTo(-3, 2.2);
                ctx.lineTo(3, 2.2);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = p.color || '#ff6a00';
                ctx.fillRect(0, -2, 2, 4);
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
            if (sp.x < -6 || sp.x > this._cw + 6 || sp.y < -6 || sp.y > this._ch + 6) continue;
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
        this.hexPath(sp.x, sp.y, sz * 0.87);
        ctx.fillStyle = '#0a3749';
        ctx.fill();
        ctx.fillStyle = '#88fff7';
        paintMark(ctx, step.type, sp.x, sp.y, sz * 1.1);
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
        const marked = new Set();
        for (const ev of gameState.events) {
            if (ev.kind !== 'hit') continue;
            const tile = grid.getTile(ev.tile.q, ev.tile.r);
            if (!tile || marked.has(tile)) continue;
            const pos = grid.hexToPixel(tile.q, tile.r);
            const sp = camera.worldToScreen(pos.x, pos.y, this._cw, this._ch);
            const age = (now - ev.t) / 1500;
            if (age > 1 || sp.x < -80 || sp.x > this._cw + 80 || sp.y < -80 || sp.y > this._ch + 80) continue;
            marked.add(tile);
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
            if (!tile.lastDamageTime) continue;
            const timeSinceDmg = now - tile.lastDamageTime;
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

        // One ring per threatened hex. A short bearing points toward the
        // nearest inbound shot without tracing a path across the entire board.
        const threats = new Map();
        for (const p of gameState.projectiles) {
            if (p.owner === humanId || !p.targetQR) continue;
            const t = grid.getTile(p.targetQR.q, p.targetQR.r);
            if (t?.owner !== humanId) continue;
            const d = (p.targetX - p.x) ** 2 + (p.targetY - p.y) ** 2;
            if (!threats.has(t) || d < threats.get(t).d) threats.set(t, { p, d });
        }
        const pulse = this.budget.light ? 0.86 : 0.72 + Math.sin(this.time * 0.008) * 0.18;
        ctx.save();
        ctx.strokeStyle = '#ff8055';
        ctx.globalAlpha = pulse;
        ctx.lineWidth = 2;
        let arrows = this.budget.shots ? this.budget.warnings : 0;
        for (const { p, d } of threats.values()) {
            const { x, y } = camera.worldToScreen(p.targetX, p.targetY, this._cw, this._ch);
            if (x < -sz || y < -sz || x > this._cw + sz || y > this._ch + sz) continue;
            const radius = sz * 1.02;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, 2 * Math.PI);
            ctx.stroke();
            if (!arrows || d * camera.scale ** 2 < radius ** 2) continue;
            arrows--;
            const len = Math.sqrt(d),
                ux = (p.x - p.targetX) / len,
                uy = (p.y - p.targetY) / len;
            const tx = x + ux * radius,
                ty = y + uy * radius;
            ctx.beginPath();
            ctx.moveTo(tx + ux * 7 - uy * 4, ty + uy * 7 + ux * 4);
            ctx.lineTo(tx, ty);
            ctx.lineTo(tx + ux * 7 + uy * 4, ty + uy * 7 - ux * 4);
            ctx.stroke();
        }
        ctx.restore();
    }

    // ------------------------------------------------------------------ MINIMAP
    renderMinimap(miniCanvas, gameState) {
        const now = performance.now();
        if (this._miniViewport === this._viewport && now - this._miniAt < (this.budget.light ? 200 : 100)) return;
        this._miniAt = now;
        this._miniViewport = this._viewport;
        const mctx = miniCanvas.getContext('2d');
        const W = miniCanvas.width,
            H = miniCanvas.height;
        mctx.clearRect(0, 0, W, H);

        mctx.fillStyle = '#0a1a26';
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
                mctx.fillStyle = seaColor(depth);
                mctx.globalAlpha = 0.85;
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

        if (!this.budget.idle) return;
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
