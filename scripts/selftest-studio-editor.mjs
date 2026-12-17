import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ManifestEditorStore } from '../src/editor/manifest-store.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-editor-'));
const id = 'fixture', dir = path.join(root, id); fs.mkdirSync(dir);
const manifest = { version: 1, scenes: [{ id: 'scene-1', start: 0, duration: 4, intent: 'Title', utteranceIds: [],
  representation: { kind: 'canvas2d', engine: 'canvas2d' }, elements: [
    { id: 'title', type: 'text', engine: 'canvas2d', props: { text: 'Bản gốc', color: '#ffffff', size: .06, font: 'Unbounded', bounds: { x: .1, y: .2, w: .8, h: .12 } } },
  ], events: [{ id: 'hit', time: 1, elementIds: ['title'] }], motion: [{ id: 'rise', eventId: 'hit', target: 'title', type: 'rise', duration: .4 }] }] };
const storyboard = { title: 'Fixture', scenes: [{ utteranceIds: [] }] };
const timeline = { scenes: [{ start: 0, dur: 4 }], events: [{ id: 'hit', scene: 0, t: 1 }], vo: [{ file: 'voice.wav' }], audioPlan: { sections: [{ id: 'bed', start: 0, end: 4 }], events: [{ id: 'sfx-hit' }] } };
for (const [name, value] of Object.entries({ 'scene-manifest.json': manifest, 'storyboard.json': storyboard, 'timeline.json': timeline, 'header.js': '/* runtime header */' }))
  fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
let meta = { sceneManifestV1: true, engine: 'manifest-v1', format: 'youtube', versions: 0, render: null };
const providerCalls = { n: 0 };
const agent = { cfg: {}, dir: () => dir, meta: () => meta, saveMeta: (_id, patch) => { meta = { ...meta, ...patch }; fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta)); },
  _writeProject: (_id, source) => { fs.writeFileSync(path.join(dir, 'body.js'), source); fs.writeFileSync(path.join(dir, 'project.js'), source); },
  _llm: async (_id, _label, _messages, _onToken, _kind, options) => { providerCalls.n++; if (!options?.userEdit) throw new Error('Unexpected model call'); return { text: JSON.stringify({ commands: [{ type: 'set_element', sceneId: 'scene-1', elementId: 'title', values: { text: 'AI đề xuất' } }] }) }; } };

