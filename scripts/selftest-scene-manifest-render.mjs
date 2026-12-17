import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { makeHeader } from '../src/timeline.mjs';
import { compileSceneManifest } from '../src/scene-compiler.mjs';
import { launchBrowser, pageUrl, startStaticServer } from '../src/browser.mjs';

const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-manifest-render-'));
const id = 'manifest-fixture', dir = path.join(projectsDir, id); fs.mkdirSync(dir);
const cfg = loadConfig({ projectsDir, chromePath: process.env.CHROME_PATH || undefined });
const timeline = { bpm: 120, bar: 2, fps: 30, duration: 4, vo: [], scenes: [{ start: 0, dur: 4, bars: 2, name: 'intro' }],
  events: [{ id: 'intro-hit', scene: 0, t: 1 }], shots: [] };
const manifest = { version: 1, scenes: [{ id: 'intro', start: 0, duration: 4, intent: 'A clear title and a focal shape', utteranceIds: [],
  representation: { kind: 'canvas2d', engine: 'canvas2d' },
  elements: [
    { id: 'panel', type: 'shape', engine: 'canvas2d', props: { shape: 'rect', color: '#203040', bounds: { x: .1, y: .25, w: .8, h: .45 } } },
    { id: 'title', type: 'text', engine: 'canvas2d', props: { text: 'Bản dựng thử', color: '#ffffff', size: .06, bounds: { x: .2, y: .48, w: .6, h: .12 } } },
  ], events: [{ id: 'intro-hit', time: 1, elementIds: ['title'] }], motion: [{ id: 'title-rise', eventId: 'intro-hit', target: 'title', type: 'rise', duration: .5 }] }] };
const header = makeHeader({ title: 'Manifest test', font: 'Arial', tl: timeline });
const { projectSource } = compileSceneManifest(manifest, { header, runtimeCapabilities: ['canvas2d'] });
fs.writeFileSync(path.join(dir, 'project.js'), projectSource);
const server = await startStaticServer(cfg); let browser;
try {
  browser = await launchBrowser(cfg); const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto(pageUrl(server.base, id, { w: 640, h: 360, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error);
  assert.equal(await page.evaluate(() => window.__error || null), null);
  const first = await page.evaluate(() => window.__frame(1.4, true));
  const pixel = await page.evaluate(() => [...window.__p.canvas.getContext('2d').getImageData(320, 180, 1, 1).data]);
  await page.evaluate(() => window.__frame(3.2, true));
  const sought = await page.evaluate(() => window.__frame(1.4, true));
  const pixelAfterSeek = await page.evaluate(() => [...window.__p.canvas.getContext('2d').getImageData(320, 180, 1, 1).data]);
  assert.equal(first, sought, 'frame hash must be stable after out-of-order seek');
  assert.deepEqual(pixelAfterSeek, pixel, 'compiled scene must produce same pixels after seek');
  assert.notDeepEqual(pixel, [0, 0, 0, 0], 'scene layer must draw visible pixels');
  await page.close();
} finally {
  await browser?.close(); await server.close();
  const root = path.resolve(projectsDir), tempRoot = path.resolve(os.tmpdir());
  if (!root.startsWith(tempRoot + path.sep)) throw new Error('Unsafe test cleanup path');
  fs.rmSync(root, { recursive: true, force: true });
}
console.log('Scene manifest compiler renders in Chromium and preserves pixels under out-of-order seek');
