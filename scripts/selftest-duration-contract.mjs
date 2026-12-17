#!/usr/bin/env node
/* Hợp đồng THỜI LƯỢNG: ngân sách phải được thực thi MỘT lần bằng số học, không bằng lời nhắn lặp lại.
   Gốc bệnh đo 17/10 trên project thật: 199/124 đơn vị → video 44,87s, rồi 143/129 → 33,4s, vì hai
   thay đổi cùng ngày triệt tiêu nhau (over-budget hạ xuống `info`, còn reviewNeedsFix thì bỏ qua
   `info`) nên lượt biên tập theo ngân sách KHÔNG BAO GIỜ chạy với bản thừa lời. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent, wordBudgetOf, renderBlock, TEMPO_MAX_FACTOR } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { needsBudgetEdit, reviewNeedsFix, normalizeNarrative, reviewNarrative, narrativeBudget, applyNarrativeBudgetEdit, restoreDroppedToFloor, OVER_ALLOW } from '../src/narrative.mjs';
import { spokenUnits } from '../src/timeline.mjs';
import { wordGate, buildTools, PRE } from '../src/ai-tools.mjs';

let n = 0; const ok = m => { console.log('✔ ' + m); n++; };
const read = (...p) => fs.readFileSync(path.join('web', 'src', ...p), 'utf8');

/* ---------------- 1. "cần sửa chữ" TÁCH KHỎI "chặn pipeline" ---------------- */
const over = { issues: [{ code: 'speech_over_budget', severity: 'info' }] };
const under = { issues: [{ code: 'speech_under_budget', severity: 'high' }] };
const unrelated = { issues: [{ code: 'missing_ending', severity: 'info' }] };
assert.equal(needsBudgetEdit(over), true, 'bản THỪA lời phải được sửa chữ — đây chính là cái bị hỏng');
assert.equal(needsBudgetEdit(under), true);
assert.equal(needsBudgetEdit(unrelated), false, 'issue khác không được mở lượt biên tập ngân sách');
assert.equal(needsBudgetEdit({ issues: [] }), false);
assert.equal(reviewNeedsFix(over), false, 'và vẫn phải là info: không chặn pipeline (quyết định 17/10)');
assert.equal(reviewNeedsFix(under), true);
ok('needsBudgetEdit: thừa lời vẫn được sửa MỘT lượt mà không bị đổi thành chặn');

/* ---------------- 2. wordBudgetOf phải đưa ra SỐ PHẢI CẮT ---------------- */
const line = t => ({ text: t, say: t });
const words = k => Array.from({ length: k }, (_, i) => 'u' + i).join(' ');
const sb = { creative: { narration: 'voiceover', voiceFraction: .9 }, scenes: [{ lines: [line(words(120)), line(words(79))] }] };
const wb = wordBudgetOf({ duration: 30, storyboard: sb, language: 'vi' });
assert.equal(wb.kind, 'speech-seconds');
assert.equal(wb.got, 199);
assert.ok(wb.want > 100 && wb.want < 140, 'ngân sách 30s phải ở khoảng 124 đơn vị, nhận ' + wb.want);
assert.equal(wb.cut, wb.got - wb.want, '`cut` từng bị KHÓA ở 0 cho mọi project v4 — wordGate vì thế chết im');
assert.equal(wb.cutSeconds, +(wb.cut / wb.spokenUnitsPerSec).toFixed(2));
assert.ok(wb.over > 1 + OVER_ALLOW, 'fixture phải đứng NGOÀI dải 50% để các nhóm cổng dưới còn thứ mà chặn');
const fit = wordBudgetOf({ duration: 30, storyboard: { creative: sb.creative, scenes: [{ lines: [line(words(wb.want))] }] }, language: 'vi' });
assert.equal(fit.cut, 0, 'vừa ngân sách thì không được bày ra một lệnh cắt');
ok(`wordBudgetOf: 199/${wb.want} → cut ${wb.cut} đơn vị (~${wb.cutSeconds}s nói), đúng dải thì cut 0`);

/* ---------------- 3. wordGate: MỘT ngưỡng 50 %, hai bằng chứng, unit đúng theo kind ----------------
   Owner 18/10: "khi ngân sách thời lượng không vượt 50% thì không hỏi và tạo lại nữa, trực tiếp vào
   bước tiếp theo". Trước đây cổng này nhảy ở +15 % drift và ở `wb.over > 1.15`, còn hàng rào narrative
   nhảy theo trần đơn vị — ba ngưỡng khác nhau trên cùng một bản lời là ba câu trả lời khác nhau.
   Giờ tất cả đọc OVER_ALLOW và so GIÂY VIDEO projected với đơn hàng. */
