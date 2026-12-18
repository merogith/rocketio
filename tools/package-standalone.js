// Make a local solo copy with no server, network requests or install step.
// Run from the repository root after npm run build.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';

const assets = readdirSync('dist/assets');
const mime = { '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2' };
function bundle(extension) {
    const matches = assets.filter((name) => name.endsWith(extension));
    if (matches.length !== 1) throw new Error('Expected one Vite bundle for ' + extension);
    return readFileSync('dist/assets/' + matches[0], 'utf8');
}
let html = readFileSync('dist/index.html', 'utf8').replace(/<link rel="preload"[^>]+>/g, '');
let css = bundle('.css');
let js = bundle('.js');
let notices = readFileSync('LICENSE', 'utf8');
const variables = [];
for (const name of assets) {
    const type = mime[extname(name)];
    const file = 'dist/assets/' + name;
    if (name.endsWith('license.txt')) notices += '\n\n' + name + '\n' + readFileSync(file, 'utf8');
    if (!type) continue;
    const url = 'data:' + type + ';base64,' + readFileSync(file).toString('base64');
    const local = './assets/' + name;
    js = js.replaceAll(local, url);
    html = html.replaceAll(local, url);
    if (name.endsWith('.webp')) {
        // Several layouts share a plate. Store its bytes only once.
        const id = '--art-' + name.split('.')[0];
        css = css.replaceAll('url(../assets/' + name + ')', 'var(' + id + ')');
        variables.push(id + ':url(' + url + ')');
    } else css = css.replaceAll('../assets/' + name, url).replaceAll('./' + name, url);
}
css = ':root{' + variables.join(';') + '}' + css;
html = html.replace(
    /<script type="module" crossorigin[^>]+><\/script>/,
    () => '<script type="module">' + js.replace(/<\/script/gi, '<\\/script') + '</script>'
);
html = html.replace(/<link rel="stylesheet" crossorigin[^>]+>/, () => '<style>' + css + '</style>');
html = html.replace(
    '</body>',
    () => '<pre hidden>' + notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '</pre></body>'
);
if (html.includes('./assets/') || /url\(\.\//.test(css) || !html.includes('<script type="module">'))
    throw new Error('A resource was not bundled. Check the Vite output.');
writeFileSync('RocketIO.html', html);
console.log('RocketIO.html • ' + Buffer.byteLength(html) + ' bytes');
