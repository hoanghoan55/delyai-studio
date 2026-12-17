import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';

const hash = s => crypto.createHash('sha256').update(s).digest('hex');
let passed = 0;
const pass = msg => { passed++; console.log('✔ ' + msg); };

const saveIdx = process.argv.indexOf('--save-preview');
const saveDir = saveIdx >= 0 ? process.argv[saveIdx + 1] : null;
if (saveDir) fs.mkdirSync(saveDir, { recursive: true });

const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cartoon-kit-')) });
const dir = path.join(cfg.projectsDir, 'cartoon-probe');
fs.mkdirSync(dir);

const projectSource = `
const PROJECT = {
  title: 'Cartoon SVG Kit Probe',
  font: 'Be Vietnam Pro',
  dur: 6,
  fps: 30,
  bpm: 112,
  captions: false,
  palette: { paper: '#FFF7ED', ink: '#182230', accent1: '#2563EB', accent2: '#F59E0B' },
  motion: { hud: 'none', captions: false }
};
const SS = [0, 3];
const VO = [
  { t: 0.4, d: 1.5, x: 'Xin chào! Hôm nay chúng ta cùng khám phá hoạt hình SVG đa khớp!', s: 0 },
  { t: 3.3, d: 1.8, x: 'Nhân vật có thể chớp mắt, nhép miệng theo giọng đọc và bật hiệu ứng truyện tranh!', s: 1 },
];

function setup(V) {
  // 1. Built-in articulated mascots
  V.kit.cartoonMascot('hero-bot', { variant: 'bot' });
  V.kit.cartoonMascot('hero-bird', { variant: 'bird', colors: { primary: '#10B981', secondary: '#F59E0B' } });
  V.kit.cartoonMascot('hero-creator', { variant: 'creator', colors: { primary: '#7C3AED', secondary: '#F43F5E' } });
  V.kit.cartoonMascot('hero-spark', { variant: 'spark', colors: { primary: '#0EA5E9', secondary: '#FACC15' } });

  // 2. Custom hierarchical SVG rig (parent-child chain + multi-state)
  V.kit.svgRig('rocket', {
    viewBox: [0, 0, 200, 200],
    parts: {
      flame: {
        parent: 'hull',
        pivot: [100, 155],
        z: 1,
        states: {
          idle: '<path d="M84 150 Q100 185 116 150 Z" fill="#F97316" stroke="#182230" stroke-width="5"/>',
          boost: '<path d="M78 150 Q100 200 122 150 Z" fill="#FACC15" stroke="#182230" stroke-width="5"/>',
        },
      },
      hull: {
        pivot: [100, 100],
        z: 2,
        svg: '<path d="M100 20 C130 50 135 110 126 152 L74 152 C65 110 70 50 100 20 Z" fill="#FFFFFF" stroke="#182230" stroke-width="6"/><circle cx="100" cy="84" r="18" fill="#38BDF8" stroke="#182230" stroke-width="5"/>',
      },
    },
  });
}

function s1(t) {
  const k = V.kit;
  k.cartoonStage({ x: 0, y: 0, w: W, h: H, style: 'warm', t, groundY: 0.80, clouds: 3 });
  k.comicBurst({ kind: 'speedlines', x: 0, y: 0, w: W, h: H, p: Math.min(1, t / 0.5), t, alpha: 0.12 });

  const enterP = Math.min(1, t / 0.55);
  k.drawSvgRig('hero-bot', {
    x: W * 0.08, y: H * 0.24, w: W * 0.36, h: H * 0.58,
    t, absT: R.now,
    lipSync: true,
    blink: { interval: 2.0, duration: 0.25, phase: 0.35 },
    breath: true,
    shadow: true,
    boil: true,
    enter: { p: enterP, from: 'bottom' },
    pose: {
      head: { deg: Math.sin(t * 3.2) * 7 },
      rightArm: { deg: -24 + Math.sin(t * 7.5) * 22 },
      leftArm: { deg: Math.cos(t * 4) * 10 },
    },
  });

  k.drawSvgRig('hero-bird', {
    x: W * 0.58, y: H * 0.30, w: W * 0.32, h: H * 0.52,
    t, absT: R.now,
    lipSync: false,
    blink: true,
    breath: true,
    shadow: true,
    enter: { p: Math.min(1, Math.max(0, (t - 0.15) / 0.5)), from: 'pop' },
    pose: {
      leftWing: { deg: -15 + Math.sin(t * 8) * 18 },
      rightWing: { deg: 15 - Math.sin(t * 8) * 18 },
    },
  });

  k.speechBubble({
    x: W * 0.38, y: H * 0.12, w: W * 0.34, h: H * 0.20,
    text: 'Hoạt hình SVG siêu mượt!',
    style: 'speech',
    tail: 'bottom-left',
    p: Math.min(1, Math.max(0, (t - 0.2) / 0.4)),
    t,
    boil: true,
  });

  k.comicBurst({
    kind: 'lightbulb',
    x: W * 0.26, y: H * 0.16,
    size: H * 0.13,
    p: Math.min(1, Math.max(0, (t - 0.3) / 0.35)),
    t,
  });

  k.comicBurst({
    kind: 'starburst',
    x: W * 0.84, y: H * 0.22,
    size: H * 0.14,
    text: 'WOW!',
    color: '#FACC15',
    p: Math.min(1, Math.max(0, (t - 0.4) / 0.35)),
    t,
  });

  k.boilPath({
    points: [[W * 0.42, H * 0.72], [W * 0.48, H * 0.66], [W * 0.54, H * 0.72], [W * 0.60, H * 0.66]],
    stroke: '#2563EB',
    strokeWidth: 5,
    progress: Math.min(1, t / 1.2),
    t,
  });
}

function s2(t) {
  const k = V.kit;
  k.cartoonStage({ x: 0, y: 0, w: W, h: H, style: 'comic', t, groundY: 0.82, halftone: true });

  k.drawSvgRig('hero-creator', {
    x: W * 0.07, y: H * 0.24, w: W * 0.32, h: H * 0.58,
    t, absT: R.now,
    lipSync: true,
    blink: true,
    breath: true,
    shadow: true,
    pose: {
      head: { deg: Math.sin(t * 2.5) * 6 },
      rightArm: { deg: -20 + Math.sin(t * 6) * 16 },
    },
  });

  k.drawSvgRig('hero-spark', {
    x: W * 0.40, y: H * 0.34, w: W * 0.26, h: H * 0.46,
    t, absT: R.now,
    blink: true,
    breath: 0.035,
    shadow: true,
    pose: {
      eyes: { state: 'happy' },
      mouth: { state: 'happy' },
      rightArm: { deg: -30 + Math.sin(t * 9) * 20 },
    },
  });

  k.drawSvgRig('rocket', {
    x: W * 0.72, y: H * 0.22, w: W * 0.22, h: H * 0.42,
    t,
    boil: true,
    pose: {
      hull: { deg: -14 + Math.sin(t * 5) * 5, y: -Math.sin(t * 4) * 12 },
      flame: { state: t > 0.8 ? 'boost' : 'idle', sy: 0.9 + Math.sin(t * 24) * 0.2 },
    },
  });

  k.speechBubble({
    x: W * 0.35, y: H * 0.10, w: W * 0.36, h: H * 0.18,
    text: 'Nhép miệng theo giọng đọc!',
    style: 'thought',
    tail: 'bottom-left',
    p: Math.min(1, t / 0.35),
    t,
  });

  k.comicBurst({ kind: 'sparkle', x: W * 0.68, y: H * 0.26, size: H * 0.11, p: 1, t });
  k.comicBurst({ kind: 'exclamation', x: W * 0.12, y: H * 0.18, size: H * 0.11, p: 1, t, color: '#EF4444' });
}

const SCENES = [{ dur: 3, draw: s1 }, { dur: 3, draw: s2 }];
function score(K) {}
`;

