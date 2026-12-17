// Exercise the real store with a snapshot-only React hook and deferred API responses.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api } from '../web/src/api.mjs';

const stateFileUrl = new URL('../web/src/state.mjs', import.meta.url);
const source = fs.readFileSync(stateFileUrl, 'utf8')
  .replace("import { useSyncExternalStore } from 'react';", 'const useSyncExternalStore = (_, snapshot) => snapshot();')
  .replace(/from\s+['"](\.\.?\/[^'"]+)['"]/g, (_, rel) => `from ${JSON.stringify(new URL(rel, stateFileUrl).href)}`);
const { selectProject, reload, setS, useS, send, newVideoDraft, chooseDesign, setDraftFor } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
globalThis.EventSource = class { close() {} };
const pending = [];
api.project = id => new Promise(resolve => pending.push({ id, resolve }));
const payload = duration => ({ meta: { duration, format: 'youtube', language: 'vi' }, chat: [] });

selectProject('old');
pending.shift().resolve(payload(60));
await Promise.resolve();
assert.equal(useS().duration, 60);
selectProject(null);
assert.equal(useS().meta, null);
assert.equal(useS().duration, 15);
setS({ duration: 15 });
let submitted;
api.chat = async body => { submitted = body; return { id: 'new' }; };
await send('Video mới');
assert.equal(submitted.duration, 15);
assert.equal(submitted.id, undefined);
console.log('✔ New project clears old metadata and submits the current duration');

selectProject('slow');
const stale = pending.shift();
selectProject(null);
setS({ duration: 120 });
stale.resolve(payload(60));
await Promise.resolve();
assert.equal(useS().duration, 120);
assert.equal(useS().meta, null);
console.log('✔ Late project response cannot overwrite the new draft');

selectProject('same');
const firstVisit = pending.shift();
selectProject(null);
selectProject('same');
pending.shift().resolve(payload(45));
await Promise.resolve();
firstVisit.resolve(payload(90));
await Promise.resolve();
assert.equal(useS().duration, 45);
const refresh = reload('same');
pending.shift().resolve(payload(15));
await refresh;
assert.equal(useS().duration, 15);
console.log('✔ Reopening the same project rejects the previous visit, allows current refresh');

const collections = [{ id: 'group-a', designs: [{ version: 1, defaults: { format: 'youtube', language: 'vi' } }, { version: 2, defaults: { format: 'tiktok', language: 'en' } }] }, { id: 'group-b', designs: [] }];
setS({ collections });
newVideoDraft('group-a');
assert.equal(useS().duration, 90); assert.equal(useS().format, 'tiktok'); assert.equal(useS().designVersion, 2);
chooseDesign(1); assert.equal(useS().format, 'youtube');
setDraftFor('collection:group-a', 'A draft');
newVideoDraft('group-b'); setDraftFor('collection:group-b', 'B draft');
newVideoDraft('group-a'); chooseDesign(1);
assert.equal(useS().drafts['collection:group-a'], 'A draft');
let finish;
api.chat = body => { submitted = body; return new Promise(resolve => { finish = resolve; }); };
api.projects = async () => []; api.collections = async () => collections;
const outgoing = send('Fresh content');
assert.equal(submitted.collectionId, 'group-a'); assert.equal(submitted.designVersion, 1); assert.equal(submitted.duration, 90);
newVideoDraft('group-b');
finish({ id: 'late-a', collectionId: 'group-a' }); await outgoing;
assert.equal(useS().id, null); assert.equal(useS().collectionId, 'group-b');
assert.equal(useS().drafts['collection:group-b'], 'B draft');
console.log('✔ Project drafts keep separate text/defaults; late video creation cannot hijack another project');
let fail;
api.chat = () => new Promise((_resolve, reject) => { fail = reject; });
const failedOldSend = send('Will fail after switching');
newVideoDraft('group-a');
fail(new Error('Old request failed')); await failedOldSend;
assert.equal(useS().sendError, '');
console.log('✔ A failed request from another project does not overwrite the current draft error state');

// Regression: choosing a design style (e.g. 3D Điện ảnh) or resetting to Tự động must NOT wipe selected voice or format.
setS({
  format: 'tiktok',
  ttsProviderSel: 'elevenlabs',
  ttsVoiceSel: 'wTJvwlFAK7sKSnLggHpF',
});
chooseDesign(null);
setS({ stylePreset: 'preset:tactile_3d' });
assert.equal(useS().format, 'tiktok');
assert.equal(useS().ttsProviderSel, 'elevenlabs');
assert.equal(useS().ttsVoiceSel, 'wTJvwlFAK7sKSnLggHpF');

chooseDesign(null);
setS({ stylePreset: '' });
assert.equal(useS().format, 'tiktok');
assert.equal(useS().ttsProviderSel, 'elevenlabs');
assert.equal(useS().ttsVoiceSel, 'wTJvwlFAK7sKSnLggHpF');

chooseDesign(1, { preserveUserSelections: true });
assert.equal(useS().format, 'tiktok');
assert.equal(useS().ttsProviderSel, 'elevenlabs');
assert.equal(useS().ttsVoiceSel, 'wTJvwlFAK7sKSnLggHpF');

api.chat = async body => { submitted = body; return { id: 'styled-3d' }; };
setS({ stylePreset: 'preset:world_3d' });
await send('Cách xây một con đường nhựa không bị lún');
assert.equal(submitted.visualPresentation, 'world_action');
setS({ stylePreset: 'preset:tactile_3d' });
await send('Giới thiệu sản phẩm 3D');
assert.equal(submitted.visualPresentation, 'editorial_slide');
assert.equal(submitted.format, 'tiktok');
assert.equal(submitted.ttsProvider, 'elevenlabs');
assert.equal(submitted.ttsVoiceId, 'wTJvwlFAK7sKSnLggHpF');
selectProject(null);
console.log('✔ Selecting style preset or clearing design preserves user-selected voice and aspect ratio');
