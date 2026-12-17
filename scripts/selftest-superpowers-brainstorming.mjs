#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { BRAINSTORM_OPT_OUT_OPTION, PRE, isBrainstormOptOut } from '../src/ai-tools.mjs';
import { createBriefIntake } from '../src/brief-intake.mjs';
import { ORCHESTRATOR_SYSTEM, chatPrompt, storyboardPrompt } from '../src/prompts.mjs';

let passed = 0;
const ok = msg => {
  passed++;
  console.log('✔ ' + msg);
};

/* ---------------- 1. Prompt & Opt-Out Contracts ---------------- */
const cp = chatPrompt({
  message: 'Làm video về cà phê',
  history: '(chưa có hội thoại)',
  brief: 'Làm video về cà phê',
  language: 'vi',
  duration: 30,
  format: 'youtube',
  state: 'chưa',
});

for (const token of ['BA MẢNH GHÉP', 'ask_user', 'build_video', 'góc tiếp cận', BRAINSTORM_OPT_OUT_OPTION]) {
  assert.ok(ORCHESTRATOR_SYSTEM.includes(token), `ORCHESTRATOR_SYSTEM thiếu "${token}"`);
}
for (const token of ['3 mảnh ghép', 'ask_user', 'build_video', 'góc tiếp cận', BRAINSTORM_OPT_OUT_OPTION]) {
  assert.ok(cp.includes(token), `chatPrompt thiếu "${token}"`);
}
assert.ok(!ORCHESTRATOR_SYSTEM.includes('KHÔNG dùng ask_user để tra hỏi lại người dùng'), 'ORCHESTRATOR_SYSTEM vẫn còn lệnh cấm ask_user cũ');
assert.ok(!cp.includes('KHÔNG gọi ask_user để hỏi lại các câu hỏi vụn vặt'), 'chatPrompt vẫn còn lệnh cấm ask_user cũ');

assert.ok(!storyboardPrompt({ brief: 'b' }).includes('# Hội thoại làm rõ'), 'dialogue rỗng không được chèn # Hội thoại làm rõ');
const withDialogue = storyboardPrompt({ brief: 'b', dialogue: 'user: Góc 1' });
assert.ok(withDialogue.includes('# Hội thoại làm rõ') && withDialogue.includes('user: Góc 1'), 'dialogue thật phải truyền vào storyboardPrompt');

assert.equal(isBrainstormOptOut(BRAINSTORM_OPT_OUT_OPTION), true);
assert.equal(isBrainstormOptOut('Chọn: ' + BRAINSTORM_OPT_OUT_OPTION), true);
assert.equal(isBrainstormOptOut('Tự chọn phương án tối ưu rồi dựng luôn'), true);
assert.equal(isBrainstormOptOut('chọn giúp tôi'), true);
assert.equal(isBrainstormOptOut('Chọn: Góc 1: Giải mã nghịch lý bằng ẩn dụ trực quan'), false);
assert.equal(isBrainstormOptOut('Khách hàng trẻ'), false);
ok('Prompt contracts và isBrainstormOptOut hoạt động đúng');

