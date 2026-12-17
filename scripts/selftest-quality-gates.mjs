import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { validateProject } from '../src/validate.mjs';

let n = 0;
const pass = s => { n++; console.log('✔ ' + s); };

const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'qa-gates-')) });

const writeProj = (id, code, { format = 'tiktok', captionsText = null, styleGuides = null } = {}) => {
  const dir = path.join(cfg.projectsDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ format }));
  if (styleGuides) {
    fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({ style_guides: styleGuides, scenes: [{ name: 'S1', dur: 2 }] }));
  }
  if (captionsText) {
    fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify({
      duration: 2, bpm: 100, bar: 2.4,
      scenes: [{ start: 0, dur: 2 }],
      vo: [{ t: 0.1, d: 1.8, x: captionsText }],
      audioPlan: { version: 1, sections: [{ id: 's1', start: 0, end: 2, intent: 'test', harmony: 'none', timbre: 'none', notes: [] }], cues: [] },
    }));
  }
  fs.writeFileSync(path.join(dir, 'project.js'), code);
};

// 1. Overexposure whiteout 3D gate (bright white slab filling dark-corner 3D canvas)
writeProj('p-whiteout', `
const PROJECT = { title: 'Whiteout Probe', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: false, renderPlans: [{ engines: ['three'] }] };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#090e1a');
  const k = V.kit;
  const s = k.studio('main', { cameraMode: 'perspective', fov: 45, cameraPosition: [0, 0, 4], target: [0, 0, 0] });
  V.object('slab', T => {
    const m = new T.Mesh(new T.BoxGeometry(1.45, 2.25, 0.5), new T.MeshBasicMaterial({ color: '#ffffff' }));
    s.scene.add(m);
    return m;
  });
  k.render(s, { bloom: false, toneMapping: 'none', exposure: 1.2 });
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`);

// 2. Pitch-black crushed 3D gate
writeProj('p-dark', `
const PROJECT = { title: 'Dark Probe', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: false, renderPlans: [{ engines: ['three'] }] };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#000000');
  const k = V.kit;
  const s = k.studio('main', { cameraMode: 'perspective', fov: 45, keyIntensity: 0, fill: 0, rimIntensity: 0, env: false, cameraPosition: [0, 0, 4], target: [0, 0, 0] });
  V.object('darkcube', T => {
    const m = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: '#050505' }));
    s.scene.add(m);
    return m;
  });
  k.render(s, { exposure: 0.65 });
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`);

// 3. Duplicate bottom subtitle pill gate
writeProj('p-dupsub', `
const PROJECT = { title: 'Dup Sub Probe', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: { style: 'classic', y: 0.9 }, renderPlans: [{ engines: ['canvas2d'] }] };
const SS = [0], VO = [{ t: 0.1, d: 1.8, x: 'Nếu bạn là cậu bé thì sao' }];
function s1(t) {
  R.bg('#0f172a');
  const cx = W * 0.5, cy = H * 0.45 + Math.sin(t * 2) * 8;
  R.ctx.fillStyle = '#38bdf8';
  R.ctx.beginPath(); R.ctx.arc(cx, cy, S * 0.12, 0, Math.PI * 2); R.ctx.fill();
  R.pill('Nếu bạn là cậu bé thì sao', W * 0.5, H * 0.80, U * 2.8, '#1e293b', '#ffffff', 1);
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`, { captionsText: 'Nếu bạn là cậu bé thì sao' });

// 4. Studio.js runtime bloom & exposure clamps probe
writeProj('p-clamps', `
const PROJECT = { title: 'Clamps Probe', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: false, renderPlans: [{ engines: ['three'] }] };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#13233b');
  const k = V.kit;
  const s = k.studio('main', { cameraMode: 'perspective', fov: 36, cameraPosition: [0, 1.5, 5], target: [0, 0.8, 0] });
  const cube = V.object('glowcube', T => {
    const m = new T.Mesh(
      new T.BoxGeometry(1, 1, 1),
      new T.MeshStandardMaterial({ color: '#facc15', emissive: '#f59e0b', emissiveIntensity: 10.0 })
    );
    m.position.set(0, 0.8, 0);
    s.scene.add(m);
    return m;
  });
  k.render(s, { bloom: { strength: 2.5, radius: 1.5, threshold: 0.05 }, exposure: 5.0 });
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`);

