// Low-contrast, two-ink terrain marks. Rasterize the small set of variations
// once, then stamp them in world space so they stay anchored while panning.
const stamps = new Map();
const relief = {
    forest: [
        'M-25 9L-17 -6L-20 -6L-13 -21L-6 -6H-9L-2 9H-11V14H-15V9ZM-3 17L4 2H1L10 -18L19 2H16L24 17H12V21H8V17Z',
        'M-13 -21V5H-21L-15 -6H-18ZM10 -18V13H1L8 0H5Z',
    ],
    hills: [
        'M-32 10L-15 -13L-8 -7L2 -21L27 10ZM-11 19H17L31 16Z',
        'M-31 9L-15 -13L-19 0L-14 -2L-15 3L2 -21L-3 -5L3 -8L-7 9Z',
    ],
    highland: [
        'M-35 15L-11 -28L2 -9L10 -20L35 15ZM-25 21H13L25 18H-11Z',
        'M-35 15L-11 -28L-2 -13L-10 -17L-15 1L-14 -9L-25 15ZM-1 -5L10 -20L20 -3L10 -12L5 7L5 -5L-2 4Z',
    ],
    marsh: [
        'M-26 8H23L14 12H-19ZM-18 6L-23 -10L-14 3L-13 -19L-10 -17L-11 2L-3 -9L-7 6ZM6 3L10 -12L12 1L21 -6L15 3Z',
        'M-26 4H-4V6H-26ZM-5 15H27L8 18ZM3 6H21L24 8H2Z',
    ],
    shore: ['M-29 6H3L-18 11ZM5 -9H24L10 -6Z', 'M-16 -2H8L-1 1ZM3 15H20L11 17Z'],
    plains: ['M-18 6L-24 -6L-15 2L-13 -11L-8 -8L-13 6ZM10 0L13 -12L17 -10L13 0Z', 'M-26 10H7L-12 13ZM9 5H20L17 8Z'],
    water: ['M-31 5L-17 1L-5 4L-18 5Z', 'M-27 4L-13 -2L-2 1L16 -7L31 -2L15 -3L-2 5L-12 2ZM1 11L13 7L22 11L12 10Z'],
};

function stamp(biome, variant) {
    const key = biome + variant;
    if (stamps.has(key)) return stamps.get(key);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 112;
    const c = canvas.getContext('2d');
    c.translate(56 + ((variant % 3) - 1) * 7, 56 + (variant % 2 ? 7 : -7));
    const scale = 1 - variant * 0.065;
    c.scale(variant % 2 ? -scale : scale, scale);
    const [shadow, light] = relief[biome];
    c.fillStyle = '#061d2a';
    c.fill(new Path2D(shadow));
    c.fillStyle = '#ffedc4';
    c.fill(new Path2D(light));
    stamps.set(key, canvas);
    return canvas;
}

export function paintRelief(ctx, tile, x, y, size, biome) {
    if (size < 11 || !relief[biome]) return;
    const hash = Math.imul(tile.q, 73856093) ^ Math.imul(tile.r, 19349663);
    const n = (hash ^ (hash >>> 13)) >>> 0;
    const sparse = biome === 'shore' || biome === 'plains' || biome === 'water';
    if (n % 11 < (sparse ? 8 : biome === 'forest' ? 4 : 6)) return;
    ctx.globalAlpha = sparse ? 0.22 : 0.32;
    ctx.drawImage(stamp(biome, n % 6), x - size, y - size, size * 2, size * 2);
    ctx.globalAlpha = 1;
}

// Bathymetry bands are public terrain. The renderer handles ownership and
// remembered pieces separately from these geographic features.
const depths = ['#336674', '#336674', '#285567', '#224a5e', '#1c4056', '#19384d', '#163248'];
export function seaColor(depth) {
    return depths[Math.min(depth, depths.length - 1)];
}
