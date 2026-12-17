import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../src/config.mjs';
const dest = path.join(ROOT, 'assets/vendor'); fs.mkdirSync(dest, { recursive: true });
await build({ entryPoints: [path.join(ROOT, 'web/studio-libs.entry.js')], bundle: true,
  outfile: path.join(dest, 'studio-libs.js'), format: 'iife', platform: 'browser', target: 'chrome120', minify: true, legalComments: 'eof' });
for (const name of ['three', 'gsap', 'lottie-web', 'd3-shape', 'd3-scale']) {
  const pkg = path.join(ROOT, 'node_modules', name);
  const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license.txt'].map(n => path.join(pkg, n)).find(fs.existsSync);
  if (file) fs.copyFileSync(file, path.join(dest, name.replace('@', '').replace('/', '-') + '-LICENSE.txt'));
}
console.log('Built local Three.js + GSAP + Lottie + D3 runtime (no CDN).');
