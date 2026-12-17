#!/usr/bin/env node
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildFallbackReelPlan, REEL_BPM } from '../src/reel/schema.mjs';
import { buildReelTimeline, compileReelPlan, inspectReelFrames } from '../src/reel/compiler.mjs';
import { makeHeader } from '../src/timeline.mjs';
import { generateThemeAudioPlan } from '../src/theme-audio.mjs';
import { compileAudioPlan } from '../src/audio-plan.mjs';
import { staticCheck } from '../src/validate.mjs';

// 1. Frame-accurate bar grid at 15s/30s x 30fps/60fps (Review Focus #1)
const mediaAssets = [
  { id: 'upload-logo', kind: 'image', role: 'logo', file: 'media/upload-logo.png', width: 512, height: 512 },
  { id: 'upload-demo', kind: 'video', role: 'screen-recording', file: 'media/upload-demo.mp4', duration: 8, width: 1920, height: 1080 },
  { id: 'upload-shot', kind: 'image', role: 'screenshot', file: 'media/upload-shot.png', width: 1280, height: 720 },
];

for (const duration of [15, 30]) {
  for (const fps of [30, 60]) {
    for (const assets of [[], mediaAssets]) {
      const plan = buildFallbackReelPlan({ brandName: 'Claude Code', tagline: 'Terminal AI', duration, assets });
      const tl = buildReelTimeline(plan, { fps });
      assert.equal(tl.bpm, REEL_BPM);
      assert.equal(tl.duration, duration);
      assert.equal(tl.fps, fps);
      const totalFrames = tl.scenes.reduce((s, sc) => s + Math.round(sc.dur * fps), 0);
      assert.equal(totalFrames, duration * fps, `Exact frame count at ${duration}s/${fps}fps`);
      // Every scene start + dur equals next scene start (zero gap/overlap)
      for (let i = 1; i < tl.scenes.length; i++) {
        assert.ok(
          Math.abs((tl.scenes[i - 1].start + tl.scenes[i - 1].dur) - tl.scenes[i].start) < 1e-6,
          `Adjacent scene boundary mismatch at ${i} (${duration}s/${fps}fps)`
        );
      }
      // Every scene dur is exact integer frames / fps
      for (const sc of tl.scenes) {
        assert.ok(Math.abs(sc.dur * fps - Math.round(sc.dur * fps)) < 1e-9);
      }
    }
  }
}

// 2. Beat-locked events: downbeat on beat 0 of every block, beat events on rhythmic skills, riser 2 beats before outroLockup
const plan15 = buildFallbackReelPlan({ brandName: 'Claude Code', tagline: 'Terminal AI', duration: 15 });
const tl15 = buildReelTimeline(plan15, { fps: 30 });
const beatSec = 60 / REEL_BPM;
for (let i = 0; i < plan15.blocks.length; i++) {
  const b = plan15.blocks[i];
  const sc = tl15.scenes[i];
  const downbeat = tl15.events.find(e => e.scene === i && e.kind === 'downbeat');
  assert.ok(downbeat, `Block ${i} (${b.skill}) must have downbeat event`);
  assert.ok(Math.abs(downbeat.t - sc.start) < 1e-3);

  if (['wordSwap', 'shapeMorph', 'easingLines', 'bigStat'].includes(b.skill)) {
    const beats = tl15.events.filter(e => e.scene === i && e.kind === 'beat');
    assert.equal(beats.length, b.span * 4 - 1, `Rhythmic skill ${b.skill} must emit beats 1..span*4-1`);
    for (let k = 1; k <= b.span * 4 - 1; k++) {
      assert.ok(beats.some(e => Math.abs(e.t - (sc.start + k * beatSec)) < 2e-3));
    }
  }
}
const outroIdx = plan15.blocks.length - 1;
const riserEvent = tl15.events.find(e => e.kind === 'riser');
assert.ok(riserEvent, 'Must emit riser event 2 beats before outroLockup');
assert.equal(riserEvent.scene, outroIdx - 1);
assert.ok(Math.abs(riserEvent.t - (tl15.scenes[outroIdx].start - 2 * beatSec)) < 2e-3);

// 3. compileReelPlan output, beat-locked 128 BPM audio, header, body, staticCheck
const compiled = compileReelPlan(plan15, { format: 'youtube', fps: 30, assets: [] });
assert.equal(compiled.timeline.duration, 15);
assert.equal(compiled.eventPlan.ok, true, `eventPlan errors: ${compiled.eventPlan.errors.join('; ')}`);
assert.equal(compiled.audioPlan.sections[0].groove.bpm, 128);
assert.equal(compiled.audioPlan.sections[0].groove.swing, 0);
assert.equal(compiled.audioPlan.sections[0].groove.humanizeMs, 0);
assert.ok(compiled.audioPlan.cues.length >= compiled.timeline.scenes.length);
assert.ok(compiled.audioPlan.events.some(e => e.bus === 'music' && (e.t + (e.dur || 0)) > 12));
assert.ok(!compiled.header.includes('từ độ dài TTS thật'), 'Silent reel header must not claim TTS origin');
assert.ok(compiled.body.includes('drawReelBlock'));
assert.ok(compiled.body.includes('const SCENES='));
assert.ok(compiled.body.includes('dur:'), 'SCENES must pass explicit dur to drawReelBlock');
assert.doesNotThrow(() => new vm.Script(compiled.project, { filename: 'project.js' }));
assert.deepEqual(staticCheck(compiled.project), []);

