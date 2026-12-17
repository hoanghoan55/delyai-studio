#!/usr/bin/env node
/* Tự kiểm tra chuỗi HỎI ĐÁP tương tác (17/10): tool ask_user có lựa chọn, trần 2 vòng do harness đo,
   câu hỏi kỹ thuật dựng của harness trước mọi bước tốn phí, kẹp render_plan theo lựa chọn đó, và
   đường trả lời có cấu trúc từ UI. Mock LLM như selftest-chat-continuation — không gọi model thật. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Agent, chatHistory } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { MAX_ASK_ROUNDS, PRE, choicesFromText } from '../src/ai-tools.mjs';
import { ENGINES } from '../src/creative.mjs';
import { engineShortlist, pickEngines, pinEngines, MAX_ENGINES } from '../src/engines.mjs';
import { storyboardPrompt } from '../src/prompts.mjs';

const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
let n = 0; const ok = m => { console.log('✔ ' + m); n++; };

const oldQuestion = { kind: 'question', role: 'agent', text: 'Video này dựng bằng kỹ thuật nào? Chọn tối đa 2 — mình thiết kế cảnh theo đúng công nghệ đó.',
  options: [{ id: 'canvas2d', label: 'Canvas 2D' }, { id: 'motion-canvas', label: 'Motion Canvas' }, { id: 'svg', label: 'SVG' }], multi: true, max: 2, qid: 'old' };
assert.deepEqual(chatHistory({ chat: [oldQuestion] })[0].options.map(o => o.id), ['canvas2d', 'svg']);
assert.equal(oldQuestion.options.length, 3, 'lịch sử trên đĩa không bị sửa');
ok('câu hỏi kỹ thuật cũ không còn hiện engine đã nghỉ dùng sau khi reload');

/* ---------------- 1. chấm điểm kỹ thuật: hàm thuần, không LLM, không mạng ---------------- */
assert.equal(MAX_ASK_ROUNDS, 2);
assert.equal(MAX_ENGINES, 2);
assert.deepEqual(pickEngines(['three', 'bogus', 'canvas2d', 'd3']), ['three', 'canvas2d'], 'pickEngines phải lọc tên lạ và cắt còn 2');
assert.deepEqual(pickEngines('svg'), ['svg']);
assert.deepEqual(pickEngines([]), []);
for (const e of engineShortlist('video 60 giây giới thiệu mô hình 3D chip và biểu đồ dữ liệu', 3)) {
  assert.ok(ENGINES.includes(e.id), 'menu trả engine ngoài enum validator: ' + e.id);
  assert.ok(e.label && e.sub, 'mỗi phương án phải có tên + một dòng mô tả để người dùng đọc trước khi bấm');
}
assert.equal(engineShortlist('quảng cáo 15 giây cho quán cà phê mới mở', 3)[0].id, 'canvas2d',
  'brief chung chung không được mặc định đẩy Three.js lên đầu — đó là cái lỗi prompts.mjs đang cấm');
assert.ok(!engineShortlist('giải thích bằng chữ thật rõ ràng', 5).some(o => o.id === 'shader' && o.hit > 0),
  "'thật' không được tính là key 'hat' của shader: khớp phải là CẢ TỪ");
assert.ok(!engineShortlist('dùng ảnh thật và clip quay', 3, []).some(o => ['image', 'video'].includes(o.id)),
  'không có tệp ảnh/clip trong project thì đừng mời kỹ thuật cần tệp — validator sẽ kết luận khai khống');
assert.ok(engineShortlist('dùng ảnh thật và clip quay', 3, ['image', 'video']).some(o => o.id === 'image'),
  'có tệp rồi thì image phải vào được danh sách');
ok('menu kỹ thuật: engine thật, khớp cả từ, lọc theo asset có trên đĩa, không mặc định 3D');

const clamped = pinEngines({ scenes: [{ render_plan: { engines: ['canvas2d'] }, shots: [{ id: 'a', engines: ['three', 'svg'] }, { id: 'b', engines: ['d3'] }] }, { render_plan: { engines: ['shader'] } }] }, ['three', 'svg']);
assert.deepEqual(clamped.scenes[0].render_plan.engines, ['three', 'svg'], 'model khai canvas2d trong khi người dùng chọn three+svg → phải theo người dùng');
assert.deepEqual(clamped.scenes[0].shots.map(s => s.engines), [['three', 'svg'], ['three', 'svg']], 'shot cũng phải bị kẹp');
assert.deepEqual(clamped.scenes[1].render_plan.engines, ['three', 'svg']);
assert.deepEqual(pinEngines({ scenes: [{ render_plan: { engines: ['shader'] } }] }, []).scenes[0].render_plan.engines, ['shader'],
  'không chốt gì thì đừng sửa kế hoạch của model');
