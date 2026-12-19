// A skirmish recording contains accepted orders in insertion order, after the
// indicated simulation step. Speed changes and pauses only affect presentation.
export const RULES = 'channel-1';
export function beginRecording(game, style) {
    if (game.campaign) return;
    const { grid, humanId, playerCount, aiDifficulty, diplomacyEnabled } = game;
    const { factionId, leaderIdx } = game.players[humanId - 1];
    game.recording = {
        version: 1,
        rules: RULES,
        setup: {
            style,
            swap: !!game.swap,
            balanced: !!grid.balanced,
            radius: grid.radius,
            hexSize: grid.hexSize,
            seed: grid.seed,
            playerCount,
            seats: game.players.map(({ bot, opening, factionId, leaderIdx }) => ({
                bot,
                opening,
                factionId,
                leaderIdx,
            })),
            humanId,
            aiDifficulty,
            diplomacyEnabled,
            victoryConfig: { ...game.victoryConfig },
            humanFactionId: factionId,
            humanLeaderIdx: leaderIdx,
        },
        orders: [],
    };
}

export function exportRecording(game) {
    if (!game.recording) throw new Error('Skirmish recording unavailable');
    return {
        ...game.recording,
        orders: game.recording.orders.slice(),
        steps: game.stepIndex,
        result: { winner: game.winner, draw: game.draw, coWinners: game.coWinners, defeated: [...game.defeated] },
    };
}

const coords = (tile) => ({ q: tile.q, r: tile.r });
const locate = (grid, pos) =>
    Number.isInteger(pos?.q) && Number.isInteger(pos?.r) ? grid.getTile(pos.q, pos.r) : null;

export function issue(game, action, tile = null, value = null) {
    if (game.planning && action !== 'surrender' && (action !== 'build' || game.recording.orders.length >= 3))
        return false;
    const order = { action };
    if (tile) order.at = coords(tile);
    if (value != null) order.value = action === 'target' ? coords(value) : value;
    const result = applyOrder(game, game.humanId, order);
    // A successful demolition can return zero.
    if (result !== false && game.recording) game.recording.orders.push({ step: game.stepIndex, ...order });
    if (result !== false && game.campaign?.orders) game.campaign.orders.push({ step: game.stepIndex, ...order });
    return result;
}

// The acting seat comes from the session. A player order cannot grant a free
// structure, bypass the roster, or alter another seat's buildings.
export function applyOrder(game, actor, order) {
    if (game.ended || !Number.isInteger(actor) || !game.players[actor - 1] || game.defeated.has(actor)) return false;
    const { action, at, value } = order;
    const tile = locate(game.grid, at);
    switch (action) {
        case 'petition':
            return game.campaign?.objective?.choose?.(value) ?? false;
        case 'build': {
            if (!tile || typeof value !== 'string' || !game.buildStructure(tile, value, actor)) return false;
            game.recomputeFog();
            return true;
        }
        case 'surrender':
            game.defeated.add(actor);
            return true;
        case 'upgradeAll':
            return game.upgradeAll(actor) || false;
        case 'diplomacy':
            if (
                actor !== game.humanId ||
                typeof value !== 'boolean' ||
                game.victoryConfig.mode === 'last_stand' ||
                game.ferry ||
                game.campaign
            )
                return false;
            game.setDiplomacyEnabled(value);
            return true;
        case 'propose':
        case 'accept':
        case 'reject':
        case 'forfeit':
            if (
                !game.diplomacyEnabled ||
                !Number.isInteger(value) ||
                actor === value ||
                !game.players[value - 1] ||
                game.defeated.has(value)
            )
                return false;
            return game[action + 'Peace'](actor, value);
    }
    if (!tile?.structure || tile.owner !== actor) return false;
    switch (action) {
        case 'rush':
            return game.rushBuildCooldown(tile, actor);
        case 'upgrade':
            return game.upgradeStructure(tile);
        case 'demolish':
            return game.demolishStructure(tile, actor);
        case 'target': {
            const target = locate(game.grid, value);
            return !!target && game.setAssignedTarget(tile, target);
        }
        case 'clear':
            return game.setAssignedTarget(tile, null);
        default:
            return false;
    }
}
