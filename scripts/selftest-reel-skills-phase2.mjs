#!/usr/bin/env node
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createReelKit } from '../web/visual-kit-reel.js';

// 1. Exact task-brief test harness (non-transforming simple mock)
function runSkillAt(skill, w, h, t, extra = {}) {
  const ops = [];
  const ctx = {
    canvas: { width: w, height: h },
    save() {}, restore() {}, beginPath() {}, closePath() {},
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    arc(x, y, r, s, e) { ops.push(['arc', Math.round(x), Math.round(y), Math.round(r), +(s || 0).toFixed(2), +(e || 0).toFixed(2)]); },
    rect() {}, roundRect() {}, fill() {}, stroke() {}, clip() {},
    fillRect(x, y, rw, rh) { ops.push(['fillRect', Math.round(x), Math.round(y), Math.round(rw), Math.round(rh)]); },
    strokeRect() {},
    fillText(s, x, y) { ops.push(['fillText', String(s), Math.round(x), Math.round(y)]); },
    strokeText() {},
    measureText(s) { return { width: String(s).length * 16 }; },
    translate() {}, rotate() {}, scale() {}, setTransform() {}, setLineDash() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  const R = { ctx, W: w, H: h, S: Math.min(w, h), U: Math.min(w, h) / 100, TAU: Math.PI * 2, clamp: (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)) };
  const V = { R, ops, used() {}, getImage() { return null; } };
  V.kit = createReelKit(V, () => ({}));
  const palette = { dark: '#0E0E10', accent: '#EF4B3A', paper: '#F2EFE6', electric: '#2B32F2', pop: '#E2FF46' };
  V.kit.drawReelBlock(
    { id: `b-${skill}`, bar: 3, span: 1, skill, chapter: '03 — Motion', bg: 'paper', text: 'NHANH. GỌN. CHUẨN.', sub: 'sáu đường cong', params: { words: ['NHANH', 'GỌN', 'CHUẨN.'], statValue: 98, statSuffix: '%' }, ...extra },
    { t, dur: 1.875, index: 2, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude', tagline: 'AI' }, hud: { show: true } }
  );
  return ops;
}

const PHASE2_SKILLS = ['wordSwap', 'bigStat', 'easingLines', 'patternField', 'pointCloud3D'];

for (const skill of PHASE2_SKILLS) {
  for (const [w, h] of [[1280, 720], [720, 1280]]) {
    const a = runSkillAt(skill, w, h, 0.15);
    const b = runSkillAt(skill, w, h, 1.15);
    assert.ok(a.length > 10 && b.length > 10, `${skill} at ${w}x${h} must draw geometry`);
    assert.notDeepEqual(a, b, `${skill} at ${w}x${h} must animate between 0.15s and 1.15s`);
    // Ensure all text stays inside safe horizontal bounds [0..w]
    for (const op of b.filter(o => o[0] === 'fillText')) {
      assert.ok(op[2] >= 0 && op[2] <= w, `${skill} text x=${op[2]} out of bounds for width ${w}`);
    }
  }
}

// 2. Transform-aware, state-tracking mock Studio for deep Phase-2 verification
function makeTrackedStudio(w = 1280, h = 720, { withBgHelper = false } = {}) {
  const ops = [];
  const stack = [];
  let font = '16px sans-serif';
  let globalAlpha = 1;
  let fillStyle = '#000000';
  let strokeStyle = '#000000';
  let lineWidth = 1;
  let textAlign = 'left';
  let textBaseline = 'alphabetic';
  let m = [1, 0, 0, 1, 0, 0]; // a, b, c, d, e, f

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
    fill() { ops.push(['fill', this.fillStyle, +this.globalAlpha.toFixed(3), R.__layer]); },
    stroke() { ops.push(['stroke', this.strokeStyle, +this.globalAlpha.toFixed(3), R.__layer]); },
    clip() {},
    fillRect(x, y, rw, rh) { const [px, py] = tfPt(x, y); ops.push(['fillRect', +px.toFixed(1), +py.toFixed(1), +rw.toFixed(1), +rh.toFixed(1), this.fillStyle, +this.globalAlpha.toFixed(3), R.__layer]); },
    strokeRect(x, y, rw, rh) { ops.push(['strokeRect', +x.toFixed(1), +y.toFixed(1), +rw.toFixed(1), +rh.toFixed(1), R.__layer]); },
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
  const V = { R, ops, used(name) { ops.push(['used', name]); }, getImage() { return null; } };
  V.kit = createReelKit(V, () => ({}));
  return V;
}

const palette = { dark: '#0E0E10', accent: '#EF4B3A', paper: '#F2EFE6', electric: '#2B32F2', pop: '#E2FF46' };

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

// 3. Continuous motion (no >=0.5s stall), R.__bg, R.__layer restoration, HUD bounds, and WCAG >= 4.5:1 across all 5 palette backgrounds
for (const skill of PHASE2_SKILLS) {
  for (const [w, h] of [[1280, 720], [720, 1280]]) {
    const times = [0.15, 0.65, 1.15, 1.65];
    const snaps = times.map(t => {
      const v = makeTrackedStudio(w, h, { withBgHelper: true });
      v.kit.drawReelBlock(
        { id: `b-${skill}`, bar: 2, span: 1, skill, chapter: '04 — Systems', bg: 'paper', text: 'NHANH. GỌN.\nCHUẨN.', sub: 'sáu đường cong mượt mà' },
        { t, dur: 1.875, index: 1, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude', tagline: 'AI' }, hud: { show: true } }
      );
      assert.ok(v.R.__bg, `${skill} (${w}x${h}) must set R.__bg`);
      assert.equal(v.R.__layer, '', `${skill} (${w}x${h}) must restore R.__layer`);
      return v.ops;
    });
    for (let i = 1; i < snaps.length; i++) {
      assert.notDeepEqual(snaps[i - 1], snaps[i], `${skill} (${w}x${h}) stalled between t=${times[i - 1]}s and t=${times[i]}s`);
    }

    // Check settled text bounds at mid-late t = 1.25s
    const vmCheck = makeTrackedStudio(w, h, { withBgHelper: true });
    vmCheck.kit.drawReelBlock(
      { id: `b-${skill}-chk`, bar: 2, span: 1, skill, chapter: '04 — Systems', bg: 'paper', text: 'NHANH. GỌN.\nCHUẨN.', sub: 'sáu đường cong mượt mà', params: { statValue: 98, statSuffix: '%' } },
      { t: 1.25, dur: 1.875, index: 1, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: true } }
    );
    const portrait = h > w;
    const minY = portrait ? h * 0.12 : h * 0.08;
    const maxY = portrait ? h * 0.80 : h * 0.92;
    const minX = portrait ? w * 0.06 : 0;
    const maxX = portrait ? w * 0.94 : w;
    for (const op of vmCheck.ops.filter(o => o[0] === 'fillText' && o[7] !== 'hud')) {
      assert.ok(op[8] >= minX - 2 && op[9] <= maxX + 2, `${skill} (${w}x${h}) text "${op[1]}" horizontal bbox [${op[8].toFixed(1)}..${op[9].toFixed(1)}] exceeds [${minX}..${maxX}]`);
      assert.ok(op[10] >= minY && op[11] <= maxY, `${skill} (${w}x${h}) text "${op[1]}" vertical bbox [${op[10].toFixed(1)}..${op[11].toFixed(1)}] intrudes into UI safe zone [${minY}..${maxY}]`);
    }
  }

  for (const bgKey of ['dark', 'accent', 'paper', 'electric', 'pop']) {
    const vc = makeTrackedStudio(1280, 720);
    vc.kit.drawReelBlock(
      { id: `wcag-${skill}-${bgKey}`, bar: 2, span: 1, skill, chapter: '04 — Check', bg: bgKey, text: '60 FPS', sub: 'chuẩn từng khung hình' },
      { t: 1.25, dur: 1.875, index: 1, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: true } }
    );
    for (const op of vc.ops.filter(o => o[0] === 'fillText' && o[5] >= 0.5)) {
      const cr = blendedContrast(op[6], op[5], palette[bgKey]);
      assert.ok(cr >= 4.5, `${skill} on ${bgKey} text "${op[1]}" contrast ${cr.toFixed(2)} < 4.5`);
    }
  }
}