const driftLong = { want: 20, got: 32, pct: .6 };
const legacy = wordGate({ duration: 20, wordBudget: { want: 20, got: 23, over: 1.5 + .01, cut: 3 }, durationDrift: driftLong });
assert.match(String(legacy), /CẮT BỚT 3 CÂU/, 'kiểu cũ đếm bằng CÂU — selftest-v2 khoá chuỗi này');
assert.ok(!/ĐƠN VỊ LỜI/.test(String(legacy)), 'đơn vị phải theo kind, không đoán');
assert.match(String(legacy), /vượt ngưỡng cho phép 50%/, 'chuỗi chặn phải nói rõ ngưỡng đang áp dụng');
/* +30 % là TRONG dải: chính cái án mà chủ trương 18/10 bãi bỏ. */
assert.equal(wordGate({ duration: 20, wordBudget: { want: 20, got: 23, over: 1.6, cut: 3 }, durationDrift: { want: 20, got: 26, pct: .3 } }), null,
  'drift ĐÃ ĐO +30 % mà vẫn chặn + hỏi là giữ lại vòng lặp đã bị bỏ');

/* Lần dựng ĐẦU chưa có WAV nào: ước lượng trước TTS phải đủ để giữ bước tốn phí. */
const first = wordGate({ duration: 30, wordBudget: wb, durationEstimate: { want: 30, units: 199, speech: 43.3, mechanical: 2.2, film: 45.5 } });
assert.ok(first, 'ước lượng 45,5s cho đơn hàng ~30s mà vẫn cho chạy TTS là đốt tiền trước khi hỏi');
assert.match(first, /BỚT ~75 ĐƠN VỊ LỜI/);
assert.match(first, /ask_user/);
assert.match(first, /ĐÃ phát câu hỏi ba lựa chọn/, 'chuỗi chặn phải nói là hệ thống ĐÃ hỏi — nếu không model sẽ gọi ask_user lặp');
assert.match(first, /nâng thời lượng lên ~4\d+(\.\d)?s/, 'nhãn "nâng thời lượng" phải là giây VIDEO (đã cộng cơ học), không phải giây lời');
assert.match(first, /chạy MỘT lần và không được lặp/, 'phải nói rõ vòng lặp đã bị khoá');
assert.ok(!/CẮT BỚT \d+ CÂU/.test(first), 'project v4 mà bảo cắt "CÂU" là lệnh sai đơn vị');

const near = wordGate({ duration: 30, wordBudget: wb, durationEstimate: { want: 30, units: 199, speech: 32, mechanical: 2, film: 34 } });
assert.equal(near, null, '+13 % thì cổng im — 50 % là ngưỡng chủ trương 18/10, đừng chặn bừa');
/* Ngăn cách là 1,5× đơn hàng chứ không phải 1,15×: 44,9 s cho đơn 30 s (+49,7 %) phải đi thẳng. */
assert.equal(wordGate({ duration: 30, wordBudget: wb, durationEstimate: { want: 30, units: 199, speech: 43.3, mechanical: 1.6, film: 44.9 } }), null,
  'sát trần mà còn TRONG dải 50 % thì không hỏi, không cắt — đây đúng là ca 163301 bị kẹt 5 lượt');
assert.equal(wordGate({ duration: 30, wordBudget: wb }), null, 'không có bằng chứng nào (đo lẫn ước) thì không chặn');
assert.equal(wordGate({}), null);
ok('wordGate: nhảy theo dải 50 % trên giây video, im từ +49,7 % trở xuống, giữ nguyên chuỗi kiểu cũ');

/* ---------------- 3b. cổng SHIP phải dùng ĐÚNG MỘT dải 50 % cho phần THỪA ----------------
   Authoring tha tới +50 % mà cổng xuất vẫn chặn ở +15 % thì người dùng nhận tường SAU khi đã chờ hàng
   phút dựng hình — đúng cái loại "hai ngưỡng trên cùng một bản lời" đã đốt 5 lượt narrative. Phía THIẾU
   lời giữ 15 % và miễn nhiễm force (owner chốt 17/10). */
const ship = { validation: { ok: true, motionAudit: { ok: true }, lawLeft: 0 }, planningVersion: 4 };
assert.equal(renderBlock({ ...ship, duration: 30, durationDrift: { want: 30, got: 39, pct: .3 } }), null,
  '+30 % (39s/30s) phải xuất được — giữ 15 % ở cổng ship là để hai ngưỡng cùng quyết trên một bản lời');
