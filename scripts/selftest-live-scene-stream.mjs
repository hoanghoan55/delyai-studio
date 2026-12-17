#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../src/config.mjs';
import { makeHeader } from '../src/timeline.mjs';
import { tryAutoClosePartialFunction, buildProgressiveBody } from '../src/codegen.mjs';
import { extractCustomSceneBodies } from '../src/reel/codegen.mjs';

// 1. Test tryAutoClosePartialFunction on a mid-stream function with open cam() callback
const partialS1 = `function s1(t) {
  const p = E.out(seg(t, 0, 0.8));
  cam(t, [{ t: 0, z: 1.05 }, { t: 4, z: 1.0 }], () => {
    R.bg('#0F172A');
    R.txt('DELYAI LIVE STREAM', W * 0.5, H * 0.35, U * 5, '#EFFA5E', p, 800);
    R.card({ x: W * 0.15, y: H * 0.5, w: W * 0.7, h: H * 0.22, p, title: 'Scene 1',
`;
const closedS1 = tryAutoClosePartialFunction(partialS1, 's1', 't');
assert.ok(closedS1, 'tryAutoClosePartialFunction must auto-close mid-stream function at last valid statement');
assert.doesNotThrow(() => new vm.Script(closedS1), 'auto-closed function must be valid JS syntax');

// 2. Test buildProgressiveBody across progressive streaming ticks (including parallel chunks)
const tl = {
  bpm: 120,
  bar: 2,
  fps: 30,
  duration: 12,
  vo: [],
  scenes: [
    { index: 0, name: 'Mở đầu', start: 0, dur: 4, bars: 2 },
    { index: 1, name: 'Cơ chế', start: 4, dur: 4, bars: 2 },
    { index: 2, name: 'Kết luận', start: 8, dur: 4, bars: 2 },
  ],
};
const sb = {
  title: 'Live Stream Test',
  font: 'Be Vietnam Pro',
  palette: { ink: '#F8FAFC', paper: '#0F172A', accent1: '#EFFA5E' },
  scenes: tl.scenes.map(s => ({ name: s.name, dur: s.dur, lines: [] })),
};
const chunks = [
  { index: 0, scenes: [0, 1], names: ['s1', 's2'] },
  { index: 1, scenes: [2], names: ['s3'] },
];
const header = makeHeader({ title: sb.title, font: sb.font, tl });
const lastValidSceneFns = new Map();

// Tick 1: s1 is mid-stream (coding), s2 not started, s3 not started
const tick1 = buildProgressiveBody({
  chunkBuffers: [partialS1, ''],
  chunks,
  tl,
  sb,
  lastValidSceneFns,
});
assert.ok(tick1, 'Tick 1 progressive body should be built while s1 is still streaming');
assert.deepEqual(tick1.readyScenes, []);
assert.deepEqual(tick1.codingScenes, [0]);
assert.equal(tick1.activeSceneIndex, 0);

// Tick 2: s1 finishes, s2 is mid-stream, and parallel chunk 1 finishes s3!
const fullS1AndPartialS2 = `
const ACCENT_HEX = '#EFFA5E';
function drawAccentLine(y) {
  R.ctx.fillStyle = ACCENT_HEX;
  R.ctx.fillRect(R.W * 0.2, y, R.W * 0.6, 4);
}
function s1(t) {
  R.bg('#0F172A');
  drawAccentLine(R.H * 0.3);
  R.txt('CẢNH 1 HOÀN TẤT', R.W * 0.5, R.H * 0.5, R.U * 5, ACCENT_HEX, 1, 800);
}
function s2(t) {
  const p = E.out(seg(t, 0, 0.6));
  cam(t, [{ t: 0, z: 1.04 }, { t: 4, z: 1 }], () => {
    R.bg('#1E293B');
    R.txt('ĐANG CODE CẢNH 2', R.W * 0.5, R.H * 0.45, R.U * 5, '#38BDF8', p, 700);
`;
const fullS3 = `
function s3(t) {
  R.bg('#090D16');
  R.txt('CẢNH 3 SONG SONG', R.W * 0.5, R.H * 0.5, R.U * 5, '#34D399', 1, 800);
}
`;
const tick2 = buildProgressiveBody({
  chunkBuffers: [fullS1AndPartialS2, fullS3],
  chunks,
  tl,
  sb,
  lastValidSceneFns,
});
assert.ok(tick2, 'Tick 2 progressive body should combine completed s1, live-coding s2, and parallel completed s3');
assert.deepEqual(tick2.readyScenes, [0, 2]);
assert.deepEqual(tick2.codingScenes, [1]);
assert.equal(tick2.activeSceneIndex, 1);

