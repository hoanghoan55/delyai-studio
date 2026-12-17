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

const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'blocky-3d-')) });
const dir = path.join(cfg.projectsDir, 'bacon-demo');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ format: 'tiktok' }));
fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({
  style_guides: ['blocky_3d'],
  scenes: [
    { name: 'Day Gate', dur: 3 },
    { name: 'Rainy Twist', dur: 3 },
    { name: 'Night Park Quest', dur: 3 },
    { name: 'City Cop Chase', dur: 3 },
    { name: 'Arena Showdown', dur: 3 },
    { name: 'Office Day', dur: 3 },
    { name: 'Office Rain Night', dur: 3 },
    { name: 'Pack4 Cafe', dur: 3 },
  ],
}));
fs.writeFileSync(path.join(dir, 'project.js'), `
const PROJECT = {
  title: 'Bacon Hair & Mansion Gate 3D',
  styleGuides: ['blocky_3d'],
  font: 'Be Vietnam Pro',
  dur: 24, fps: 30, bpm: 110,
  captions: false,
  motion: { version: 2, hud: 'none', captions: false }
};
const SS = [0, 3, 6, 9, 12, 15, 18, 21], VO = [];

function getActors(k, stage) {
  const boy = k.blockyActor('bacon-boy', {
    skinColor: '#fcd5b5', hair: 'bacon', hairColor: '#7c4a2d',
    outfit: 'casual', primaryColor: '#2563eb', face: 'sad', stage,
  });
  const girl = k.blockyActor('rich-girl', {
    skinColor: '#fde2cc', hair: 'long', hairColor: '#b45309',
    outfit: 'luxury', primaryColor: '#db2777', face: 'smug', stage,
  });
  return { boy, girl };
}

function s1(t) {
  R.bg('#87ceeb');
  const k = V.kit;
  const s = k.studio('day-stage', { cameraMode: 'perspective', fov: 38, env: 'warm' });
  const bg = k.stageBackdrop('day-bg', { preset: 'vibrantDay', stage: s });
  const mansion = k.storyProp3D('mansion-s1', 'mansionFacade', { position: [0, 0, -5.8], stage: s });
  const gate = k.storyProp3D('gate-s1', 'mansionGate', { position: [0, 0, -1.6], stage: s });
  gate.userData.setOpen(0.25);
  const { boy, girl } = getActors(k, s);
  boy.setOutfit('casual');
  boy.setFace('sad');
  boy.position.set(-0.92, 0, 1.05);
  boy.rotation.set(0, 0.38, 0);
  k.poseBlockyActor(boy, 'shiver', t);

  girl.setOutfit('luxury');
  girl.setFace('smug');
  girl.position.set(0.95, 0, 0.9);
  girl.rotation.set(0, -0.42, 0);
  k.poseBlockyActor(girl, 'pointMock', t);

  const cake = k.storyProp3D('cake-s1', 'cake', { position: [1.55, 0, 1.5], scale: 0.9, stage: s });
  if (bg.parent !== s.scene) s.scene.add(bg);
  k.frame3D(s, [boy, girl, cake], { preset: 'heroOrbit', fill: 0.54, t: Math.min(0.6, t * 0.2), dur: 3 });
  k.render(s);
}

function s2(t) {
  R.bg('#0f1b2d');
  const k = V.kit;
  const s = k.studio('night-stage', {
    cameraMode: 'perspective', fov: 38, env: 'studio',
    bloom: { strength: 0.32, radius: 0.28, threshold: 1.08 },
  });
  const bg = k.stageBackdrop('night-bg', { preset: 'rainyNight', rain: true, stage: s });
  bg.userData.updateRain(t);
  const mansion = k.storyProp3D('mansion-s2', 'mansionFacade', { position: [0, 0, -6.2], stage: s });
  k.dissolveObject3D(mansion, Math.min(1, 0.35 + t * 0.2), { parentScene: s.scene, color: '#cbd5e1', emissive: '#38bdf8' });

  const { boy, girl } = getActors(k, s);
  boy.setOutfit('goldArmor');
  boy.setFace('cold');
  boy.position.set(-1.15, 0, 0.95);
  boy.rotation.set(0, 0.30, 0);
  k.poseBlockyActor(boy, 'raiseHand', t);

  girl.setOutfit('luxury');
  girl.setFace('shocked');
  girl.position.set(0.55, 0, 1.15);
  girl.rotation.set(0, -0.35, 0);
  k.poseBlockyActor(girl, 'kneel', t);

  const holo = k.holoPanel3D('admin-holo', {
    title: 'ADMIN CONSOLE',
    lines: ['> xoa biet thu [OK]', '> sieu xe -> xe dap', '> trang phuc: GOLD'],
    accent: '#38bdf8',
    w: 1.95,
    h: 1.05,
    progress: Math.min(1, 0.5 + t * 0.4),
    stage: s,
  });
  holo.userData.placeBeside(boy, { side: 'right', xOffset: 0.95, yOffset: 2.90, zOffset: 0.20 });

  const bike = k.storyProp3D('bike-s2', 'rustyBike', { position: [1.95, 0, -0.15], rotation: [0, -0.45, 0], scale: 1.05, stage: s });
  if (bg.parent !== s.scene) s.scene.add(bg);
  k.frame3D(s, [boy, girl, holo, bike], { preset: 'heroOrbit', fill: 0.58, t: Math.min(0.6, t * 0.2), dur: 3 });
  k.render(s);
}

function s3(t) {
  R.bg('#081326');
  const k = V.kit;
  const s = k.studio('park-stage', {
    cameraMode: 'perspective', fov: 38, env: 'studio',
    bloom: { strength: 0.30, radius: 0.28, threshold: 1.28 },
  });
  const bg = k.stageBackdrop('park-bg', { preset: 'nightPark', stage: s });
  if (bg.parent !== s.scene) s.scene.add(bg);

  const wizard = k.blockyActor('wizard-hero', {
    skinColor: '#fcd5b5', hair: 'spiky', hairColor: '#334155',
    outfit: 'casual', primaryColor: '#4c1d95', face: 'smug',
    hat: 'wizardHat', handItem: 'staff', back: 'wings', stage: s,
  });
  wizard.position.set(-1.15, 0, 0.85);
  wizard.rotation.set(0, 0.35, 0);
  k.poseBlockyActor(wizard, 'raiseHand', t);

  const knight = k.blockyActor('knight-hero', {
    skinColor: '#fde2cc', hair: 'cap', hairColor: '#7c4a2d',
    outfit: 'guard', primaryColor: '#1e3a8a', face: 'happy',
    hat: 'crown', handItem: 'sword', leftHandItem: 'lantern', back: 'backpack', stage: s,
  });
  knight.position.set(1.10, 0, 0.90);
  knight.rotation.set(0, -0.38, 0);
  k.poseBlockyActor(knight, 'idle', t);

  const campfire = k.storyProp3D('camp-s3', 'campfire', { position: [0, 0, 1.35], stage: s });
  k.storyProp3D('lamp-s3', 'lamppost', { position: [-2.35, 0, -0.55], stage: s });
  k.storyProp3D('sign-s3', 'signpost', { position: [2.25, 0, -0.35], rotation: [0, -0.35, 0], stage: s });
  k.storyProp3D('crate-s3', 'crate', { position: [1.95, 0, 1.35], scale: 0.8, stage: s });

  k.frame3D(s, [wizard, knight, campfire], { preset: 'heroOrbit', fill: 0.50, t: Math.min(0.6, t * 0.2), dur: 3 });
  k.render(s);
}

function s4(t) {
  R.bg('#7dd3fc');
  const k = V.kit;
  const s = k.studio('city-stage', { cameraMode: 'perspective', fov: 38, env: 'warm' });
  const bg = k.stageBackdrop('city-bg', { preset: 'cityStreet', stage: s });
  if (bg.parent !== s.scene) s.scene.add(bg);

  const cop = k.blockyActor('cop-hero', {
    skinColor: '#fcd5b5', hair: 'none', outfit: 'guard', primaryColor: '#1e3a8a', face: 'angry',
    hat: 'policeHat', handItem: 'key', back: 'cape', stage: s,
  });
  cop.position.set(-1.15, 0, 0.9);
  cop.rotation.set(0, 0.35, 0);
  k.poseBlockyActor(cop, 'pointMock', t);

  const star = k.blockyActor('robux-star', {
    skinColor: '#fde2cc', hair: 'spiky', hairColor: '#0f172a', outfit: 'casual', primaryColor: '#10b981', face: 'smug',
    hat: 'sunglasses', handItem: 'moneyStack', leftHandItem: 'trophy', stage: s,
  });
  star.position.set(1.05, 0, 0.95);
  star.rotation.set(0, -0.35, 0);
  k.poseBlockyActor(star, 'celebrate', t);

  const chest = k.storyProp3D('chest-s4', 'treasureChest', { position: [0, 0, 1.35], stage: s });
  chest.userData.setOpen?.(0.85);
  k.storyProp3D('car-s4', 'policeCar', { position: [-2.1, 0, -2.4], rotation: [0, 0.45, 0], scale: 0.72, stage: s });
  k.storyProp3D('portal-s4', 'portalGate', { position: [2.1, 0, -2.6], scale: 0.75, stage: s });

  k.frame3D(s, [cop, star, chest], { preset: 'heroOrbit', fill: 0.50, t: Math.min(0.6, t * 0.2), dur: 3 });
  k.render(s);
}

function s5(t) {
  R.bg('#451a03');
  const k = V.kit;
  const s = k.studio('arena-stage', {
    cameraMode: 'perspective', fov: 38, env: 'warm',
    bloom: { strength: 0.28, radius: 0.28, threshold: 1.28 },
  });
  const bg = k.stageBackdrop('arena-bg', { preset: 'arenaBattle', stage: s });
  if (bg.parent !== s.scene) s.scene.add(bg);

  const cyber = k.blockyActor('cyber-hero', {
    skinColor: '#fcd5b5', hair: 'none', outfit: 'casual', primaryColor: '#0f172a', face: 'cold',
    hat: 'visorHelmet', handItem: 'energyBlade', back: 'jetpack', stage: s,
  });
  cyber.position.set(-1.15, 0, 0.9);
  cyber.rotation.set(0, 0.35, 0);
  k.poseBlockyActor(cyber, 'heroHover', t);

  const paladin = k.blockyActor('paladin-hero', {
    skinColor: '#fde2cc', hair: 'long', hairColor: '#eab308', outfit: 'goldArmor', face: 'happy',
    hat: 'halo', handItem: 'katana', leftHandItem: 'shield', stage: s,
  });
  paladin.position.set(1.10, 0, 0.95);
  paladin.rotation.set(0, -0.35, 0);
  k.poseBlockyActor(paladin, 'idle', t);

  k.storyProp3D('throne-s5', 'throne', { position: [0, 0, -1.8], scale: 0.9, stage: s });
  const lgate = k.storyProp3D('lgate-s5', 'laserGate', { position: [0, 0, -0.35], scale: 0.72, stage: s });
  lgate.userData.setActive?.(1);

  k.frame3D(s, [cyber, paladin], { preset: 'heroOrbit', fill: 0.50, t: Math.min(0.6, t * 0.2), dur: 3 });
  k.render(s);
}

function s6(t) {
  R.bg('#dbeafe');
  const k = V.kit;
  const s = k.studio('office-day-stage', { cameraMode: 'perspective', fov: 38, env: 'warm' });
  const bg = k.stageBackdrop('office-day-bg', { preset: 'officeDay', stage: s });
  if (bg.parent !== s.scene) s.scene.add(bg);

  // Explicit white #ffffff primaryColor tests anti-glare albedo clamp <= 0.76
  const lead = k.blockyActor('office-lead', {
    skinColor: '#fcd5b5', hair: 'bacon', hairColor: '#2a1d16',
    outfit: 'office', primaryColor: '#ffffff', secondaryColor: '#1e293b', face: 'happy',
    position: [-0.88, 0, 0.85], rotation: [0, 0.22, 0], stage: s,
  });
  k.poseBlockyActor(lead, 'idle', t);

  const shadow = k.blockyActor('office-shadow', {
    outfit: 'shadow', face: 'hollow', hair: 'spiky',
    position: [0.85, 0, 0.92], rotation: [0, -0.25, 0], stage: s,
  });
  k.poseBlockyActor(shadow, 'coverEars', t);

  const holo = k.holoPanel3D('office-holo', {
    title: 'QUY TẮC VĂN PHÒNG',
    lines: ['> Bóng làm ngược chủ nhân', '> Đang bịt tai run rẩy'],
    accent: '#f0b44a',
    progress: 1,
    stage: s,
  });
  holo.userData.placeBeside(lead, { side: 'above' });

  k.frame3D(s, [lead, shadow, holo], { preset: 'dollyReveal', fill: 0.50, t: Math.min(0.6, t * 0.2), dur: 3 });
  k.render(s);
}

function s7(t) {
  R.bg('#0b1526');
  const k = V.kit;
  const s = k.studio('office-rain-stage', {
    cameraMode: 'perspective', fov: 38, env: 'studio',
    bloom: { strength: 0.24, radius: 0.28, threshold: 1.32 },
  });
  const bg = k.stageBackdrop('office-rain-bg', { preset: 'officeRainNight', rain: true, stage: s });
  bg.userData.updateRain?.(t);
  if (bg.parent !== s.scene) s.scene.add(bg);

  const shadowEnd = k.blockyActor('office-shadow-end', {
    outfit: 'shadow', face: 'hollow', hair: 'bacon',
    position: [0, 0, 0.85], rotation: [0, 0.14, 0], stage: s,
  });
  k.poseBlockyActor(shadowEnd, 'bowApologize', t);

  k.frame3D(s, [shadowEnd], { preset: 'lowDramatic', fill: 0.48, t: Math.min(0.6, t * 0.2), dur: 3 });
  k.render(s);
}

function s8(t) {
  R.bg('#261a14');
  const k = V.kit;
  const s = k.studio('pack4-stage', {
    cameraMode: 'perspective', fov: 38, env: 'warm',
    bloom: { strength: 0.24, radius: 0.28, threshold: 1.32 },
  });
  const bg = k.stageBackdrop('pack4-bg', { preset: 'cafeInterior', stage: s });
  if (bg.parent !== s.scene) s.scene.add(bg);

  const student = k.blockyActor('pack4-student', {
    skinColor: '#fcd5b5', hair: 'bacon', hairColor: '#7c4a2d',
    outfit: 'casual', primaryColor: '#2563eb', face: 'happy',
    hat: 'beanie', leftHandItem: 'coffeeCup', back: 'schoolBag',
    position: [-0.92, 0, 0.90], rotation: [0, 0.30, 0], stage: s,
  });
  k.poseBlockyActor(student, 'idle', t);

  const medic = k.blockyActor('pack4-medic', {
    skinColor: '#fde2cc', hair: 'spiky', hairColor: '#1e293b',
    outfit: 'office', primaryColor: '#e2e8f0', face: 'smile',
    hat: 'doctorMirror', handItem: 'briefcase', back: 'guitar',
    position: [0.92, 0, 0.90], rotation: [0, -0.32, 0], stage: s,
  });
  medic.setHat('glasses');
  medic.setHat('doctorMirror');
  k.poseBlockyActor(medic, 'walk', t);

  const counter = k.storyProp3D('p4-counter', 'coffeeCounter', { position: [0, 0, -1.65], stage: s });
  const vend = k.storyProp3D('p4-vend', 'vendingMachine', { position: [-2.25, 0, -1.10], rotation: [0, 0.35, 0], stage: s });

  k.frame3D(s, [student, medic, counter, vend], { preset: 'isometricPan', fill: 0.52, t: Math.min(0.6, t * 0.2), dur: 3 });
  k.render(s);
}

const SCENES = [
  { dur: 3, draw: s1, render_plan: { engines: ['three'] } },
  { dur: 3, draw: s2, render_plan: { engines: ['three'] } },
  { dur: 3, draw: s3, render_plan: { engines: ['three'] } },
  { dur: 3, draw: s4, render_plan: { engines: ['three'] } },
  { dur: 3, draw: s5, render_plan: { engines: ['three'] } },
  { dur: 3, draw: s6, render_plan: { engines: ['three'] } },
  { dur: 3, draw: s7, render_plan: { engines: ['three'] } },
  { dur: 3, draw: s8, render_plan: { engines: ['three'] } },
];
function score(K) {}
`);