const far = renderBlock({ ...ship, duration: 30, durationDrift: { want: 30, got: 48, pct: .6 } });
assert.equal(far?.code, 'drift', '+60 % vẫn phải có quyết định của người dùng trước khi xuất');
assert.match(far.msg, /ngoài ngưỡng 50%/);
assert.match(far.msg, /chấp nhận video dài hơn/);
assert.equal(renderBlock({ ...ship, duration: 30, durationDrift: { want: 30, got: 48, pct: .6 } }, { force: true }), null,
  'phía THỪA là lựa chọn, mà force trong tool schema đã mang nghĩa "NGƯỜI DÙNG đã nói rõ chấp nhận"');
/* Lời tha `accept` phải SỐNG QUA bước đếm lại của stageTimeline: cùng một kịch bản, `wordBudget.got`
   đổi 129 → 138 ngay khi có WAV thật (đo 17/10), nên key đơn vị một mình sẽ chặn đúng cái video mà
   người dùng vừa bấm chấp nhận. */
assert.equal(renderBlock({ ...ship, duration: 30, wordBudget: { got: 138 }, durationWaiver: { units: 129, film: 48 },
  durationDrift: { want: 30, got: 48, pct: .6 } }), null, 'video đúng mức đã tha (film 48s) thì cổng cuối phải im');
assert.equal(renderBlock({ ...ship, duration: 30, wordBudget: { got: 138 }, durationWaiver: { units: 129, film: 34 },
  durationDrift: { want: 30, got: 48, pct: .6 } })?.code, 'drift', 'video dài HƠN mức đã tha thì lời tha không được nhân danh người dùng');
assert.equal(renderBlock({ ...ship, duration: 30, durationDrift: { want: 30, got: 27, pct: -.1 } }), null, '−10 % còn trong dung sai cũ');
for (const f of [false, true]) assert.equal(renderBlock({ ...ship, duration: 30, durationDrift: { want: 30, got: 21, pct: -.3 } }, { force: f })?.code, 'drift',
  'video ngắn hơn đơn hàng là lỗi thật — force không mua được');
ok('renderBlock: dải THỪA = 50 % cùng nguồn với authoring (lời tha sống qua bước đếm lại), dải THIẾU vẫn 15 % và miễn nhiễm force');

/* ---------------- 4. đổi thời lượng SAU khi đã có kịch bản phải đi được ---------------- */
const meta = { duration: 30, awaiting: null, wordBudget: null, script: {} };
const agent = {
  meta: () => meta, saveMeta: (id, patch) => Object.assign(meta, patch), dir: () => '.', cancelled: () => false,
  stage: () => {}, chatSay: () => {}, addCost: () => {},
  stageStoryboard: async () => ({ scenes: [{ lines: [{ text: 'a', say: 'a' }] }], bpm: 90, creative: {} }),
};
const tools = buildTools(agent, 'x', { counts: {}, actions: [], getSteps: () => 1, maxSteps: 8 });
assert.ok(tools.write_storyboard, 'write_storyboard biến mất khỏi danh sách tool');
assert.ok(JSON.stringify(tools.write_storyboard.inputSchema).includes('duration'),
  'schema write_storyboard phải nhận duration: build_video bị chặn khi đã có storyboard nên đây là đường duy nhất');
await tools.write_storyboard.execute({ duration: 45 }, {});
assert.equal(meta.duration, 45, 'args.duration phải ghi thành ngân sách thật');
assert.equal(meta.durationFrom, 'chat', 'phải nói rõ số giây đến từ lời người dùng');
await tools.write_storyboard.execute({ duration: 900 }, {});
assert.equal(meta.duration, 120, '900s phải bị chặn ở trần 120s của harness');
await tools.write_storyboard.execute({}, {});
assert.equal(meta.duration, 120, 'không truyền duration thì giữ nguyên, không tự ý đổi');
ok('write_storyboard(duration): đổi ngân sách sau khi đã có kịch bản, clamp một nguồn');

/* ---------------- 4b. dòng chú thích sau write_storyboard phải CHỈ MỘT đường ----------------
   Model đọc đúng chuỗi này để quyết bước kế tiếp. Bản cũ in "ước 28,04s lời / ngân sách 27,0s lời"
   ⇒ model dịch ra "hệ thống vẫn báo phần lời vượt ngân sách ~1,1 giây, chưa tạo được kịch bản mới,
   nên chưa thể tiếp tục dựng giọng đọc và hình ảnh" rồi DỪNG hỏi người dùng (đo 18/10, 163301).
   Trong dải 50 % thì chữ phải là "đi tiếp"; ngoài dải mới được nói là vấn đề thật. */