// 3. Verify MotionRuntime can compile & execute Tick 1 and hot-swap to Tick 2
const box = {};
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'web/runtime.js'), 'utf8'), box);
const { compile } = box.MotionRuntime;

const proj1 = compile(header + '\n' + tick1.body);
assert.equal(proj1.SCENES.length, 3);
const proj2 = compile(header + '\n' + tick2.body);
assert.equal(proj2.SCENES.length, 3);

// 4. Test Showreel partial extraction
const partialReel = `\`\`\`javascript
function customScene1(ctx, st, V, R) {
  const { W, H, cx, cy, inkHex } = st;
  ctx.fillStyle = inkHex;
  ctx.fillRect(cx - 50, cy - 20, 100, 40);
}
function customScene2(ctx, st, V, R) {
  const { W, H, cx, cy, accentHex } = st;
  ctx.fillStyle = accentHex;
  ctx.fillRect(cx - 80, cy - 30, 160, 60);
`;
const reelParsed = extractCustomSceneBodies(partialReel, 3, { allowPartial: true });
assert.ok(reelParsed.ready.has(0), 'customScene1 is ready');
assert.ok(reelParsed.coding.has(1), 'customScene2 is live coding');
assert.ok(reelParsed.bodies[0], 'customScene1 body extracted');
assert.ok(reelParsed.bodies[1], 'customScene2 partial auto-closed body extracted');

// 5. Verify buildProgressiveBody & cleanStreamingCodeChunk preserve multi-fence chunks (s3 closed + s4 second fence)
const multiFenceChunk = `\`\`\`js
function s3(t) {
  R.bg('#111827');
  R.txt('CẢNH 3', R.W * 0.5, R.H * 0.5, R.U * 5, '#F8FAFC', 1, 700);
}
\`\`\`

\`\`\`js
function s4(t) {
  R.bg('#0F172A');
  R.txt('CẢNH 4 TÁCH BLOCK', R.W * 0.5, R.H * 0.5, R.U * 5, '#38BDF8', 1, 700);
}
\`\`\``;
const tickMulti = buildProgressiveBody({
  chunkBuffers: [
    `function s1(t){ R.bg('#000'); }\nfunction s2(t){ R.bg('#111'); }\nconst SCENES=[{dur:4,draw:s1},{dur:4,draw:s2},{dur:4,draw:s3}];`,
    multiFenceChunk,
  ],
  chunks: [
    { index: 0, scenes: [0, 1], names: ['s1', 's2'] },
    { index: 1, scenes: [2, 3], names: ['s3', 's4'] },
  ],
  tl: {
    ...tl,
    duration: 16,
    scenes: [
      ...tl.scenes,
      { index: 3, name: 'Cảnh 4', start: 12, dur: 4, bars: 2 },
    ],
  },
  sb: {
    ...sb,
    scenes: [...sb.scenes, { name: 'Cảnh 4', dur: 4, lines: [] }],
  },
  lastValidSceneFns: new Map(),
});
assert.ok(tickMulti && /function s3\(t\)/.test(tickMulti.body) && /function s4\(t\)/.test(tickMulti.body),
  'buildProgressiveBody must preserve both closed s3 and second fenced s4 block');

console.log('✔ Live progressive scene streaming (auto-close mid-stream function, parallel chunk assembly, runtime compile & Showreel live stream) passed.');