// 4. Skill-specific behavioral contracts
// 4a. wordSwap: beat-synced rapid swap across beats, vertical smear, accent dot on final word
{
  const words = ['KHÔNG', 'BAO', 'GIỜ', 'TUYẾN TÍNH.'];
  const seenWords = [];
  for (const t of [0.12, 0.58, 1.05, 1.55]) {
    const v = makeTrackedStudio(1280, 720);
    v.kit.drawReelBlock(
      { id: 'ws', bar: 5, span: 1, skill: 'wordSwap', chapter: '06 — Kinetic', bg: 'pop', text: words.join(' '), params: { words } },
      { t, dur: 1.875, index: 4, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: false } }
    );
    const texts = v.ops.filter(o => o[0] === 'fillText').map(o => o[1]);
    assert.ok(texts.length > 0, `wordSwap at t=${t} must render text`);
    const primary = v.ops.find(o => o[0] === 'fillText' && /Barlow Condensed/.test(o[4]) && o[5] >= 0.8);
    assert.ok(primary, `wordSwap at t=${t} must render Barlow Condensed primary text`);
    seenWords.push(primary[1]);
  }
  assert.ok(new Set(seenWords).size >= 3, `wordSwap must swap across beats (saw: ${seenWords.join(', ')})`);
  assert.ok(seenWords[3].includes('TUYẾN TÍNH'), `wordSwap final beat should display final word (got ${seenWords[3]})`);
}

