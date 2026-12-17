import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent, normalizeStoryboard } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { ProjectCollections } from '../src/project-collections.mjs';
import { askTechnique } from '../src/ai-tools.mjs';
import { chatPrompt, orchestratorPrompt } from '../src/prompts.mjs';
import { startServer } from '../src/server.mjs';

let passed = 0;
const ok = msg => { passed++; console.log('✔ ' + msg); };

// 1. chatPrompt & orchestratorPrompt surface locked sharedDesign and forbid re-asking design style.
{
  const sharedDesign = {
    version: 1,
    defaults: { format: 'youtube', language: 'vi', engines: ['canvas2d', 'gsap'] },
    visual: {
      style_id: 'neon_blueprint',
      style_name: 'Neon Blueprint',
      font: 'Be Vietnam Pro',
      palette: { ink: '#102030', paper: '#f5f8ff', accent1: '#00aaff' },
      direction: 'Dark technical blueprint cards with crisp cyan highlights',
    },
  };
  const cpLocked = chatPrompt({
    message: 'Làm video mới 60s giới thiệu Claude Code',
    history: '(chưa có hội thoại)',
    brief: 'Làm video mới 60s giới thiệu Claude Code',
    sharedDesign,
  });
  const opLocked = orchestratorPrompt({
    brief: 'Làm video mới 60s giới thiệu Claude Code',
    sharedDesign,
  });
  for (const txt of [cpLocked, opLocked]) {
    assert.ok(txt.includes('# Thiết kế đã khóa từ video trước (sharedDesign v1)'), 'missing locked sharedDesign header');
    assert.ok(txt.includes('KHÔNG hỏi lại người dùng muốn dùng phong cách thiết kế'), 'missing no-style-reask instruction');
    assert.ok(txt.includes('Be Vietnam Pro') && txt.includes('Neon Blueprint'), 'missing design token summary');
    assert.ok(!txt.includes('# Sáng tạo mở'), 'locked sharedDesign prompt must replace open-style creative block');
  }

  const cpOpen = chatPrompt({
    message: 'Làm video 30s về cà phê',
    history: '(chưa có hội thoại)',
    brief: 'Làm video 30s về cà phê',
  });
  assert.ok(cpOpen.includes('# Sáng tạo mở'));
  assert.ok(!cpOpen.includes('# Thiết kế đã khóa từ video trước'));
  ok('chatPrompt & orchestratorPrompt pass locked sharedDesign and forbid re-asking style/technique');
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-branch-design-'));
const cfg = loadConfig({ projectsDir: dir, port: 0, host: '127.0.0.1' });
const agent = new Agent(cfg);
const groups = new ProjectCollections(agent);
const originalChat = Agent.prototype.chat;
let server = null;

try {
  // 2. collections.createVideo with skipBriefIntake inherits design & engines without halting on intake/technique.
  const source = agent.create('Video gốc giới thiệu công cụ A', { title: 'Video Gốc' });
  const sb = normalizeStoryboard({
    title: 'Video Gốc',
    font: 'Geist',
    style_id: 'tech_blueprint',
    style_name: 'Tech Blueprint',
    palette: { ink: '#102030', paper: '#e5f0ff', accent1: '#00aaff', accent2: '#446677', accent3: '#7799bb' },
    creative: { narration: 'voice', direction: 'Clean crisp cards', signature: 'Sharp borders' },
    motion: { captions: true },
    scenes: [{ name: 'Intro', dur: 3, visual: 'card', render_plan: { engines: ['canvas2d', 'gsap'] }, lines: [{ text: 'Xin chào.' }] }],
  }, { fonts: ['Geist'], language: 'vi' });
  fs.writeFileSync(path.join(agent.dir(source), 'storyboard.json'), JSON.stringify(sb));
  fs.writeFileSync(path.join(agent.dir(source), 'project.js'), 'function s1(t){bg("#102030");}const SCENES=[{dur:3,draw:s1}];');
  const v1 = groups.capture(source, source);
  assert.equal(v1.version, 1);

  const skippedId = groups.createVideo(source, {
    brief: 'Video tập 2 về AI Agents',
    designVersion: 1,
    skipBriefIntake: true,
  });
  const skippedMeta = agent.meta(skippedId);
  assert.equal(skippedMeta.sharedDesign.version, 1);
  assert.equal(skippedMeta.briefIntake, undefined);
  assert.equal(skippedMeta.enginesAsked, true);
  assert.equal(skippedMeta.enginesFrom, 'shared_design');
  assert.equal(askTechnique(agent, skippedId, 'AI Agents'), false);
  assert.equal(agent.meta(skippedId).awaiting, undefined);
  ok('collections.createVideo(..., { skipBriefIntake: true }) skips briefIntake & technique question while locking sharedDesign');

  // 3. HTTP POST /api/chat branching behavior on a built project.
  Agent.prototype.chat = async function (id, text) {
    this.chatAppend(id, { role: 'user', text });
    this.saveMeta(id, { status: 'ready' });
    return this.meta(id);
  };
  server = await startServer(cfg);
  const base = `http://127.0.0.1:${server.address().port}`;
  const postChat = async body => {
    const r = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };

  // Explicit "video mới" on built session without MP4
  const b1 = await postChat({ id: source, message: 'Làm video mới về Claude Code 60s', duration: 60 });
  assert.equal(b1.status, 202);
  assert.notEqual(b1.body.id, source);
  const m1 = agent.meta(b1.body.id);
  assert.equal(m1.branchedFrom, source);
  assert.equal(m1.sharedDesign?.version, 1);
  assert.equal(m1.briefIntake, undefined);
  assert.equal(m1.enginesAsked, true);
  const brk1 = (m1.chat || []).find(c => c.kind === 'session_break');
  assert.equal(brk1?.sourceVideoId, source);

  // Natural "Làm video 60s giới thiệu công cụ X" on built session without explicit word "mới"
  const b2 = await postChat({ id: source, message: 'Làm video 60s giới thiệu công cụ X', duration: 60 });
  assert.equal(b2.status, 202);
  assert.notEqual(b2.body.id, source);
  assert.equal(agent.meta(b2.body.id).branchedFrom, source);
  assert.equal(agent.meta(b2.body.id).sharedDesign?.version, 1);
  assert.equal(agent.meta(b2.body.id).briefIntake, undefined);

  // Edit / non-branching prompts must stay on sourceId
  const keep1 = await postChat({ id: source, message: 'Sửa cảnh 2 chữ to hơn' });
  assert.equal(keep1.status, 202);
  assert.equal(keep1.body.id, source);

  const keep2 = await postChat({ id: source, message: 'Hold this video job' });
  assert.equal(keep2.status, 202);
  assert.equal(keep2.body.id, source);

  const keep3 = await postChat({ id: source, message: 'Làm lại video này ngắn hơn chút' });
  assert.equal(keep3.status, 202);
  assert.equal(keep3.body.id, source);

  ok('POST /api/chat branches new-video intents cleanly with locked design and leaves edit intents on current session');
} finally {
  Agent.prototype.chat = originalChat;
  if (server) {
    server.closeAllConnections();
    await new Promise(r => server.close(r));
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${passed} kiểm thử nhánh chat & quay lại preview đạt.`);
