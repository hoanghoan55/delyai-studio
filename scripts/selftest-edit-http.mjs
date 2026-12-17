import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { startServer } from '../src/server.mjs';

const prevScopedEnv = process.env.SCENE_EDIT_SCOPED_ENABLED;
delete process.env.SCENE_EDIT_SCOPED_ENABLED;
assert.equal(loadConfig().sceneEditScopedEnabled, true, 'sceneEditScopedEnabled must default to true');
process.env.SCENE_EDIT_SCOPED_ENABLED = '0';
assert.equal(loadConfig().sceneEditScopedEnabled, false, 'SCENE_EDIT_SCOPED_ENABLED=0 must disable scoped editing');
if (prevScopedEnv === undefined) delete process.env.SCENE_EDIT_SCOPED_ENABLED;
else process.env.SCENE_EDIT_SCOPED_ENABLED = prevScopedEnv;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-edit-http-'));
let requests = 0, payload, outputTokens = 45, find = "return 'old'", replace = "return 'new'";
const router = http.createServer(async (req, res) => {
  requests++; let text = ''; for await (const chunk of req) text += chunk;
  payload = JSON.parse(text);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ model: 'mock', usage: { prompt_tokens: 321, completion_tokens: outputTokens }, choices: [{ message: { content: JSON.stringify({ patches: [{ find, replace }] }) } }] }));
});
let app;
try {
  await new Promise(resolve => router.listen(0, '127.0.0.1', resolve));
  const cfg = { projectsDir: root, host: '127.0.0.1', port: 0, tts: { url: '', language: 'vi' }, router: { url: `http://127.0.0.1:${router.address().port}`, model: 'mock', maxTokens: 6000, idleTimeoutMs: 5000 }, userEditTokenBudget: 0, sceneEditScopedEnabled: true };
  const agent = new Agent(cfg), id = agent.create('HTTP edit'), dir = agent.dir(id);
  const body = "function s1(t) { return 'old'; }\nconst SCENES = [{dur:2, draw:s1}];\nfunction score(K) {}";
  const storyboard = JSON.stringify({ scenes: [{ name: 'One', visual: 'test' }], palette: {}, font: 'Arial' });
  for (const [name, value] of Object.entries({ 'body.js': body, 'project.js': body, 'header.js': '', 'storyboard.json': storyboard, 'timeline.json': JSON.stringify({ scenes: [{ start: 0, dur: 2 }], vo: [] }) })) fs.writeFileSync(path.join(dir, name), value);
  app = await startServer(cfg);
  const base = `http://127.0.0.1:${app.address().port}`, hash = createHash('sha256').update(storyboard).digest('hex');
  const request = { instruction: 'Đổi màu', scope: { kind: 'scene', sceneIndex: 0, hash } };
  const post = (url, value) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });
  let res = await post(`/api/projects/${id}/edit/preflight`, request), data = await res.json();
  assert.equal(res.status, 200); assert.equal(data.status, 'needs_budget_choice'); assert.equal(requests, 0);
  res = await post(`/api/projects/${id}/edit`, request); data = await res.json();
  assert.equal(data.status, 'needs_budget_choice'); assert.equal(requests, 0);
  res = await fetch(`${base}/api/projects/${id}`); data = await res.json();
  assert.equal(data.meta.editBudget.pending.instruction, 'Đổi màu');
  await post(`/api/projects/${id}/edit/cancel-pending`, {});
  res = await fetch(`${base}/api/projects/${id}`); data = await res.json(); assert.equal(data.meta.editBudget.pending, null);
  res = await post(`/api/projects/${id}/edit/preflight`, { ...request, scope: { ...request.scope, hash: 'stale' } }); assert.equal(res.status, 409);
  res = await post(`/api/projects/${id}/edit`, { instruction: 'Đổi màu', scope: { kind: 'scene', sceneIndex: 0 } });
  data = await res.json();
  assert.equal(res.status, 200); assert.equal(data.status, 'needs_budget_choice', 'pending scene edit without hash must remain resumable');
  await new Promise(resolve => app.close(resolve)); app = null;

  agent.saveMeta(id, { editBudget: { limitTokens: 100000, spentTokens: 0, reservedTokens: 0 } });
  agent.stageValidate = async () => ({ ok: true, errors: [], warns: [] });
  const result = await agent.edit(id, 'Đổi màu', { scope: { kind: 'scene', sceneIndex: 0 } });
  assert.equal(result.ok, true); assert.equal(requests, 1); assert.equal(payload.max_tokens, 4000);
  assert.equal(agent.meta(id).editBudget.spentTokens, 366); assert.equal(agent.meta(id).editBudget.reservedTokens, 0);
  assert.equal(agent.meta(id).editBudget.lastUsageEstimated, false);
  outputTokens = 4500; find = "return 'new'"; replace = "return 'newer'";
  await agent.edit(id, 'Đổi màu', { scope: { kind: 'scene', sceneIndex: 0 } });
  assert.equal(agent.meta(id).editBudget.spentTokens, 5187);
  assert.equal(agent.meta(id).editBudget.lastOutputExceeded, true);
  assert.equal(agent.meta(id).editBudget.lastOutputTokens, 4500);
  console.log('Scene edit HTTP preflight and router accounting checks passed');
} finally {
  if (app) await new Promise(resolve => app.close(resolve));
  await new Promise(resolve => router.close(resolve)); fs.rmSync(root, { recursive: true, force: true });
}
