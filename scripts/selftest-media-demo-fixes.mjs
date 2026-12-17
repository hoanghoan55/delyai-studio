#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig } from '../src/config.mjs';
import { ingestProjectMedia, reprobeProjectMedia } from '../src/research.mjs';
import { chooseMediaInteraction, planMediaShot } from '../src/media-shot-plan.mjs';
import { normalizeScenePlan } from '../src/creative.mjs';
import { readVisualAssets, chooseRepresentation, isEligibleVisualAsset } from '../src/representation.mjs';
import { extractMediaPreviewFrames, parseMediaVisionResult, enrichProjectAssets } from '../src/media-vision.mjs';
import { usableProductAssets, buildFallbackReelPlan } from '../src/reel/schema.mjs';
import { compileReelPlan } from '../src/reel/compiler.mjs';
import { Agent } from '../src/agent.mjs';
import { createReelKit } from '../web/visual-kit-reel.js';

const cfg = loadConfig();
const ffmpeg = cfg.ffmpeg || 'ffmpeg';

// 1x1 PNG buffer
const png1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

// Helper: tracked mock Studio matching Phase-2 verification contract + image/video support
function makeTrackedStudio(w = 1280, h = 720, { images = null, videos = null, withBgHelper = true } = {}) {
  const ops = [];
  const stack = [];
  let font = '16px sans-serif';
  let globalAlpha = 1;
  let fillStyle = '#000000';
  let strokeStyle = '#000000';
  let lineWidth = 1;
  let textAlign = 'left';
  let textBaseline = 'alphabetic';
  let m = [1, 0, 0, 1, 0, 0];

  const mul = (m1, m2) => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
  const tfPt = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  const ctx = {
    canvas: { width: w, height: h },
    get font() { return font; },
    set font(v) { font = String(v); },
    get globalAlpha() { return globalAlpha; },
    set globalAlpha(v) { globalAlpha = v; },
    get fillStyle() { return fillStyle; },
    set fillStyle(v) { fillStyle = v; },
    get strokeStyle() { return strokeStyle; },
    set strokeStyle(v) { strokeStyle = v; },
    get lineWidth() { return lineWidth; },
    set lineWidth(v) { lineWidth = v; },
    get textAlign() { return textAlign; },
    set textAlign(v) { textAlign = v; },
    get textBaseline() { return textBaseline; },
    set textBaseline(v) { textBaseline = v; },
    getTransform() { return { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }; },
    save() { stack.push({ font, globalAlpha, fillStyle, strokeStyle, lineWidth, textAlign, textBaseline, m: [...m] }); },
    restore() {
      const s = stack.pop();
      if (s) ({ font, globalAlpha, fillStyle, strokeStyle, lineWidth, textAlign, textBaseline, m } = s);
    },
    setTransform(a = 1, b = 0, c = 0, d = 1, e = 0, f = 0) { m = [a, b, c, d, e, f]; },
    translate(tx, ty) { m = mul(m, [1, 0, 0, 1, tx, ty]); },
    rotate(rad) { const c = Math.cos(rad), s = Math.sin(rad); m = mul(m, [c, s, -s, c, 0, 0]); },
    scale(sx, sy) { m = mul(m, [sx, 0, 0, sy, 0, 0]); },
    beginPath() {},
    closePath() {},
    moveTo(x, y) { const [px, py] = tfPt(x, y); ops.push(['moveTo', +px.toFixed(1), +py.toFixed(1), R.__layer]); },
    lineTo(x, y) { const [px, py] = tfPt(x, y); ops.push(['lineTo', +px.toFixed(1), +py.toFixed(1), R.__layer]); },
    arc(x, y, r, s, e) { const [px, py] = tfPt(x, y); ops.push(['arc', +px.toFixed(1), +py.toFixed(1), +r.toFixed(1), +(s || 0).toFixed(2), +(e || 0).toFixed(2), R.__layer]); },
    rect(x, y, rw, rh) { ops.push(['rect', +x.toFixed(1), +y.toFixed(1), +rw.toFixed(1), +rh.toFixed(1), R.__layer]); },
    roundRect(x, y, rw, rh) { ops.push(['roundRect', +x.toFixed(1), +y.toFixed(1), +rw.toFixed(1), +rh.toFixed(1), R.__layer]); },
    quadraticCurveTo(cpx, cpy, x, y) { ops.push(['quadraticCurveTo', +cpx.toFixed(1), +cpy.toFixed(1), +x.toFixed(1), +y.toFixed(1)]); },
    fill() { ops.push(['fill', this.fillStyle, +this.globalAlpha.toFixed(3), R.__layer]); },
    stroke() { ops.push(['stroke', this.strokeStyle, +this.globalAlpha.toFixed(3), R.__layer]); },
    clip() {},
    fillRect(x, y, rw, rh) { const [px, py] = tfPt(x, y); ops.push(['fillRect', +px.toFixed(1), +py.toFixed(1), +rw.toFixed(1), +rh.toFixed(1), this.fillStyle, +this.globalAlpha.toFixed(3), R.__layer]); },
    strokeRect(x, y, rw, rh) { ops.push(['strokeRect', +x.toFixed(1), +y.toFixed(1), +rw.toFixed(1), +rh.toFixed(1), R.__layer]); },
    drawImage(img, ...args) { ops.push(['drawImage', img?.id || 'img', ...args.map(v => +Number(v).toFixed(2))]); },
    fillText(s, x, y) {
      const str = String(s);
      const match = /(\d+(?:\.\d+)?)px/.exec(font);
      const sz = match ? parseFloat(match[1]) : 16;
      const tw = this.measureText(str).width;
      const xOff = textAlign === 'center' ? -tw * 0.5 : (textAlign === 'right' || textAlign === 'end') ? -tw : 0;
      const yOff = (textBaseline === 'top' || textBaseline === 'hanging') ? 0 : textBaseline === 'middle' ? -sz * 0.5 : textBaseline === 'bottom' ? -sz : -sz * 0.8;
      const p0 = tfPt(x + xOff, y + yOff);
      const p1 = tfPt(x + xOff + tw, y + yOff + sz);
      ops.push(['fillText', str, Math.round(tfPt(x, y)[0]), Math.round(tfPt(x, y)[1]), font, +globalAlpha.toFixed(3), fillStyle, R.__layer, Math.min(p0[0], p1[0]), Math.max(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.max(p0[1], p1[1])]);
    },
    strokeText() {},
    measureText(s) {
      const match = /(\d+(?:\.\d+)?)px/.exec(String(font));
      const sz = match ? parseFloat(match[1]) : 16;
      const isCondensed = /Barlow Condensed/.test(font);
      return { width: String(s).length * sz * (isCondensed ? 0.44 : 0.54) };
    },
    setLineDash() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  const R = {
    ctx,
    W: w,
    H: h,
    S: Math.min(w, h),
    U: Math.min(w, h) / 100,
    TAU: Math.PI * 2,
    clamp: (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)),
    __layer: '',
  };
  if (withBgHelper) {
    R.bg = c => {
      R.__bg = c;
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, R.W, R.H);
    };
  }
  const vidLayers = videos || new Map();
  const videoRequests = new Map();
  const V = {
    R,
    ops,
    used(name) { ops.push(['used', name]); },
    images: images || new Map(),
    getImage(id) { return this.images.get(id) || null; },
    media: { video: { layers: vidLayers } },
    drawVideo(key, o = {}) {
      const layer = vidLayers.get(key);
      if (!layer) throw new Error('Video not prepared: ' + key);
      const begin = o.in ?? 0;
      const end = o.out ?? layer.duration;
      const rate = o.rate ?? 1;
      assert.ok(begin >= 0 && end <= layer.duration + 0.001 && end > begin, `Invalid video clip bounds [${begin}..${end}] vs ${layer.duration}`);
      const elapsed = Math.max(0, o.t || 0) * rate;
      const span = end - begin;
      const mediaT = Math.min(end - 1e-6, begin + (o.loop ? elapsed % span : Math.min(elapsed, span - 1e-6)));
      const stamp = mediaT.toFixed(6);
      if (!videoRequests.has(key)) videoRequests.set(key, new Set());
      videoRequests.get(key).add(stamp);
      assert.ok(videoRequests.get(key).size <= 4, `Requested >4 timestamps for video ${key} in one frame`);
      ops.push(['drawVideo', key, +mediaT.toFixed(3), +(o.x || 0).toFixed(1), +(o.y || 0).toFixed(1), +(o.w || 0).toFixed(1), +(o.h || 0).toFixed(1), o.sourceRect ? {
        x: +o.sourceRect.x.toFixed(1),
        y: +o.sourceRect.y.toFixed(1),
        w: +o.sourceRect.w.toFixed(1),
        h: +o.sourceRect.h.toFixed(1),
      } : null]);
      this.used('video');
    },
  };
  V.kit = createReelKit(V, () => ({}));
  return { V, ops, videoRequests };
}

