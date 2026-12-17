import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { promisesProduction } from '../src/orchestrator.mjs';

const promise = 'Video dành cho khán giả phổ thông, khơi gợi kinh ngạc về Mandelbrot. Tôi bắt đầu dựng bản khoảng 120 giây.';
assert.equal(promisesProduction(promise), true);
assert.equal(promisesProduction('Bạn muốn tôi tạo video cho ai?'), false);
assert.equal(promisesProduction('Mandelbrot là một tập fractal.'), false);
let replies = [], requests = [];
const server = http.createServer(async (req, res) => {
  let raw = ''; for await (const c of req) raw += c;
  const body = JSON.parse(raw); requests.push(body);
  const reply = replies.shift();
  if (!reply) { res.writeHead(500); return res.end('Unexpected request'); }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const base = { id: 'mock', object: 'chat.completion.chunk', created: 0, model: body.model };
  const send = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  send({ role: 'assistant', ...(reply.text ? { content: reply.text } : {}), ...(reply.tool ? { tool_calls: [{ index: 0, id: `call_${requests.length}`, type: 'function', function: { name: reply.tool, arguments: JSON.stringify(reply.args || {}) } }] } : {}) });
  send({}, reply.tool ? 'tool_calls' : 'stop');
  res.write(`data: ${JSON.stringify({ ...base, choices: [], usage: { prompt_tokens: 10, completion_tokens: 10 } })}\n\n`);
  res.end('data: [DONE]\n\n');
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const cfg = loadConfig();
cfg.projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-continuation-'));
cfg.router = { ...cfg.router, url: `http://127.0.0.1:${server.address().port}`, key: 'mock', chatModel: 'mock' };
const events = [], agent = new Agent(cfg, { emit: e => events.push(e) });
let builds = 0;
agent.generatePipeline = async id => {
  builds++;
  fs.writeFileSync(path.join(agent.dir(id), 'storyboard.json'), JSON.stringify({ scenes: [{ lines: [] }] }));
  agent.saveMeta(id, { validation: { ok: true, errors: [] }, status: 'ready' });
};
let projectCount = 0;
/* 17/10: build_video giờ hỏi người dùng một câu về KỸ THUẬT DỰNG rồi mới dựng (tính năng mới, có
   selftest-ask-user.mjs riêng). Test này đo đường hồi phục "hứa rồi dựng", nên project phải ở trạng
   thái ĐÃ trả lời câu hỏi đó — nếu không mọi build_video dừng ở câu hỏi và builds luôn 0. */
const create = () => {
  const id = agent.create('Khám phá Mandelbrot, cho khán giả phổ thông giải trí và học kiến thức, khơi gợi kinh ngạc', { duration: 120, title: `Mandelbrot test ${++projectCount}` });
  agent.saveMeta(id, { enginesAsked: true, engines: ['canvas2d'] });
  return id;
};
const setReplies = list => { replies = list; requests = []; events.length = 0; };
try {
  setReplies([{ text: promise }, { tool: 'build_video', args: { brief: 'Mandelbrot cho khán giả phổ thông, giải trí và kinh ngạc', duration: 120 } }, { tool: 'finish' }]);
  const id = create(); await agent.chat(id, 'làm đi');
  assert.equal(builds, 1); assert.equal(requests.length, 3);
  assert.ok(requests[1].messages.some(m => m.role === 'assistant' && m.content?.includes('Tôi bắt đầu')));
  assert.equal(agent.meta(id).agent.actions.at(-1).tool, 'finish');
  assert.equal(agent.meta(id).duration, 120);
  console.log('✔ Text-only production promise recovers via real SDK/tool loop, preserving context and duration');

  setReplies([{ text: promise }, { text: promise }]);
  const stuck = create(); await assert.rejects(agent.chat(stuck, 'làm đi'), /video chưa hoàn thành/);
  assert.equal(requests.length, 2); assert.equal(builds, 1);
  assert.equal(agent.meta(stuck).status, 'error');
  assert.ok(events.some(e => e.type === 'done' && e.ok === false));
  assert.ok(!events.some(e => e.type === 'stage' && e.stage === 'agent' && e.status === 'done'));
  console.log('✔ Repeated empty promises stop after one recovery and report failure instead of completion');

  for (const text of ['Bạn muốn video dành cho ai?', 'Mandelbrot là một tập fractal.']) {
    setReplies([{ text }]); await agent.chat(create(), 'Giải thích thêm');
    assert.equal(requests.length, 1); assert.equal(builds, 1);
  }
  console.log('✔ Questions and ordinary explanations remain text-only without starting production');

  setReplies([{}]);
  const fresh = create(); await agent.chat(fresh, 'Tạo video mới', { initialGeneration: true });
  assert.equal(requests.length, 1, 'fallback starts only after the empty orchestration response');
  assert.equal(builds, 2); assert.equal(agent.meta(fresh).status, 'ready');
  assert.ok(agent.meta(fresh).chat.some(m => m.kind === 'status' && /pipeline tuần tự/.test(m.text)));
  console.log('✔ Fresh initial generation falls back to the sequential pipeline after an empty orchestrator response');

  setReplies([{}]);
  const existing = create(); fs.writeFileSync(path.join(agent.dir(existing), 'storyboard.json'), JSON.stringify({ scenes: [] }));
  await assert.rejects(agent.chat(existing, 'Tiếp tục chỉnh video', { initialGeneration: true }), /Orchestrator kết thúc/);
  assert.equal(builds, 2, 'an existing project with artifacts must never be rebuilt by the fallback');
  console.log('✔ Empty output never triggers the fallback for a project that already has artifacts');

  setReplies([{ tool: 'build_video', args: { brief: 'Mandelbrot' } }]);
  const waiting = create();
  agent.generatePipeline = async id => agent.awaitEditorial(id, { ownership: 'script', message: 'Bản lời quá dài trước TTS: 614 đơn vị, tối đa 524.' });
  await agent.chat(waiting, 'làm đi');
  assert.equal(requests.length, 1); assert.ok(agent.meta(waiting).awaiting);
  assert.ok(agent.meta(waiting).chat.some(m => m.kind === 'status' && /614 đơn vị/.test(m.text) && /chưa hoàn thành/.test(m.text)));
  assert.ok(!events.some(e => e.type === 'done' && e.ok === true));
  assert.ok(events.some(e => e.type === 'done' && e.needsReview === true));
  assert.match(agent.meta(waiting).agent.actions.at(-1).note, /CHƯA XONG/);
  console.log('✔ Editorial waiting gate still stops without recovery or additional paid steps');
} finally {
  server.closeAllConnections(); await new Promise(r => server.close(r));
  fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}