// Check every SFX event in compiled.audioPlan is bound in compiled.body via V.eventElapsed
const sfxEventIds = new Set(compiled.audioPlan.events.filter(e => e.bus === 'sfx' && e.eventId).map(e => e.eventId));
for (const evId of sfxEventIds) {
  assert.ok(compiled.body.includes(`V.eventElapsed('${evId}'`) || compiled.body.includes(`V.eventElapsed("${evId}"`), `Missing V.eventElapsed binding for ${evId}`);
}

// 4. setup(V) asset loading for image, video, and logoAssetId (deduplicated)
const plan30Media = buildFallbackReelPlan({ brandName: 'Delyai', tagline: 'Studio AI', duration: 30, assets: mediaAssets });
const compiledMedia = compileReelPlan(plan30Media, { format: 'tiktok', fps: 60, assets: mediaAssets });
assert.equal(compiledMedia.timeline.duration, 30);
assert.equal(compiledMedia.timeline.fps, 60);
assert.equal(compiledMedia.eventPlan.ok, true);
assert.deepEqual(staticCheck(compiledMedia.project), []);
// V.image for logoAssetId (only once even though logoBurst and outroLockup both reference it)
const logoCalls = compiledMedia.body.match(/V\.image\(["']upload-logo["']/g) || [];
assert.equal(logoCalls.length, 1, 'Logo asset must be loaded once in setup(V)');
assert.ok(compiledMedia.body.includes('V.video("upload-demo","media/upload-demo.mp4")'));
assert.ok(compiledMedia.body.includes('V.image("upload-shot","media/upload-shot.png")'));

// 5. makeHeader preserves TTS origin comment for voiceover projects, switches for silent reel
const voHeader = makeHeader({
  title: 'Test VO',
  font: 'Inter',
  tl: { bpm: 120, bar: 2, duration: 4, fps: 30, scenes: [{ start: 0, dur: 4, bars: 2 }], vo: [{ t: 0.5, d: 2, x: 'Xin chào', scene: 0 }] },
  creative: { planningVersion: 4, narration: 'voiceover' },
});
assert.ok(voHeader.includes('từ độ dài TTS thật'));

// 6. generateThemeAudioPlan + compileAudioPlan beat-locked check
const barTl = { timing: 'bars', bpm: 128, duration: 15, scenes: [{ start: 0, dur: 15 }], vo: [], events: [{ id: 's1-downbeat', scene: 0, t: 0, action: 'bật sáng mở màn' }] };
const barTheme = generateThemeAudioPlan({ brief: 'Video chill lofi', creative: { narration: 'none' }, scenes: [{ name: 'Mở' }] }, barTl);
assert.equal(barTheme.sections[0].groove.bpm, 128);
assert.equal(barTheme.sections[0].groove.swing, 0);
assert.equal(barTheme.sections[0].groove.humanizeMs, 0);
const barCompiled = compileAudioPlan(barTheme, { ...barTl, bpm: 100 });
assert.equal(barCompiled.sections[0].groove.bpm, 128);

// 7. Static block detector catches a frozen block (>0.5s without motion) and totalFrames mismatch
const goodSamples = plan15.blocks.flatMap((_, idx) => [
  { blockIndex: idx, phase: 'start', rgba: new Uint8ClampedArray([10, 20, 30, 255, 10, 20, 30, 255]) },
  { blockIndex: idx, phase: 'mid', rgba: new Uint8ClampedArray([200, 50, 40, 255, 10, 20, 30, 255]) },
  { blockIndex: idx, phase: 'end', rgba: new Uint8ClampedArray([40, 180, 90, 255, 200, 50, 40, 255]) },
]);
assert.equal(inspectReelFrames(goodSamples, plan15, { totalFrames: 450, fps: 30 }).ok, true);

const frozenSamples = structuredClone(goodSamples);
frozenSamples[3].rgba = new Uint8ClampedArray([10, 10, 10, 255, 10, 10, 10, 255]);
frozenSamples[4].rgba = new Uint8ClampedArray([10, 10, 10, 255, 10, 10, 10, 255]);
frozenSamples[5].rgba = new Uint8ClampedArray([10, 10, 10, 255, 10, 10, 10, 255]);
const frozenCheck = inspectReelFrames(frozenSamples, plan15, { totalFrames: 450, fps: 30 });
assert.equal(frozenCheck.ok, false);
assert.ok(frozenCheck.errors.some(e => e.includes('đứng yên')));

const halfFrozenSamples = structuredClone(goodSamples);
halfFrozenSamples[5].rgba = structuredClone(halfFrozenSamples[4].rgba); // mid === end (~0.94s frozen)
const halfFrozenCheck = inspectReelFrames(halfFrozenSamples, plan15, { totalFrames: 450, fps: 30 });
assert.equal(halfFrozenCheck.ok, false);
assert.ok(halfFrozenCheck.errors.some(e => e.includes('đứng yên')));

const badFrameCount = inspectReelFrames(goodSamples, plan15, { totalFrames: 448, fps: 30 });
assert.equal(badFrameCount.ok, false);

console.log('✔ selftest-reel-compiler passed');
