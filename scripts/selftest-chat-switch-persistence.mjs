#!/usr/bin/env node
/* Regression tests for conversation disappearance when switching threads during an active run:
   1. Per-project client cache in web/src/state.mjs preserves chat/busy/live/streamSteps across A -> B -> A
      switches instead of flashing empty state while GET /api/projects/:id is in flight.
   2. Uncached project shows loading state (projectLoading=true -> Chat.jsx "Đang tải cuộc trò chuyện…")
      rather than "Chưa có hội thoại...".
   3. SSE replay events carry replay=true so job.start replay avoids blanking cached live or calling
      redundant refreshProjects/reload storms.
   4. POST /api/chat persists the user message in meta.chat BEFORE queuing agent.chat and passes
      userChatRecorded=true so GET /api/projects/:id immediately has it, never duplicates it, never
      writes on 409 conflict, and preserves initial empty-output pipeline fallback.
*/
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { startServer } from '../src/server.mjs';

let passed = 0;
const ok = msg => { console.log('✔ ' + msg); passed++; };

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/* ---------------- Part 1: Client store (web/src/state.mjs) + Chat.jsx ---------------- */
{
  const chatSrc = fs.readFileSync('web/src/Chat.jsx', 'utf8');
  assert.match(chatSrc, /projectLoading\s*\?\s*'Đang tải cuộc trò chuyện/,
    'Chat.jsx phải hiển thị trạng thái đang tải khi project chưa có trong cache thay vì "Chưa có hội thoại..."');

  const esInstances = [];
  class MockEventSource {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.closed = false;
      this.onmessage = null;
      this.onopen = null;
      this.onerror = null;
      esInstances.push(this);
    }
    emit(ev) { this.onmessage?.({ data: JSON.stringify(ev) }); }
    close() { this.closed = true; this.readyState = 2; }
  }

  let pendingProjects = new Map();
  let apiCounts = { project: 0, projects: 0, chat: 0, remove: 0 };
  const mockApi = {
    project: id => {
      apiCounts.project++;
      const d = deferred();
      if (!pendingProjects.has(id)) pendingProjects.set(id, []);
      pendingProjects.get(id).push(d);
      return d.promise;
    },
    projects: async () => { apiCounts.projects++; return []; },
    collections: async () => [],
    authMe: async () => ({ authenticated: false, user: { credits: 50, plan: 'free', badge: 'FREE' } }),
    chat: async body => { apiCounts.chat++; return { id: body.id || 'created-1' }; },
    remove: async () => { apiCounts.remove++; return { ok: true }; },
  };
  const projectPayload = (id, { chat = [], duration = 30, running = null, hasCode = false } = {}) => ({
    meta: { id, duration, format: 'youtube', language: 'vi', chat, agent: { actions: [] }, tts: { provider: 'vieneu', voiceId: 'Trúc Ly' } },
    chat,
    running,
    hasCode,
    hasVideo: false,
    hasPreview: false,
    visualAssets: [],
    storyboard: null,
  });
  const resolveProject = (id, data) => {
    const q = pendingProjects.get(id);
    if (!q?.length) throw new Error(`No pending api.project for ${id}`);
    q.shift().resolve(data);
  };

  globalThis.EventSource = MockEventSource;
  globalThis.window = { location: { search: '' }, addEventListener: () => {} };
  globalThis.history = { replaceState: () => {} };
  globalThis.localStorage = { getItem: () => '' };

  let source = fs.readFileSync('web/src/state.mjs', 'utf8');
  source = source
    .replace("import { useSyncExternalStore } from 'react';",
      'const useSyncExternalStore = (_sub, snap) => snap();')
    .replace(/import\s*\{[^}]*\}\s*from\s*'\.\/api\.mjs';/,
      `const api = globalThis.__MOCK_API__; const syncAuthToken = () => {}; const getLastProjectsSync = () => ({ status: 'ready', totalRemote: 0, syncedProjects: 0, at: 0 });`);
  globalThis.__MOCK_API__ = mockApi;

  const { selectProject, useS, setS, send, removeProject } = await import(
    'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  );

  // 1a. Load running project A with live conversation and active pipeline steps
  selectProject('proj-A');
  assert.equal(useS().projectLoading, true, 'uncached project Bắt đầu phải bật projectLoading=true');
  resolveProject('proj-A', projectPayload('proj-A', {
    chat: [{ role: 'user', text: 'Tạo video giới thiệu sản phẩm AI', at: '2026-01-01T00:00:00Z' }],
    running: 'chat',
    duration: 45,
  }));
  await new Promise(r => setTimeout(r, 15));
  assert.equal(useS().projectLoading, false);
  const esA1 = esInstances.at(-1);
  esA1.emit({ id: 'proj-A', type: 'stage', stage: 'storyboard', status: 'start', message: 'Đang thiết kế kịch bản' });
  esA1.emit({ id: 'proj-A', type: 'chat', role: 'agent', kind: 'status', text: 'Mình đang dựng kịch bản 30 giây cho bạn…' });
  assert.equal(useS().chat.length, 2);
  assert.equal(useS().busy, true);
  assert.ok(useS().live.includes('Thiết kế phân cảnh'));

  // 1b. Switch to uncached proj-B, then switch BACK to proj-A BEFORE reload('proj-A') finishes
  selectProject('proj-B');
  assert.equal(useS().id, 'proj-B');
  assert.equal(useS().chat.length, 0);
  assert.equal(useS().projectLoading, true, 'uncached proj-B phải hiển thị đang tải thay vì "Chưa có hội thoại"');
  resolveProject('proj-B', projectPayload('proj-B', { chat: [{ role: 'user', text: 'Video B' }] }));
  await new Promise(r => setTimeout(r, 15));
  assert.equal(useS().chat.length, 1);

  selectProject('proj-A');
  assert.equal(useS().id, 'proj-A');
  assert.equal(useS().projectLoading, false, 'proj-A có cache thì không nháy loading');
  assert.equal(useS().chat.length, 2, 'quay lại proj-A phải hiện ngay 2 tin nhắn từ cache trong lúc chờ API');
  assert.equal(useS().chat[0].text, 'Tạo video giới thiệu sản phẩm AI');
  assert.equal(useS().busy, true, 'trạng thái đang chạy của proj-A phải còn ngay khi quay lại');
  assert.ok(useS().streamSteps.length >= 1, 'các bước đang chạy của proj-A không được trắng trơn');
  assert.ok(useS().live.includes('Thiết kế phân cảnh'), 'dòng live không được biến mất lúc quay lại');
  ok('cache theo project giữ nguyên hội thoại & tiến độ ngay lập tức khi chuyển qua lại');

  // 1c. SSE replay during switch-back must NOT clear live, must NOT spam refreshProjects,
  //     and replayed job.end on finished project must NOT fire duplicate reload or false toast
  const projectsBeforeReplay = apiCounts.projects;
  const projectCallsBeforeReplay = apiCounts.project;
  const esA2 = esInstances.at(-1);
  esA2.emit({ id: 'proj-A', type: 'job', name: 'chat', status: 'start', replay: true });
  assert.ok(useS().live.includes('Thiết kế phân cảnh'), 'job.start có replay=true không được xoá trắng live cached');
  assert.ok(useS().streamSteps.length >= 1, 'job.start có replay=true không được xoá trắng streamSteps cached');
  assert.equal(apiCounts.projects, projectsBeforeReplay, 'job.start có replay=true không được gọi refreshProjects thừa');

  // Inject an SSE chat event arriving while reload('proj-A') is still pending!
  esA2.emit({ id: 'proj-A', type: 'chat', role: 'agent', kind: 'say', text: 'Đã xong phân cảnh 1 (vừa nhận qua SSE)' });
  resolveProject('proj-A', projectPayload('proj-A', {
    chat: [
      { role: 'user', text: 'Tạo video giới thiệu sản phẩm AI' },
      { role: 'agent', kind: 'status', text: 'Mình đang dựng kịch bản 30 giây cho bạn…' },
    ],
    running: 'chat',
    duration: 45,
  }));
  await new Promise(r => setTimeout(r, 15));
  assert.ok(useS().chat.some(m => m.text === 'Đã xong phân cảnh 1 (vừa nhận qua SSE)'),
    'reload trả chậm hơn SSE thì không được ghi đè mất tin SSE vừa nhận');

  // Finished project F replay test: job.end replay should NOT double-reload or fire completion toast
  selectProject('proj-F');
  resolveProject('proj-F', projectPayload('proj-F', { chat: [{ role: 'user', text: 'Done F' }], hasCode: true, running: null }));
  await new Promise(r => setTimeout(r, 15));
  setS({ toast: '' });
  const projCountBeforeDoneReplay = apiCounts.project;
  const esF = esInstances.at(-1);
  esF.emit({ id: 'proj-F', type: 'job', name: 'chat', status: 'start', replay: true });
  esF.emit({ id: 'proj-F', type: 'stage', stage: 'render_ready', status: 'done', message: 'Sẵn sàng', replay: true });
  esF.emit({ id: 'proj-F', type: 'job', name: 'chat', status: 'end', replay: true });
  await new Promise(r => setTimeout(r, 15));
  assert.equal(useS().busy, false);
  assert.equal(useS().toast, '', 'job.end replay không được bật lại toast hoàn tất');
  assert.equal(apiCounts.project, projCountBeforeDoneReplay, 'job.end replay không được gọi lại reload thêm lần nữa');
  ok('SSE replay xử lý mượt: giữ live, không spam refresh/reload, giữ tin SSE mới hơn API');

  // 1d. New unsaved-in-server project created via send(), switched away immediately and back,
  //     plus removeProject cache eviction
  selectProject(null);
  await send('Video mới toanh từ composer');
  assert.equal(useS().id, 'created-1');
  assert.equal(useS().chat.length, 1);
  assert.ok(useS().projects.some(p => p.id === 'created-1' && p.running), 'send() tạo project mới phải thêm ngay vào S.projects để Sidebar không mất session khi chuyển tab');
  const esCreatedBg = esInstances.at(-1);
  selectProject('proj-B');
  assert.ok(useS().projects.some(p => p.id === 'created-1'), 'chuyển sang proj-B không được làm mất created-1 khỏi Sidebar');
  // Emit stage update on created-1 while user is viewing proj-B (background SSE)
  esCreatedBg.emit({ id: 'created-1', type: 'stage', stage: 'code', status: 'start', message: 'Đang biên dịch hoạt họa' });
  resolveProject('proj-B', projectPayload('proj-B', { chat: [{ role: 'user', text: 'Video B' }] }));
  await new Promise(r => setTimeout(r, 15));
  selectProject('created-1');
  assert.equal(useS().chat.length, 1, 'video mới tạo qua send() quay lại phải còn tin nhắn user trong lúc chờ API');
  assert.equal(useS().chat[0].text, 'Video mới toanh từ composer');
  assert.ok(useS().live.includes('Đang biên dịch hoạt họa'), 'background SSE cập nhật tiến độ của created-1 ngay cả khi đang mở proj-B');
  assert.ok(useS().streamSteps.some(st => st.stage === 'code'), 'background SSE giữ nguyên bước code khi quay lại created-1');
  resolveProject('created-1', projectPayload('created-1', { chat: [{ role: 'user', text: 'Video mới toanh từ composer' }], running: 'chat' }));
  await new Promise(r => setTimeout(r, 15));

  await removeProject('proj-A');
  selectProject('proj-A');
  assert.equal(useS().chat.length, 0, 'removeProject phải xoá cache của proj-A');
  assert.equal(useS().projectLoading, true);
  resolveProject('proj-A', projectPayload('proj-A', { chat: [] }));
  await new Promise(r => setTimeout(r, 15));
  ok('new send cache + removeProject dọn sạch cache cũ');
}

