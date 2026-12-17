#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { layoutChart } from '../web/chart-layout.js';
import { drawChartPresentation } from '../web/chart-presentation.js';
import { create2DKit } from '../web/visual-kit-2d.js';

function createMockRuntime(w = 1280, h = 720) {
  const box = {};
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(new URL('../web/runtime.js', import.meta.url), 'utf8'), box);
  const R = box.MotionRuntime.R;
  const ops = [];
  const stack = [];
  let font = '500 16px sans-serif';
  let globalAlpha = 1;
  let fillStyle = '#000';
  let strokeStyle = '#000';
  let lineWidth = 1;
  let textAlign = 'center';
  let textBaseline = 'middle';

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
    save() {
      stack.push({ font, globalAlpha, fillStyle, strokeStyle, lineWidth, textAlign, textBaseline });
      ops.push(['save']);
    },
    restore() {
      const s = stack.pop();
      if (s) ({ font, globalAlpha, fillStyle, strokeStyle, lineWidth, textAlign, textBaseline } = s);
      ops.push(['restore']);
    },
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    moveTo(x, y) { ops.push(['moveTo', +x.toFixed(1), +y.toFixed(1)]); },
    lineTo(x, y) { ops.push(['lineTo', +x.toFixed(1), +y.toFixed(1)]); },
    bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) { ops.push(['bezierCurveTo', +cp1x.toFixed(1), +cp1y.toFixed(1), +x.toFixed(1), +y.toFixed(1)]); },
    arc(x, y, r, s, e) { ops.push(['arc', +x.toFixed(1), +y.toFixed(1), +r.toFixed(1)]); },
    rect(x, y, rw, rh) { ops.push(['rect', +x.toFixed(1), +y.toFixed(1), +rw.toFixed(1), +rh.toFixed(1)]); },
    roundRect(x, y, rw, rh, rad) { ops.push(['roundRect', +x.toFixed(1), +y.toFixed(1), +rw.toFixed(1), +rh.toFixed(1), +(rad || 0).toFixed(1)]); },
    fill() { ops.push(['fill', this.fillStyle, +this.globalAlpha.toFixed(3)]); },
    stroke() { ops.push(['stroke', this.strokeStyle, +this.globalAlpha.toFixed(3)]); },
    clip() { ops.push(['clip']); },
    fillRect(x, y, rw, rh) { ops.push(['fillRect', +x.toFixed(1), +y.toFixed(1), +rw.toFixed(1), +rh.toFixed(1), this.fillStyle]); },
    strokeRect(x, y, rw, rh) { ops.push(['strokeRect', +x.toFixed(1), +y.toFixed(1), +rw.toFixed(1), +rh.toFixed(1)]); },
    fillText(s, x, y) { ops.push(['fillText', String(s), +x.toFixed(1), +y.toFixed(1), this.font, +this.globalAlpha.toFixed(3), this.fillStyle]); },
    strokeText(s, x, y) { ops.push(['strokeText', String(s), +x.toFixed(1), +y.toFixed(1)]); },
    measureText(s) {
      const m = /(\d+(?:\.\d+)?)px/.exec(String(font));
      const sz = m ? parseFloat(m[1]) : 16;
      return { width: [...String(s)].length * sz * 0.54 };
    },
    translate(x, y) { ops.push(['translate', +x.toFixed(1), +y.toFixed(1)]); },
    rotate(a) { ops.push(['rotate', +a.toFixed(3)]); },
    scale(sx, sy) { ops.push(['scale', +sx.toFixed(3), +sy.toFixed(3)]); },
    setTransform() {},
    setLineDash() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    getImageData() { return { data: new Uint8ClampedArray([12, 16, 28, 255]) }; },
  };

  R.ctx = ctx;
  R.W = w;
  R.H = h;
  R.S = Math.min(w, h);
  R.U = R.S / 100;
  R.__P = { safe: { top: 0.06, bottom: 0.08, side: 0.06 }, palette: { ink: '#F8FAFC', paper: '#0B1120', accent1: '#38BDF8', accent2: '#F59E0B' } };
  const V = {
    R,
    ops,
    used(name) { ops.push(['used', name]); },
  };
  V.kit = create2DKit(V, () => ({
    paper: '#0B1120', ink: '#F8FAFC', accent: '#38BDF8', accent2: '#F59E0B',
    surface: '#111827', muted: '#94A3B8', border: '#1E293B', shadow: 'rgba(0,0,0,0.25)',
  }));
  return { R, V, ctx, ops };
}