const parseColor = (str, bgRgb) => {
  const s = String(str || '').trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const v = parseInt(hex[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255, 1];
  }
  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
  if (rgba) return [+rgba[1], +rgba[2], +rgba[3], rgba[4] == null ? 1 : +rgba[4]];
  return [...bgRgb, 1];
};
const lum = ([r, g, b]) => [r, g, b].map(c => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}).reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
const blendedContrast = (fillStr, globalAlpha, bgHex) => {
  const [br, bg, bb] = parseColor(bgHex, [0, 0, 0]);
  const [fr, fg, fb, fa] = parseColor(fillStr, [br, bg, bb]);
  const effA = Math.max(0, Math.min(1, fa * globalAlpha));
  const blended = [br + (fr - br) * effA, bg + (fg - bg) * effA, bb + (fb - bb) * effA];
  const la = lum(blended);
  const lb = lum([br, bg, bb]);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-fix-test-'));
try {
  // 1. ingestProjectMedia must NOT add fake 'product'/'san pham' tags or fake 'cta-2' anchors (Review Focus #3)
  const added = ingestProjectMedia(tmpDir, [{ name: 'demo-screen.png', buffer: png1x1 }]);
  assert.equal(added.length, 1);
  assert.ok(!added[0].tags.includes('product'), 'Must not inject fake product tag');
  assert.ok(!added[0].tags.includes('san pham'), 'Must not inject fake san pham tag');
  assert.ok(!added[0].tags.includes('media'), 'Must not inject fake media tag');
  assert.equal(added[0].anchors.length, 0, 'Must not inject fake panel-1 / cta-2 anchors');

  // 1b. Aspect-derived default role & 'logo' role support
  const portraitPng = path.join(tmpDir, 'portrait.png');
  const landscapeVid = path.join(tmpDir, 'landscape.mp4');
  assert.equal(spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'color=c=#1e293b:s=360x640:d=0.1', '-frames:v', '1', portraitPng], { stdio: 'ignore' }).status, 0);
  assert.equal(spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=15:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', landscapeVid], { stdio: 'ignore' }).status, 0);

  const roleAdded = ingestProjectMedia(tmpDir, [
    { name: 'mobile-ui.png', buffer: fs.readFileSync(portraitPng) },
    { name: 'brand-mark.png', role: 'logo', buffer: png1x1 },
    { name: 'walkthrough.mp4', mime: 'video/mp4', buffer: fs.readFileSync(landscapeVid) },
  ], { ffmpeg });
  assert.equal(roleAdded[0].role, 'screenshot', 'Portrait image (<0.8 aspect) must default to screenshot');
  assert.equal(roleAdded[1].role, 'logo', 'Explicit logo role must be preserved');
  assert.equal(roleAdded[2].role, 'screen-recording', 'Video without role must default to screen-recording');

  // 1c. probeFailed flag when ffprobe fails (no fake 1080x1080 or 5s locked), then clean re-probe recovery
  const brokenProbeDir = path.join(tmpDir, 'probe-recover');
  fs.mkdirSync(brokenProbeDir, { recursive: true });
  const failedVid = ingestProjectMedia(brokenProbeDir, [
    { name: 'demo-clip.mp4', mime: 'video/mp4', buffer: fs.readFileSync(landscapeVid) },
  ], { ffprobe: 'nonexistent-ffprobe-bin' });
  assert.equal(failedVid.length, 1);
  assert.equal(failedVid[0].probeFailed, true, 'Failed ffprobe must mark probeFailed: true');
  assert.equal(failedVid[0].width, undefined, 'Must not lock fake 1080 width when probe fails');
  assert.equal(failedVid[0].duration, undefined, 'Must not lock fake 5s duration when probe fails');
  assert.equal(usableProductAssets(readVisualAssets(brokenProbeDir, { ffprobe: 'nonexistent-ffprobe-bin' }).assets).length, 0, 'probeFailed asset must be excluded until probed');

  // Re-probe via real ffprobe / readVisualAssets recovers metadata & clears probeFailed
  reprobeProjectMedia(brokenProbeDir, { ffmpeg });
  const recoveredInv = readVisualAssets(brokenProbeDir);
  assert.equal(recoveredInv.warnings.length, 0, `Unexpected warnings: ${recoveredInv.warnings.join('; ')}`);
  assert.equal(recoveredInv.assets[0].probeFailed, undefined, 'Successful reprobe must clear probeFailed');
  assert.equal(recoveredInv.assets[0].width, 640);
  assert.equal(recoveredInv.assets[0].height, 360);
  assert.ok(recoveredInv.assets[0].duration >= 2.8 && recoveredInv.assets[0].duration <= 3.2);
  assert.equal(usableProductAssets(recoveredInv.assets).length, 1, 'Recovered asset becomes usable');

  // 2. Without real anchors, chooseMediaInteraction must NOT invent cursor-click
  const interaction = chooseMediaInteraction(
    { visibleEvent: 'Bấm nút mở ứng dụng' },
    { asset: added[0], text: 'Mở và bấm nút đăng ký ngay' }
  );
  assert.notEqual(interaction?.mode, 'cursor-click', 'Must never invent cursor-click without real anchor');
  const synthInteraction = chooseMediaInteraction(
    { visibleEvent: 'Bấm nút mở ứng dụng' },
    { asset: { ...added[0], anchors: [{ id: 'cta-2', kind: 'cta', label: 'Bấm nút', synthetic: true, rect: { x: 0.2, y: 0.7, w: 0.5, h: 0.1 } }] }, text: 'Bấm nút' }
  );
  assert.notEqual(synthInteraction?.mode, 'cursor-click', 'Synthetic CTA anchor must not trigger cursor-click');

  // 3. Priority order: userMedia > asset.clipRange > matchedSeg > hint
  const videoAsset = {
    id: 'upload-vid',
    kind: 'video',
    role: 'screen-recording',
    width: 1920,
    height: 1080,
    duration: 20,
    clipRange: { in: 5, out: 10, rate: 1.2 },
    segments: [{ from: 12, to: 16, label: 'cài đặt terminal', suggestedRate: 1.5 }],
  };
  const shotWithClipRange = planMediaShot(
    { visibleEvent: 'cài đặt terminal', representation: { mediaShot: { in: 1, out: 4 } } },
    { asset: videoAsset, shotDuration: 4, aspect: 16 / 9, text: 'cài đặt terminal' }
  );
  assert.equal(shotWithClipRange.in, 5, 'User asset.clipRange must beat auto segment and AI hint');
  assert.equal(shotWithClipRange.out, 10);
  assert.equal(shotWithClipRange.fit, 'contain', 'Screen recording must default to contain, not cover');

  const shotWithUserMedia = planMediaShot(
    { userMedia: { in: 7, out: 11 }, representation: { mediaShot: { in: 1, out: 4 } } },
    { asset: videoAsset, shotDuration: 4, aspect: 16 / 9, text: 'cài đặt terminal' }
  );
  assert.equal(shotWithUserMedia.in, 7, 'Per-block userMedia must beat everything');
  assert.equal(shotWithUserMedia.out, 11);

  // 4. normalizeScenePlan preserves frameStyle, fit, treatment
  const norm = normalizeScenePlan({
    representation: { kind: 'media-shot', assetId: 'upload-vid', mediaShot: { in: 2, out: 6, rate: 1, frameStyle: 'device-browser', fit: 'contain', treatment: 'editorial' } },
  });
  assert.equal(norm.representation.mediaShot.frameStyle, 'device-browser');
  assert.equal(norm.representation.mediaShot.fit, 'contain');
  assert.equal(norm.representation.mediaShot.treatment, 'editorial');

  // 5. stageTimeline preserves computedMediaShot & allows MediaStudio clipRange edits to take effect on rebuild
  const agentDir = path.join(tmpDir, 'agent-projects');
  const agent = new Agent({ ...cfg, projectsDir: agentDir });
  const projId = agent.create('Demo workflow terminal', { duration: 10, format: 'youtube' });
  const pDir = agent.dir(projId);
  const vidIngest = ingestProjectMedia(pDir, [{ name: 'terminal-flow.mp4', mime: 'video/mp4', buffer: fs.readFileSync(landscapeVid) }], { ffmpeg });
  fs.writeFileSync(path.join(pDir, 'storyboard.json'), JSON.stringify({
    title: 'Demo',
    font: 'Inter',
    creative: { narration: 'none' },
    scenes: [{
      id: 's1',
      name: 'Terminal',
      dur: 3,
      visual: 'cài đặt terminal',
      lines: [{ text: 'Cài đặt nhanh', say: 'Cài đặt nhanh', d: 2.5, file: 'vo/1.wav' }],
      render_plan: {
        engines: ['video'],
        representation: { kind: 'video', assetId: vidIngest[0].id },
      },
    }],
  }, null, 2));
  const tl1 = agent.stageTimeline(projId);
  const rep1 = tl1.sb.scenes[0].render_plan.representation;
  assert.ok(rep1.computedMediaShot, 'stageTimeline must save computedMediaShot');
  assert.equal(rep1.computedMediaShot.in, 0);
  // Now simulate user editing clipRange in MediaStudio and rebuilding timeline
  const manifestFile = path.join(pDir, 'visual-assets.json');
  const manifestJson = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  manifestJson.assets[0].clipRange = { in: 1.2, out: 2.6, rate: 1.4 };
  manifestJson.assets[0].preferredTreatment = 'perspective-3d';
  fs.writeFileSync(manifestFile, JSON.stringify(manifestJson, null, 2));
  const tl2 = agent.stageTimeline(projId);
  const rep2 = tl2.sb.scenes[0].render_plan.representation;
  assert.equal(rep2.computedMediaShot.in, 1.2, 'Rebuild after MediaStudio clipRange edit must use updated clipRange');
  assert.equal(rep2.computedMediaShot.out, 2.6);
  assert.equal(rep2.computedMediaShot.frameStyle, 'perspective-3d');

  // 6. media-vision.mjs: 6 keyframes (3x2 grid), limit 8 per call, and usable:false gating for research screenshots
  const preview = extractMediaPreviewFrames(pDir, { kind: 'video', file: vidIngest[0].file, width: 640, height: 360, duration: 3 }, { ffmpeg });
  assert.equal(preview.timestamps.length, 6, 'Must sample 6 video keyframes (3x2 grid)');
  assert.equal(preview.mode, 'video-grid-3x2');
  const parsedUnusable = parseMediaVisionResult(JSON.stringify({
    summary: 'Thông báo cookie chặn toàn màn hình',
    subject: 'Cookie banner',
    role: 'screenshot',
    usable: false,
    tags: ['cookie'],
    anchors: [],
  }), { kind: 'image' });
  assert.equal(parsedUnusable.usable, false);

  const visionDir = path.join(tmpDir, 'vision-batch');
  fs.mkdirSync(path.join(visionDir, 'media'), { recursive: true });
  const batchAssets = [];
  for (let i = 0; i < 8; i++) {
    const f = `media/shot-${i}.png`;
    fs.writeFileSync(path.join(visionDir, f), fs.readFileSync(portraitPng));
    batchAssets.push({
      id: i === 7 ? 'research-bad-cookie' : `upload-shot-${i}`,
      kind: 'image',
      file: f,
      width: 360,
      height: 640,
      role: 'screenshot',
      tags: i === 7 ? ['screenshot', 'website'] : ['uploaded'],
    });
  }
  fs.writeFileSync(path.join(visionDir, 'visual-assets.json'), JSON.stringify({ assets: batchAssets }, null, 2));
  const enriched = await enrichProjectAssets(cfg, visionDir, null, {
    ffmpeg,
    chatFn: async () => ({
      text: JSON.stringify({
        summary: 'Ảnh kiểm tra',
        subject: 'App',
        role: 'screenshot',
        usable: false,
        tags: ['cookie'],
        anchors: [],
      }),
    }),
  });
  assert.equal(enriched.analyzed.length, 8, 'Must analyze up to 8 assets per call');
  const invAfterVision = readVisualAssets(visionDir);
  const badResearch = invAfterVision.assets.find(a => a.id === 'research-bad-cookie');
  assert.equal(badResearch.usable, false, 'Unusable research screenshot must persist usable: false');
  assert.equal(usableProductAssets([badResearch]).length, 0, 'usableProductAssets must skip usable: false research screenshots');

  // 6b. chooseRepresentation + isEligibleVisualAsset must reject usable:false, probeFailed:true, and role:'logo' even when hint.assetId names them
  {
    const blockedAssets = [
      { id: 'img-unusable', kind: 'image', file: 'media/a.png', width: 1280, height: 720, usable: false, role: 'screenshot', tags: ['pricing', 'dashboard'] },
      { id: 'img-unprobed', kind: 'image', file: 'media/b.png', width: 1280, height: 720, probeFailed: true, role: 'screenshot', tags: ['pricing', 'dashboard'] },
      { id: 'img-logo', kind: 'image', file: 'media/c.png', width: 512, height: 512, role: 'logo', tags: ['brand', 'pricing', 'dashboard'] },
    ];
    for (const a of blockedAssets) {
      assert.equal(isEligibleVisualAsset(a), false, `${a.id} must be ineligible`);
      const picked = chooseRepresentation(
        { contentType: 'ui', focalEntity: 'pricing dashboard', representation: { kind: 'image', assetId: a.id } },
        { text: 'pricing dashboard', assets: [a], aspect: 16 / 9 }
      );
      assert.equal(picked.assetId, undefined, `chooseRepresentation must NOT select ${a.id} even when hint.assetId names it`);
    }
  }

  // 6c. planMediaShot: matchedSeg > hint AND frameStyle precedence (userMedia > preferredTreatment > hint > vision.suggestedTreatment)
  {
    const segAsset = {
      id: 'vid-prio',
      kind: 'video',
      duration: 10,
      role: 'screen-recording',
      vision: { suggestedTreatment: 'device-browser' },
      segments: [{ id: 'seg-export', from: 2.2, to: 4.6, label: 'Xuất file MP4 tốc độ cao', suggestedRate: 1.75 }],
    };
    const authoredHint = { in: 0.4, out: 1.8, rate: 0.9, frameStyle: 'editorial' };
    const shotSegWins = planMediaShot(
      { visibleEvent: 'Xuất file MP4 tốc độ cao', representation: { kind: 'video', mediaShot: authoredHint } },
      { asset: segAsset, shotDuration: 3 }
    );
    assert.equal(shotSegWins.in, 2.2, 'matchedSeg must override authored hint.in');
    assert.equal(shotSegWins.out, 4.6, 'matchedSeg must override authored hint.out');
    assert.equal(shotSegWins.rate, 1.75, 'matchedSeg must override authored hint.rate');
    assert.equal(shotSegWins.frameStyle, 'editorial', 'hint.frameStyle must win over vision.suggestedTreatment when userMedia & preferredTreatment unset');

    const assetWithPref = { ...segAsset, preferredTreatment: 'perspective-3d' };
    const shotPrefWins = planMediaShot(
      { visibleEvent: 'Xuất file MP4 tốc độ cao', representation: { kind: 'video', mediaShot: authoredHint } },
      { asset: assetWithPref, shotDuration: 3 }
    );
    assert.equal(shotPrefWins.frameStyle, 'perspective-3d', 'asset.preferredTreatment must win over hint.frameStyle & vision.suggestedTreatment');

    const shotUserWins = planMediaShot(
      { visibleEvent: 'Xuất file MP4 tốc độ cao', userMedia: { frameStyle: 'device-phone' }, representation: { kind: 'video', mediaShot: authoredHint } },
      { asset: assetWithPref, shotDuration: 3 }
    );
    assert.equal(shotUserWins.frameStyle, 'device-phone', 'userMedia.frameStyle must beat asset.preferredTreatment');

    const shotVisionFallback = planMediaShot(
      { visibleEvent: 'Xuất file MP4 tốc độ cao' },
      { asset: segAsset, shotDuration: 3 }
    );
    assert.equal(shotVisionFallback.frameStyle, 'device-browser', 'vision.suggestedTreatment must serve as frameStyle fallback');
  }

  // 7. productHero & productFlow skills in 16:9 and 9:16 (image, video, and mock fallback)
  const palette = { dark: '#0E0E10', accent: '#EF4B3A', paper: '#F2EFE6', electric: '#2B32F2', pop: '#E2FF46' };
  const sampleImages = new Map([
    ['img-wide', { id: 'img-wide', complete: true, naturalWidth: 1280, naturalHeight: 720 }],
    ['img-tall', { id: 'img-tall', complete: true, naturalWidth: 720, naturalHeight: 1280 }],
  ]);
  const sampleVideos = new Map([
    ['vid-demo', { width: 1280, height: 720, duration: 8 }],
  ]);

  for (const skill of ['productHero', 'productFlow']) {
    for (const [w, h] of [[1280, 720], [720, 1280]]) {
      for (const mediaSpec of [
        { assetId: 'img-wide', focus: [0.25, 0.2, 0.45, 0.4] },
        { assetId: 'img-tall', focus: [0.15, 0.25, 0.7, 0.35] },
        { assetId: 'vid-demo', in: 1, out: 6, rate: 1.5, focus: [0.3, 0.25, 0.4, 0.4] },
        { assetId: 'missing-mock', focus: [0.2, 0.2, 0.6, 0.6] },
      ]) {
        const dur = 3.75; // 2 bars at 128 BPM
        const times = [0.15, 1.05, 2.05, 3.15];
        const snaps = times.map(t => {
          const { V, ops } = makeTrackedStudio(w, h, { images: sampleImages, videos: sampleVideos });
          V.kit.drawReelBlock(
            {
              id: `b-${skill}`,
              bar: 3,
              span: 2,
              skill,
              chapter: '02 — Product',
              bg: 'paper',
              text: 'TRẢI NGHIỆM',
              sub: 'từng thao tác mượt mà',
              media: mediaSpec,
            },
            { t, dur, index: 2, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Delyai', tagline: 'AI' }, hud: { show: true } }
          );
          assert.ok(V.R.__bg, `${skill} must set R.__bg`);
          assert.equal(V.R.__layer, '', `${skill} must restore R.__layer`);
          return ops;
        });

        for (let i = 1; i < snaps.length; i++) {
          assert.notDeepEqual(snaps[i - 1], snaps[i], `${skill} (${w}x${h}, ${mediaSpec.assetId}) stalled between t=${times[i - 1]} and t=${times[i]}`);
        }

        // Verify real image/video usage and safe text bounds at mid-late frame
        const { V: vChk, ops: chkOps } = makeTrackedStudio(w, h, { images: sampleImages, videos: sampleVideos });
        vChk.kit.drawReelBlock(
          {
            id: `b-${skill}-chk`,
            bar: 3,
            span: 2,
            skill,
            chapter: '02 — Product',
            bg: 'paper',
            text: 'TRẢI NGHIỆM',
            sub: 'từng thao tác mượt mà',
            media: mediaSpec,
          },
          { t: 2.2, dur, index: 2, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Delyai' }, hud: { show: true } }
        );
        if (mediaSpec.assetId.startsWith('img-')) {
          assert.ok(chkOps.some(op => op[0] === 'drawImage' && op[1] === mediaSpec.assetId), `${skill} must draw loaded image ${mediaSpec.assetId}`);
        } else if (mediaSpec.assetId === 'vid-demo') {
          assert.ok(chkOps.some(op => op[0] === 'drawVideo' && op[1] === 'vid-demo'), `${skill} must draw loaded video vid-demo`);
        }
        const portrait = h > w;
        const minY = portrait ? h * 0.12 : h * 0.08;
        const maxY = portrait ? h * 0.80 : h * 0.92;
        const minX = portrait ? w * 0.06 : 0;
        const maxX = portrait ? w * 0.94 : w;
        for (const op of chkOps.filter(o => o[0] === 'fillText' && o[7] !== 'hud')) {
          assert.ok(op[8] >= minX - 2 && op[9] <= maxX + 2, `${skill} (${w}x${h}) text "${op[1]}" horizontal bbox [${op[8].toFixed(1)}..${op[9].toFixed(1)}] out of safe [${minX}..${maxX}]`);
          assert.ok(op[10] >= minY && op[11] <= maxY, `${skill} (${w}x${h}) text "${op[1]}" vertical bbox [${op[10].toFixed(1)}..${op[11].toFixed(1)}] out of safe [${minY}..${maxY}]`);
        }
      }

      // Check WCAG >= 4.5:1 across all 5 palette backgrounds
      for (const bgKey of ['dark', 'accent', 'paper', 'electric', 'pop']) {
        const { V: vc, ops: cOps } = makeTrackedStudio(w, h, { images: sampleImages, videos: sampleVideos });
        vc.kit.drawReelBlock(
          {
            id: `wcag-${skill}-${bgKey}`,
            bar: 3,
            span: 2,
            skill,
            chapter: '02 — Product',
            bg: bgKey,
            text: 'SẢN PHẨM',
            sub: 'nhanh và chuẩn xác',
            media: { assetId: 'img-wide', focus: [0.2, 0.2, 0.5, 0.5] },
          },
          { t: 1.8, dur: 3.75, index: 2, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Delyai' }, hud: { show: true } }
        );
        for (const op of cOps.filter(o => o[0] === 'fillText' && o[5] >= 0.5)) {
          const cr = blendedContrast(op[6], op[5], palette[bgKey]);
          assert.ok(cr >= 4.5, `${skill} on ${bgKey} (${w}x${h}) text "${op[1]}" contrast ${cr.toFixed(2)} < 4.5`);
        }
      }
    }
  }

  // Verify productHero zooms sourceRect toward focus over time
  {
    const early = makeTrackedStudio(1280, 720, { images: sampleImages });
    const late = makeTrackedStudio(1280, 720, { images: sampleImages });
    const block = {
      id: 'zoom-check',
      bar: 3,
      span: 2,
      skill: 'productHero',
      chapter: '02 — Product',
      bg: 'dark',
      text: 'ZOOM FOCUS',
      media: { assetId: 'img-wide', focus: [0.55, 0.45, 0.3, 0.3], userFocused: true },
    };
    early.V.kit.drawReelBlock(block, { t: 0.1, dur: 3.75, index: 2, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Delyai' }, hud: { show: false } });
    late.V.kit.drawReelBlock(block, { t: 3.2, dur: 3.75, index: 2, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Delyai' }, hud: { show: false } });
    const drawEarly = early.ops.find(op => op[0] === 'drawImage' && op[1] === 'img-wide');
    const drawLate = late.ops.find(op => op[0] === 'drawImage' && op[1] === 'img-wide');
    assert.ok(drawEarly && drawLate, 'productHero must emit drawImage ops');
    // drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh) -> sw is index 4
    assert.ok(drawLate[4] < drawEarly[4], `productHero must zoom into focus (early sw=${drawEarly[4]}, late sw=${drawLate[4]})`);
  }

  // Verify productFlow draws >= 2 distinct slices across beats
  {
    const flowSnap = makeTrackedStudio(1280, 720, { images: sampleImages });
    flowSnap.V.kit.drawReelBlock(
      {
        id: 'flow-check',
        bar: 5,
        span: 2,
        skill: 'productFlow',
        chapter: '05 — Flow',
        bg: 'dark',
        text: 'QUY TRÌNH',
        media: { assetId: 'img-wide', focus: [0.25, 0.25, 0.45, 0.45] },
      },
      { t: 2.8, dur: 3.75, index: 4, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Delyai' }, hud: { show: false } }
    );
    const drawOps = flowSnap.ops.filter(op => op[0] === 'drawImage' && op[1] === 'img-wide');
    assert.equal(drawOps.length, 1, `productFlow must render 1 clean full-frame showcase (got ${drawOps.length})`);
    assert.ok(flowSnap.ops.some(op => op[0] === 'fillText' && op[1] === '01'), 'productFlow must render explanation card 01 alongside full frame');
  }

  // Verify compileReelPlan + fallback plan with 2 usable media assets includes productHero + productFlow
  {
    const fb = buildFallbackReelPlan({
      brandName: 'Delyai',
      duration: 30,
      assets: [
        { id: 'upload-1-image', kind: 'image', role: 'screenshot', file: 'media/a.png', width: 1280, height: 720 },
        { id: 'upload-2-video', kind: 'video', role: 'screen-recording', file: 'media/b.mp4', width: 1280, height: 720, duration: 8 },
      ],
    });
    const compiled = compileReelPlan(fb, {
      duration: 30,
      format: 'youtube',
      assets: [
        { id: 'upload-1-image', kind: 'image', role: 'screenshot', file: 'media/a.png', width: 1280, height: 720 },
        { id: 'upload-2-video', kind: 'video', role: 'screen-recording', file: 'media/b.mp4', width: 1280, height: 720, duration: 8 },
      ],
    });
    assert.ok(compiled.body.includes('productHero') && compiled.body.includes('productFlow'));
  }

  // 8. Regression checks: no stage layout jump across t=0.01/0.06/0.14 with 2-line text + sub, plus ultra-short video (<0.2s) clamp
  {
    const checkTimes = [0.01, 0.06, 0.14];
    for (const [w, h] of [[1280, 720], [720, 1280]]) {
      const heroYPositions = [];
      const flowRailYs = [];
      for (const t of checkTimes) {
        const heroSnap = makeTrackedStudio(w, h, { images: sampleImages });
        heroSnap.V.kit.drawReelBlock(
          {
            id: 'hero-stable',
            bar: 1,
            span: 2,
            skill: 'productHero',
            chapter: '01 — Hero',
            bg: 'dark',
            text: 'TRẢI NGHIỆM\nNHANH GỌN',
            sub: 'không bị nhảy bố cục khi sub xuất hiện',
            media: { assetId: 'img-wide', focus: [0.2, 0.2, 0.6, 0.6] },
          },
          { t, dur: 3.75, index: 0, blockCount: 4, totalBars: 8, bpm: 128, palette, brand: { name: 'Delyai' }, hud: { show: false } }
        );
        const heroDraw = heroSnap.ops.find(op => op[0] === 'drawImage' && op[1] === 'img-wide');
        assert.ok(heroDraw, `productHero (${w}x${h}) at t=${t} must draw image`);
        heroYPositions.push([heroDraw[6], heroDraw[8]]); // [dy, dh]

        const flowSnap = makeTrackedStudio(w, h, { images: sampleImages });
        flowSnap.V.kit.drawReelBlock(
          {
            id: 'flow-stable',
            bar: 2,
            span: 2,
            skill: 'productFlow',
            chapter: '02 — Flow',
            bg: 'dark',
            text: 'QUY TRÌNH\nBA BƯỚC',
            sub: 'vị trí các slice cố định từ t=0',
            media: { assetId: 'img-wide', focus: [0.2, 0.2, 0.6, 0.6] },
          },
          { t, dur: 3.75, index: 1, blockCount: 4, totalBars: 8, bpm: 128, palette, brand: { name: 'Delyai' }, hud: { show: false } }
        );
        const flowDraw = flowSnap.ops.find(op => op[0] === 'drawImage' && op[1] === 'img-wide');
        assert.ok(flowDraw, `productFlow (${w}x${h}) at t=${t} must draw full-frame image`);
        flowRailYs.push([flowDraw[6], flowDraw[8]]);
      }
      assert.deepEqual(heroYPositions[0], heroYPositions[1], `productHero (${w}x${h}) stage jumped between t=0.01 and t=0.06`);
      assert.deepEqual(heroYPositions[1], heroYPositions[2], `productHero (${w}x${h}) stage jumped between t=0.06 and t=0.14`);
      assert.deepEqual(flowRailYs[0], flowRailYs[1], `productFlow (${w}x${h}) stage jumped between t=0.01 and t=0.06`);
      assert.deepEqual(flowRailYs[1], flowRailYs[2], `productFlow (${w}x${h}) stage jumped between t=0.06 and t=0.14`);
    }

    // 9. Verify full-frame preservation (no blind crop) + interactive callout anchor + split showcase cards
    const interactiveSnap = makeTrackedStudio(1280, 720, { images: sampleImages });
    interactiveSnap.V.kit.drawReelBlock(
      {
        id: 'flow-interactive',
        bar: 1,
        span: 2,
        skill: 'productFlow',
        chapter: '02 — Demo',
        bg: 'dark',
        text: 'TÍNH NĂNG CHÍNH',
        sub: 'Tự động hóa · Xuất 60fps',
        media: {
          assetId: 'img-wide',
          fit: 'contain',
          anchors: [
            { id: 'a1', kind: 'cta', label: 'Nút xuất 60fps', rect: { x: 0.7, y: 0.15, w: 0.22, h: 0.12 } },
            { id: 'a2', kind: 'metric', label: 'Tốc độ 0.8s', rect: { x: 0.12, y: 0.45, w: 0.3, h: 0.2 } },
          ],
        },
      },
      { t: 1.2, dur: 3.75, index: 1, blockCount: 4, totalBars: 8, bpm: 128, palette, brand: { name: 'Delyai' }, hud: { show: false } }
    );
    const fullDraw = interactiveSnap.ops.find(op => op[0] === 'drawImage' && op[1] === 'img-wide');
    assert.ok(fullDraw, 'productFlow must draw img-wide');
    assert.deepEqual(fullDraw.slice(2, 6), [0, 0, 1280, 720], 'Default contain fit must preserve 100% of source image without blind cropping');
    assert.ok(interactiveSnap.ops.some(op => op[0] === 'fillText' && op[1] === '01'), 'productFlow must render numbered split-showcase card 01');
    assert.ok(interactiveSnap.ops.some(op => op[0] === 'fillText' && op[1].includes('Nút xuất 60fps')), 'productFlow must render anchor callout label');

    const tinyVideos = new Map([['vid-tiny', { width: 1280, height: 720, duration: 0.12 }]]);
    const tinySnap = makeTrackedStudio(1280, 720, { videos: tinyVideos });
    tinySnap.V.kit.drawReelBlock(
      {
        id: 'tiny-vid-check',
        bar: 1,
        span: 1,
        skill: 'productHero',
        chapter: '01 — Tiny',
        bg: 'paper',
        text: 'CLIP NGẮN',
        media: { assetId: 'vid-tiny', in: 0, out: 3, rate: 1 },
      },
      { t: 0.05, dur: 1.5, index: 0, blockCount: 2, totalBars: 2, bpm: 128, palette, brand: { name: 'Delyai' }, hud: { show: false } }
    );
    assert.ok(tinySnap.ops.some(op => op[0] === 'drawVideo' && op[1] === 'vid-tiny'), 'Ultra-short (<0.2s) video must draw without exceeding duration bounds');
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log('✔ selftest-media-demo-fixes passed');
