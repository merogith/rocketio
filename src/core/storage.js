// Retain failed writes for this tab so the next mission still unlocks. A null
// value represents a failed deletion and must take precedence over older data.
const unsaved = new Map();
function warn() {
    if (typeof document === 'undefined') return;
    const warning = document.getElementById('storage-warning');
    if (warning) warning.hidden = false;
}
export function readLocal(key) {
    if (unsaved.has(key)) return unsaved.get(key);
    try {
        return localStorage.getItem(key);
    } catch {
        warn();
        return null;
    }
}
export function writeLocal(key, value) {
    try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
        unsaved.delete(key);
        return true;
    } catch {
        unsaved.set(key, value);
        warn();
        return false;
    }
}
