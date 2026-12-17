import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { chat } from '../src/llm.mjs';
import { critiqueVideo } from '../src/critique.mjs';
import { runWithConcurrency, mergeSceneCandidates } from '../src/parallel-scene-repair.mjs';
import { encodeWav } from '../src/wav.mjs';

let passed = 0;
const ok = msg => { passed++; console.log('✔ ' + msg); };

// 1. runWithConcurrency: cap, ordering, abort propagation.
{
  let inFlight = 0, maxInFlight = 0;
  const out = await runWithConcurrency([10, 20, 30, 40, 50], 2, async (v, idx) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise(r => setTimeout(r, (5 - idx) * 8));
    inFlight--;
    return `${idx}:${v * 2}`;
  });
  assert.ok(maxInFlight === 2, `expected maxInFlight=2, got ${maxInFlight}`);
  assert.deepEqual(out, ['0:20', '1:40', '2:60', '3:80', '4:100']);

  let aborted = false;
  await assert.rejects(
    runWithConcurrency([1, 2, 3, 4], 1, async (v) => {
      if (v === 2) aborted = true;
      return v;
    }, { shouldAbort: () => aborted }),
    e => e.code === 'JOB_CANCELLED',
  );
  ok('runWithConcurrency caps parallelism, keeps output order, and propagates cancellation');
}