ok('pinEngines: render_plan + mọi shot bị kẹp theo lựa chọn người dùng, im lặng khi không chốt');

assert.match(storyboardPrompt({ brief: 'x', engines: ['three', 'canvas2d'] }), /KỸ THUẬT DỰNG NGƯỜI DÙNG ĐÃ CHỌN/, 'thiếu khối hợp đồng engine trong prompt kịch bản');
assert.match(storyboardPrompt({ brief: 'x', engines: ['three'] }), /`three`/);
assert.ok(!storyboardPrompt({ brief: 'x' }).includes('KỸ THUẬT DỰNG NGƯỜI DÙNG ĐÃ CHỌN'), 'không chốt thì đừng nheo nhéo model bằng một khối rỗng');
ok('storyboardPrompt: nêu hợp đồng engine đúng khi người dùng đã chọn');

/* answered cho thread CŨ (chưa có cờ trên đĩa) suy từ đúng một sự kiện: lượt mới luôn xoá
   meta.awaiting khi người dùng gửi tin, nên "có tin user sau câu hỏi và trước câu hỏi kế tiếp"
   ≡ đáp án đã được tiêu thụ. Shape dưới đây lấy đúng 182336: question → say sớm → user. */
const T = h => `2026-01-01T00:00:0${h}.000Z`;
const oldThread = chatHistory({ chat: [
  { role: 'agent', kind: 'question', text: 'Q1?', qid: 'a', at: T(0) },
  { role: 'agent', kind: 'say', text: 'Mình sẽ làm video 60 giây…', at: T(1) },
  { role: 'user', text: 'Chọn: GLSL shader + Canvas 2D', at: T(2) },
  { role: 'agent', kind: 'question', text: 'Q2?', qid: 'b', options: [{ id: 'd3', label: 'D3' }], at: T(3) },
  { role: 'agent', kind: 'question', text: 'Q3?', qid: 'c', options: [{ id: 'svg', label: 'SVG' }], at: T(4) }
] });
assert.ok(oldThread.find(m => m.text === 'Q1?').answered, 'Q1 có đáp án của người dùng (dù bị bong bóng sớm chen) ⇒ đã trả lời');
assert.ok(!oldThread.find(m => m.qid === 'b').answered, 'Q2 bị Q3 thay thế khi chưa ai trả lời ⇒ cấm in "Đã trả lời"');
assert.ok(!oldThread.find(m => m.qid === 'c').answered, 'Q3 đang chờ ⇒ chưa trả lời');
ok('thread cũ: answered chỉ bật khi có tin người dùng thật, không phải khi hết live');

/* ---------------- 2. vòng hỏi thật, qua mock LLM ---------------- */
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
cfg.projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-user-'));
cfg.router = { ...cfg.router, url: `http://127.0.0.1:${server.address().port}`, key: 'mock', chatModel: 'mock' };
const events = [], agent = new Agent(cfg, { emit: e => events.push(e) });
let builds = 0;
agent.generatePipeline = async id => {
  builds++;
  fs.writeFileSync(path.join(agent.dir(id), 'storyboard.json'), JSON.stringify({ scenes: [{ lines: [] }] }));
  agent.saveMeta(id, { validation: { ok: true, errors: [] } });
};
let count = 0;
const create = (brief = 'Video 30 giây giới thiệu tính năng mới của app') =>
  agent.create(brief, { duration: 30, title: `Hỏi đáp test ${++count}` });
const setReplies = list => { replies = list; requests = []; events.length = 0; };