const srv = await startStaticServer(cfg);
const browser = await launchBrowser(cfg);
try {
  const rep = await validateProject(cfg, 'bacon-demo', { base: srv.base, browser, fast: true });
  assert.equal(rep.ok, true, `Expected clean 3D validation, got errors=${JSON.stringify(rep.errors)} warns=${JSON.stringify(rep.warns)}`);
  assert.equal(rep.errors.length, 0);
  assert.ok(rep.studio.scenes.every(sc => sc.actual.includes('kit:blocky3d')), 'Both scenes must record kit:blocky3d');
  pass('Blocky 3D Daylight + Rainy Twist 9:16 validates with 0 errors, 0 whiteouts, 0 dark crushes');

  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.goto(pageUrl(srv.base, 'bacon-demo', { w: 1080, h: 1920, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => window.__error || null), null);

  const fDay = await page.evaluate(() => window.__frame(35, true));
  const hasDayRig = await page.evaluate(() => Boolean(window.__p.studio.cache.get('kit:studio:day-stage')?.scene?.children?.some(c => c.userData?.rig)));
  assert.equal(hasDayRig, true, 'day-stage scene must contain mounted hero actors');

  const fTwist = await page.evaluate(() => window.__frame(135, true));
  const hasNightRig = await page.evaluate(() => Boolean(window.__p.studio.cache.get('kit:studio:night-stage')?.scene?.children?.some(c => c.userData?.rig)));
  assert.equal(hasNightRig, true, 'night-stage scene must contain mounted hero actors');

  const fPack = await page.evaluate(() => window.__frame(210, true));
  const hasParkRig = await page.evaluate(() => Boolean(window.__p.studio.cache.get('kit:studio:park-stage')?.scene?.children?.some(c => c.userData?.rig)));
  assert.equal(hasParkRig, true, 'park-stage scene must contain mounted hero actors');

  const fPack2 = await page.evaluate(() => window.__frame(300, true));
  const hasCityRig = await page.evaluate(() => Boolean(window.__p.studio.cache.get('kit:studio:city-stage')?.scene?.children?.some(c => c.userData?.rig)));
  assert.equal(hasCityRig, true, 'city-stage scene must contain mounted hero actors');

  const fPack3 = await page.evaluate(() => window.__frame(390, true));
  const hasArenaRig = await page.evaluate(() => Boolean(window.__p.studio.cache.get('kit:studio:arena-stage')?.scene?.children?.some(c => c.userData?.rig)));
  assert.equal(hasArenaRig, true, 'arena-stage scene must contain mounted hero actors');

  const fOfficeDay = await page.evaluate(() => window.__frame(480, true));
  const officeCheck = await page.evaluate(() => {
    const V = window.__p.studio;
    const k = V.kit;
    const st = V.cache.get('kit:studio:office-day-stage');
    const lead = st?.scene?.children?.find(c => c.userData?.rig && c.userData.rig.currentOutfit === 'office');
    const col = lead?.userData?.rig?.torsoMat?.color;
    const lum = col ? (0.299 * col.r + 0.587 * col.g + 0.114 * col.b) : 99;
    // Also probe interiorRoom vs classroom backdrop wall texture keys
    const interiorGrp = k.stageBackdrop('probe-interior', { preset: 'interiorRoom' });
    let sideWallFrontPlanes = 0;
    interiorGrp?.traverse?.(c => {
      if (c.isMesh && c.geometry?.type === 'PlaneGeometry' && Math.abs(c.position.x) > 6.5 && c.material?.side === V.THREE.FrontSide) sideWallFrontPlanes++;
    });
    const hasInteriorWallArt = V.textures.has('kit:pack:p2_wallart');
    const hadRegisterInInterior = V.textures.has('kit:pack:p2_register_screen');
    const hadBoardBeforeClassroom = V.textures.has('kit:pack:p2_blackboard');
    k.stageBackdrop('probe-classroom', { preset: 'classroom' });
    const hasClassroomBoard = V.textures.has('kit:pack:p2_blackboard');
    return {
      hasLead: !!lead,
      torsoLum: +lum.toFixed(4),
      hasInteriorWallArt,
      hadRegisterInInterior,
      sideWallFrontPlanes,
      hadBoardBeforeClassroom,
      hasClassroomBoard,
    };
  });
  assert.equal(officeCheck.hasLead, true, 'office-day-stage must mount office actor');
  assert.ok(officeCheck.torsoLum <= 0.76, `White shirt albedo must clamp <= 0.76, got ${officeCheck.torsoLum}`);
  assert.equal(officeCheck.hasInteriorWallArt, true, 'interiorRoom default must use p2_wallart instead of ABC 1+2');
  assert.equal(officeCheck.hadRegisterInInterior, false, 'interiorRoom default must NOT spawn retail cashRegister ($12.50)');
  assert.ok(officeCheck.sideWallFrontPlanes >= 2, `interiorRoom side walls must be FrontSide planes, got ${officeCheck.sideWallFrontPlanes}`);
  assert.equal(officeCheck.hadBoardBeforeClassroom, false, 'interiorRoom default must NOT trigger p2_blackboard');
  assert.equal(officeCheck.hasClassroomBoard, true, 'classroom preset must use p2_blackboard');
  pass('Anti-glare white shirt clamp and interiorRoom vs classroom wall art split verified');

  const fOfficeRain = await page.evaluate(() => window.__frame(570, true));
  const hasRainEndRig = await page.evaluate(() => Boolean(window.__p.studio.cache.get('kit:studio:office-rain-stage')?.scene?.children?.some(c => c.userData?.rig)));
  assert.equal(hasRainEndRig, true, 'office-rain-stage must contain mounted shadow actor');

  const fPack4 = await page.evaluate(() => window.__frame(660, true));
  const pack4Check = await page.evaluate(() => {
    const V = window.__p.studio;
    const k = V.kit;
    const st = V.cache.get('kit:studio:pack4-stage');
    const hasPack4Rig = Boolean(st?.scene?.children?.some(c => c.userData?.rig));
    const backdrops = ['rooftopNight', 'hospitalRoom', 'hauntedHallway', 'bedroomNight'].map(p => k.stageBackdrop('p4-probe-' + p, { preset: p })?.userData?.kind);
    const props = ['hospitalBed', 'atmMachine', 'busStop', 'tombstone'].map(p => k.storyProp3D('p4-prop-' + p, p, {})?.name);
    const glProbe = k.blockyActor('p4-glasses-probe', { hat: 'glasses', handItem: 'flashlight' });
    const poseProbe = k.blockyActor('p4-pose-probe', { handItem: 'phone' });
    poseProbe.position.set(0, 0, 0);
    poseProbe.rotation.set(0, 0, 0);
    k.poseBlockyActor(poseProbe, 'usePhone', 0.5, { seated: true });
    const armUsePhoneX = +poseProbe.userData.rig.rightArm.pv.rotation.x.toFixed(2);
    k.poseBlockyActor(poseProbe, 'sleep', 0.5);
    poseProbe.updateMatrixWorld(true);
    const sleepBox = new V.THREE.Box3().setFromObject(poseProbe);
    const bodySleepX = +poseProbe.userData.rig.body.rotation.x.toFixed(2);
    k.poseBlockyActor(poseProbe, 'sit', 0.5);
    const legSitX = +poseProbe.userData.rig.leftLeg.pv.rotation.x.toFixed(2);
    k.poseBlockyActor(poseProbe, 'tired', 0.5);
    const headTiredX = +poseProbe.userData.rig.headPivot.rotation.x.toFixed(2);
    const dayStageBloomProbe = k.studio('day-bloom-probe', { cameraMode: 'perspective', bloom: { strength: 0.3, threshold: 1.3 } });
    k.stageBackdrop('day-bloom-bg-probe', { preset: 'vibrantDay', stage: dayStageBloomProbe });
    return {
      hasPack4Rig,
      backdrops,
      props,
      hasGlassesProbe: !!glProbe?.userData?.rig,
      armUsePhoneX,
      bodySleepX,
      sleepMinZ: +sleepBox.min.z.toFixed(2),
      sleepMaxZ: +sleepBox.max.z.toFixed(2),
      legSitX,
      headTiredX,
      dayBloomDisabled: dayStageBloomProbe.renderOptions.bloom === false,
    };
  });
  assert.equal(pack4Check.hasPack4Rig, true, 'pack4-stage must contain mounted actors');
  assert.deepEqual(pack4Check.backdrops, ['rooftopNight', 'hospitalRoom', 'hauntedHallway', 'bedroomNight']);
  assert.deepEqual(pack4Check.props, ['hospitalBed', 'atmMachine', 'busStop', 'tombstone']);
  assert.equal(pack4Check.hasGlassesProbe, true);
  assert.ok(pack4Check.armUsePhoneX < -0.9, `usePhone must raise right arm, got ${pack4Check.armUsePhoneX}`);
  assert.ok(pack4Check.bodySleepX < -1.4, `sleep must lay body flat, got ${pack4Check.bodySleepX}`);
  assert.ok(pack4Check.sleepMinZ < -0.6 && pack4Check.sleepMaxZ > 0.6, `sleep must center body around actor origin, got z=[${pack4Check.sleepMinZ}, ${pack4Check.sleepMaxZ}]`);
  assert.ok(pack4Check.legSitX < -1.3, `sit must bend legs forward, got ${pack4Check.legSitX}`);
  assert.ok(pack4Check.headTiredX > 0.2, `tired must tilt head down, got ${pack4Check.headTiredX}`);
  assert.equal(pack4Check.dayBloomDisabled, true, 'vibrantDay must auto-disable inherited bloom when o.bloom omitted');
  pass('Pack 4 backdrops, bedroomNight, lifestyle poses (usePhone/sleep/sit/tired), vibrantDay bloom-off & accessories verified');

  const bufDay = Buffer.from(fDay, 'base64');
  const bufTwist = Buffer.from(fTwist, 'base64');
  const bufPack = Buffer.from(fPack, 'base64');
  const bufPack2 = Buffer.from(fPack2, 'base64');
  const bufPack3 = Buffer.from(fPack3, 'base64');
  const bufOfficeDay = Buffer.from(fOfficeDay, 'base64');
  const bufOfficeRain = Buffer.from(fOfficeRain, 'base64');
  const bufPack4 = Buffer.from(fPack4, 'base64');
  for (const [label, buf] of [['fDay', bufDay], ['fTwist', bufTwist], ['fPack', bufPack], ['fPack2', bufPack2], ['fPack3', bufPack3], ['fOfficeDay', bufOfficeDay], ['fOfficeRain', bufOfficeRain], ['fPack4', bufPack4]]) {
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    assert.equal(w, 1080, `${label} PNG width must be 1080, got ${w}`);
    assert.equal(h, 1920, `${label} PNG height must be 1920, got ${h}`);
  }

  const mem1 = await page.evaluate(() => ({ ...window.__p.studio.gl.info.memory }));
  await page.evaluate(() => window.__frame(15, true));
  await page.evaluate(() => window.__frame(675, true));
  const fDayBack = await page.evaluate(() => window.__frame(35, true));
  const mem2 = await page.evaluate(() => ({ ...window.__p.studio.gl.info.memory }));
  assert.equal(hash(fDay), hash(fDayBack), 'Blocky 3D must be deterministic across backward seeks');
  assert.deepEqual(mem2, mem1, `GPU memory must remain constant across seeks: ${JSON.stringify(mem1)} vs ${JSON.stringify(mem2)}`);
  pass('Blocky 3D scene seeks are byte-identical with zero GPU memory leaks');

  fs.writeFileSync(path.join(brainDir, 'blocky-3d-day-9x16.png'), bufDay);
  fs.writeFileSync(path.join(brainDir, 'blocky-3d-twist-9x16.png'), bufTwist);
  fs.writeFileSync(path.join(brainDir, 'blocky-3d-pack-9x16.png'), bufPack);
  fs.writeFileSync(path.join(brainDir, 'blocky-3d-pack2-9x16.png'), bufPack2);
  fs.writeFileSync(path.join(brainDir, 'blocky-3d-pack3-9x16.png'), bufPack3);
  fs.writeFileSync(path.join(brainDir, 'blocky-3d-office-day-9x16.png'), bufOfficeDay);
  fs.writeFileSync(path.join(brainDir, 'blocky-3d-office-rain-9x16.png'), bufOfficeRain);
  fs.writeFileSync(path.join(brainDir, 'blocky-3d-pack4-9x16.png'), bufPack4);
  await page.close();
  pass('Saved blocky-3d day/twist/pack/pack2/pack3/office-day/office-rain/pack4 9x16 PNGs');
} finally {
  await browser.close();
  await srv.close();
  fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}
console.log(`\n${n} kiểm thử Blocky 3D đạt.`);