// 4b. bigStat: animates numeric counter monotonically from schema text ('60 FPS') and params.statValue / params.value
{
  const extractMaxNum = ops => {
    let best = -1;
    for (const op of ops.filter(o => o[0] === 'fillText' && /Barlow Condensed/.test(o[4]))) {
      const m = /(\d+(?:\.\d+)?)/.exec(op[1]);
      if (m) best = Math.max(best, parseFloat(m[1]));
    }
    return best;
  };
  const vEarly = makeTrackedStudio(1280, 720);
  vEarly.kit.drawReelBlock(
    { id: 'bs1', bar: 6, span: 2, skill: 'bigStat', chapter: '06 — Impact', bg: 'accent', text: '60 FPS', sub: 'chuẩn từng khung hình' },
    { t: 0.12, dur: 3.75, index: 5, blockCount: 9, totalBars: 16, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: false } }
  );
  const vLate = makeTrackedStudio(1280, 720);
  vLate.kit.drawReelBlock(
    { id: 'bs1', bar: 6, span: 2, skill: 'bigStat', chapter: '06 — Impact', bg: 'accent', text: '60 FPS', sub: 'chuẩn từng khung hình' },
    { t: 2.8, dur: 3.75, index: 5, blockCount: 9, totalBars: 16, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: false } }
  );
  const earlyVal = extractMaxNum(vEarly.ops);
  const lateVal = extractMaxNum(vLate.ops);
  assert.ok(earlyVal >= 0 && lateVal === 60 && earlyVal < lateVal, `bigStat must count up from early (${earlyVal}) to 60 (${lateVal})`);
  assert.ok(vLate.ops.some(o => o[0] === 'fillText' && o[1].includes('FPS')), 'bigStat must retain FPS unit from text "60 FPS"');
  assert.ok(vLate.ops.some(o => o[0] === 'fillText' && o[1].includes('chuẩn từng khung hình') && /Be Vietnam Pro/.test(o[4])), 'bigStat must render subline in Be Vietnam Pro');
}