try {
  /* --- 2a. Lượt chat kết thúc bằng câu hỏi PHẢI vào awaiting_input.
     Trước 17/10 nó không bao giờ tới được nhánh đó: runChatTurn không truyền askOk, và `answered`
     (allowTextEnd) chặn trước. Hệ quả: UI không biết mình đang chờ, project treo ở status cũ. --- */
  setReplies([{ text: 'Video này chiếu cho ai xem — khách hàng hay nội bộ?' }]);
  const q = create();
  await agent.chat(q, 'làm video giới thiệu app');
  assert.equal(agent.meta(q).status, 'awaiting_input', 'câu hỏi thuần text của lượt chat phải đặt project vào trạng thái chờ');
  assert.match(agent.meta(q).awaiting.question, /chiếu cho ai/);
  assert.equal(agent.meta(q).awaiting.options, undefined, 'không có phương án thì câu hỏi chỉ là chữ, đừng vẽ hàng trống');
  assert.equal(builds, 0, 'hỏi là hỏi — không được nhân cơ hội đó dựng video');
  assert.ok(agent.meta(q).chat.some(m => m.role === 'agent' && m.kind === 'question'), 'bong bóng câu hỏi phải có kind question');
  ok('lượt chat kết thúc bằng câu hỏi → awaiting_input, không dựng, không phải lỗi');

  /* --- 2b. ask_user: câu hỏi có lựa chọn, đếm vòng, dừng lượt --- */
  setReplies([{ tool: 'ask_user', args: { question: 'Video này chiếu cho ai?', options: ['Khách hàng trẻ', 'Nhà đầu tư'], multi: false } }]);
  const a1 = create();
  await agent.chat(a1, 'làm đi');
  const m1 = agent.meta(a1);
  assert.equal(m1.askRounds, 1);
  assert.equal(m1.awaiting.reason, 'brief');
  assert.deepEqual(m1.awaiting.options, ['Khách hàng trẻ', 'Nhà đầu tư']);
  assert.equal(m1.status, 'awaiting_input');
  assert.equal(builds, 0);
  const bubble = m1.chat.filter(c => c.kind === 'question').at(-1);
  assert.deepEqual(bubble.options, ['Khách hàng trẻ', 'Nhà đầu tư'], 'lựa chọn phải nằm trong tin nhắn, không chỉ trong meta');
  assert.equal(bubble.qid, m1.awaiting.qid, 'tin và awaiting phải cùng qid — UI dùng nó để biết nút nào còn sống');
  assert.deepEqual(chatHistory(m1).filter(c => c.kind === 'question').at(-1).options, ['Khách hàng trẻ', 'Nhà đầu tư'],
    'reload mà mất options là mất nút bấm, người dùng đang chờ bị đưa về ô nhập');
  assert.ok(events.some(e => e.type === 'chat' && e.kind === 'question' && Array.isArray(e.options)), 'SSE phải mang theo options');
  ok('ask_user vòng 1: lựa chọn vào meta + tin nhắn + SSE + chatHistory');

  setReplies([{ tool: 'ask_user', args: { question: 'Xem xong họ nên làm gì?', options: ['Tải app', 'Biết thêm'] } }]);
  await agent.chat(a1, 'Khách hàng trẻ');
  assert.equal(agent.meta(a1).askRounds, 2);
  assert.match(agent.meta(a1).awaiting.question, /làm gì/);

  /* --- 2c. Trần 2 vòng do HARNESS chặn, không phải do model tự giác.
     Lượt mới vẫn xoá meta.awaiting ở đầu turn (tin nhắn của người dùng đã tiêu thụ câu hỏi cũ) —
     điều phải đứng yên là SỐ VÒNG và số bong bóng question, không phải câu hỏi cũ. --- */
  setReplies([{ tool: 'ask_user', args: { question: 'Vậy có mấy cảnh?', options: ['3', '5'] } }, { text: 'Vậy mình lấy khách hàng trẻ, 4 cảnh.' }]);
  await agent.chat(a1, 'Tải app');
  assert.equal(agent.meta(a1).askRounds, 2, 'vòng ba không được cộng số vòng');
  assert.equal(agent.meta(a1).chat.filter(c => c.kind === 'question').length, 2, 'rail phải chặn TRƯỚC khi in câu hỏi vòng ba');
  assert.match(agent.meta(a1).agent.actions.at(-1).note, /đã hỏi đủ 2 vòng/, 'model phải nhận được lý do bị chặn');
  assert.equal(builds, 0);
  assert.ok(PRE.ask_user(agent, a1).match(/đã hỏi đủ/), 'PRE.ask_user là hàm thuần — selftest phải đo được cả chiều chặn');
  ok(`trần ${MAX_ASK_ROUNDS} vòng hỏi do harness đo và chặn, không đốt thêm bong bóng`);

  /* --- 2e. Câu hỏi hoặc-khác SAU KHI ĐÃ LÀM VIỆC phải thành NÚT BẤM.
     Bản ghi 17/10 (project 163301): model viết xong kịch bản 8 cảnh rồi hỏi "bạn muốn **rút gọn một
     câu để gần 30 giây** hay **giữ nguyên lời và chấp nhận video dài hơn một chút**?" — nhánh `asked`
     đòi !produced nên không awaiting, không options: tin nhắn kind 'say', opts 0, người dùng phải tự
     gõ đúng chỗ hệ thống vừa mời "chọn". --- */
  const either = 'Kịch bản đã được viết thành 8 cảnh, phần lời ước tính khoảng 27,8 giây; bạn muốn **rút gọn một câu để gần 30 giây** hay **giữ nguyên lời và chấp nhận video dài hơn một chút**?';
  assert.deepEqual(choicesFromText(either), ['rút gọn một câu để gần 30 giây', 'giữ nguyên lời và chấp nhận video dài hơn một chút']);
  assert.deepEqual(choicesFromText('Chỉ có một **phương án** duy nhất?'), [], 'một phương án thì không phải lựa chọn');
  assert.deepEqual(choicesFromText('Không có gì để chọn.'), []);
  assert.deepEqual(choicesFromText('Bạn chọn "rút một câu", "giữ nguyên", "dài hơn", "khác đi" hay "bỏ giọng"?'),
    [], 'năm phương án không nhét vào bốn nút — để model gọi ask_user lại');
  assert.deepEqual(choicesFromText('Video này chiếu cho ai xem — khách hàng hay nội bộ?'), [],
    'chữ "hay" trần không phải dấu hiệu phương án (test 2a dựa vào chỗ này)');
  agent.stageStoryboard = async () => ({ scenes: [{ name: 's1', lines: [] }], bpm: 90, creative: {} });
  setReplies([{ tool: 'write_storyboard', args: {} }, { text: either }]);
  const cq = create();
  await agent.chat(cq, 'dựng tiếp');
  const mc = agent.meta(cq);
  assert.ok(mc.agent.actions.some(a => a.tool === 'write_storyboard' && a.ok),
    'cần MỘT hành động OK để dựng đúng tình huống "đã làm việc rồi mới hỏi"');
  assert.equal(mc.awaiting?.reason, 'choice', 'harness phải tự phát phương án, không đợi model gọi ask_user');
  assert.deepEqual(mc.awaiting.options.map(o => o.label ?? o), ['rút gọn một câu để gần 30 giây', 'giữ nguyên lời và chấp nhận video dài hơn một chút']);
  assert.equal(mc.askRounds || 0, 0, 'lựa chọn quyết định KHÔNG tính vào trần 2 vòng hỏi brief');
  assert.equal(mc.status, 'awaiting_input');
  const lastBubble = mc.chat[mc.chat.length - 1];
  assert.equal(lastBubble.kind, 'question', 'bong bóng phải là câu hỏi, không phải ' + lastBubble.kind);
  assert.equal(lastBubble.qid, mc.awaiting.qid, 'cùng qid thì nút mới còn sống trên UI');
  assert.ok(chatHistory(mc).some(m => Array.isArray(m.options) && m.options.length === 2),
    'F5 giữa câu hỏi này phải còn hai nút — cùng hợp đồng đã sửa cho ask_user');
  ok('hỏi hoặc-khác bằng chữ thường → 2 nút bấm, kể cả khi model đã gọi tool trong lượt đó');

  /* --- 2d. build_video HỎI KỸ THUẬT trước, đúng một lần, trước mọi bước tốn phí --- */
  setReplies([{ tool: 'build_video', args: { brief: 'Video 30 giây giới thiệu tính năng mới', duration: 30 } }]);
  const t = create('Video 30 giây giải thích biểu đồ dữ liệu doanh thu cho phòng kinh doanh');
  await agent.chat(t, 'dựng đi');
  const mt = agent.meta(t);
  assert.equal(builds, 0, 'kỹ thuật chưa được chọn thì chưa được đốt TTS + codegen');
  assert.equal(mt.enginesAsked, true);
  assert.equal(mt.awaiting.reason, 'technique');
  assert.equal(mt.awaiting.multi, true);
  assert.equal(mt.awaiting.max, MAX_ENGINES);
  assert.ok(mt.awaiting.options.every(o => ENGINES.includes(o.id)), 'mọi phương án phải là engine có thật mà validator đo được');
  assert.ok(mt.awaiting.options.some(o => o.id === 'd3'), 'brief nói "biểu đồ dữ liệu" thì d3 phải được gợi ý: ' + JSON.stringify(mt.awaiting.options));
  assert.equal(mt.askRounds, undefined, 'câu hỏi kỹ thuật không ăn vào trần hỏi brief');
  assert.match(mt.agent.actions.at(-1).note, /CHƯA DỰNG/);
  ok('build_video hỏi kỹ thuật đúng một lần trước bước tốn phí, gợi ý theo đúng lời người dùng');

  /* --- 2e. Trả lời bằng NÚT (đường có cấu trúc) → dựng, và kế hoạch engine bị kẹp --- */
  agent.saveMeta(t, { engines: pickEngines(['d3', 'canvas2d']), awaiting: null, status: 'created' });
  setReplies([{ tool: 'build_video', args: { brief: 'Video 30 giây biểu đồ dữ liệu doanh thu', duration: 30 } }, { tool: 'finish' }]);
  await agent.chat(t, 'Chọn: D3 data-viz + Canvas 2D');
  assert.equal(builds, 1, 'đã có lựa chọn thì build_video phải dựng thật');
  assert.equal(agent.meta(t).enginesAsked, true, 'đã hỏi một lần là đủ — không hỏi lại mỗi lần dựng');
  assert.deepEqual(agent.meta(t).engines, ['d3', 'canvas2d']);
  ok('đáp án kỹ thuật có cấu trúc mở khoá build_video, không hỏi lại lần hai');

  /* --- 2f. Trả lời bằng LỜI: model truyền args.engines --- */
  const b0 = builds;   // `builds` là counter dùng chung cả file — so sánh phải là HIỆU số, không phải 0
  setReplies([{ tool: 'build_video', args: { brief: 'Video 30 giây về cà phê', engines: ['three', 'nope'] } }]);
  const v = create();
  await agent.chat(v, 'dựng đi');
  assert.equal(agent.meta(v).enginesAsked, true);
  assert.equal(builds, b0, 'lượt đầu luôn là lượt hỏi kỹ thuật, kể cả model đã tự truyền engine');
  setReplies([{ tool: 'build_video', args: { brief: 'Video 30 giây về cà phê', engines: ['three', 'nope'] } }, { tool: 'finish' }]);
  await agent.chat(v, 'cứ dùng 3D');
  assert.deepEqual(agent.meta(v).engines, ['three'], 'engine lạ bị lọc, và lựa chọn nói bằng lời cũng ghi có cấu trúc');
  assert.equal(builds, b0 + 1);
  ok('người dùng trả lời bằng lời → model truyền args.engines, harness lọc và chốt');

  /* --- 2g. BUG 182336: bước vừa MỞ câu hỏi không được in lời dẫn của model.
     Model trả về text + tool_calls trong CÙNG MỘT bước, tool đó (build_video) gọi askWait. Bản đo
     trên đĩa: bong bóng question kỹ thuật 18:23:55.680, "Mình sẽ làm video khoảng 60 giây giải thích
     vì sao máy tính lượng tử cần số phức…" 18:23:55.690 — người dùng chưa bấm gì mà agent đã "tự
     trả lời" và liệt kê kế hoạch theo ý nó. Cùng bước còn để lại nguyên văn câu đó sau lượt build
     bị cổng timing chặn (chat 18:27:15.530 status rồi .547 say). --- */
  const b1 = builds;
  setReplies([{ text: 'Mình sẽ làm video khoảng 60 giây giải thích vì sao máy tính lượng tử cần số phức cho người xem phổ thông.', tool: 'build_video', args: { brief: 'Video 60 giây về số phức', duration: 60 } }]);
  const leak = create('Vì sao máy tính lượng tử cần những con số phức');
  await agent.chat(leak, 'dựng đi');
  const ml = agent.meta(leak);
  assert.equal(ml.awaiting.reason, 'technique', 'bước đó phải kết thúc bằng câu hỏi kỹ thuật');
  const qi = ml.chat.findIndex(c => c.kind === 'question');
  assert.ok(qi >= 0 && ml.chat.length === qi + 1, `câu hỏi phải là tin CUỐI của thread, thực tế ${JSON.stringify(ml.chat.slice(qi + 1).map(c => c.kind))}`);
  assert.equal(ml.chat.filter(c => c.role === 'agent' && c.kind === 'say').length, 0,
    'không có bong bóng tự trả lời khi chưa có đáp án — đây đúng là cái người dùng báo');
  assert.equal(builds, b1, 'chưa chọn kỹ thuật thì chưa dựng');
  assert.equal(ml.chat[qi].answered, undefined, 'chưa ai bấm thì chưa được đánh dấu đã trả lời');

  /* Trả lời thật mới bật được cờ answered — và cờ phải sống qua chatHistory (UI đọc từ đó, không đọc
     meta.chat thô). Chiều ngược lại mới làm nhãn "Đã trả lời" hết là đồ suy đoán. */
  const qid = ml.awaiting.qid;
  setReplies([{ text: 'Đã ghi nhận: GLSL shader + Canvas 2D.' }]);
  await agent.chat(leak, 'Chọn: GLSL shader + Canvas 2D');
  const ml2 = agent.meta(leak);
  assert.equal(ml2.chat.find(c => c.qid === qid).answered, true, 'tin gửi khi câu hỏi còn sống phải đóng dấu đã trả lời');
  assert.equal(chatHistory(ml2).find(c => c.qid === qid).answered, true, 'reload mà mất cờ là UI lại nói "Chưa trả lời" cho câu đã trả lời');
  assert.equal(builds, b1, 'lượt trả lời chỉ ghi nhận, không tự ý dựng');
  ok('bước mở câu hỏi im lặng; answered chỉ bật khi người dùng thật sự trả lời');
} finally {
  server.closeAllConnections(); await new Promise(r => server.close(r));
  fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}

