import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import {
  ARCHETYPES,
  HOOK_TYPES,
  CREATIVE_BRIEF_SYSTEM,
  creativeBriefPrompt,
} from '../src/creative-brief.mjs';
import {
  BEAT_ROLES,
  isCreatorShortMode,
  normalizeNarrative,
  narrativePrompt,
  applyNarrative,
} from '../src/narrative.mjs';
import { parseWav, encodeWav, trimInternalSilences, processVoice } from '../src/wav.mjs';
import { buildTimeline, buildFreeTimeline } from '../src/timeline.mjs';
import { compileAudioPlan } from '../src/audio-plan.mjs';
import { actionTypeFor, generateThemeAudioPlan } from '../src/theme-audio.mjs';
import { actionRecipes } from '../src/audio-arrangement.mjs';
import { validateReelPlan, buildFallbackReelPlan, DEFAULT_REEL_PALETTE } from '../src/reel/schema.mjs';
import { compileReelPlan, buildReelTimeline } from '../src/reel/compiler.mjs';
import { createReelKit, speedrampWarp } from '../web/visual-kit-reel.js';

// 1. Creative Brief & Narrative upgrades (quahd-short, beatRole, dramaticPause, documentary guards)
assert.ok(ARCHETYPES.includes('quahd-short'));
assert.ok(HOOK_TYPES.includes('comment'));
assert.ok(HOOK_TYPES.includes('result_first'));
assert.ok(HOOK_TYPES.includes('pain'));
assert.match(CREATIVE_BRIEF_SYSTEM, /quahd-short/);
assert.match(CREATIVE_BRIEF_SYSTEM, /result_first/);

const shortPrompt = creativeBriefPrompt({ brief: '3 mẹo dựng video TikTok mượt', duration: 45, format: 'tiktok' });
assert.match(shortPrompt, /tiktok|Quạ HD/i);

assert.equal(isCreatorShortMode({ creativeBrief: { archetype: 'quahd-short' } }), true);
assert.equal(isCreatorShortMode({ brief: 'Làm video TikTok kiểu Quạ HD 45s', format: 'shorts' }), true);
assert.equal(isCreatorShortMode({ brief: 'Trận Bạch Đằng năm 938 Ngô Quyền', format: 'youtube' }), false);

for (const role of ['comment-hook', 'pain-hook', 'result-first', 'twist-bw', 'breakdown', 'before-after', 'brand-outro', 'rehook', 'callback']) {
  assert.ok(BEAT_ROLES.includes(role), `Missing BEAT_ROLES entry: ${role}`);
}

const rawNarrative = {
  source: 'Tài liệu',
  sceneMap: [{ sceneId: 'b1', utteranceIds: ['u1', 'u2'] }],
  beats: [{ id: 'b1', role: 'twist', summary: 'Cú quay xe', evidence: 'Zoom đen trắng' }],
  utterances: [
    { id: 'u1', text: 'Khoan đã, thiếu bước này là hỏng.', deliveryNote: 'ngắt gọn', beatRole: 'twist-bw', dramaticPause: true, beatIds: ['b1'] },
    { id: 'u2', text: 'Bật ngay shutter 180 độ.', deliveryNote: 'nhấn mạnh', beatRole: 'breakdown', beatIds: ['b1'] },
  ],
};
const normN = normalizeNarrative(rawNarrative);
assert.equal(normN.utterances[0].beatRole, 'twist-bw');
assert.equal(normN.utterances[0].dramaticPause, true);
assert.equal(normN.utterances[1].beatRole, 'breakdown');

const appliedSb = applyNarrative(
  { creative: { planningVersion: 4 }, scenes: [{ id: 'b1', utteranceIds: ['u1', 'u2'], lines: [] }] },
  normN
);
assert.equal(appliedSb.scenes[0].lines[0].beatRole, 'twist-bw');
assert.equal(appliedSb.scenes[0].lines[0].dramaticPause, true);
assert.ok(appliedSb.scenes[0].lines[1].gap >= 0.55, `Expected dramaticPause gap >= 0.55, got ${appliedSb.scenes[0].lines[1].gap}`);