/* ---------------- 2. End-to-End Orchestrator & Brief Flows (Mock LLM) ---------------- */
let replies = [];
const server = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const body = JSON.parse(raw || '{}');
  const reply = replies.shift();
  if (!reply) {
    res.writeHead(500);
    return res.end('Unexpected request');
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const base = { id: 'mock', object: 'chat.completion.chunk', created: 0, model: body.model };
  const send = (delta, finish_reason = null) =>
    res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  send({
    role: 'assistant',
    ...(reply.text ? { content: reply.text } : {}),
    ...(reply.tool
      ? { tool_calls: [{ index: 0, id: `call_${Date.now()}_${replies.length}`, type: 'function', function: { name: reply.tool, arguments: JSON.stringify(reply.args || {}) } }] }
      : {}),
  });
  send({}, reply.tool ? 'tool_calls' : 'stop');
  res.write(`data: ${JSON.stringify({ ...base, choices: [], usage: { prompt_tokens: 10, completion_tokens: 10 } })}\n\n`);
  res.end('data: [DONE]\n\n');
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-brainstorm-'));
const cfg = loadConfig({ projectsDir });
cfg.router = { ...cfg.router, url: `http://127.0.0.1:${server.address().port}`, key: 'mock', chatModel: 'mock' };
const agent = new Agent(cfg);
agent.stageResearch = async () => null;
agent.stageStoryboard = async id => {
  const sb = { scenes: [{ name: 'Cảnh 1', lines: [] }], bpm: 100 };
  fs.writeFileSync(path.join(agent.dir(id), 'storyboard.json'), JSON.stringify(sb));
  return sb;
};

try {
  // Flow A: Open brief -> ask_user with approaches + opt-out -> user picks approach -> build_video preserves choice
  const p1 = agent.create('Làm video 30s về cà phê', { duration: 30, title: 'Coffee brainstorm' });
  replies = [{
    tool: 'ask_user',
    args: {
      question: 'Bạn muốn làm video 30s về cà phê. Để kịch bản sắc nét nhất, bạn muốn đi theo góc tiếp cận nào?',
      options: [
        'Góc 1: Hành trình hạt cà phê từ nông trại tới tách',
        'Góc 2: Giải mã khoa học caffeine giúp tỉnh táo',
        BRAINSTORM_OPT_OUT_OPTION,
      ],
      multi: false,
    },
  }];
  await agent.chat(p1, 'Làm video 30s về cà phê', { initialGeneration: true });
  const m1a = agent.meta(p1);
  assert.equal(m1a.status, 'awaiting_input');
  assert.equal(m1a.awaiting?.reason, 'brief');
  assert.equal(m1a.askRounds, 1);

  replies = [{ tool: 'build_video', args: { brief: 'Video 30s về cà phê', duration: 30 } }];
  await agent.chat(p1, 'Chọn: Góc 2: Giải mã khoa học caffeine giúp tỉnh táo');
  const m1b = agent.meta(p1);
  assert.ok(Array.isArray(m1b.brainstormChoices) && m1b.brainstormChoices.includes('Góc 2: Giải mã khoa học caffeine giúp tỉnh táo'));
  assert.ok(m1b.brief.includes('Góc 2: Giải mã khoa học caffeine giúp tỉnh táo'), 'Lựa chọn góc tiếp cận phải được hợp nhất vào meta.brief');
  ok('Đề bài mở → ask_user gợi ý góc tiếp cận → lựa chọn chảy vào build_video meta.brief');

  // Flow B: One-click opt-out blocks round 2 ask_user and proceeds without polluting meta.brief
  const p2 = agent.create('Làm video 30s về AI', { duration: 30, title: 'Opt-out test' });
  replies = [{
    tool: 'ask_user',
    args: {
      question: 'Bạn muốn nhấn mạnh góc nào cho video 30s về AI?',
      options: ['Góc 1: Lịch sử phát triển', 'Góc 2: Ứng dụng đời sống', BRAINSTORM_OPT_OUT_OPTION],
    },
  }];
  await agent.chat(p2, 'Làm video 30s về AI', { initialGeneration: true });
  replies = [
    { tool: 'ask_user', args: { question: 'Hỏi thêm lần 2?' } },
    { tool: 'build_video', args: { brief: 'Video 30s về ứng dụng AI đời sống', duration: 30 } },
  ];
  await agent.chat(p2, 'Chọn: ' + BRAINSTORM_OPT_OUT_OPTION);
  const m2 = agent.meta(p2);
  assert.equal(m2.brainstormOptOut, true);
  assert.equal(m2.askRounds, 1, 'Opt-out phải chặn ask_user vòng 2 ngay tại rail');
  assert.match(PRE.ask_user(agent, p2) || '', /tự chọn|build_video/i);
  assert.ok(!m2.brief.includes(BRAINSTORM_OPT_OUT_OPTION), 'Nhãn nút opt-out không được lọt vào meta.brief');
  ok('Nút opt-out 1 chạm khóa hỏi thêm và đi thẳng vào build_video');

  // Flow C: Project collection briefIntake opt-out completes intake immediately
  const p3 = agent.create('Giải thích GPU', { duration: 60, briefIntake: createBriefIntake('Giải thích GPU') });
  await agent.chat(p3, 'Giải thích GPU', { initialGeneration: true });
  assert.equal(agent.meta(p3).briefIntake.pending, 'audience');
  await agent.chat(p3, 'Chọn: ' + BRAINSTORM_OPT_OUT_OPTION);
  const m3 = agent.meta(p3);
  assert.equal(m3.briefIntake.complete, true);
  assert.equal(m3.brainstormOptOut, true);
  assert.ok(!m3.brief.includes(BRAINSTORM_OPT_OUT_OPTION));
  ok('Project collection briefIntake chốt xong ngay khi người dùng chọn opt-out');

  // Flow D: Auto-Pilot stays blocked from ask_user
  const p4 = agent.create('Tin tức hôm nay', { duration: 30, autoPilot: true });
  assert.ok(PRE.ask_user(agent, p4), 'Auto-Pilot phải giữ nguyên chặn ask_user');
  ok('Auto-Pilot không bị ảnh hưởng bởi luồng Brainstorming');
} finally {
  server.closeAllConnections();
  await new Promise(r => server.close(r));
  fs.rmSync(projectsDir, { recursive: true, force: true });
}

console.log(`\n${passed} superpowers-brainstorming checks passed`);