// 5. Missing style-kit contract gates (stickman_cartoon without stickRig; blocky_3d without blockyActor)
writeProj('p-missing-stick', `
const PROJECT = { title: 'Missing Stick Kit', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: false, renderPlans: [{ engines: ['canvas2d'] }] };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#ffffff');
  R.ctx.fillStyle = '#111827';
  R.ctx.fillRect(W * 0.4 + Math.sin(t) * 10, H * 0.4, W * 0.2, H * 0.2);
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`, { styleGuides: ['stickman_cartoon'] });

writeProj('p-stick-no-stage', `
const PROJECT = { title: 'Stickman Missing Stage', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: false, renderPlans: [{ engines: ['canvas2d'] }] };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#0f172a');
  V.kit.stickRig({ x: W * 0.5 + Math.sin(t * 2) * 18, y: H * 0.72, scale: 1.0, pose: 'walk', expression: 'happy', t });
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`, { styleGuides: ['stickman_cartoon'] });

writeProj('p-missing-cartoon', `
const PROJECT = { title: 'Cartoon Missing Kit', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: false, renderPlans: [{ engines: ['canvas2d'] }] };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#f8fafc');
  R.ctx.fillStyle = '#0f172a';
  R.ctx.fillRect(W * 0.3 + Math.sin(t) * 8, H * 0.3, W * 0.2, H * 0.2);
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`, { styleGuides: ['cartoon_2d'] });

writeProj('p-missing-blocky', `
const PROJECT = { title: 'Missing Blocky Kit', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: false, renderPlans: [{ engines: ['three'] }] };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#1e293b');
  const k = V.kit;
  const s = k.studio('main', { cameraMode: 'perspective', fov: 36, cameraPosition: [0, 1.2, 4.5], target: [0, 0.6, 0] });
  const bg = k.stageBackdrop('day', { preset: 'vibrantDay', stage: s });
  const box = k.roundedBox('raw', { w: 0.8, h: 1.2, d: 0.5, position: [0, 0.6, 0] });
  if (!s.scene.children.includes(bg)) s.scene.add(bg, box);
  k.render(s);
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`, { styleGuides: ['blocky_3d'] });

// 6. Blocky 3D clipped/offscreen framing gate
writeProj('p-blocky-clipped', `
const PROJECT = { title: 'Blocky Clipped Probe', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: false, renderPlans: [{ engines: ['three'] }] };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#dbeafe');
  const k = V.kit;
  const s = k.studio('clip-stage', {
    cameraMode: 'perspective', fov: 40,
    cameraPosition: [0, 1.1, 0.35],
    target: [0, 1.0, 0],
  });
  const bg = k.stageBackdrop('clip-bg', { preset: 'officeDay', stage: s });
  if (bg.parent !== s.scene) s.scene.add(bg);
  const hero = k.blockyActor('clip-hero', { outfit: 'office', primaryColor: '#3e7c9e', position: [0, 0, 0], stage: s });
  k.poseBlockyActor(hero, 'idle', t);
  k.render(s);
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`, { styleGuides: ['blocky_3d'] });

