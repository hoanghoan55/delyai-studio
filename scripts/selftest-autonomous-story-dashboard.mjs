import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, ROOT } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { buildTools, askTechnique } from '../src/ai-tools.mjs';

let passed = 0;
const pass = s => { passed++; console.log('✔ ' + s); };

const cache = path.join(ROOT, '.cache');
fs.mkdirSync(cache, { recursive: true });
const tmp = fs.mkdtempSync(path.join(cache, 'auto-story-dash-'));

try {
  // Test 1: askTechnique in autonomous mode auto-assigns engine without halting
  const cfg = loadConfig({ projectsDir: tmp });
  cfg.autonomousBrief = true;
  const agent = new Agent(cfg);

  const id1 = 'auto-dash-1';
  fs.mkdirSync(path.join(tmp, id1), { recursive: true });
  fs.writeFileSync(path.join(tmp, id1, 'meta.json'), JSON.stringify({ id: id1, brief: 'Video 30 giây giải thích dữ liệu biểu đồ', duration: 30, language: 'vi', status: 'created' }));

  const halted1 = askTechnique(agent, id1, 'biểu đồ dữ liệu');
  assert.equal(halted1, false, 'askTechnique in autonomousBrief mode must not halt or ask the user');
  const m1 = agent.meta(id1);
  assert.equal(m1.enginesAsked, true);
  assert.ok(Array.isArray(m1.engines) && m1.engines.length >= 1);
  pass('askTechnique in autonomous mode auto-assigns engine without interrupting the user');

  // Test 2: build_video generates storyboard, sets awaiting: story_approval and stops for user review
  const id2 = 'auto-dash-2';
  fs.mkdirSync(path.join(tmp, id2), { recursive: true });
  fs.writeFileSync(path.join(tmp, id2, 'meta.json'), JSON.stringify({ id: id2, brief: 'Video 30s giải thích AI', duration: 30, language: 'vi', status: 'created' }));

  const mockStoryboard = {
    scenes: [
      { name: 'Khởi đầu', duration: 7, visual: 'Chữ xuất hiện kinetic', utteranceIds: ['u1'] },
      { name: 'Cơ chế', duration: 15, visual: 'Mô hình kết nối', utteranceIds: ['u2'] },
      { name: 'Kết luận', duration: 8, visual: 'Tổng kết thông điệp', utteranceIds: ['u3'] }
    ]
  };
  agent.stageStoryboard = async () => {
    fs.writeFileSync(path.join(tmp, id2, 'storyboard.json'), JSON.stringify(mockStoryboard));
    return mockStoryboard;
  };

  const tools = buildTools(agent, id2, {});
  const res = await tools.build_video.execute({ brief: 'Video 30s giải thích AI', duration: 30 }, {});
  assert.match(res, /Story Dashboard/);
  const m2 = agent.meta(id2);
  assert.equal(m2.status, 'awaiting_input');
  assert.equal(m2.awaiting?.reason, 'story_approval');
  assert.ok(m2.awaiting?.options.some(o => o.includes('Duyệt kịch bản')));
  pass('build_video establishes Story Dashboard and gracefully pauses at awaiting story approval');

  // Test 3: user affirmative message ("Duyệt kịch bản" or "ok") unlocks pipeline from tts
  let pipelineResumedFrom = null;
  agent.generatePipeline = async (pid, { from }) => {
    pipelineResumedFrom = from;
    agent.saveMeta(pid, { status: 'ready', validation: { ok: true } });
    return agent.meta(pid);
  };

  await agent.chat(id2, '🚀 Duyệt kịch bản & Bắt đầu dựng');
  assert.equal(pipelineResumedFrom, 'tts', 'approving story immediately starts pipeline from tts');
  const m3 = agent.meta(id2);
  assert.equal(m3.awaiting, null, 'awaiting must be cleared upon approval');
  pass('Affirmative confirmation or approval button click triggers automated pipeline from tts');

} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${passed} autonomous-story-dashboard checks passed`);
process.exit(0);