/* ---------------- 3. UI: nút bấm phải thật, không phải đồ trang trí ---------------- */
const ui = read('web', 'src', 'ui.jsx'), st = read('web', 'src', 'state.mjs'), chat = read('web', 'src', 'Chat.jsx'), css = read('web', 'src', 'styles.css');
assert.match(ui, /kind === 'question'/, 'MessageBubble không còn nhánh question');
assert.match(ui, /<button[^>]*className=\{'qopt'/, 'phương án phải là nút có class qopt');
assert.match(ui, /onClick=\{\(\) => toggle\(i\)\}/, 'nút phải có onClick — bản cũ là chip câm, nhìn như đã làm');
assert.match(ui, /answerQuestion\((?:m|visibleQuestion), i\)/, 'nút đơn phải nộp ngay bằng answerQuestion với danh sách đang hiển thị');
assert.match(ui, /disabled=\{!live\}/, 'hết live thì nút phải tắt, không cho nộp lại câu cũ');
assert.match(ui, /Trả lời khác/, 'phải còn đường gõ ý riêng, không bắt đi theo danh sách');
assert.match(ui, /s\.meta\?\.awaiting\?\.qid === m\.qid/, 'câu hỏi nào còn sống phải lấy từ meta.awaiting.qid, không suy từ vị trí');
/* Nhãn dưới hàng nút: bản cũ chỉ cần HẾT live là in "Đã trả lời", nên mọi câu hỏi bị câu sau thay
   thế (hoặc bị lượt khác ăn mất awaiting) đều tự nhận đã có đáp án — người dùng nhìn lại thread
   182336 không phân biệt được mình đã chọn kỹ thuật chưa. */
assert.match(ui, /m\.answered \? 'Đã trả lời' : 'Chưa trả lời'/, 'nhãn phải đọc cờ answered thật, không suy từ hết live');
assert.match(st, /answered: true/, 'send() phải bật cờ answered tại client ngay lúc bấm, đừng để chip nhận sai lúc đang chạy');
assert.match(st, /export function answerQuestion/, 'state.mjs thiếu answerQuestion');
assert.match(st, /\.\.\.\(extra \|\| \{\}\)/, 'send() phải nhận thêm payload có cấu trúc');
assert.match(st, /engines: ids/, 'answerQuestion phải gửi engines, không chỉ chữ');
assert.match(st, /c\.text === ev\.text/, 'gộp tin theo CHỮ để bản nâng cấp question không in bong bóng thứ hai');
assert.match(chat, /awaiting\.options \|\| \[\]\)\.length/, 'thẻ Awaiting phải nhường chỗ khi bong bóng câu hỏi đã có nút');
assert.match(css, /\.qopt\{/, '.qopt chưa có quy tắc CSS — nút hiện trong DOM nhưng không có da có thịt');
assert.match(css, /\.qrow\{/, '.qrow chưa có CSS (class này từng tồn tại 0 ngày nhưng không có một dòng nào)');
ok('UI: phương án là nút thật có onClick + CSS + đường trả lời khác, và biết câu hỏi nào còn sống');

console.log(`\n${n} nhóm assert đạt — hỏi đáp tương tác + kỹ thuật dựng`);