meta.duration = 30; meta.wordBudget = { ...wb };
/* Stub riêng: nhóm 4 đã bấm đủ 3 lượt write_storyboard để trần lặp của harness cất tiếng. */
const tools4 = buildTools({
  meta: () => meta, saveMeta: (id, patch) => Object.assign(meta, patch), dir: () => '.', cancelled: () => false,
  stage: () => {}, chatSay: () => {}, addCost: () => {},
  stageStoryboard: async () => ({ scenes: [{ lines: [{ text: 'a', say: 'a' }] }], bpm: 90, creative: {} }),
}, 'x', { counts: {}, actions: [], getSteps: () => 1, maxSteps: 8 });
const inNote = await tools4.write_storyboard.execute({}, {});
assert.match(inNote, /TRONG ngưỡng 50%/, 'trong dải phải nói thẳng là đi tiếp');
assert.match(inNote, /không hỏi lại và không cắt thêm/);
assert.match(inNote, /việc kế tiếp là make_voice/, 'phải trỏ đúng bước kế tiếp, không để model tự đoán');
assert.ok(!/VƯỢT|QUÁ DÀY/.test(inNote), 'trong dải mà còn in chữ VƯỢT/QUÁ DÀY là model lại đi hỏi người dùng');
meta.durationEstimate = { want: 30, units: wb.got, speech: 43.3, mechanical: 2.2, film: 45.5 };
const outNote = await tools4.write_storyboard.execute({}, {});
assert.match(outNote, /vượt ngưỡng 50%/, 'ngoài dải thì nói rõ vì sao chưa đọc giọng');
assert.match(outNote, /bớt ~75 đơn vị/);
ok('boardNote: trong dải = "make_voice tiếp đi", ngoài dải = "cắt trước đã" — không có chỗ nửa nạc');

/* ---------------- 5. UI: thời lượng ĐẶT HÀNG là xấp xỉ, số ĐO mới tuyệt đối ---------------- */
const u = read('ui.jsx'), c = read('Chat.jsx'), p = read('Panel.jsx');
assert.match(u, /export const approxSec/, 'ui.jsx thiếu approxSec — một nguồn cho nhãn xấp xỉ');
assert.match(c, /approxSec\(v\)/, 'chip chọn thời lượng phải hiện "~30s", không phải "30s"');
assert.match(c, /~\$\{durVal\} giây/, 'nút tóm tắt cấu hình phải nói "~30 giây"');
assert.match(c, /yêu cầu \{approxSec\(d\.want\)\}/, 'chip "yêu cầu" phải mang dấu xấp xỉ');
assert.match(p, /approxSec\(dur\.want\)/, 'panel cũng vậy');
assert.ok(!/<option key=\{v\} value=\{v\}>\{v\}s<\/option>/.test(c), 'select thời lượng còn in số trần "{v}s"');
assert.match(c, /fmtSec\(d\.got\)/, 'số ĐO trên tệp vẫn phải là số tuyệt đối — chỉ nhãn yêu cầu mới xấp xỉ');
ok('UI: mọi chỗ thuộc về yêu cầu mang "~", chỗ thuộc về phép đo giữ số tuyệt đối');

/* --------- 6. rail không chỉ CHẶN: nó phải PHÁT câu hỏi BẤM ĐƯỢC, không đợi model gọi ask_user ---------
   Hai build tay 44,9s → 33,4s là giá của kiểu "hệ thống nói một câu, mong người dùng gõ tiếp".
   Model cũng từng phớt lờ chỉ dẫn bằng lời trong kết quả tool (bài học styleAnnounce 182836). */