// 4c. easingLines: renders 6 named curves + tracks strictly inside safe margins across ALL race points (including peak elastic overshoot) and C0 continuity at p=0+ in 16:9 and 9:16
{
  const dur = 1.875;
  // raceP = clamp((t/dur - 0.08) / 0.64): check raceP = 0.13..0.15 (elastic peak), 0.30, 0.55, 1.0
  const raceTimes = [0.13, 0.15, 0.30, 0.55, 1.0].map(rp => +(dur * (0.08 + rp * 0.64)).toFixed(4));
  for (const [w, h] of [[1280, 720], [720, 1280]]) {
    const portrait = h > w;
    const minX = portrait ? w * 0.06 : 0;
    const maxX = portrait ? w * 0.94 : w * 0.96;
    const trackX0 = portrait ? w * 0.08 : w * 0.305;
    const trackX1 = portrait ? w * 0.70 : w * 0.745;
    const trackW = trackX1 - trackX0;

    // Verify p = 0+ continuity: at raceP = 0.001, no racing dot jumps ahead (elastic must stay < 0.05 * trackW)
    const vZeroPlus = makeTrackedStudio(w, h);
    vZeroPlus.kit.drawReelBlock(
      { id: 'el-0p', bar: 3, span: 1, skill: 'easingLines', chapter: '02 — Easing', bg: 'paper', text: 'MƯỢT MÀ', sub: 'sáu đường cong' },
      { t: dur * (0.08 + 0.001 * 0.64), dur, index: 2, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: false } }
    );
    const racingDots = vZeroPlus.ops.filter(o => o[0] === 'arc' && o[6] !== 'geometry' && o[3] >= 6);
    assert.ok(racingDots.length >= 6, `easingLines (${w}x${h}) at raceP=0.001 must render at least 6 racing dots`);
    for (const d of racingDots) {
      const frac = (d[1] - trackX0) / trackW;
      assert.ok(frac >= -0.01 && frac < 0.05, `easingLines (${w}x${h}) dot jumped at raceP=0.001 (frac=${frac.toFixed(4)})`);
    }

    for (const rt of raceTimes) {
      const ve = makeTrackedStudio(w, h);
      ve.kit.drawReelBlock(
        { id: 'el', bar: 3, span: 1, skill: 'easingLines', chapter: '02 — Easing', bg: 'paper', text: 'MƯỢT\nMÀ', sub: 'sáu đường cong' },
        { t: rt, dur, index: 2, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: false } }
      );
      const texts = ve.ops.filter(o => o[0] === 'fillText').map(o => o[1].toLowerCase());
      for (const laneName of ['linear', 'ease-in-out', 'expo-out', 'back-out', 'elastic', 'bounce']) {
        assert.ok(texts.some(tx => tx.includes(laneName)), `easingLines (${w}x${h} t=${rt}) must label lane "${laneName}"`);
      }
      assert.ok(texts.some(tx => tx.includes('mượt mà') && !tx.includes('\n')), `easingLines specText must flatten newlines to spaces`);
      const arcs = ve.ops.filter(o => o[0] === 'arc');
      assert.ok(arcs.length >= 6, `easingLines (${w}x${h}) must render at least 6 racing dots`);
      for (const a of arcs) {
        const leftEdge = a[1] - a[3];
        const rightEdge = a[1] + a[3];
        assert.ok(leftEdge >= minX && rightEdge <= maxX, `easingLines circle [${leftEdge.toFixed(1)}..${rightEdge.toFixed(1)}] at t=${rt} exceeds [${minX}..${maxX}] for ${w}x${h}`);
      }
    }
  }
}

// 4d. patternField: 2-line title + sub + telemetry pills never overlap vertically in 16:9 or 9:16
{
  for (const [w, h] of [[1280, 720], [720, 1280]]) {
    const vp = makeTrackedStudio(w, h);
    vp.kit.drawReelBlock(
      { id: 'pf-ov', bar: 4, span: 1, skill: 'patternField', chapter: '04 — Systems', bg: 'pop', text: 'NHANH. GỌN.\nCHUẨN.', sub: 'sáu đường cong' },
      { t: 0.95, dur: 1.875, index: 3, blockCount: 8, totalBars: 8, bpm: 128, palette, brand: { name: 'Claude' }, hud: { show: false } }
    );
    const pills = vp.ops
      .filter(o => o[0] === 'roundRect')
      .map(o => ({ x0: o[1], y0: o[2], x1: o[1] + o[3], y1: o[2] + o[4] }))
      .sort((a, b) => a.y0 - b.y0);
    assert.equal(pills.length, 3, `patternField with 2-line title + sub must draw 3 non-overlapping pills (${w}x${h})`);
    const [titlePill, subPill, telePill] = pills;
    assert.ok(titlePill.y1 < subPill.y0, `patternField (${w}x${h}) titlePill bottom (${titlePill.y1.toFixed(1)}) must be < subPill top (${subPill.y0.toFixed(1)})`);
    assert.ok(subPill.y1 < telePill.y0, `patternField (${w}x${h}) subPill bottom (${subPill.y1.toFixed(1)}) must be < telePill top (${telePill.y0.toFixed(1)})`);
    const minY = h > w ? h * 0.12 : h * 0.08;
    const maxY = h > w ? h * 0.80 : h * 0.92;
    assert.ok(titlePill.y0 >= minY && telePill.y1 <= maxY, `patternField (${w}x${h}) pills [${titlePill.y0.toFixed(1)}..${telePill.y1.toFixed(1)}] outside safe [${minY}..${maxY}]`);
  }
}

