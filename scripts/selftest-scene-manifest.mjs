import assert from 'node:assert/strict';
import { SCENE_MANIFEST_VERSION, sceneManifestPrompt, validateSceneManifest } from '../src/scene-manifest.mjs';
import { compileSceneManifest } from '../src/scene-compiler.mjs';

const storyboard = { scenes: [
  { utteranceIds: ['u1'], events: [{ id: 'open' }] },
  { utteranceIds: ['u2'], events: [{ id: 'close' }] },
] };
const timeline = { scenes: [{ start: 0, dur: 4 }, { start: 4, dur: 3 }], events: [
  { id: 'open', scene: 0, t: 1 }, { id: 'close', scene: 1, t: 6 },
] };
const assets = [{ id: 'switch-photo', kind: 'image', file: 'media/switch.png' }];
const valid = { version: SCENE_MANIFEST_VERSION, scenes: [
  { id: 'intro', start: 0, duration: 4, utteranceIds: ['u1'], intent: 'Introduce the tactile object',
    representation: { kind: 'canvas', engine: 'canvas2d' }, elements: [
      { id: 'switch', type: 'shape', engine: 'canvas2d', props: { shape: 'rect', color: '#ffffff', bounds: { x: .2, y: .3, w: .4, h: .2 } } },
      { id: 'caption', type: 'text', props: { text: 'Bàn phím cơ', bounds: { x: .1, y: .2, w: .8, h: .12 } } },
    { id: 'reference', type: 'image', engine: 'image', props: { assetId: 'switch-photo', bounds: { x: .1, y: .1, w: .8, h: .7 }, fit: 'contain' } },
    ], events: [{ id: 'open', time: 1, elementIds: ['switch'] }], motion: [{ id: 'switch-rise', eventId: 'open', target: 'switch', type: 'rise' }] },
  { id: 'outro', start: 4, duration: 3, utteranceIds: ['u2'], intent: 'Close',
    representation: { kind: 'html', engine: 'html' }, elements: [], events: [{ id: 'close', time: 2, elementIds: [] }], motion: [] },
] };

const validResult = validateSceneManifest(valid, { storyboard, timeline, assets });
assert.equal(validResult.ok, true, JSON.stringify(validResult.issues));
assert.deepEqual(validResult.issues, []);
const prompt = sceneManifestPrompt({ storyboard, timeline });
assert.match(prompt, /Return exactly one JSON object/);
assert.match(prompt, /utteranceIds/);
assert.match(prompt, /timeline-event-id/);
const compilerFixture = structuredClone(valid); compilerFixture.scenes[0].elements.pop();
const compiled = compileSceneManifest(compilerFixture, { header: 'const PROJECT={};', runtimeCapabilities: ['canvas2d'] });
assert.match(compiled.projectSource, /function s1\(t\)/);
assert.match(compiled.projectSource, /V\.eventElapsed\("open",t\)/);
assert.equal(compiled.sourceMap[0].sceneId, 'intro');
assert.equal(compiled.manifestHash.length, 64);

const bad = structuredClone(valid);
bad.scenes[0].events[0].time = 4.1;
bad.scenes[0].elements.push({ id: 'caption', type: 'text', props: { text: 'duplicate', bounds: { x: .1, y: .1, w: .2, h: .1 } } });
bad.scenes[0].elements[2].props.assetId = 'missing-svg-key';
bad.scenes[1].representation.engine = 'shader';
bad.scenes[1].utteranceIds = ['u1'];
const invalidResult = validateSceneManifest(bad, { storyboard, timeline, assets, capabilities: ['canvas2d', 'html', 'svg', 'd3', 'three', 'image', 'video', 'lottie'] });
assert.equal(invalidResult.ok, false);
for (const code of ['event_time_out_of_range', 'duplicate_element_id', 'asset_not_registered', 'engine_not_supported', 'utterance_assignment_mismatch'])
  assert.ok(invalidResult.issues.some(issue => issue.code === code), `missing ${code}: ${JSON.stringify(invalidResult.issues)}`);

const repeat = validateSceneManifest(bad, { storyboard, timeline, assets, capabilities: ['canvas2d', 'html', 'svg', 'd3', 'three', 'image', 'video', 'lottie'] });
assert.deepEqual(repeat.issues, invalidResult.issues, 'validation issues must be deterministic');
assert.ok(invalidResult.issues.every(issue => issue.sceneId && issue.field && issue.severity === 'high'));
const mismatch = structuredClone(valid); mismatch.scenes[0].elements[0].engine = 'three';
assert.ok(validateSceneManifest(mismatch, { storyboard, timeline, assets }).issues.some(issue => issue.code === 'element_engine_mismatch'));
const missingEvent = structuredClone(valid); missingEvent.scenes[1].events = [];
assert.ok(validateSceneManifest(missingEvent, { storyboard, timeline, assets }).issues.some(issue => issue.code === 'timeline_event_missing'));
const unsupported = structuredClone(valid); unsupported.scenes[0].elements[0].type = 'three-object';
assert.throws(() => compileSceneManifest(unsupported, { runtimeCapabilities: ['canvas2d'] }), /Compiler capability unavailable/);
console.log('Scene manifest v1 validates unique IDs, utterance ownership, assets, engine capabilities and scene-local event time');
