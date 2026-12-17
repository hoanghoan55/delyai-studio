#!/usr/bin/env node
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createReelKit } from '../web/visual-kit-reel.js';

// Mock 2D context + Studio V to verify deterministic drawing, Vietnamese text, and pixel activity
function makeMockStudio(w = 1280, h = 720, { images = null, withDrawImage = true, withBgHelper = false, withGetImage = true } = {}) {
  const ops = [];
  const stack = [];
  let font = '16px sans-serif';
  let globalAlpha = 1;
  let fillStyle = '#000000';
  let strokeStyle = '#000000';
  let lineWidth = 1;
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
    save() { stack.push({ font, globalAlpha, fillStyle, strokeStyle, lineWidth }); ops.push(['save']); },
    restore() {
      const s = stack.pop();
      if (s) ({ font, globalAlpha, fillStyle, strokeStyle, lineWidth } = s);
      ops.push(['restore']);
    },
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    moveTo(x, y) { ops.push(['moveTo', +x.toFixed(2), +y.toFixed(2)]); },
    lineTo(x, y) { ops.push(['lineTo', +x.toFixed(2), +y.toFixed(2)]); },
    arc(x, y, r, s, e) { ops.push(['arc', +x.toFixed(2), +y.toFixed(2), +r.toFixed(2), +(s || 0).toFixed(2), +(e || 0).toFixed(2)]); },
    rect(x, y, rw, rh) { ops.push(['rect', +x.toFixed(2), +y.toFixed(2), +rw.toFixed(2), +rh.toFixed(2)]); },
    roundRect(x, y, rw, rh) { ops.push(['roundRect', +x.toFixed(2), +y.toFixed(2), +rw.toFixed(2), +rh.toFixed(2)]); },
    fill() { ops.push(['fill', this.fillStyle]); },
    stroke() { ops.push(['stroke', this.strokeStyle]); },
    clip() { ops.push(['clip']); },
    fillRect(x, y, rw, rh) { ops.push(['fillRect', +x.toFixed(2), +y.toFixed(2), +rw.toFixed(2), +rh.toFixed(2), this.fillStyle]); },
    strokeRect(x, y, rw, rh) { ops.push(['strokeRect', +x.toFixed(2), +y.toFixed(2), +rw.toFixed(2), +rh.toFixed(2)]); },
    fillText(s, x, y) { ops.push(['fillText', String(s), Math.round(x), Math.round(y), this.font, +this.globalAlpha.toFixed(3), this.fillStyle]); },
    strokeText(s, x, y) { ops.push(['strokeText', String(s), Math.round(x), Math.round(y)]); },
    measureText(s) {
      const m = /(\d+(?:\.\d+)?)px/.exec(String(font));
      const sz = m ? parseFloat(m[1]) : 16;
      return { width: String(s).length * sz * 0.48 };
    },
    translate(x, y) { ops.push(['translate', +x.toFixed(2), +y.toFixed(2)]); },
    rotate(a) { ops.push(['rotate', +a.toFixed(4)]); },
    scale(sx, sy) { ops.push(['scale', +sx.toFixed(4), +sy.toFixed(4)]); },
    setTransform() {},
    setLineDash() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  if (withDrawImage) {
    ctx.drawImage = (img, ...args) => {
      ops.push(['drawImage', img?.id || 'img', ...args.map(v => +Number(v).toFixed(2))]);
    };
  }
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
  const V = {
    R,
    ops,
    used(name) { ops.push(['used', name]); },
    images: images || new Map(),
    ...(withGetImage ? { getImage(id) { return this.images.get(id) || null; } } : {}),
  };
  V.kit = createReelKit(V, () => ({}));
  return V;
}

const palette = { dark: '#0E0E10', accent: '#EF4B3A', paper: '#F2EFE6', electric: '#2B32F2', pop: '#E2FF46' };

