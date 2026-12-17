import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { normalizeCreative } from '../src/creative.mjs';
import { critiqueVideo } from '../src/critique.mjs';
import { collectChunkCapabilities, runtimeApi, scopedCodegenSystem } from '../src/prompts.mjs';
import { synthesizeAdditiveMix } from '../src/render.mjs';

const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selftest-2a-'));
try {
  // 1. normalizeCreative extracts text from object facts instead of "[object Object]"
  const creative = normalizeCreative({
    planningVersion: 4,
    facts: [
      { id: 'f1', text: 'Gemini 3 thêm khả năng suy luận', kind: 'general_knowledge' },
      { id: 'f2', sourceQuote: 'Tích hợp Tìm kiếm' },
      'Chuỗi thuần hợp lệ',
    ],
  });
  assert.deepEqual(creative.facts, ['Gemini 3 thêm khả năng suy luận', 'Tích hợp Tìm kiếm', 'Chuỗi thuần hợp lệ']);

  // 2. Pure 3D capability detection + prompt trimming (Cartoon 2D, Nine Canvas helpers, Motion v2 2D, scopedCodegenSystem)
  const sb3d = {
    style_id: '3D cartoon glossy',
    style_guides: ['tactile_3d'],
    scenes: [
      { name: 'S1', render_plan: { engines: ['three'], construction: '3D cartoon mascot sphere' }, shots: [] },
    ],
  };
  const caps3d = collectChunkCapabilities(sb3d, [0]);
  assert.equal(caps3d.isCartoon, false, '3D cartoon without svg must not pull 2D Cartoon/svgRig docs');
  const api3d = runtimeApi(true, sb3d, { sceneIndexes: [0] });
  assert.ok(!api3d.includes('V.kit.svgRig'), 'pure 3D prompt must exclude Cartoon 2D svgRig docs');
  assert.ok(!api3d.includes('Nine Canvas helpers'), 'pure 3D without canvas2d must exclude Nine Canvas helpers');
  assert.ok(!api3d.includes('M.hatch('), 'pure 3D prompt must compact Canvas 2D Motion v2 helpers');
  assert.ok(api3d.includes('V.render3D'), 'pure 3D prompt must preserve Three.js V.render3D docs');
  assert.ok(api3d.includes('## 7. Chất lượng thiết kế'), 'pure 3D prompt must preserve design quality section');
  const sys3d = scopedCodegenSystem(caps3d);
  assert.ok(!sys3d.includes('Single-Overlay Ownership'), 'pure 3D system prompt must strip drawMedia rule');
  assert.ok(!sys3d.includes('Biểu đồ V.chart()'), 'pure 3D system prompt must strip D3 chart rule');

  // 3. synthesizeAdditiveMix sums Float32 IEEE WAVs sample-by-sample cleanly
  const makeFloatWav = (samples, sr = 1000, ch = 1) => {
    const buf = Buffer.allocUnsafe(44 + samples.length * 4);
    buf.write('RIFF', 0, 'ascii');
    buf.writeUInt32LE(36 + samples.length * 4, 4);
    buf.write('WAVE', 8, 'ascii');
    buf.write('fmt ', 12, 'ascii');
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(3, 20);
    buf.writeUInt16LE(ch, 22);
    buf.writeUInt32LE(sr, 24);
    buf.writeUInt32LE(sr * ch * 4, 28);
    buf.writeUInt16LE(ch * 4, 32);
    buf.writeUInt16LE(32, 34);
    buf.write('data', 36, 'ascii');
    buf.writeUInt32LE(samples.length * 4, 40);
    for (let i = 0; i < samples.length; i++) buf.writeFloatLE(samples[i], 44 + i * 4);
    return {
      wavBuf: buf,
      audio: {
        issues: [],
        events: 3,
        cues: [{ t: 0.1, id: 'c1' }],
        metrics: { master: 'linear; additive pre-export stems' },
      },
    };
  };
  const vo = makeFloatWav([0.2, 0.4, -0.3]);
  const mus = makeFloatWav([0.1, 0.1, 0.05]);
  const sfx = makeFloatWav([0.0, -0.2, 0.1]);
  const mix = synthesizeAdditiveMix(vo, mus, sfx);
  assert.ok(mix, 'synthesizeAdditiveMix must synthesize linear stems');
  assert.ok(Math.abs(mix.wavBuf.readFloatLE(44) - 0.3) < 1e-6);
  assert.ok(Math.abs(mix.wavBuf.readFloatLE(48) - 0.3) < 1e-6);
  assert.ok(Math.abs(mix.wavBuf.readFloatLE(52) - (-0.15)) < 1e-6);

  // 4. _startBackgroundReview with runAudioReview: true runs audio review after visual review
  const agent = new Agent(loadConfig({ projectsDir, research: { exaEnabled: false, braveEnabled: false } }));
  const idBg = agent.create('bg audio review');
  let callOrder = [];
  let bgBrowserClosed = false;
  agent.stageReview = async (_id, opts) => {
    assert.equal(opts.skipAudioReview, true);
    callOrder.push('stageReview');
    return { status: 'reviewed_clear', routes: [] };
  };
  agent.stageAudioReview = async (_id, opts) => {
    assert.ok(opts.browser, 'stageAudioReview must reuse shared background browser');
    callOrder.push('stageAudioReview');
    agent.saveMeta(idBg, { audioReview: { status: 'measured', warnings: [], version: opts.expectedVersion } });
    return agent.meta(idBg).audioReview;
  };
  agent.saveMeta(idBg, { versions: 1 });
  await agent._startBackgroundReview(idBg, {
    browser: { close: async () => { bgBrowserClosed = true; } },
    expectedVersion: 1,
    runAudioReview: true,
  });
  assert.deepEqual(callOrder, ['stageReview', 'stageAudioReview']);
  assert.equal(bgBrowserClosed, true);
  assert.equal(agent.meta(idBg).reviewBackground?.status, 'done');

  // 5. critiqueVideo splits >6 scenes into parallel batches of 6 & merges problems sorted by scene
  const idCrit = agent.create('parallel critic');
  const critDir = agent.dir(idCrit);
  fs.mkdirSync(path.join(critDir, 'critic'), { recursive: true });
  const scenes12 = Array.from({ length: 12 }, (_, i) => ({ name: `Scene ${i + 1}`, lines: [] }));
  const files12 = scenes12.map((_, i) => {
    const rel = `critic/s${i + 1}-sequence.jpg`;
    fs.writeFileSync(path.join(critDir, rel), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    return { scene: i + 1, file: rel, at: i * 2 + 1 };
  });
  let criticBatchCount = 0;
  agent._llm = async (_id, label, msgs) => {
    assert.equal(label, 'critic');
    criticBatchCount++;
    const userText = msgs[1].content[0].text;
    const isFirstHalf = userText.includes('CẢNH 1 ') && !userText.includes('CẢNH 7 ');
    return {
      model: 'mock-critic',
      text: JSON.stringify({
        problems: [
          isFirstHalf
            ? { scene: 4, problem: 'Bảng trống', severity: 'high', owner: 'visual', suggestion: 'Điền cột' }
            : { scene: 10, problem: 'Chữ sát mép', severity: 'med', owner: 'visual', suggestion: 'Dời chữ' },
        ],
      }),
    };
  };
  const cr12 = await critiqueVideo(agent, agent.cfg, idCrit, {
    sb: { title: 'Test', creative: { planningVersion: 4 }, scenes: scenes12 },
    tl: { scenes: scenes12.map((_, i) => ({ start: i * 5, dur: 5 })) },
    files: files12,
  });
  assert.equal(criticBatchCount, 2, '12 scenes must be evaluated in 2 parallel batches');
  assert.deepEqual(cr12.problems.map(p => p.scene), [4, 10]);

  // 6. stageStoryboard uses parallel bible + scene batches for >6 beats and merges cleanly
  const idSb = agent.create('parallel storyboard', { duration: 40, engines: ['three'] });
  const narr8 = {
    version: 4,
    audience: 'Dev',
    viewerQuestion: 'Why?',
    takeaway: 'Faster',
    narration: 'voiceover',
    voiceFraction: 0.9,
    facts: [{ id: 'f1', text: 'Dữ kiện 1', kind: 'general_knowledge', sourceQuote: '' }],
    unknowns: [],
    utterances: Array.from({ length: 8 }, (_, i) => ({
      id: `u${i + 1}`,
      sourceId: `u${i + 1}`,
      text: `Câu số ${i + 1} rất ngắn gọn.`,
      say: `Câu số ${i + 1} rất ngắn gọn.`,
      beatIds: [`b${i + 1}`],
    })),
    beats: Array.from({ length: 8 }, (_, i) => ({
      id: `b${i + 1}`,
      claim: `Ý ${i + 1}`,
      evidence: `Hình ${i + 1}`,
      relation: 'Nối',
      contribution: 'Góp',
      factIds: ['f1'],
      utteranceIds: [`u${i + 1}`],
    })),
    ending: { form: 'Kết', reason: 'Hợp' },
    reviewIssues: [],
  };
  agent.stageResearch = async () => ({ sources: [], facts: [], assets: [], warnings: [] });
  agent.stageNarrative = async () => narr8;
  let sbLlmCalls = [];
  agent._llm = async (_id, label, msgs) => {
    assert.equal(label, 'storyboard');
    const promptTxt = msgs[1].content;
    sbLlmCalls.push(promptTxt.includes('KHUNG MỸ THUẬT & KẾT CẤU CHUNG') ? 'bible' : 'batch');
    if (promptTxt.includes('KHUNG MỸ THUẬT & KẾT CẤU CHUNG')) {
      return {
        text: JSON.stringify({
          title: 'Parallel SB Test',
          hud: 'Parallel',
          bpm: 104,
          font: 'Geist',
          palette: { ink: '#111827', paper: '#F8FAFC', accent1: '#2563EB', accent2: '#10B981', accent3: '#F59E0B' },
          style_id: '3d-clean',
          style_name: '3D Clean',
          style_guides: ['tactile_3d'],
          design_system: 'Clean 3D studio',
          thesis: 'Nhanh hơn rõ rệt',
          arc: ['Mở', 'Thân', 'Kết'],
          creative: {
            planningVersion: 4,
            intent: 'Thử nghiệm',
            audience: 'Dev',
            genre: '3D',
            premise: 'Test',
            narrative: 'Test',
            alternatives: ['A', 'B'],
            rationale: 'A',
            narration: 'voiceover',
            voiceFraction: 0.9,
            direction: '3D glossy',
            signature: 'Stage',
            ending: 'End',
            facts: [{ id: 'f1', text: 'Dữ kiện 1' }],
            unknowns: [],
            constraints: [],
          },
          motion: { version: 3, camera: 'motivated', hud: 'none', captions: true },
          productionKit: { materials: [], typography: [], proportions: [], cameraConvention: 'steady', entities: [] },
        }),
      };
    }
    const m = /CỤM PHÂN CẢNH (\d+)–(\d+)/.exec(promptTxt);
    assert.ok(m, 'batch prompt must label scene range');
    const sIdx = Number(m[1]), eIdx = Number(m[2]);
    const scenes = [];
    for (let k = sIdx; k <= eIdx; k++) {
      scenes.push({
        name: `Cảnh ${k}`,
        dur: 5,
        utteranceIds: [`u${k}`],
        shots: [{ id: `s${k}-main`, from: 0, to: 1, engines: ['three'], reason: '3D', focalEntity: 'Cube', meaningBefore: 'A', meaningAfter: 'B', visibleEvent: 'Spin', cameraPurpose: 'Orbit', composition: 'Center', acceptanceFrame: 'Cube centered' }],
        visual: `Khối 3D ${k}`,
        render_plan: { engines: ['three'], reason: '3D', focal: 'Cube', construction: 'BoxGeometry', layers: ['bg', 'hero'], animation: 'GSAP spin', transition: 'cut', assets: [] },
        lines: [],
      });
    }
    return { text: JSON.stringify({ scenes }) };
  };
  const mergedSb = await agent.stageStoryboard(idSb);
  assert.deepEqual(sbLlmCalls[0], 'bible');
  assert.equal(sbLlmCalls.filter(x => x === 'batch').length, 2, '8 beats with batch size 4 must spawn 2 parallel batches');
  assert.equal(mergedSb.scenes.length, 8);
  assert.deepEqual(mergedSb.scenes.flatMap(s => s.utteranceIds), narr8.utterances.map(u => u.id));
  assert.deepEqual(mergedSb.creative.facts, ['Dữ kiện 1']);

  console.log('selftest-speed-2a PASS: 3D prompt trimming, additive stem synthesis, background audio review, parallel critic, parallel storyboard, and creative facts normalization all verified');
} finally {
  fs.rmSync(projectsDir, { recursive: true, force: true });
}