const dir6 = fs.mkdtempSync(path.join(os.tmpdir(), 'duration-ask-'));
try {
  const ag = new Agent({ ...loadConfig(), projectsDir: dir6 });
  const mk = name => {
    const id = ag.create(name, { duration: 30, language: 'vi' });
    fs.writeFileSync(path.join(ag.dir(id), 'storyboard.json'), JSON.stringify(sb));
    /* 3s cơ học = lead/tail/gap đã đo của project này. Có nó thì bản 199 đơn vị ra 46,3s video, tức
       +54 % — RÕ RÀNG ngoài dải 50 % nên cổng được phép nổ. Thiếu nó thì 43,3s chỉ là +44 % và cổng
       đương nhiên im (đó là chủ trương 18/10, không phải bug — có project riêng bên dưới khoá nó). */
    ag.saveMeta(id, { wordBudget: wb, durationEstimate: { want: 30, units: wb.got, speech: +wb.estimatedSpeechSeconds, mechanical: 3, film: +(+wb.estimatedSpeechSeconds + 3).toFixed(1) } });
    return id;
  };
  const id = mk('30s thừa lời');
  assert.match(String(PRE.make_voice(ag, id)), /BỚT ~75 ĐƠN VỊ LỜI/, 'rail vẫn phải trả đúng chuỗi chặn cho model');
  const aw = ag.meta(id).awaiting;
  assert.equal(aw?.reason, 'duration', 'chuỗi chặn phải đi kèm câu hỏi có awaiting — UI chỉ bấm được khi có qid');
  assert.deepEqual(aw.options.map(o => o.id), ['cut', 'extend', 'accept']);
  assert.ok(aw.options.every(o => o.apply === 'duration'), 'phương án phải đánh dấu apply:"duration" để state.mjs gửi `choice` thay vì `engines`');
  assert.ok(aw.options.every(o => o.label && o.sub), 'mỗi phương án phải tự đủ số trên nhãn, người dùng không phải đọc log');
  assert.equal(ag.meta(id).askRounds || 0, 0, 'câu hỏi thời lượng KHÔNG được tính vào trần 2 vòng hỏi brief');
  assert.match(ag.meta(id).chat.at(-1).text, /hệ thống không đọc giọng/, 'phương án phải tới người dùng bằng chữ, không chỉ trong meta');
  assert.equal(ag.meta(id).status, 'awaiting_input', 'trạng thái chờ để orchestrator dừng trước bước tốn xu');
  const bubbles = ag.meta(id).chat.length;
  assert.match(String(PRE.write_code(ag, id)), /BỚT ~75 ĐƠN VỊ LỜI/, 'write_code cùng chung một cổng');
  assert.equal(ag.meta(id).chat.length, bubbles, 'một bước gọi hai tool chỉ được hỏi MỘT lần');
  ok('rail + durationAsk: chặn là hỏi, ba phương án bấm được, một lần hỏi cho một bước');

  /* 6b. TRONG dải 50 % thì rail phải IM: không chuỗi chặn, không câu hỏi, không status chờ.
     Đây là nguyên văn chủ trương 18/10 — "không hỏi và tạo lại nữa trực tiếp vào bước tiếp theo".
     Số của ca thật 163301: 129 đơn vị ≈ 28,04s lời cho đơn hàng 30s (+9 %), bị giữ 5 lượt narrative. */
  const idBand = ag.create('trong dải 50%', { duration: 30, language: 'vi' });
  fs.writeFileSync(path.join(ag.dir(idBand), 'storyboard.json'), JSON.stringify(sb));
  ag.saveMeta(idBand, { wordBudget: wb, durationEstimate: { want: 30, units: wb.got, speech: 43.3, mechanical: .7, film: 44 } });
  assert.equal(PRE.make_voice(ag, idBand), null, '+46,7 % mà còn chặn bước tốn phí là giữ lại cái vòng lặp đã bị bỏ');
  assert.equal(ag.meta(idBand).awaiting || null, null, 'trong dải thì không được sinh câu hỏi thời lượng');
  assert.equal(ag.meta(idBand).durationAsk || null, null, 'không hỏi thì cũng không được ghi dấu đã hỏi');
  ok('rail trong dải: make_voice đi thẳng, không awaiting, không durationAsk');

  /* --------- 7. ba nút phải đổi SỐ THẬT, không chỉ đổi không khí --------- */
  const afterCut = ag.durationChoice(id, 'cut');
  assert.equal(afterCut.choice, 'cut');
  assert.ok(String(PRE.make_voice(ag, id)).includes('BỚT'), 'chọn "cắt" mà mở cổng là dựng luôn bản lời thừa');
  assert.equal(ag.meta(id).durationWaiver || null, null, 'cut không được để lại lời tha nào');

  const idA = mk('accept');
  PRE.make_voice(ag, idA);
  ag.durationChoice(idA, 'accept');
  assert.equal(ag.meta(idA).durationWaiver.units, wb.got, 'lời tha phải gắn với đúng số đơn vị người dùng đã thấy');
  assert.equal(wordGate(ag.meta(idA)), null, 'người dùng chấp nhận rồi mà cổng còn chặn = vòng lặp không lối ra');
  assert.equal(PRE.make_voice(ag, idA), null, 'rail phải mở cho bước tốn phí sau khi đã bấm "giữ nguyên"');
  ag.saveMeta(idA, { wordBudget: { ...wb, got: wb.got + 1 } });
  assert.ok(wordGate(ag.meta(idA)), 'bản lời KHÁC phải bị hỏi lại — lời tha không được nhân danh người dùng cho nội dung họ chưa thấy');

  /* 'extend' mà chỉ đổi duration, để wordBudget cũ, thì cổng vẫn so với trần của ~30s và chặn mãi một
     kịch bản đã vừa ngân sách mới. Đây là bug thật của bản đầu, test này giữ nó không quay lại. */
  const idE = mk('extend');
  PRE.make_voice(ag, idE);
  const film = ag.meta(idE).durationAsk.film;
  const ext = ag.durationChoice(idE, 'extend');
  assert.ok(ext.duration > 30 && ext.duration <= 120, `duration thật phải thành ~${film}s, nhận ${ext.duration}`);
  assert.equal(ag.meta(idE).durationFrom, 'choice');
  assert.equal(ag.meta(idE).wordBudget.want, wordBudgetOf({ duration: ext.duration, storyboard: sb, language: 'vi' }).want,
    'ngân sách lời phải được ĐẾM LẠI theo seconds mới');
  assert.equal(ag.meta(idE).durationWaiver || null, null, 'extend mở cổng bằng số học, không bằng lời tha');
  assert.equal(wordGate(ag.meta(idE)), null, 'kịch bản vừa ngân sách mới thì TTS phải được đi');
  assert.equal(PRE.make_voice(ag, idE), null);
  const idQ = ag.create('vừa ngân sách', { duration: 30, language: 'vi' });
  fs.writeFileSync(path.join(ag.dir(idQ), 'storyboard.json'), JSON.stringify(sb));
  ag.saveMeta(idQ, { wordBudget: fit });
  assert.equal(PRE.make_voice(ag, idQ), null, 'kịch bản vào ngân sách thì rail phải im, không hỏi gì cả');
  assert.equal(ag.meta(idQ).awaiting || null, null, 'không có cổng nổ thì không được có câu hỏi thời lượng');
  ok(`durationChoice: cut giữ cổng, accept tha đúng bản lời ${wb.got} đơn vị, extend đổi ~${ext.duration}s và đếm lại ngân sách`);
  /* --------- 9. "CẮT" KHÔNG ĐƯỢC TỰ HOÁ THÀNH "THIẾU LỜI" ---------
     Đúng bản ghi người dùng nộp: 199/124 → bấm "Cắt lời còn ~30s" → model trả 116/118 → hàng rào
     thiếu-lời CHẶN và in nguyên văn án ra chat. Không nới sàn (quyết định owner 17/10 giữ nguyên);
     thay vào đó lượt cắt giờ được PHÉP bỏ trọn utterance, và harness chuộc lại đoạn ngắn nhất khi
     cái bỏ đó làm rơi sàn — bằng số học, không thêm một lượt model nào. */
  const sizes = [40, 40, 40, 40, 39];                       // 199 đơn vị
  const band = normalizeNarrative({ voiceFraction: .9, audience: 'a', viewerQuestion: 'q', takeaway: 't',
    utterances: sizes.map((k, i) => ({ id: `u${i + 1}`, text: words(k), beatIds: ['b1'] })),
    beats: [{ id: 'b1', claim: 'c', evidence: 'e', contribution: 'x', utteranceIds: sizes.map((_, i) => `u${i + 1}`) }],
    ending: { form: 'kết', reason: 'vì brief' } });
  const b30 = narrativeBudget(band, { duration: 30, language: 'vi' });
  assert.equal(b30.textBudget, 124); assert.equal(b30.minUnits, 118); assert.equal(b30.maxUnits, 131,
    'chính là bộ số trong bản ghi: 116/118 là RƠI SÀN, không phải biên độ cho phép');
  const cutEdit = { utterances: [{ id: 'u1', text: words(40) }, { id: 'u2', text: words(40) }, { id: 'u3', text: words(36) }] };
  const edited = applyNarrativeBudgetEdit(band, cutEdit, b30);
  assert.equal(edited.utterances.length, 3, 'lượt cắt ĐƯỢC bỏ trọn utterance khi bản gốc vượt trần');
  assert.equal(spokenUnits(edited.utterances.map(u => u.text).join(' ')), 116);
  assert.deepEqual(edited.beats[0].utteranceIds, ['u1', 'u2', 'u3'], 'beat không được tham chiếu utterance đã bỏ');
  assert.equal(reviewNarrative(edited, { duration: 30, language: 'vi' }).blocking, true,
    'sàn vẫn chặn như cũ — cái sửa nằm ở bước chuộc, không phải nới luật');
  const back = restoreDroppedToFloor(edited, band, b30);
  assert.deepEqual(back.restored, ['u5'], 'chuộc đoạn NGẮN nhất trong số bị bỏ (39), không phải 40');
  assert.equal(back.units, 155);
  assert.deepEqual(back.narrative.utterances.map(u => u.id), ['u1', 'u2', 'u3', 'u5'], 'thứ tự bản gốc được giữ');
  assert.equal(back.narrative.utterances.find(u => u.id === 'u5').text, words(39),
    'chữ chuộc lại là NGUYÊN VĂN đã có — hệ thống không được bịa thêm để đủ sàn');
  assert.equal(reviewNarrative(back.narrative, { duration: 30, language: 'vi' }).blocking, false,
    'sau lượt chuộc không còn tường: vượt trần chỉ là ghi chú info + ba nút, dưới sàn mới là chặn');
  const inBand = applyNarrativeBudgetEdit(band, { utterances: [{ id: 'u1', text: words(40) }, { id: 'u2', text: words(40) }, { id: 'u3', text: words(44) }] }, b30);
  assert.equal(restoreDroppedToFloor(inBand, band, b30), null, 'đã vào dải thì để nguyên, không chuộc thừa');
  assert.throws(() => applyNarrativeBudgetEdit(inBand, { utterances: [{ id: 'u1', text: words(40) }] }, b30), /chỉ được trả/,
    'bản ĐÃ vào dải mà bỏ đoạn là phá nội dung, không phải cắt — hợp đồng cũ còn nguyên');
  const id9 = ag.create('cắt rồi rơi sàn', { duration: 30, language: 'vi' });
  /* Lượt cắt chỉ chạy khi bản lời NGOÀI dải 50 %: 199 đơn vị = 43,26s lời + 2,2s lưới ĐÃ ĐO = 45,5s
     video cho đơn 30s (+52 %). Số này lấy từ chính incident 163301, chỉ khác là project đó chưa từng đo
     lưới nên hệ rơi vào nhánh dưới (một lượt, không hỏi — xem idBand ngay bên dưới). */
  ag.saveMeta(id9, { speechRate: { lines: 12, speechBased: true, gridSeconds: 2.2, spokenUnitsPerSec: 4.6 } });
  let calls9 = 0;
  ag._llm = async () => { calls9++; return calls9 === 1 ? { text: JSON.stringify(band) } : { text: JSON.stringify(cutEdit) }; };
  const out9 = await ag.stageNarrative(id9);
  assert.equal(calls9, 2, 'một lượt viết + MỘT lượt cắt, không có lượt thứ ba để xoay vòng');
  assert.equal(spokenUnits(out9.utterances.map(u => u.text).join(' ')), 155, 'harness chuộc ngay trong stageNarrative, trước khi ai kịp báo tường');
  assert.equal(ag.meta(id9).storyReview.blocking, false, 'không còn "Cần duyệt script… dưới 25.50s tối thiểu" cho người dùng');
  assert.ok(ag.meta(id9).chat.some(m => /đặt lại 1 đoạn NGẮN nhất/.test(m.text)), 'người dùng thấy chữ được chuộc lại, không phải một án ngữ im lặng');

  /* 9b. TRONG dải: một lượt viết duy nhất, không cắt, không hỏi. Đây là câu trả lời trực tiếp cho
     "khi ngân sách thời lượng không vượt 50% thì không hỏi và tạo lại nữa, trực tiếp vào bước tiếp
     theo" — đo trên chính bản 199 đơn vị của incident (43,3s lời cho đơn 30s = +44 %). */
  const idBand2 = ag.create('trong dải, một lượt', { duration: 30, language: 'vi' });
  let callsB = 0;
  ag._llm = async () => { callsB++; return { text: JSON.stringify(band) }; };
  const outB = await ag.stageNarrative(idBand2);
  assert.equal(callsB, 1, 'còn trong dải 50 % thì KHÔNG được mở lượt biên tập cắt chữ');
  assert.equal(spokenUnits(outB.utterances.map(u => u.text).join(' ')), 199, 'giữ nguyên bản lời, không cắt bớt');
  assert.equal(ag.meta(idBand2).storyReview.blocking, false);
  assert.equal((ag.meta(idBand2).storyReview.issues || []).filter(p => /^speech_over_budget$/.test(p.code)).length, 0,
    'trong dải thì không được ghi nổi một issue vượt ngân sách');
  assert.ok(!ag.meta(idBand2).chat.some(m => /Chọn một trong ba/.test(m.text)), 'trong dải thì không phát câu hỏi ba lựa chọn');
  ok('lượt cắt rơi sàn: chuộc lại utterance ngắn nhất đã bỏ (116 → 155 ≥ 118), không bịa chữ, không thêm lượt model, sàn không bị nới');
} finally { fs.rmSync(dir6, { recursive: true, force: true }); }