// 4e. patternField & pointCloud3D wrap decorative stroked paths in geometry layer and animate on 2-bar (3.75s) blocks too
{
  for (const skill of ['patternField', 'pointCloud3D']) {
    const s1 = makeTrackedStudio(1280, 720);
    s1.kit.drawReelBlock({ id: 'p1', bar: 4, span: 2, skill, chapter: '04 — Systems', bg: 'dark' }, { t: 0.3, dur: 3.75, index: 3, blockCount: 9, totalBars: 16, bpm: 128, palette, hud: { show: true } });
    const s2 = makeTrackedStudio(1280, 720);
    s2.kit.drawReelBlock({ id: 'p1', bar: 4, span: 2, skill, chapter: '04 — Systems', bg: 'dark' }, { t: 1.9, dur: 3.75, index: 3, blockCount: 9, totalBars: 16, bpm: 128, palette, hud: { show: true } });
    const s3 = makeTrackedStudio(1280, 720);
    s3.kit.drawReelBlock({ id: 'p1', bar: 4, span: 2, skill, chapter: '04 — Systems', bg: 'dark' }, { t: 3.3, dur: 3.75, index: 3, blockCount: 9, totalBars: 16, bpm: 128, palette, hud: { show: true } });
    assert.notDeepEqual(s1.ops, s2.ops, `${skill} 2-bar block must animate 0.3s -> 1.9s`);
    assert.notDeepEqual(s2.ops, s3.ops, `${skill} 2-bar block must animate 1.9s -> 3.3s`);
  }
}

// 5. Integration: 15s (8-bar) & 30s (16-bar) compiled reel plans execute cleanly across all scenes
{
  const { MotionVisualKit } = await import('../web/visual-kit.js');
  const { compileReelPlan } = await import('../src/reel/compiler.mjs');
  const { buildFallbackReelPlan } = await import('../src/reel/schema.mjs');

  for (const duration of [15, 30]) {
    for (const format of ['youtube', 'tiktok']) {
      const [w, h] = format === 'tiktok' ? [720, 1280] : [1280, 720];
      const vKitStudio = makeTrackedStudio(w, h, { withBgHelper: true });
      vKitStudio.eventElapsed = () => 0;
      vKitStudio.kit = new MotionVisualKit(vKitStudio);

      const plan = buildFallbackReelPlan({ brandName: 'Claude Code', tagline: 'Terminal AI', duration, format });
      const compiled = compileReelPlan(plan, { format, fps: 30, assets: [] });
      assert.doesNotThrow(() => new vm.Script(compiled.project, { filename: `compiled-${duration}-${format}.js` }));
      const exports = vm.runInNewContext(`${compiled.project}\n;({ PROJECT, SCENES });`, { V: vKitStudio }, { filename: `compiled-${duration}-${format}.js` });
      assert.equal(exports.SCENES.length, plan.blocks.length);
      for (const sc of exports.SCENES) {
        sc.draw(0.25);
        sc.draw(sc.dur * 0.65);
      }
      assert.ok(vKitStudio.R.__bg, `R.__bg must be populated for ${duration}s ${format}`);
    }
  }
}

console.log('✔ selftest-reel-skills-phase2 passed');