// 7. Blocky 3D actor half-clipped on left edge (manual shift after frame3D)
writeProj('p-blocky-actor-halfclip', `
const PROJECT = { title: 'Blocky HalfClip Probe', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: false, renderPlans: [{ engines: ['three'] }] };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#dbeafe');
  const k = V.kit;
  const s = k.studio('hc-stage', { cameraMode: 'perspective', fov: 36 });
  const bg = k.stageBackdrop('hc-bg', { preset: 'officeDay', stage: s });
  if (bg.parent !== s.scene) s.scene.add(bg);
  const hero = k.blockyActor('hc-hero', { outfit: 'office', primaryColor: '#3e7c9e', position: [0, 0, 0], stage: s });
  k.poseBlockyActor(hero, 'sit', t);
  k.frame3D(s, hero, { preset: 'isometricPan', fill: 0.52, t, dur: 2 });
  s.camera.position.x += 1.45;
  s.camera.lookAt(1.45, 1.0, 0);
  k.render(s);
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`, { styleGuides: ['blocky_3d'] });

// 8. Blocky 3D actor offscreen while room prop remains in view
writeProj('p-blocky-actor-offscreen-prop', `
const PROJECT = { title: 'Blocky Actor Offscreen With Prop', font: 'Be Vietnam Pro', dur: 2, fps: 30, bpm: 100, captions: false, renderPlans: [{ engines: ['three'] }] };
const SS = [0], VO = [];
function s1(t) {
  R.bg('#10121f');
  const k = V.kit;
  const s = k.studio('op-stage', { cameraMode: 'perspective', fov: 36 });
  const bg = k.stageBackdrop('op-bg', { preset: 'bedroomNight', stage: s });
  if (bg.parent !== s.scene) s.scene.add(bg);
  const hero = k.blockyActor('op-hero', { outfit: 'casual', primaryColor: '#3b4269', position: [9.0, 0, 0], stage: s });
  k.poseBlockyActor(hero, 'idle', t);
  const cake = k.storyProp3D('op-cake', 'cake', { position: [0, 0, 0], stage: s });
  k.frame3D(s, cake, { preset: 'dollyReveal', fill: 0.45, t, dur: 2 });
  k.render(s);
}
const SCENES = [{ dur: 2, draw: s1 }];
function score(K) {}
`, { styleGuides: ['blocky_3d'] });

