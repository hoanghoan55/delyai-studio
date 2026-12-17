import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { editVisionEstimate, editVisionMessages, parseEditVision } from '../src/edit-vision.mjs';
import { estimateEdit } from '../src/edit-budget.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-edit-vision-'));
try {
  const cfg = { projectsDir: root, router: { maxTokens: 4000 }, userEditTokenBudget: 1000000, sceneEditVisionReview: true };
  const agent = new Agent(cfg), id = agent.create('vision'), dir = agent.dir(id);
  const body = "function s1(t) { return 'old scene'; }\nfunction s2(t) { return 'other scene'; }\nconst SCENES = [{dur:2, draw:s1}, {dur:2, draw:s2}];\nfunction score(K) {}";
  const files = { 'body.js': body, 'project.js': body, 'header.js': '', 'storyboard.json': JSON.stringify({ scenes: [{ name: 'One' }, { name: 'Two' }] }), 'timeline.json': JSON.stringify({ scenes: [{ start: 0, dur: 2 }, { start: 2, dur: 2 }], vo: [] }) };
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), value);
  const scope = { kind: 'scene', sceneIndex: 0 }, instruction = 'Đổi chữ';
  const estimate = editVisionEstimate(instruction);
  assert.ok(estimate.totalTokens >= estimateEdit(editVisionMessages(instruction, 'A'.repeat(16000), 'A'.repeat(16000)), 2048).totalTokens);
  assert.throws(() => parseEditVision('{"regression":null,"issues":[]}'), /không đủ bằng chứng/);
  assert.throws(() => parseEditVision('{"regression":true,"issues":[]}'), /thiếu bằng chứng/);
  let captures = 0, codeCalls = 0, reviewCalls = 0, review = '{"regression":false,"issues":[]}';
  agent._captureEditScene = async () => { captures++; return 'ZmFrZQ=='; };
  agent.stageValidate = async () => ({ ok: true, errors: [], warns: [] });
  agent._llm = async (project, label, messages, onTok, kind, options) => {
    assert.equal(options.userEdit, true);
    agent.addCost(project, label, { prompt_tokens: 20, completion_tokens: 10 }, 'userEdit');
    if (label === 'critic') { reviewCalls++; assert.equal(kind, 'critic'); return { text: review }; }
    codeCalls++; const current = fs.readFileSync(path.join(dir, 'body.js'), 'utf8');
    return { text: JSON.stringify({ patches: [{ find: current.includes('old scene') ? "return 'old scene'" : "return 'new scene'", replace: current.includes('old scene') ? "return 'new scene'" : "return 'changed scene'" }] }) };
  };
  assert.ok(agent.preflightEdit(id, instruction, { scope }).budget.estimate.visionReview);
  const result = await agent.edit(id, instruction, { scope });
  assert.equal(result.visualReview, 'reviewed_no_detected_regression');
  assert.equal(captures, 2); assert.equal(codeCalls, 1); assert.equal(reviewCalls, 1);
  assert.equal(agent.meta(id).editBudget.spentTokens, 60); assert.equal(agent.meta(id).editBudget.lastActualTokens, 60); assert.equal(agent.meta(id).editBudget.reservedTokens, 0);
  const prior = fs.readFileSync(path.join(dir, 'project.js'));
  review = '{"regression":true,"issues":["Chữ bị che"]}';
  await assert.rejects(agent.edit(id, instruction, { scope }), /Chữ bị che/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'project.js')), prior);
  const evidenceRoot = path.join(dir, 'edit-evidence');
  const evidence = fs.readdirSync(evidenceRoot).map(name => path.join(evidenceRoot, name));
  const rejected = evidence.find(folder => JSON.parse(fs.readFileSync(path.join(folder, 'review.json'))).status === 'rolled_back');
  assert.ok(rejected, 'review evidence survives rollback');
  assert.equal(fs.readFileSync(path.join(rejected, 'before.jpg')).toString(), 'fake');
  assert.equal(fs.readFileSync(path.join(rejected, 'after.jpg')).toString(), 'fake');
  assert.match(JSON.parse(fs.readFileSync(path.join(rejected, 'review.json'))).error, /Chữ bị che/);
  assert.equal(agent.meta(id).editBudget.spentTokens, 120); assert.equal(agent.meta(id).editBudget.reservedTokens, 0);
  review = '{"regression":null,"issues":[]}';
  await assert.rejects(agent.edit(id, instruction, { scope }), /không đủ bằng chứng/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'project.js')), prior);
  assert.equal(agent.meta(id).editBudget.spentTokens, 180);
  const priorReviewCalls = reviewCalls;
  agent._llm = async (project, label) => {
    assert.equal(label, 'edit');
    agent.addCost(project, label, { prompt_tokens: 20, completion_tokens: 5000 }, 'userEdit');
    const b = agent.meta(project).editBudget;
    agent.saveMeta(project, { editBudget: { ...b, lastOutputExceeded: true } });
    return { text: JSON.stringify({ patches: [{ find: "return 'new scene'", replace: "return 'changed scene'" }] }) };
  };
  await assert.rejects(agent.edit(id, instruction, { scope }), /không gọi model chấm ảnh/);
  assert.equal(reviewCalls, priorReviewCalls); assert.deepEqual(fs.readFileSync(path.join(dir, 'project.js')), prior);
  assert.equal(agent.meta(id).editBudget.spentTokens, 5200);
  agent._llm = async (project, label) => {
    agent.addCost(project, label, { prompt_tokens: 20, completion_tokens: label === 'critic' ? 3000 : 10 }, 'userEdit');
    const b = agent.meta(project).editBudget;
    agent.saveMeta(project, { editBudget: { ...b, lastOutputExceeded: label === 'critic', lastReservationExceeded: false } });
    return { text: label === 'critic' ? '{"regression":false,"issues":[]}' : JSON.stringify({ patches: [{ find: "return 'new scene'", replace: "return 'changed scene'" }] }) };
  };
  await assert.rejects(agent.edit(id, instruction, { scope }), /kiểm tra hình ảnh vượt giới hạn token/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'project.js')), prior);
  console.log('scene edit vision budget and rollback OK');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