/* --------- 8. UI nối đường có cấu trúc cho câu hỏi thời lượng --------- */
const st = read('state.mjs');
assert.match(st, /apply === 'duration'/, 'state.mjs phải nhận diện phương án thời lượng bằng dấu apply, không bằng đoán id');
assert.match(st, /\{ choice: dur\.id \}/, 'phương án thời lượng phải gửi `choice` để harness ghi số thật');
assert.match(st, /engines: ids/, 'còn phương án kỹ thuật dựng vẫn đi đường engines');
ok('state.mjs: một câu hỏi, hai đường cấu trúc (engines | choice), chọn theo apply');

/* ---------------- 10. bù thời lượng bằng TỐC ĐỘ ĐỌC: đúng một lần, đúng tầm ----------------
   18/10. Đây là lever duy nhất sửa được GIÂY mà không cắt chữ và không tốn tiền (ffmpeg trên WAV đã
   có, TTS không được gọi lại). Nhưng chỉ được vặn khi số giây còn trong tầm (±18%) và chỉ MỘT lần cho
   một bản lời — vặn lần hai là phá âm thanh mà không hội tụ. Phần ffmpeg thật có test riêng ở
   selftest-phase-b; nhóm này đo QUYẾT ĐỊNH + TRÌNH TỰ bằng stub. */