// 1. Core 4 skills animate continuously across 16:9 and 9:16 with HUD
for (const [w, h] of [[1280, 720], [720, 1280]]) {
  for (const skill of ['logoBurst', 'kineticWord', 'shapeMorph', 'outroLockup']) {
    const vStart = makeMockStudio(w, h);
    const block = {
      id: `b-${skill}`,
      bar: 1,
      span: 1,
      skill,
      chapter: '01 — Identity',
      bg: 'accent',
      text: 'CLAUDE CODE',
      sub: 'trợ lý lập trình',
    };
    vStart.kit.drawReelBlock(block, {
      t: 0.1,
      dur: 1.875,
      index: 0,
      blockCount: 8,
      totalBars: 8,
      bpm: 128,
      palette,
      brand: { name: 'Claude Code', tagline: 'trợ lý lập trình' },
      hud: { label: 'CLAUDE · 2026', show: true },
    });

    const vMid = makeMockStudio(w, h);
    vMid.kit.drawReelBlock(block, {
      t: 0.9,
      dur: 1.875,
      index: 0,
      blockCount: 8,
      totalBars: 8,
      bpm: 128,
      palette,
      brand: { name: 'Claude Code', tagline: 'trợ lý lập trình' },
      hud: { label: 'CLAUDE · 2026', show: true },
    });

    const vLate = makeMockStudio(w, h);
    vLate.kit.drawReelBlock(block, {
      t: 1.65,
      dur: 1.875,
      index: 0,
      blockCount: 8,
      totalBars: 8,
      bpm: 128,
      palette,
      brand: { name: 'Claude Code', tagline: 'trợ lý lập trình' },
      hud: { label: 'CLAUDE · 2026', show: true },
    });

    assert.notDeepEqual(vStart.ops, vMid.ops, `Skill ${skill} (${w}x${h}) must animate between t=0.1s and t=0.9s`);
    assert.notDeepEqual(vMid.ops, vLate.ops, `Skill ${skill} (${w}x${h}) must animate between t=0.9s and t=1.65s`);
    assert.ok(vMid.ops.some(op => op[0] === 'fillText' && op[1].includes('128 BPM')), `HUD must render 128 BPM indicator in ${skill}`);
    assert.ok(vMid.ops.some(op => op[0] === 'fillText' && op[1].includes('60 FPS')), `HUD must render timecode FPS in ${skill}`);
    assert.ok(vMid.R.__bg, `V.R.__bg must be set after painting background in ${skill}`);
    assert.equal(vMid.R.__layer, '', `V.R.__layer must be restored after drawReelBlock in ${skill}`);
  }
}

// 2. kineticWord typography contract: Barlow Condensed Bold >= 12% short side, Be Vietnam Pro subline, fits W * 0.88
{
  const v = makeMockStudio(1280, 720);
  v.kit.drawReelBlock(
    { id: 'kw', bar: 2, span: 1, skill: 'kineticWord', chapter: '01 — Identity', bg: 'dark', text: 'ĐỘT PHÁ', sub: 'chuyển động sắc nét' },
    { t: 0.75, dur: 1.875, index: 1, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: true } }
  );
  const textOps = v.ops.filter(op => op[0] === 'fillText');
  const mainOp = textOps.find(op => op[1].includes('ĐỘT PHÁ'));
  assert.ok(mainOp, 'kineticWord must draw Vietnamese NFC headline');
  assert.match(mainOp[4], /Barlow Condensed/, 'kineticWord headline must use Barlow Condensed');
  const pxMatch = /(\d+(?:\.\d+)?)px/.exec(mainOp[4]);
  assert.ok(pxMatch && parseFloat(pxMatch[1]) >= 720 * 0.12, `Headline font size must be >= 12% of short side (got ${pxMatch?.[1]})`);
  const subOp = textOps.find(op => op[1].includes('chuyển động sắc nét'));
  assert.ok(subOp, 'kineticWord must draw Vietnamese NFC subline');
  assert.match(subOp[4], /Be Vietnam Pro/, 'kineticWord subline must use Be Vietnam Pro');
}

// 3. drawMotionSmear emits trailing ghost translates before sharp main draw
{
  const v = makeMockStudio(1280, 720);
  let calls = 0;
  v.kit.drawMotionSmear(v.R.ctx, () => { calls++; v.R.ctx.fillRect(0, 0, 20, 20); }, { vx: 40, vy: -10, samples: 5 });
  assert.equal(calls, 6, 'drawMotionSmear with 5 samples must draw 5 ghosts + 1 sharp main draw');
  const translates = v.ops.filter(op => op[0] === 'translate');
  assert.ok(translates.some(op => op[1] < 0 && op[2] > 0), 'Trailing ghosts must offset along (-vx, -vy)');
}