const creatorPrompt = narrativePrompt({
  brief: 'Sửa lỗi motion blur trên CapCut',
  duration: 45,
  format: 'tiktok',
  creativeBrief: {
    videoType: 'howto',
    archetype: 'quahd-short',
    thesis: 'Bật motion blur mượt ngay',
    viewerQuestion: 'Sao video bị giật?',
    motif: { subject: 'timeline', why: 'minh họa speedramp' },
    hook: { options: [{ type: 'pain', text: 'Lỗi giật hình' }], chosen: 0, reason: 'đánh trúng lỗi' },
    arc: [{ purpose: 'Mở hook', emotion: 'tò mò', factIds: [] }, { purpose: 'Twist', emotion: 'hài', factIds: [] }, { purpose: 'Sửa', emotion: 'rõ', factIds: [] }],
    mustUseFactIds: [],
    avoid: [],
    tone: 'gần gũi',
  },
  research: null,
});
assert.match(creatorPrompt, /QUẠ HD CREATOR SHORTS/i);
assert.match(creatorPrompt, /dramaticPause/);

const docPrompt = narrativePrompt({
  brief: 'Chiến thắng Bạch Đằng năm 938 của Ngô Quyền',
  duration: 60,
  format: 'youtube',
  creativeBrief: {
    videoType: 'story',
    archetype: 'explainer',
    thesis: 'Trận thủy chiến định đoạt độc lập',
    viewerQuestion: 'Bạch Đằng thắng bằng cách nào?',
    motif: { subject: 'cọc gỗ', why: 'trục chiến thuật' },
    hook: { options: [{ type: 'contrast', text: 'Thủy triều tạo bẫy' }], chosen: 0, reason: 'cụ thể' },
    arc: [{ purpose: 'Bối cảnh', emotion: 'căng thẳng', factIds: [] }, { purpose: 'Nhử địch', emotion: 'tập trung', factIds: [] }, { purpose: 'Phản công', emotion: 'hùng tráng', factIds: [] }],
    mustUseFactIds: [],
    avoid: [],
    tone: 'trầm ấm',
  },
  research: null,
});
assert.match(docPrompt, /CHỐNG lặp cấu trúc phủ định/i);
assert.doesNotMatch(docPrompt, /QUẠ HD CREATOR SHORTS/i);

// 2. Timeline preserves beatRole & dramaticPause
const tl = buildTimeline({
  scenes: [{
    dur: 4,
    lines: [
      { id: 'u1', text: 'Khoan.', d: 0.8, beatRole: 'twist-bw', dramaticPause: true },
      { id: 'u2', text: 'Bật lại.', d: 1.0, gap: 0.55, beatRole: 'breakdown' },
    ],
  }],
});
assert.equal(tl.vo[0].beatRole, 'twist-bw');
assert.equal(tl.vo[0].dramaticPause, true);
assert.equal(tl.vo[1].beatRole, 'breakdown');

const freeTl = buildFreeTimeline({
  scenes: [{
    dur: 4,
    lines: [{ id: 'u1', text: 'Test', d: 1.0, beatRole: 'comment-hook', dramaticPause: false }],
  }],
});
assert.equal(freeTl.vo[0].beatRole, 'comment-hook');

// 3. WAV internal silence compression (Shorts Jump-Cut Audio vs dramaticPause preservation)
const sr = 24000;
const makeTone = (sec) => {
  const n = Math.round(sec * sr);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.4 * Math.sin((2 * Math.PI * 320 * i) / sr);
  return out;
};
const makeSilence = (sec) => new Float32Array(Math.round(sec * sr));
const concatF32 = (...arrs) => {
  const total = arrs.reduce((s, a) => s + a.length, 0);
  const res = new Float32Array(total);
  let off = 0;
  for (const a of arrs) { res.set(a, off); off += a.length; }
  return res;
};
const rawSamples = concatF32(makeSilence(0.15), makeTone(0.25), makeSilence(0.42), makeTone(0.25), makeSilence(0.20));
const roundTripWav = parseWav(encodeWav(rawSamples, sr));
assert.ok(roundTripWav && roundTripWav.sr === sr && roundTripWav.samples.length === rawSamples.length);

