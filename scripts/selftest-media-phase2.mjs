#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { planMediaShot } from '../src/media-shot-plan.mjs';
import { codegenPrompt } from '../src/prompts.mjs';

const tmpRoot = fs.mkdtempSync(path.join(ROOT, '.cache/selftest-phase2-'));
const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'projects'), host: '127.0.0.1', port: 0 });
const ffmpeg = cfg.ffmpeg || 'ffmpeg';

function rectOverlap(a, b) {
  if (!a || !b) return 0;
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ox * oy;
}

try {
  // 1. Unit checks: multi-step shot planning & codegen prompt serialization
  {
    const multiImgAsset = {
      id: 'ui-multi',
      kind: 'image',
      file: 'media/ui.png',
      width: 1920,
      height: 1080,
      role: 'screenshot',
      focalRect: { x: 0.08, y: 0.14, w: 0.25, h: 0.22 },
      anchors: [
        { id: 'pin-1', kind: 'panel', label: 'Bang dieu khien', rect: { x: 0.08, y: 0.14, w: 0.25, h: 0.22 }, effect: 'camera-zoom', zoom: 1.55 },
        { id: 'pin-2', kind: 'metric', label: 'Doanh thu Q4', rect: { x: 0.42, y: 0.2, w: 0.24, h: 0.22 }, effect: 'spotlight-popout', zoom: 1.4 },
        { id: 'pin-3', kind: 'cta', label: 'Xuat bao cao', rect: { x: 0.7, y: 0.68, w: 0.2, h: 0.14 }, effect: 'cursor-click', zoom: 1.3 },
      ],
    };
    const imgShot = planMediaShot({ contentType: 'product demo' }, { asset: multiImgAsset, shotDuration: 5.5, aspect: 16 / 9 });
    assert.ok(imgShot.interaction, 'Shot must produce interaction');
    assert.ok(Array.isArray(imgShot.interaction.steps) && imgShot.interaction.steps.length === 3, `Expected 3 steps, got ${imgShot.interaction.steps?.length}`);
    for (let i = 0; i < imgShot.interaction.steps.length; i++) {
      const st = imgShot.interaction.steps[i];
      assert.ok(st.to > st.from, `Step ${i} must have to > from`);
      if (i > 0) assert.ok(st.from >= imgShot.interaction.steps[i - 1].to, `Step ${i} must not overlap previous step`);
    }

    const vidAsset = {
      id: 'vid-multi',
      kind: 'video',
      file: 'media/clip.mp4',
      width: 1280,
      height: 720,
      duration: 5.0,
      role: 'screen-recording',
      description: 'Quay quy trình chọn mẫu và xuất video',
      clipRange: { in: 1.0, out: 4.0, rate: 1.5 },
      segments: [{ id: 'vs-1', from: 1.0, to: 4.0, label: 'Chọn mẫu và bấm Export' }],
      anchors: [
        { id: 'va-2', kind: 'cta', label: 'Bam Export', rect: { x: 0.72, y: 0.7, w: 0.2, h: 0.12 }, effect: 'cursor-click', at: 3.2 },
        { id: 'va-1', kind: 'panel', label: 'Chon mau', rect: { x: 0.1, y: 0.15, w: 0.3, h: 0.25 }, effect: 'camera-zoom', at: 1.6 },
      ],
    };
    const vidShot = planMediaShot({ contentType: 'tutorial' }, { asset: vidAsset, shotDuration: 4.0, aspect: 16 / 9, text: 'Chọn mẫu và bấm Export' });
    assert.equal(vidShot.interaction, undefined, 'Video shots must NOT generate in-frame interaction steps');
    assert.equal(vidShot.in, 1.0);
    assert.equal(vidShot.out, 4.0);
    assert.equal(vidShot.rate, 1.5);
    assert.ok(typeof vidShot.videoInfo === 'string' && vidShot.videoInfo.includes('Chọn mẫu và bấm Export'), 'Video shot must expose clean videoInfo');

    const prompt = codegenPrompt({
      sb: {
        title: 'Multi-step Demo',
        creative: {},
        scenes: [{
          name: 'Walkthrough',
          visual: 'Walkthrough UI',
          lines: [{ x: 'Xem qua quy trinh ba buoc.' }],
          render_plan: { engines: ['canvas2d', 'image'], representation: { kind: 'image', assetId: 'ui-multi', mediaShot: imgShot } },
        }],
      },
      tl: { scenes: [{ start: 0, dur: 5.5 }], vo: [{ t: 0.2, d: 2.5, x: 'Xem qua quy trinh ba buoc.' }], duration: 5.5, fps: 30 },
      header: '',
      format: 'youtube',
    });
    assert.ok(prompt.includes('Tương tác ảnh đa điểm (3 bước nối tiếp)'), 'Prompt must surface multi-step choreography');
    assert.ok(prompt.includes('"steps":['), 'Prompt must serialize steps array');

    const vidPrompt = codegenPrompt({
      sb: {
        title: 'Clean Video Showcase',
        creative: {},
        scenes: [{
          name: 'Video Clip',
          visual: 'Clean clip',
          lines: [{ x: 'Xem video.' }],
          render_plan: { engines: ['canvas2d', 'video'], representation: { kind: 'video', assetId: 'vid-multi', mediaShot: vidShot } },
        }],
      },
      tl: { scenes: [{ start: 0, dur: 4 }], vo: [{ t: 0.2, d: 2, x: 'Xem video.' }], duration: 4, fps: 30 },
      header: '',
      format: 'youtube',
    });
    assert.ok(vidPrompt.includes('Trình chiếu VIDEO SẠCH'), 'Video prompt must specify clean playback without overlays');
    assert.ok(vidPrompt.includes('Chọn mẫu và bấm Export'), 'Video prompt must surface videoInfo');
  }

  // 2. Real Chromium browser tests
  const rtDir = path.join(cfg.projectsDir, 'phase2-probe');
  fs.mkdirSync(path.join(rtDir, 'media'), { recursive: true });

  const uiPng = path.join(rtDir, 'media/ui-bright.png');
  const genUi = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=#f8fafc:s=640x360:d=0.1',
    '-frames:v', '1', uiPng,
  ], { windowsHide: true });
  assert.equal(genUi.status, 0);

  const clipMp4 = path.join(rtDir, 'media/clip.mp4');
  const genVid = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=25:d=1',
    '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=25:d=1',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]',
    '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clipMp4,
  ], { windowsHide: true });
  assert.equal(genVid.status, 0);

  const projCode = `const PROJECT={title:'Phase 2 Probe',font:'Be Vietnam Pro',dur:2,fps:25,captions:false,motion:{version:3},renderPlans:[{engines:['image']},{engines:['video']}]};
const SS=[0,1],VO=[];
function setup(V){
  V.image('ui','media/ui-bright.png');
  V.video('clip','media/clip.mp4');
}
function s1(t){
  bg('#0b1020');
  V.kit.drawMedia('ui',{kind:'image',role:'screenshot',x:40,y:30,w:560,h:300,frameStyle:'device-browser',fit:'contain',t});
}
function s2(t){
  bg('#000000');
  V.drawVideo('clip',{t:Math.min(1.9, t * 1.4),in:0,out:2,rate:1,x:0,y:0,w:W,h:H,fit:'contain'});
}
const SCENES=[{dur:1,draw:s1},{dur:1,draw:s2}];
function score(K){}`;
  fs.writeFileSync(path.join(rtDir, 'project.js'), projCode);

  const staticSrv = await startStaticServer(cfg);
  const browser = await launchBrowser(cfg);
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.goto(pageUrl(staticSrv.base, 'phase2-probe', { w: 640, h: 360 }, cfg));
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => window.__error || null), null);

    const kitResults = await page.evaluate(async () => {
      const p = window.__p;
      const V = p.studio;
      const R = V.R;
      const c = p.canvas.getContext('2d');
      R.ctx = c; R.W = 640; R.H = 360; R.S = 360; R.U = 3.6;

      // Pre-decode 'clip' at scene 2 local t=0.2 (source t=0.28) so clean video drawMedia renders without missing frame error
      await p.drawFrame(1.2, true);
      R.ctx = c; R.W = 640; R.H = 360; R.S = 360; R.U = 3.6;

      // 2a. Multi-step pan & zoom across 2 anchors + outro return
      const steps = [
        { from: 0.3, to: 1.9, mode: 'camera-zoom', rect: { x: 0.08, y: 0.14, w: 0.25, h: 0.22 }, zoom: 1.65, callout: 'Step One' },
        { from: 2.1, to: 4.1, mode: 'cursor-click', rect: { x: 0.68, y: 0.64, w: 0.22, h: 0.14 }, zoom: 1.35, callout: 'Step Two' },
      ];
      const drawStepAt = t => {
        c.clearRect(0, 0, 640, 360);
        c.fillStyle = '#0b1020'; c.fillRect(0, 0, 640, 360);
        return V.kit.drawMedia('ui', {
          kind: 'image', role: 'screenshot', x: 40, y: 30, w: 560, h: 300,
          dur: 5, frameStyle: 'device-browser', fit: 'contain', t, interaction: { steps },
        });
      };
      const rIntro = drawStepAt(0.1);
      const rStep1 = drawStepAt(1.2);
      const rStep2 = drawStepAt(3.1);
      const rOutro = drawStepAt(4.8);

      // 2b. Spotlight clipped strictly inside device-browser screenRect (macOS header bar stays #1E293B = [30,41,59])
      c.clearRect(0, 0, 640, 360);
      c.fillStyle = '#0b1020'; c.fillRect(0, 0, 640, 360);
      V.kit.drawMedia('ui', {
        kind: 'image', role: 'screenshot', x: 40, y: 30, w: 560, h: 300,
        frameStyle: 'device-browser', fit: 'contain', progress: 1,
        spotlight: true, focus: { rect: { x: 0.28, y: 0.28, w: 0.3, h: 0.3 }, progress: 1 },
      });
      // macOS header bar spans y=[30..54], sample near left-center away from center URL pill (e.g. x=120, y=42)
      const chromePx = [...c.getImageData(120, 42, 1, 1).data];

      // 2c. Smart non-overlapping popout placement when focus is on the far right edge
      c.clearRect(0, 0, 640, 360);
      c.fillStyle = '#0b1020'; c.fillRect(0, 0, 640, 360);
      const rPop = V.kit.drawMedia('ui', {
        kind: 'image', role: 'screenshot', x: 60, y: 30, w: 520, h: 290,
        frameStyle: 'device-browser', fit: 'contain', progress: 1,
        focus: { rect: { x: 0.72, y: 0.3, w: 0.22, h: 0.25 }, progress: 1 },
        popout: { scale: 1.45, label: 'Right Edge Detail' },
      });

      // 2d. Cursor fade-out after click
      const drawCursorAt = t => {
        c.clearRect(0, 0, 640, 360);
        c.fillStyle = '#0b1020'; c.fillRect(0, 0, 640, 360);
        const res = V.kit.drawMedia('ui', {
          kind: 'image', role: 'screenshot', x: 40, y: 30, w: 560, h: 300,
          dur: 4.5, fit: 'contain', t,
          interaction: { mode: 'cursor-click', anchor: { id: 'c1', kind: 'cta', label: 'Submit', rect: { x: 0.4, y: 0.4, w: 0.2, h: 0.16 } }, zoom: 1.2 },
        });
        const fr = res.focusRect;
        return { focusRect: fr, centerPx: fr ? [...c.getImageData(Math.round(fr.x + fr.w * 0.5), Math.round(fr.y + fr.h * 0.5), 1, 1).data] : null };
      };
      const curActive = drawCursorAt(0.85);
      const curFaded = drawCursorAt(2.4);

      // 2e. Upgraded perspective-3d bevel/tilt render
      c.clearRect(0, 0, 640, 360);
      c.fillStyle = '#0b1020'; c.fillRect(0, 0, 640, 360);
      const r3d = V.kit.drawMedia('ui', {
        kind: 'image', role: 'screenshot', x: 60, y: 40, w: 520, h: 280,
        frameStyle: 'perspective-3d', fit: 'contain', progress: 1, t: 0.8,
        focus: { rect: { x: 0.3, y: 0.3, w: 0.35, h: 0.28 }, zoom: 1.18, progress: 1 },
      });

      // 2a-video. Video drawMedia must ignore interactive overlays (clean playback)
      c.clearRect(0, 0, 640, 360);
      c.fillStyle = '#0b1020'; c.fillRect(0, 0, 640, 360);
      const rVidClean = V.kit.drawMedia('clip', {
        kind: 'video', role: 'screen-recording', x: 40, y: 30, w: 560, h: 300,
        dur: 1, t: 0.28, in: 0, out: 2, rate: 1, fit: 'contain',
        spotlight: true,
        popout: { scale: 1.5, label: 'Should Ignore' },
        focus: { rect: { x: 0.2, y: 0.2, w: 0.3, h: 0.3 }, progress: 1, zoom: 1.6 },
        cursor: { x: 0.3, y: 0.3, clickAt: 0.25 },
        callout: { text: 'Must Not Draw' },
        interaction: {
          mode: 'spotlight-popout',
          anchor: { id: 'va-1', rect: { x: 0.2, y: 0.2, w: 0.3, h: 0.3 }, zoom: 1.6 },
          steps: [{ from: 0.1, to: 0.9, mode: 'cursor-click', rect: { x: 0.2, y: 0.2, w: 0.3, h: 0.3 }, zoom: 1.5 }],
        },
      });

      return {
        rIntro: rIntro.focusRect,
        rStep1: rStep1.focusRect,
        rStep1Callout: rStep1.calloutRect,
        rStep2: rStep2.focusRect,
        rOutro: rOutro.focusRect,
        rVidClean,
        chromePx,
        popFocus: rPop.focusRect,
        popBox: rPop.popoutRect,
        curActivePx: curActive.centerPx,
        curFadedPx: curFaded.centerPx,
        r3dFocus: r3d.focusRect,
      };
    });

    assert.equal(kitResults.rIntro, null, 'Intro hold before step 1 must keep focusRect null');
    assert.ok(kitResults.rStep1 && kitResults.rStep1Callout, 'Step 1 must produce focusRect & calloutRect');
    assert.ok(kitResults.rStep2, 'Step 2 must produce focusRect');
    assert.ok(kitResults.rStep2.x > kitResults.rStep1.x && kitResults.rStep2.y > kitResults.rStep1.y,
      `Multi-step focusRect must advance from (${kitResults.rStep1.x},${kitResults.rStep1.y}) to (${kitResults.rStep2.x},${kitResults.rStep2.y})`);
    assert.equal(kitResults.rOutro, null, 'Outro return after final step must clear focusRect');
    assert.equal(kitResults.rVidClean.focusRect, null, 'Video drawMedia must return focusRect=null (no overlay)');
    assert.equal(kitResults.rVidClean.calloutRect, null, 'Video drawMedia must return calloutRect=null (no overlay)');
    assert.equal(kitResults.rVidClean.popoutRect, null, 'Video drawMedia must return popoutRect=null (no overlay)');
    assert.equal(kitResults.rVidClean.zoom, 1, 'Video drawMedia must keep zoom=1 (clean uncropped playback)');

    assert.deepEqual(kitResults.chromePx, [30, 41, 59, 255],
      `device-browser chrome header (#1E293B) must NOT be darkened by spotlight dimming; got ${JSON.stringify(kitResults.chromePx)}`);

    assert.ok(kitResults.popBox && kitResults.popFocus, 'popoutRect & focusRect must both exist');
    assert.equal(rectOverlap(kitResults.popBox, kitResults.popFocus), 0,
      `Smart popout must avoid overlapping focusRect; got popout=${JSON.stringify(kitResults.popBox)} focus=${JSON.stringify(kitResults.popFocus)}`);
    assert.ok(kitResults.popBox.x >= 10 && kitResults.popBox.x + kitResults.popBox.w <= 630, 'popout must remain inside safe horizontal canvas bounds');

    assert.notDeepEqual(kitResults.curActivePx, kitResults.curFadedPx, 'Cursor should be painted during click and fade away after');
    assert.ok(kitResults.r3dFocus && kitResults.r3dFocus.w > 10, 'perspective-3d must render and track focusRect cleanly');

    // 2f & 2g: Canvas pool reuse + Live video playback mode
    const videoResults = await page.evaluate(async () => {
      const p = window.__p;
      const vidMgr = p.studio.media.video;
      const layer = vidMgr.layers.get('clip');

      // Warm up Player._prepareCanvas once before measuring prepareFrame canvas pool allocations
      await p.drawFrame(1.0, true);
      for (const cv of layer.cache.values()) cv.width = cv.height = 0;
      layer.cache.clear();
      layer.pool.length = 0;

      let canvasCreates = 0;
      const origCreate = document.createElement.bind(document);
      document.createElement = function (tag, ...rest) {
        if (String(tag).toLowerCase() === 'canvas') canvasCreates++;
        return origCreate(tag, ...rest);
      };
      try {
        for (let i = 0; i < 24; i++) {
          await p.drawFrame(1.0 + i * 0.04, true);
        }
      } finally {
        document.createElement = origCreate;
      }

      const poolCacheSize = layer.cache.size;

      // Test liveMode single-pass drawing & pause semantics
      let livePrepCalls = 0;
      const origPrepare = vidMgr.prepareFrame.bind(vidMgr);
      vidMgr.prepareFrame = async (...args) => { livePrepCalls++; return origPrepare(...args); };

      await p.drawFrame(1.05, true); // pre-seek scene 2 red start
      livePrepCalls = 0;
      vidMgr.setLiveMode(true);
      await p.drawFrame(1.1, false);
      await p.drawFrame(1.25, false);
      await p.drawFrame(1.8, false);
      // Draw scene 1 (does NOT use 'clip') so endLiveFrame pauses unused video layer
      await p.drawFrame(0.2, false);
      const pausedOnUnusedScene = layer.video.paused;

      vidMgr.setLiveMode(true);
      await p.drawFrame(1.2, false);
      const manualLivePrepCalls = livePrepCalls;
      p.pause();
      const liveAfterPause = vidMgr.liveMode;
      const videoAfterPause = layer.video.paused;

      // Verify real Player.play() does 1 strict pre-seek at start, then runs single-pass rAF ticks with zero prepareFrame stalls
      livePrepCalls = 0;
      p.t = 1.05;
      await p.play();
      await new Promise(r => setTimeout(r, 220));
      const liveDuringPlay = vidMgr.liveMode;
      const playT = p.t;
      const livePlayPrepCalls = livePrepCalls;
      p.pause();
      const liveAfterStop = vidMgr.liveMode;
      const videoAfterStop = layer.video.paused;

      // Restore prepareFrame and check strict deterministic blue frame at T=1.8 (clip source t=1.12 > 1.0 -> blue)
      vidMgr.prepareFrame = origPrepare;
      await p.drawFrame(1.85, true);
      const bluePx = [...p.canvas.getContext('2d').getImageData(160, 90, 1, 1).data];

      return { canvasCreates, poolCacheSize, manualLivePrepCalls, pausedOnUnusedScene, liveAfterPause, videoAfterPause, liveDuringPlay, playT, livePlayPrepCalls, liveAfterStop, videoAfterStop, bluePx };
    });

    assert.ok(videoResults.poolCacheSize <= 16, `Cache size must stay <= 16, got ${videoResults.poolCacheSize}`);
    assert.ok(videoResults.canvasCreates <= 16,
      `Zero-churn canvas pool must reuse evicted canvases across 24 decodes (expected <= 16 creates, got ${videoResults.canvasCreates})`);
    assert.equal(videoResults.manualLivePrepCalls, 0, 'liveMode drawFrame(t, false) must run in single pass without invoking prepareFrame()');
    assert.equal(videoResults.pausedOnUnusedScene, true, 'endLiveFrame() must pause video layers unused in current frame');
    assert.equal(videoResults.liveAfterPause, false, 'Player.pause() must disable liveMode');
    assert.equal(videoResults.videoAfterPause, true, 'Player.pause() must pause underlying <video>');
    assert.equal(videoResults.liveDuringPlay, true, 'Player.play() must activate liveMode');
    assert.ok(videoResults.playT > 1.08, `Player.play() must advance playback smoothly (got t=${videoResults.playT})`);
    assert.equal(videoResults.livePlayPrepCalls, 1, 'Player.play() must perform only 1 strict initial pre-seek and 0 per-frame prepareFrame() calls during live rAF ticks');
    assert.equal(videoResults.liveAfterStop, false, 'Player.pause() after play() must disable liveMode');
    assert.equal(videoResults.videoAfterStop, true, 'Player.pause() after play() must pause <video>');
    assert.ok(videoResults.bluePx[2] > 200 && videoResults.bluePx[0] < 30,
      `Strict drawFrame(1.85, true) after liveMode must still decode exact blue frame; got ${JSON.stringify(videoResults.bluePx)}`);
  } finally {
    await browser.close().catch(() => {});
    await staticSrv.close?.().catch(() => {});
  }

  console.log('selftest-media-phase2: PASS (multi-step choreography + clipped spotlight + smart popout + cursor fade + 2.5D bevel + canvas pool <= 16 + single-pass liveMode)');
} finally {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
}