// 4. drawReelHud respects hud.show === false and sets/restores R.__layer = 'hud'
{
  const vHidden = makeMockStudio(1280, 720);
  vHidden.kit.drawReelHud({ t: 0.5, dur: 1.875, bpm: 128, block: { bar: 1, chapter: '01' }, totalBars: 8, brand: { name: 'Test' }, hud: { show: false } });
  assert.equal(vHidden.ops.length, 0, 'drawReelHud must skip drawing when hud.show === false');

  const vLayer = makeMockStudio(1280, 720);
  let seenLayer = null;
  const origFillText = vLayer.R.ctx.fillText.bind(vLayer.R.ctx);
  vLayer.R.ctx.fillText = (...args) => {
    if (!seenLayer) seenLayer = vLayer.R.__layer;
    return origFillText(...args);
  };
  vLayer.kit.drawReelHud({ t: 0.5, dur: 1.875, bpm: 128, block: { bar: 2, span: 1, chapter: '02 — Motion' }, totalBars: 8, brand: { name: 'Claude' }, hud: { label: 'CLAUDE', show: true }, ink: '#F2EFE6' });
  assert.equal(seenLayer, 'hud', 'drawReelHud must set R.__layer = "hud" while drawing');
  assert.equal(vLayer.R.__layer, '', 'drawReelHud must restore previous R.__layer');
  assert.ok(vLayer.ops.some(op => op[0] === 'fillText' && op[1].includes('BAR 2/8')));
}

// 5. drawReelTransition draws only inside final 0.35 beat and wraps in R.__layer = 'fx'
{
  const vEarly = makeMockStudio(1280, 720);
  vEarly.kit.drawReelTransition({ t: 0.5, dur: 1.875, beat: 60 / 128, style: 'wipe', nextBgHex: '#2B32F2' });
  assert.equal(vEarly.ops.length, 0, 'Transition must not draw outside final 0.35 beat');

  const styles = ['wipe', 'iris', 'flash'];
  const outputs = styles.map(style => {
    const vt = makeMockStudio(1280, 720);
    vt.kit.drawReelTransition({ t: 1.80, dur: 1.875, beat: 60 / 128, style, nextBgHex: '#2B32F2' });
    assert.ok(vt.ops.length > 0, `Transition style ${style} must draw inside final 0.35 beat`);
    assert.equal(vt.R.__layer, '', 'drawReelTransition must restore R.__layer');
    return vt.ops;
  });
  assert.notDeepEqual(outputs[0], outputs[1], 'wipe and iris transitions must differ');
  assert.notDeepEqual(outputs[1], outputs[2], 'iris and flash transitions must differ');
}

// 6. logoBurst & outroLockup use loaded logoAssetId when present and fall back to starburst when missing
{
  const logoMap = new Map([['upload-logo', { id: 'upload-logo', complete: true, naturalWidth: 256, naturalHeight: 256 }]]);
  for (const skill of ['logoBurst', 'outroLockup']) {
    const vWithLogo = makeMockStudio(1280, 720, { images: logoMap });
    vWithLogo.kit.drawReelBlock(
      { id: 'b-logo', bar: 1, span: 1, skill, chapter: '01 — Identity', bg: 'dark', text: 'CLAUDE', params: { logoAssetId: 'upload-logo' } },
      { t: 0.8, dur: 1.875, index: 0, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: true } }
    );
    assert.ok(vWithLogo.ops.some(op => op[0] === 'drawImage' && op[1] === 'upload-logo'), `${skill} must draw loaded logoAssetId via drawImage`);

    const vNoLogo = makeMockStudio(1280, 720);
    vNoLogo.kit.drawReelBlock(
      { id: 'b-nologo', bar: 1, span: 1, skill, chapter: '01 — Identity', bg: 'dark', text: 'CLAUDE', params: {} },
      { t: 0.8, dur: 1.875, index: 0, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: true } }
    );
    assert.ok(!vNoLogo.ops.some(op => op[0] === 'drawImage'), `${skill} without logoAssetId must fall back to abstract starburst`);
    assert.ok(vNoLogo.ops.some(op => op[0] === 'lineTo'), `${skill} fallback starburst must draw radial geometry`);
  }
}

