#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, loadConfig } from '../src/config.mjs';
import { startServer } from '../src/server.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { normalizeVisualAssetMetadata } from '../src/visual-asset-metadata.mjs';
import { chooseMediaInteraction } from '../src/media-shot-plan.mjs';
import { enrichProjectAssets, syncAssetToStoryboard } from '../src/media-vision.mjs';

const tmpRoot = fs.mkdtempSync(path.join(ROOT, '.cache/selftest-phase1-'));
const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'projects'), host: '127.0.0.1', port: 0 });
const ffmpeg = cfg.ffmpeg || 'ffmpeg';

try {
  // 1. Metadata anchor extension validation
  const validMeta = normalizeVisualAssetMetadata({
    id: 'img-meta',
    kind: 'image',
    file: 'media/shot.png',
    role: 'screenshot',
    anchors: [
      { id: 'pin-1', kind: 'cta', label: 'Export Button', rect: { x: 0.2, y: 0.3, w: 0.25, h: 0.12 }, effect: 'cursor-click', at: 1.75, zoom: 1.65 },
      { id: 'pin-2', kind: 'panel', label: 'Chart', rect: { x: 0.1, y: 0.5, w: 0.6, h: 0.35 }, effect: 'auto', from: 2.0, to: 4.5 },
    ],
  });
  assert.equal(validMeta.warnings.length, 0);
  assert.equal(validMeta.metadata.anchors[0].effect, 'cursor-click');
  assert.equal(validMeta.metadata.anchors[0].at, 1.75);
  assert.equal(validMeta.metadata.anchors[0].zoom, 1.65);
  assert.equal(validMeta.metadata.anchors[1].effect, undefined, "'auto' must omit explicit effect");
  assert.equal(validMeta.metadata.anchors[1].from, 2);
  assert.equal(validMeta.metadata.anchors[1].to, 4.5);

  const badMeta = normalizeVisualAssetMetadata({
    id: 'img-bad',
    kind: 'image',
    file: 'media/shot.png',
    anchors: [
      { id: 'bad-fx', kind: 'panel', label: 'Bad', rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, effect: 'invalid-fx', zoom: 4.5 },
    ],
  });
  assert.ok(badMeta.warnings.some(w => w.includes('anchors')));

  // 2. chooseMediaInteraction honors explicit effect, zoom, and focalRect priority
  const picked = chooseMediaInteraction({ contentType: 'product walkthrough' }, {
    asset: {
      id: 'screen-1',
      kind: 'image',
      role: 'screenshot',
      focalRect: { x: 0.6, y: 0.65, w: 0.22, h: 0.12 },
      anchors: [
        { id: 'auto-1', kind: 'panel', label: 'Sidebar menu', rect: { x: 0.05, y: 0.1, w: 0.2, h: 0.5 } },
        { id: 'pin-chosen', kind: 'region', label: 'Nut bam chot don', rect: { x: 0.6, y: 0.65, w: 0.22, h: 0.12 }, effect: 'cursor-click', zoom: 1.85, at: 2.35 },
      ],
    },
  });
  assert.equal(picked.anchor.id, 'pin-chosen');
  assert.equal(picked.mode, 'cursor-click');
  assert.equal(picked.zoom, 1.85);
  assert.equal(picked.at, 2.35);

  // 3. syncAssetToStoryboard & concurrent enrichProjectAssets deduplication
  const unitDir = path.join(tmpRoot, 'unit-proj');
  fs.mkdirSync(path.join(unitDir, 'media'), { recursive: true });
  const unitPng = path.join(unitDir, 'media/ui.png');
  const genPng = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:duration=0.1', '-frames:v', '1', unitPng,
  ], { windowsHide: true });
  assert.equal(genPng.status, 0);

  fs.writeFileSync(path.join(unitDir, 'visual-assets.json'), JSON.stringify({
    assets: [{ id: 'ui-1', kind: 'image', file: 'media/ui.png', width: 640, height: 360, role: 'screenshot', tags: ['uploaded'] }],
  }, null, 2));
  fs.writeFileSync(path.join(unitDir, 'storyboard.json'), JSON.stringify({
    scenes: [
      { id: 's1', name: 'Intro', dur: 3, render_plan: { engines: ['canvas2d'] } },
      { id: 's2', name: 'Demo', dur: 4.5, render_plan: { engines: ['canvas2d', 'image'], representation: { kind: 'image', assetId: 'ui-1', mediaShot: { assetId: 'ui-1', fit: 'contain' } } } },
    ],
  }, null, 2));
  fs.writeFileSync(path.join(unitDir, 'timeline.json'), JSON.stringify({ duration: 7.5, scenes: [{ start: 0, dur: 3 }, { start: 3, dur: 4.5 }] }));

  const syncRes = syncAssetToStoryboard(unitDir, {
    id: 'ui-1',
    kind: 'image',
    file: 'media/ui.png',
    width: 640,
    height: 360,
    role: 'screenshot',
    preferredTreatment: 'device-browser',
    anchors: [{ id: 'pin-9', kind: 'cta', label: 'Tao video', rect: { x: 0.4, y: 0.4, w: 0.2, h: 0.1 }, effect: 'camera-zoom', zoom: 1.7 }],
    focalRect: { x: 0.4, y: 0.4, w: 0.2, h: 0.1 },
    focalPoint: { x: 0.5, y: 0.45 },
  }, { aspect: 16 / 9 });
  assert.deepEqual(syncRes.usedInScenes, [2]);
  assert.equal(syncRes.syncedScenes, 1);
  const syncedSb = JSON.parse(fs.readFileSync(path.join(unitDir, 'storyboard.json'), 'utf8'));
  assert.equal(syncedSb.scenes[1].render_plan.representation.mediaShot.frameStyle, 'device-browser');
  assert.equal(syncedSb.scenes[1].render_plan.representation.mediaShot.interaction.mode, 'camera-zoom');

  let visionCalls = 0;
  const slowVision = async () => {
    visionCalls++;
    await new Promise(r => setTimeout(r, 80));
    return { text: JSON.stringify({ summary: 'UI chuan xac', subject: 'UI', role: 'screenshot', anchors: [], tags: ['ui'] }) };
  };
  const [en1, en2] = await Promise.all([
    enrichProjectAssets({ router: { url: 'http://localhost', key: 'k', model: 'm' } }, unitDir, ['ui-1'], { chatFn: slowVision, ffmpeg }),
    enrichProjectAssets({ router: { url: 'http://localhost', key: 'k', model: 'm' } }, unitDir, ['ui-1'], { chatFn: slowVision, ffmpeg }),
  ]);
  assert.equal(visionCalls, 1, 'Concurrent enrichProjectAssets must dedupe duplicate Vision LLM calls');
  assert.equal(en1.analyzed.length, 1);
  assert.equal(en2.analyzed.length, 1);

  // 4. Generate a real 2s 440Hz tone MP4 and 2s silent MP4 for server + Chromium runtime checks
  const toneMp4 = path.join(tmpRoot, 'tone.mp4');
  const genMp4 = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', toneMp4,
  ], { windowsHide: true });
  assert.equal(genMp4.status, 0);

  const silentMp4 = path.join(tmpRoot, 'silent.mp4');
  const genSilent = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=#0f172a:s=320x180:r=25:d=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', silentMp4,
  ], { windowsHide: true });
  assert.equal(genSilent.status, 0);

  // 5. Server HTTP tests: CORS headers, deferred upload flow, PATCH sync
  const srv = await startServer(cfg);
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;
  try {
    const optRes = await fetch(`${baseUrl}/api/projects/probe/media/raw`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3134',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type, Authorization, X-File-Name, X-Mime-Type',
      },
    });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-origin'), 'http://localhost:3134');
    const allowHdrs = String(optRes.headers.get('access-control-allow-headers') || '').toLowerCase();
    assert.ok(allowHdrs.includes('x-file-name') && allowHdrs.includes('x-mime-type'), `Missing X-File-Name/X-Mime-Type in ${allowHdrs}`);

    // Deferred creation + raw upload + initialGeneration chat launch
    const deferRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Dung video voi clip lon', duration: 30, deferRun: true }),
    });
    assert.equal(deferRes.status, 201);
    const deferJson = await deferRes.json();
    assert.equal(deferJson.deferred, true);
    assert.ok(deferJson.id);

    const rawBytes = fs.readFileSync(toneMp4);
    const upRes = await fetch(`${baseUrl}/api/projects/${deferJson.id}/media/raw`, {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-file-name': encodeURIComponent('demo-lon.mp4'),
        'x-mime-type': 'video/mp4',
        'x-media-width': '640',
        'x-media-height': '360',
        'x-media-duration': '2',
      },
      body: rawBytes,
    });
    assert.equal(upRes.status, 201);
    const upJson = await upRes.json();
    assert.equal(upJson.added.length, 1);
    const uploadedAssetId = upJson.added[0].id;

    // Seed storyboard referencing uploadedAssetId to verify PATCH sync cleanly
    const projDir = path.join(cfg.projectsDir, deferJson.id);
    fs.writeFileSync(path.join(projDir, 'storyboard.json'), JSON.stringify({
      scenes: [{ id: 's1', name: 'Demo Clip', dur: 3, lines: [], render_plan: { engines: ['video'], representation: { kind: 'video', assetId: uploadedAssetId, mediaShot: { assetId: uploadedAssetId } } } }],
    }, null, 2));

    const patchRes = await fetch(`${baseUrl}/api/projects/${deferJson.id}/media/${encodeURIComponent(uploadedAssetId)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        role: 'screen-recording',
        preferredTreatment: 'device-browser',
        clipRange: { in: 0.2, out: 1.8, rate: 1, preserveAudio: true, audioDb: -3 },
        anchors: [{ id: 'pin-x', kind: 'cta', label: 'Export', rect: { x: 0.3, y: 0.3, w: 0.2, h: 0.1 }, effect: 'cursor-click', at: 0.9 }],
        focalRect: { x: 0.3, y: 0.3, w: 0.2, h: 0.1 },
      }),
    });
    assert.equal(patchRes.status, 200);
    const patchJson = await patchRes.json();
    assert.deepEqual(patchJson.usedInScenes, [1]);
    assert.equal(patchJson.syncedScenes, 1);

    // Clean storyboard before chat call without live router so chat route records cleanly
    fs.unlinkSync(path.join(projDir, 'storyboard.json'));

    // Send initial chat with attachmentAssetIds
    const startChatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: deferJson.id,
        message: 'Dung video voi clip lon',
        attachmentAssetIds: [uploadedAssetId],
        initialGeneration: true,
      }),
    });
    assert.equal(startChatRes.status, 202);
    await fetch(`${baseUrl}/api/projects/${deferJson.id}/cancel`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const projMeta = JSON.parse(fs.readFileSync(path.join(projDir, 'meta.json'), 'utf8'));
    assert.equal(projMeta.chat[0].attachments?.[0]?.id, uploadedAssetId);
  } finally {
    srv.closeAllConnections?.();
    srv.close();
  }

  // 6. Real Chromium browser test: /media-audio/ WAV extraction, sourceTime clamp, missingMedia, and WebAudio clip mixing
  const rtDir = path.join(cfg.projectsDir, 'runtime-probe');
  fs.mkdirSync(path.join(rtDir, 'media'), { recursive: true });
  fs.copyFileSync(toneMp4, path.join(rtDir, 'media/tone.mp4'));
  fs.copyFileSync(silentMp4, path.join(rtDir, 'media/silent.mp4'));
  const projCode = `const PROJECT={title:'Phase 1 Audio Clamp Probe',font:'Be Vietnam Pro',dur:1.6,fps:30,captions:false,motion:{version:3},renderPlans:[{engines:['video']}]};
const SS=[0],VO=[];
function setup(V){
  V.video('clip','media/tone.mp4');
}
function s1(t){
  bg('#0b1020');
  V.kit.drawMedia('clip',{kind:'video',role:'screen-recording',x:W*0.05,y:H*0.1,w:W*0.9,h:H*0.8,t,in:0.2,out:2.08,rate:1,preserveAudio:true,audioDb:0,fit:'contain'});
}
const SCENES=[{dur:1.6,draw:s1}];
function score(K){}`;
  fs.writeFileSync(path.join(rtDir, 'project.js'), projCode);

  const staticSrv = await startStaticServer(cfg);
  const browser = await launchBrowser(cfg);
  try {
    // 6.0 Verify /media-audio/ route returns 200 WAV for tone.mp4 and 204 for silent.mp4
    const wavRes = await fetch(`${staticSrv.base}/media-audio/runtime-probe/media/tone.mp4`);
    assert.equal(wavRes.status, 200);
    const wavBuf = Buffer.from(await wavRes.arrayBuffer());
    assert.equal(wavBuf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(wavBuf.subarray(8, 12).toString('ascii'), 'WAVE');

    const silentRes = await fetch(`${staticSrv.base}/media-audio/runtime-probe/media/silent.mp4`);
    assert.equal(silentRes.status, 204);
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.goto(pageUrl(staticSrv.base, 'runtime-probe', { w: 640, h: 360 }, cfg));
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => window.__error || null), null);

    const checkRes = await page.evaluate(async () => {
      const p = window.__p;
      // 6a. out=2.08 on a 2.00s video must clamp without throwing
      await p.drawFrame(1.5, true);

      // 6b. WebCodecs / Preview mix (includeClipAudio default true) must include 440Hz tone energy
      const withClip = await p.renderAudio('mix');
      const withRms = Math.max(...withClip.metrics.windows.map(w => w.rms));

      // 6c. Server render.html __audio must disable clip audio (avoid double-mix with ffmpeg)
      const serverNoClip = await window.__audio('mix');
      const serverRms = Math.max(...serverNoClip.metrics.windows.map(w => w.rms));

      // 6d. Missing media records diagnostics into studio.missingMedia
      p.studio.image('missing-img', 'media/not-found.png');
      p.studio.video('missing-vid', 'media/not-found.mp4');
      await p.studio.prepare();

      return { withRms, serverRms, missingMedia: p.studio.info().missingMedia };
    });

    assert.ok(checkRes.withRms > 0.02, `Expected clip audio energy in WebAudio mix, got ${checkRes.withRms}`);
    assert.ok(checkRes.serverRms < 0.001, `Expected silent stem from __audio(mix) to prevent double-mix, got ${checkRes.serverRms}`);
    assert.ok(checkRes.missingMedia.some(m => m.kind === 'image' && m.file === 'media/not-found.png'));
    assert.ok(checkRes.missingMedia.some(m => m.kind === 'video' && m.file === 'media/not-found.mp4'));
  } finally {
    await browser.close().catch(() => {});
    await staticSrv.close?.().catch(() => {});
  }

  console.log('selftest-media-phase1: PASS (metadata + shot-plan priority + storyboard sync + vision dedupe + CORS direct upload + deferred chat media + Chromium clip audio/clamp/missingMedia)');
} finally {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
}