const trimmedOnly = trimInternalSilences(rawSamples, sr);
assert.ok(trimmedOnly.samples.length < rawSamples.length, 'trimInternalSilences must shorten 420ms dead pause');
assert.ok(trimmedOnly.trimmedSec > 0.2, `Expected trimmedSec > 0.2s, got ${trimmedOnly.trimmedSec}`);

const normalRes = processVoice(rawSamples, sr);
const shortsRes = processVoice(rawSamples, sr, { shortsPacing: true });
const dramaticRes = processVoice(rawSamples, sr, { shortsPacing: true, dramaticPause: true });

assert.ok(shortsRes.duration < normalRes.duration - 0.15, `Expected shortsPacing (${shortsRes.duration}s) faster than normal (${normalRes.duration}s)`);
assert.ok(dramaticRes.duration > shortsRes.duration + 0.1, `Expected dramaticPause (${dramaticRes.duration}s) to preserve longer breathing room than regular shorts (${shortsRes.duration}s)`);
assert.ok(shortsRes.trimmedInternalSec > 0.2, `Expected trimmedInternalSec > 0.2s, got ${shortsRes.trimmedInternalSec}`);
assert.equal(dramaticRes.trimmedInternalSec, 0, 'dramaticPause must not strip internal pause');
const shortsParsed = parseWav(encodeWav(shortsRes.samples, sr));
assert.ok(shortsParsed && Math.abs(shortsParsed.samples.length / sr - shortsRes.duration) < 0.01);

// 4. Generated SFX (24+ WAVs) & BGM (59 MP3 tracks) assets parse cleanly
const sfxDoc = JSON.parse(fs.readFileSync(path.resolve('assets/sfx/manifest.json'), 'utf8'));
const sfxManifest = sfxDoc.samples || [];
assert.ok(sfxManifest.length >= 30, `Expected >=30 SFX files, got ${sfxManifest.length}`);
for (const item of sfxManifest) {
  const full = path.resolve('assets/sfx', item.file);
  assert.ok(fs.existsSync(full), `Missing SFX wav: ${full}`);
  const parsed = parseWav(fs.readFileSync(full));
  assert.ok(parsed.samples.length > 0 && parsed.sr > 0, `Invalid SFX wav: ${item.id}`);
}
for (const id of ['whip-fast', 'mouse-click', 'ui-ding', 'vine-boom', 'record-scratch', 'camera-shutter', 'ding-correct', 'buzz-wrong', 'pop-soft', 'sub-drop', 'paper-slide', 'paper-flip', 'marker-highlight', 'stamp-slam', 'teletype-tick', 'cash-drop']) {
  assert.ok(sfxManifest.some(x => x.id === id), `Expected Micro-SFX ${id}`);
}

const bgmDoc = JSON.parse(fs.readFileSync(path.resolve('assets/bgm/manifest.json'), 'utf8'));
const bgmManifest = bgmDoc.loops || [];
assert.equal(bgmManifest.length, 59, `Expected 59 BGM files, got ${bgmManifest.length}`);
for (const expectedId of [
  'tech-pulse-60s',
  'funk-shorts-60s',
  'story-pulse-60s',
  'synth-indie-120s',
  'neosoul-groove-60s',
  'cinematic-doc-90s',
  'chill-rnb-120s',
  'noir-dossier-90s',
  'news-pulse-60s',
  'piano-healing-90s',
  'epic-history-90s',
  'viet-heritage-90s',
  'quirky-comedy-60s',
  'acoustic-koc-60s',
  'luxury-velvet-90s',
  'cyber-pulse-60s',
  'curious-science-90s',
  'lofi-focus-60s',
  'kinetic-showreel-30s',
]) {
  const entry = bgmManifest.find(b => b.id === expectedId);
  assert.ok(entry, `Expected BGM entry ${expectedId}`);
  const full = path.resolve('assets/bgm', entry.file);
  assert.ok(fs.statSync(full).size > 100000, `BGM ${expectedId} should be >100 KB`);
}

