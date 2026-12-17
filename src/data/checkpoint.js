import { applyOrder } from '../core/commands.js';
import { readLocal, writeLocal } from '../core/storage.js';

// Rebuild RNG, queues, fog and pending events from the seed and accepted orders.
// Keep a separate version from campaign unlocks so a rule change can retire old runs.
const key = (id) => 'rocketio.story.v1.' + id;
export function capture(game, undo = false) {
    const { missionId, orders } = game.campaign;
    if (!orders || (undo && !orders.length)) return null;
    return {
        missionId,
        step: undo ? orders.at(-1).step : game.stepIndex,
        orders: orders.slice(0, undo ? -1 : undefined),
    };
}
export function saveCheckpoint(game) {
    const c = game.campaign,
        o = c?.objective;
    if (!c?.orders || game.ended) return;
    if (!o.checkpoint && !(c.missionId === 8 && c.savedOrders !== c.orders.length)) return;
    o.checkpoint = false;
    c.savedOrders = c.orders.length;
    writeLocal(key(c.missionId), JSON.stringify(capture(game)));
}
export function clearCheckpoint(id) {
    writeLocal(key(id), null);
}
export function readCheckpoint(id) {
    try {
        const s = JSON.parse(readLocal(key(id)));
        if (
            id >= 4 &&
            s?.missionId === id &&
            Number.isInteger(s.step) &&
            s.step >= 0 &&
            s.step <= 840 * 60 &&
            Array.isArray(s.orders) &&
            s.orders.length <= 10000
        )
            return s;
    } catch {
        /* Corrupt checkpoints never block a fresh start. */
    }
    return null;
}
export function restore(game, s) {
    const c = game.campaign;
    if (!s || s.missionId !== c.missionId || !c.orders || game.stepIndex !== 0) return false;
    game.update(0);
    function advance(step) {
        if (!Number.isInteger(step) || step < game.stepIndex || step > s.step || step > 840 * 60) return false;
        while (game.stepIndex < step) {
            const before = game.stepIndex;
            game.update((Math.min(step, before + 60) * 1000) / 60);
            if (game.ended || game.stepIndex === before) return false;
        }
        return true;
    }
    for (const order of s.orders) {
        if (!order || !advance(order.step) || applyOrder(game, 1, order) === false) return false;
    }
    if (!advance(s.step)) return false;
    c.orders = s.orders.slice();
    c.objective.checkpoint = false;
    // The wall clock starts again only after dismissing the briefing.
    game.paused = true;
    return true;
}