try {
  const store = new ManifestEditorStore(agent, ['Unbounded']);
  let snapshot = store.snapshot(id);
  assert.equal(snapshot.capabilities.text, true);
  assert.equal(snapshot.capabilities.audioGain, true);
  assert.deepEqual(snapshot.capabilities.audioBuses, { music: true, sfx: true, vo: true });
  assert.equal(snapshot.scenes[0].elements[0].values.text, 'Bản gốc');
  const req = (revision, commands) => ({ expectedRevision: revision, mutationId: crypto.randomUUID(), commands });

  snapshot = await store.mutate(id, req(snapshot.revision, [{ type: 'set_element', sceneId: 'scene-1', elementId: 'title', values: { text: 'Chữ đã sửa' } }]));
  assert.equal(snapshot.scenes[0].elements[0].values.text, 'Chữ đã sửa');
  assert.equal(meta.editorProtectedFields[0].value, 'Chữ đã sửa');
  snapshot = await store.mutate(id, req(snapshot.revision, [{ type: 'set_audio_gain', bus: 'music', gain: 0.5 }]));
  assert.equal(snapshot.audioSettings.music, 0.5);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'editor-audio.json'))), { music: 0.5, sfx: 1, vo: 1 });
  snapshot = await store.history(id, { expectedRevision: snapshot.revision, mutationId: crypto.randomUUID(), direction: 'undo' });
  assert.equal(snapshot.audioSettings.music, 1);
  snapshot = await store.history(id, { expectedRevision: snapshot.revision, mutationId: crypto.randomUUID(), direction: 'redo' });
  assert.equal(snapshot.audioSettings.music, 0.5);
  assert.equal(providerCalls.n, 0);
  const beforeNoop = snapshot.revision;
  const noop = await store.mutate(id, req(snapshot.revision, [{ type: 'set_audio_gain', bus: 'music', gain: 0.5 }]));
  assert.equal(noop.changed, false); assert.equal(noop.revision, beforeNoop);
  const replayRequest = req(snapshot.revision, [{ type: 'set_element', sceneId: 'scene-1', elementId: 'title', values: { text: 'Idempotent edit' } }]);
  const firstReplay = await store.mutate(id, replayRequest), duplicateReplay = await store.mutate(id, replayRequest);
  assert.equal(firstReplay.revision, duplicateReplay.revision);
  await assert.rejects(store.mutate(id, { ...replayRequest, commands: [{ type: 'set_element', sceneId: 'scene-1', elementId: 'title', values: { text: 'Changed payload' } }] }), error => error.code === 'MUTATION_ID_REUSED');
  snapshot = firstReplay;
  const concurrentRevision = snapshot.revision;
  const concurrent = await Promise.allSettled([
    store.mutate(id, req(concurrentRevision, [{ type: 'set_element', sceneId: 'scene-1', elementId: 'title', values: { color: '#ff0000' } }])),
    store.mutate(id, req(concurrentRevision, [{ type: 'set_element', sceneId: 'scene-1', elementId: 'title', values: { color: '#00ff00' } }])),
  ]);
  assert.equal(concurrent.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(concurrent.filter(result => result.status === 'rejected' && result.reason.code === 'STALE_REVISION').length, 1);
  snapshot = concurrent.find(result => result.status === 'fulfilled').value;
  const currentManifest = fs.readFileSync(path.join(dir, 'scene-manifest.json'), 'utf8');
  const currentProject = fs.readFileSync(path.join(dir, 'project.js'), 'utf8');
  const currentMeta = fs.readFileSync(path.join(dir, 'meta.json'), 'utf8');
  const currentAudio = fs.readFileSync(path.join(dir, 'editor-audio.json'), 'utf8');
  fs.writeFileSync(path.join(dir, '.studio-editor', 'transaction.json'), JSON.stringify({ before: {
    'scene-manifest.json': currentManifest, 'project.js': currentProject, 'meta.json': currentMeta, 'editor-audio.json': currentAudio,
  } }));
  fs.writeFileSync(path.join(dir, 'scene-manifest.json'), '{crash partial write');
  assert.equal(store.recover(id), true);
  assert.equal(fs.readFileSync(path.join(dir, 'scene-manifest.json'), 'utf8'), currentManifest);
  assert.equal(fs.readFileSync(path.join(dir, 'project.js'), 'utf8'), currentProject);
  await assert.rejects(store.mutate(id, req(snapshot.revision - 1, [{ type: 'set_audio_gain', bus: 'music', gain: 1 }])) , error => error.code === 'STALE_REVISION');
  await assert.rejects(store.mutate(id, req(snapshot.revision, [{ type: 'set_audio_gain', bus: 'unknown', gain: 1 }])), error => error.code === 'UNSUPPORTED_FIELD');
  const quote = await store.createProposal(id, { instruction: 'Make the title shorter', expectedRevision: snapshot.revision, scope: { sceneId: 'scene-1' } });
  assert.equal(quote.status, 'ready');
  const proposal = await store.createProposal(id, { instruction: 'Make the title shorter', expectedRevision: snapshot.revision, scope: { sceneId: 'scene-1' }, confirmBudget: true });
  assert.equal(proposal.protectedConflicts.length, 1);
  await assert.rejects(store.applyProposal(id, proposal.proposalId, { expectedRevision: snapshot.revision, mutationId: crypto.randomUUID(), overrideManualFields: [] }), error => error.code === 'PROTECTED_FIELD_APPROVAL_REQUIRED');
  const staleRevision = snapshot.revision;
  snapshot = await store.mutate(id, req(snapshot.revision, [{ type: 'set_element', sceneId: 'scene-1', elementId: 'title', values: { color: '#eeeeee' } }]));
  await assert.rejects(store.applyProposal(id, proposal.proposalId, { expectedRevision: staleRevision, mutationId: crypto.randomUUID(), overrideManualFields: ['scene-1/title/text'] }), error => error.code === 'STALE_REVISION');
  const fresh = await store.createProposal(id, { instruction: 'Make the title shorter', expectedRevision: snapshot.revision, scope: { sceneId: 'scene-1' }, confirmBudget: true });
  snapshot = await store.applyProposal(id, fresh.proposalId, { expectedRevision: snapshot.revision, mutationId: crypto.randomUUID(), overrideManualFields: ['scene-1/title/text'] });
  assert.equal(snapshot.scenes[0].elements[0].values.text, 'AI đề xuất');
  assert.equal(providerCalls.n, 2, 'only explicitly requested proposals may call the provider');
  console.log('Studio editor fixture: manual edits, idempotency, no-op, concurrent stale guard, journal recovery, gain history, protected AI proposal approval and zero provider calls for manual edits passed');
} finally {
  const resolved = path.resolve(root), temp = path.resolve(os.tmpdir());
  if (!resolved.startsWith(temp + path.sep)) throw new Error('Refusing unsafe fixture cleanup');
  fs.rmSync(resolved, { recursive: true, force: true });
}