// 1. Test full drawChartPresentation rendering for all 3 user screenshot bug cases
{
  const { V, ops } = createMockRuntime(1280, 720);

  // Screenshot 1: compact horizontal bar chart
  const layout1 = drawChartPresentation(V, 'chem-horiz', {
    type: 'bar',
    orientation: 'horizontal',
    takeaway: '4 nguyên tố hóa học · 4 vai trò',
    unit: 'Số hiệu (Z)',
    source: 'Bảng tuần hoàn hóa học',
    data: [
      { label: 'Hydrogen', value: 1 },
      { label: 'Carbon', value: 6 },
      { label: 'Neon', value: 10 },
      { label: 'Argon', value: 18 },
    ],
  }, { x: 40, y: 320, w: 680, h: 145, progress: 1 });
  assert.ok(layout1.plotRect.h >= 42, 'Screenshot 1 horizontal bar chart plotRect.h must not collapse');

  // Screenshot 2: narrow vertical bar chart with 2-letter chemical symbols & multi-digit bar values
  ops.length = 0;
  const layout2 = drawChartPresentation(V, 'chem-narrow', {
    type: 'bar',
    orientation: 'vertical',
    takeaway: 'Neon (Ne)',
    unit: 'Z',
    source: 'Bảng tuần hoàn',
    data: [
      { label: 'H', value: 1 },
      { label: 'C', value: 6 },
      { label: 'Ne', value: 10 },
      { label: 'Ar', value: 18 },
    ],
  }, { x: 20, y: 120, w: 175, h: 190, progress: 1 });
  assert.ok(layout2.plotRect.h >= 55);
  const textDraws2 = ops.filter(o => o[0] === 'fillText');
  assert.ok(textDraws2.some(o => o[1] === 'Ne'), 'Symbol "Ne" must render without ellipsis truncation');
  assert.ok(textDraws2.some(o => o[1] === 'Ar'), 'Symbol "Ar" must render without ellipsis truncation');
  // Verify bar top values ('6', '10', '18') have distinct non-overlapping horizontal bounding boxes
  const valOps = ['1', '6', '10', '18'].map(v => textDraws2.find(o => o[1] === v && /^700\s/.test(o[4]))).filter(Boolean);
  assert.equal(valOps.length, 4, 'All 4 bar top values must be drawn');
  for (let i = 1; i < valOps.length; i++) {
    assert.ok(valOps[i][2] - valOps[i - 1][2] >= 18, `Bar values must have clean horizontal separation: ${JSON.stringify(valOps)}`);
  }

  // Screenshot 3: compact 3-pillar vertical bar chart
  ops.length = 0;
  const layout3 = drawChartPresentation(V, 'three-pillars', {
    type: 'bar',
    orientation: 'vertical',
    takeaway: 'Cân bằng 3 trụ cột cho quy trình',
    unit: 'Trụ cột minh họa',
    source: 'Minh họa vai trò Gemini 4',
    data: [
      { label: 'Nền tảng', value: 4 },
      { label: 'Hiệu quả', value: 4 },
      { label: 'Ổn định', value: 4 },
    ],
  }, { x: 40, y: 280, w: 720, h: 140, progress: 1 });
  assert.ok(layout3.plotRect.h >= 40);
  const textDraws3 = ops.filter(o => o[0] === 'fillText');
  const val4Op = textDraws3.find(o => o[1] === '4');
  const catOp = textDraws3.find(o => o[1] === 'Nền tảng');
  assert.ok(val4Op && catOp && catOp[3] - val4Op[3] >= 18, `Bar value '4' (${val4Op?.[3]}) must stay clearly above category label 'Nền tảng' (${catOp?.[3]})`);
}