// 5. Audio plan musicCuts + resumeSfx + theme-audio Quạ HD routing + action recipes
const rawAudioWithCut = {
  intent: 'Creator shorts comedic twist',
  ending: 'Clean resolve',
  musicGain: 0.35,
  sfxGain: 0.72,
  duck: 0.62,
  space: 0.1,
  musicContinuity: 'continuous',
  musicCuts: [{ start: 3.0, end: 3.55, fadeOutMs: 40, fadeInMs: 180, resumeSfx: 'vine-boom' }],
  sections: [{
    id: 'sec1',
    start: 0,
    end: 8,
    intent: 'groove',
    harmony: 'Am',
    timbre: 'funk',
    bgmId: 'funk-shorts-30s',
    bgmGain: 0.4,
    notes: [],
  }],
  cues: [],
};
const compiledCutPlan = compileAudioPlan(rawAudioWithCut, {
  duration: 8,
  bpm: 124,
  scenes: [{ start: 0, dur: 8 }],
  events: [],
});
assert.equal(compiledCutPlan.musicCuts.length, 1);
assert.equal(compiledCutPlan.musicCuts[0].start, 3.0);
assert.equal(compiledCutPlan.musicCuts[0].end, 3.55);
assert.ok(compiledCutPlan.events.some(e => e.sampleId === 'vine-boom' && Math.abs(e.t - 3.55) < 0.05 && e.duckOverride === 1));

const quahdTheme = generateThemeAudioPlan(
  {
    brief: 'Mẹo speedramp TikTok kiểu Quạ HD',
    creative: { archetype: 'quahd-short' },
    scenes: [
      { dur: 3, lines: [{ id: 'l1', text: 'Nhìn lỗi này nè' }] },
      { dur: 3, lines: [{ id: 'l2', text: 'Khoan đã!', beatRole: 'twist-bw', dramaticPause: true }] },
      { dur: 2, lines: [{ id: 'l3', text: 'Bật lại nha' }] },
    ],
  },
  {
    duration: 8,
    bpm: 124,
    scenes: [
      { start: 0, dur: 3 },
      { start: 3, dur: 3 },
      { start: 6, dur: 2 },
    ],
    vo: [
      { t: 0.1, d: 2.0, x: 'Nhìn lỗi này nè', beatRole: 'comment-hook' },
      { t: 3.1, d: 1.4, x: 'Khoan đã!', beatRole: 'twist-bw', dramaticPause: true },
      { t: 5.1, d: 1.5, x: 'Bật lại nha', beatRole: 'breakdown' },
    ],
    events: [
      { id: 'e1', t: 0.2, kind: 'action', action: 'click mouse button' },
      { id: 'e2', t: 3.1, kind: 'action', action: 'comedy-freeze twist' },
    ],
  }
);
assert.ok(['funk-creator', 'groovy-hiphop'].includes(quahdTheme.generator?.identity?.substyle), `Expected creator substyle, got ${quahdTheme.generator?.identity?.substyle}`);
assert.ok(Array.isArray(quahdTheme.musicCuts) && quahdTheme.musicCuts.length >= 1, 'Expected auto musicCut on twist-bw line');

for (const act of ['click', 'comedy-freeze', 'wrong', 'correct', 'whip']) {
  const cues = actionRecipes({ id: `ev-${act}`, eventId: 'e1', actionType: act, gain: 0.6, pan: 0, span: 0.4 }, 2.0, 60);
  assert.ok(Array.isArray(cues) && cues.length > 0, `Expected non-empty cues for actionType '${act}'`);
}

// 5b. actionTypeFor + generateThemeAudioPlan auto-route 5 new Creator Shorts micro-SFX
assert.equal(actionTypeFor({ action: 'Chuyển trắng đen ngắt nhạc twist' }), 'comedy-freeze');
assert.equal(actionTypeFor({ action: 'Đánh dấu X bản cũ giật khựng' }), 'wrong');
assert.equal(actionTypeFor({ action: 'Tick xanh bản mới mượt 60fps' }), 'correct');
assert.equal(actionTypeFor({ action: 'Kéo đường cong speedramp tăng tốc' }), 'whip');
assert.equal(actionTypeFor({ action: 'Bấm nút bật công tắc Motion Blur' }), 'click');