const srv = await startStaticServer(cfg);
const browser = await launchBrowser(cfg);
try {
  // Check studio clamps in live Chromium WebGL
  const page = await browser.newPage();
  await page.goto(pageUrl(srv.base, 'p-clamps', { w: 540, h: 960, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
  await page.evaluate(() => window.__frame(10, true));
  const clamps = await page.evaluate(() => {
    const V = window.__p.studio;
    const mat = V.cache.get('glowcube')?.material;
    return {
      strength: V._composerPasses?.bloomPass?.strength,
      radius: V._composerPasses?.bloomPass?.radius,
      threshold: V._composerPasses?.bloomPass?.threshold,
      toneMapping: V.gl.toneMapping,
      aces: V.THREE.ACESFilmicToneMapping,
      exposure: V.gl.toneMappingExposure,
      emissiveIntensity: mat?.emissiveIntensity,
    };
  });
  await page.close();
  assert.ok(clamps.strength <= 0.55, `Bloom strength must clamp <= 0.55, got ${clamps.strength}`);
  assert.ok(clamps.radius <= 0.55, `Bloom radius must clamp <= 0.55, got ${clamps.radius}`);
  assert.ok(clamps.threshold >= 0.96, `Bloom threshold must clamp >= 0.96, got ${clamps.threshold}`);
  assert.equal(clamps.toneMapping, clamps.aces, 'Bloom active must force ACESFilmicToneMapping');
  assert.ok(clamps.exposure <= 1.35, `Exposure must clamp <= 1.35, got ${clamps.exposure}`);
  assert.ok(clamps.emissiveIntensity <= 2.6, `emissiveIntensity must clamp <= 2.6, got ${clamps.emissiveIntensity}`);
  pass('studio.js clamps runaway bloom, exposure, emissiveIntensity, and enforces ACES');

  const resWhite = await validateProject(cfg, 'p-whiteout', { base: srv.base, browser, fast: true });
  assert.equal(resWhite.ok, false);
  assert.ok(resWhite.errors.some(e => e.includes('CHÁY SÁNG TRẮNG')), `Expected 3D whiteout error, got: ${resWhite.errors}`);
  pass('validateProject catches 3D blown-out whiteout frames');

  const resDark = await validateProject(cfg, 'p-dark', { base: srv.base, browser, fast: true });
  assert.equal(resDark.ok, false);
  assert.ok(resDark.errors.some(e => e.includes('QUÁ TỐI')), `Expected crushed-black error, got: ${resDark.errors}`);
  pass('validateProject catches crushed pitch-black 3D frames');

  const resDupSub = await validateProject(cfg, 'p-dupsub', { base: srv.base, browser, fast: true });
  assert.equal(resDupSub.ok, false);
  assert.ok(resDupSub.errors.some(e => e.includes('LẶP LẠI NỘI DUNG PHỤ ĐỀ')), `Expected dup subtitle error, got: ${resDupSub.errors}`);
  pass('window.__validate catches bottom pills duplicating active runtime subtitles');

  const resMissStick = await validateProject(cfg, 'p-missing-stick', { base: srv.base, browser, fast: true });
  assert.equal(resMissStick.ok, false);
  assert.ok(resMissStick.errors.some(e => e.includes('stickman_cartoon') && e.includes('V.kit.stickRig')));

  const resStickNoStage = await validateProject(cfg, 'p-stick-no-stage', { base: srv.base, browser, fast: true });
  assert.equal(resStickNoStage.ok, false);
  assert.ok(resStickNoStage.errors.some(e => e.includes('V.kit.worldStage') || e.includes('V.kit.desktopStage')),
    `Expected missing stage error, got: ${resStickNoStage.errors}`);

  const resMissBlocky = await validateProject(cfg, 'p-missing-blocky', { base: srv.base, browser, fast: true });
  assert.equal(resMissBlocky.ok, false);
  assert.ok(resMissBlocky.errors.some(e => e.includes('blocky_3d') && e.includes('V.kit.blockyActor')));
  const resMissCartoon = await validateProject(cfg, 'p-missing-cartoon', { base: srv.base, browser, fast: true });
  assert.equal(resMissCartoon.ok, false);
  assert.ok(resMissCartoon.errors.some(e => e.includes('cartoon_2d') && e.includes('V.kit.svgRig')));
  pass('validateProject enforces stickman_cartoon, blocky_3d, and cartoon_2d kit usage contracts');

  const resBlockyClipped = await validateProject(cfg, 'p-blocky-clipped', { base: srv.base, browser, fast: true });
  assert.equal(resBlockyClipped.ok, false);
  assert.ok(resBlockyClipped.errors.some(e => e.includes('3d_clipped_edges') || e.includes('3d_offscreen')),
    `Expected blocky_3d framing error, got: ${resBlockyClipped.errors}`);
  pass('validateProject rejects blocky_3d scenes with 3d_clipped_edges or 3d_offscreen');

  const resHalfClip = await validateProject(cfg, 'p-blocky-actor-halfclip', { base: srv.base, browser, fast: true });
  assert.equal(resHalfClip.ok, false);
  assert.ok(resHalfClip.errors.some(e => e.includes('3d_clipped_edges') || e.includes('3d_offscreen')),
    `Expected half-clipped hero actor error, got: ${resHalfClip.errors}`);
  pass('validateProject rejects blocky_3d scenes with half-clipped hero actor');

  const resActorOffProp = await validateProject(cfg, 'p-blocky-actor-offscreen-prop', { base: srv.base, browser, fast: true });
  assert.equal(resActorOffProp.ok, false);
  assert.ok(resActorOffProp.errors.some(e => e.includes('3d_offscreen')),
    `Expected offscreen hero actor error even when prop is visible, got: ${resActorOffProp.errors}`);
  pass('validateProject rejects blocky_3d scenes where hero actor is offscreen despite visible prop');
} finally {
  await browser.close();
  await srv.close();
  fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}
console.log(`\n${n} kiểm thử Quality Gates đạt.`);
