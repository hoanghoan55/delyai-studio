#!/usr/bin/env node
/* Trạng thái một build phải SỐNG QUA hai biến cố: (1) F5 giữa lúc đang dựng, (2) server chết giữa
   chừng để lại meta.status='running' vĩnh viễn — sidebar báo "đang chạy" cho một job không còn tồn
   tại, đo 17/10 khi một restart ăn mất lượt dựng của người dùng. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { startServer } from '../src/server.mjs';

let n = 0; const ok = m => { console.log('✔ ' + m); n++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-restore-'));
try {
  const cfg = { ...loadConfig(), projectsDir: dir, port: 0, host: '127.0.0.1' };
  const seed = new Agent(cfg);
  /* (a) project chết giữa pha kịch bản: artefact duy nhất trên đĩa là narrative.json */
  const idRun = seed.create('build chết giữa đường', { duration: 30 });
  fs.writeFileSync(path.join(seed.dir(idRun), 'narrative.json'), JSON.stringify({ utterances: [] }));
  seed.saveMeta(idRun, { status: 'running' });
  /* (b) project đang CHỜ người dùng thật: câu hỏi còn sống thì không được xoá */
  const idAsk = seed.create('đang chờ câu hỏi', { duration: 30 });
  seed.saveMeta(idAsk, { status: 'awaiting_input', awaiting: { question: 'Chiếu cho ai?', qid: 'q1', reason: 'brief' } });

  const app = await startServer(cfg);
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    const detail = await (await fetch(`${base}/api/projects/${idRun}`)).json();
    assert.equal(detail.running, null, 'server vừa khởi động thì không có job nào');
    assert.notEqual(detail.meta.status, 'running', 'xác job không được còn nhãn "đang chạy"');
    assert.equal(detail.meta.status, 'storyboard', `điểm nối do tệp trên đĩa quyết, nhận ${detail.meta.status}`);
    assert.equal(detail.meta.interrupted.from, 'storyboard');
    assert.ok(detail.meta.chat.some(c => /khởi động lại (?:giữa lúc dựng|trong lúc xử lý)/.test(c.text || '')),
      'người dùng phải thấy vì sao nó đứng, không phải một trạng thái tự nhiên đổi');

    const ask = await (await fetch(`${base}/api/projects/${idAsk}`)).json();
    assert.equal(ask.meta.status, 'awaiting_input', 'chờ thật không phải xác job — reconcile không được đè');
    assert.equal(ask.meta.awaiting.qid, 'q1', 'câu hỏi đang chờ phải còn nguyên để bấm tiếp');

    /* (c) SSE: client kết nối lại phải nhận event state CUỐI CÙNG của loạt replay, mang sự thật hiện tại */
    const ac = new AbortController();
    const res = await fetch(`${base}/api/projects/${idRun}/events`, { headers: { accept: 'text/event-stream' }, signal: ac.signal });
    const reader = res.body.getReader(), td = new TextDecoder();
    let buf = '';
    const deadline = Date.now() + 4000;
    while (!buf.includes('"type":"state"') && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += td.decode(value, { stream: true });
    }
    ac.abort();
    const events = buf.split('\n\n').filter(l => l.startsWith('data:')).map(l => JSON.parse(l.slice(6).trim()));
    const last = events.at(-1);
    assert.equal(last.type, 'state', `event cuối của loạt kết nối lại phải là snapshot, nhận "${last.type}"`);
    assert.equal(last.running, null);
    assert.ok('stage' in last, 'snapshot phải có stage (kể cả null) để client biết while nào mà in');
    assert.ok(!events.some(e => e.type === 'state' && e !== last), 'chỉ MỘT snapshot, và nó đứng sau mọi event lịch sử');
    ok(`reconcile + snapshot: xác job ${idRun.slice(0, 8)}→storyboard, câu hỏi chờ giữ nguyên, SSE kết bằng state`);

    /* (d) quét đúng đối tượng: project đã xong KHÔNG bị đụng tới — một lệnh đọc của server không được
           rewritten 86 project sạch thành "có việc dở". */
    const idDone = seed.create('đã xong', { duration: 30 });
    fs.writeFileSync(path.join(seed.dir(idDone), 'storyboard.json'), JSON.stringify({ scenes: [] }));
    seed.saveMeta(idDone, { status: 'ready' });
    const done = await (await fetch(`${base}/api/projects/${idDone}`)).json();
    assert.equal(done.meta.status, 'ready', 'project sẵn sàng không được bị gọi là gián đoạn');
    assert.equal(done.meta.interrupted || null, null, 'không được ghi dấu gián đoạn cho việc chưa từng dở');
    assert.ok(!done.meta.chat.some(c => /khởi động lại giữa/.test(c.text || '')), 'không được nói dối người dùng về một build chưa chạy');
    ok('reconcile chỉ đụng vào xác job: project ready giữ nguyên, không bị ghi dấu gián đoạn');
  } finally { await new Promise(done => app.close(done)); }
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

console.log(`\n${n} nhóm assert đạt — trạng thái sống qua refresh và qua restart`);
