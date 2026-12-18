import { getRealWorldMap } from '../data/realWorldMaps.js';

// These are silhouettes for map families, never a promise of the next random seed.
const coasts = {
    pangaea: 'M6 4l10-3 9 2 6 6-3 8-7 1-3 5-9-2-2-6-5-4Z',
    continents: 'M1 7l7-5 8 3-4 7 1 5-7 4-5-6ZM22 3l8 3 2 7-6 8-8 1 1-9-3-3Z',
    archipelago:
        'M2 5l7-2 2 5-6 3ZM16 2h7l-4 6-5-2ZM24 10l5-3 3 6-6 3ZM3 17l8-5 3 6-6 4ZM17 14l5-3 1 8-6 3ZM27 20l5-2-2 4Z',
    inland_sea: 'M1 6l9-4 13-1 8 4 1 12-10 5-15-1-6-5ZM8 9l2 7 8 2 7-6-3-6-8 3Z',
    fractal: 'M0 5l7-4 6 4-4 6 8-4 5-6 9 4-4 5-3-1-2 7 5-3 5 5-12 5-7-6-6 5-6-2 4-7Z',
};

function chartMapStyles() {
    for (const button of document.querySelectorAll('#map-style-row button')) {
        const id = button.dataset.value;
        const map = getRealWorldMap(id);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('viewBox', map ? '0 0 ' + map.rows[0].length + ' ' + map.rows.length : '0 0 32 24');
        const land = document.createElementNS(svg.namespaceURI, 'path');
        let d = coasts[id];
        if (map) {
            d = '';
            map.rows.forEach((row, y) => {
                for (const group of row.matchAll(/#+/g))
                    d += 'M' + group.index + ' ' + y + 'h' + group[0].length + 'v1H' + group.index + 'Z';
            });
        }
        land.setAttribute('d', d);
        land.setAttribute('fill-rule', 'evenodd');
        svg.append(land);
        button.prepend(svg);
    }
}

export function initSetup() {
    const byId = (id) => document.getElementById(id);
    const setup = byId('setup');
    const title = byId('title-screen');
    const back = byId('setup-back');
    const home = byId('homepage');
    let opener;
    function open(privateRoom) {
        title.classList.add('hidden');
        setup.classList.remove('hidden');
        byId('room-setup').classList.toggle('hidden', !privateRoom);
        byId('solo-options').classList.toggle('hidden', privateRoom);
        opener = byId(privateRoom ? 'rooms-toggle' : 'skirmish-btn');
        byId('setup-title').textContent = opener.textContent.trim();
        home.scrollTop = 0;
        back.focus({ preventScroll: true });
    }
    function close() {
        title.classList.remove('hidden');
        setup.classList.add('hidden');
        home.scrollTop = 0;
        opener?.focus({ preventScroll: true });
    }
    chartMapStyles();
    byId('skirmish-btn').onclick = () => open(false);
    byId('rooms-toggle').onclick = () => open(true);
    back.onclick = close;
    setup.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') close();
    });
    byId('play-btn').addEventListener('click', close);
}
