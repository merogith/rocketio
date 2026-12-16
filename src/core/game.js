// ============================================================================
//  GAME — the authoritative simulation.
//
//  The Game class owns all mutable game state and advances it one frame at a
//  time. update() drives the major sections below (search the banners to jump):
//    UPDATE / TICK ........ gold income, missile production, militia, regen
//    SUPPLY ............... missile stockpiles vs consumption
//    FOG OF WAR ........... visibility + remembered enemy positions
//    DIPLOMACY ............ alliances, peace, co-victory
//    STRUCTURE TICK LOGIC . per-structure behaviour (factories, AA, auras)
//    FIRING ............... target selection, damage model, faction mechanics
//    PROJECTILES .......... movement, interception, impact resolution
//    VICTORY .............. per-mode win/lose evaluation
//
//  Has no DOM/Canvas dependencies, so it runs headless (see tests/smoke.test.js
//  and tools/balance-harness.html).
// ============================================================================
import { UNIT_STATS, COLORS, GAME_CONFIG, DIFFICULTY, DIPLOMACY, govGoldForDistance } from './constants.js';
import {
    FACTIONS,
    getFaction,
    getPlayerMods,
    getSpecialUnitLabelForPlayer,
    getFactionSignatureL3,
} from '../data/factions.js';
import { FACTION_UNIT_STATS, isFactionUnit, factionUnitCategory } from '../data/factionUnits.js';
import { Hex, mulberry32 } from './hexGrid.js';
import { SFX } from '../render/sfx.js';

function relKey(a, b) {
    const x = Math.min(a, b),
        y = Math.max(a, b);
    return `${x}:${y}`;
}

function intervalEff(tile) {
    if (!tile.maxHp) return 1;
    const ratio = tile.hp / tile.maxHp;
    if (ratio < 0.5) return 2;
    if (ratio < 1) return 1.25;
    return 1;
}

const ATTACK_TYPES = new Set(['RL', 'B', 'D', 'SU', 'M', 'AB', 'DDG', 'SSG']);
// Faction-unique units that attack — register the NAV/OFF/GND/DEF ones that fire.
for (const [tid, def] of Object.entries(FACTION_UNIT_STATS)) {
    const cat = def.category;
    if (cat === 'off' || cat === 'gnd' || cat === 'nav') ATTACK_TYPES.add(tid);
    // DEF faction units with rechargeInterval are intercept-class (handled like AAS); not attackers.
}
/** Structures that may be placed on owned water only (see `canBuildNavyOn`). */
const NAVY_BUILD_TYPES = new Set();
['DDG', 'AF', 'SSG', 'CV'].forEach((t) => NAVY_BUILD_TYPES.add(t));
// Add faction NAV units to the water-only set.
for (const [tid, def] of Object.entries(FACTION_UNIT_STATS)) {
    if (def.category === 'nav') NAVY_BUILD_TYPES.add(tid);
}
/** Faction-unique intercept structures (treated like AAS/AF for index + intercept hooks). */
const FACTION_INTERCEPT_TYPES = new Set();
for (const [tid, def] of Object.entries(FACTION_UNIT_STATS)) {
    if (def.levels?.[0]?.rechargeInterval) FACTION_INTERCEPT_TYPES.add(tid);
}

function isInfluencer(structure) {
    if (!structure) return false;
    if (structure.type === 'G') return true;
    if (structure.type === 'B') return true;
    if (structure.type === 'PT') return true;
    // M3 Militia HQ acts as a mini-influencer (has radius & influence stats)
    if (structure.type === 'M' && structure.stats?.radius) return true;
    return false;
}

function visionFor(stats) {
    return stats.vision ?? Math.max(stats.range || 0, stats.radius || 0, GAME_CONFIG.DEFAULT_VISION);
}

export class Game {
    constructor(grid) {
        this.grid = grid;
        this.players = [];
        this.projectiles = [];
        /** Refcount: enemy projectiles inbound to each human-owned hex (for UI threat rings without scanning all missiles). */
        this._incomingThreatHumanRef = new Map();
        /** Keys in `_incomingThreatHumanRef` with count ≥ 1 — renderer iterates this instead of all projectiles. */
        this.incomingThreatHumanHexKeys = new Set();
        this.particles = [];
        this.events = [];
        this.combatLog = [];
        this.lastTick = 0;
        this.tickRate = GAME_CONFIG.TICK_RATE_MS;
        this.playerCount = 0;
        this.gameTime = 0;
        this.speedMultiplier = 1;
        this.paused = false;

        this.selectedTile = null;
        this.isTargeting = false;
        this.currentTargetSource = null;
        this.mousePos = { x: 0, y: 0 };

        this.winner = null;
        this.defeated = new Set();
        this.humanId = 1;
        this.startTime = 0;

        this.screenShake = 0;
        this.supplyByPlayer = new Map();

        this.victoryConfig = { mode: 'conquest', param: null };
        this.aiDifficulty = 'normal';
        this.lastOwnDamageTile = null;

        this._structuresDirty = true;
        this._aasTiles = [];
        this._govTiles = [];
        this._structureTiles = [];
        this._l3BarracksTiles = [];
        this._l3GovTiles = [];
        this._d3JamTiles = [];
        this._govCount = [];

        // --- Diplomacy ---
        this.diplomacyEnabled = true;
        this.relations = {}; // relKey(a,b) -> { a, b, status, formedAt, lastRequestFrom, lastRequestAt, rejectedBy, rejectedAt }
        this.diploCooldowns = {}; // `${fromId}:${toId}` -> gameTime when they can send again
        this.metPlayers = {}; // playerId -> Set<otherId>
        this.coWinners = null; // array of playerIds on co-victory
        this.diploEvents = []; // transient events for UI: {kind, a, b, t}

        /** @type {{ missionId: number, mission: object, freezeEnemyAi?: boolean } | null} */
        this.campaign = null;
    }

    _rebuildStructureIndex() {
        this._aasTiles.length = 0;
        this._govTiles.length = 0;
        this._structureTiles.length = 0;
        this._l3BarracksTiles.length = 0;
        this._l3GovTiles.length = 0;
        this._d3JamTiles.length = 0;
        if (!this._l3PortTiles) this._l3PortTiles = [];
        this._l3PortTiles.length = 0;
        if (!this._aegisAuraTiles) this._aegisAuraTiles = [];
        this._aegisAuraTiles.length = 0;
        if (!this._ewTiles) this._ewTiles = [];
        this._ewTiles.length = 0;
        this._govCount = new Array(this.players.length).fill(0);
        for (const tile of this.grid.tiles.values()) {
            if (!tile.structure) continue;
            this._structureTiles.push(tile);
            if (
                tile.structure.type === 'AAS' ||
                tile.structure.type === 'AF' ||
                FACTION_INTERCEPT_TYPES.has(tile.structure.type)
            )
                this._aasTiles.push(tile);
            if (tile.structure.type === 'B' && tile.structure.level === 2) this._l3BarracksTiles.push(tile);
            if (tile.structure.type === 'G' && tile.structure.level === 2 && tile.owner) this._l3GovTiles.push(tile);
            if (tile.structure.type === 'D' && tile.structure.level === 2 && tile.structure.stats?.jamming)
                this._d3JamTiles.push(tile);
            // SU3 only jams enemies if its faction's signature L3 doctrine is the legacy "jam" id.
            // Faction-unique doctrines (USA shoot-scoot, RUS terminal, CHN saturation, etc.) replace jamming.
            if (
                tile.structure.type === 'SU' &&
                tile.structure.level === 2 &&
                tile.structure.stats?.signatureJam &&
                this._suSignatureId(tile) === 'jam'
            )
                this._d3JamTiles.push(tile);
            // ITA "aegis_aura": index L3 SU3 tiles owned by a faction whose signatureL3.id === 'aegis_aura'.
            if (
                tile.structure.type === 'SU' &&
                tile.structure.level === 2 &&
                this._suSignatureId(tile) === 'aegis_aura'
            ) {
                if (!this._aegisAuraTiles) this._aegisAuraTiles = [];
                this._aegisAuraTiles.push(tile);
            }
            if (tile.structure.type === 'PT' && tile.structure.level === 2 && tile.structure.stats?.navyAura)
                this._l3PortTiles.push(tile);
            if (tile.structure.type === 'EW') this._ewTiles.push(tile);
            if (tile.structure.type === 'G' && tile.owner) {
                this._govTiles.push(tile);
                this._govCount[tile.owner - 1] = (this._govCount[tile.owner - 1] || 0) + 1;
            }
        }
        this._structuresDirty = false;
    }

    _markStructuresDirty() {
        this._aiShared = null;
        this._structuresDirty = true;
    }

    _ensureIndex() {
        if (this._structuresDirty) this._rebuildStructureIndex();
    }

    /** True if `tile` (structure hex) lies within a friendly Lv3 Barracks influence radius (non-stacking). */
    _inFriendlyL3BarracksCommandAura(tile, ownerId) {
        if (!tile || !ownerId) return false;
        this._ensureIndex();
        for (const bTile of this._l3BarracksTiles) {
            if (bTile.owner !== ownerId) continue;
            const s = bTile.structure;
            const r = s._lockedRadius ?? s.stats.radius ?? 0;
            if (Hex.distance(tile, bTile) <= r) return true;
        }
        return false;
    }

    /**
     * @returns {string|null} the faction signature L3 id (e.g. 'shoot_scoot') for an SU tile's owner,
     * or null if tile is not an SU. Independent of level — caller must also check `level === 2`.
     */
    _suSignatureId(tile) {
        if (!tile?.structure || tile.structure.type !== 'SU' || !tile.owner) return null;
        const p = this.players?.[tile.owner - 1];
        if (!p) return null;
        return getFactionSignatureL3(p.factionId ?? 0)?.id || null;
    }

    /**
     * True if `defTile` lies within 3 hex of any friendly Lv3 ITA Signature ("Aegis Aura").
     * Non-stacking; used to reduce projectile damage on impact.
     */
    _inFriendlyAegisAura(defTile, ownerId) {
        if (!defTile || !ownerId) return false;
        this._ensureIndex();
        const list = this._aegisAuraTiles || [];
        if (list.length === 0) return false;
        for (const t of list) {
            if (t.owner !== ownerId) continue;
            if (Hex.distance(defTile, t) <= 3) return true;
        }
        return false;
    }

