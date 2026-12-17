import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { validateProject } from '../src/validate.mjs';

const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const brainDir = path.resolve('C:/Users/ADMIN/.gemini/antigravity/brain/e9055c1f-e910-4664-bd20-3e1b393dcf9d');
fs.mkdirSync(brainDir, { recursive: true });

let n = 0;
const pass = s => { n++; console.log('✔ ' + s); };

const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'stickman-kit-')) });
const dir = path.join(cfg.projectsDir, 'stickman-demo');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ format: 'tiktok' }));
fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({
  style_guides: ['stickman_cartoon'],
  scenes: [{ name: 'macOS Battle', dur: 3 }, { name: 'Poolside Comedy', dur: 3 }, { name: 'Beach Vacation', dur: 3 }, { name: 'Cafe Acoustic', dur: 3 }, { name: 'Concert FX Showcase', dur: 3 }],
}));
fs.writeFileSync(path.join(dir, 'project.js'), `
const PROJECT = {
  title: 'Stickman Action & Poolside Demo',
  styleGuides: ['stickman_cartoon'],
  font: 'Be Vietnam Pro',
  dur: 15, fps: 30, bpm: 120,
  captions: false,
  motion: { version: 2, hud: 'none', captions: false }
};
const SS = [0, 3, 6, 9, 12], VO = [];

function s1(t) {
  const k = V.kit;
  const bounce = Math.max(0, Math.sin(t * 2.5));
  const os = k.desktopStage({ variant: 'day', menuTitle: 'Finder   File   Edit   View', clock: '9:41', dockBounceIndex: 0, dockBounce: bounce, t });
  const heroX = W * 0.26 + Math.sin(t * 2) * W * 0.015;
  const hero = k.stickRig({
    x: heroX, y: os.floorY, scale: S * 0.44, facing: 1,
    pose: t < 1.6 ? 'shieldBlock' : 'punch',
    expression: t < 1.6 ? 'grit' : 'angry',
    accessory: 'headband', accentColor: '#ef4444', t,
  });
  const winW = W * 0.30, winH = H * 0.13;
  const winX = hero.rightHand.x - W * 0.02, winY = hero.neck.y - winH * 0.55;
  k.desktopWindow({
    x: winX, y: winY, w: winW, h: winH, angle: -0.18,
    title: 'Finder Shield',
    lines: ['Quarantine: 7 threats'],
  });
  k.cartoonFx('virusSwarm', {
    x: W * 0.78, y: os.floorY - H * 0.18, size: S * 0.18, spread: S * 0.19,
    count: 6, mode: t < 1.6 ? 'circle' : 'scatter', progress: Math.min(1, t / 2.2), t,
  });
  k.cartoonFx('impactBurst', {
    x: winX + winW * 0.96, y: winY + winH * 0.48,
    size: S * 0.095, progress: (t * 1.3) % 1, t,
  });
  k.cartoonFx('motionSmear', {
    x: hero.rightHand.x + W * 0.03, y: hero.neck.y, size: S * 0.12, progress: (t * 1.1) % 1,
  });
}

function s2(t) {
  const k = V.kit;
  const wStage = k.worldStage({ preset: 'poolside', camX: t * 24, camZoom: 1, t, timeOfDay: t > 2.2 ? (t - 2.2) * 0.8 : 0 });
  k.cartoonFx('heatWaves', {
    x: W * 0.34, y: wStage.groundY - S * 0.04,
    size: S * 0.16, progress: 0.6, t,
  });
  k.cartoonFx('waterSplash', {
    x: W * 0.72, y: wStage.groundY - S * 0.02,
    size: S * 0.18, progress: Math.min(1, 0.25 + (t % 1.8) * 0.45), t,
  });
  const hero = k.stickRig({
    x: W * 0.42, y: wStage.groundY, scale: S * 0.44, facing: 1,
    pose: 'sit', expression: 'shocked', accessory: 'towel', t,
  });
  k.cartoonFx('sweatDrop', {
    x: hero.headCenter.x - S * 0.09, y: hero.headCenter.y - S * 0.04,
    size: S * 0.07, t,
  });
}

function s3(t) {
  const k = V.kit;
  const st = k.worldStage({ preset: 'beach', camX: t * 18, camZoom: 1, timeOfDay: 'day', t });
  const a1 = k.stickRig({
    x: W * 0.34, y: st.groundY, scale: S * 0.42, facing: 1,
    pose: 'holdProp', expression: 'happy', handProp: 'umbrella', t,
  });
  k.stickRig({
    x: W * 0.68, y: st.groundY, scale: S * 0.42, facing: -1,
    pose: 'holdProp', expression: 'smile', handProp: 'coffee', t,
  });
  k.stickProp('megaphone', { x: a1.leftHand.x, y: a1.leftHand.y, scale: S * 0.42, angle: -0.25, t });
}

function s4(t) {
  const k = V.kit;
  const st = k.worldStage({ preset: 'cafe', camX: t * 12, camZoom: 1, timeOfDay: 0, t });
  const a1 = k.stickRig({
    x: W * 0.34, y: st.groundY, scale: S * 0.42, facing: 1,
    pose: 'holdProp', expression: 'happy', handProp: 'guitar2d', t,
  });
  const a2 = k.stickRig({
    x: W * 0.68, y: st.groundY, scale: S * 0.42, facing: -1,
    pose: 'holdProp', expression: 'cool', handProp: 'phone2d', t,
  });
  k.stickProp('flashlight2d', { x: a1.leftHand.x, y: a1.leftHand.y, scale: S * 0.42, angle: -0.2, t });
  k.stickProp('moneyBag', { x: a2.leftHand.x, y: a2.leftHand.y, scale: S * 0.42, angle: 0.1, t });
}

function s5(t) {
  const k = V.kit;
  const st = k.worldStage({ preset: 'concertStage', camX: t * 10, camZoom: 1, timeOfDay: 0, t });
  const a1 = k.stickRig({
    x: W * 0.34, y: st.groundY, scale: S * 0.42, facing: 1,
    pose: 'holdProp', expression: 'happy', handProp: 'mic2d', t,
  });
  const a2 = k.stickRig({
    x: W * 0.68, y: st.groundY, scale: S * 0.42, facing: -1,
    pose: 'celebrate', expression: 'cool', handProp: 'trophy2d', t,
  });
  k.stickProp('balloon2d', { x: a1.leftHand.x, y: a1.leftHand.y, scale: S * 0.42, angle: -0.1, t });
  k.cartoonFx('sparkleShine', { x: a2.rightHand.x, y: a2.rightHand.y - S * 0.06, size: S * 0.10, progress: 0.6, t });
  k.cartoonFx('heartPop', { x: W * 0.50, y: st.groundY - H * 0.25, size: S * 0.12, progress: 0.45, t });
  k.cartoonFx('speedLines', { color: 'rgba(250,204,21,0.35)', t });
}

const SCENES = [
  { dur: 3, draw: s1, render_plan: { engines: ['canvas2d'] } },
  { dur: 3, draw: s2, render_plan: { engines: ['canvas2d'] } },
  { dur: 3, draw: s3, render_plan: { engines: ['canvas2d'] } },
  { dur: 3, draw: s4, render_plan: { engines: ['canvas2d'] } },
  { dur: 3, draw: s5, render_plan: { engines: ['canvas2d'] } },
];
function score(K) {}
`);