const microEventsTl = {
  duration: 10,
  bpm: 124,
  scenes: [{ start: 0, dur: 10 }],
  vo: [{ t: 0.2, d: 2.0, x: 'Test lời' }],
  events: [
    { id: 'me1', scene: 0, t: 0.5, action: 'Bấm nút bật công tắc Motion Blur' },
    { id: 'me2', scene: 0, t: 2.0, action: 'Kéo đường cong speedramp tăng tốc' },
    { id: 'me3', scene: 0, t: 4.0, action: 'Chuyển trắng đen ngắt nhạc twist' },
    { id: 'me4', scene: 0, t: 6.0, action: 'Đánh dấu X bản cũ giật khựng' },
    { id: 'me5', scene: 0, t: 8.0, action: 'Tick xanh bản mới mượt 60fps' },
  ],
};
const microRaw = generateThemeAudioPlan({ brief: 'Mẹo edit CapCut Quạ HD', creative: { archetype: 'quahd-short' }, scenes: [{ name: 'Demo' }] }, microEventsTl);
assert.deepEqual(microRaw.cues.map(c => c.actionType), ['click', 'whip', 'comedy-freeze', 'wrong', 'correct']);
const microCompiled = compileAudioPlan(microRaw, microEventsTl);
const microSamples = microCompiled.events.filter(e => e.sampleId).map(e => e.sampleId);
for (const expectedSample of ['mouse-click', 'whip-fast', 'record-scratch', 'buzz-wrong', 'ding-correct']) {
  assert.ok(microSamples.includes(expectedSample), `Expected compiled sample '${expectedSample}' in ${JSON.stringify(microSamples)}`);
}

