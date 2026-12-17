#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';

let passed = 0;
const ok = msg => { passed++; console.log('✔ ' + msg); };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cancel-test-'));
try {
  const cfg = { ...loadConfig(), projectsDir: dir, port: 0, host: '127.0.0.1' };
  const agent = new Agent(cfg);

  // 1. Test cancelling agent.edit(id) ("Sửa tiếp" / "Bắt đầu sửa")
  const idEdit = agent.create('Test dừng edit giữa chừng', { duration: 15, format: 'youtube' });
  fs.writeFileSync(path.join(agent.dir(idEdit), 'storyboard.json'), JSON.stringify({
    duration: 15,
    scenes: [{ name: 's1', dur: 15, lines: [{ text: 'Xin chào' }] }],
  }));
  fs.writeFileSync(path.join(agent.dir(idEdit), 'timeline.json'), JSON.stringify({
    duration: 15,
    scenes: [{ name: 's1', start: 0, dur: 15 }],
    vo: [],
  }));
  const codeBody = [
    'function s1(t) { bg("#111827"); }',
    'const SCENES = [{ name: "s1", dur: 15, draw: s1 }];',
    'function score(K) {}',
  ].join('\n');
  fs.writeFileSync(path.join(agent.dir(idEdit), 'body.js'), codeBody);
  fs.writeFileSync(path.join(agent.dir(idEdit), 'project.js'), codeBody);
  fs.writeFileSync(path.join(agent.dir(idEdit), 'header.js'), '');
  agent.saveMeta(idEdit, { status: 'ready', validation: { ok: true, errors: [] } });

  let editAbortSignalSeen = false;
  agent._llm = async (pid) => {
    const sig = agent._abort.get(pid)?.signal;
    return new Promise((_resolve, reject) => {
      if (sig) {
        editAbortSignalSeen = true;
        sig.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        }, { once: true });
      }
    });
  };

  const editPromise = agent.edit(idEdit, 'Đổi màu nền sang xanh dương', {
    scope: { kind: 'scene', sceneIndex: 0 },
  });
  await new Promise(r => setTimeout(r, 40));
  assert.equal(editAbortSignalSeen, true, 'agent.edit phải truyền abortSignal vào _llm');
  const cancelRes = agent.cancel(idEdit);
  assert.equal(cancelRes, true, 'agent.cancel phải trả về true');
  const editOut = await editPromise;
  assert.equal(editOut?.cancelled, true, 'agent.edit khi bấm Dừng phải trả về { cancelled: true }');
  assert.equal(agent.meta(idEdit).status, 'ready', 'Sau khi Dừng edit, status phải quay về ready chứ không bị kẹt ở edit hay error');
  assert.equal(agent.meta(idEdit).editBudget?.pending || null, null, 'Dừng chủ động không được tự lưu lại pending edit gây kẹt');
  ok('Bấm Dừng khi đang chạy "Sửa tiếp / Bắt đầu sửa" ngắt ngay LLM stream và khôi phục trạng thái ready sạch sẽ');

  // 2. Test cancelling agent.generate(id) / resume without triggering fallback generatePipeline
  const idGen = agent.create('Test dừng generate không tự bật fallback pipeline', { duration: 15, format: 'youtube' });
  let pipelineFallbackCalled = false;
  const origPipeline = agent.generatePipeline.bind(agent);
  agent.generatePipeline = async (...args) => {
    pipelineFallbackCalled = true;
    return origPipeline(...args);
  };
  agent.runAgentLoop = async (pid) => {
    const ac = new AbortController();
    agent._abort.set(pid, ac);
    return new Promise((_resolve, reject) => {
      ac.signal.addEventListener('abort', () => {
        const err = new Error('No output generated.');
        err.name = 'AI_NoOutputGeneratedError';
        reject(err);
      }, { once: true });
    });
  };

  const genPromise = agent.generate(idGen);
  await new Promise(r => setTimeout(r, 40));
  agent.cancel(idGen);
  await genPromise;
  assert.equal(pipelineFallbackCalled, false, 'Khi bấm Dừng trong generate(), tuyệt đối KHÔNG được tự nhảy sang generatePipeline fallback');
  ok('Bấm Dừng khi đang generate() dừng hẳn ngay lập tức, không tự động kích hoạt lại generatePipeline');

  // 3. Test cancelling agent.chat(id) ("Tiếp tục") without triggering fallback generatePipeline
  const idChat = agent.create('Test dừng chat tiếp tục', { duration: 15, format: 'youtube' });
  pipelineFallbackCalled = false;
  agent.runChatTurn = async (pid) => {
    const ac = new AbortController();
    agent._abort.set(pid, ac);
    return new Promise((_resolve, reject) => {
      ac.signal.addEventListener('abort', () => {
        const err = new Error('No output generated.');
        err.name = 'AI_NoOutputGeneratedError';
        reject(err);
      }, { once: true });
    });
  };
  const chatPromise = agent.chat(idChat, 'Tiếp tục hoàn thiện video');
  await new Promise(r => setTimeout(r, 40));
  agent.cancel(idChat);
  await chatPromise;
  assert.equal(pipelineFallbackCalled, false, 'Khi bấm Dừng trong chat(), tuyệt đối KHÔNG được tự nhảy sang generatePipeline fallback');
  ok('Bấm Dừng khi đang chat("Tiếp tục") dừng hẳn ngay lập tức, không tự nhảy sang generatePipeline');

  console.log(`\nTất cả ${passed} kiểm tra Dừng job & chống tự chạy lại đều đạt.`);
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}