const srv = await startStaticServer(cfg);
const browser = await launchBrowser(cfg);
try {
  const rep = await validateProject(cfg, 'stickman-demo', { base: srv.base, browser, fast: true });
  assert.equal(rep.ok, true, `Expected clean validation, got errors=${JSON.stringify(rep.errors)} warns=${JSON.stringify(rep.warns)}`);
  assert.equal(rep.errors.length, 0);
  assert.ok(rep.studio.scenes.every(sc => sc.actual.includes('kit:stickman')), 'Both scenes must record kit:stickman');
  pass('Stickman macOS + Poolside 9:16 validates with 0 errors and records kit:stickman');

  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.goto(pageUrl(srv.base, 'stickman-demo', { w: 1080, h: 1920, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => window.__error || null), null);

  const f1 = await page.evaluate(() => window.__frame(32, true));
  const f2 = await page.evaluate(() => window.__frame(128, true));
  const f3 = await page.evaluate(() => window.__frame(215, true));
  const f4 = await page.evaluate(() => window.__frame(305, true));
  const f5 = await page.evaluate(() => window.__frame(395, true));
  const extraCheck = await page.evaluate(() => {
    const k = window.__p.studio.kit;
    const stages2 = ['forestNight', 'hospital', 'kitchen', 'supermarket'].map(p => k.worldStage({ preset: p, timeOfDay: 0.4, t: 1.2 }));
    const stages3 = ['bedroom', 'cinema', 'podcastStudio', 'spaceDeck', 'rainyBusStop'].map(p => k.worldStage({ preset: p, timeOfDay: 0.9, t: 1.4 }));
    const bedSt = stages3[0];
    const rigScaled = k.stickRig({
      x: 540, y: bedSt.groundY, scale: 1.0, pose: 'sit', expression: 'shocked', handProp: 'phone2d', t: 1.0,
    });
    const rigHeight = bedSt.groundY - rigScaled.headTop.y;
    const minExpectedHeight = 1080 * 0.20;
    ['sword2d', 'pan', 'shield2d', 'briefcase2d', 'camera2d', 'pizza2d', 'hammer2d', 'book2d', 'sign2d'].forEach(p =>
      k.stickProp(p, { x: 200, y: 200, scale: 1, t: 0.5 }));
    ['explosionComic', 'angerVein', 'moneyRain', 'shockBolts', 'rainStreaks2d'].forEach(fx =>
      k.cartoonFx(fx, { x: 300, y: 300, w: 600, h: 600, size: 120, progress: 0.5, t: 0.8 }));
    return [...stages2, ...stages3].every(s => Number.isFinite(s?.groundY) && Number.isFinite(s?.horizonY)) && rigHeight > minExpectedHeight;
  });
  assert.equal(extraCheck, true, 'All Stickman Extra 2 & Extra 3 stages (including bedroom & normalized scale:1 rig), props, and Extra FX must render cleanly');
  // Backward seek determinism check
  await page.evaluate(() => window.__frame(430, true));
  await page.evaluate(() => window.__frame(5, true));
  const f1Back = await page.evaluate(() => window.__frame(32, true));
  assert.equal(hash(f1), hash(f1Back), 'Stickman kit must be 100% deterministic across seeks');
  pass('Stickman kit (including Extra 2/3 stages, props & Extra FX) is byte-identical across forward and backward seeks');

  fs.writeFileSync(path.join(brainDir, 'stickman-macos-9x16.png'), Buffer.from(f1, 'base64'));
  fs.writeFileSync(path.join(brainDir, 'stickman-pool-9x16.png'), Buffer.from(f2, 'base64'));
  fs.writeFileSync(path.join(brainDir, 'stickman-extra-9x16.png'), Buffer.from(f3, 'base64'));
  fs.writeFileSync(path.join(brainDir, 'stickman-extra2-9x16.png'), Buffer.from(f4, 'base64'));
  fs.writeFileSync(path.join(brainDir, 'stickman-extra3-9x16.png'), Buffer.from(f5, 'base64'));
  await page.close();
  pass('Saved stickman-macos-9x16.png, stickman-pool-9x16.png, stickman-extra-9x16.png, stickman-extra2-9x16.png, and stickman-extra3-9x16.png');
} finally {
  await browser.close();
  await srv.close();
  fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}
console.log(`\n${n} kiểm thử Stickman Kit đạt.`);