const tempoCall = Agent.prototype.applySpeechTempo;
const fake = (drift, speech, units) => {
  const meta = { duration: drift.want, awaiting: null, chat: [], durationDrift: drift, pacing: { speech }, wordBudget: { got: units } };
  const calls = { voice: 0, analyze: 0, timeline: 0 };
  const a = { meta: () => meta, saveMeta: (id, patch) => Object.assign(meta, patch), dir: () => '.', log: () => {}, chatSay: () => {},
    stageVoice: async () => { calls.voice++; }, stageAnalyze: async () => { calls.analyze++; },
    stageTimeline: () => { calls.timeline++; meta.durationDrift = { ...drift, got: drift.want, pct: 0 }; } };
  return { a, calls, meta };
};
const over5 = fake({ want: 30, got: 31.5, pct: .05 }, 29, 129);
const r5 = await tempoCall.call(over5.a, 'x');
assert.ok(r5 && !r5.skipped, 'lệch 5 % phải được bù');
assert.ok(Math.abs(over5.meta.speechTempo.factor - 1.055) < .01, 'hệ số phải tính trên GIÂY LỜI, không trên giây video: ' + JSON.stringify(over5.meta.speechTempo));
assert.deepEqual([over5.calls.voice, over5.calls.analyze, over5.calls.timeline], [1, 1, 1], 'bù = dựng lại giọng + timeline đúng một vòng');
assert.equal(await tempoCall.call(over5.a, 'x'), null, 'ĐÚNG MỘT lần cho một bản lời — vặn lần hai là phá audio mà không hội tụ');
const under5 = fake({ want: 30, got: 28.5, pct: -.05 }, 27, 129);
await tempoCall.call(under5.a, 'x');
assert.ok(under5.meta.speechTempo.factor < 1, 'video NGẮN hơn đơn hàng thì đọc CHẬM lại, không phải cắt gì cả');
const tiny = fake({ want: 30, got: 30.3, pct: .01 }, 28, 129);
assert.equal(await tempoCall.call(tiny.a, 'x'), null, '1 % là dao động của chính máy, không phải thứ để vặn giọng');
assert.deepEqual([tiny.calls.voice, tiny.calls.timeline], [0, 0], 'không bù thì không được dựng lại bất cứ gì');
const big = fake({ want: 30, got: 35.1, pct: .17 }, 32.6, 131);
const rb = await tempoCall.call(big.a, 'x');
assert.equal(rb.skipped, 'too-big', `+17 % vượt trần bù ±${Math.round(TEMPO_MAX_FACTOR * 100)} % → để chuyện số chữ xử, không được biến giọng thành máy bắn tia`);
assert.equal(big.calls.voice, 0, 'bất khả thi thì không được tốn một vòng TTS nào');
assert.equal(big.meta.speechTempo.appliedFor, 131, 'phải ghi dấu đã xét để build sau không lặp lại cùng một quyết định');
assert.equal(await tempoCall.call(big.a, 'x'), null, 'đã xét rồi thì im lặng');
ok('tempo: bù một lần đúng tầm (±18 %), tính trên giây lời, im khi lệch nhỏ hoặc quá tầm');

console.log(`\n${n} nhóm assert đạt — hợp đồng thời lượng`);
