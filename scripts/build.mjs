import { build } from 'esbuild';
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const base = new URL('../', import.meta.url);
const file = (path) => new URL(path, base);
const bytes = (path) => readFileSync(file(path));
const text = (path) => bytes(path).toString('utf8');
const output = (path) => file('dist/' + path);
mkdirSync(file('dist/'), { recursive: true });

// Generate the reader from the exact same modules the simulator imports.
const codeFiles = Object.fromEntries(
  readdirSync(file('algorithms'))
    .filter((name) => name.endsWith('.js'))
    .sort()
    .map((name) => [name, text('algorithms/' + name)]),
);
const result = await build({
  absWorkingDir: fileURLToPath(base),
  entryPoints: ['src/main.js'],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  charset: 'utf8',
  minify: true,
  legalComments: 'none',
  plugins: [
    {
      name: 'algorithm-source',
      setup(plugin) {
        plugin.onResolve({ filter: /^radarline:sources$/ }, () => ({
          path: 'sources',
          namespace: 'reader',
        }));
        plugin.onLoad({ filter: /.*/, namespace: 'reader' }, () => ({
          contents: 'export const codeFiles = ' + JSON.stringify(codeFiles),
        }));
      },
    },
  ],
});
const css = ['design', 'extra', 'live', 'source'].map((name) => text('src/' + name + '.css')).join('\n');
const html = text('src/layout.html')
  .replace('/*STYLE*/', () => css)
  .replace('_FONT_', bytes('assets/dm.woff2').toString('base64'))
  .replace('_ICON_', 'data:image/svg+xml;base64,' + bytes('assets/radarline.svg').toString('base64'))
  .replace('_GEODATA_', gzipSync(bytes('data/map.json'), { level: 9 }).toString('base64'))
  .replace('_LICENSE_', () => text('assets/OFL.txt').replaceAll('--', '—'))
  .replace('/*SCRIPT*/', () => result.outputFiles[0].text);
writeFileSync(output('index.html'), html);
writeFileSync(output('.nojekyll'), '');
// The optional receiver runs the same page locally without any npm packages.
await build({
  absWorkingDir: fileURLToPath(base),
  stdin: {
    contents: `import {startReceiver} from './scripts/receiver.mjs';
    import {gunzipSync} from 'node:zlib';
    startReceiver(gunzipSync(Buffer.from('${gzipSync(html).toString('base64')}', 'base64')));`,
    resolveDir: fileURLToPath(base),
  },
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: fileURLToPath(output('radarline.mjs')),
});
console.log('Built Radarline with ' + Object.keys(codeFiles).length + ' algorithm modules.');