// 7. Integration with MotionVisualKit and compileReelPlan
{
  const { MotionVisualKit } = await import('../web/visual-kit.js');
  const { compileReelPlan } = await import('../src/reel/compiler.mjs');
  const { buildFallbackReelPlan } = await import('../src/reel/schema.mjs');

  const vKitStudio = makeMockStudio(1280, 720, { withBgHelper: true });
  vKitStudio.eventElapsed = () => 0;
  vKitStudio.kit = new MotionVisualKit(vKitStudio);
  assert.equal(typeof vKitStudio.kit.drawReelBlock, 'function', 'MotionVisualKit must expose drawReelBlock');
  assert.equal(typeof vKitStudio.kit.drawReelHud, 'function', 'MotionVisualKit must expose drawReelHud');
  assert.equal(typeof vKitStudio.kit.drawMotionSmear, 'function', 'MotionVisualKit must expose drawMotionSmear');
  assert.equal(typeof vKitStudio.kit.drawReelTransition, 'function', 'MotionVisualKit must expose drawReelTransition');

  const plan = buildFallbackReelPlan({ brandName: 'Claude Code', tagline: 'Terminal AI', duration: 15 });
  const compiled = compileReelPlan(plan, { format: 'youtube', fps: 30, assets: [] });
  assert.doesNotThrow(() => new vm.Script(compiled.project, { filename: 'compiled-reel.js' }));
  const sandbox = { V: vKitStudio };
  const exports = vm.runInNewContext(`${compiled.project}\n;({ PROJECT, SCENES });`, sandbox, { filename: 'compiled-reel.js' });
  assert.equal(exports.SCENES.length, plan.blocks.length);
  exports.SCENES[0].draw(0.5);
  exports.SCENES[1].draw(0.5);
  exports.SCENES[3].draw(0.5);
  exports.SCENES[exports.SCENES.length - 1].draw(0.5);
  assert.ok(vKitStudio.ops.some(op => op[0] === 'fillText' && op[1].includes('128 BPM')));
  assert.ok(vKitStudio.R.__bg, 'R.bg helper must populate V.R.__bg');
}