/* ---------------- Part 2: Server POST /api/chat eager user persistence + fallback + SSE replay ---------------- */
{
  const prevAiConc = process.env.AI_CONCURRENCY;
  process.env.AI_CONCURRENCY = '1';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-switch-srv-'));

  let llmMode = 'hold'; // 'hold' -> block on llmGate, 'empty' -> return empty stop
  let llmGate = deferred();
  let llmEntered = deferred();
  const llmServer = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || '{}');
    llmEntered.resolve(body);
    if (llmMode === 'hold') {
      await llmGate.promise;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const base = { id: 'mock', object: 'chat.completion.chunk', created: 0, model: body.model || 'mock' };
    if (llmMode === 'empty') {
      res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: 'stop' }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ ...base, choices: [], usage: { prompt_tokens: 5, completion_tokens: 0 } })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: 'Mình đã nhận đề bài nhé!' }, finish_reason: null }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ ...base, choices: [], usage: { prompt_tokens: 10, completion_tokens: 10 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });

  await new Promise(r => llmServer.listen(0, '127.0.0.1', r));
  try {
    const cfg = loadConfig();
    for (const k of ['R2_ACCOUNT_ID', 'R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'TELEGRAM_BOT_TOKEN', 'RESEND_API_KEY']) {
      delete process.env[k];
    }
    cfg.projectsDir = dir;
    cfg.port = 0;
    cfg.host = '127.0.0.1';
    cfg.router = { ...cfg.router, url: `http://127.0.0.1:${llmServer.address().port}`, key: 'mock', chatModel: 'mock', genModel: 'mock' };

    const app = await startServer(cfg);
    const base = `http://127.0.0.1:${app.address().port}`;
    try {
      // 2a. Occupy single AI_CONCURRENCY=1 queue slot with Project 1
      const r1 = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'Tạo video 1 giữ queue', duration: 30, autoPilot: true }),
      });
      assert.equal(r1.status, 202);
      const { id: id1 } = await r1.json();
      await llmEntered.promise; // Project 1 is now actively blocked inside LLM HTTP call

      // Assert Project 1 has user message immediately (also check SSE replay mark)
      const detail1 = await (await fetch(`${base}/api/projects/${id1}`)).json();
      assert.equal(detail1.running, 'chat');
      assert.equal(detail1.chat.filter(m => m.role === 'user').length, 1);

      // 2b. Check 409 conflict while Project 1 is running MUST NOT append duplicate/rejected user chat
      const conflictRes = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: id1, message: 'Tin nhắn lúc đang bận 409' }),
      });
      assert.equal(conflictRes.status, 409);
      const after409 = await (await fetch(`${base}/api/projects/${id1}`)).json();
      assert.equal(after409.chat.filter(m => m.role === 'user').length, 1,
        'request bị 409 không được phép ghi thêm tin user vào hội thoại');

      // 2c. Send Project 2 while aiQueue slot is still held -> agent.chat has NOT executed yet
      const r2 = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'Tạo video 2 khi queue đang bận', duration: 30, autoPilot: true }),
      });
      assert.equal(r2.status, 202);
      const { id: id2 } = await r2.json();

      // Immediately read GET /api/projects/:id2 while agent.chat(id2) hasn't started running yet
      const detail2Queued = await (await fetch(`${base}/api/projects/${id2}`)).json();
      assert.equal(detail2Queued.running, 'chat', 'job id2 phải báo đang chạy ngay khi vào queue');
      assert.equal(detail2Queued.chat.length, 1,
        'meta.chat của project mới phải có sẵn tin nhắn user TRƯỚC khi agent.chat chạy trong queue');
      assert.equal(detail2Queued.chat[0].role, 'user');
      assert.equal(detail2Queued.chat[0].text, 'Tạo video 2 khi queue đang bận');

      // Check SSE replay flag on buffered events for id1
      const ac = new AbortController();
      const evRes = await fetch(`${base}/api/projects/${id1}/events`, { headers: { accept: 'text/event-stream' }, signal: ac.signal });
      const rd = evRes.body.getReader(), td = new TextDecoder();
      let sseBuf = '';
      const deadline = Date.now() + 4000;
      while (!sseBuf.includes('"type":"state"') && Date.now() < deadline) {
        const { value, done } = await rd.read();
        if (done) break;
        sseBuf += td.decode(value, { stream: true });
      }
      ac.abort();
      const events = sseBuf.split('\n\n').filter(l => l.startsWith('data:')).map(l => JSON.parse(l.slice(6).trim()));
      const jobStartReplay = events.find(e => e.type === 'job' && e.status === 'start');
      assert.ok(jobStartReplay?.replay === true, 'event phát lại từ buffer phải có replay: true');
      assert.equal(events.at(-1).type, 'state');
      assert.equal(events.at(-1).replay, undefined, 'snapshot state hiện tại không được gắn replay: true');
      ok('POST /api/chat ghi tin user ngay trước queue + chặn 409 sạch + SSE buffer đánh dấu replay: true');

      // Release queue and confirm Project 2 finishes cleanly with NO duplicate user bubble
      llmGate.resolve();
      const waitDone = async id => {
        const until = Date.now() + 8000;
        while (Date.now() < until) {
          const j = await (await fetch(`${base}/api/projects/${id}`)).json();
          if (!j.running && j.chat.some(m => m.role === 'agent')) return j;
          await new Promise(r => setTimeout(r, 40));
        }
        throw new Error(`Timeout waiting for ${id}`);
      };
      const done2 = await waitDone(id2);
      const userMsgs2 = done2.chat.filter(m => m.role === 'user');
      assert.equal(userMsgs2.length, 1,
        'sau khi agent.chat(userChatRecorded=true) chạy xong không được ghi trùng tin user');
      assert.ok(done2.chat.some(m => m.role === 'agent' && /Mình đã nhận đề bài/.test(m.text)));
      ok('sau khi agent.chat hoàn tất chỉ có duy nhất 1 tin user');

      // 2d. Direct Agent.chat with userChatRecorded=true & empty LLM response STILL hits initial fallback
      llmMode = 'empty';
      const fallbackAgent = new Agent(cfg);
      let pipelineFallbackCalled = false;
      fallbackAgent.generatePipeline = async id => {
        pipelineFallbackCalled = true;
        fallbackAgent.saveMeta(id, { status: 'ready' });
        return { validation: { ok: true } };
      };
      const idFb = fallbackAgent.create('Fallback test', { duration: 15, autoPilot: true });
      fallbackAgent.appendUserChat(idFb, 'Tạo video 15 giây về caffeine');
      await fallbackAgent.chat(idFb, 'Tạo video 15 giây về caffeine', {
        initialGeneration: true,
        userChatRecorded: true,
      });
      await waitDone(id1).catch(() => {});
      assert.equal(pipelineFallbackCalled, true,
        'eligibleForEmptyOutputFallback phải vẫn kích hoạt dù POST /api/chat đã ghi tin user đầu trước');
      ok('eligibleForEmptyOutputFallback hoạt động đúng khi userChatRecorded=true');
    } finally {
      app.closeAllConnections?.();
      await new Promise(r => app.close(r));
    }
  } finally {
    llmServer.closeAllConnections();
    await new Promise(r => llmServer.close(r));
    if (prevAiConc === undefined) delete process.env.AI_CONCURRENCY;
    else process.env.AI_CONCURRENCY = prevAiConc;
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows SQLite handle held until exit */ }
  }
}

console.log(`\n${passed} nhóm assert đạt — đổi hội thoại khi đang chạy không làm mất chat & tiến độ`);