    /**
     * Best (smallest) DR multiplier from any friendly faction structure with `drAura` whose
     * `drAuraRange` covers `defTile`. Non-stacking — only the strongest source applies.
     */
    _friendlyDrAuraMult(defTile, ownerId) {
        if (!defTile || !ownerId) return 1;
        this._ensureIndex();
        let best = 1;
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId || !t.structure) continue;
            const stats = t.structure.stats;
            if (!stats?.drAura || !stats?.drAuraRange) continue;
            if (Hex.distance(defTile, t) > stats.drAuraRange) continue;
            if (stats.drAura < best) best = stats.drAura;
        }
        return best;
    }

    /** True if `targetTile` lies within ANY friendly Gov / Barracks / Port / M3 influence radius (own territory test). */
    _inOwnInfluenceTerritory(targetTile, ownerId) {
        if (!targetTile || !ownerId) return false;
        this._ensureIndex();
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId) continue;
            if (!isInfluencer(t.structure)) continue;
            const r = t.structure._lockedRadius ?? t.structure.stats?.radius ?? 0;
            if (r <= 0) continue;
            if (Hex.distance(targetTile, t) <= r) return true;
        }
        return false;
    }

    /** True if `targetTile` currently holds an enemy navy structure (DDG/AF/SSG) from `ownerId`'s perspective. */
    _isEnemyNavyTarget(targetTile, ownerId) {
        return !!(
            targetTile?.structure &&
            targetTile.owner &&
            targetTile.owner !== ownerId &&
            !this.areAllied(targetTile.owner, ownerId) &&
            NAVY_BUILD_TYPES.has(targetTile.structure.type)
        );
    }

    /**
     * Best (lowest) EW jammer damage multiplier covering `defTile` for `ownerId`. Non-stacking.
     * Returns `{ mult, cancelChance }` — caller decides whether to roll cancel and how to apply mult.
     * Only applies to interceptable projectile types (rocket / airstrike / navy / cruise / drone).
     */
    _ewCoverageFor(defTile, ownerId) {
        if (!defTile || !ownerId) return null;
        this._ensureIndex();
        const list = this._ewTiles;
        if (!list || list.length === 0) return null;
        let bestMult = 1;
        let bestCancel = 0;
        for (const t of list) {
            if (t.owner !== ownerId || t.contested) continue;
            const r = t.structure.stats?.range ?? 0;
            if (Hex.distance(defTile, t) > r) continue;
            const mult = t.structure.stats?.ewDmgMult ?? 1;
            if (mult < bestMult) bestMult = mult;
            const c = t.structure.stats?.ewCancelChance ?? 0;
            if (c > bestCancel) bestCancel = c;
        }
        if (bestMult >= 1 && bestCancel <= 0) return null;
        return { mult: bestMult, cancelChance: bestCancel };
    }

    /** Count friendly Ports anywhere on the map (for PT3 "Free Trade" stacking). */
    _countFriendlyPorts(ownerId) {
        this._ensureIndex();
        let n = 0;
        for (const t of this._structureTiles) {
            if (t.owner === ownerId && t.structure?.type === 'PT') n++;
        }
        return n;
    }

    /** Land or near-shore water (≤3 of land) — count toward economy tileCount, earn Gov/M3 gold. */
    _incomeTileEligible(tile) {
        if (!tile) return false;
        if (tile.buildable) return true;
        return !!tile.shoreIncome;
    }

    /** Open sea (no Gov gold) — any non-buildable tile that is not shore-income. */
    _deepSeaTile(tile) {
        return tile && !tile.buildable && !tile.shoreIncome;
    }

    /** True for water hexes (navy will build on these only, not on land). */
    isSeaTile(tile) {
        return !!(tile && !tile.buildable);
    }

    /** Coastal land — buildable tile with at least one neighboring water tile. Ports build only on these. */
    isCoastalLand(tile) {
        if (!tile || !tile.buildable) return false;
        const h = new Hex(tile.q, tile.r);
        for (const n of h.getNeighbors()) {
            const nt = this.grid.getTile(n.q, n.r);
            if (nt && !nt.buildable) return true;
        }
        return false;
    }

    /** Place restriction for a Port: coastal land you own (or claim during build) and not contested. */
    canBuildPortOn(tile, ownerId) {
        if (!tile || !ownerId) return false;
        if (!this.isCoastalLand(tile)) return false;
        if (tile.contested) return false;
        if (tile.structure) return false;
        return tile.owner === ownerId;
    }

    /**
     * Future navy: place on owned water only (influence-claimed), not contested.
     * When you add a sea unit, call `registerNavyBuildType('N')` from game.js and use that type in build.
     */
    canBuildNavyOn(tile, ownerId) {
        if (!this.isSeaTile(tile) || !ownerId) return false;
        if (tile.contested) return false;
        return tile.owner === ownerId;
    }

    _buildGovGoldSources() {
        const out = [];
        for (const tile of this.grid.tiles.values()) {
            if (!tile.owner || tile.contested) continue;
            const s = tile.structure;
            if (!s) continue;
            const isGov = s.type === 'G';
            const isMilitiaHQ = s.type === 'M' && s.stats?.radius && s.stats?.goldPerTile;
            if (!isGov && !isMilitiaHQ) continue;
            if (isGov && tile.govWarmupUntil && this.gameTime < tile.govWarmupUntil) continue;
            const r = s._lockedRadius ?? s.stats.radius;
            if (isGov) {
                out.push({ kind: 'G', tile, owner: tile.owner, radius: r, level: s.level });
            } else {
                out.push({ kind: 'M', tile, owner: tile.owner, radius: r, mGold: s.stats.goldPerTile || 0 });
            }
        }
        return out;
    }

    /**
     * Port income sources — Ports project trade gold onto owned shore + open-sea tiles in radius.
     * PT3 "Free Trade": L3 Port income is multiplied by (1 + 0.05 × OTHER friendly Ports), capped at +20%.
     */
    _buildPortGoldSources() {
        const out = [];
        // Pre-count Ports per owner for the L3 "Free Trade" stacking bonus.
        const portsByOwner = new Map();
        for (const tile of this.grid.tiles.values()) {
            if (!tile.owner || tile.contested) continue;
            const s = tile.structure;
            if (!s || s.type !== 'PT') continue;
            portsByOwner.set(tile.owner, (portsByOwner.get(tile.owner) || 0) + 1);
        }
        for (const tile of this.grid.tiles.values()) {
            if (!tile.owner || tile.contested) continue;
            const s = tile.structure;
            if (!s || s.type !== 'PT') continue;
            let rate = s.stats?.seaGoldPerTile || 0;
            if (rate <= 0) continue;
            const r = s._lockedRadius ?? s.stats.radius ?? 0;
            if (s.level === 2) {
                const others = Math.max(0, (portsByOwner.get(tile.owner) || 1) - 1);
                const bonus = Math.min(
                    GAME_CONFIG.PORT_L3_TRADE_CAP,
                    others * GAME_CONFIG.PORT_L3_TRADE_PER_OTHER_PORT
                );
                rate *= 1 + bonus;
            }
            out.push({ tile, owner: tile.owner, radius: r, rate });
        }
        return out;
    }

    /** Extra $/s a sea (shore or deep) tile earns from overlapping friendly Ports. Diminishing across Ports. */
    _stackedPortSeaIncome(tile, portSources) {
        if (!tile || !tile.owner || tile.contested) return 0;
        if (tile.buildable) return 0; // Ports only boost water tiles
        const effs = [];
        for (const p of portSources) {
            if (p.owner !== tile.owner) continue;
            if (Hex.distance(tile, p.tile) > p.radius) continue;
            effs.push(p.rate);
        }
        if (effs.length === 0) return 0;
        effs.sort((a, b) => b - a);
        let bonus = 0;
        for (let i = 0; i < effs.length; i++) bonus += effs[i] / 2 ** i;
        const isAi = this.players[tile.owner - 1]?.bot;
        const diffMult = isAi ? (this._difficulty || DIFFICULTY.normal).goldMult : 1;
        const gm = this.getPlayerModsForOwner(tile.owner).goldMult;
        return bonus * diffMult * gm;
    }

    /** $/s the tile owner would earn from Gov/M3/Port overlap (includes AI income mult). */
    previewGoldPerSecOnTile(tile) {
        if (!tile || !tile.owner || tile.contested) return 0;
        if (this._incomeTileEligible(tile)) {
            // Land or shore-water — Gov/M3 income (Ports also boost shore here).
            const govGold = this._stackedTileGovIncome(tile, this._buildGovGoldSources());
            const portGold = this._stackedPortSeaIncome(tile, this._buildPortGoldSources());
            return govGold + portGold;
        }
        if (this._deepSeaTile(tile)) {
            // Open sea — flat sea-trade base + port boost.
            const base = GAME_CONFIG.SEA_TRADE_GOLD_PER_TILE_TICK;
            const isAi = this.players[tile.owner - 1]?.bot;
            const diffMult = isAi ? (this._difficulty || DIFFICULTY.normal).goldMult : 1;
            const gm = this.getPlayerModsForOwner(tile.owner).goldMult;
            const baseGold = base * diffMult * gm;
            const portGold = this._stackedPortSeaIncome(tile, this._buildPortGoldSources());
            return baseGold + portGold;
        }
        return 0;
    }

    _stackedTileGovIncome(tile, sources) {
        if (!tile.owner) return 0;
        if (tile.contested) return 0;
        const isAi = this.players[tile.owner - 1]?.bot;
        const mult = isAi ? (this._difficulty || DIFFICULTY.normal).goldMult : 1;
        const effs = [];
        for (const g of sources) {
            if (g.owner !== tile.owner) continue;
            const d = Hex.distance(tile, g.tile);
            if (d > g.radius) continue;
            const rate = g.kind === 'M' ? g.mGold : govGoldForDistance(g.level, d);
            if (rate > 0) effs.push(rate);
        }
        if (effs.length === 0) return 0;
        effs.sort((a, b) => b - a);
        let bonus = 0;
        for (let i = 0; i < effs.length; i++) bonus += effs[i] / 2 ** i;
        bonus *= mult;
        if (bonus > 0 && this._inFriendlyG3GoldAura(tile, tile.owner)) {
            bonus *= GAME_CONFIG.GOV_L3_GOLD_AURA_MULT;
        }
        // L3 Trade Hub "Trade Network": passive +5% (per L3 TH, capped) Gov-gold buff for the owner.
        if (bonus > 0) {
            const thBoost = this._tradeHubGovBonusFor(tile.owner);
            if (thBoost > 0) bonus *= 1 + thBoost;
        }
        const gm = this.getPlayerModsForOwner(tile.owner).goldMult;
        return bonus * gm;
    }

    /** Sum of `tradeGovBonus` from all friendly L3 Trade Hubs (capped at 20% to keep snowball bounded). */
    _tradeHubGovBonusFor(ownerId) {
        if (!ownerId) return 0;
        this._ensureIndex();
        let b = 0;
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId || t.contested) continue;
            if (t.structure?.type !== 'TH' || t.structure.level !== 2) continue;
            b += t.structure.stats?.tradeGovBonus || 0;
        }
        return Math.min(0.2, b);
    }

    /** Navy structure tile within a friendly Lv3 Port radius (non-stacking — used for navy damage/fire-rate buff). */
    _inFriendlyL3PortAura(tile, ownerId) {
        if (!tile || !ownerId) return false;
        this._ensureIndex();
        const ports = this._l3PortTiles || [];
        for (const pTile of ports) {
            if (pTile.owner !== ownerId) continue;
            const s = pTile.structure;
            const r = s._lockedRadius ?? s.stats.radius ?? 0;
            if (Hex.distance(tile, pTile) <= r) return true;
        }
        return false;
    }

    /** Owned land tile earning gov gold: within a friendly Lv3 Government radius (non-stacking mult in tick). */
    _inFriendlyG3GoldAura(tile, ownerId) {
        if (!tile || !ownerId) return false;
        this._ensureIndex();
        for (const gTile of this._l3GovTiles) {
            if (gTile.owner !== ownerId) continue;
            const s = gTile.structure;
            const r = s._lockedRadius ?? s.stats.radius ?? 0;
            if (Hex.distance(tile, gTile) <= r) return true;
        }
        return false;
    }

    getPlayerModsForOwner(ownerId) {
        const p = this.players[ownerId - 1];
        if (!p || this.training || this.campaign) {
            return {
                goldMult: 1,
                effMult: 1,
                mfMult: 1,
                dealtMult: 1,
                takenMult: 1,
                outSupplyMult: 1,
                startMissiles: 0,
            };
        }
        return getPlayerMods(p.factionId ?? 0, p.leaderIdx ?? 0);
    }

    /**
     * >1 = slower fire when debuffed. Combines Drone L3 and Signature L3 in range; takes the stronger (higher) slow.
     */
    _enemyJamRechargeMult(tile) {
        if (!tile?.structure) return 1;
        const t = tile.structure.type;
        if (
            t !== 'RL' &&
            t !== 'AB' &&
            t !== 'B' &&
            t !== 'M' &&
            t !== 'D' &&
            t !== 'SU' &&
            t !== 'AAS' &&
            t !== 'DDG' &&
            t !== 'SSG' &&
            t !== 'AF'
        ) {
            return 1;
        }
        const owner = tile.owner;
        if (!owner) return 1;
        this._ensureIndex();
        if (t === 'AAS' && this._d3JamTiles.length && this._patriotAasBonus(tile, owner).protected) return 1;
        let best = 1;
        for (const dTile of this._d3JamTiles) {
            if (!dTile.owner || dTile.owner === owner) continue;
            if (this.areAllied(dTile.owner, owner)) continue;
            const r = dTile.structure.stats.range ?? 0;
            if (Hex.distance(tile, dTile) > r) continue;
            const st = dTile.structure;
            if (st.type === 'D' && st.level === 2 && st.stats?.jamming) {
                best = Math.max(best, GAME_CONFIG.DRONE_L3_RECHARGE_DEBUFF_MULT);
            } else if (
                st.type === 'SU' &&
                st.level === 2 &&
                st.stats?.signatureJam &&
                this._suSignatureId(dTile) === 'jam'
            ) {
                best = Math.max(best, GAME_CONFIG.SIGNATURE_L3_RECHARGE_DEBUFF_MULT);
            }
        }
        return best;
    }

    /** Non–MF3 factory tile adjacent to a different friendly MF3 gets production mult (used in MF tick). */
    _mfNeighborOfFriendlyMF3(tile) {
        const h = new Hex(tile.q, tile.r);
        for (const n of h.getNeighbors()) {
            const nt = this.grid.getTile(n.q, n.r);
            if (!nt?.structure || nt.structure.type !== 'MF' || nt.owner !== tile.owner) continue;
            if (nt.q === tile.q && nt.r === tile.r) continue;
            if (nt.structure.level === 2) return true;
        }
        return false;
    }

    // Militia cap: MILITIA_BASE_CAP with one Gov; +MILITIA_PER_EXTRA_GOV per additional Gov.
    militiaCap(player) {
        this._ensureIndex();
        const govs = this._govCount[player.id - 1] || 0;
        return GAME_CONFIG.MILITIA_BASE_CAP + Math.max(0, govs - 1) * GAME_CONFIG.MILITIA_PER_EXTRA_GOV;
    }

    start(playerCount = 4, humanName = 'COMMANDER', victoryConfig = null, startOptions = {}) {
        this.playerCount = playerCount;
        this.humanName = humanName;
        const opt = startOptions && typeof startOptions === 'object' ? startOptions : {};
        this.training = !!opt.training;
        const humanFactionId = opt.humanFactionId != null ? opt.humanFactionId | 0 : 0;
        const humanLeaderIdx = opt.humanLeaderIdx != null ? opt.humanLeaderIdx | 0 : 0;
        this.players = [];
        this.projectiles = [];
        this._incomingThreatHumanRef.clear();
        this.incomingThreatHumanHexKeys.clear();
        this._lastIncomingLog = new Map();
        this._lastLowGoldLog = 0;
        this.particles = [];
        this.events = [];
        this.combatLog = [];
        this.winner = null;
        this.defeated = new Set();
        this.gameTime = 0;
        this.startTime = 0;
        this.lastTick = 0;
        this.stepIndex = 0;
        this._frameUnits = 0;
        this._lastRealTime = null;
        this.draw = false;
        this.random = mulberry32(this.grid.seed ^ 0x72696f);
        this.aiRandom = mulberry32(this.grid.seed ^ 0x626f74);
        this.speedMultiplier = 1;
        this.paused = false;

        if (victoryConfig) this.victoryConfig = victoryConfig;
        if (this.victoryConfig.mode === 'last_stand') this.diplomacyEnabled = false;

        const diff = DIFFICULTY[this.aiDifficulty] || DIFFICULTY.normal;
        this._difficulty = diff;

        this.relations = {};
        this.diploCooldowns = {};
        this.metPlayers = {};
        this.coWinners = null;
        this.diploEvents = [];

        const factions = mulberry32(this.grid.seed ^ 0x613b),
            leaders = mulberry32(this.grid.seed ^ 0x713b),
            plans = mulberry32(this.grid.seed ^ 0x8981);
        for (let i = 1; i <= playerCount; i++) {
            const seat = opt.seats?.[i - 1];
            const isAi = seat ? seat.bot === true : i !== this.humanId;
            const startGold = GAME_CONFIG.STARTING_GOLD + (isAi ? diff.startGoldDelta : 0);
            const factionId =
                seat?.factionId ??
                (isAi ? Math.floor(factions() * FACTIONS.length) : ((humanFactionId % 14) + 14) % 14);
            const leaderIdx = seat?.leaderIdx ?? (isAi ? Math.floor(leaders() * 3) : ((humanLeaderIdx % 3) + 3) % 3);
            const m0 = this.training ? { startMissiles: 0 } : getPlayerMods(factionId, leaderIdx);
            this.players.push({
                id: i,
                name: seat?.name ?? (i === this.humanId ? humanName : `CPU-${i}`),
                bot: isAi,
                opening: seat?.opening ?? Math.floor(plans() * 2),
                gold: startGold,
                missiles: GAME_CONFIG.STARTING_MISSILES + (m0.startMissiles | 0),
                goldRate: 0,
                tileCount: 0,
                /** Owned open-sea hexes (excludes shore — those count in tileCount). */
                seaTileCount: 0,
                units: { M: 0 },
                fogVisible: new Set(),
                fogExplored: new Set(),
                memory: new Map(),
                doctrine: null,
                nextAiAction: 0,
                nextDiploAction: 0,
                portrait: this._buildPortrait(i, i === this.humanId ? humanName : `CPU-${i}`),
                factionId,
                leaderIdx,
                stats: {
                    structuresBuilt: 0,
                    structuresDestroyed: 0,
                    structuresLost: 0,
                    goldEarned: 0,
                    goldSpent: 0,
                    damageDealt: 0,
                    damageTaken: 0,
                    peakTiles: 0,
                    missilesIntercepted: 0,
                },
            });
            this.metPlayers[i] = new Set();
        }

        const starts = this.grid.findSpawnPoints(playerCount);
        const reserved = new Set();
        const pairs = starts.map((start) => [
            this.grid.getTile(start.q, start.r),
            this.grid.getTile(start.factory.q, start.factory.r),
        ]);
        for (const tile of pairs.flat()) {
            if (!tile?.buildable || tile.structure || reserved.has(tile))
                throw new Error('Invalid or occupied starting position');
            reserved.add(tile);
        }
        if (pairs.length !== playerCount) throw new Error('Incomplete starting positions');
        pairs.forEach(([capital, factory], i) => {
            const id = i + 1;
            capital.owner = id;
            if (!this.buildStructure(capital, 'G', id, GAME_CONFIG.STARTER_GOV_LEVEL, true, true))
                throw new Error('Capital placement failed');
            factory.owner = id;
            if (!this.buildStructure(factory, 'MF', id, 0, true, true)) throw new Error('Factory placement failed');
        });

        this.startTime = this.gameTime;
        this.updateBorders();
        this.recomputeFog();
        this.recomputeSupply();
        this.tick();
    }

    _buildPortrait(playerId, name) {
        const glyph = DIPLOMACY.PORTRAIT_GLYPHS[(playerId - 1) % DIPLOMACY.PORTRAIT_GLYPHS.length];
        const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
        return { glyph, initial, colorKey: `PLAYER${playerId}` };
    }

    _landTileCountForVictory() {
        let n = this.grid.landTileCount || 0;
        if (n > 0) return n;
        for (const t of this.grid.tiles.values()) {
            if (t.buildable) n++;
        }
        return Math.max(1, n);
    }

    // ========================================================================
    //  UPDATE / TICK
    // ========================================================================
    get ended() {
        return this.winner != null || this.draw || this.defeated.has(this.humanId);
    }

    get paused() {
        return this._paused;
    }

    set paused(value) {
        // No update callbacks may arrive while the tab is hidden.
        if (value !== this._paused) this._lastRealTime = null;
        this._paused = value;
    }

    // One simulation step per 1/60 s preserves the original 60 Hz travel times.
    // Accumulate in 1/60 ms units to avoid drift across different refresh rates.
    update(time, onStep) {
        if (this.paused || this.ended) return;
        const elapsed = Math.max(0, time - (this._lastRealTime ?? time));
        this._lastRealTime = time;
        this._frameUnits += elapsed * 60 * this.speedMultiplier;
        const steps = Math.min(GAME_CONFIG.MAX_STEPS_PER_FRAME, Math.floor((this._frameUnits + 1e-6) / 1000));
        for (let i = 0; i < steps && !this.ended && !this.paused; i++) {
            this._frameUnits -= 1000;
            this.stepIndex++;
            this.gameTime = (this.stepIndex * 1000) / 60;
            if (this.gameTime - this.lastTick >= this.tickRate) {
                this.lastTick += this.tickRate;
                this.tick();
                if (this.ended) break;
            }
            this.updateProjectiles();
            this.updateStructures();
            this.updateParticles();
            this.pruneEvents();
            if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - 0.6);
            if (!this.campaign?.freezeEnemyAi) onStep?.(this, this.gameTime);
        }
    }

    tick() {
        const landCounts = new Array(this.players.length).fill(0);
        const counts = new Array(this.players.length).fill(0);
        const seaCounts = new Array(this.players.length).fill(0);
        const goldRates = new Array(this.players.length).fill(0);

        const govSources = this._buildGovGoldSources();
        const portSources = this._buildPortGoldSources();

        for (const tile of this.grid.tiles.values()) {
            if (tile.contested) continue;
            if (!tile.owner) continue;
            const oi = tile.owner - 1;
            if (this._incomeTileEligible(tile)) {
                counts[oi]++;
                if (tile.buildable) landCounts[oi]++;
                let bonus = this._stackedTileGovIncome(tile, govSources);
                // Port also pays on owned shore-water tiles (not on pure-land tiles).
                if (!tile.buildable) bonus += this._stackedPortSeaIncome(tile, portSources);
                if (bonus > 0) {
                    this.players[oi].gold += bonus;
                    this.players[oi].stats.goldEarned += bonus;
                    goldRates[oi] += bonus;
                }
            } else if (this._deepSeaTile(tile)) {
                seaCounts[oi]++;
                let income = 0;
                const stRate = GAME_CONFIG.SEA_TRADE_GOLD_PER_TILE_TICK;
                if (stRate > 0) {
                    const isAi = this.players[tile.owner - 1]?.bot;
                    const diffMult = isAi ? (this._difficulty || DIFFICULTY.normal).goldMult : 1;
                    const gm = this.getPlayerModsForOwner(tile.owner).goldMult;
                    income += stRate * gm * diffMult;
                }
                income += this._stackedPortSeaIncome(tile, portSources);
                if (income > 0) {
                    this.players[oi].gold += income;
                    this.players[oi].stats.goldEarned += income;
                    goldRates[oi] += income;
                }
            }
        }

        // Trade Hub income — network-based gold. Pays per friendly Gov on the map (other than self
        // co-located Govs) and (L3) per friendly Port. L3 also passively buffs all your other Govs
        // through `_thL3GovBonus()` which the per-tile gov gold loop above queries — see helper.
        const thByOwner = new Map();
        for (const tile of this.grid.tiles.values()) {
            if (!tile.structure || tile.structure.type !== 'TH') continue;
            if (!tile.owner || tile.contested) continue;
            if (!thByOwner.has(tile.owner)) thByOwner.set(tile.owner, []);
            thByOwner.get(tile.owner).push(tile);
        }
        if (thByOwner.size > 0) {
            // Pre-count friendly Govs / Ports per owner (Trade Hubs scale with the wider empire).
            const govCount = new Array(this.players.length).fill(0);
            const ptCount = new Array(this.players.length).fill(0);
            for (const tile of this.grid.tiles.values()) {
                if (!tile.owner || tile.contested || !tile.structure) continue;
                if (tile.structure.type === 'G') govCount[tile.owner - 1]++;
                else if (tile.structure.type === 'PT') ptCount[tile.owner - 1]++;
            }
            for (const [ownerId, hubs] of thByOwner) {
                const oi = ownerId - 1;
                const others = Math.max(0, govCount[oi] - 1); // count Govs OTHER than the owner's first
                const ports = ptCount[oi];
                const gm = this.getPlayerModsForOwner(ownerId).goldMult ?? 1;
                const isAi = this.players[ownerId - 1]?.bot;
                const diffMult = isAi ? (this._difficulty || DIFFICULTY.normal).goldMult : 1;
                for (const t of hubs) {
                    const st = t.structure.stats;
                    const income =
                        (st.tradeBase + st.tradePerGov * others + (st.tradePerPort || 0) * ports) * gm * diffMult;
                    if (income > 0) {
                        this.players[oi].gold += income;
                        this.players[oi].stats.goldEarned += income;
                        goldRates[oi] += income;
                    }
                }
            }
        }

        // ── Faction-unique ECO income ─────────────────────────────────────
        // Iterates structures once; per-flag income added to the owner.
        const tickSec = this.tickRate / 1000;
        for (const tile of this.grid.tiles.values()) {
            if (!tile.owner || tile.contested || !tile.structure) continue;
            if (!isFactionUnit(tile.structure.type)) continue;
            const stats = tile.structure.stats;
            const owner = tile.owner;
            const oi = owner - 1;
            const isAi = this.players[owner - 1]?.bot;
            const diffMult = isAi ? (this._difficulty || DIFFICULTY.normal).goldMult : 1;
            const gm = this.getPlayerModsForOwner(owner).goldMult ?? 1;
            let added = 0;
            // Flat gold/s.
            if (stats.flatGoldPerSec) {
                added += stats.flatGoldPerSec * tickSec * gm * diffMult;
            }
            // Treasury %/s (USA Wall Street).
            if (stats.treasuryGoldPctPerSec) {
                const cap = stats.treasuryGoldCap ?? Infinity;
                const raw = (this.players[oi].gold || 0) * stats.treasuryGoldPctPerSec;
                added += Math.min(cap * tickSec, raw * tickSec) * gm * diffMult;
            }
            // Time-scaled gold (Finland Sisu Reserve Depot).
            if (stats.timeScaledGoldBase != null) {
                const mins = Math.max(0, this.gameTime / 60000);
                const rate = stats.timeScaledGoldBase + stats.timeScaledGoldPerMin * mins;
                const capped = Math.min(stats.timeScaledGoldCap || rate, rate);
                added += capped * tickSec * gm * diffMult;
            }
            // Sea-tile income (Indonesia Garuda Spice Wharf).
            if (stats.seaTileGoldRate && stats.seaTileGoldRadius) {
                let seaTiles = 0;
                for (const t2 of this.grid.tiles.values()) {
                    if (t2.buildable) continue;
                    if (Hex.distance(tile, t2) <= stats.seaTileGoldRadius) seaTiles++;
                }
                const rate = Math.min(stats.seaTileGoldCap || Infinity, seaTiles * stats.seaTileGoldRate);
                added += rate * tickSec * gm * diffMult;
            }
            // Kill-bonus gold (Poland Husaria) — drained from a queue maintained on kill.
            if (stats.killBonusGold && tile.structure._pendingKillGold) {
                added += tile.structure._pendingKillGold;
                tile.structure._pendingKillGold = 0;
            }
            if (added > 0) {
                // SUI Alpine Vault: 60% of this structure's income is stored in a per-vault pool, capped at vaultCap.
                if (stats.vaultCap) {
                    const cur = tile.structure._vaultStored || 0;
                    const toVault = Math.min(stats.vaultCap - cur, added * 0.6);
                    if (toVault > 0) {
                        tile.structure._vaultStored = cur + toVault;
                        added -= toVault;
                        if (tile.structure._vaultStored >= stats.vaultCap) {
                            added += tile.structure._vaultStored;
                            tile.structure._vaultStored = 0;
                        }
                    }
                }
                this.players[oi].gold += added;
                this.players[oi].stats.goldEarned += added;
                goldRates[oi] += added / tickSec;
            }
            // Sanctions Bazaar martyrdom: at <50% HP, generate 1 missile per stats.martyrMissileMs.
            if (stats.martyrMissileMs && tile.maxHp > 0 && tile.hp / tile.maxHp < 0.5) {
                const last = tile.structure._lastMartyrMs || 0;
                if (this.gameTime - last >= stats.martyrMissileMs) {
                    this.players[oi].missiles = (this.players[oi].missiles || 0) + 1;
                    tile.structure._lastMartyrMs = this.gameTime;
                }
            }
        }

        // ── Faction repair-aura (Japan Logistics, Vietnam Tunnel Node, Indonesia Island Fort L3) ──
        for (const tile of this.grid.tiles.values()) {
            if (!tile.structure || !tile.owner || tile.contested) continue;
            const stats = tile.structure.stats;
            if (stats.regenSelf) tile.hp = Math.min(tile.maxHp, tile.hp + stats.regenSelf * tickSec);
            if (!stats.repairAura || !stats.repairAuraRange) continue;
            const heal = stats.repairAura * tickSec;
            if (heal <= 0) continue;
            const h = new Hex(tile.q, tile.r);
            for (let dq = -stats.repairAuraRange; dq <= stats.repairAuraRange; dq++) {
                for (let dr = -stats.repairAuraRange; dr <= stats.repairAuraRange; dr++) {
                    const target = this.grid.getTile(h.q + dq, h.r + dr);
                    if (!target || target.owner !== tile.owner || !target.structure) continue;
                    if (Hex.distance(tile, target) > stats.repairAuraRange) continue;
                    if (target.hp >= target.maxHp) continue;
                    target.hp = Math.min(target.maxHp, target.hp + heal);
                }
            }
        }

        this._ensureIndex();
        for (const t of this._structureTiles) {
            const cfg = t.structure.stats.timeScaleHpRange;
            if (cfg) {
                const max = Math.floor(
                    t.structure.stats.hp * (1 + Math.min(cfg.cap, (cfg.hpPerMin * this.gameTime) / 60000))
                );
                t.hp = Math.min(max, t.hp + Math.max(0, max - t.maxHp));
                t.maxHp = max;
            }
        }
        // HP regen — base 0.8%/s, with G3 "Capitol" 2× aura, FIN sisu 2× self, and M3 "Insurgency" allowing regen while contested.
        const now = this.gameTime;
        for (const tile of this.grid.tiles.values()) {
            if (!tile.structure || !tile.owner) continue;
            // M3 Lv3 "Insurgency" may regen even while its tile is contested.
            const isM3 = tile.structure.type === 'M' && tile.structure.level === 2 && tile.structure.stats?.radius;
            if (tile.contested && !(GAME_CONFIG.MILITIA_HQ_L3_OPERATES_CONTESTED && isM3)) continue;
            if (tile.hp >= tile.maxHp) continue;
            if (now - (tile.lastDamageTime || 0) < GAME_CONFIG.REGEN_COOLDOWN_MS) continue;
            let mult = 1;
            if (this._inFriendlyG3GoldAura(tile, tile.owner)) {
                // Capitol aura: any tile in friendly G3 radius (gold + regen shared boundary). Non-stacking.
                mult *= GAME_CONFIG.GOV_L3_REGEN_AURA_MULT;
            }
            if (tile.structure.type === 'SU' && tile.structure.level === 2 && this._suSignatureId(tile) === 'sisu') {
                mult *= 2;
            }
            tile.hp = Math.min(
                tile.maxHp,
                tile.hp + tile.maxHp * GAME_CONFIG.HP_REGEN_RATE * mult + (tile.structure.stats.lakePatrolRegen || 0)
            );
        }

        this.players.forEach((p, i) => {
            p.landCount = landCounts[i];
            p.tileCount = counts[i];
            p.seaTileCount = seaCounts[i];
            p.goldRate = goldRates[i];
            if (counts[i] > p.stats.peakTiles) p.stats.peakTiles = counts[i];
        });

        this.recomputeFog();
        this.recomputeSupply();
        this.checkVictory();

        // Low-gold warning: telegraphs an economy problem so new players know they're starving.
        const human = this.players[this.humanId - 1];
        if (human) {
            const cheapestBuild = 135; // militia, the floor cost
            if (human.gold < cheapestBuild && (human.goldRate || 0) < 1.5) {
                if (this.gameTime - (this._lastLowGoldLog || 0) > 20000) {
                    this._lastLowGoldLog = this.gameTime;
                    this.logEvent(
                        null,
                        this.humanId,
                        'low-gold',
                        `Low gold ($${Math.floor(human.gold)}) — build a Gov or capture territory`
                    );
                }
            }
        }
    }

    // ========================================================================
    //  RUSH BUILD: spend gold to skip remaining build cooldown on a structure.
    //  Pace lever — lets you decide between waiting for free and paying to act now.
    // ========================================================================
    rushBuildCooldown(tile, ownerId) {
        if (!tile || !tile.structure) return false;
        if (tile.owner !== ownerId) return false;
        if (!tile.buildCooldownUntil || this.gameTime >= tile.buildCooldownUntil) return false;
        const p = this.players[ownerId - 1];
        if (!p) return false;

        const remaining = tile.buildCooldownUntil - this.gameTime;
        const cost = Math.max(20, Math.ceil(remaining / 30));
        if (p.gold < cost) return false;

        p.gold -= cost;
        p.stats.goldSpent += cost;

        // Fire immediately on next eligible tick by collapsing the cooldown.
        tile.buildCooldownStart = 0;
        tile.buildCooldownUntil = 0;
        const def = UNIT_STATS[tile.structure.type];
        const stats = tile.structure.stats;
        const type = tile.structure.type;
        const interval =
            type === 'MF'
                ? stats.produceInterval || 10000
                : type === 'AAS' || type === 'AF'
                  ? stats.rechargeInterval || 12000
                  : stats.interval || 10000;
        tile.lastAction = this.gameTime - interval;

        const label = tile.structure.displayName || def?.name || type;
        this.logEvent(ownerId, null, 'rush', `Rushed ${label} (-$${cost})`);
        return cost;
    }

    // ========================================================================
    //  SUPPLY
    // ========================================================================
    recomputeSupply() {
        const byPlayer = new Map();
        for (const tile of this.grid.tiles.values()) {
            if (!isInfluencer(tile.structure) || !tile.owner) continue;
            const radius = tile.structure._lockedRadius ?? tile.structure.stats.radius ?? 0;
            let set = byPlayer.get(tile.owner);
            if (!set) {
                set = new Set();
                byPlayer.set(tile.owner, set);
            }
            for (let dq = -radius; dq <= radius; dq++) {
                for (let dr = Math.max(-radius, -dq - radius); dr <= Math.min(radius, -dq + radius); dr++) {
                    const key = `${tile.q + dq},${tile.r + dr}`;
                    if (this.grid.tiles.has(key)) set.add(key);
                }
            }
        }
        this.supplyByPlayer = byPlayer;
    }

    // ========================================================================
    //  FOG OF WAR
    // ========================================================================
    recomputeFog() {
        for (const p of this.players) p.fogVisible = new Set();

        for (const tile of this.grid.tiles.values()) {
            if (!tile.structure || !tile.owner) continue;
            const player = this.players[tile.owner - 1];
            if (!player) continue;
            let vr = visionFor(tile.structure.stats);
            // TUR "recon": L3 Bayraktar Signature grants +3 vision (loiter recon).
            if (tile.structure.type === 'SU' && tile.structure.level === 2 && this._suSignatureId(tile) === 'recon') {
                vr += 3;
            }
            for (let dq = -vr; dq <= vr; dq++) {
                for (let dr = Math.max(-vr, -dq - vr); dr <= Math.min(vr, -dq + vr); dr++) {
                    const key = `${tile.q + dq},${tile.r + dr}`;
                    const observed = this.grid.tiles.get(key);
                    if (observed) {
                        // Any friendly observer inside the reveal radius can expose a low-profile tile.
                        const stats = observed.structure?.stats;
                        if (
                            observed.owner !== player.id &&
                            stats?.lowProfile &&
                            Hex.distance(tile, observed) > (stats.lowProfileRevealRange ?? 2)
                        )
                            continue;
                        player.fogVisible.add(key);
                        player.fogExplored.add(key);
                    }
                }
            }
        }

        const btF = this.campaign?.buildTutorial;
        if (btF?.active && btF.prematureFogReveal && Array.isArray(btF.seedHexes) && this.humanId) {
            const human = this.players[this.humanId - 1];
            if (human) {
                const R = typeof btF.revealRadius === 'number' ? btF.revealRadius : 7;
                for (const s of btF.seedHexes) {
                    for (let dq = -R; dq <= R; dq++) {
                        for (let dr = Math.max(-R, -dq - R); dr <= Math.min(R, -dq + R); dr++) {
                            const key = `${s.q + dq},${s.r + dr}`;
                            if (this.grid.tiles.has(key)) {
                                human.fogVisible.add(key);
                                human.fogExplored.add(key);
                            }
                        }
                    }
                }
            }
        }

        for (const p of this.players) {
            for (const key of p.fogVisible) {
                const tile = this.grid.tiles.get(key);
                if (!tile) continue;
                p.memory.set(key, {
                    owner: tile.owner,
                    contested: tile.contested,
                    type: tile.structure?.type || null,
                    level: tile.structure?.level ?? null,
                    hp: tile.hp,
                    maxHp: tile.maxHp,
                });
                if (tile.owner && tile.owner !== p.id) {
                    this._markMet(p.id, tile.owner);
                }
            }
        }
    }

    // ========================================================================
    //  DIPLOMACY
    // ========================================================================
    _markMet(a, b) {
        if (a === b) return;
        if (!this.metPlayers[a]) this.metPlayers[a] = new Set();
        if (!this.metPlayers[b]) this.metPlayers[b] = new Set();
        this.metPlayers[a].add(b);
        this.metPlayers[b].add(a);
    }

    haveMet(a, b) {
        if (a === b) return false;
        return !!this.metPlayers[a]?.has(b);
    }

    getRelation(a, b) {
        if (a === b) return null;
        return this.relations[relKey(a, b)] || null;
    }

    areAllied(a, b) {
        if (a === b) return false;
        if (this.victoryConfig.mode === 'last_stand') return !!a && !!b && a !== this.humanId && b !== this.humanId;
        if (!this.diplomacyEnabled) return false;
        if (a == null || b == null) return false;
        const rel = this.relations[relKey(a, b)];
        return !!(rel && rel.status === 'peace');
    }

    maxPeacesAllowed() {
        return DIPLOMACY.maxPeacesFor(this.playerCount);
    }

    peaceCountFor(playerId) {
        let n = 0;
        for (const rel of Object.values(this.relations)) {
            if (rel.status !== 'peace') continue;
            if (rel.a === playerId || rel.b === playerId) n++;
        }
        return n;
    }

    remainingCooldown(fromId, toId) {
        const t = this.diploCooldowns[`${fromId}:${toId}`] || 0;
        return Math.max(0, t - this.gameTime);
    }

    canPropose(fromId, toId) {
        if (!this.diplomacyEnabled) return { ok: false, reason: 'diplomacy disabled' };
        if (fromId === toId) return { ok: false, reason: 'self' };
        if (this.defeated.has(fromId) || this.defeated.has(toId)) return { ok: false, reason: 'defeated' };
        if (!this.haveMet(fromId, toId)) return { ok: false, reason: 'not met' };
        const rel = this.getRelation(fromId, toId);
        if (rel && rel.status === 'peace') return { ok: false, reason: 'already allied' };
        if (rel && rel.status === 'pending') return { ok: false, reason: 'pending' };
        if (this.remainingCooldown(fromId, toId) > 0) return { ok: false, reason: 'cooldown' };
        const cap = this.maxPeacesAllowed();
        if (cap <= 0) return { ok: false, reason: 'cap zero' };
        if (this.peaceCountFor(fromId) >= cap) return { ok: false, reason: 'you at cap' };
        if (this.peaceCountFor(toId) >= cap) return { ok: false, reason: 'target at cap' };
        return { ok: true };
    }

    proposePeace(fromId, toId) {
        const chk = this.canPropose(fromId, toId);
        if (!chk.ok) return false;
        const key = relKey(fromId, toId);
        this.relations[key] = {
            a: Math.min(fromId, toId),
            b: Math.max(fromId, toId),
            status: 'pending',
            formedAt: 0,
            lastRequestFrom: fromId,
            lastRequestAt: this.gameTime,
            rejectedBy: null,
            rejectedAt: 0,
        };
        this.diploCooldowns[`${fromId}:${toId}`] = this.gameTime + DIPLOMACY.REQUEST_COOLDOWN_MS;
        this.diploEvents.push({ kind: 'propose', from: fromId, to: toId, t: this.gameTime });
        const fromName = this.players[fromId - 1]?.name || `P${fromId}`;
        const toName = this.players[toId - 1]?.name || `P${toId}`;
        this.logEvent(fromId, toId, 'diplomacy', `${fromName} proposes peace to ${toName}`);
        return true;
    }

    acceptPeace(byId, otherId) {
        const key = relKey(byId, otherId);
        const rel = this.relations[key];
        if (!rel || rel.status !== 'pending') return false;
        if (rel.lastRequestFrom === byId) return false; // must be the recipient
        // cap recheck
        const cap = this.maxPeacesAllowed();
        if (cap <= 0) return false;
        if (this.peaceCountFor(byId) >= cap) return false;
        if (this.peaceCountFor(otherId) >= cap) return false;

        rel.status = 'peace';
        rel.formedAt = this.gameTime;
        rel.rejectedBy = null;
        rel.rejectedAt = 0;
        this.clearCrossTargets(byId, otherId);
        this.diploEvents.push({ kind: 'accept', from: byId, to: otherId, t: this.gameTime });
        const aName = this.players[byId - 1]?.name || `P${byId}`;
        const bName = this.players[otherId - 1]?.name || `P${otherId}`;
        this.logEvent(byId, otherId, 'diplomacy', `Peace formed: ${aName} \u2194 ${bName}`);
        return true;
    }

    rejectPeace(byId, otherId) {
        const key = relKey(byId, otherId);
        const rel = this.relations[key];
        if (!rel || rel.status !== 'pending') return false;
        if (rel.lastRequestFrom === byId) return false;
        rel.status = 'none';
        rel.rejectedBy = byId;
        rel.rejectedAt = this.gameTime;
        // Rejecter can re-request instantly (no cooldown). Original sender's cooldown stands.
        this.diploEvents.push({ kind: 'reject', from: byId, to: otherId, t: this.gameTime });
        const aName = this.players[byId - 1]?.name || `P${byId}`;
        const bName = this.players[otherId - 1]?.name || `P${otherId}`;
        this.logEvent(byId, otherId, 'diplomacy', `${aName} rejects peace with ${bName}`);
        return true;
    }

    canForfeit(a, b) {
        const rel = this.getRelation(a, b);
        if (!rel || rel.status !== 'peace') return false;
        return this.gameTime - rel.formedAt >= DIPLOMACY.PEACE_LOCK_MS;
    }

    forfeitPeace(byId, otherId) {
        const rel = this.getRelation(byId, otherId);
        if (!rel || rel.status !== 'peace') return false;
        if (!this.canForfeit(byId, otherId)) return false;
        rel.status = 'none';
        rel.formedAt = 0;
        this.diploCooldowns[`${byId}:${otherId}`] = this.gameTime + DIPLOMACY.REQUEST_COOLDOWN_MS;
        this.diploCooldowns[`${otherId}:${byId}`] = this.gameTime + DIPLOMACY.REQUEST_COOLDOWN_MS;
        this.diploEvents.push({ kind: 'forfeit', from: byId, to: otherId, t: this.gameTime });
        const aName = this.players[byId - 1]?.name || `P${byId}`;
        const bName = this.players[otherId - 1]?.name || `P${otherId}`;
        this.logEvent(byId, otherId, 'diplomacy', `${aName} breaks peace with ${bName}`);
        return true;
    }

    clearCrossTargets(a, b) {
        for (const tile of this.grid.tiles.values()) {
            if (!tile.structure || !tile.structure.target) continue;
            if (tile.owner !== a && tile.owner !== b) continue;
            const tgt = tile.structure.target;
            const live = this.grid.getTile(tgt.q, tgt.r);
            if (!live) continue;
            if ((tile.owner === a && live.owner === b) || (tile.owner === b && live.owner === a)) {
                tile.structure.target = null;
            }
        }
    }

    // Called when diplomacy is toggled off mid-game or when playerCount changes rules
    resetAllRelations() {
        this.relations = {};
        this.diploCooldowns = {};
        this.diploEvents.push({ kind: 'reset', t: this.gameTime });
    }

    setDiplomacyEnabled(enabled) {
        if (this.victoryConfig.mode === 'last_stand') return;
        this.diplomacyEnabled = !!enabled;
        if (!this.diplomacyEnabled) this.resetAllRelations();
    }

    isVisibleTo(tile, playerId) {
        return this.players[playerId - 1]?.fogVisible.has(`${tile.q},${tile.r}`);
    }
    isExploredBy(tile, playerId) {
        return this.players[playerId - 1]?.fogExplored.has(`${tile.q},${tile.r}`);
    }

    isInSupply(tile, ownerId) {
        const set = this.supplyByPlayer.get(ownerId);
        return !!set && set.has(`${tile.q},${tile.r}`);
    }

    effFor(tile) {
        // JPN "precision": L3 Signature ignores its own intervalEff penalty (always fires at full cadence
        // regardless of HP). Skip the interval scaling that damaged structures suffer.
        const suId = tile.structure?.type === 'SU' && tile.structure?.level === 2 ? this._suSignatureId(tile) : null;
        let mul = suId === 'precision' ? 1 : intervalEff(tile);
        const inSupply = this.isInSupply(tile, tile.owner);
        // FIN "sisu": L3 Signature ignores out-of-supply slowdown entirely.
        if (!inSupply && suId !== 'sisu') {
            const k = this.getPlayerModsForOwner(tile.owner).outSupplyMult ?? 1;
            mul *= 1 + (GAME_CONFIG.SUPPLY_OUT_MULT - 1) * k;
        }
        const jamM = this._enemyJamRechargeMult(tile);
        if (jamM > 1) mul *= jamM;
        mul *= this.getPlayerModsForOwner(tile.owner).effMult ?? 1;
        // L3 Port: friendly navy in radius fires faster (lower mult = faster).
        const t = tile.structure?.type;
        if ((t === 'DDG' || t === 'AF' || t === 'SSG') && this._inFriendlyL3PortAura(tile, tile.owner)) {
            mul *= GAME_CONFIG.PORT_L3_NAVY_INTERVAL_MULT;
        }
        // China HQ-9 Magazine Park: adjacent friendly launchers (RL/AB/SU/CV/SSG/B) fire faster.
        const rofMult = this._launcherRofBoostFor(tile, tile.owner);
        if (rofMult > 1) mul *= 1 / rofMult;
        // FIN NASAMS Sisu Bastion — its own recharge accelerates with match time (1 / (1 + cap * minutes)).
        const tsr = tile.structure?.stats?.timeScaleHpRange;
        if (tsr) {
            const mins = this.gameTime / 60000;
            const acc = 1 + Math.min(tsr.cap || 0.6, mins * (tsr.rangePerMin || 0));
            mul *= 1 / acc;
        }
        // ITA Bersaglieri "Concord" L3 — adjacent friendlies fire 10% faster.
        if (this._adjBersaglieriHasteAura(tile, tile.owner)) mul *= 0.9;
        // JPN Mogami stealthIntervalBonus — while no enemy is within reveal range, fire faster.
        const stats0 = tile.structure?.stats;
        if (stats0?.stealthIntervalBonus && stats0?.lowProfile) {
            const reveal = stats0.lowProfileRevealRange ?? 2;
            const exposed = this._enemyWithinHexes(tile, tile.owner, reveal);
            if (!exposed) mul *= 1 - stats0.stealthIntervalBonus;
        }
        return mul;
    }
    /** True if any non-allied enemy structure sits within `r` hexes of `tile`. */
    _enemyWithinHexes(tile, ownerId, r) {
        for (const t of this._structureTiles || []) {
            if (!t.owner || t.owner === ownerId) continue;
            if (this.areAllied(t.owner, ownerId)) continue;
            if (Hex.distance(tile, t) <= r) return true;
        }
        return false;
    }
    /** True if any L3 friendly Bersaglieri Concord is adjacent and confers haste. */
    _adjBersaglieriHasteAura(tile, ownerId) {
        if (!ownerId) return false;
        const h = new Hex(tile.q, tile.r);
        for (const ne of h.getNeighbors()) {
            const t = this.grid.getTile(ne.q, ne.r);
            if (!t?.structure || t.owner !== ownerId) continue;
            if (t.structure.stats?.adjAllyHaste) return true;
        }
        return false;
    }

    // ========================================================================
    //  STRUCTURE TICK LOGIC
    // ========================================================================
    factoryBatch(tile) {
        const stats = tile.structure.stats;
        let prodMult = GAME_CONFIG.MF_GLOBAL_PRODUCTION_MULT;
        if (tile.structure.level !== 2 && this._mfNeighborOfFriendlyMF3(tile)) {
            // Non-MF3 factory neighbouring a friendly MF3 — original aura buff.
            prodMult *= GAME_CONFIG.MF_L3_NEIGHBOR_PRODUCTION_MULT;
        } else if (tile.structure.level === 2) {
            // MF3 "Arsenal" self-boost: count adjacent friendly MFs (any tier) and add 15% each (capped).
            const h = new Hex(tile.q, tile.r);
            let neighborMFs = 0;
            for (const n of h.getNeighbors()) {
                const nt = this.grid.getTile(n.q, n.r);
                if (nt?.structure?.type === 'MF' && nt.owner === tile.owner) neighborMFs++;
            }
            const bonus = Math.min(
                GAME_CONFIG.MF_L3_SELF_BONUS_CAP,
                neighborMFs * GAME_CONFIG.MF_L3_SELF_BONUS_PER_ADJACENT_MF
            );
            prodMult *= 1 + bonus;
        }
        prodMult *= this.getPlayerModsForOwner(tile.owner).mfMult ?? 1;
        // Russia Iskander Bunker Depot / China HQ-9 Magazine Park — adjacency rate boost.
        prodMult *= this._mfRateBoostMultFor(tile, tile.owner);
        // GBR PJHQ flagship MF output bonus.
        if (tile.structure._flagshipOutput) prodMult *= tile.structure._flagshipOutput;

        // Round cumulative production, never individual cycles. Carry signed
        // millionths through upgrades so even a 0.94 starter pays on cycle 1.
        const scale = 1_000_000;
        const units = Math.round(stats.missilesProduced * prodMult * scale);
        const total = units + (tile.structure.productionRemainder ?? 0);
        const next = Math.round(total / scale);
        return { average: units / scale, next, remainder: total - next * scale };
    }

    _minimumMissiles(s) {
        const cost = s.stats.missilesPerShot;
        return s.type === 'AB' && s.level === 2 ? Math.min(GAME_CONFIG.AB_L3_STEALTH_MISSILES, cost) : cost;
    }

    updateStructures() {
        this._ensureIndex();
        const time = this.gameTime;
        this._missileSmartPlayers = GAME_CONFIG.MISSILE_SMART_PRIORITY ? new Set() : null;

        for (const tile of this._structureTiles) {
            if (!tile.structure) continue;
            // M3 "Insurgency": Lv3 Militia HQ may continue to operate (fire, regen, influence) on contested tiles.
            const m3Insurgent =
                tile.contested &&
                GAME_CONFIG.MILITIA_HQ_L3_OPERATES_CONTESTED &&
                tile.structure.type === 'M' &&
                tile.structure.level === 2 &&
                tile.structure.stats?.radius;
            if (tile.contested && !m3Insurgent) continue;

            const s = tile.structure;
            if (
                s.type === 'RL' ||
                s.type === 'AB' ||
                s.type === 'DDG' ||
                s.type === 'SSG' ||
                s.type === 'CV' ||
                s.type === 'ICBM'
            )
                continue;

            const stats = s.stats;
            const p = this.players[tile.owner - 1];
            const eff = this.effFor(tile);

            if (s.type === 'MF') {
                if (time - tile.lastAction > stats.produceInterval * eff) {
                    const { next, remainder } = this.factoryBatch(tile);
                    p.missiles += next;
                    s.productionRemainder = remainder;
                    tile.lastAction = time;
                }
                continue;
            }
            if (s.type === 'AAS' || s.type === 'AF') {
                if (time - tile.lastAction > stats.rechargeInterval * eff) {
                    let add = stats.missilesRecharged;
                    if (
                        s.type === 'AAS' &&
                        tile.structure.level === 2 &&
                        this.random() < GAME_CONFIG.AAS_L3_BONUS_RECHARGE_CHANCE
                    ) {
                        add += 1;
                    }
                    // USA Patriot Targeting Cell — bonus charge cap (and range) on adjacent AAS.
                    const bonus = this._patriotAasBonus(tile, tile.owner);
                    const cap = (stats.chargeCap || 10) + (bonus.capBonus || 0);
                    s.charge = Math.min(cap, (s.charge || 0) + add);
                    tile.lastAction = time;
                }
                continue;
            }
            if (s.type === 'B') {
                if (time - tile.lastAction > stats.interval * eff) {
                    this.fireGround(tile, 'ground');
                }
                continue;
            }
            if (s.type === 'D' || s.type === 'SU') {
                if (time - tile.lastAction > stats.interval * eff) {
                    this.fireDrone(tile);
                    tile.lastAction = time;
                }
                continue;
            }
            if (s.type === 'M' && stats.damage) {
                if (time - tile.lastAction > stats.interval * eff) {
                    if (this.fireGround(tile, 'militia')) tile.lastAction = time;
                }
                continue;
            }
            // ---- Faction-unique structures ----------------------------------
            if (isFactionUnit(s.type)) {
                const cat = factionUnitCategory(s.type);
                // DEF: AAS-style intercept charging.
                if (cat === 'def' && stats.rechargeInterval) {
                    if (time - tile.lastAction > stats.rechargeInterval * eff) {
                        const lifetime = stats.lifetimeShots;
                        if (lifetime != null) {
                            // Bavar-style: built with charge already loaded, never recharges.
                            tile.lastAction = time;
                            continue;
                        }
                        s.charge = Math.min(stats.chargeCap || 10, (s.charge || 0) + (stats.missilesRecharged || 0));
                        tile.lastAction = time;
                    }
                    continue;
                }
                // ECO with intercept (Italy Belltower): recharge like AAS.
                if (cat === 'eco' && stats.rechargeInterval) {
                    if (time - tile.lastAction > stats.rechargeInterval * eff) {
                        s.charge = Math.min(stats.chargeCap || 10, (s.charge || 0) + (stats.missilesRecharged || 1));
                        tile.lastAction = time;
                    }
                    // Falls through — ECO income still ticks elsewhere.
                    continue;
                }
                // OFF/GND/NAV: fire on interval. NAV/OFF that need missiles handled below.
                if (cat === 'off' || cat === 'gnd' || cat === 'nav') {
                    // GND has no missile cost; OFF/NAV are routed through the missile-ready queue below.
                    if (cat === 'gnd') {
                        if (time - tile.lastAction > stats.interval * eff) {
                            if (this.fireFactionUnit(tile)) tile.lastAction = time;
                        }
                    }
                }
                continue;
            }
        }

        const missileReadyByPlayer = new Map();
        for (const tile of this._structureTiles) {
            if (!tile.structure) continue;
            if (tile.contested) continue;
            const s = tile.structure;
            const isFactionOffOrNav =
                isFactionUnit(s.type) &&
                (factionUnitCategory(s.type) === 'off' || factionUnitCategory(s.type) === 'nav');
            if (
                s.type !== 'RL' &&
                s.type !== 'AB' &&
                s.type !== 'DDG' &&
                s.type !== 'SSG' &&
                s.type !== 'CV' &&
                s.type !== 'ICBM' &&
                !isFactionOffOrNav
            )
                continue;
            const stats = s.stats;
            const p = this.players[tile.owner - 1];
            const eff = this.effFor(tile);
            if (time - tile.lastAction <= stats.interval * eff) continue;
            if (p.missiles < this._minimumMissiles(s)) continue;
            if (stats.preStock != null && s._preStockUsed >= stats.preStock) continue;
            const pid = tile.owner;
            if (!missileReadyByPlayer.has(pid)) missileReadyByPlayer.set(pid, []);
            missileReadyByPlayer.get(pid).push({ tile, eff });
        }

        if (this._missileSmartPlayers) {
            for (const [pid, entries] of missileReadyByPlayer) {
                const p = this.players[pid - 1];
                const demand = entries.reduce((sum, e) => sum + e.tile.structure.stats.missilesPerShot, 0);
                if (GAME_CONFIG.MISSILE_SMART_STARVED_ONLY && p.missiles >= demand) continue;
                this._missileSmartPlayers.add(pid);
            }
        }

        for (const [pid, entries] of missileReadyByPlayer) {
            const p = this.players[pid - 1];
            this._autoTargetAllocMap = new Map();
            let order = entries;
            if (this._missileSmartPlayers?.has(pid)) {
                const inc = this._incomingShooterKeysForDefender(pid);
                order = [...entries].sort((a, b) => {
                    const ta = this.resolveTarget(a.tile, a.tile.structure.stats, {
                        missileSmart: true,
                        allocMap: null,
                    });
                    const tb = this.resolveTarget(b.tile, b.tile.structure.stats, {
                        missileSmart: true,
                        allocMap: null,
                    });
                    const pa = ta ? this.missileTargetPriority(pid, ta, inc, a.tile) : -Infinity;
                    const pb = tb ? this.missileTargetPriority(pid, tb, inc, b.tile) : -Infinity;
                    if (pb !== pa) return pb - pa;
                    if (a.tile.lastAction !== b.tile.lastAction) return a.tile.lastAction - b.tile.lastAction;
                    if (a.tile.q !== b.tile.q) return a.tile.q - b.tile.q;
                    return a.tile.r - b.tile.r;
                });
            }
            for (const { tile, eff } of order) {
                const stats = tile.structure.stats;
                const s = tile.structure;
                if (time - tile.lastAction <= stats.interval * eff) continue;
                // Earlier entries may have spent the remaining shared stock.
                if (p.missiles < this._minimumMissiles(s)) continue;
                if (s.type === 'RL') {
                    if (this.fireRocket(tile)) tile.lastAction = time;
                } else if (s.type === 'AB') {
                    if (this.fireAirBase(tile)) tile.lastAction = time;
                } else if (s.type === 'DDG') {
                    if (this.fireNavyDDG(tile)) tile.lastAction = time;
                } else if (s.type === 'SSG') {
                    if (this.fireNavySSG(tile)) tile.lastAction = time;
                } else if (s.type === 'CV') {
                    if (this.fireNavyCV(tile)) tile.lastAction = time;
                } else if (s.type === 'ICBM') {
                    if (this.fireIcbm(tile)) tile.lastAction = time;
                } else if (isFactionUnit(s.type)) {
                    if (this.fireFactionUnit(tile)) tile.lastAction = time;
                }
            }
            this._autoTargetAllocMap = null;
        }

        this._missileSmartPlayers = null;
    }

    // ========================================================================
    //  TARGETING — scored: missile-smart stack, distance, struct class, HP spread/finish, peers, layer
    // ========================================================================
    /** Weighted in-flight damage to enemy structures from projectiles fired by ownerId and allies. */
    _pendingDamageToEnemyStructures(ownerId) {
        const mult = GAME_CONFIG.AUTO_TARGET_INTERCEPT_PENDING_MULT;
        const maxDist = GAME_CONFIG.AUTO_TARGET_PENDING_ETA_MAX_DIST_PX ?? 0;
        const map = new Map();
        for (const p of this.projectiles) {
            if (p.owner !== ownerId && !this.areAllied(p.owner, ownerId)) continue;
            const tile = this.grid.getTile(p.targetQR.q, p.targetQR.r);
            if (!tile?.structure) continue;
            if (tile.owner === ownerId || this.areAllied(tile.owner, ownerId)) continue;
            let base = p.interceptable ? p.damage * mult : p.damage;
            if (maxDist > 0) {
                const dx = p.targetX - p.x;
                const dy = p.targetY - p.y;
                const dist = Math.hypot(dx, dy);
                const etaW = Math.max(0, 1 - Math.min(1, dist / maxDist));
                base *= etaW;
            }
            const k = `${tile.q},${tile.r}`;
            map.set(k, (map.get(k) || 0) + base);
        }
        return map;
    }

    /** Projectile `type` string used for AUTO_TARGET_MAX_INBOUND_BY_PROJECTILE_TYPE, or null if inbound cap does not apply. */
    _inboundProjectileTypeForSource(source) {
        const s = source?.structure;
        if (!s) return null;
        const t = s.type;
        if (t === 'RL') return 'rocket';
        if (t === 'AB') return 'airstrike';
        if (t === 'DDG') return 'navy';
        if (t === 'SSG') return 'cruise';
        if (t === 'D' || t === 'SU') return 'drone';
        if (t === 'B') return 'ground';
        if (t === 'M' && s.stats?.damage) return 'militia';
        return null;
    }

    /** In-flight projectile count per enemy target hex for one projectile type (owner + allies). */
    _inboundProjectileCountByTarget(ownerId, projectileType) {
        const map = new Map();
        if (!projectileType) return map;
        for (const p of this.projectiles) {
            if (p.owner !== ownerId && !this.areAllied(p.owner, ownerId)) continue;
            if (p.type !== projectileType) continue;
            const k = `${p.targetQR.q},${p.targetQR.r}`;
            map.set(k, (map.get(k) || 0) + 1);
        }
        return map;
    }

    /** Enemy structure hex keys with interceptable shots in flight toward defender's structures. */
    _incomingShooterKeysForDefender(defenderId) {
        const set = new Set();
        for (const p of this.projectiles) {
            if (!p.interceptable || !p.fromQR) continue;
            if (p.owner === defenderId || this.areAllied(p.owner, defenderId)) continue;
            const tgt = this.grid.getTile(p.targetQR.q, p.targetQR.r);
            if (!tgt?.structure) continue;
            if (tgt.owner !== defenderId && !this.areAllied(tgt.owner, defenderId)) continue;
            set.add(`${p.fromQR.q},${p.fromQR.r}`);
        }
        return set;
    }

    _structureDps(stats) {
        if (!stats) return 0;
        const dmg = stats.damage || 0;
        const iv = stats.interval || stats.produceInterval || stats.rechargeInterval || 1000;
        return dmg / Math.max(0.001, iv / 1000);
    }

    /**
     * Higher = more urgent target for missile auto-fire (active shooter > DPS > Gov > AAS/MF).
     * @param {object} [sourceTile] optional launcher — navy-first / land deprioritization
     */
    missileTargetPriority(defenderId, targetTile, incomingShooterKeys, sourceTile) {
        const key = `${targetTile.q},${targetTile.r}`;
        const st = targetTile.structure?.stats;
        const dps = this._structureDps(st);
        const t = targetTile.structure?.type;
        const recentMs = GAME_CONFIG.MISSILE_RECENT_FIRE_MS ?? 0;
        const recentBonus = GAME_CONFIG.MISSILE_RECENT_FIRE_PRIORITY_BONUS ?? 0;
        const firedAt = targetTile.structure?.lastFiredAt;
        const recent =
            recentMs > 0 &&
            recentBonus > 0 &&
            typeof firedAt === 'number' &&
            firedAt > 0 &&
            this.gameTime - firedAt <= recentMs;
        let score;
        if (incomingShooterKeys.has(key)) {
            score = 3_000_000 + dps;
        } else if (t === 'AAS' || t === 'AF' || t === 'MF') {
            score = 100_000;
        } else if (t === 'G') {
            score = 500_000;
        } else if (t === 'PT') {
            score = 350_000;
        } else if (
            t === 'RL' ||
            t === 'AB' ||
            t === 'D' ||
            t === 'SU' ||
            t === 'B' ||
            (t === 'M' && st?.damage) ||
            t === 'DDG' ||
            t === 'SSG'
        ) {
            score = 2_000_000 + dps * 1000;
        } else {
            score = 400_000 + dps;
        }
        if (sourceTile?.structure) {
            const s = sourceTile.structure;
            const stType = s.type;
            const o = sourceTile.owner;
            if ((stType === 'DDG' || stType === 'SSG') && this._enemyNavyOnSeaForOwner(targetTile, o)) {
                score += GAME_CONFIG.NAVY_FIRST_TARGET_BONUS;
            }
            if (
                (stType === 'RL' || stType === 'AB') &&
                sourceTile.buildable &&
                this._enemyNavyOnSeaForOwner(targetTile, o) &&
                !this._navyWithinHexesOfMyLand(targetTile, o, GAME_CONFIG.NAVY_COASTAL_LAND_EXCEPT_HEX)
            ) {
                score -= GAME_CONFIG.NAVY_LAND_DEPRIOR_PENALTY;
            }
        }
        return score + (recent ? recentBonus : 0);
    }

    _enemyNavyOnSeaForOwner(targetTile, attackerOwner) {
        if (!targetTile?.structure) return false;
        if (targetTile.buildable) return false;
        if (!NAVY_BUILD_TYPES.has(targetTile.structure.type)) return false;
        if (targetTile.owner == null) return false;
        if (targetTile.owner === attackerOwner || this.areAllied(targetTile.owner, attackerOwner)) return false;
        return true;
    }

    _navyWithinHexesOfMyLand(navyTile, myOwnerId, maxD) {
        for (const t of this.grid.tiles.values()) {
            if (t.owner !== myOwnerId || !t.buildable) continue;
            if (Hex.distance(navyTile, t) <= maxD) return true;
        }
        return false;
    }

    /** 'land' | 'sea' — for future navy: navy types, explicit stats, or water hex. */
    _autoTargetLayerKey(tile) {
        const s = tile?.structure;
        if (s?.stats?.autoTargetLayer === 'sea' || s?.stats?.autoTargetLayer === 'land') {
            return s.stats.autoTargetLayer;
        }
        if (s && NAVY_BUILD_TYPES.has(s.type)) return 'sea';
        if (tile && !tile.buildable) return 'sea';
        return 'land';
    }

    _autoTargetLayerScore(sKey, tKey) {
        const L = GAME_CONFIG.AUTO_TARGET_LAYER || {};
        if (sKey === tKey) return L.SAME_LAYER_BONUS ?? 0;
        if (sKey === 'land' && tKey === 'sea') return L.LAND_TO_SEA_PENALTY ?? 0;
        if (sKey === 'sea' && tKey === 'land') return L.SEA_TO_LAND_PENALTY ?? 0;
        return 0;
    }

    _structWeightForSource(sourceType, targetType) {
        const bySrc = GAME_CONFIG.AUTO_TARGET_STRUCT_WEIGHT_BY_SOURCE;
        if (bySrc && typeof bySrc[sourceType] === 'object' && bySrc[sourceType] != null) {
            const w = bySrc[sourceType][targetType];
            if (typeof w === 'number') return w;
        }
        return GAME_CONFIG.AUTO_TARGET_STRUCT_WEIGHT?.[targetType] ?? 0;
    }

    _countPeersSameTypeToHex(ownerId, srcType, hexKey, allocMap, sourceTile) {
        let n = 0;
        if (allocMap) {
            const v = allocMap.get(`${srcType}:${hexKey}`);
            if (v) n += v;
        }
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId) continue;
            if (!t.structure || t.structure.type !== srcType) continue;
            if (t === sourceTile) continue;
            const tg = t.structure.target;
            if (tg && `${tg.q},${tg.r}` === hexKey) n++;
        }
        return n;
    }

    _autoTargetCandidateScore(source, c, dMin, sourceOwner, missileSmart, inc, allocMap) {
        const cfg = GAME_CONFIG.AUTO_TARGET_SCORE || {};
        const distW = typeof cfg.DIST_PER_HEX === 'number' ? cfg.DIST_PER_HEX : 0;
        const stMult = typeof cfg.STRUCT_MULT === 'number' ? cfg.STRUCT_MULT : 100;
        const finish = typeof cfg.FINISH_LOW_HPRATIO === 'number' ? cfg.FINISH_LOW_HPRATIO : 0;
        const fullSpread = typeof cfg.FULL_HP_SPREAD === 'number' ? cfg.FULL_HP_SPREAD : 0;
        const peerPen = typeof cfg.PEER_SAME_TYPE === 'number' ? cfg.PEER_SAME_TYPE : 0;

        let s = 0;
        if (missileSmart && inc) {
            s += this.missileTargetPriority(sourceOwner, c.tile, inc, source);
        }
        s += (dMin - c.d) * distW;

        const st = source?.structure;
        const srcT = st?.type;
        const tgtT = c.tile.structure?.type;
        if (srcT && tgtT) s += this._structWeightForSource(srcT, tgtT) * stMult;

        const maxHp = c.tile.maxHp || 0;
        const hpR = maxHp > 0 ? c.tile.hp / maxHp : 1;
        s += finish * (1 - Math.min(1, Math.max(0, hpR)));
        if (hpR >= 0.999) s += fullSpread;

        const hKey = `${c.tile.q},${c.tile.r}`;
        if (srcT && peerPen) {
            const peer = this._countPeersSameTypeToHex(sourceOwner, srcT, hKey, allocMap, source);
            s -= peer * peerPen;
        }
        const sk0 = this._autoTargetLayerKey(source);
        const tk0 = this._autoTargetLayerKey(c.tile);
        const L = GAME_CONFIG.AUTO_TARGET_LAYER || {};
        s += this._autoTargetLayerScore(sk0, tk0);
        if (
            sk0 === 'land' &&
            tk0 === 'sea' &&
            this._enemyNavyOnSeaForOwner(c.tile, sourceOwner) &&
            this._navyWithinHexesOfMyLand(c.tile, sourceOwner, GAME_CONFIG.NAVY_COASTAL_LAND_EXCEPT_HEX)
        ) {
            s -= L.LAND_TO_SEA_PENALTY ?? 0;
        }
        const sType = st?.type;
        if ((sType === 'DDG' || sType === 'SSG') && (c.tile.navyIlluminatedUntil | 0) > this.gameTime) {
            s += (GAME_CONFIG.NAVY_ILLUM_TIE_BONUS || 0) * stMult;
        }

        return s;
    }

    _pickByAutoTargetScore(source, cands, sourceOwner, missileSmart, inc, allocMap) {
        if (!cands.length) return null;
        const dMin = Math.min(...cands.map((c) => c.d));
        let best = cands[0];
        let bestS = this._autoTargetCandidateScore(source, best, dMin, sourceOwner, missileSmart, inc, allocMap);
        for (let i = 1; i < cands.length; i++) {
            const sc = this._autoTargetCandidateScore(source, cands[i], dMin, sourceOwner, missileSmart, inc, allocMap);
            if (sc > bestS) {
                bestS = sc;
                best = cands[i];
            } else if (sc === bestS) {
                const t = cands[i].tile,
                    o = best.tile;
                if (t.q < o.q || (t.q === o.q && t.r < o.r)) best = cands[i];
            }
        }
        return best.tile;
    }

    canTarget(source, target, range) {
        return (
            !!target?.structure &&
            !!target.owner &&
            target.owner !== source.owner &&
            !this.areAllied(target.owner, source.owner) &&
            Hex.distance(source, target) <= range &&
            this.isVisibleTo(target, source.owner)
        );
    }

    _resolveTargetWithFlags(tile, stats, opts = {}) {
        const assigned = tile.structure?.target;
        if (assigned) {
            const live = this.grid.getTile(assigned.q, assigned.r);
            if (this.canTarget(tile, live, stats.range)) return { target: live, fromManual: true };
            // Retain a coordinate through temporary sight loss. Clear stale visible orders.
            if (!live || this.isVisibleTo(live, tile.owner)) this.clearAssignedTarget(tile);
        }
        return {
            target: this.autoTarget(tile, stats.range, opts),
            fromManual: false,
        };
    }

    resolveTarget(tile, stats, opts = {}) {
        return this._resolveTargetWithFlags(tile, stats, opts).target;
    }

    autoTarget(source, range, opts = {}) {
        this._ensureIndex();
        const candidates = [];
        for (const tile of this._structureTiles) {
            if (!this.canTarget(source, tile, range)) continue;
            candidates.push({ tile, d: Hex.distance(source, tile), hp: tile.hp });
        }
        if (!candidates.length) return null;

        const missileSmart = !!opts.missileSmart && this._missileSmartPlayers?.has(source.owner);
        const inc = missileSmart ? this._incomingShooterKeysForDefender(source.owner) : null;
        const allocMap = opts.allocMap ?? null;
        const sourceOwner = source.owner;

        const inboundType = this._inboundProjectileTypeForSource(source);
        const caps = GAME_CONFIG.AUTO_TARGET_MAX_INBOUND_BY_PROJECTILE_TYPE || {};
        const inboundCap = inboundType ? (caps[inboundType] ?? 0) : 0;
        const inboundByHex = inboundCap > 0 ? this._inboundProjectileCountByTarget(source.owner, inboundType) : null;

        const isInboundBlocked = (c) => {
            if (!inboundByHex) return false;
            const k = `${c.tile.q},${c.tile.r}`;
            return (inboundByHex.get(k) || 0) >= inboundCap;
        };

        const buffer = GAME_CONFIG.AUTO_TARGET_OVERKILL_BUFFER_HP;
        const pending = GAME_CONFIG.AUTO_TARGET_USE_PENDING_DAMAGE
            ? this._pendingDamageToEnemyStructures(source.owner)
            : null;

        const isSaturated = (c) => {
            const key = `${c.tile.q},${c.tile.r}`;
            const pend = pending.get(key) || 0;
            const thresh = Math.max(0, c.tile.hp - buffer);
            return pend >= thresh;
        };

        const blockedByPending = (c) => !!GAME_CONFIG.AUTO_TARGET_USE_PENDING_DAMAGE && isSaturated(c);
        const preferred = candidates.filter((c) => !isInboundBlocked(c) && !blockedByPending(c));

        if (preferred.length) {
            return this._pickByAutoTargetScore(source, preferred, sourceOwner, missileSmart, inc, allocMap);
        }

        const allowFallback =
            !GAME_CONFIG.AUTO_TARGET_USE_PENDING_DAMAGE || GAME_CONFIG.AUTO_TARGET_FALLBACK_WHEN_ALL_SATURATED;
        if (allowFallback) {
            return this._pickByAutoTargetScore(source, candidates, sourceOwner, missileSmart, inc, allocMap);
        }

        if (!pending) {
            return this._pickByAutoTargetScore(source, candidates, sourceOwner, missileSmart, inc, allocMap);
        }
        const dMin = Math.min(...candidates.map((c) => c.d));
        const scored = candidates.map((c) => {
            const k = `${c.tile.q},${c.tile.r}`;
            return {
                c,
                p: pending.get(k) || 0,
                s: this._autoTargetCandidateScore(source, c, dMin, sourceOwner, missileSmart, inc, allocMap),
            };
        });
        scored.sort((a, b) => {
            if (a.p !== b.p) return a.p - b.p;
            if (a.s !== b.s) return b.s - a.s;
            if (a.c.tile.q !== b.c.tile.q) return a.c.tile.q - b.c.tile.q;
            return a.c.tile.r - b.c.tile.r;
        });
        return scored[0].c.tile;
    }

    // ========================================================================
    //  FIRE FX HELPER — muzzle flash + SFX, only when visible to human
    // ========================================================================
    _humanSees(tile) {
        const h = this.players[this.humanId - 1];
        return !!h && h.fogVisible.has(`${tile.q},${tile.r}`);
    }

    // Spawn a short burst at tile biased toward target. Cheap; ignores if
    // tile isn't visible (avoids flashes under fog).
    spawnMuzzleFlash(tile, target, { color = '#ffcf80', size = 1, count = 3 } = {}) {
        if (!this._humanSees(tile)) return;
        const from = this.grid.hexToPixel(tile.q, tile.r);
        const to = this.grid.hexToPixel(target.q, target.r);
        const dx = to.x - from.x,
            dy = to.y - from.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = dx / len,
            ny = dy / len;
        for (let i = 0; i < count; i++) {
            if (this.particles.length >= GAME_CONFIG.MAX_PARTICLES) this.particles.shift();
            const spread = (Math.random() - 0.5) * 0.9;
            const s = 1.8 + Math.random() * 2.0;
            this.particles.push({
                x: from.x + nx * 8,
                y: from.y + ny * 8,
                vx: (nx * Math.cos(spread) - ny * Math.sin(spread)) * s,
                vy: (nx * Math.sin(spread) + ny * Math.cos(spread)) * s,
                life: 10 + Math.random() * 8,
                age: 0,
                color,
                size,
            });
        }
    }

    // Play SFX only if the firing tile is within human's vision, so the
    // player doesn't hear stuff happening under fog.
    _fireSfx(tile, presetName) {
        if (this._humanSees(tile)) SFX.play(presetName);
    }

    // ========================================================================
    //  FIRING
    // ========================================================================
    // A signal cell links one nearby launcher. Links never stack or alter catalog data.
    _refreshLinks() {
        this._ensureIndex();
        const active = this._structureTiles;
        for (const tile of active) {
            const s = tile.structure;
            if (s.type === 'RL' && s.link) {
                s.stats = UNIT_STATS.RL.levels[s.level];
                delete s.link;
            }
        }
        for (const t of active) {
            const cell = t.structure;
            if (!cell.stats.surveillanceRangeBonus || t.contested) continue;
            let nearest = null,
                d = cell.stats.range;
            for (const tile of active) {
                if (tile.owner !== t.owner || tile.structure.type !== 'RL' || tile.structure.link || tile.contested)
                    continue;
                const distance = Hex.distance(tile, t);
                if (distance <= d && (!nearest || distance < d)) {
                    d = distance;
                    nearest = tile;
                }
            }
            if (!nearest) continue;
            const s = nearest.structure,
                base = UNIT_STATS.RL.levels[s.level];
            s.link = cell;
            s.stats = {
                ...base,
                range: Math.floor(base.range * (1 + cell.stats.surveillanceRangeBonus)),
                damage: base.damage * (1 + cell.stats.surveillanceDmgBonus),
            };
        }
    }

    fireRocket(tile) {
        const p = this.players[tile.owner - 1];
        const stats = tile.structure.stats;
        const { target, fromManual } = this._resolveTargetWithFlags(tile, stats, {
            missileSmart: true,
            allocMap: this._autoTargetAllocMap,
        });
        if (!target) return false;

        p.missiles -= stats.missilesPerShot;
        tile.structure.lastFiredAt = this.gameTime;
        if (this._autoTargetAllocMap && !fromManual) {
            const k = `${tile.structure.type}:${target.q},${target.r}`;
            this._autoTargetAllocMap.set(k, (this._autoTargetAllocMap.get(k) || 0) + 1);
        }
        const count = stats.projectiles || 1;
        const cell = tile.structure.link;
        const crit = cell?.stats.firstSalvoCrit && !cell.usedCrit ? cell.stats.firstSalvoCrit : 1;
        if (crit !== 1) cell.usedCrit = true;
        const splash = stats.splash && tile.structure.level === 2 && this.random() < GAME_CONFIG.RL_L3_SPLASH_CHANCE;
        for (let i = 0; i < count; i++) {
            this.spawnProjectile(tile, target, {
                type: 'rocket',
                damage: stats.damage * crit,
                speed: 3.0,
                interceptable: stats.interceptable !== false,
                trail: true,
                splash,
            });
        }
        this.spawnMuzzleFlash(tile, target, { color: '#ff9130', size: 2, count: 5 });
        this._fireSfx(tile, 'launch_rocket');
        return true;
    }

    fireAirBase(tile) {
        const p = this.players[tile.owner - 1];
        const stats = tile.structure.stats;
        const { target, fromManual } = this._resolveTargetWithFlags(tile, stats, {
            missileSmart: true,
            allocMap: this._autoTargetAllocMap,
        });
        if (!target) return false;

        const isAb3 = tile.structure.type === 'AB' && tile.structure.level === 2;
        const stealth = isAb3 && this.random() < GAME_CONFIG.AB_L3_STEALTH_CHANCE;
        const missilesCost = stealth ? GAME_CONFIG.AB_L3_STEALTH_MISSILES : stats.missilesPerShot;
        if (p.missiles < missilesCost) return false;

        p.missiles -= missilesCost;
        tile.structure.lastFiredAt = this.gameTime;
        if (this._autoTargetAllocMap && !fromManual) {
            const k = `${tile.structure.type}:${target.q},${target.r}`;
            this._autoTargetAllocMap.set(k, (this._autoTargetAllocMap.get(k) || 0) + 1);
        }
        const count = stats.projectiles || 1;
        for (let i = 0; i < count; i++) {
            this.spawnProjectile(tile, target, {
                type: 'airstrike',
                damage: stats.damage,
                speed: stats.projectileSpeed || 4.5,
                interceptable: stealth ? false : stats.interceptable !== false,
                trail: true,
            });
        }
        this.spawnMuzzleFlash(tile, target, { color: '#e8f3ff', size: 1.5, count: 4 });
        this._fireSfx(tile, 'launch_airstrike');
        return true;
    }

    _otherFriendlyNavyInRangeExcl(fromTile, maxD, ownerId) {
        let n = 0;
        this._ensureIndex();
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId) continue;
            if (t === fromTile) continue;
            if (!t.structure || !NAVY_BUILD_TYPES.has(t.structure.type)) continue;
            if (Hex.distance(fromTile, t) <= maxD) n++;
        }
        return n;
    }

    fireNavyDDG(tile) {
        const p = this.players[tile.owner - 1];
        const s = tile.structure;
        const stats = s.stats;
        const { target, fromManual } = this._resolveTargetWithFlags(tile, stats, {
            missileSmart: true,
            allocMap: this._autoTargetAllocMap,
        });
        if (!target) return false;
        if (p.missiles < stats.missilesPerShot) return false;
        let dmg = stats.damage;
        // DDG is an anti-ship platform — base bonus damage vs enemy navy.
        if (this._enemyNavyOnSeaForOwner(target, tile.owner)) {
            dmg *= GAME_CONFIG.DDG_ANTISHIP_DMG_MULT;
        }
        // DDG3 "CEC Datalink": widened from 3-hex partner radius to GAME_CONFIG.DDG3_CEC_RADIUS (5).
        if (
            s.type === 'DDG' &&
            tile.structure.level === 2 &&
            stats.cec &&
            this._enemyNavyOnSeaForOwner(target, tile.owner) &&
            this._otherFriendlyNavyInRangeExcl(tile, GAME_CONFIG.DDG3_CEC_RADIUS, tile.owner) > 0
        ) {
            dmg *= GAME_CONFIG.DDG3_CEC_DMG_MULT;
        }
        if (this._inFriendlyL3PortAura(tile, tile.owner)) {
            dmg *= GAME_CONFIG.PORT_L3_NAVY_DAMAGE_MULT;
        }
        p.missiles -= stats.missilesPerShot;
        s.lastFiredAt = this.gameTime;
        if (this._autoTargetAllocMap && !fromManual) {
            const k = `${s.type}:${target.q},${target.r}`;
            this._autoTargetAllocMap.set(k, (this._autoTargetAllocMap.get(k) || 0) + 1);
        }
        for (let i = 0; i < (stats.projectiles || 1); i++) {
            this.spawnProjectile(tile, target, {
                type: 'navy',
                damage: dmg,
                speed: 2.9,
                interceptable: stats.interceptable !== false,
                trail: true,
            });
        }
        this.spawnMuzzleFlash(tile, target, { color: '#4aa8c8', size: 1.6, count: 4 });
        this._fireSfx(tile, 'launch_rocket');
        return true;
    }

    fireNavySSG(tile) {
        const p = this.players[tile.owner - 1];
        const s = tile.structure;
        const stats = s.stats;
        const { target, fromManual } = this._resolveTargetWithFlags(tile, stats, {
            missileSmart: true,
            allocMap: this._autoTargetAllocMap,
        });
        if (!target) return false;
        if (p.missiles < stats.missilesPerShot) return false;
        let dmg = stats.damage;
        if (
            s.type === 'SSG' &&
            tile.structure.level === 2 &&
            stats.bastion &&
            this._enemyNavyOnSeaForOwner(target, tile.owner) &&
            this._otherFriendlyNavyInRangeExcl(tile, 1, tile.owner) > 0
        ) {
            dmg *= GAME_CONFIG.SSG3_BASTION_DMG_MULT;
        }
        if (this._inFriendlyL3PortAura(tile, tile.owner)) {
            dmg *= GAME_CONFIG.PORT_L3_NAVY_DAMAGE_MULT;
        }
        p.missiles -= stats.missilesPerShot;
        s.lastFiredAt = this.gameTime;
        if (this._autoTargetAllocMap && !fromManual) {
            const k = `${s.type}:${target.q},${target.r}`;
            this._autoTargetAllocMap.set(k, (this._autoTargetAllocMap.get(k) || 0) + 1);
        }
        // SSG3 "Bastion": 25% of cruise missiles fire as stealth (non-interceptable).
        const isSsg3 = s.type === 'SSG' && tile.structure.level === 2;
        for (let i = 0; i < (stats.projectiles || 1); i++) {
            const stealth = isSsg3 && this.random() < GAME_CONFIG.SSG_L3_STEALTH_CHANCE;
            this.spawnProjectile(tile, target, {
                type: 'cruise',
                damage: dmg,
                speed: stats.projectileSpeed || 4.2,
                interceptable: stealth ? false : stats.interceptable !== false,
                trail: true,
            });
        }
        this.spawnMuzzleFlash(tile, target, { color: '#7aa0c0', size: 1.2, count: 3 });
        this._fireSfx(tile, 'launch_airstrike');
        return true;
    }

    /**
     * Carrier Group volley — naval air sortie. Multi-projectile, missile-consuming.
     * Lv3 "Air Wing" adds one extra stealth (non-interceptable) projectile per volley.
     */
    fireNavyCV(tile) {
        const p = this.players[tile.owner - 1];
        const s = tile.structure;
        const stats = s.stats;
        const { target, fromManual } = this._resolveTargetWithFlags(tile, stats, {
            missileSmart: true,
            allocMap: this._autoTargetAllocMap,
        });
        if (!target) return false;
        if (p.missiles < stats.missilesPerShot) return false;
        let dmg = stats.damage;
        if (this._inFriendlyL3PortAura(tile, tile.owner)) {
            dmg *= GAME_CONFIG.PORT_L3_NAVY_DAMAGE_MULT;
        }
        p.missiles -= stats.missilesPerShot;
        s.lastFiredAt = this.gameTime;
        if (this._autoTargetAllocMap && !fromManual) {
            const k = `${s.type}:${target.q},${target.r}`;
            this._autoTargetAllocMap.set(k, (this._autoTargetAllocMap.get(k) || 0) + 1);
        }
        const baseProj = stats.projectiles || 1;
        const isCv3 = s.level === 2 && stats.airWing;
        const totalProj = baseProj + (isCv3 ? 1 : 0);
        for (let i = 0; i < totalProj; i++) {
            const stealth = isCv3 && i === totalProj - 1; // last sortie is the stealth wing
            this.spawnProjectile(tile, target, {
                type: 'airstrike',
                damage: dmg,
                speed: stats.projectileSpeed || 5.5,
                interceptable: stealth ? false : stats.interceptable !== false,
                trail: true,
            });
        }
        this.spawnMuzzleFlash(tile, target, { color: '#bcd6e8', size: 1.4, count: 5 });
        this._fireSfx(tile, 'launch_airstrike');
        return true;
    }

    /**
     * ICBM Silo strategic strike — global range, massive splash, slow recharge, missile-heavy.
     * Projectile type is 'icbm'; only Lv3 AAS / Lv3 AF can intercept (see checkInterception()).
     */
    fireIcbm(tile) {
        const p = this.players[tile.owner - 1];
        const s = tile.structure;
        const stats = s.stats;
        const { target, fromManual } = this._resolveTargetWithFlags(tile, stats, {
            missileSmart: true,
            allocMap: this._autoTargetAllocMap,
        });
        if (!target) return false;
        if (p.missiles < stats.missilesPerShot) return false;
        p.missiles -= stats.missilesPerShot;
        s.lastFiredAt = this.gameTime;
        if (this._autoTargetAllocMap && !fromManual) {
            const k = `${s.type}:${target.q},${target.r}`;
            this._autoTargetAllocMap.set(k, (this._autoTargetAllocMap.get(k) || 0) + 1);
        }
        this.spawnProjectile(tile, target, {
            type: 'icbm',
            damage: stats.damage,
            speed: stats.projectileSpeed || 2.6,
            interceptable: true,
            trail: true,
            splash: true, // ICBM splash uses ICBM_SPLASH_MULT in impact()
        });
        this.spawnMuzzleFlash(tile, target, { color: '#ffd060', size: 3, count: 9 });
        this._fireSfx(tile, 'launch_rocket');
        return true;
    }

    fireGround(tile, projType) {
        const stats = tile.structure.stats;
        const target = this.resolveTarget(tile, stats);
        if (!target) return false;

        tile.structure.lastFiredAt = this.gameTime;
        let dmg = stats.damage;
        // USA Stryker BCT paint aura: bonus damage + faster cadence on the painted tile.
        const paint = this._strykerPaintMultsFor(tile, tile.owner, target);
        if (paint.dmgBonus) dmg *= 1 + paint.dmgBonus;
        tile.lastAction = this.gameTime - Math.floor(stats.interval * paint.rateBonus * this.effFor(tile));
        const count = stats.projectiles || 1;
        for (let i = 0; i < count; i++) {
            this.spawnProjectile(tile, target, {
                type: projType || 'ground',
                damage: dmg,
                speed: 3.5,
                interceptable: !!stats.interceptable,
                trail: false,
            });
        }
        if (projType === 'militia') {
            // Militia is intentionally cheap — no muzzle flash, quiet SFX.
            this._fireSfx(tile, 'launch_militia');
        } else {
            // Barracks: yellow-white muzzle flash + sharp crack.
            this.spawnMuzzleFlash(tile, target, { color: '#fff0a8', size: 1, count: 4 });
            this._fireSfx(tile, 'launch_barracks');
        }
        return true;
    }

    fireDrone(tile) {
        const stats = tile.structure.stats;
        const target = this.resolveTarget(tile, stats);
        if (!target) return false;

        tile.structure.lastFiredAt = this.gameTime;
        const s = tile.structure;
        const suL3 = s.type === 'SU' && s.level === 2 ? this._suSignatureId(tile) : null;

        // Damage modifiers applied at fire time (depend on shooter or target).
        let dmg = stats.damage;
        let interceptable = stats.interceptable !== false;
        let splash = false;

        if (suL3 === 'anti_ship' && this._isEnemyNavyTarget(target, tile.owner)) {
            dmg *= 1.5; // IDN Yakhont — coastal anti-ship.
        }
        if (suL3 === 'recon' && target.structure && target.maxHp > 0 && target.hp / target.maxHp < 0.5) {
            dmg *= 1.25; // TUR Bayraktar — finish-the-wounded loiter bonus.
        }
        if (suL3 === 'defender') {
            // SUI Réduit — homeland defender. Boost or penalty based on whose influence target sits in.
            dmg *= this._inOwnInfluenceTerritory(target, tile.owner) ? 1.6 : 0.8;
        }
        if (suL3 === 'entrenched') {
            // VNM Bastion-P — on shore (coastal land) the unit hits harder.
            if (tile.shoreIncome || this.isCoastalLand?.(tile)) dmg *= 1.2;
        }
        if (suL3 === 'kamikaze') {
            dmg *= 1.3;
            splash = true; // IRN Shahed — drone splash on impact (40% to adjacent, see impact()).
        }
        if (suL3 === 'terminal_maneuver') {
            interceptable = false; // RUS Iskander — non-interceptable.
        }

        // CHN "Saturation": every 4th salvo fires the regular volley + 2 extra projectiles.
        let projCount = stats.projectiles || 1;
        if (suL3 === 'saturation') {
            s._satShotCount = (s._satShotCount | 0) + 1;
            if (s._satShotCount % 4 === 0) projCount += 2;
        }

        for (let i = 0; i < projCount; i++) {
            this.spawnProjectile(tile, target, {
                type: 'drone',
                damage: dmg,
                speed: 3.5,
                interceptable,
                trail: true,
                splash,
                suL3, // carried for impact-time dispatch (POL first-strike, GBR bunker-buster, USA shoot_scoot, KSA gilded)
            });
        }
        this.spawnMuzzleFlash(tile, target, { color: '#78c8ff', size: 0.8, count: 3 });
        this._fireSfx(tile, 'launch_drone');
        return true;
    }

    /**
     * Generic firing path for faction-unique OFF / GND / NAV units. Drives the
     * common stat-flag mechanics: pctHpDmg, vsFort/Navy/Sub multipliers,
     * pierceTargets (line attack), preStock magazines, lifetime shots,
     * goldPerShot, treasuryDmgPer500, buildingScaleDmg, firstShotBonusPct,
     * dugInBonus, adjacency buff, ambushDmgBonus, autoSpread (multi-target burst),
     * chargeUpMs (long warm-up between shots).
     */
    fireFactionUnit(tile) {
        const p = this.players[tile.owner - 1];
        if (!p) return false;
        const s = tile.structure;
        const stats = s.stats;
        const cat = factionUnitCategory(s.type);
        if (cat === 'def' || cat === 'eco') return false;
        if ((stats.missilesPerShot ?? 0) > p.missiles) return false; // these don't fire here

        // Charge-up enforced via initial cooldown set in buildStructure — no per-fire check needed here.

        // Lifetime shots (Iran Bavar) — once exhausted, the structure is inert.
        if (stats.lifetimeShots != null) {
            const used = s._lifeShotsUsed || 0;
            if (used >= stats.lifetimeShots) return false;
        }

        // Gold-per-shot (Saudi Royal Guard) — bankrupt = no fire.
        if (stats.goldPerShot && p.gold < stats.goldPerShot) return false;
        if (stats.preStock != null && (s._preStockUsed ?? 0) >= stats.preStock) return false;

        // Utility/support units with no damage and no projectiles (USA Joint Targeting Cell, USA Stryker BCT)
        // tick for aura upkeep but never spawn projectiles. Their effects (paint/surveillance/range buff)
        // are applied passively from helper queries elsewhere; we just refresh `lastFiredAt`.
        if ((stats.damage || 0) === 0 && (stats.projectiles || 0) === 0) {
            // For paint aura (Stryker), set the painted tile to the current resolveTarget if any.
            if (stats.paintAura) {
                const tgt = this.resolveTarget(tile, stats);
                s._paintedTile = tgt ? { q: tgt.q, r: tgt.r } : null;
            }
            s.lastFiredAt = this.gameTime;
            return true;
        }

        // Resolve target.
        const target = this.resolveTarget(tile, stats);
        if (!target) return false;

        // Compute final damage.
        let dmg = stats.damage || 0;

        // Percent-HP damage (Russia Solntsepyok).
        if (stats.pctHpDmg && target.maxHp > 0) {
            const pctBonus = (target.hp || 0) * stats.pctHpDmg;
            dmg = Math.min(stats.pctHpDmgCap || Infinity, dmg + pctBonus);
        }

        // Anti-fortification (Saudi GBU-39).
        const t = target.structure?.type;
        if (stats.vsFortMult && (t === 'G' || t === 'B' || t === 'BUNK' || t === 'PT')) {
            dmg *= stats.vsFortMult;
        }
        // Anti-sub (UK Astute).
        if (stats.vsSubMult && t === 'SSG') dmg *= stats.vsSubMult;
        // Anti-navy (already handled by SU anti_ship; for completeness).
        if (stats.vsNavyMult && t && NAVY_BUILD_TYPES.has(t)) dmg *= stats.vsNavyMult;

        // Treasury-scaled damage (Saudi Royal Guard).
        if (stats.treasuryDmgPer500) {
            const bonus = Math.min(stats.treasuryDmgCap || 30, Math.floor(p.gold / 500) * stats.treasuryDmgPer500);
            dmg += bonus;
        }

        // Building-count scaling damage (Finland JASSM).
        if (stats.buildingScaleDmg) {
            const friendlyCount = this._friendlyBuildingCount(tile.owner);
            const bonus = Math.min(stats.buildingScaleCap || 0.6, friendlyCount * stats.buildingScaleDmg);
            dmg *= 1 + bonus;
        }

        // First shot of the game bonus (Vietnam Tunnel Launch).
        if (stats.firstShotBonusPct && !s._firedOnce) {
            dmg *= 1 + stats.firstShotBonusPct;
        }
        // UK SAS Raid Team — opening-strike flat damage bonus on the unit's first ever shot.
        if (stats.openingStrike && !s._firedOnce) {
            dmg += stats.openingStrike;
        }

        // Dug-in bonus (Japan Mountain Garrison) — applied to fire rate by being a self-buff,
        // we expose extra range/HP on build; here we use it as a damage boost when surrounded
        // by friendly tiles to keep the unit's identity in play.
        if (stats.dugInBonus && this._countFriendlyAdjTiles(tile, tile.owner) >= (stats.dugInMinFriendlyAdj || 3)) {
            // Range/HP bonus is handled at build/upgrade time; on-fire we add +20% dmg for being dug-in.
            dmg *= 1.2;
        }

        // Adjacency synergy (Italy Bersaglieri).
        if (stats.adjacencyDmg) {
            const n = Math.min(stats.adjacencyMax || 5, this._countFriendlyAdjGroundUnits(tile, tile.owner));
            dmg *= 1 + n * stats.adjacencyDmg;
        }

        // Ambush bonus (Finland Jäger) — +25% dmg if it's been >ambushCooldownMs since last shot.
        if (stats.ambushDmgBonus && stats.ambushCooldownMs) {
            const dt = this.gameTime - (s.lastFiredAt || 0);
            if (dt >= stats.ambushCooldownMs) dmg *= 1 + stats.ambushDmgBonus;
        }

        // Vengeance (Vietnam Kilo).
        if (stats.vengeanceDmgBonus && this._recentFriendlyLossNear(tile, tile.owner, 4, 8000)) {
            dmg *= 1 + stats.vengeanceDmgBonus;
        }

        // Home territory defender bonus (Japan Type 12).
        let projCount = stats.projectiles || 1;
        if (stats.homeTerritoryBonus?.extraProj && this._inOwnInfluenceTerritory(target, tile.owner)) {
            projCount += stats.homeTerritoryBonus.extraProj;
        }

        // Auto-spread (China Rocket Force) — distribute projectiles across multiple targets.
        const autoSpread = !!stats.autoSpread;

        // Pierce-line (Indonesia KCR) — single projectile flagged for line-pierce.
        const pierce = stats.pierceTargets || 0;

        // Pay costs.
        if (stats.goldPerShot) {
            p.gold -= stats.goldPerShot;
            p.stats.goldSpent += stats.goldPerShot;
        }
        if (stats.preStock != null) s._preStockUsed = (s._preStockUsed ?? 0) + 1;
        p.missiles -= stats.missilesPerShot ?? 0;
        if (stats.lifetimeShots != null) s._lifeShotsUsed = (s._lifeShotsUsed || 0) + 1;

        s.lastFiredAt = this.gameTime;
        s._firedOnce = true;

        // Projectile spec.
        const projType = cat === 'nav' ? 'navy' : cat === 'gnd' ? 'ground' : 'rocket';
        const splashFlag = !!stats.splash;
        const interceptable = stats.interceptable !== false;

        // Spawn projectiles.
        if (autoSpread && projCount > 1) {
            // China auto-distributed shells across nearby enemies.
            const targets = this._pickMultiTargets(tile, stats, projCount);
            for (const tgt of targets) {
                this.spawnProjectile(tile, tgt, {
                    type: projType,
                    damage: dmg,
                    speed: 3.0,
                    interceptable,
                    trail: true,
                    splash: splashFlag,
                    pierce,
                    splashRadius: stats.splashRadius || 1,
                });
            }
        } else if (pierce > 0) {
            // Single line-attack projectile.
            this.spawnProjectile(tile, target, {
                type: projType,
                damage: dmg,
                speed: 3.0,
                interceptable,
                trail: true,
                splash: false,
                pierce,
            });
        } else {
            for (let i = 0; i < projCount; i++) {
                // Türkiye Anadolu — one drone per volley is stealth (non-interceptable).
                const isStealthExtra = stats.stealthExtraProj && i === 0;
                // Poland NSM Coastal — afPierceChance grants a per-shot roll to bypass the first AF layer.
                const afPierce = stats.afPierceChance && this.random() < stats.afPierceChance;
                this.spawnProjectile(tile, target, {
                    type: projType,
                    damage: dmg,
                    speed: 3.0,
                    interceptable: isStealthExtra || afPierce ? false : interceptable,
                    trail: true,
                    splash: splashFlag,
                    splashRadius: stats.splashRadius || 1,
                    killRefundPct: stats.killRefundPct,
                    sourceType: s.type,
                });
            }
        }
        // USA Stryker BCT: paint the target tile so adjacent friendly B fire faster/harder on it.
        if (stats.paintAura) {
            s._paintedTile = { q: target.q, r: target.r };
        }

        this.spawnMuzzleFlash(tile, target, { color: '#ffb060', size: 1.4, count: 4 });
        this._fireSfx(
            tile,
            projType === 'navy' ? 'launch_navy' : projType === 'ground' ? 'launch_drone' : 'launch_rocket'
        );
        return true;
    }

    /** Count friendly land-buildable tiles in a radius (used for "dug-in" bonus). */
    _countFriendlyAdjTiles(tile, ownerId) {
        const h = new Hex(tile.q, tile.r);
        let n = 0;
        for (const ne of h.getNeighbors()) {
            const t = this.grid.getTile(ne.q, ne.r);
            if (t && t.owner === ownerId) n++;
        }
        return n;
    }

    /** Count friendly ground units (B/M/D + faction GND) adjacent to `tile`. */
    _countFriendlyAdjGroundUnits(tile, ownerId) {
        const h = new Hex(tile.q, tile.r);
        let n = 0;
        for (const ne of h.getNeighbors()) {
            const t = this.grid.getTile(ne.q, ne.r);
            if (!t?.structure || t.owner !== ownerId) continue;
            const ty = t.structure.type;
            if (ty === 'B' || ty === 'M' || ty === 'D') n++;
            else if (isFactionUnit(ty) && factionUnitCategory(ty) === 'gnd') n++;
        }
        return n;
    }

    /** True if a friendly structure was destroyed within `radius` hexes of `tile` in the last `msAgo` ms. */
    _recentFriendlyLossNear(tile, ownerId, radius, msAgo) {
        const cutoff = this.gameTime - msAgo;
        const losses = this._recentLossesByOwner?.get(ownerId);
        if (!losses || losses.length === 0) return false;
        for (const l of losses) {
            if (l.t < cutoff) continue;
            if (Hex.distance(tile, { q: l.q, r: l.r }) <= radius) return true;
        }
        return false;
    }

    /** Total friendly building count (used for FIN JASSM scaling). */
    _friendlyBuildingCount(ownerId) {
        this._ensureIndex();
        let n = 0;
        for (const t of this._structureTiles) {
            if (t.owner === ownerId) n++;
        }
        return n;
    }

    /** Pick N distinct enemy targets in range (used for CHN auto-spread). */
    _pickMultiTargets(tile, stats, n) {
        const out = [];
        const seen = new Set();
        const primary = this.resolveTarget(tile, stats);
        if (primary) {
            out.push(primary);
            seen.add(`${primary.q},${primary.r}`);
        }
        // Sweep tiles within stats.range for additional enemy structures.
        const range = stats.range || 5;
        for (const cand of this._structureTiles || []) {
            if (out.length >= n) break;
            if (!this.canTarget(tile, cand, range)) continue;
            const k = `${cand.q},${cand.r}`;
            if (seen.has(k)) continue;
            seen.add(k);
            out.push(cand);
        }
        // Pad with primary if not enough targets.
        while (out.length < n && out.length > 0) out.push(out[0]);
        return out;
    }

    // ========================================================================
    //  PROJECTILES
    // ========================================================================
    spawnProjectile(fromTile, toTile, opts) {
        const startPos = this.grid.hexToPixel(fromTile.q, fromTile.r);
        const endPos = this.grid.hexToPixel(toTile.q, toTile.r);
        const atkOwner = opts.owner ?? fromTile.owner;
        let dmg = opts.damage ?? 0;
        if (fromTile?.structure) {
            dmg *= this.getPlayerModsForOwner(atkOwner).dealtMult ?? 1;
        }
        if (fromTile?.structure && this._inFriendlyL3BarracksCommandAura(fromTile, atkOwner)) {
            dmg *= GAME_CONFIG.BARRACKS_L3_COMMAND_OUT_MULT;
        }
        this.projectiles.push({
            type: opts.type,
            owner: atkOwner,
            fromQR: { q: fromTile.q, r: fromTile.r },
            x: startPos.x,
            y: startPos.y,
            targetX: endPos.x,
            targetY: endPos.y,
            targetQR: { q: toTile.q, r: toTile.r },
            damage: dmg,
            speed: opts.speed,
            interceptable: opts.interceptable,
            splash: !!opts.splash,
            splashRadius: opts.splashRadius,
            pierce: opts.pierce || 0,
            killRefundPct: opts.killRefundPct,
            sourceType: opts.sourceType,
            trail: opts.trail,
            trailPts: [],
            color: COLORS[`PLAYER${atkOwner}`],
            // Faction signature L3 doctrine for impact-time dispatch (POL first_strike, GBR bunker_buster,
            // USA shoot_scoot kill credit, KSA gilded refund, IRN kamikaze splash on drones).
            suL3: opts.suL3 || null,
        });
        this._addIncomingHumanThreat(this.projectiles[this.projectiles.length - 1]);
    }

    _addIncomingHumanThreat(p) {
        if (p.owner === this.humanId) return;
        const tile = this.grid.getTile(p.targetQR.q, p.targetQR.r);
        if (!tile || tile.owner !== this.humanId) return;
        const k = `${p.targetQR.q},${p.targetQR.r}`;
        const n = (this._incomingThreatHumanRef.get(k) || 0) + 1;
        this._incomingThreatHumanRef.set(k, n);
        if (n === 1) this.incomingThreatHumanHexKeys.add(k);
        p._threatTrackedHuman = true;

        // Telegraphs an incoming strike in the event feed — throttled per-target to avoid spam.
        if (!this._lastIncomingLog) this._lastIncomingLog = new Map();
        const lastT = this._lastIncomingLog.get(k) || 0;
        if (this.gameTime - lastT > 3500) {
            this._lastIncomingLog.set(k, this.gameTime);
            const structName = tile.structure ? UNIT_STATS[tile.structure.type]?.name || tile.structure.type : 'tile';
            this.logEvent(p.owner, this.humanId, 'incoming', `Incoming ${p.type} → ${structName}`);
        }
    }

    _removeIncomingHumanThreat(p) {
        if (!p._threatTrackedHuman) return;
        const k = `${p.targetQR.q},${p.targetQR.r}`;
        const n = (this._incomingThreatHumanRef.get(k) || 0) - 1;
        if (n <= 0) {
            this._incomingThreatHumanRef.delete(k);
            this.incomingThreatHumanHexKeys.delete(k);
        } else {
            this._incomingThreatHumanRef.set(k, n);
        }
    }

    updateProjectiles() {
        const heavy = this.projectiles.length > 90;
        const trailCap = heavy ? 8 : 18;
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const p = this.projectiles[i];
            const dx = p.targetX - p.x;
            const dy = p.targetY - p.y;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist < 5) {
                this._removeIncomingHumanThreat(p);
                this.impact(p);
                this.projectiles.splice(i, 1);
            } else {
                if (p.trail) {
                    p.trailPts.push({ x: p.x, y: p.y });
                    if (p.trailPts.length > trailCap) p.trailPts.shift();
                }
                p._prevX = p.x;
                p._prevY = p.y;
                p.x += (dx / dist) * p.speed;
                p.y += (dy / dist) * p.speed;

                if (p.interceptable && this.checkInterception(p)) {
                    this._removeIncomingHumanThreat(p);
                    this.spawnBurst(p.x, p.y, '#00e5ff', heavy ? 4 : 8);
                    SFX.play('intercept');
                    this.logEvent(p.owner, null, 'intercepted', `${p.type} intercepted`);
                    this.projectiles.splice(i, 1);
                }
            }
        }
    }

    checkInterception(proj) {
        if (proj.interceptable === false) return false;
        // Türkiye KORAL Spoofer — enemy interceptable projectile entering KORAL aura has its targeting
        // re-rolled to a random friendly tile. One-shot effect per projectile (uses `_spoofed`).
        if (!proj._spoofed) {
            for (const t of this._structureTiles || []) {
                if (!t.structure?.stats?.koralSpoof) continue;
                if (t.owner === proj.owner || this.areAllied(t.owner, proj.owner)) continue;
                if (!t.structure.stats.range) continue;
                const hex = this.grid.pixelToHex(proj.x, proj.y);
                if (Hex.distance(hex, t) > t.structure.stats.range) continue;
                if (this.random() > t.structure.stats.koralSpoof) continue;
                // Pick a random friendly tile belonging to the spoofer.
                const friendlyTiles = (this._structureTiles || []).filter((x) => x.owner === t.owner && x !== t);
                if (friendlyTiles.length === 0) break;
                const pick = friendlyTiles[(this.random() * friendlyTiles.length) | 0];
                const newEnd = this.grid.hexToPixel(pick.q, pick.r);
                proj.targetQR = { q: pick.q, r: pick.r };
                proj.targetX = newEnd.x;
                proj.targetY = newEnd.y;
                proj._spoofed = true;
                break;
            }
        }
        this._ensureIndex();
        if (this._aasTiles.length === 0) return false;

        const prevX = proj._prevX ?? proj.x;
        const prevY = proj._prevY ?? proj.y;
        const dx = proj.x - prevX;
        const dy = proj.y - prevY;
        const moveDist = Math.sqrt(dx * dx + dy * dy);

        const steps = Math.max(1, Math.ceil(moveDist / (this.grid.hexSize * 0.5)));

        for (let s = 0; s <= steps; s++) {
            const t = steps === 0 ? 1 : s / steps;
            const sx = prevX + dx * t;
            const sy = prevY + dy * t;
            const hex = this.grid.pixelToHex(sx, sy);

            const eligible = [];
            for (const tile of this._aasTiles) {
                if (!tile.owner || tile.owner === proj.owner) continue;
                if (this.areAllied(tile.owner, proj.owner)) continue;
                if (tile.contested) continue;
                if ((tile.structure.charge || 0) <= 0) continue;
                // ICBM warheads can only be intercepted by Lv3 interceptors (Iron Dome / Aegis BMD).
                if (
                    proj.type === 'icbm' &&
                    GAME_CONFIG.ICBM_REQUIRES_L3_INTERCEPTOR &&
                    tile.structure.level !== 2 &&
                    !tile.structure.stats?.interceptsIcbm
                )
                    continue;
                // KSA THAAD `ballisticOnly`: only intercepts rocket / icbm types.
                if (tile.structure.stats?.ballisticOnly && proj.type !== 'rocket' && proj.type !== 'icbm') continue;

                let range = tile.structure.stats.range;
                if (tile.structure.type === 'AF' && tile.structure.level === 2 && proj.fromQR) {
                    const fTile = this.grid.getTile(proj.fromQR.q, proj.fromQR.r);
                    if (fTile?.structure && !fTile.buildable && NAVY_BUILD_TYPES.has(fTile.structure.type)) {
                        range += GAME_CONFIG.AF3_NAVY_ORIGIN_RANGE;
                    }
                }
                // USA Patriot Targeting Cell — bonus range on adjacent AAS.
                if (tile.structure.type === 'AAS') {
                    range += this._patriotAasBonus(tile, tile.owner).rangeBonus || 0;
                }
                // Faction `timeScaleHpRange` (Finland NASAMS Sisu): range scales with match minutes.
                if (tile.structure.stats?.timeScaleHpRange) {
                    const cfg = tile.structure.stats.timeScaleHpRange;
                    const mins = this.gameTime / 60000;
                    const mult = 1 + Math.min(cfg.cap || 0.6, mins * (cfg.rangePerMin || 0));
                    range = Math.floor(range * mult);
                }
                if (Hex.distance(hex, tile) <= range) eligible.push(tile);
            }
            if (eligible.length === 0) continue;

            let best = eligible[0];
            let bestD = Hex.distance(best, hex);
            for (let i = 1; i < eligible.length; i++) {
                const t = eligible[i];
                const d = Hex.distance(t, hex);
                if (d < bestD) {
                    best = t;
                    bestD = d;
                } else if (d === bestD) {
                    if (t.q < best.q || (t.q === best.q && t.r < best.r)) {
                        best = t;
                    }
                }
            }
            if (proj.fromQR) {
                const srcShot = this.grid.getTile(proj.fromQR.q, proj.fromQR.r);
                if (srcShot) {
                    srcShot.navyIlluminatedUntil = this.gameTime + (GAME_CONFIG.NAVY_ILLUM_MS || 3000);
                }
            }
            best.structure.charge--;
            const interceptor = best.owner ? this.players[best.owner - 1] : null;
            if (interceptor?.stats) interceptor.stats.missilesIntercepted++;
            // ITA SAMP/T reflect-intercept: chance to return-fire at the source for a fraction of the original damage.
            const reflect = best.structure.stats?.reflectIntercept;
            if (reflect && this.random() < reflect && proj.fromQR) {
                const sourceTile = this.grid.getTile(proj.fromQR.q, proj.fromQR.r);
                if (sourceTile?.structure && sourceTile.owner === proj.owner) {
                    const reflectDmg = (proj.damage || 0) * (best.structure.stats.reflectDmgMult || 0.5);
                    if (reflectDmg > 0) {
                        this.spawnProjectile(best, sourceTile, {
                            type: 'rocket',
                            damage: reflectDmg,
                            speed: 4.0,
                            interceptable: false,
                            trail: true,
                        });
                    }
                }
            }
            // ITA Concordia Belltower: every intercept refunds a small gold bounty.
            if (best.structure.stats?.interceptRefundGold && interceptor) {
                const g = best.structure.stats.interceptRefundGold;
                interceptor.gold += g;
                if (interceptor.stats) interceptor.stats.goldEarned += g;
            }
            return true;
        }
        return false;
    }

    impact(proj) {
        const tile = this.grid.getTile(proj.targetQR.q, proj.targetQR.r);

        // Tier the visual/audio weight of the impact by projectile type.
        const IMPACT_TIER = {
            rocket: { burst: 18, color: '#ffb060', shake: 4, sfx: 'impact_big' },
            airstrike: { burst: 22, color: '#ffe9c0', shake: 5, sfx: 'impact_big' },
            icbm: { burst: 60, color: '#ffd060', shake: 10, sfx: 'impact_big' },
            navy: { burst: 16, color: '#5aa0c0', shake: 3, sfx: 'impact_big' },
            cruise: { burst: 20, color: '#8aa0b8', shake: 4, sfx: 'impact_big' },
            drone: { burst: 7, color: '#78c8ff', shake: 1, sfx: 'impact_small' },
            ground: { burst: 5, color: '#fff0a0', shake: 1, sfx: 'impact_small' },
            militia: { burst: 4, color: '#ffe680', shake: 0, sfx: 'impact_small' },
        };
        const tier = IMPACT_TIER[proj.type] || IMPACT_TIER.ground;
        this.spawnBurst(proj.targetX, proj.targetY, tier.color, tier.burst);
        this.screenShake = Math.min(10, this.screenShake + tier.shake);
        if (tile && this._humanSees(tile)) SFX.play(tier.sfx);

        if (tile?.structure && (tile.owner === proj.owner || this.areAllied(tile.owner, proj.owner))) {
            return;
        }

        if (tile && tile.structure) {
            let dmg = proj.damage;
            // EW Jammer (soft-kill defense): for interceptable projectile types, friendly EW coverage
            // reduces damage and (L3 only) has a chance to fully spoof the missile.
            const ewElig =
                proj.interceptable !== false &&
                (proj.type === 'rocket' ||
                    proj.type === 'airstrike' ||
                    proj.type === 'navy' ||
                    proj.type === 'cruise' ||
                    proj.type === 'drone');
            if (ewElig) {
                const ew = this._ewCoverageFor(tile, tile.owner);
                if (ew) {
                    if (ew.cancelChance > 0 && this.random() < ew.cancelChance) {
                        // Spoofed: missile passes harmlessly. Skip damage entirely.
                        this.logEvent(proj.owner, tile.owner, 'defense', `EW jammer spoofed incoming ${proj.type}`);
                        return;
                    }
                    if (ew.mult < 1) dmg *= ew.mult;
                }
            }
            // POL "first_strike": +50% versus full-HP targets (snapshot BEFORE applying this hit).
            if (proj.suL3 === 'first_strike' && tile.hp >= tile.maxHp - 0.01) dmg *= 1.5;
            // GBR "bunker_buster": +50% versus high-value structures (G, B, PT, M3 = M with radius).
            if (proj.suL3 === 'bunker_buster') {
                const st = tile.structure?.type;
                if (st === 'G' || st === 'B' || st === 'PT' || (st === 'M' && tile.structure.stats?.radius)) {
                    dmg *= 1.5;
                }
            }
            // AF3 "Aegis BMD" illumination — naval projectiles hitting an illuminated tile do extra damage.
            if (
                (proj.type === 'navy' || proj.type === 'cruise') &&
                tile.navyIlluminatedUntil &&
                this.gameTime < tile.navyIlluminatedUntil
            ) {
                dmg *= GAME_CONFIG.AF3_ILLUM_DMG_MULT;
            }
            this._applyDamage(proj, tile, dmg);
        }

        // IDN KCR Missile Cutter Dock — line-pierce: after the primary impact, chain through up to
        // `pierce` more enemy structures roughly in line, each taking 25% less damage than the last.
        if (proj.pierce && proj.pierce > 0 && proj.fromQR) {
            const src = this.grid.getTile(proj.fromQR.q, proj.fromQR.r);
            const tgt = this.grid.getTile(proj.targetQR.q, proj.targetQR.r);
            if (src && tgt) {
                const dq = tgt.q - src.q,
                    dr = tgt.r - src.r;
                let curDmg = proj.damage * 0.75;
                let curQ = tgt.q + dq,
                    curR = tgt.r + dr;
                for (let i = 0; i < proj.pierce; i++) {
                    const nextTile = this.grid.getTile(curQ, curR);
                    if (!nextTile?.structure || !nextTile.owner) break;
                    if (this.areAllied(nextTile.owner, proj.owner) || nextTile.owner === proj.owner) break;
                    this._applyDamage(proj, nextTile, curDmg);
                    curDmg *= 0.75;
                    curQ += dq;
                    curR += dr;
                }
            }
        }

        if (proj.splash) {
            const fraction =
                proj.type === 'icbm'
                    ? GAME_CONFIG.ICBM_SPLASH_MULT
                    : proj.suL3 === 'kamikaze'
                      ? 0.28
                      : GAME_CONFIG.RL_L3_SPLASH_MULT;
            for (const other of this.grid.getTilesInRadius(proj.targetQR, proj.splashRadius ?? 1)) {
                if (other !== tile) this._applyDamage(proj, other, proj.damage * fraction, true);
            }
        }
    }

    _applyDamage(proj, tile, dmg, area = false) {
        if (!tile?.structure || !tile.owner || tile.owner === proj.owner || this.areAllied(tile.owner, proj.owner))
            return;
        if (this._inFriendlyL3BarracksCommandAura(tile, tile.owner)) {
            dmg *= GAME_CONFIG.BARRACKS_L3_COMMAND_IN_MULT;
        }
        // ITA "aegis_aura": friendly L3 Aster Battery within 3 hex reduces incoming damage by 15%.
        if (this._inFriendlyAegisAura(tile, tile.owner)) dmg *= 0.85;
        // Faction-unique DR aura (Switzerland Réduit, Japan Logistics Hub L3).
        const drMult = this._friendlyDrAuraMult(tile, tile.owner);
        if (drMult < 1) dmg *= drMult;
        // Switzerland Réduit Casemate splash-resist.
        if (area && tile.structure?.stats?.splashResist) dmg *= 1 - tile.structure.stats.splashResist;
        // Bunker Lv3 "Hardened": the bunker itself takes 25% less damage from all sources.
        if (tile.structure.type === 'BUNK' && tile.structure.level === 2) {
            dmg *= GAME_CONFIG.BUNK_L3_TAKEN_MULT;
        }
        if (
            tile.structure.type === 'SU' &&
            tile.structure.level === 2 &&
            this._suSignatureId(tile) === 'entrenched' &&
            this.isCoastalLand(tile)
        )
            dmg *= 0.75;
        dmg *= this.getPlayerModsForOwner(tile.owner).takenMult ?? 1;
        tile.hp -= dmg;
        tile.lastDamageTime = this.gameTime;

        const attacker = this.players[proj.owner - 1];
        const defender = this.players[tile.owner - 1];
        if (attacker) attacker.stats.damageDealt += dmg;
        if (defender) defender.stats.damageTaken += dmg;

        if (tile.owner === this.humanId && proj.owner !== this.humanId) {
            this.pushEvent({ kind: 'hit', tile: { q: tile.q, r: tile.r }, t: this.gameTime });
            this.lastOwnDamageTile = { q: tile.q, r: tile.r };
        }

        const st = tile.structure;
        const structName = st?.displayName || UNIT_STATS[st?.type]?.name || st?.type;
        this.logEvent(
            proj.owner,
            tile.owner,
            'hit',
            `${proj.type}${area ? ' splash' : ''} hit ${structName} (-${Math.round(dmg * 10) / 10} HP)`
        );

        if (tile.hp <= 0) {
            // Capture base build cost BEFORE destroyStructure() nulls the reference (KSA gilded refund).
            const victimBaseCost = UNIT_STATS[st?.type]?.levels?.[0]?.cost || 0;
            const victimOwner = tile.owner;
            this.destroyStructure(tile, proj.owner);
            this._onSU3Kill(proj, victimBaseCost, victimOwner);
            this._onFactionKill(proj, victimBaseCost, victimOwner, tile);
            this._trackRecentLoss(victimOwner, tile);
        }
    }

    /**
     * Faction signature L3 kill triggers:
     *  - USA shoot_scoot: source SU3 tile's next salvo is ready 40% sooner.
     *  - KSA gilded:      refund 25% of victim's L1 base build cost to the attacker.
     */
    _onSU3Kill(proj, victimBaseCost, victimOwner) {
        if (!proj || !proj.suL3) return;
        if (proj.suL3 === 'shoot_scoot') {
            const src = this.grid.getTile(proj.fromQR?.q, proj.fromQR?.r);
            // Source may have been destroyed/replaced between fire and impact; silently skip if not matching.
            if (src?.structure?.type === 'SU' && src.structure.level === 2 && src.owner === proj.owner) {
                // Throttle: a single HIMARS can only trigger the speed-up once every 10s (anti-cheese vs M1 spam).
                const SHOOT_SCOOT_COOLDOWN_MS = 10_000;
                if (this.gameTime - (src.structure._lastScootAt || -Infinity) >= SHOOT_SCOOT_COOLDOWN_MS) {
                    const interval = src.structure.stats?.interval ?? 0;
                    src.lastAction = (src.lastAction || 0) - interval * 0.4;
                    src.structure._lastScootAt = this.gameTime;
                }
            }
        } else if (proj.suL3 === 'gilded') {
            const attacker = this.players?.[proj.owner - 1];
            if (attacker && victimBaseCost > 0 && proj.owner !== victimOwner) {
                const refund = Math.floor(victimBaseCost * 0.25);
                attacker.gold += refund;
                if (attacker.stats) attacker.stats.goldEarned += refund;
            }
        }
    }

    /**
     * Faction-unique on-kill triggers — runs alongside _onSU3Kill:
     *   - projectile.killRefundPct (KSA Al-Riyadh) refunds the attacker.
     *   - USA Wall Street Exchange refunds 4-8% of victim cost to its owner if
     *     a friendly Wall Street is within killRefundRange of the kill tile.
     *   - POL Husaria Marshalling Yard banks +killBonusGold per kill within killBonusRange.
     */
    _onFactionKill(proj, victimBaseCost, victimOwner, victimTile) {
        if (!proj || victimBaseCost <= 0 || proj.owner === victimOwner) return;
        const attacker = this.players?.[proj.owner - 1];
        if (!attacker) return;
        // Projectile-level refund (KSA Al-Riyadh, future units).
        if (proj.killRefundPct) {
            const refund = Math.floor(victimBaseCost * proj.killRefundPct);
            if (refund > 0) {
                attacker.gold += refund;
                if (attacker.stats) attacker.stats.goldEarned += refund;
            }
        }
        // Scan attacker's ECO faction-unique structures for proximity-based kill payouts.
        this._ensureIndex();
        for (const t of this._structureTiles) {
            if (t.owner !== proj.owner || !t.structure) continue;
            const stats = t.structure.stats;
            if (!isFactionUnit(t.structure.type)) continue;
            // Wall Street Exchange: kill refund aura.
            if (stats.killRefundPct && stats.killRefundRange) {
                if (Hex.distance(t, victimTile) <= stats.killRefundRange) {
                    const refund = Math.floor(victimBaseCost * stats.killRefundPct);
                    if (refund > 0) {
                        attacker.gold += refund;
                        if (attacker.stats) attacker.stats.goldEarned += refund;
                    }
                }
            }
            // Husaria Marshalling Yard: flat gold-per-kill bonus.
            if (stats.killBonusGold && stats.killBonusRange) {
                if (Hex.distance(t, victimTile) <= stats.killBonusRange) {
                    t.structure._pendingKillGold = (t.structure._pendingKillGold || 0) + stats.killBonusGold;
                }
            }
        }
    }

    /** POL PILICA: on death, fire N invisible-projectile intercepts at the nearest incoming enemy missiles. */
    _firePilicaDeathBurst(tile, ownerId, n) {
        const me = this.players?.[ownerId - 1];
        let consumed = 0;
        for (let i = this.projectiles.length - 1; i >= 0 && consumed < n; i--) {
            const proj = this.projectiles[i];
            if (!proj.interceptable || proj.owner === ownerId) continue;
            if (this.areAllied(proj.owner, ownerId)) continue;
            // Splice it out as if intercepted.
            this._removeIncomingHumanThreat?.(proj);
            this.projectiles.splice(i, 1);
            if (me?.stats) me.stats.missilesIntercepted++;
            consumed++;
        }
    }

    // A treasury links to the nearest factory. Multiple links use the best
    // bonus only. Recompute from the base tier instead of compounding HP.
    _refreshFlagships() {
        this._ensureIndex();
        const factories = this._structureTiles.filter((t) => t.structure.type === 'MF');
        const links = new Map();
        for (const treasury of this._structureTiles) {
            const buff = treasury.structure.stats.flagshipBuff;
            if (!buff || treasury.contested) continue;
            let nearest = null;
            for (const mf of factories) {
                if (mf.owner !== treasury.owner) continue;
                if (!nearest || Hex.distance(mf, treasury) < Hex.distance(nearest, treasury)) nearest = mf;
            }
            if (nearest && (!links.has(nearest) || links.get(nearest).hp < buff.hp)) links.set(nearest, buff);
        }
        for (const mf of factories) {
            const buff = links.get(mf);
            const base = mf.structure.stats.hp;
            const max = base + Math.floor(base * (buff?.hp ?? 0));
            if (max !== mf.maxHp) {
                mf.hp = (mf.hp * max) / mf.maxHp;
                mf.maxHp = max;
            }
            mf.structure._flagshipOutput = 1 + (buff?.output ?? 0);
        }
    }

    /** SUI Patrouilleboot 16: water tile must be within `maxD` hex of any owned land tile. */
    _withinFriendlyLandHexes(tile, ownerId, maxD) {
        for (const t of this.grid.tiles.values()) {
            if (!t.buildable) continue;
            if (t.owner !== ownerId) continue;
            if (Hex.distance(tile, t) <= maxD) return true;
        }
        return false;
    }
    /** China Five-Year Plan: discount factory build cost when a Combine is within range. Non-stacking (best discount wins). */
    _mfCostWithDiscount(tile, ownerId, baseCost) {
        this._ensureIndex();
        let bestDisc = 0;
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId || !t.structure) continue;
            const stats = t.structure.stats;
            if (!stats?.mfCostDiscount) continue;
            if (Hex.distance(tile, t) > (stats.mfCostDiscountRadius || 0)) continue;
            if (stats.mfCostDiscount > bestDisc) bestDisc = stats.mfCostDiscount;
        }
        return Math.floor(baseCost * (1 - bestDisc));
    }
    /** China Five-Year Plan: 15% MF build cost paid back as rebate. */
    _mfRebateBonus(tile, ownerId, paidCost) {
        this._ensureIndex();
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId || !t.structure) continue;
            const stats = t.structure.stats;
            if (!stats?.mfCostDiscount) continue;
            if (Hex.distance(tile, t) > (stats.mfCostDiscountRadius || 0)) continue;
            return Math.floor(paidCost * 0.15);
        }
        return 0;
    }
    /** Russia Iskander Bunker / China HQ-9: friendly MF rate boost when neighbouring a Bunker Depot or Magazine Park. */
    _mfRateBoostMultFor(tile, ownerId) {
        this._ensureIndex();
        let best = 1;
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId || !t.structure) continue;
            const stats = t.structure.stats;
            if (!stats?.mfRateBoost) continue;
            if (Hex.distance(tile, t) > (stats.mfRateBoostRadius || 0)) continue;
            const mult = 1 + stats.mfRateBoost;
            if (mult > best) best = mult;
        }
        return best;
    }
    /** China HQ-9 Magazine Park: adjacent friendly launcher RoF boost. */
    _launcherRofBoostFor(tile, ownerId) {
        this._ensureIndex();
        let best = 1;
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId || !t.structure) continue;
            const stats = t.structure.stats;
            if (!stats?.launcherRofBoost) continue;
            if (Hex.distance(tile, t) > (stats.launcherRofRadius || 1)) continue;
            const mult = 1 + stats.launcherRofBoost;
            if (mult > best) best = mult;
        }
        return best;
    }
    /** USA Patriot Targeting Cell: nearby friendly AAS get +range and +chargeCap. */
    _patriotAasBonus(tile, ownerId) {
        this._ensureIndex();
        let bestRange = 0;
        let bestCap = 0,
            protectedLink = false;
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId || !t.structure) continue;
            const stats = t.structure.stats;
            if (!stats?.aasAuraRange || t.contested) continue;
            if (Hex.distance(tile, t) > stats.aasAuraRange) continue;
            if (stats.ignoreEwOnCuedAas) protectedLink = true;
            if ((stats.aasAuraRangeBonus || 0) > bestRange) bestRange = stats.aasAuraRangeBonus;
            if ((stats.aasAuraCapBonus || 0) > bestCap) bestCap = stats.aasAuraCapBonus;
        }
        return { rangeBonus: bestRange, capBonus: bestCap, protected: protectedLink };
    }
    /** USA Stryker BCT: paint aura — friendly B in radius fire faster + harder at the painted tile.
     *  `rangeBonus` in the unit stats is the rate-of-fire bonus (interval shrinks by that fraction). */
    _strykerPaintMultsFor(srcTile, ownerId, targetTile) {
        this._ensureIndex();
        for (const t of this._structureTiles) {
            if (t.owner !== ownerId || !t.structure) continue;
            const stats = t.structure.stats;
            if (!stats?.paintAura || t.contested) continue;
            if (Hex.distance(srcTile, t) > stats.paintAura.radius) continue;
            const painted = t.structure._paintedTile;
            if (!painted || painted.q !== targetTile.q || painted.r !== targetTile.r) continue;
            return { dmgBonus: stats.paintAura.dmgBonus || 0, rateBonus: stats.paintAura.rangeBonus || 0 };
        }
        return { dmgBonus: 0, rateBonus: 0 };
    }

    /** Track recent friendly losses for the Vietnam Kilo vengeance flag. */
    _trackRecentLoss(ownerId, tile) {
        if (!ownerId || !tile) return;
        if (!this._recentLossesByOwner) this._recentLossesByOwner = new Map();
        let arr = this._recentLossesByOwner.get(ownerId);
        if (!arr) {
            arr = [];
            this._recentLossesByOwner.set(ownerId, arr);
        }
        arr.push({ q: tile.q, r: tile.r, t: this.gameTime });
        if (arr.length > 32) arr.shift();
    }

    // ========================================================================
    //  PARTICLES
    // ========================================================================
    spawnBurst(x, y, color, n = 10) {
        if (this.projectiles.length > 85) n = Math.min(n, 7);
        for (let i = 0; i < n; i++) {
            if (this.particles.length >= GAME_CONFIG.MAX_PARTICLES) {
                this.particles.shift();
            }
            const a = Math.random() * Math.PI * 2;
            const sp = 0.8 + Math.random() * 2.4;
            this.particles.push({
                x,
                y,
                vx: Math.cos(a) * sp,
                vy: Math.sin(a) * sp,
                life: 25 + Math.random() * 20,
                age: 0,
                color,
            });
        }
    }

    updateParticles() {
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.vx *= 0.94;
            p.vy *= 0.94;
            p.age++;
            if (p.age >= p.life) this.particles.splice(i, 1);
        }
    }

    pushEvent(ev) {
        this.events.push(ev);
        if (this.events.length > 40) this.events.shift();
    }
    pruneEvents() {
        this.events = this.events.filter((e) => this.gameTime - e.t < 3500);
    }

    // ========================================================================
    //  COMBAT LOG (persistent, separate from transient events)
    // ========================================================================
    logEvent(attackerId, defenderId, kind, message) {
        const entry = {
            t: this.gameTime,
            attackerId,
            defenderId,
            kind,
            message,
        };
        this.combatLog.push(entry);
        if (this.combatLog.length > 200) this.combatLog.shift();
    }

    // ========================================================================
    //  BUILD / DESTROY / DEMOLISH
    // ========================================================================
    // Shared by pointer preview, paid placement and scripted scenario setup.
    buildPreview(tile, type, ownerId, levelIdx = 0, free = false) {
        const p = this.players[ownerId - 1];
        const stats = UNIT_STATS[type]?.levels?.[levelIdx];
        const reject = (reason) => ({ ok: false, reason });
        if (!p || this.ended || this.defeated.has(ownerId)) return reject('Match finished');
        if (!tile || this.grid.getTile(tile.q, tile.r) !== tile || !stats || !Number.isInteger(levelIdx))
            return reject('Invalid site or unit');
        if (!free && (this.training || this.campaign) && (type === 'SU' || isFactionUnit(type)))
            return reject('National units are available in skirmish');
        if (!free && isFactionUnit(type) && FACTION_UNIT_STATS[type].factionCode !== getFaction(p.factionId).code)
            return reject('This unit belongs to another nation');
        if (tile.contested) return reject('Tile is contested');
        if (tile.structure) return reject('That hex already has a structure');
        if (NAVY_BUILD_TYPES.has(type)) {
            const coastal = type === 'POL_NAV' && this.isCoastalLand(tile);
            if (!coastal && !this.canBuildNavyOn(tile, ownerId))
                return reject(type === 'POL_NAV' ? 'Choose owned water or coastal land' : 'Choose owned water');
            if (type === 'SUI_NAV' && !this._withinFriendlyLandHexes(tile, ownerId, 4))
                return reject('Choose water within four hexes of friendly land');
        } else if (!tile.buildable) return reject('Choose a land tile');
        if (type === 'PT' && !this.isCoastalLand(tile)) return reject('Choose coastal land next to water');
        if (type === 'M') {
            if (!this.isVisibleTo(tile, ownerId)) return reject('No vision here');
            if (tile.owner != null && tile.owner !== ownerId) return reject('Choose friendly or neutral land');
            if (p.units.M >= this.militiaCap(p)) return reject('Militia limit reached');
        } else if (tile.owner !== ownerId) return reject('Choose your own territory');

        const cost = free ? 0 : type === 'MF' ? this._mfCostWithDiscount(tile, ownerId, stats.cost) : stats.cost;
        const rebate = type === 'MF' && !free ? this._mfRebateBonus(tile, ownerId, cost) : 0;
        const budget = this.campaign?.objective?.budget;
        if (!free && ownerId === 1 && budget != null && cost - rebate > budget)
            return reject('Exceeds construction allowance');
        const ok = free || p.gold >= cost;
        return { ok, cost, rebate, reason: ok ? null : `Need $${cost} to build` };
    }

    buildStructure(tile, type, ownerId, levelIdx = 0, free = false, isStarter = false) {
        const { ok, cost, rebate } = this.buildPreview(tile, type, ownerId, levelIdx, free);
        if (!ok) return false;
        const p = this.players[ownerId - 1];
        const def = UNIT_STATS[type];
        const stats = def.levels[levelIdx];
        if (!free && ownerId === 1 && this.campaign?.objective?.budget != null)
            this.campaign.objective.budget -= cost - rebate;
        p.gold += rebate - cost;
        p.stats.goldSpent += cost;
        p.stats.goldEarned += rebate;
        // AAS starts with 0 charge — it needs BUILD_COOLDOWNS.AAS ms before its first recharge.
        tile.structure = { type, level: levelIdx, stats, charge: 0, target: null, lastFiredAt: 0 };
        tile.structure.paidGold = Math.max(0, cost - rebate - (stats.goldLumpOnBuild || 0));
        // Iran Sanctions Bazaar — pre-stocked gold lump on build.
        if (stats.goldLumpOnBuild) {
            p.gold += stats.goldLumpOnBuild;
            p.stats.goldEarned += stats.goldLumpOnBuild;
        }
        if (stats.flagshipBuff) this._hasFlagships = true;
        // Pre-stocked silos (Iran Fateh) start fully loaded with their internal magazine.
        if (stats.preStock != null) {
            tile.structure._preStockUsed = 0;
        }
        // Bavar-style lifetime intercepts — start with full charge from cap (free).
        if (stats.lifetimeShots != null) {
            tile.structure.charge = stats.chargeCap || stats.lifetimeShots;
        }
        if (type === 'SU') {
            tile.structure.displayName = getSpecialUnitLabelForPlayer(this, ownerId);
        }
        tile.owner = ownerId;
        tile.hp = stats.hp || 100;
        tile.maxHp = tile.hp;
        // JPN Mountain Garrison dug-in bonus — if the placement tile borders enough friendly tiles,
        // increase the unit's HP and range. Stats are shallow-cloned so the bump doesn't leak into
        // other instances of the same tier.
        if (stats.dugInBonus && this._countFriendlyAdjTiles(tile, ownerId) >= (stats.dugInMinFriendlyAdj || 3)) {
            const hpAdd = Math.floor(tile.maxHp * (stats.dugInBonus.hp || 0));
            tile.maxHp += hpAdd;
            tile.hp += hpAdd;
            if (stats.dugInBonus.range) {
                tile.structure.stats = { ...stats, range: (stats.range || 0) + stats.dugInBonus.range };
            }
        }
        // IDN KCR-60 Archipelago Boat — +range when built within 2 hex of owned land.
        if (stats.landAdjRangeBonus) {
            const nearLand = this._withinFriendlyLandHexes(tile, ownerId, 2);
            if (nearLand) {
                tile.structure.stats = { ...stats, range: (stats.range || 0) + stats.landAdjRangeBonus };
            }
        }
        // ITA Bersaglieri Concord adjacency HP bonus — applied at build (re-evaluated never; intentional snapshot).
        if (stats.adjacencyHp && stats.adjacencyMax) {
            const n = Math.min(stats.adjacencyMax, this._countFriendlyAdjGroundUnits(tile, ownerId));
            if (n > 0) {
                const hpAdd = Math.floor(tile.maxHp * n * stats.adjacencyHp);
                tile.maxHp += hpAdd;
                tile.hp += hpAdd;
            }
        }

        // Apply initial build cooldown: offset lastAction so the first action fires at T + cooldown.
        let buildCooldown = GAME_CONFIG.BUILD_COOLDOWNS[type] ?? 0;
        // Charge-up units (CHN_OFF DF-17, POL_GND Hussar Charge) — add chargeUpMs to the initial wait.
        if (stats.chargeUpMs) buildCooldown = Math.max(buildCooldown, stats.chargeUpMs);
        const structInterval =
            type === 'MF'
                ? stats.produceInterval || 10000
                : type === 'AAS' || type === 'AF'
                  ? stats.rechargeInterval || 12000
                  : stats.interval || 10000;
        tile.lastAction = this.gameTime + (buildCooldown - structInterval);

        // Store cooldown window so the renderer can draw a "warming up" arc.
        if (buildCooldown > 0) {
            tile.buildCooldownStart = this.gameTime;
            tile.buildCooldownUntil = this.gameTime + buildCooldown;
        } else {
            tile.buildCooldownStart = 0;
            tile.buildCooldownUntil = 0;
        }

        if (type === 'MF' && isStarter) {
            tile.lastAction = this.gameTime - structInterval - 1;
            tile.buildCooldownStart = 0;
            tile.buildCooldownUntil = 0;
        }

        tile.lastDamageTime = 0;
        tile.contested = false;

        if (type === 'G' && !free) {
            tile.govWarmupUntil = this.gameTime + GAME_CONFIG.GOV_WARMUP_MS;
        }

        if (type === 'M') p.units.M++;

        if (
            !free &&
            !this.training &&
            !this.campaign &&
            !p.grantPaid &&
            p.factionId === 0 &&
            p.leaderIdx === 0 &&
            (type === 'TH' || type === 'MF')
        ) {
            // Infrastructure Bill counts new paid construction in the starting district only.
            const home = this.grid.starts[ownerId - 1];
            if (Hex.distance(home, tile) <= UNIT_STATS.G.levels[GAME_CONFIG.STARTER_GOV_LEVEL].radius) {
                p.projects ??= {};
                p.projects[type] = true;
                if (p.projects.TH && p.projects.MF) {
                    p.grantPaid = true;
                    p.gold += 80;
                    p.stats.goldEarned += 80;
                    this.logEvent(ownerId, null, 'grant', 'Infrastructure Bill · +$80');
                }
            }
        }
        p.stats.structuresBuilt++;
        const buildLabel = type === 'SU' ? tile.structure.displayName || def.name : def.name;
        this.logEvent(ownerId, null, 'build', `Built ${buildLabel}`);
        this._markStructuresDirty();
        if (!isStarter) this.updateBorders();
        return true;
    }

    destroyStructure(tile, attackerId = null, isDemolish = false) {
        if (tile.structure) {
            const p = this.players[tile.owner - 1];
            const t = tile.structure.type;
            const stats = tile.structure.stats;
            if (p && t === 'M') {
                p.units.M = Math.max(0, p.units.M - 1);
            }

            // POL PILICA "Death Burst": on death, fire N free interceptors at the closest enemy projectile.
            if (stats?.deathInterceptors && tile.owner) {
                this._firePilicaDeathBurst(tile, tile.owner, stats.deathInterceptors);
            }
            // These coins were never in the wallet. Voluntary demolition
            // releases them. Destruction forfeits only the held balance.
            if (stats?.vaultCap && tile.structure._vaultStored && p) {
                const held = tile.structure._vaultStored;
                if (isDemolish) {
                    p.gold += held;
                    p.stats.goldEarned += held;
                }
                this.logEvent(
                    tile.owner,
                    attackerId,
                    'vault',
                    isDemolish ? 'Vault paid out $' + Math.floor(held) : 'Vault lost $' + Math.floor(held)
                );
            }

            if (p && !isDemolish) p.stats.structuresLost++;
            if (attackerId && attackerId !== tile.owner) {
                const attacker = this.players[attackerId - 1];
                if (attacker) attacker.stats.structuresDestroyed++;
            }

            const structName = UNIT_STATS[t]?.name || t;
            this.logEvent(attackerId, tile.owner, 'kill', `${structName} destroyed`);

            if (tile.owner === this.humanId) {
                this.lastOwnDamageTile = { q: tile.q, r: tile.r };
            }

            tile.structure = null;
            tile.hp = 0;
            tile.maxHp = 0;

            if (this.selectedTile === tile) this.selectedTile = null;
            this._markStructuresDirty();
        }
        this.updateBorders();
    }

    demolitionRefund(tile) {
        return Math.floor((tile.structure?.paidGold ?? 0) * GAME_CONFIG.DEMOLISH_REFUND_MULT);
    }

    demolishStructure(tile, ownerId) {
        if (this.ended || !tile?.structure || tile.owner !== ownerId) return false;
        const def = UNIT_STATS[tile.structure.type];
        if (!def) return false;
        const refund = this.demolitionRefund(tile);
        const p = this.players[ownerId - 1];
        if (p) {
            p.gold += refund;
            p.stats.goldEarned += refund;
            if (ownerId === 1 && this.campaign?.objective?.budget != null) this.campaign.objective.budget += refund;
        }

        this.logEvent(ownerId, null, 'demolish', `Demolished ${def.name} (+$${refund})`);
        this.destroyStructure(tile, ownerId, true);
        return refund;
    }

    upgradeStructure(tile) {
        if (this.ended || !tile?.structure) return false;
        const type = tile.structure.type;
        const def = UNIT_STATS[type];
        const nextLevel = def?.levels?.[tile.structure.level + 1];
        if (!nextLevel) return false;

        const upgradeCost = Math.floor(nextLevel.cost * GAME_CONFIG.UPGRADE_COST_MULT);
        const p = this.players[tile.owner - 1];
        if (!p || p.gold < upgradeCost) return false;

        const objective = this.campaign?.objective;
        if (tile.owner === 1 && objective?.budget != null) {
            if (objective.budget < upgradeCost) return false;
            objective.budget -= upgradeCost;
        }
        p.gold -= upgradeCost;
        p.stats.goldSpent += upgradeCost;

        const prevMaxHp = tile.maxHp;
        const prevHp = tile.hp;
        const prevLevelStats = def.levels[tile.structure.level];

        tile.structure.level++;
        tile.structure.stats = { ...nextLevel };
        if (nextLevel.lifetimeShots != null) {
            const used = prevLevelStats.lifetimeShots - tile.structure.charge;
            tile.structure.charge = Math.max(0, nextLevel.lifetimeShots - used);
        }

        const newMaxHp = nextLevel.hp || prevMaxHp;
        tile.maxHp = newMaxHp;
        const hpGain = Math.max(0, newMaxHp - prevMaxHp);
        tile.hp = Math.min(newMaxHp, (prevHp ?? 0) + hpGain);

        // IRN Sanctions Bazaar — pay the delta lump when upgrading (L1→L2 250→450, L2→L3 450→700).
        const prevLump = prevLevelStats?.goldLumpOnBuild || 0;
        const nextLump = nextLevel.goldLumpOnBuild || 0;
        tile.structure.paidGold =
            (tile.structure.paidGold ?? 0) + Math.max(0, upgradeCost - Math.max(0, nextLump - prevLump));
        if (nextLump > prevLump) {
            const delta = nextLump - prevLump;
            p.gold += delta;
            p.stats.goldEarned += delta;
        }

        const newStats = tile.structure.stats;
        const newInterval =
            type === 'MF'
                ? newStats.produceInterval || 10000
                : type === 'AAS' || type === 'AF'
                  ? newStats.rechargeInterval || 12000
                  : (newStats.interval ?? prevLevelStats?.interval ?? 10000);
        if (tile.buildCooldownUntil && this.gameTime < tile.buildCooldownUntil) {
            const remaining = tile.buildCooldownUntil - this.gameTime;
            const newRemaining = Math.max(0, remaining - 1000);
            if (newRemaining > 0) {
                tile.buildCooldownUntil = this.gameTime + newRemaining;
                tile.lastAction = this.gameTime + (newRemaining - newInterval);
            } else {
                tile.buildCooldownStart = 0;
                tile.buildCooldownUntil = 0;
                tile.lastAction = this.gameTime - newInterval;
            }
        }

        const upLabel = tile.structure.displayName || def.name;
        this.logEvent(tile.owner, null, 'upgrade', `Upgraded ${upLabel} to Lv${tile.structure.level + 1}`);
        this._markStructuresDirty();
        this.updateBorders();
        return true;
    }

    upgradeAll(ownerId) {
        const candidates = [];
        for (const tile of this.grid.tiles.values()) {
            if (tile.owner !== ownerId || !tile.structure) continue;
            const def = UNIT_STATS[tile.structure.type];
            const next = def?.levels?.[tile.structure.level + 1];
            if (!next) continue;
            const cost = Math.floor(next.cost * GAME_CONFIG.UPGRADE_COST_MULT);
            candidates.push({ tile, cost });
        }
        candidates.sort((a, b) => a.cost - b.cost);

        let upgraded = 0;
        for (const { tile } of candidates) {
            if (this.upgradeStructure(tile)) upgraded++;
        }
        return upgraded;
    }

    setAssignedTarget(tile, targetTile) {
        if (!tile?.structure || !ATTACK_TYPES.has(tile.structure.type)) return false;
        const stats = tile.structure.stats;
        if (!stats.damage || !stats.range) return false;
        if (this.ended || (targetTile && !this.canTarget(tile, targetTile, stats.range))) return false;
        tile.structure.target = targetTile ? { q: targetTile.q, r: targetTile.r } : null;
        return true;
    }
    clearAssignedTarget(tile) {
        if (tile?.structure) tile.structure.target = null;
    }

    // ========================================================================
    //  TERRITORY — additive influence with 1/(radius+1) falloff
    // ========================================================================
    updateBorders() {
        const sources = [];
        for (const tile of this.grid.tiles.values()) {
            if (!isInfluencer(tile.structure)) continue;
            const stats = tile.structure.stats;
            const effectiveRadius = tile.structure._lockedRadius ?? stats.radius ?? 0;
            sources.push({
                tile,
                owner: tile.owner,
                influence: stats.influence || 0,
                radius: effectiveRadius,
                /** Port projects only on water — keeps Ports as a clean "sea control" tool, not a back-door land claim. */
                seaOnly: tile.structure.type === 'PT',
            });
        }

        // Reuse a dense score buffer. Visit each source's disk only once.
        const stride = this.players.length + 1,
            length = stride * this.grid.tiles.size;
        if (this._influence?.length !== length) {
            this._influence = new Float64Array(length);
            let index = 0;
            for (const tile of this.grid.tiles.values()) tile._offset = index++ * stride;
        }
        this._disks ??= new WeakMap();
        const scores = this._influence;
        scores.fill(0);
        for (const src of sources) {
            let disk = this._disks.get(src.tile);
            if (disk?.radius !== src.radius) {
                disk = { radius: src.radius, tiles: this.grid.getTilesInRadius(src.tile, src.radius) };
                this._disks.set(src.tile, disk);
            }
            for (const tile of disk.tiles) {
                if (src.seaOnly && tile.buildable) continue;
                scores[tile._offset + src.owner] +=
                    src.influence * (1 - Hex.distance(tile, src.tile) / (src.radius + 1));
            }
        }
        for (const tile of this.grid.tiles.values()) {
            let best = null,
                bestScore = 0,
                secondScore = 0;
            for (let pid = 1; pid < stride; pid++) {
                const score = scores[tile._offset + pid];
                if (score > bestScore) {
                    secondScore = bestScore;
                    bestScore = score;
                    best = pid;
                } else if (score > secondScore) secondScore = score;
            }
            const isTied = secondScore > 0 && (bestScore - secondScore) / bestScore < GAME_CONFIG.CONTESTED_EPSILON;
            // A structure can retain its owner after territorial control has changed.
            if (this.campaign?.objective) tile.influenceOwner = bestScore > 0 && !isTied ? best : null;
            if (bestScore <= 0) {
                tile.owner = tile.structure ? tile.owner : null;
                tile.contested = false;
            } else if (isTied) {
                tile.owner = tile.structure ? tile.owner : null;
                tile.contested = true;
            } else {
                if (!tile.structure) {
                    tile.owner = best;
                }
                tile.contested = false;
            }
        }

        this._refreshLinks();
        this.campaign?.objective?.onBorders();
        if (this._hasFlagships) this._refreshFlagships();
        const bt = this.campaign?.buildTutorial;
        if (bt?.active && Array.isArray(bt.seedHexes)) {
            for (const s of bt.seedHexes) {
                const t = this.grid.getTile(s.q, s.r);
                if (t && !t.structure) {
                    t.owner = s.ownerId;
                    t.contested = false;
                }
            }
        }
    }

    // ========================================================================
    //  VICTORY
    // ========================================================================
    checkVictory() {
        if (this.winner != null || this.draw) return;
        const mode = this.victoryConfig.mode;
        this._ensureIndex();

        if (this.campaign?.objective) {
            const result = this.campaign.objective.outcome();
            if (result === 'win') this.winner = this.humanId;
            else if (result === 'loss') this.defeated.add(this.humanId);
            return;
        }
        // Campaign safety: while a build-tutorial is active the human is mid-setup, possibly
        // between a forced teardown and the rebuild click. Don't let any victory condition fire
        // during that window — it can hand the enemy an instant regime-change win.
        if (this.campaign?.buildTutorial?.active) return;

        for (const p of this.players) {
            if (this.defeated.has(p.id)) continue;
            const hasGov = (this._govCount[p.id - 1] || 0) > 0;
            if (
                !hasGov &&
                (p.tileCount === 0 || mode === 'regime_change' || (mode === 'last_stand' && p.id === this.humanId))
            )
                this.defeated.add(p.id);
        }

        const alive = this.players.filter((p) => !this.defeated.has(p.id));
        if (alive.length === 0) {
            this.draw = true;
            return;
        }
        if (alive.length === 1) {
            this.winner = alive[0].id;
            return;
        }

        if (alive.length >= 2 && this._allSurvivorsAllied(alive)) {
            this.coWinners = alive.map((p) => p.id).sort((a, b) => a - b);
            this.winner = this.coWinners[0];
            return;
        }

        // A sole surviving Government already wins via elimination above.
        if (mode === 'domination' || mode === 'blitz') {
            const needed =
                mode === 'domination'
                    ? (this.victoryConfig.param || 0.6) * this._landTileCountForVictory()
                    : this.victoryConfig.param || 25;
            const qualified = alive.filter(
                (p) => (mode === 'domination' ? p.landCount : p.stats.structuresDestroyed) >= needed
            );
            if (qualified.length > 1) this.draw = true;
            else if (qualified.length === 1) this.winner = qualified[0].id;
            return;
        }

        if (mode === 'last_stand') {
            const targetMs = (this.victoryConfig.param || 10) * 60 * 1000;
            if (this.gameTime - this.startTime >= targetMs) {
                if (!this.defeated.has(this.humanId)) {
                    const hasGov = (this._govCount[this.humanId - 1] || 0) > 0;
                    if (hasGov) {
                        this.winner = this.humanId;
                        return;
                    }
                }
            }
        }
    }

    _allSurvivorsAllied(alive) {
        if (!this.diplomacyEnabled) return false;
        if (alive.length < 2) return false;
        for (let i = 0; i < alive.length; i++) {
            for (let j = i + 1; j < alive.length; j++) {
                if (!this.areAllied(alive[i].id, alive[j].id)) return false;
            }
        }
        return true;
    }
}

export function registerNavyBuildType(structureType) {
    NAVY_BUILD_TYPES.add(structureType);
}