// 2. mergeSceneCandidates: multi-scene merge + setupN insertion + invalid scene isolation.
{
  const baseBody = [
    'function sharedHelper(x) { return x * 2; }',
    'function s1(t) { bg("#111111"); ctx.fillStyle = "#aa0000"; ctx.fillRect(0, 0, 10, 10); }',
    'function s2(t) { bg("#222222"); ctx.fillStyle = "#00aa00"; ctx.fillRect(0, 0, 10, 10); }',
    'function s3(t) { bg("#333333"); ctx.fillStyle = "#0000aa"; ctx.fillRect(0, 0, 10, 10); }',
    'function s4(t) { bg("#444444"); ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 10, 10); }',
    'const SCENES = [{ dur: 2, draw: s1 }, { dur: 2, draw: s2 }, { dur: 2, draw: s3 }, { dur: 2, draw: s4 }];',
  ].join('\n');

  const merged = mergeSceneCandidates(baseBody, [
    {
      sceneIndex: 2,
      allowedFunctions: ['s3', 'setup3'],
      patchedBody: baseBody.replace('#0000aa', '#00ffff'),
    },
    {
      sceneIndex: 0,
      allowedFunctions: ['s1', 'setup1'],
      patchedBody: baseBody.replace('#aa0000', '#ff0000'),
    },
    {
      sceneIndex: 1,
      allowedFunctions: ['s2', 'setup2'],
      patchedBody: baseBody.replace(
        'function s2(t) {',
        'function setup2(V) { V._tag = "ok"; }\nfunction s2(t) {',
      ).replace('#00aa00', '#00ff88'),
    },
    {
      sceneIndex: 3,
      allowedFunctions: ['s4', 'setup4'],
      // Touches sharedHelper -> out of scope, must be isolated and rejected.
      patchedBody: baseBody.replace('x * 2', 'x * 3').replace('#ffffff', '#eeeeee'),
    },
  ]);

  assert.deepEqual(merged.appliedScenes, [0, 1, 2]);
  assert.equal(merged.rejectedScenes.length, 1);
  assert.equal(merged.rejectedScenes[0].sceneIndex, 3);
  assert.match(merged.body, /#ff0000/);
  assert.match(merged.body, /function setup2\(V\)/);
  assert.match(merged.body, /#00ff88/);
  assert.match(merged.body, /#00ffff/);
  assert.match(merged.body, /x \* 2/);
  assert.match(merged.body, /#ffffff/);
  ok('mergeSceneCandidates merges 3 scenes (incl. new setup2) cleanly while isolating invalid scene 4');
}

const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parallel-repair-'));
try {
  // 3. stageReview: repairs 3 visual scenes concurrently in 1 round + partial acceptance on 1 invalid patch.
  {
    const agent = new Agent(loadConfig({ projectsDir, pipelineParallelRepairConcurrency: 3 }));
    const id = agent.create('parallel stageReview');
    const dir = agent.dir(id);
    const body = [
      'function s1(t) { bg("#101010"); ctx.fillStyle = "#111111"; ctx.fillRect(0, 0, 10, 10); }',
      'function s2(t) { bg("#202020"); ctx.fillStyle = "#222222"; ctx.fillRect(0, 0, 10, 10); }',
      'function s3(t) { bg("#303030"); ctx.fillStyle = "#333333"; ctx.fillRect(0, 0, 10, 10); }',
      'const SCENES = [{ dur: 2, draw: s1 }, { dur: 2, draw: s2 }, { dur: 2, draw: s3 }];',
    ].join('\n');
    const header = "const PROJECT={title:'P',dur:6,fps:30,captions:false,motion:{version:3},creative:{planningVersion:4}};const SS=[0,2,4],VO=[];";
    fs.writeFileSync(path.join(dir, 'header.js'), header);
    fs.writeFileSync(path.join(dir, 'body.js'), body);
    fs.writeFileSync(path.join(dir, 'project.js'), header + '\n' + body);
    fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({
      creative: { planningVersion: 4 },
      scenes: [
        { name: 'S1', dur: 2, lines: [], render_plan: {} },
        { name: 'S2', dur: 2, lines: [], render_plan: {} },
        { name: 'S3', dur: 2, lines: [], render_plan: {} },
      ],
    }));
    fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify({
      duration: 6,
      fps: 30,
      scenes: [{ start: 0, dur: 2 }, { start: 2, dur: 2 }, { start: 4, dur: 2 }],
      events: [],
      shots: [],
      vo: [],
    }));
    agent.saveMeta(id, {
      versions: 1,
      validation: { ok: true, motionAudit: { ok: true } },
      critique: {
        problems: [
          { scene: 1, severity: 'high', owner: 'visual', problem: 'low contrast 1' },
          { scene: 2, severity: 'med', owner: 'visual', problem: 'low contrast 2' },
          { scene: 3, severity: 'high', owner: 'visual', problem: 'low contrast 3' },
        ],
        files: [],
      },
    });
    agent.stageAudioReview = async () => null;
    let validateCalls = 0;
    agent.stageValidate = async () => { validateCalls++; return { ok: true, motionAudit: { ok: true } }; };
    let inFlight = 0, maxInFlight = 0;
    const seenScenes = [];
    agent._llm = async (_id, label, messages) => {
      assert.equal(label, 'edit');
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise(r => setTimeout(r, 35));
      inFlight--;
      const userPrompt = String(messages[1]?.content || '');
      const m = /của cảnh (\d+)/.exec(userPrompt);
      const sc = Number(m?.[1]);
      seenScenes.push(sc);
      if (sc === 1) return { text: JSON.stringify({ patches: [{ find: '#111111', replace: '#ff1111' }] }) };
      if (sc === 2) return { text: JSON.stringify({ patches: [{ find: '#NON_EXISTENT_NEEDLE', replace: '#ffffff' }] }) };
      return { text: JSON.stringify({ patches: [{ find: '#333333', replace: '#33ff33' }] }) };
    };
    const onlyScenesCalls = [];
    agent.stageCritique = async (_id, opts) => {
      onlyScenesCalls.push(opts?.onlyScenes);
      return { problems: [{ scene: 2, severity: 'med', owner: 'visual', problem: 'low contrast 2' }] };
    };

    const res = await agent.stageReview(id, { autoPatch: true });
    assert.ok(maxInFlight >= 2, `expected concurrent _llm calls in stageReview, got ${maxInFlight}`);
    assert.deepEqual(seenScenes.slice(0, 3).sort((a, b) => a - b), [1, 2, 3]);
    assert.deepEqual(seenScenes.slice(3), [2]);
    assert.equal(validateCalls, 1, 'stageReview batch should run stageValidate once');
    assert.deepEqual(onlyScenesCalls[0], [1, 3], 'onlyScenes should contain the 2 merged scenes (partial accept)');
    assert.match(agent.currentBody(id), /#ff1111/);
    assert.match(agent.currentBody(id), /#33ff33/);
    assert.match(agent.currentBody(id), /#222222/);
    assert.ok(res.accepted >= 1);
    ok('stageReview repairs multiple visual scenes concurrently in 1 round with partial acceptance');
  }

  // 4. stageValidate: repairs 2 scenes with technical staticCheck errors in parallel in 1 wave.
  {
    const agent = new Agent(loadConfig({ projectsDir, pipelineParallelRepairConcurrency: 2 }));
    const id = agent.create('parallel stageValidate');
    const dir = agent.dir(id);
    const pad = '/* ' + 'animation '.repeat(25) + ' */\n';
    const header = "const PROJECT={title:'Val',dur:4,fps:30,captions:false,motion:{version:3}};const SS=[0,2],VO=[];";
    const badBody = pad + [
      "const audioSpec = { score: 1 };",
      "function s1(t) { bg('#152030'); c.fillStyle = '#aa0000'; ctx.fillRect(20 + t * 10, 30, 40, 40); }",
      "function s2(t) { bg('#203040'); c.fillRect(30 + t * 10, 40, 40, 40); }",
      "const SCENES = [{ dur: 2, draw: s1 }, { dur: 2, draw: s2 }];",
      "function score(K) {}",
    ].join('\n');
    fs.writeFileSync(path.join(dir, 'header.js'), header);
    fs.writeFileSync(path.join(dir, 'body.js'), badBody);
    fs.writeFileSync(path.join(dir, 'project.js'), header + '\n' + badBody);
    fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({
      creative: { planningVersion: 4 },
      scenes: [{ name: 'S1', dur: 2, lines: [] }, { name: 'S2', dur: 2, lines: [] }],
    }));
    fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify({
      duration: 4, fps: 30, scenes: [{ start: 0, dur: 2 }, { start: 2, dur: 2 }], events: [], shots: [], vo: [],
    }));
    let inFlight = 0, maxInFlight = 0;
    const requestedScenes = [];
    agent._llm = async (_id, label, messages, _onTok, _kind, opts) => {
      assert.equal(label, 'repair');
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise(r => setTimeout(r, 30));
      inFlight--;
      const idx = opts?.sceneIndexes?.[0];
      requestedScenes.push(idx);
      const usage = { prompt_tokens: 100, completion_tokens: 40 };
      if (idx === 0) return { text: JSON.stringify({ patches: [{ find: "c.fillStyle = '#aa0000';", replace: "ctx.fillStyle = '#aa0000';" }] }), usage };
      return { text: JSON.stringify({ patches: [{ find: "c.fillRect(30 + t * 10, 40, 40, 40);", replace: "ctx.fillRect(30 + t * 10, 40, 40, 40);" }] }), usage };
    };
    const rep = await agent.stageValidate(id, { repairs: 2, fast: true });
    assert.equal(rep.ok, true, JSON.stringify(rep.errors));
    assert.ok(maxInFlight === 2, `expected maxInFlight=2 in stageValidate, got ${maxInFlight}`);
    assert.deepEqual(requestedScenes.sort((a, b) => a - b), [0, 1]);
    assert.doesNotMatch(agent.currentBody(id), /\bc\.fill/);
    ok('stageValidate repairs multiple broken scenes in parallel in 1 wave and passes validation');
  }

  // 5. editScenesParallel + stageAudioReview fingerprint cache.
  {
    const agent = new Agent(loadConfig({ projectsDir, pipelineParallelRepairConcurrency: 2 }));
    const id = agent.create('parallel edit and audio cache');
    const dir = agent.dir(id);
    const body = [
      'function s1(t) { bg("#101010"); ctx.fillStyle = "#111111"; ctx.fillRect(10, 10, 20, 20); }',
      'function s2(t) { bg("#202020"); ctx.fillStyle = "#222222"; ctx.fillRect(10, 10, 20, 20); }',
      'function s3(t) { bg("#303030"); ctx.fillStyle = "#333333"; ctx.fillRect(10, 10, 20, 20); }',
      'const SCENES = [{ dur: 2, draw: s1 }, { dur: 2, draw: s2 }, { dur: 2, draw: s3 }];',
    ].join('\n');
    const header = "const PROJECT={title:'Edit',dur:6,fps:30,captions:false,motion:{version:3},creative:{planningVersion:4},audioPlan:{version:2,events:[],sections:[]}};const SS=[0,2,4],VO=[];";
    const tl = {
      duration: 6, fps: 30, audioPlan: { version: 2, events: [], sections: [] },
      scenes: [{ start: 0, dur: 2 }, { start: 2, dur: 2 }, { start: 4, dur: 2 }], events: [], shots: [], vo: [],
    };
    fs.writeFileSync(path.join(dir, 'header.js'), header);
    fs.writeFileSync(path.join(dir, 'body.js'), body);
    fs.writeFileSync(path.join(dir, 'project.js'), header + '\n' + body);
    fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({
      creative: { planningVersion: 4 },
      scenes: [
        { name: 'S1', dur: 2, lines: [], render_plan: {} },
        { name: 'S2', dur: 2, lines: [], render_plan: {} },
        { name: 'S3', dur: 2, lines: [], render_plan: {} },
      ],
    }));
    fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(tl));
    agent.saveMeta(id, { validation: { ok: true, warns: [] } });

    // Seed valid audio-stems cache matching current fingerprint.
    const stemsDir = path.join(dir, 'audio-stems');
    fs.mkdirSync(stemsDir, { recursive: true });
    const wavBuf = encodeWav(new Float32Array(100), 44100);
    for (const s of ['mix', 'vo', 'music', 'sfx']) fs.writeFileSync(path.join(stemsDir, `${s}.wav`), wavBuf);
    const cachedFp = agent._audioReviewFingerprint(id, tl);
    fs.writeFileSync(path.join(stemsDir, 'review.json'), JSON.stringify({
      status: 'measured', composition: 'unreviewed', stems: {}, warnings: [], audioFingerprint: cachedFp,
    }));

    // Verify cache hit avoids Chromium when audio unchanged.
    const cachedHit = await agent.stageAudioReview(id);
    assert.equal(cachedHit.status, 'measured');

    let inFlight = 0, maxInFlight = 0, validateCount = 0;
    agent.stageValidate = async () => { validateCount++; const v = { ok: true, warns: [], motionAudit: { ok: true } }; agent.saveMeta(id, { validation: v }); return v; };
    agent._llm = async (_id, label, _msgs, _tok, _kind, opts) => {
      assert.equal(label, 'edit');
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise(r => setTimeout(r, 30));
      inFlight--;
      const idx = opts?.sceneIndexes?.[0];
      const findHex = idx === 0 ? '#111111' : '#333333';
      const repHex = idx === 0 ? '#199999' : '#399999';
      return { text: JSON.stringify({ patches: [{ find: findHex, replace: repHex }] }), usage: { prompt_tokens: 50, completion_tokens: 20 } };
    };

    const editRes = await agent.editScenesParallel(id, [
      { sceneIndex: 0, instruction: 'Sửa màu cảnh 1' },
      { sceneIndex: 2, instruction: 'Sửa màu cảnh 3' },
    ], { reCritique: false, emitDone: false });
    assert.equal(editRes.ok, true);
    assert.deepEqual(editRes.appliedScenes, [1, 3]);
    assert.equal(validateCount, 1);
    assert.ok(maxInFlight === 2, `expected maxInFlight=2 in editScenesParallel, got ${maxInFlight}`);
    assert.match(agent.currentBody(id), /#199999/);
    assert.match(agent.currentBody(id), /#399999/);
    assert.match(agent.currentBody(id), /#222222/);

    // Change audioPlan -> fingerprint invalidates -> cache miss triggers renderAudioStems (attempting browser/server).
    const changedTl = { ...tl, audioPlan: { version: 2, events: [{ id: 'c1', t: 0.5 }], sections: [] } };
    assert.notEqual(agent._audioReviewFingerprint(id, changedTl), cachedFp);
    ok('editScenesParallel merges 2 scenes with 1 validation pass; stageAudioReview caches by fingerprint & invalidates on audio change');
  }

  // 6. critiqueVideo passes reasoningEffort:'low' & bounded maxTokens; chat() strips reasoning_effort on 400 even with retries:0.
  {
    const agent = new Agent(loadConfig({ projectsDir }));
    const id = agent.create('critic options');
    const dir = agent.dir(id);
    fs.mkdirSync(path.join(dir, 'critic'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'critic', 's1.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    let capturedOpts = null;
    agent._llm = async (_id, label, _msgs, _tok, kind, opts) => {
      assert.equal(label, 'critic');
      assert.equal(kind, 'critic');
      capturedOpts = opts;
      return { text: '{"problems":[]}', model: 'test-vision' };
    };
    const cr = await critiqueVideo(agent, agent.cfg, id, {
      sb: { title: 'T', creative: { planningVersion: 4 }, scenes: [{ name: 'S1', lines: [] }] },
      tl: { scenes: [{ start: 0, dur: 2 }] },
      files: [{ scene: 1, file: 'critic/s1.jpg', at: 1 }],
    });
    assert.deepEqual(cr.problems, []);
    assert.equal(capturedOpts?.reasoningEffort, 'low');
    assert.ok(capturedOpts?.maxTokens > 0 && capturedOpts?.maxTokens <= 4096);

    let reqs = 0;
    const srv = http.createServer(async (req, res) => {
      reqs++;
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      if (reqs === 1) {
        assert.equal(body.reasoning_effort, 'low');
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Unsupported parameter: reasoning_effort' } }));
        return;
      }
      assert.equal('reasoning_effort' in body, false);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ model: 'mock-v', choices: [{ message: { content: '{"problems":[]}' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    try {
      const cfg = loadConfig({ projectsDir });
      cfg.router.url = `http://127.0.0.1:${srv.address().port}`;
      cfg.router.model = 'mock-v';
      const out = await chat(cfg, { messages: [{ role: 'user', content: 'hi' }], reasoningEffort: 'low', retries: 0, stream: false });
      assert.equal(out.text, '{"problems":[]}');
      assert.equal(reqs, 2);
    } finally {
      srv.closeAllConnections();
      await new Promise(r => srv.close(r));
    }
    ok('critiqueVideo bounds maxTokens & uses low reasoningEffort; chat strips unsupported reasoning_effort on 400 even when retries=0');
  }
} finally {
  fs.rmSync(projectsDir, { recursive: true, force: true });
}

console.log(`\n${passed} kiểm thử parallel repair & fast critic đạt.`);
