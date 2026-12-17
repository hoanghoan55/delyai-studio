import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig, ROOT } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { storyboardPrompt, runtimeApi, codegenPrompt } from '../src/prompts.mjs';
import { modelLine, listAvailableModels } from '../src/models-3d.mjs';
import { validateGlbBuffer } from './fetch-models.mjs';

const hash = s => crypto.createHash('sha256').update(s).digest('hex');
let passed = 0;
const pass = msg => { passed++; console.log('✔ ' + msg); };

// 1. Validate 24 built-in CC0 .glb models & manifest + binary validator checks (Meshopt allowed, Draco/URI rejected)
const models = listAvailableModels();
assert.ok(models.length >= 24, `Expected >= 24 built-in models, got ${models.length}`);
for (const entry of models) {
  const file = path.join(ROOT, 'assets', 'models', entry.file);
  assert.ok(fs.existsSync(file), `Missing .glb file: ${entry.file}`);
  const doc = validateGlbBuffer(fs.readFileSync(file), entry.file);
  assert.ok(Array.isArray(doc.meshes) && doc.meshes.length >= 1, `${entry.file} must have meshes`);
}

function makeFakeGlb(jsonObj) {
  const jsonBuf = Buffer.from(JSON.stringify(jsonObj), 'utf8');
  const pad = (4 - (jsonBuf.length % 4)) % 4;
  const padded = Buffer.concat([jsonBuf, Buffer.alloc(pad, 0x20)]);
  const totalLen = 20 + padded.length;
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);
  header.writeUInt32LE(padded.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, padded]);
}
assert.throws(() => validateGlbBuffer(makeFakeGlb({ asset: { version: '2.0' }, buffers: [{ uri: 'https://evil.test/a.bin' }] }), 'ext.glb'), /URI ngoài/);
assert.throws(() => validateGlbBuffer(makeFakeGlb({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] }), 'draco.glb'), /Draco/);
assert.doesNotThrow(() => validateGlbBuffer(makeFakeGlb({ asset: { version: '2.0' }, extensionsUsed: ['EXT_meshopt_compression'], meshes: [{}] }), 'meshopt.glb'));
pass('24 built-in CC0 .glb models validate cleanly; external URIs & Draco rejected, Meshopt accepted');

// 2. Prompt & brief matching checks
const ml = modelLine('video bảo mật an toàn thanh toán thẻ tín dụng và mũ sắt chiến trường');
assert.ok(ml.includes('shield-check') && ml.includes('credit-card') && ml.includes('tactical-helmet'), `modelLine miss: ${ml}`);
const sbp = storyboardPrompt({ brief: 'Giới thiệu bảo mật thanh toán thẻ tín dụng', duration: 30 });
assert.ok(sbp.includes('V.model') && sbp.includes('stageBackdrop') && sbp.includes('frame3D') && sbp.includes('callout3D'));
const rta = runtimeApi(true);
assert.ok(rta.includes('kit.stageBackdrop') && rta.includes('kit.pedestal') && rta.includes('kit.frame3D') && rta.includes('kit.rig3DMotion') && rta.includes('kit.callout3D'));
const cgp = codegenPrompt({
  sb: { title: 'Bảo mật thanh toán', font: 'Be Vietnam Pro', scenes: [{ name: 's1', visual: 'khiên 3D', lines: [], render_plan: { engines: ['three'] } }] },
  tl: { duration: 15, bpm: 110, bar: 2.18, scenes: [{ start: 0, dur: 4 }], vo: [] },
  header: '',
});
assert.ok(cgp.includes('Kho mô hình 3D .glb CC0 CÓ SẴN'));
pass('Prompt context and runtime API surface 3D studio stage, micro-PBR, EffectComposer Bloom, and 24-model catalog');

// 3. Real Chromium verification: StageBackdrop, Pedestal, Micro-PBR, EffectComposer Bloom, Auto-Frame, RigMotion, Callout3D, Diagnostics
const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'models-3d-')) });

