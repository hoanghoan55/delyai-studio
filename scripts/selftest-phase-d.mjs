import assert from 'node:assert/strict';
import { fitEditorialPadding, alignTrailingHolds } from '../src/editorial.mjs';
import { buildTimeline } from '../src/timeline.mjs';
import { staticCheck } from '../src/validate.mjs';
import { sequenceSamples } from '../src/review-loop.mjs';
import { applyPatches, hasPatchBlock } from '../src/patch.mjs';
import { availableFonts } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { reviewStoryboardStructure } from '../src/event-plan.mjs';
import { launchBrowser } from '../src/browser.mjs';
const sb = { scenes: [3.48, 22.21, 24.9, 9.33].map(d => ({ lead: .1, tail: .2, holds: [], lines: [{ d, text: 'test', say: 'test' }] })) };
const fit = fitEditorialPadding(sb, 60);
assert.ok(fit); assert.equal(buildTimeline({ scenes: fit.scenes, timing: 'editorial', target: 60 }).duration, 60);
assert.deepEqual(fit.scenes.flatMap(s => s.lines), sb.scenes.flatMap(s => s.lines));
assert.equal(fitEditorialPadding(sb, 59), null);
assert.equal(fitEditorialPadding(sb, 70), null);
assert.equal(fitEditorialPadding({ scenes: sb.scenes.map(s => ({ ...s, holds: [{ start: 0, end: 8 }] })) }, 60), null);
const code = local => `const PROJECT={dur:10};const SS=[0,5];function s2(t){const local=${local};bg('#111111');ctx.fillRect(10+local,10,100,100);}// ${'deterministic '.repeat(10)}\nconst SCENES=[{dur:10,draw:s2}];function score(K){}`;
assert.ok(staticCheck(code('t-SS[1]')).some(s => /LOCAL/.test(s)));
assert.ok(!staticCheck(code('t')).some(s => /LOCAL/.test(s)));
assert.ok(!staticCheck(code('t /* t-SS[1] */')).some(s => /LOCAL/.test(s)));
assert.ok(!staticCheck(code('VO[0].t-SS[1]')).some(s => /LOCAL/.test(s)));
assert.equal(sequenceSamples({ start: 5, dur: 10, fps: 30, shots: [{ start: 5, dur: 6.4 }, { start: 11.4, dur: 3.6 }] })[1].at, 8.2);
const patch = '{"patches":[{"find":"before","replace":"after"}]}';
assert.equal(applyPatches('before', patch), 'after'); assert.equal(hasPatchBlock(patch), true);
const arrayPatch = '```json\n[{"find":"before","replace":"after"}]\n```';
assert.equal(hasPatchBlock(arrayPatch), true); assert.equal(applyPatches('before', arrayPatch), 'after');
assert.equal(applyPatches('before before', arrayPatch), null);
assert.equal(applyPatches('before', '[{"find":"missing","replace":"after"}]'), null);
assert.equal(applyPatches('before before', patch), null); assert.equal(applyPatches('before', '{"patches":[{"find":"other","replace":"after"}]}'), null);
const cfg = loadConfig(), fonts = JSON.parse(fs.readFileSync(path.join(cfg.root, 'assets/fonts/fonts.json')));
assert.ok(availableFonts(cfg).every(name => fs.existsSync(path.join(cfg.root, 'assets/fonts', fonts[name].file))));
assert.ok(reviewStoryboardStructure({ creative: { planningVersion: 4 }, scenes: [{ render_plan: {}, shots: [] }] }).length);
const plan = { focalEntity: 'paper', meaningBefore: 'blank', meaningAfter: 'selected', visibleEvent: 'circle', cameraPurpose: 'read', composition: 'center', acceptanceFrame: 'one selected' };
assert.equal(reviewStoryboardStructure({ creative: { planningVersion: 4 }, scenes: [{ render_plan: plan }] }).length, 0);
assert.ok(reviewStoryboardStructure({ creative: { planningVersion: 4 }, scenes: [{ shots: [{ ...plan, id: 'a', from: .2, to: .8 }] }] }).length);
const held = { dur: 10, lead: 0, lines: [{ d: 6 }], holds: [{ start: 8, end: 10, payoff: 9.5, pauseIntent: 'inspect selected item', visualActivity: 'circle and begin writing' }] };
assert.equal(alignTrailingHolds([held])[0].holds[0].start, 6); assert.equal(held.holds[0].start, 8);
assert.equal(alignTrailingHolds([{ ...held, holds: [] }])[0].holds.length, 0);
console.log('✔ Phase D regression: fit lead/tail đạt 60s không đổi WAV; từ chối cắt lời/thêm đuôi/đụng hold');
console.log('✔ Phase D regression: bắt trừ SS hai lần trong local draw; không bắt comment');
const browser = await launchBrowser(cfg);
try {
  const page = await browser.newPage(); await page.addScriptTag({ path: path.join(cfg.root, 'web/runtime.js') });
  const result = await page.evaluate(() => {
    const text = Array.from({ length: 70 }, (_, i) => 'tiếng' + i).join(' '), source = [{ t: 2, d: 20, x: text, file: 'one-natural-utterance.wav' }];
    const cues = MotionRuntime.captionCuesFor(source, 60);
    return { length: cues.length, max: Math.max(...cues.map(c => c.x.length)), text: cues.map(c => c.x).join(' '), original: text,
      files: [...new Set(cues.map(c => c.file))], deterministic: JSON.stringify(cues) === JSON.stringify(MotionRuntime.captionCuesFor(source, 60)),
      bounded: cues.every(c => c.t >= 2 && c.t + c.d <= 22.001) };
  });
  assert.ok(result.length > 1); assert.ok(result.max <= 60); assert.equal(result.text, result.original);
  assert.equal(result.files.length, 1); assert.equal(result.deterministic, true); assert.equal(result.bounded, true);
  const cAliasCheck = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const p = new window.MotionRuntime.Player({ canvas });
    p.setSize(16, 16);
    const ctx = p._c();
    window.MotionRuntime.R.ctx = ctx;
    const sameCtx = window.MotionRuntime.R.c === ctx;
    const shadowed = new Function('__rt', 'with(__rt){ const c="#123"; return c; }')(window.MotionRuntime.R);
    return { sameCtx, shadowed };
  });
  assert.equal(cAliasCheck.sameCtx, true);
  assert.equal(cAliasCheck.shadowed, '#123');
} finally { await browser.close(); }
console.log('✔ Phase D regression: phụ đề chia cue ngắn xác định, giữ đủ lời và một file TTS tự nhiên');
