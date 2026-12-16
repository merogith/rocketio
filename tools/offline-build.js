import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve('dist');
for (const font of ['orbitron', 'rajdhani', 'jetbrains-mono']) {
    copyFileSync(`node_modules/@fontsource/${font}/LICENSE`, resolve(dir, `assets/${font}-license.txt`));
}

// Include Vite output and public files, including portraits without asset imports.
const files = {};
function collect(folder = '') {
    for (const entry of readdirSync(resolve(dir, folder), { withFileTypes: true })) {
        const key = folder + entry.name;
        if (entry.isDirectory()) collect(key + '/');
        else if (entry.isFile() && key !== 'sw.js') {
            files[key] =
                'sha256-' +
                createHash('sha256')
                    .update(readFileSync(resolve(dir, key)))
                    .digest('base64');
        }
    }
}
collect();
const manifest = JSON.stringify(files);
const worker = readFileSync('tools/service-worker.js', 'utf8');
const version = createHash('sha256').update(worker).update(manifest).digest('hex').slice(0, 20);
writeFileSync(resolve(dir, 'sw.js'), `const version = "${version}";\nconst manifest = ${manifest};\n${worker}`);
console.log(`Offline build ${version} includes ${Object.keys(files).length} files`);
