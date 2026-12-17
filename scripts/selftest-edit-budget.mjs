import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Agent } from '../src/agent.mjs';
import { budgetView, editBudget, estimateEdit } from '../src/edit-budget.mjs';
import { sceneEditContext, guardSceneText } from '../src/scene-edit.mjs';
import { buildTools } from '../src/ai-tools.mjs';
import { beginEditTransaction, commitEditTransaction } from '../src/edit-transaction.mjs';
import { compareEditVisualWarnings } from '../src/edit-visual-regression.mjs';
import { applyPatches } from '../src/patch.mjs';
import { topLevelFunctions } from '../src/codegen.mjs';
import { guardVisualPatch } from '../src/review-loop.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-edit-budget-'));
try {
  const cfg = { projectsDir: root, router: { maxTokens: 4000 }, userEditTokenBudget: 100000 };
  const agent = new Agent(cfg), id = agent.create('test edit'), dir = agent.dir(id);
  const incomplete = path.join(root, 'incomplete-metadata'); fs.mkdirSync(incomplete);
  fs.writeFileSync(path.join(incomplete, 'meta.json'), JSON.stringify({ status: 'error' }));
  assert.doesNotThrow(() => agent.reconcileInterrupted());
  assert.equal(JSON.parse(fs.readFileSync(path.join(incomplete, 'meta.json'))).status, 'error');
  const body = "function s1(t) { return 'old scene'; }\nfunction s2(t) { return 'unrelated scene'; }\nconst SCENES = [{dur:2, draw:s1}, {dur:2, draw:s2}];\nfunction score(K) {}";
  const sb = { scenes: [{ name: 'First', visual: 'first' }, { name: 'Second', visual: 'SECRET_OTHER_SCENE' }], palette: {}, font: 'Arial' };
  const tl = { scenes: [{ start: 0, dur: 2 }, { start: 2, dur: 2 }], vo: [{ t: 0, x: 'first VO' }, { t: 2, x: 'SECRET_OTHER_VO' }] };
  for (const [file, data] of Object.entries({ 'body.js': body, 'project.js': body, 'header.js': '', 'storyboard.json': JSON.stringify(sb), 'timeline.json': JSON.stringify(tl) })) fs.writeFileSync(path.join(dir, file), data);
  const scope = { kind: 'scene', sceneIndex: 0 }, instruction = 'Đổi hình cảnh này';
  const context = sceneEditContext(body, 0, sb, tl);
  assert.ok(context.prompt.includes('old scene'));
  assert.ok(!context.prompt.includes('unrelated scene') && !context.prompt.includes('SECRET_OTHER_SCENE') && !context.prompt.includes('SECRET_OTHER_VO'));
  const globalsBody = "const PAL={paper:'#123'}; const UNUSED='SECRET_OTHER_CONSTANT'; function s1(t){return PAL.paper;} function s2(t){return UNUSED;} const SCENES=[{draw:s1,dur:2},{draw:s2,dur:2}]; function score(K) {}";
  const globals = sceneEditContext(globalsBody, 0, sb, tl, 'youtube', 'const PROJECT={"title":"demo","fps":30};');
  assert.match(globals.prompt, /const PAL=/); assert.match(globals.prompt, /\["title","fps"\]/);
  assert.ok(!globals.prompt.includes('SECRET_OTHER_CONSTANT'));
  const textBefore = "function s1(t){type('Giữ nguyên câu này',0,0);}";
  const textAfter = "function s1(t){type('Rút ngắn câu',0,0);}";
  assert.throws(() => guardSceneText(textBefore, textAfter, 0, 'Đổi bố cục, giữ nguyên nội dung'), /thay đổi nội dung/);
  assert.doesNotThrow(() => guardSceneText(textBefore, textAfter, 0, 'Hãy sửa chữ cho ngắn hơn'));
  assert.doesNotThrow(() => guardSceneText(textBefore, textBefore, 0, 'giữ nguyên chữ'));
  assert.doesNotThrow(() => guardSceneText("function s1(t){type('Giữ nguyên câu này',0,0,'rgba(7, 10, 16, 0.82)');}", "function s1(t){type('Giữ nguyên câu này',0,0,'rgba(8, 11, 17, 0.9)');}", 0, 'giữ nguyên nội dung'));
  assert.equal(sceneEditContext('const invalid = {', 0, sb, tl), null);
  assert.equal(editBudget({}, { userEditTokenBudget: 0 }).limitTokens, 0);
  const estimate = estimateEdit([{ role: 'user', content: 'xin chào' }], 40);
  assert.equal(budgetView({ limitTokens: 0, spentTokens: 0, reservedTokens: 0 }, estimate).fits, false);

  agent.saveMeta(id, { cost: { into: 0, out: 0, selfRepair: 1000000, rounds: {} }, editBudget: { limitTokens: 0, spentTokens: 0, reservedTokens: 0 } });
  let calls = 0;
  agent._llm = async (project, label, messages, onTok, kind, options) => {
    calls++; assert.equal(options.userEdit, true); assert.equal(options.maxTokens, 4000);
    agent.addCost(project, label, { prompt_tokens: 100, completion_tokens: 20 }, 'userEdit');
    return { text: JSON.stringify({ patches: [{ find: "return 'old scene'", replace: "return 'new scene'" }] }) };
  };
  agent.stageValidate = async () => ({ ok: true, errors: [], warns: [] });
  let result = await agent.edit(id, instruction, { scope });
  assert.equal(result.status, 'needs_budget_choice'); assert.equal(calls, 0);
  assert.equal(agent.meta(id).editBudget.pending.instruction, instruction);
  const pre = agent.preflightEdit(id, instruction, { scope });
  result = await agent.edit(id, instruction, { scope, extraTokens: pre.budget.estimate.totalTokens });
  assert.equal(result.ok, true); assert.equal(calls, 1);
  assert.equal(result.editVisualChecks.status, 'baseline_unavailable');
  assert.match(fs.readFileSync(path.join(dir, 'body.js'), 'utf8'), /new scene/);
  assert.equal(agent.meta(id).editBudget.spentTokens, 120);
  assert.equal(agent.meta(id).editBudget.reservedTokens, 0);
  assert.equal(agent.meta(id).cost.autoRepair, 1000000);
  assert.equal(agent.meta(id).cost.userEdit, 120);

  // A comparable prior validation blocks newly introduced measurable layout problems.
  const fingerprint = createHash('sha256').update(JSON.stringify(agent.meta(id).format || 'youtube'));
  for (const name of ['project.js', 'timeline.json', 'storyboard.json']) fingerprint.update(name).update('\0').update(fs.readFileSync(path.join(dir, name))).update('\0');
  const priorWarning = 'Cảnh 1: chữ CẮT CỤT tại t=1';
  assert.equal(compareEditVisualWarnings([priorWarning], ['Cảnh 1: chữ CẮT CỤT tại t=2']).regressions.length, 0);
  assert.equal(compareEditVisualWarnings(null, [priorWarning]).checked, false);
  // Real regression still flagged even with editedScenes specified
  assert.equal(compareEditVisualWarnings([priorWarning], [priorWarning, 'Cảnh 2: hai chữ ĐÈ NHAU'], { editedScenes: [1] }).regressions.length, 1);
  // Cap-unmasking in an unmodified scene when prior hit 3-warning per-rule limit must NOT falsely roll back
  const cappedBefore = [
    'Cảnh 6: chữ "A" nằm ngoài khung HOÀN TOÀN',
    'Cảnh 5: chữ "B" nằm ngoài khung HOÀN TOÀN',
    'Cảnh 6: chữ "C" nằm ngoài khung HOÀN TOÀN',
    'Cảnh 2: CHỮ BỊ UI CHE tại project.js:1',
    'Cảnh 5: CHỮ BỊ UI CHE tại project.js:2',
    'Cảnh 5: CHỮ BỊ UI CHE tại project.js:3',
  ];
  assert.equal(
    compareEditVisualWarnings(cappedBefore, [
      'Cảnh 2: CHỮ BỊ UI CHE tại project.js:1',
      'Cảnh 3: chữ "D" nằm ngoài khung HOÀN TOÀN',
    ], { editedScenes: [6] }).regressions.length,
    0,
  );
  // Global cap-unmasking with strict net warning reduction (6 -> 2) even without editedScenes must NOT falsely roll back
  assert.equal(
    compareEditVisualWarnings(cappedBefore, [
      'Cảnh 6: CHỮ BỊ UI CHE tại project.js:10',
      'Cảnh 6: chữ "A" nằm ngoài khung HOÀN TOÀN',
    ]).regressions.length,
    0,
  );
  // Severity downgrade (`nằm ngoài khung` -> `CHỮ BỊ UI CHE`) in edited scene without increasing scene/total count must NOT falsely roll back
  assert.equal(
    compareEditVisualWarnings(
      ['Cảnh 6: chữ "A" nằm ngoài khung HOÀN TOÀN'],
      ['Cảnh 6: CHỮ BỊ UI CHE tại project.js:10'],
      { editedScenes: [6] },
    ).regressions.length,
    0,
  );
  agent.saveMeta(id, { editBudget: { ...agent.meta(id).editBudget, limitTokens: 100000 }, validation: { ok: true, warns: [priorWarning], editFingerprint: fingerprint.digest('hex') } });
  const beforeRegression = fs.readFileSync(path.join(dir, 'project.js'));
  agent._llm = async (project, label) => {
    agent.addCost(project, label, { prompt_tokens: 20, completion_tokens: 10 }, 'userEdit');
    return { text: JSON.stringify({ patches: [{ find: "return 'new scene'", replace: "return 'layout regression'" }] }) };
  };
  agent.stageValidate = async () => ({ ok: true, errors: [], warns: [priorWarning, 'Cảnh 2: hai chữ ĐÈ NHAU'] });
  await assert.rejects(agent.edit(id, instruction, { scope }), /tạo thêm lỗi bố cục/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'project.js')), beforeRegression);
  assert.equal(agent.meta(id).validation.warns.length, 1);
  assert.equal(agent.meta(id).editBudget.spentTokens, 150);

  // Failed validation must restore source and prior validation/render metadata, but retain usage.
  const prior = fs.readFileSync(path.join(dir, 'project.js'));
  fs.writeFileSync(path.join(dir, 'preview.jpg'), 'original preview');
  agent.saveMeta(id, { editBudget: { ...agent.meta(id).editBudget, limitTokens: 100000 }, validation: { ok: true }, render: { file: 'out.mp4' } });
  agent._llm = async (project, label) => {
    agent.addCost(project, label, { prompt_tokens: 90, completion_tokens: 10 }, 'userEdit');
    return { text: JSON.stringify({ patches: [{ find: "return 'new scene'", replace: "return 'bad scene'" }] }) };
  };
  agent.stageValidate = async () => { fs.writeFileSync(path.join(dir, 'preview.jpg'), 'bad preview'); fs.writeFileSync(path.join(dir, 'cues.json'), '{}'); return { ok: false, errors: ['bad'], warns: [] }; };
  await assert.rejects(agent.edit(id, instruction, { scope }), /không qua kiểm tra/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'project.js')), prior);
  assert.deepEqual(agent.meta(id).validation, { ok: true });
  assert.equal(agent.meta(id).render.file, 'out.mp4');
  assert.equal(fs.readFileSync(path.join(dir, 'preview.jpg'), 'utf8'), 'original preview');
  assert.equal(fs.existsSync(path.join(dir, 'cues.json')), false);
  assert.equal(agent.meta(id).editBudget.spentTokens, 250);
  assert.equal(agent.meta(id).editBudget.reservedTokens, 0);
  assert.equal(agent.meta(id).editBudget.pending.instruction, instruction);
  assert.equal(agent.meta(id).editBudget.pending.reason, 'edit_failed');
  assert.match(agent.meta(id).editBudget.pending.error || '', /không qua kiểm tra/);

  // A second edit is rejected while the first is awaiting a provider response.
  let release, entered; const started = new Promise(resolve => { entered = resolve; });
  agent._llm = async () => { entered(); await new Promise(resolve => { release = resolve; }); throw new Error('provider unavailable'); };
  const running = agent.edit(id, instruction, { scope }); await started;
  await assert.rejects(agent.edit(id, instruction, { scope }), /lượt sửa khác/);
  release(); await assert.rejects(running, /provider unavailable/);
  assert.equal(agent.meta(id).editBudget.reservedTokens, 0);
  const userSpent = agent.meta(id).editBudget.spentTokens;
  agent.saveMeta(id, { cost: { ...agent.meta(id).cost, autoRepair: 0 }, editBudget: { ...agent.meta(id).editBudget, limitTokens: 0 } });
  agent._llm = async (project, label, messages, onTok, kind, options) => {
    assert.equal(options.userEdit, undefined);
    agent.addCost(project, label, { prompt_tokens: 30, completion_tokens: 10 });
    return { text: JSON.stringify({ patches: [{ find: "return 'new scene'", replace: "return 'auto scene'" }] }) };
  };
  agent.stageValidate = async () => ({ ok: true, errors: [], warns: [] });
  assert.equal((await agent.edit(id, instruction, { owner: 'automatic' })).ok, true);
  assert.equal(agent.meta(id).editBudget.spentTokens, userSpent);
  assert.equal(agent.meta(id).cost.autoRepair, 40);
  const toolId = agent.create('tool budget'); fs.writeFileSync(path.join(agent.dir(toolId), 'project.js'), body);
  let owner;
  agent.edit = async (project, instruction, options) => { owner = options.owner; return { status: 'needs_budget_choice', ok: false }; };
  const tools = buildTools(agent, toolId, { editOwner: 'userEdit' });
  assert.match(await tools.revise_project.execute({ instruction: 'Sửa video' }, {}), /CHƯA ĐỦ NGÂN SÁCH/);
  assert.equal(owner, 'userEdit'); assert.equal(agent.meta(toolId).awaiting.reason, 'edit_budget');
  const crashId = agent.create('interrupted edit'), crashDir = agent.dir(crashId);
  fs.writeFileSync(path.join(crashDir, 'project.js'), body);
  const beforeCrash = agent.meta(crashId); beginEditTransaction(crashDir, beforeCrash);
  fs.writeFileSync(path.join(crashDir, 'project.js'), 'candidate');
  agent.saveMeta(crashId, { status: 'running', versions: 1, editBudget: { limitTokens: 1000, spentTokens: 0, reservedTokens: 500, reservationCharged: false,
    inFlight: { instruction: 'Dời chữ', scope: { kind: 'project' }, baseVersion: 0 } } });
  agent.reconcileInterrupted();
  assert.equal(fs.readFileSync(path.join(crashDir, 'project.js'), 'utf8'), body);
  assert.equal(agent.meta(crashId).versions, 0);
  assert.equal(agent.meta(crashId).editBudget.spentTokens, 500);
  assert.equal(agent.meta(crashId).editBudget.pending.reason, 'interrupted');
  const committedId = agent.create('committed edit'), committedDir = agent.dir(committedId);
  fs.writeFileSync(path.join(committedDir, 'project.js'), body); beginEditTransaction(committedDir, agent.meta(committedId));
  fs.writeFileSync(path.join(committedDir, 'project.js'), 'accepted'); commitEditTransaction(committedDir);
  agent.saveMeta(committedId, { status: 'running', versions: 1, editBudget: { limitTokens: 1000, spentTokens: 100, reservedTokens: 500, reservationCharged: true,
    inFlight: { instruction: 'Đã sửa', scope: { kind: 'project' }, baseVersion: 0 } } });
  agent.reconcileInterrupted();
  assert.equal(fs.readFileSync(path.join(committedDir, 'project.js'), 'utf8'), 'accepted');
  assert.equal(agent.meta(committedId).editBudget.spentTokens, 100);
  assert.equal(agent.meta(committedId).editBudget.pending, null);

  // Direct JS block single-scene rewrite inserting brand-new setup1(V) + replacing s1(t) must succeed and stay scene-scoped.
  const jsReply = "```js\nfunction setup1(V) {\n  V.svg('s1-icon', '<svg viewBox=\"0 0 100 100\"><circle cx=\"50\" cy=\"50\" r=\"40\"/></svg>');\n}\nfunction s1(t) {\n  V.drawSVG('s1-icon', { x: 10, y: 10, w: 80, h: 80 });\n  return 'rewritten scene 1';\n}\n```";
  const rewritten = applyPatches(body, jsReply, ['s1', 'setup1']);
  assert.ok(rewritten && rewritten.includes('function setup1(V)') && rewritten.includes('rewritten scene 1') && rewritten.includes("return 'unrelated scene'"),
    'applyPatches must insert new setup1(V) before s1(t) and keep s2 untouched');
  assert.doesNotThrow(() => guardVisualPatch(body, rewritten, [{ scene: 1 }]),
    'guardVisualPatch must allow newly inserted setup1(V) for target scene 1');
  assert.throws(() => guardVisualPatch(body, body.replace('function s2', 'function setup2(V){}\nfunction s2'), [{ scene: 1 }]),
    /phạm vi/, 'guardVisualPatch must still block adding setup2 when editing scene 1');

  // "toàn bộ cảnh 1" + "giữ nguyên giọng đọc và nhạc" + polite "?" must stay scene-scoped and hit direct edit in agent.chat().
  const chatAgent = new Agent(cfg);
  const chatId = chatAgent.create('direct scene edit chat'), chatDir = chatAgent.dir(chatId);
  for (const [file, data] of Object.entries({ 'body.js': body, 'project.js': body, 'header.js': '', 'storyboard.json': JSON.stringify(sb), 'timeline.json': JSON.stringify(tl) })) {
    fs.writeFileSync(path.join(chatDir, file), data);
  }
  chatAgent.saveMeta(chatId, { status: 'ready', validation: { ok: true, warns: [], errors: [] }, editBudget: { limitTokens: 100000, spentTokens: 0, reservedTokens: 0 } });
  const prepScene = chatAgent._prepareEdit(chatId, 'Sửa lại toàn bộ cảnh 1 và giữ nguyên giọng đọc, nhạc nền', { kind: 'scene', sceneIndex: 0 });
  assert.equal(prepScene.scope.kind, 'scene', '"toàn bộ cảnh 1" must NOT escalate to whole-project scope');
  assert.equal(prepScene.scope.sceneIndex, 0);
  let directChatLlmCalls = 0;
  chatAgent._llm = async (project, label) => {
    directChatLlmCalls++;
    chatAgent.addCost(project, label, { prompt_tokens: 40, completion_tokens: 30 }, 'userEdit');
    return { text: jsReply };
  };
  chatAgent.stageValidate = async () => ({ ok: true, errors: [], warns: [] });
  await chatAgent.chat(chatId, 'Sửa lại toàn bộ cảnh 1 giúp tôi nhé? Giữ nguyên giọng đọc và nhạc nền.', {
    targetScene: { index: 0, hash: createHash('sha256').update(JSON.stringify(sb)).digest('hex') },
  });
  assert.equal(directChatLlmCalls, 1, 'chat() with explicit targetScene + preservation clause must take direct scene edit fast-path');
  assert.match(fs.readFileSync(path.join(chatDir, 'body.js'), 'utf8'), /function setup1\(V\)/);
  assert.match(fs.readFileSync(path.join(chatDir, 'body.js'), 'utf8'), /rewritten scene 1/);

  // Attempt 0 returning {"patches":[]} during user scene edit must NOT abort early — must retry and apply Attempt 1.
  let retryCalls = 0;
  chatAgent._llm = async (project, label) => {
    retryCalls++;
    chatAgent.addCost(project, label, { prompt_tokens: 25, completion_tokens: 15 }, 'userEdit');
    if (retryCalls === 1) return { text: '{"patches":[]}' };
    return { text: "```js\nfunction s1(t) {\n  return 'applied on retry';\n}\n```" };
  };
  const retryRes = await chatAgent.edit(chatId, 'Làm nội dung cảnh 1 rõ hơn', { scope: { kind: 'scene', sceneIndex: 0 } });
  assert.equal(retryRes.ok, true);
  assert.equal(retryCalls, 2, 'Empty {"patches":[]} on user edit must retry Attempt 1 instead of failing immediately');
  assert.match(fs.readFileSync(path.join(chatDir, 'body.js'), 'utf8'), /applied on retry/);

  // sceneEditContext removes conflicting SCENES instruction and injects only target scene diagnostics.
  const diagAgent = new Agent(cfg);
  const diagId = diagAgent.create('scene diagnostics'), diagDir = diagAgent.dir(diagId);
  for (const [file, data] of Object.entries({ 'body.js': body, 'project.js': body, 'header.js': '', 'storyboard.json': JSON.stringify(sb), 'timeline.json': JSON.stringify({ ...tl, audioPlan: { events: [], sections: [] } }) })) {
    fs.writeFileSync(path.join(diagDir, file), data);
  }
  diagAgent.saveMeta(diagId, {
    status: 'ready',
    validation: { ok: true, warns: ['Cảnh 1: chữ hơi nhỏ', 'Cảnh 2: SECRET_WARN_OTHER'] },
    critique: { problems: [{ scene: 1, severity: 'high', where: 'card', issue: 'Mờ tương phản', fix: 'Tăng nền tối' }, { scene: 2, severity: 'high', where: 'bg', issue: 'SECRET_CRITIC_OTHER', fix: 'nope' }] },
  });
  const prepDiag = diagAgent._prepareEdit(diagId, 'Làm cảnh 1 rõ hơn', { kind: 'scene', sceneIndex: 0 });
  const userPrompt = prepDiag.messages[1].content;
  assert.doesNotMatch(userPrompt, /Chỉ viết setup\(V\), sN\(t\), SCENES với dur đã khóa/, 'Conflicting V4 SCENES directive must not appear in single-scene edit prompt');
  assert.ok(userPrompt.includes('Mờ tương phản') && userPrompt.includes('Cảnh 1: chữ hơi nhỏ'), 'Target scene layout/critic issues must be injected');
  assert.ok(!userPrompt.includes('SECRET_WARN_OTHER') && !userPrompt.includes('SECRET_CRITIC_OTHER'), 'Other scene warnings must never leak into target scene prompt');

  // topLevelFunctions must handle regex literals with quotes/braces inside scene code cleanly via AST.
  const regexBody = "function s1(t) { const re = /['\"{}]/g; return re.test('a') ? 'ok' : 'no'; }\nfunction s2(t) { return 'second'; }\n";
  const astFns = topLevelFunctions(regexBody);
  assert.deepEqual(astFns.map(f => f.name), ['s1', 's2']);
  assert.ok(astFns.every(f => f.complete), 'Regex literal with quotes/braces must not break topLevelFunctions');

  console.log('Scene edit budget, scope, rollback and concurrency checks passed');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