// 6. Adaptive Motion Blur & Audio Cut runtime contract checks
const runtimeSrc = fs.readFileSync(path.resolve('web/runtime.js'), 'utf8');
assert.match(runtimeSrc, /sampleFrameAdaptive/);
assert.match(runtimeSrc, /cutG/);
assert.match(runtimeSrc, /musicCut\(/);
const renderSrc = fs.readFileSync(path.resolve('src/render.mjs'), 'utf8');
assert.match(renderSrc, /height > width/);
assert.match(renderSrc, /samples/);

// 7. speedrampWarp monotonicity & 5 Quạ HD skills rendering across portrait & landscape
for (const curve of ['ease-in', 'ease-out', 'in-out', 'mid']) {
  assert.equal(speedrampWarp(0, curve), 0);
  assert.equal(speedrampWarp(1, curve), 1);
  let prev = -1;
  for (let i = 0; i <= 20; i++) {
    const val = speedrampWarp(i / 20, curve);
    assert.ok(val >= prev - 1e-12, `Curve ${curve} non-monotonic at i=${i}: ${prev} -> ${val}`);
    assert.ok(val >= 0 && val <= 1);
    prev = val;
  }
}

function makeMockCtx() {
  const ops = [];
  const stateStack = [];
  const makeGrad = () => ({ addColorStop() {} });
  const ctx = {
    fillStyle: '#000000',
    strokeStyle: '#ffffff',
    lineWidth: 1,
    globalAlpha: 1,
    font: '700 24px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    filter: 'none',
    save() { stateStack.push({ globalAlpha: ctx.globalAlpha, fillStyle: ctx.fillStyle, filter: ctx.filter }); },
    restore() { const s = stateStack.pop(); if (s) Object.assign(ctx, s); },
    beginPath() {},
    closePath() {},
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    arc(x, y, r) { ops.push(['arc', x, y, r]); },
    rect(x, y, w, h) { ops.push(['rect', x, y, w, h]); },
    roundRect(x, y, w, h) { ops.push(['roundRect', x, y, w, h]); },
    fill() { ops.push(['fill']); },
    stroke() { ops.push(['stroke']); },
    clip() {},
    fillRect(x, y, w, h) { ops.push(['fillRect', x, y, w, h]); },
    strokeRect(x, y, w, h) { ops.push(['strokeRect', x, y, w, h]); },
    fillText(text, x, y) { ops.push(['fillText', text, Math.round(x * 10) / 10, Math.round(y * 10) / 10]); },
    strokeText(text, x, y) { ops.push(['strokeText', text, x, y]); },
    measureText(text) { return { width: String(text || '').length * 12 }; },
    translate() {},
    rotate() {},
    scale() {},
    setTransform() {},
    getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
    setLineDash() {},
    createLinearGradient: makeGrad,
    createRadialGradient: makeGrad,
  };
  return { ctx, ops };
}

for (const [W, H] of [[720, 1280], [1280, 720]]) {
  const skills = ['commentCard', 'speedrampCurve', 'beforeAfterSplit', 'bwTwistZoom', 'tutorialFrame'];
  for (const skill of skills) {
    const { ctx: c1, ops: o1 } = makeMockCtx();
    const V1 = { R: { ctx: c1, W, H, S: Math.min(W, H), U: Math.min(W, H) / 100, portrait: H > W, now: 0.4, bg: hex => { c1.fillRect(0, 0, W, H); return hex; } } };
    const kit1 = createReelKit(V1);
    kit1.drawReelBlock({ skill, bg: 'dark', text: 'MẪU TEST\nNHANH', sub: 'Chi tiết thử nghiệm', params: { curve: 'mid' } }, { t: 0.4, dur: 2.0, palette: DEFAULT_REEL_PALETTE });
    assert.equal(c1.filter, 'none', `Filter leaked after ${skill}`);
    assert.ok(o1.some(o => o[0] === 'fillText'), `${skill} must draw text`);

    const { ctx: c2, ops: o2 } = makeMockCtx();
    const V2 = { R: { ctx: c2, W, H, S: Math.min(W, H), U: Math.min(W, H) / 100, portrait: H > W, now: 1.5, bg: hex => { c2.fillRect(0, 0, W, H); return hex; } } };
    const kit2 = createReelKit(V2);
    kit2.drawReelBlock({ skill, bg: 'dark', text: 'MẪU TEST\nNHANH', sub: 'Chi tiết thử nghiệm', params: { curve: 'mid' } }, { t: 1.5, dur: 2.0, palette: DEFAULT_REEL_PALETTE });
    assert.notDeepEqual(o1, o2, `Skill ${skill} must animate cleanly between t=0.4 and t=1.5 (${W}x${H})`);

    // Direct widget helper invocation on V.kit
    const { ctx: c3, ops: o3 } = makeMockCtx();
    const V3 = { R: { ctx: c3, W, H, S: Math.min(W, H), U: Math.min(W, H) / 100, portrait: H > W, now: 0.8 } };
    const kit3 = createReelKit(V3);
    assert.equal(typeof kit3[skill], 'function', `Expected direct helper V.kit.${skill}`);
    kit3[skill]({ t: 0.8, dur: 2.0, text: 'TRỰC TIẾP', sub: 'Chế độ tự do' });
    assert.equal(c3.filter, 'none', `Filter leaked after direct V.kit.${skill}`);
    assert.ok(o3.some(o => o[0] === 'fillText'), `Direct V.kit.${skill} must render cleanly`);
  }
}

// 8. compileReelPlan supports 45s/60s + optional vo + archetype
const fb60 = buildFallbackReelPlan({ brandName: 'Quạ Lab', duration: 60, format: 'tiktok' });
assert.equal(validateReelPlan(fb60, { duration: 60 }).ok, true);
const compiledSilent45 = compileReelPlan(null, { duration: 45, format: 'tiktok', brandName: 'Quạ Lab' });
assert.equal(compiledSilent45.timeline.bars, 24);
assert.equal(compiledSilent45.timeline.duration, 45);
assert.equal(compiledSilent45.storyboard.creative.narration, 'none');

const sampleVo = [{ id: 'v1', t: 0.1, d: 1.5, x: 'Khoan đã!', beatRole: 'twist-bw', dramaticPause: true }];
const compiledVo60 = compileReelPlan(fb60, { duration: 60, format: 'tiktok', brandName: 'Quạ Lab', vo: sampleVo, archetype: 'quahd-short' });
assert.equal(compiledVo60.timeline.bars, 32);
assert.equal(compiledVo60.timeline.vo.length, 1);
assert.equal(compiledVo60.storyboard.creative.narration, 'voiceover');
assert.equal(compiledVo60.storyboard.creative.archetype, 'quahd-short');
assert.ok(Array.isArray(compiledVo60.audioPlan.musicCuts) && compiledVo60.audioPlan.musicCuts.length >= 1, 'Expected auto musicCuts compiled onto audioPlan');

const tlWithVo = buildReelTimeline(fb60, { fps: 30, vo: sampleVo });
assert.equal(tlWithVo.vo.length, 1);

// 9. Explainer with comment-hook / twist-bw must NOT trigger shortsPacing in stageVoice
{
  const voiceSamples = concatF32(makeSilence(0.15), makeTone(0.30), makeSilence(0.45), makeTone(0.30), makeSilence(0.20));
  const wavBuf = encodeWav(voiceSamples, sr);
  const ttsServer = http.createServer(async (req, res) => {
    for await (const _ of req) {}
    res.writeHead(200, { 'content-type': 'audio/wav' });
    res.end(wavBuf);
  });
  await new Promise(r => ttsServer.listen(0, '127.0.0.1', r));
  const tmpProjects = fs.mkdtempSync(path.join(os.tmpdir(), 'quahd-pacing-'));
  try {
    const cfg = loadConfig();
    cfg.projectsDir = tmpProjects;
    cfg.cacheDir = path.join(tmpProjects, '.cache');
    cfg.deepgram = { key: '' };
    cfg.tts = { ...cfg.tts, url: `http://127.0.0.1:${ttsServer.address().port}`, key: 'mock', voiceId: 'mock', header: 'x-api-key' };
    const agent = new Agent(cfg);

    const makeSb = (scriptGenre, archetype) => {
      const sampleLine = 'Tại sao bạn biết rõ ràng sáng mai phải dậy sớm đi làm nhưng đến hai giờ sáng vẫn cố thức để lướt điện thoại không ngừng nghỉ trên giường mỗi tối muộn đến mức quên hết giờ giấc như thế?';
      return {
        title: `Pacing ${scriptGenre}`,
        font: 'Be Vietnam Pro',
        bpm: 100,
        creative: {
          planningVersion: 4,
          narration: 'voiceover',
          voiceFraction: 0.85,
          scriptGenre,
          ...(archetype ? { archetype } : {}),
        },
        productionKit: {},
        scenes: [{
          dur: 10,
          lead: 0.1,
          tail: 0.3,
          utteranceIds: ['u1'],
          events: [],
          holds: [],
          render_plan: { engines: ['canvas2d'] },
          lines: [{ id: 'u1', sourceId: 'u1', beatRole: 'comment-hook', text: sampleLine, say: sampleLine }],
        }],
      };
    };

    const idExp = agent.create('Explainer Pacing Regression', { duration: 10, format: 'youtube' });
    agent.saveMeta(idExp, { scriptGenre: 'explainer' });
    fs.mkdirSync(path.join(agent.dir(idExp), 'vo'), { recursive: true });
    fs.writeFileSync(path.join(agent.dir(idExp), 'storyboard.json'), JSON.stringify(makeSb('explainer', 'explainer')));
    await agent.stageVoice(idExp);
    const expDur = JSON.parse(fs.readFileSync(path.join(agent.dir(idExp), 'storyboard.json'), 'utf8')).scenes[0].lines[0].d;

    const idShort = agent.create('Creator Short Pacing', { duration: 10, format: 'tiktok' });
    agent.saveMeta(idShort, { scriptGenre: 'creator_short' });
    fs.mkdirSync(path.join(agent.dir(idShort), 'vo'), { recursive: true });
    fs.writeFileSync(path.join(agent.dir(idShort), 'storyboard.json'), JSON.stringify(makeSb('creator_short', 'quahd-short')));
    await agent.stageVoice(idShort);
    const shortDur = JSON.parse(fs.readFileSync(path.join(agent.dir(idShort), 'storyboard.json'), 'utf8')).scenes[0].lines[0].d;

    assert.ok(expDur > 1.15, `Explainer with comment-hook must NOT trigger shortsPacing (got d=${expDur}s)`);
    assert.ok(shortDur < expDur - 0.15, `creator_short must stay brisker than explainer (short=${shortDur}s vs exp=${expDur}s)`);
  } finally {
    ttsServer.closeAllConnections();
    await new Promise(r => ttsServer.close(r));
    fs.rmSync(tmpProjects, { recursive: true, force: true });
  }
}

console.log('✔ selftest-quahd-upgrade passed');