fs.writeFileSync(path.join(dir, 'project.js'), projectSource);

const srv = await startStaticServer(cfg);
let browser;
try {
  browser = await launchBrowser(cfg);
  const page = await browser.newPage();
  await page.goto(pageUrl(srv.base, 'cartoon-probe', { w: 960, h: 540, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error);
  const err = await page.evaluate(() => window.__error || null);
  assert.equal(err, null, 'Page boot error: ' + err);
  pass('Cartoon SVG kit boots & decodes all articulated SVG rigs cleanly');

  // Render key frames across both scenes
  const fTalk = await page.evaluate(() => window.__frame(30, true));   // t = 1.0s (inside VO[0] speaking)
  const fSilent = await page.evaluate(() => window.__frame(75, true)); // t = 2.5s (silence after VO[0])
  const fScene2 = await page.evaluate(() => window.__frame(130, true)); // t = 4.33s (scene 2: creator + spark + custom rocket)
  assert.ok(fTalk.length > 5000 && fSilent.length > 5000 && fScene2.length > 5000);
  assert.notEqual(hash(fTalk), hash(fSilent));
  assert.notEqual(hash(fTalk), hash(fScene2));
  pass('All 4 mascot variants, custom hierarchical SVG rig, speechBubble, comicBurst & cartoonStage render rich pixels');

  if (saveDir) {
    fs.writeFileSync(path.join(saveDir, 'cartoon-scene1-talk.png'), Buffer.from(fTalk, 'base64'));
    fs.writeFileSync(path.join(saveDir, 'cartoon-scene2-ensemble.png'), Buffer.from(fScene2, 'base64'));
  }

  // Verify backward-seek determinism
  for (const fi of [150, 12, 88, 175, 30]) {
    await page.evaluate(f => window.__frame(f, true), fi);
  }
  const fTalkAgain = await page.evaluate(() => window.__frame(30, true));
  assert.equal(hash(fTalk), hash(fTalkAgain), 'Backward seek must reproduce byte-identical pixels');
  pass('Backward seek determinism verified (identical SHA-256 pixel hash)');

  // Verify isolated VO Lip-Sync & Auto-Blink pixel changes on identical base pose
  const dynamicChecks = await page.evaluate(() => {
    const V = window.__p.studio;
    const R = V.R;
    const snap = opts => {
      R.bg('#FFFFFF');
      V.kit.drawSvgRig('hero-bot', { x: 200, y: 50, w: 400, h: 400, t: 0, ...opts });
      return window.__p.canvas.toDataURL().slice(22);
    };
    const silentImg = snap({ absT: 2.5, lipSync: true }); // outside VO -> idle mouth
    const speakingImg = snap({ absT: 0.62, lipSync: true }); // inside VO[0] -> open/wide mouth
    const eyesOpen = snap({ t: 0.2, blink: { interval: 2.0, duration: 0.2, phase: 0 } });
    const eyesBlink = snap({ t: 1.9, blink: { interval: 2.0, duration: 0.2, phase: 0 } });
    const headStraight = snap({ pose: { head: { deg: 0 } } });
    const headTilted = snap({ pose: { head: { deg: 22 } } });
    const usedSvg = V.frameUsage.has('svg') && V.usage.svg > 0;
    return {
      lipDiff: silentImg !== speakingImg,
      blinkDiff: eyesOpen !== eyesBlink,
      poseDiff: headStraight !== headTilted,
      usedSvg,
    };
  });
  assert.deepEqual(dynamicChecks, { lipDiff: true, blinkDiff: true, poseDiff: true, usedSvg: true });
  pass('VO lip-sync, deterministic eye blink, hierarchical head rotation and V.used("svg") verified on real pixels');

  // Verify error handling (cycle detection, unknown parent, unregistered rig)
  const errorChecks = await page.evaluate(() => {
    const k = window.__p.studio.kit;
    const errs = [];
    for (const fn of [
      () => k.svgRig('bad-cycle', { parts: { a: { svg: '<circle r="5"/>', parent: 'b' }, b: { svg: '<circle r="5"/>', parent: 'a' } } }),
      () => k.svgRig('bad-parent', { parts: { a: { svg: '<circle r="5"/>', parent: 'missing' } } }),
      () => k.drawSvgRig('not-registered', { x: 0, y: 0, w: 100, h: 100 }),
    ]) {
      try { fn(); } catch (e) { errs.push(e.message); }
    }
    return errs;
  });
  assert.equal(errorChecks.length, 3);
  pass('Cycle detection, missing parent & unregistered rig errors fail fast');

  // Verify V.dispose cleans up cache cleanly
  const cacheAfterDispose = await page.evaluate(() => {
    const V = window.__p.studio;
    V.dispose();
    return V.cache.size;
  });
  assert.equal(cacheAfterDispose, 0);
  pass('V.dispose() clears rig cache with zero leaks');

  await page.close();
} finally {
  if (browser) await browser.close();
  srv.close();
}

console.log(`\n${passed} kiểm thử Cartoon SVG Rig & Comic FX đạt.`);
