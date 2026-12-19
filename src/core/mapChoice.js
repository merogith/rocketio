import { HexGrid, Hex } from './hexGrid.js';
import { MAP_STYLES, VICTORY_MODES, DIFFICULTY } from './constants.js';
export function inspectMap(grid) {
    const water = grid.style !== 'pangaea';
    const rates = grid.startRates();
    const gap = Math.max(...rates) / Math.max(0.01, Math.min(...rates)) - 1;
    const lanes = grid.starts.map((t) =>
        grid
            .getTilesInRadius(t, 9)
            .some(
                (x) =>
                    x.buildable &&
                    new Hex(x.q, x.r).getNeighbors().some((h) => grid.getTile(h.q, h.r)?.buildable === false)
            )
    );
    const nearest = grid.starts.map((t) =>
        Math.min(...grid.starts.filter((a) => a !== t).map((a) => Hex.distance(a, t)))
    );
    const spread = (Math.max(...nearest) - Math.min(...nearest)) / Math.max(...nearest);
    return { gap, lanes, nearest, quality: gap + (water && lanes.includes(false) ? 0.4 : 0) + spread * 0.05 };
}
export function encodeOpening(game) {
    const {
        style,
        playerCount,
        aiDifficulty,
        seed,
        humanFactionId,
        humanLeaderIdx,
        swap,
        victoryConfig: { mode, param },
    } = game.recording.setup;
    const actions = game.recording.orders
        .filter((o) => o.action === 'build')
        .slice(0, 3)
        .map((o) => [o.value, o.at.q, o.at.r].join('.'))
        .join(',');
    return [
        'RIO1',
        style,
        game.mapSize,
        playerCount,
        mode,
        param || 0,
        aiDifficulty,
        seed,
        humanFactionId,
        humanLeaderIdx,
        actions,
        Number(swap),
        Number(!!game.grid.balanced),
        game.rival ?? '',
    ].join('/');
}
export function pickMap(radius, style, count, seed, fair = true, roll = null) {
    const fixed = style === 'ferry_run';
    const original = new HexGrid(fixed ? 18 : radius, 30, style, fixed ? 2 : count, fixed ? 6 : (seed ?? roll));
    if (!fair || seed != null || fixed) return original;
    let best = original,
        rank = inspectMap(best);
    for (let i = 1; i <= 5 && rank.quality > 0.1; i++) {
        const current = new HexGrid(radius, 30, style, count, (original.seed + Math.imul(i, 7919)) | 0);
        const score = inspectMap(current);
        if (score.quality < rank.quality) {
            best = current;
            rank = score;
        }
    }
    best.balanceStarts();
    return best;
}
export function parseCode(raw) {
    if (!raw?.trim()) return {};
    if (/^-?\d+$/.test(raw) && Number(raw) === (Number(raw) | 0)) return { seed: Number(raw) };
    const [
        tag,
        style,
        size,
        count,
        mode,
        goal,
        level,
        seed,
        fi,
        li,
        actions = '',
        swap = '0',
        balanced = '0',
        rival = '',
        extra,
    ] = raw.split('/');
    if (
        (style === 'ferry_run' && (+count !== 2 || +seed !== 6)) ||
        (rival !== '' && !/^(?:[0-9]|1[0-3])$/.test(rival)) ||
        !['0', '1'].includes(balanced) ||
        extra !== undefined ||
        !['0', '1'].includes(swap) ||
        tag !== 'RIO1' ||
        (!Object.values(MAP_STYLES).some((m) => m.id === style) && style !== 'ferry_run') ||
        !['small', 'medium', 'large'].includes(size) ||
        !/^[2-7]$/.test(count) ||
        !Object.hasOwn(DIFFICULTY, level) ||
        !Object.values(VICTORY_MODES).some(
            (m) => m.id === mode && (m.options ? m.options.includes(+goal) : goal === '0')
        ) ||
        !/^-?\d+$/.test(seed) ||
        +seed !== (Number(seed) | 0) ||
        !/^(?:[0-9]|1[0-3])$/.test(fi) ||
        !/^[0-2]$/.test(li) ||
        (actions &&
            !/^[A-Z_]{1,10}\.-?\d{1,3}\.-?\d{1,3}(?:,[A-Z_]{1,10}\.-?\d{1,3}\.-?\d{1,3}){0,2}$/.test(actions)) ||
        (mode === 'ferry_run') !== (style === 'ferry_run')
    )
        return null;
    return {
        style,
        size,
        count: +count,
        mode,
        param: +goal || null,
        level,
        seed: +seed,
        faction: +fi,
        leader: +li,
        actions,
        swap: swap === '1',
        balanced: balanced === '1',
        rival: rival === '' ? null : +rival,
    };
}