const makeShowcase16x9 = (id, accent1, accent2, paperBg, extra = '') => {
  const dir = path.join(cfg.projectsDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.js'), `
const PROJECT = {
  title: '3D Commercial Showcase',
  font: 'Be Vietnam Pro',
  dur: 2, fps: 30, bpm: 100, captions: false,
  palette: { paper: '${paperBg}', ink: '#0f172a', accent1: '${accent1}', accent2: '${accent2}' },
  motion: { hud: 'none', captions: false }
};
const SS = [0], VO = [];
function setup(V) {
  V.model('rocket');
  V.model('monitor-desk');
  V.model('headphones');
  V.model('shield-check');
}
function s1(t) {
  R.bg('${paperBg}');
  const k = V.kit;
  const s = k.studio('main', {
    cameraMode: 'perspective', fov: 36,
    env: 'studio', envIntensity: 0.95,
    bloom: { strength: 0.34, radius: 0.28, threshold: 1.08 }
  });
  const bgStage = k.stageBackdrop('cyc', { preset: 'darkShowroom', stage: s, ringRadius: 2.6 });
  const podium = k.pedestal('podium', { variant: 'cylinder', h: 0.34, radius: 1.25, glowRim: true });
  const atm = k.atmosphere3D('atm', { count: 48, lightCone: true, coneOpacity: 0.08, radius: 4.5 });
  const r = k.model('hero-rocket', 'rocket', { size: 2.25, position: [0, podium.userData.topY, 0] ${extra} });
  const mon = k.model('hero-monitor', 'monitor-desk', { size: 2.15, position: [-2.65, 0, -0.35] ${extra} });
  const hp = k.model('hero-headphones', 'headphones', { size: 1.9, position: [2.55, 0, -0.35] ${extra} });
  if (!s.scene.children.includes(bgStage)) s.scene.add(bgStage, podium, atm, r, mon, hp);
  atm.userData.update(t);
  k.rig3DMotion(r, { mode: 'springAssemble', progress: Math.min(1, 0.35 + t * 0.65) });
  k.rig3DMotion(mon, { mode: 'floatTurntable', t, bob: false, baseYaw: 0.25, swing: 0.14 });
  hp.rotation.y = -0.35 + Math.cos(t) * 0.2;
  k.frame3D(s, [podium, r, mon, hp], { preset: 'heroOrbit', fill: 0.54, t, dur: 2 });
  k.render(s);
  const pRatio = Math.min(1, t / 0.6);
  k.callout3D(s, mon, { label: 'Setup Monitor + Lightbar', sub: '24 .glb Models', side: 'left', progress: pRatio });
  k.callout3D(s, hp, { label: 'Studio 3D PBR', sub: 'Selective HDR Bloom', side: 'right', progress: pRatio });
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`);
};

const makeDiorama9x16 = id => {
  const dir = path.join(cfg.projectsDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.js'), `
const PROJECT = {
  title: '3D Tactile Diorama 9:16',
  font: 'Be Vietnam Pro',
  dur: 2, fps: 30, bpm: 100, captions: false,
  palette: { paper: '#161b26', ink: '#0f172a', accent1: '#d97706', accent2: '#38bdf8' },
  safe: { top: 0.12, bottom: 0.20, side: 0.06 },
  motion: { hud: 'none', captions: false }
};
const SS = [0], VO = [];
function setup(V) {
  V.model('tactical-helmet');
  V.model('crown-emblem');
}
function s1(t) {
  R.bg('#161b26');
  const k = V.kit;
  const s = k.studio('main', { cameraMode: 'perspective', fov: 36, env: 'warm', bloom: { strength: 0.32, radius: 0.28, threshold: 1.08 } });
  const stage = k.stageBackdrop('diorama', { preset: 'diorama', stage: s, w: 4.8, d: 3.6, thickness: 0.4, topPreset: 'clay', basePreset: 'wood' });
  const atm = k.atmosphere3D('atm', { count: 36, radius: 3.4 });
  const helm = k.model('helm', 'tactical-helmet', { size: 1.75, position: [-0.95, stage.userData.topY, 0.1] });
  const crown = k.model('crown', 'crown-emblem', { size: 1.55, position: [1.05, stage.userData.topY, -0.15] });
  if (!s.scene.children.includes(stage)) s.scene.add(stage, atm, helm, crown);
  atm.userData.update(t);
  k.rig3DMotion(crown, { mode: 'springAssemble', progress: Math.min(1, 0.35 + t * 0.65) });
  k.frame3D(s, [helm, crown], { preset: 'heroOrbit', safeZone: 'top-title', fill: 0.56, t, dur: 2 });
  k.render(s);
  R.txt('CHIẾN LƯỢC SA BÀN 3D', W * 0.5, H * 0.20, R.fit('CHIẾN LƯỢC SA BÀN 3D', U * 4.8, W * 0.84, 800), '#f8fafc', 1, 800, 'center');
  k.callout3D(s, helm, { label: 'Thế trận Diorama', sub: 'Auto Frame 9:16', side: 'left', progress: Math.min(1, t / 0.5) });
  k.callout3D(s, crown, { label: 'Vật liệu Đất sét + Gỗ', sub: 'Micro-PBR Texture', side: 'right', progress: Math.min(1, t / 0.5) });
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`);
};

const makeAlphaAndDiagProject = id => {
  const dir = path.join(cfg.projectsDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.js'), `
const PROJECT = { title: 'Diag Probe', font: 'Geist', dur: 2, fps: 30, bpm: 100, captions: false, motion: { hud: 'none', captions: false } };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#2a4d69');
  const k = V.kit;
  const s = k.studio('probe', { cameraMode: 'perspective', fov: 36, cameraPosition: [0, 1.2, 5], target: [0, 0.5, 0], bloom: { strength: 0.4, radius: 0.35, threshold: 0.78 } });
  const bx = k.roundedBox('b', { w: 0.45, h: 0.45, d: 0.45, preset: 'matte', color: '#334155' });
  const core = k.roundedBox('core', { w: 0.22, h: 0.22, d: 0.22, preset: 'emissive', color: '#f59e0b', position: [0, 0.45, 0] });
  if (!s.scene.children.includes(bx)) s.scene.add(bx, core);
  k.render(s);
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`);
};

makeShowcase16x9('p1', '#2563eb', '#f59e0b', '#0b1020');
makeShowcase16x9('p2', '#10b981', '#ec4899', '#0b1020');
makeShowcase16x9('p3-norecolor', '#10b981', '#ec4899', '#0b1020', ', recolor: false');
makeDiorama9x16('p4-portrait');
makeAlphaAndDiagProject('p5-probe');

const srv = await startStaticServer(cfg);
let browser;
try {
  browser = await launchBrowser(cfg);

  // Check alpha compositing with EffectComposer + UnrealBloomPass + OutputPass AND 3D visual diagnostics
  const pageAlpha = await browser.newPage();
  await pageAlpha.goto(pageUrl(srv.base, 'p5-probe', { w: 640, h: 360, notl: 1 }));
  await pageAlpha.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
  await pageAlpha.evaluate(() => window.__frame(15, true));
  const alphaCheck = await pageAlpha.evaluate(() => {
    const V = window.__p.studio, ctx = window.__p.canvas.getContext('2d');
    const corner = [...ctx.getImageData(10, 10, 1, 1).data];
    const center = [...ctx.getImageData(320, 180, 1, 1).data];
    const k = V.kit, s = k.studio('probe');
    const bx = k.roundedBox('b');
    const core = k.roundedBox('core');

    // Negative diagnostic 1: offscreen
    V.beginFrame();
    bx.position.set(999, 999, 999);
    core.visible = false;
    k.render(s);
    const offCode = V.frameVisualDiagnostics.map(d => d.code);

    // Negative diagnostic 2: too small
    V.beginFrame();
    bx.position.set(0, 0, 0);
    bx.scale.setScalar(0.02);
    k.render(s);
    const smallCode = V.frameVisualDiagnostics.map(d => d.code);

    // Negative diagnostic 3: below floor
    V.beginFrame();
    bx.scale.setScalar(1);
    bx.position.set(0, -1.5, 0);
    k.render(s);
    const floorCode = V.frameVisualDiagnostics.map(d => d.code);

    // Recover with frame3D
    V.beginFrame();
    bx.position.set(0, 0, 0);
    core.visible = true;
    k.frame3D(s, [bx, core]);
    k.render(s);
    const recoveredDiag = V.frameVisualDiagnostics.length;

    return {
      hasComposer: !!V._composer,
      hasMeshopt: !!V.addons?.MeshoptDecoder?.supported,
      corner,
      center,
      offCode,
      smallCode,
      floorCode,
      recoveredDiag,
      bumps: ['brushedMetal', 'clay', 'matte', 'wood', 'fabric', 'stone'].every(p => k.material('m-' + p, p).bumpMap?.isDataTexture),
    };
  });
  assert.equal(alphaCheck.hasComposer, true, 'EffectComposer must handle bloom rendering');
  assert.equal(alphaCheck.hasMeshopt, true, 'MeshoptDecoder must be bundled locally');
  assert.equal(alphaCheck.bumps, true, 'Procedural micro-PBR bump DataTextures must exist on surface presets');
  assert.ok(Math.abs(alphaCheck.corner[0] - 0x2a) <= 4 && Math.abs(alphaCheck.corner[1] - 0x4d) <= 4 && Math.abs(alphaCheck.corner[2] - 0x69) <= 4,
    `EffectComposer + OutputPass must preserve alpha over 2D R.bg, got corner=${alphaCheck.corner}`);
  assert.ok(alphaCheck.offCode.includes('3d_offscreen'), `Expected 3d_offscreen, got ${alphaCheck.offCode}`);
  assert.ok(alphaCheck.smallCode.includes('3d_too_small'), `Expected 3d_too_small, got ${alphaCheck.smallCode}`);
  assert.ok(alphaCheck.floorCode.includes('3d_floor_penetration'), `Expected 3d_floor_penetration, got ${alphaCheck.floorCode}`);
  assert.equal(alphaCheck.recoveredDiag, 0, 'frame3D must clear all framing diagnostics');
  await pageAlpha.close();
  pass('EffectComposer MSAA + UnrealBloomPass preserves alpha; MeshoptDecoder, micro-PBR & 3D diagnostics verified');

  // Test 16:9 Showcase + Rocket fin grounding + dark-palette contrast fix + GPU memory & backward seek determinism
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(pageUrl(srv.base, 'p1', { w: 1280, h: 720, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => window.__error || null), null);

  const f1 = await page.evaluate(() => window.__frame(30, true));
  const inspect1 = await page.evaluate(() => {
    const V = window.__p.studio, k = V.kit, s = k.studio('main');
    const r = k.model('hero-rocket', 'rocket');
    const hullColor = r.userData.parts.hull.material.color;
    const hullLum = 0.299 * hullColor.r + 0.587 * hullColor.g + 0.114 * hullColor.b;
    const mon = k.model('hero-monitor', 'monitor-desk');
    const monBox = new V.THREE.Box3().setFromObject(mon);
    // Measure standalone rocket bottom vs podium topY
    const rSingle = k.model('ground-rocket-check', 'rocket', { size: 2.0 });
    const rBox = new V.THREE.Box3().setFromObject(rSingle);
    return {
      modelAssets: V.info().modelAssets,
      hasEnv: !!s.scene.environment,
      hasFog: !!s.scene.fog,
      hullLum: +hullLum.toFixed(3),
      rocketMinY: +rBox.min.y.toFixed(4),
      monMinY: +monBox.min.y.toFixed(4),
      diagCount: V.frameVisualDiagnostics.length,
      bounds: V.frame3DBounds[0],
      mem: { ...V.gl.info.memory },
    };
  });
  assert.equal(inspect1.modelAssets, 4);
  assert.equal(inspect1.hasEnv, true);
  assert.equal(inspect1.hasFog, true);
  assert.ok(inspect1.hullLum > 0.45, `Dark palette rocket hull must lift for studio contrast, got lum=${inspect1.hullLum}`);
  assert.ok(Math.abs(inspect1.rocketMinY) < 0.02, `Rocket must stand on landing fins at y=0, got ${inspect1.rocketMinY}`);
  assert.ok(Math.abs(inspect1.monMinY) < 0.02, `Monitor stand must rest on y=0, got ${inspect1.monMinY}`);
  assert.equal(inspect1.diagCount, 0, 'Showcase 16:9 must have 0 framing diagnostics');

  // Backward seeks & memory stability
  for (const fr of [5, 45, 12, 30]) await page.evaluate(f => window.__frame(f, true), fr);
  assert.equal(hash(f1), hash(await page.evaluate(() => window.__frame(30, true))), 'Backward seek must reproduce byte-identical pixels');
  const memAfter = await page.evaluate(() => ({ ...window.__p.studio.gl.info.memory }));
  assert.deepEqual(memAfter, inspect1.mem, 'GPU memory must stay constant across seeks');
  pass('Dark-palette contrast lift, fin grounding, micro-PBR cyclorama, seek determinism & zero GPU leaks verified');

  // Save 16:9 showcase PNG
  const outReview = path.join(ROOT, '.cache', 'visual-kit-review', 'studio-3d-showcase.png');
  fs.mkdirSync(path.dirname(outReview), { recursive: true });
  fs.writeFileSync(outReview, Buffer.from(f1, 'base64'));
  const brainShowcase = 'C:/Users/ADMIN/.gemini/antigravity/brain/e9055c1f-e910-4664-bd20-3e1b393dcf9d/studio-3d-showcase.png';
  fs.copyFileSync(outReview, brainShowcase);

  const disposed = await page.evaluate(() => {
    const V = window.__p.studio;
    V.dispose();
    return { cache: V.cache.size, models: V.models.size, envs: V._envTargets.size, composer: V._composer };
  });
  assert.deepEqual(disposed, { cache: 0, models: 0, envs: 0, composer: null });
  assert.deepEqual(errs, []);
  await page.close();

  // Test 9:16 Portrait Tactile Diorama + save PNG
  const pagePortrait = await browser.newPage();
  await pagePortrait.goto(pageUrl(srv.base, 'p4-portrait', { w: 540, h: 960, notl: 1 }));
  await pagePortrait.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
  assert.equal(await pagePortrait.evaluate(() => window.__error || null), null);
  const fPortrait = await pagePortrait.evaluate(() => window.__frame(36, true));
  const pCheck = await pagePortrait.evaluate(() => ({
    diags: window.__p.studio.frameVisualDiagnostics,
    bounds: window.__p.studio.frame3DBounds[0],
  }));
  assert.equal(pCheck.diags.length, 0, `Portrait 9:16 diorama must have 0 diagnostics: ${JSON.stringify(pCheck.diags)}`);
  assert.ok(pCheck.bounds.areaFrac > 0.08 && pCheck.bounds.areaFrac < 0.85, `Expected balanced 9:16 hero fill, got ${pCheck.bounds.areaFrac}`);
  const brainPortrait = 'C:/Users/ADMIN/.gemini/antigravity/brain/e9055c1f-e910-4664-bd20-3e1b393dcf9d/studio-3d-diorama-9x16.png';
  fs.writeFileSync(brainPortrait, Buffer.from(fPortrait, 'base64'));
  await pagePortrait.close();
  pass('9:16 vertical tactile diorama auto-framed with zero visual diagnostics');

  // Auto-palette recoloring vs recolor:false check on p2 & p3
  const page2 = await browser.newPage();
  await page2.goto(pageUrl(srv.base, 'p2', { w: 640, h: 360, notl: 1 }));
  await page2.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
  const f2 = await page2.evaluate(() => window.__frame(30, true));
  const c2 = await page2.evaluate(() => window.__p.studio.kit.model('s-check', 'shield-check').userData.parts.shield.material.color.getHexString());
  assert.equal(c2, '10b981', 'Second palette must re-theme shield accent automatically');
  await page2.close();

  const page3 = await browser.newPage();
  await page3.goto(pageUrl(srv.base, 'p3-norecolor', { w: 640, h: 360, notl: 1 }));
  await page3.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
  await page3.evaluate(() => window.__frame(30, true));
  const c3 = await page3.evaluate(() => window.__p.studio.kit.model('s-check-no', 'shield-check', { recolor: false }).userData.parts.shield.material.color.getHexString());
  assert.equal(c3, '2563eb', 'recolor: false must preserve original .glb material color');
  await page3.close();
  pass('Auto-palette synchronization and recolor:false preservation verified');

  console.log(`\n${passed} checks passed.\n16:9 Showcase: ${brainShowcase}\n9:16 Diorama: ${brainPortrait}`);
} finally {
  await browser?.close();
  await srv.close();
  fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}
