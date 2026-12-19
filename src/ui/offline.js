export async function registerOffline() {
    const status = document.getElementById('offline-status');
    if (!import.meta.env.PROD) return;
    status.hidden = false;
    if (location.protocol === 'file:') {
        status.textContent = 'Available offline';
        return;
    }
    const unavailable = 'Offline copy unavailable';
    if (!('serviceWorker' in navigator)) {
        status.textContent = unavailable;
        return;
    }
    status.textContent = 'Saving for offline play…';
    try {
        const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
        const check = () => {
            const worker = registration.installing;
            worker?.addEventListener('statechange', () => {
                if (worker.state === 'redundant' && !registration.active) status.textContent = unavailable;
                if (worker.state === 'installed' && registration.active)
                    status.textContent = 'Update ready · Close all game tabs to apply';
            });
        };
        registration.addEventListener('updatefound', check);
        check();
        const ready = await navigator.serviceWorker.ready;
        const channel = new MessageChannel();
        channel.port1.onmessage = ({ data }) => {
            status.textContent = registration.waiting
                ? 'Update ready · Close all game tabs to apply'
                : data.complete
                  ? 'Available offline'
                  : unavailable;
            status.title = 'Build ' + data.version;
            channel.port1.close();
        };
        ready.active.postMessage('offline-status', [channel.port2]);
    } catch {
        status.textContent = unavailable;
    }
}