// 2. Test all 7 new Content Emphasis & Camera Choreography primitives
{
  const { R, V, ops } = createMockRuntime(1280, 720);

  // R.focusTable (Video 3 taxtello selective row focus + status flip + popMetric)
  ops.length = 0;
  const tbl = V.kit.focusTable({
    title: 'Letzte Buchungen',
    activeRow: 0,
    flipProgress: 0.8,
    popMetric: '2.380,00 €',
    popProgress: 0.5,
    rows: [
      { title: 'Büromaterial', sub: '12.09.2026', amount: '-84 €', fromStatus: '⚠ Beleg fehlt', toStatus: '✓ Beleg verknüpft' },
      { title: 'Atelier Sommer', sub: '15.09.2026', amount: '+2.380 €', status: 'Bezahlt' },
    ],
    p: 1,
  });
  assert.ok(tbl && tbl.w > 0 && tbl.h > 0);
  const tblTexts = ops.filter(o => o[0] === 'fillText').map(o => o[1]);
  assert.ok(tblTexts.includes('✓ Beleg verknüpft'), 'Active row status must flip from warning to verified');
  assert.ok(tblTexts.includes('2.380,00 €'), 'Pop-out metric pill must render in foreground');

  // R.scanExtract (Video 2 & 3 receipt/timetable laser scan + OCR boxes + flyTo)
  ops.length = 0;
  const scan = V.kit.scanExtract({
    title: 'PAPETERIE HANSEN',
    rows: [
      { label: '12.09.2026', value: '10:42', highlight: true },
      { label: 'SUMME EUR', value: '84,00', highlight: true },
    ],
    scanP: 0.45,
    flyP: 0.2,
    flyTo: { x: 300, y: 400 },
    p: 1,
  });
  assert.ok(scan && scan.w > 0);
  assert.ok(ops.some(o => o[0] === 'fillText' && o[1] === 'PAPETERIE HANSEN'));

  // R.stamp (Video 1 & 2 angled rubber stamp slam)
  ops.length = 0;
  const st = V.kit.stamp({ text: 'RETIRED', col: '#EF4444', angle: -8, p: 0.9 });
  assert.ok(st && st.w > 0);
  assert.ok(ops.some(o => o[0] === 'fillText' && o[1] === 'RETIRED'));
  assert.ok(ops.some(o => o[0] === 'rotate' && o[1] < 0));

  // R.tokenPills (Video 1 pastel tokenizer pills with monospace token IDs)
  ops.length = 0;
  const tp = V.kit.tokenPills({
    title: 'incoming request:',
    items: [{ text: 'make', id: 7002 }, { text: '·it', id: 433 }, { text: '·pop', id: 2477 }],
    p: 1,
  });
  assert.ok(tp && tp.w > 0);
  const tpTexts = ops.filter(o => o[0] === 'fillText').map(o => o[1]);
  assert.ok(tpTexts.includes('make') && tpTexts.includes('7002'));

  // R.mixedTitle (Video 1 & 2 Tri-Font: Monospace kicker + Sans + Serif Italic + background marquee)
  ops.length = 0;
  V.kit.mixedTitle({
    kicker: 'SEMESTER 6 · DAY 1',
    bgMarquee: 'SORT YOUR SH*T',
    lines: [
      { text: 'so every sound here', serif: false },
      { text: 'is noise, shaped by math.', serif: true, col: '#EF6C4D' },
    ],
    p: 1,
    t: 1.2,
  });
  const mtOps = ops.filter(o => o[0] === 'fillText');
  assert.ok(mtOps.some(o => o[1].includes('is noise, shaped by math.') && /italic/i.test(o[4])), 'Serif line must render with italic Serif font');

  // R.camFocus (Video 3 camera pan/zoom + selective spotlight dimming outside focal box + focus rim)
  ops.length = 0;
  let insideDrawn = false;
  V.kit.camFocus(1.0, [{ t: 0.4, dur: 1.6, x: 200, y: 240, w: 600, h: 120, zoom: 1.45, dim: 0.55 }], () => {
    insideDrawn = true;
    R.card({ x: 200, y: 240, w: 600, h: 120, title: 'Atelier Sommer', tag: 'Bezahlt' });
  });
  assert.equal(insideDrawn, true);
  assert.ok(ops.some(o => o[0] === 'fillRect' && String(o[5]).startsWith('rgba(6,9,16,')), 'camFocus must apply selective dimming outside focal box');

  // R.anchorMorph (Video 3 shared-anchor ring morph to brand lockup)
  ops.length = 0;
  const am = V.kit.anchorMorph({ brand: 'taxtello', tagline: 'Buchhaltung. Zeit für ein Update.', p: 0.85 });
  assert.ok(am && am.r > 0);
  assert.ok(ops.some(o => o[0] === 'fillText' && o[1] === 'taxtello'));

  // R.code 2.0 (/profile.md macOS 3-dot header + block cursor)
  ops.length = 0;
  R.code({ title: '/profile.md', lines: ['handle: kloss', 'role: solo builder'], p: 0.7 });
  const arcOps = ops.filter(o => o[0] === 'arc');
  assert.ok(arcOps.length >= 3, 'R.code 2.0 must draw macOS 3-dot window header');
}

console.log('✔ selftest-modern-emphasis passed (3 chart bug regressions + 7 emphasis/camera primitives)');