// 8. Round 1 Contrast, Portrait Lockup Clearance, BAR Clamping, V.images Map-Only Lookup, and nextBgHex Resolution
{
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

  // Verify blended contrast >= 4.5:1 on settled text in shapeMorph, outroLockup, and drawReelHud over #EF4B3A & #2B32F2
  for (const bgKey of ['accent', 'electric']) {
    const bgHex = palette[bgKey];
    for (const skill of ['shapeMorph', 'outroLockup']) {
      const vc = makeMockStudio(1280, 720);
      vc.kit.drawReelBlock(
        { id: `c-${skill}`, bar: 1, span: 1, skill, chapter: '03 — Contrast', bg: bgKey, text: 'ĐỘT PHÁ', sub: 'sắc nét' },
        { t: 1.35, dur: 1.875, index: 0, blockCount: 1, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { label: 'CLAUDE', show: true } }
      );
      for (const op of vc.ops.filter(o => o[0] === 'fillText')) {
        const cr = blendedContrast(op[6], op[5], bgHex);
        assert.ok(cr >= 4.5, `${skill} text "${op[1]}" over ${bgHex} contrast ${cr.toFixed(2)} < 4.5`);
      }
    }
  }

  // Verify drawReelBlock rejects low-contrast explicit block.ink / block.params.ink
  const vBadInk = makeMockStudio(1280, 720);
  vBadInk.kit.drawReelBlock(
    { id: 'bad-ink', bar: 2, span: 1, skill: 'kineticWord', chapter: '02 — Contrast', bg: 'accent', ink: '#F25544', text: 'TEST' },
    { t: 0.9, dur: 1.875, index: 1, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: false } }
  );
  const headlineOp = vBadInk.ops.find(op => op[0] === 'fillText' && op[1] === 'TEST');
  assert.ok(headlineOp && blendedContrast(headlineOp[6], headlineOp[5], palette.accent) >= 4.5, 'Low-contrast explicit ink must fall back to >= 4.5:1 ink');

  // Verify outroLockup portrait (720x1280) with 2-line headline leaves clear gap below mark/orbital ring
  const vPort = makeMockStudio(720, 1280);
  vPort.kit.drawReelBlock(
    { id: 'outro-port', bar: 8, span: 1, skill: 'outroLockup', chapter: '08 — Fin', bg: 'accent', text: 'CLAUDE\nSTUDIO PRO', sub: 'trợ lý lập trình AI' },
    { t: 1.35, dur: 1.875, index: 7, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: true } }
  );
  // Find the orbital ring arc (radius ~ S * 0.068 * 1.35..1.51 = 66..74px)
  const markRing = vPort.ops.find(op => op[0] === 'arc' && op[1] === 360 && op[3] >= 55 && op[3] <= 90);
  assert.ok(markRing, 'Portrait outroLockup must draw orbital mark ring');
  const markBottomY = markRing[2] + markRing[3];
  const line0 = vPort.ops.find(op => op[0] === 'fillText' && op[1] === 'CLAUDE');
  assert.ok(line0, 'Portrait outroLockup must draw line 0 of 2-line title');
  const titleFontPx = parseFloat(/(\d+(?:\.\d+)?)px/.exec(line0[4])[1]);
  const titleTopY = line0[3] - titleFontPx * 0.5;
  assert.ok(markBottomY < titleTopY, `Portrait mark bottom (${markBottomY.toFixed(1)}) must stay strictly above 2-line title top (${titleTopY.toFixed(1)})`);

  // Verify BAR n/N clamping at t = dur (no bar overflow)
  const vEndBar = makeMockStudio(1280, 720);
  vEndBar.kit.drawReelHud({ t: 1.875, dur: 1.875, bpm: 128, block: { bar: 1, span: 1, chapter: '01' }, totalBars: 8, hud: { show: true } });
  assert.ok(vEndBar.ops.some(op => op[0] === 'fillText' && op[1] === 'BAR 1/8'), 't === dur on span=1 bar=1 must stay BAR 1/8');

  const vSpan2End = makeMockStudio(1280, 720);
  vSpan2End.kit.drawReelHud({ t: 3.75, dur: 3.75, bpm: 128, block: { bar: 3, span: 2, chapter: '02' }, totalBars: 8, hud: { show: true } });
  assert.ok(vSpan2End.ops.some(op => op[0] === 'fillText' && op[1] === 'BAR 4/8'), 't === dur on span=2 bar=3 must clamp to BAR 4/8');

  // Verify production V.images Map-only lookup (no V.getImage) works for logoBurst & outroLockup
  const mapOnly = new Map([['upload-logo', { id: 'upload-logo', complete: true, naturalWidth: 256, naturalHeight: 256 }]]);
  for (const skill of ['logoBurst', 'outroLockup']) {
    const vMapOnly = makeMockStudio(1280, 720, { images: mapOnly, withGetImage: false });
    vMapOnly.kit.drawReelBlock(
      { id: `map-${skill}`, bar: 1, span: 1, skill, chapter: '01', bg: 'dark', text: 'CLAUDE', params: { logoAssetId: 'upload-logo' } },
      { t: 0.9, dur: 1.875, index: 0, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: true } }
    );
    assert.ok(vMapOnly.ops.some(op => op[0] === 'drawImage' && op[1] === 'upload-logo'), `${skill} must resolve logoAssetId from V.images Map without V.getImage`);
  }

  // Verify context.nextBgHex palette key resolves to hex color in transition
  const vTransKey = makeMockStudio(1280, 720);
  vTransKey.kit.drawReelBlock(
    { id: 'tr-key', bar: 1, span: 1, skill: 'kineticWord', chapter: '01', bg: 'dark', text: 'CUT', params: { transition: 'wipe' } },
    { t: 1.80, dur: 1.875, index: 0, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: false }, nextBgHex: 'paper' }
  );
  assert.ok(vTransKey.ops.some(op => op[0] === 'fill' && op[1] === palette.paper), 'nextBgHex palette key "paper" must resolve to #F2EFE6');
}

console.log('✔ selftest-reel-skills-phase1 passed');
