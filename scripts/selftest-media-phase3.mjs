#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { normalizeVisualAssetMetadata } from '../src/visual-asset-metadata.mjs';
import {
  detectVideoSceneTimestamps,
  extractMediaPreviewFrames,
  parseMediaVisionResult,
  updateProjectMediaMetadata,
  syncAssetToStoryboard,
} from '../src/media-vision.mjs';
import { planMediaShot } from '../src/media-shot-plan.mjs';
import { codegenPrompt } from '../src/prompts.mjs';

const tmpRoot = fs.mkdtempSync(path.join(ROOT, '.cache/selftest-phase3-'));
const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'projects'), host: '127.0.0.1', port: 0 });
const ffmpeg = cfg.ffmpeg || 'ffmpeg';

try {
  // 1. Scene-change keyframe detection on a 3-part video (Red 0-1s, Green 1-2s, Blue 2-3s)
  const projDir = path.join(cfg.projectsDir, 'phase3-probe');
  fs.mkdirSync(path.join(projDir, 'media'), { recursive: true });

  const multiSceneMp4 = path.join(projDir, 'media/transitions.mp4');
  const genVid = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=#0f172a:s=320x180:r=25:d=1',
    '-f', 'lavfi', '-i', 'color=c=#f8fafc:s=320x180:r=25:d=1',
    '-f', 'lavfi', '-i', 'color=c=#1e293b:s=320x180:r=25:d=1',
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]',
    '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', multiSceneMp4,
  ], { windowsHide: true });
  assert.equal(genVid.status, 0, 'ffmpeg failed to create 3-scene test video');

  const detected = detectVideoSceneTimestamps(multiSceneMp4, 3.0, { ffmpeg });
  assert.ok(detected.some(t => Math.abs(t - 1.0) <= 0.12), `Expected scene change near 1.0s, got ${JSON.stringify(detected)}`);
  assert.ok(detected.some(t => Math.abs(t - 2.0) <= 0.12), `Expected scene change near 2.0s, got ${JSON.stringify(detected)}`);

  const preview = extractMediaPreviewFrames(projDir, {
    id: 'vid-trans',
    kind: 'video',
    file: 'media/transitions.mp4',
    width: 320,
    height: 180,
    duration: 3.0,
  }, { ffmpeg });
  assert.equal(preview.mode, 'video-grid-3x2');
  assert.equal(preview.timestamps.length, 6);
  assert.ok(Array.isArray(preview.sceneChanges));
  for (let i = 1; i < preview.timestamps.length; i++) {
    assert.ok(preview.timestamps[i] > preview.timestamps[i - 1], `Timestamps must be strictly increasing: ${JSON.stringify(preview.timestamps)}`);
  }

  // Vision parser preserves anchor effect and zoom on images; strips anchors while preserving segments on videos
  const visionParsedImg = parseMediaVisionResult(JSON.stringify({
    summary: 'Demo chuyen tab',
    subject: 'Dashboard',
    role: 'screenshot',
    anchors: [
      { id: 'a-tab', kind: 'tab', label: 'Tab Analytics', effect: 'cursor-click', at: 1.08, zoom: 1.5, rect: { x: 0.2, y: 0.1, w: 0.2, h: 0.1 } },
    ],
  }), { kind: 'image' });
  assert.equal(visionParsedImg.anchors[0].effect, 'cursor-click');
  assert.equal(visionParsedImg.anchors[0].zoom, 1.5);

  const visionParsedVid = parseMediaVisionResult(JSON.stringify({
    summary: 'Demo chuyen tab video',
    subject: 'Dashboard',
    role: 'screen-recording',
    anchors: [
      { id: 'a-tab', kind: 'tab', label: 'Tab Analytics', effect: 'cursor-click', at: 1.08, zoom: 1.5, rect: { x: 0.2, y: 0.1, w: 0.2, h: 0.1 } },
    ],
    segments: [{ id: 's1', from: 0, to: 1.5, label: 'Mở Tab Analytics' }],
  }), { kind: 'video', duration: 3.0 });
  assert.equal(visionParsedVid.anchors.length, 0, 'Video Vision result must strip anchors');
  assert.equal(visionParsedVid.segments.length, 1);
  assert.equal(visionParsedVid.segments[0].from, 0);
  assert.equal(visionParsedVid.segments[0].to, 1.5);

  // 2. Before / After compareWith metadata, updateProjectMediaMetadata, planMediaShot & codegenPrompt
  const metaRes = normalizeVisualAssetMetadata({
    id: 'img-before',
    kind: 'image',
    file: 'media/before.png',
    role: 'screenshot',
    preferredTreatment: 'comparison',
    compareWith: { assetId: 'img-after', labelBefore: 'Ban cu', labelAfter: 'Ban moi' },
  });
  assert.equal(metaRes.warnings.length, 0);
  assert.equal(metaRes.metadata.preferredTreatment, 'comparison');
  assert.deepEqual(metaRes.metadata.compareWith, { assetId: 'img-after', labelBefore: 'Ban cu', labelAfter: 'Ban moi' });

  const uiPng = path.join(projDir, 'media/ui.png');
  const uiAfterPng = path.join(projDir, 'media/ui-after.png');
  assert.equal(spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=#f8fafc:s=640x360:d=0.1', '-frames:v', '1', uiPng], { windowsHide: true }).status, 0);
  assert.equal(spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=#38bdf8:s=640x360:d=0.1', '-frames:v', '1', uiAfterPng], { windowsHide: true }).status, 0);

  fs.writeFileSync(path.join(projDir, 'visual-assets.json'), JSON.stringify({
    assets: [
      { id: 'ui-before', kind: 'image', file: 'media/ui.png', width: 640, height: 360, role: 'screenshot' },
      { id: 'ui-after', kind: 'image', file: 'media/ui-after.png', width: 640, height: 360, role: 'screenshot' },
    ],
  }, null, 2));
  fs.writeFileSync(path.join(projDir, 'storyboard.json'), JSON.stringify({
    scenes: [{
      id: 's1',
      name: 'Compare UI',
      dur: 4.5,
      lines: [{ x: 'So sanh giao dien truoc va sau.' }],
      render_plan: { engines: ['canvas2d', 'image'], representation: { kind: 'image', assetId: 'ui-before', mediaShot: { assetId: 'ui-before' } } },
    }],
  }, null, 2));

  const updated = updateProjectMediaMetadata(projDir, 'ui-before', {
    preferredTreatment: 'comparison',
    compareWith: { assetId: 'ui-after', labelBefore: 'Truoc', labelAfter: 'Sau' },
  });
  assert.equal(updated.compareWith.assetId, 'ui-after');
  const synced = syncAssetToStoryboard(projDir, updated, { aspect: 16 / 9 });
  assert.equal(synced.syncedScenes, 1);

  const sbAfter = JSON.parse(fs.readFileSync(path.join(projDir, 'storyboard.json'), 'utf8'));
  const plannedShot = sbAfter.scenes[0].render_plan.representation.mediaShot;
  assert.equal(plannedShot.treatment, 'comparison');
  assert.equal(plannedShot.compareWith.assetId, 'ui-after');

  const prompt = codegenPrompt({
    sb: sbAfter,
    tl: { scenes: [{ start: 0, dur: 4.5 }], vo: [{ t: 0.2, d: 2.5, x: 'So sanh giao dien truoc va sau.' }], duration: 4.5, fps: 30 },
    header: '',
    format: 'youtube',
  });
  assert.ok(prompt.includes('V.kit.compareMedia'), 'Prompt must instruct codegen to call V.kit.compareMedia when compareWith is set');
  assert.ok(prompt.includes('"ui-after"'), 'Prompt must reference comparison peer assetId');

  // 3. Real Chromium browser check: subtitle-band avoidance & Phase 3 media visual diagnostics
  const projCode = `const PROJECT={title:'Phase 3 Probe',font:'Be Vietnam Pro',dur:3,fps:25,captions:{y:0.9},motion:{version:3},renderPlans:[{engines:['image']}]};
const SS=[0],VO=[{t:0.1,d:2.6,x:'Phu de nam o day khung hinh'}];
function setup(V){
  V.image('before','media/ui.png');
  V.image('after','media/ui-after.png');
}
function s1(t){
  bg('#0b1020');
  V.kit.drawMedia('before',{kind:'image',role:'screenshot',x:40,y:24,w:560,h:310,fit:'contain',t});
}
const SCENES=[{dur:3,draw:s1}];
function score(K){}`;
  fs.writeFileSync(path.join(projDir, 'project.js'), projCode);

  const staticSrv = await startStaticServer(cfg);
  const browser = await launchBrowser(cfg);
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.goto(pageUrl(staticSrv.base, 'phase3-probe', { w: 640, h: 360 }, cfg));
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => window.__error || null), null);

    const diagRes = await page.evaluate(() => {
      const p = window.__p;
      const V = p.studio;
      const R = V.R;
      const c = p.canvas.getContext('2d');
      R.ctx = c; R.W = 640; R.H = 360; R.S = 360; R.U = 3.6;

      // 3a. Auto-avoid subtitle band when focus is near bottom (y=0.68..0.84) and callout.side is not forced
      V.beginFrame();
      const autoSafe = V.kit.drawMedia('before', {
        kind: 'image', role: 'screenshot', x: 40, y: 20, w: 560, h: 320,
        fit: 'contain', progress: 1,
        focus: { rect: { x: 0.35, y: 0.68, w: 0.3, h: 0.16 }, label: 'Near Bottom CTA', progress: 1 },
      });
      const autoCollisions = (V.frameVisualDiagnostics || []).filter(d => d.code === 'media-caption-collision');

      // 3b. Forced bottom callout into subtitle band triggers media-caption-collision
      V.beginFrame();
      V.kit.drawMedia('before', {
        kind: 'image', role: 'screenshot', x: 40, y: 20, w: 560, h: 325,
        fit: 'contain', progress: 1,
        focus: { rect: { x: 0.35, y: 0.72, w: 0.3, h: 0.12 }, progress: 1 },
        callout: { text: 'Forced into subtitle zone', side: 'bottom' },
      });
      const forcedCollisions = (V.frameVisualDiagnostics || []).filter(d => d.code === 'media-caption-collision');

      // 3c. Tiny UI screenshot (<25% of frame area) triggers media-hero-too-small
      V.beginFrame();
      V.kit.drawMedia('before', {
        kind: 'image', role: 'screenshot', x: 40, y: 40, w: 150, h: 85,
        fit: 'contain', progress: 1,
      });
      const tinyHeroDiags = (V.frameVisualDiagnostics || []).filter(d => d.code === 'media-hero-too-small');

      // 3d. compareMedia does NOT trigger false-positive media-hero-too-small
      V.beginFrame();
      const cmpOut = V.kit.compareMedia('before', 'after', {
        x: 40, y: 30, w: 560, h: 280, progress: 0.5, labelBefore: 'Truoc', labelAfter: 'Sau',
      });
      const compareHeroDiags = (V.frameVisualDiagnostics || []).filter(d => d.code === 'media-hero-too-small');

      return {
        autoCalloutY: autoSafe.calloutRect?.y,
        autoCollisions: autoCollisions.length,
        forcedCollisions: forcedCollisions.length,
        tinyHeroDiags: tinyHeroDiags.length,
        compareHeroDiags: compareHeroDiags.length,
        wipeX: cmpOut.wipeX,
      };
    });

    assert.equal(diagRes.autoCollisions, 0, 'Auto callout placement must avoid bottom subtitle band when top/sides are open');
    assert.ok(diagRes.autoCalloutY < 360 * 0.72, `Expected auto callout placed above focusRect, got y=${diagRes.autoCalloutY}`);
    assert.equal(diagRes.forcedCollisions, 1, 'Forced bottom callout inside subtitle band must emit media-caption-collision diagnostic');
    assert.equal(diagRes.tinyHeroDiags, 1, 'Tiny screenshot (<25% frame area) must emit media-hero-too-small diagnostic');
    assert.equal(diagRes.compareHeroDiags, 0, 'compareMedia must not emit false-positive media-hero-too-small');
    assert.ok(diagRes.wipeX > 200 && diagRes.wipeX < 440, `Expected valid compareMedia wipeX, got ${diagRes.wipeX}`);
  } finally {
    await browser.close().catch(() => {});
    await staticSrv.close?.().catch(() => {});
  }

  console.log('selftest-media-phase3: PASS (ffmpeg scene-change keyframes + Vision anchor timing + compareWith Before/After pipeline + subtitle-band avoidance & media layout diagnostics)');
} finally {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
}
