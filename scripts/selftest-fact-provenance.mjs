#!/usr/bin/env node
/* Máy SO trích dẫn dữ kiện: một artifact định dạng của model từng chặn cứng cả build.
   Build thật 20261017-162131 (30s, toán học đằng sau AI tạo ảnh): f1 trích đúng câu mở đầu của brief
   nhưng chép kèm NHÃN MỤC của prompt — lượt 1 "30s, ngôn ngữ vi.\n\nBRIEF: Video khoảng 30 giây…",
   lượt sửa "BRIEF: Video khoảng 30 giây…". `includes` fail vì cái nhãn, nên hàng rào high hai lần và
   người dùng nhận "Cần duyệt script… Video chưa hoàn thành" — model không tự thoát được vì lượt nào
   nó cũng chép lại đúng cái nhãn đó. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeNarrative, reviewNarrative, quoteCandidates } from '../src/narrative.mjs';
import { bindFactSources } from '../src/research.mjs';

let n = 0; const ok = m => { console.log('✔ ' + m); n++; };

const BRIEF = 'Video khoảng 30 giây về toán học đằng sau AI tạo ảnh, giải thích trực quan xác suất, phân phối và khuếch tán ngược qua hành trình nhiễu hạt biến thành hình dạng rồi thành vật thể; dành cho khán giả TikTok.';
/* narration "sparse" để hàng rào ngân sách lời KHÔNG xen vào: biến duy nhất đang đo ở đây là máy so trích dẫn. */
const nOf = (facts, extra = {}) => normalizeNarrative({ audience: 'khán giả TikTok', viewerQuestion: 'vì sao nhiễu hoá ra ảnh?',
  takeaway: 'toán học, không phải phép màu', narration: 'sparse', voiceFraction: .5,
  utterances: [{ id: 'u1', text: 'Hàng triệu chấm nhiễu được gỡ từng bước cho tới khi thành một bức ảnh.' }],
  beats: [{ id: 'b1', claim: 'Nhiễu thành ảnh', evidence: 'gỡ từng bước', contribution: 'đổi cách nhìn', relation: '', utteranceIds: ['u1'], factIds: ['f1'] }],
  ending: { form: 'kết', reason: 'vì brief' }, facts, ...extra });
const review = (facts, ctx = {}) => reviewNarrative(nOf(facts), { brief: BRIEF, duration: 30, language: 'vi', ...ctx });
const fact = (id, kind, sourceQuote) => ({ id, kind, text: 'ý ' + id, sourceQuote });
const providedIssues = r => r.issues.filter(p => /Dữ kiện/.test(p.problem));

/* ---------------- 1. nguyên văn hai lượt của build thật, trên disk ---------------- */
const round1 = '30s, ngôn ngữ vi.\n\nBRIEF: Video khoảng 30 giây về toán học đằng sau AI tạo ảnh';
const round2 = 'BRIEF: Video khoảng 30 giây về toán học đằng sau AI tạo ảnh, giải thích trực quan xác suất';
assert.ok(round1.length && round2.length);
assert.equal(review([fact('f1', 'provided', round2)]).blocking, false, 'trích có nhãn "BRIEF: " vẫn phải được công nhận — phần lời nằm nguyên văn trong brief');
assert.equal(review([fact('f1', 'provided', round1)]).blocking, false, 'trích lẫn dòng scaffold của prompt cũng vậy');
const hook = 'Hook: “Làm thế nào AI biến hàng triệu chấm nhiễu thành một bức ảnh?”';
const cands = quoteCandidates(hook);
assert.ok(cands.includes(hook), 'phải còn phương án nguyên văn — kiểu khớp cũ không được mất');
assert.ok(cands.includes('Làm thế nào AI biến hàng triệu chấm nhiễu thành một bức ảnh?'),
  'cởi nhãn "Hook:" và bỏ ngoặc kép bao ngoài, vì model bọc “…” trong khi hội thoại thì không');
assert.equal(cands.length, 4, 'bốn biến thể là bốn cơ hội khớp, không hơn');
assert.ok(cands.every(b => b.length >= 12), 'không được sinh ra mảnh vụn quá ngắn');
assert.deepEqual(quoteCandidates('ngắn'), [], 'chuỗi dưới 12 ký tự không được đứng làm trích dẫn — nếu không thì mọi chuỗi lẻ cũng "có nguồn"');
ok('quoteCandidates: nguyên văn + từng dòng + đã cởi nhãn; chuỗi quá ngắn bị loại');

/* ---------------- 2. NỘP THẬT vẫn bị chặn: đây là máy so, không phải giấy thông hành ------------- */
assert.equal(review([fact('f1', 'provided', 'BRIEF: Video 30 giây về một model 70 tỷ tham số chạy trên hai GPU')]).blocking, true,
  'dữ kiện bịa mà dán nhãn "BRIEF:" vào thì vẫn phải bị chặn');
assert.equal(providedIssues(review([fact('f1', 'provided', 'BRIEF: Video 30 giây về một model 70 tỷ tham số')]))[0].severity, 'high',
  'nới máy so không được hạ mức của án');
assert.equal(review([fact('f1', 'provided', '')]).blocking, true, 'không có trích dẫn nào cả thì vẫn chặn');
assert.equal(review([fact('f1', 'general_knowledge', '')]).blocking, false, 'model tự khai general_knowledge thì không đòi trích dẫn');
ok('grounding không bị nới: trích dẫn bịa, rỗng, hay ngoài brief vẫn high/chặn');

/* ---------------- 3. nguồn research và hội thoại còn khớp như cũ ---------------- */
const research = { facts: [{ sourceId: 'r1', url: 'https://x', sourceQuote: 'Khuếch tán ngược loại nhiễu từng bước theo một chuỗi Markov.' }] };
assert.equal(review([fact('f1', 'provided', 'NGUỒN RESEARCH: Khuếch tán ngược loại nhiễu từng bước theo một chuỗi Markov.')], { researchFacts: research.facts }).blocking, false,
  'khớp với nguồn research kể cả khi model chép thêm nhãn');
const dlg = 'AGENT: Làm thế nào AI biến hàng triệu chấm nhiễu thành một bức ảnh?';
assert.equal(review([fact('f1', 'provided', 'Hook: “Làm thế nào AI biến hàng triệu chấm nhiễu thành một bức ảnh?”')], { dialogue: dlg }).blocking, false,
  'hội thoại vẫn là nguồn hợp lệ');
ok('nguồn research + hội thoại vẫn là nơi trích dẫn hợp lệ, có hay không có nhãn');

/* ---------------- 3b. Khoảng trắng cạnh dấu câu CJK/Latin (build thật 20261213-232325 f2) --------- */
const jpResearch = {
  facts: [{
    sourceId: 'exa-9a92f27a2a',
    url: 'https://tenro-in.com/mediagp/98523/',
    sourceQuote: '数字の色は基本的には白色。しかし、これは当初の数字。 少なくなるにつれて黄色から赤へと変わっていく。',
  }],
};
const jpQuote = '数字の色は基本的には白色。しかし、これは当初の数字。少なくなるにつれて黄色から赤へと変わっていく。';
const boundJp = bindFactSources(nOf([fact('f1', 'provided', jpQuote)]), jpResearch);
assert.equal(boundJp.facts[0].sourceId, 'exa-9a92f27a2a', 'bindFactSources phải khớp trích dẫn CJK khác khoảng trắng sau dấu 。');
assert.equal(boundJp.facts[0].sourceUrl, 'https://tenro-in.com/mediagp/98523/');
assert.equal(review([fact('f1', 'provided', jpQuote)], { researchFacts: jpResearch.facts }).blocking, false,
  'reviewNarrative phải chấp nhận trích dẫn CJK khác khoảng trắng sau dấu 。');
assert.equal(review([fact('f1', 'provided', '数字の色は紫から黒へと変わっていく。完全な虚偽です。')], { researchFacts: jpResearch.facts }).blocking, true,
  'trích dẫn CJK bịa vẫn phải bị chặn');
ok('CJK/punctuation whitespace normalization matches real quote without loosening grounding');

/* ---------------- 4. replay chính project trên đĩa (nếu còn) ---------------- */
const DIR = 'projects/20261017-162131-video-toan-hoc-dang-sau-ai-tao-anh-giai-';
if (fs.existsSync(path.join(DIR, 'narrative.json'))) {
  const m = JSON.parse(fs.readFileSync(path.join(DIR, 'meta.json'), 'utf8'));
  const stored = JSON.parse(fs.readFileSync(path.join(DIR, 'narrative.json'), 'utf8'));
  const r = reviewNarrative(stored, { brief: m.brief, dialogue: (m.chat || []).map(c => c.text).join('\n'),
    duration: m.duration, language: m.language, rate: m.speechRate });
  assert.equal(r.blocking, false, 'bản narrative đã lưu của build thật phải tự hết chặn mà không cần viết lại');
  console.log(`  (replay ${DIR}: ${stored.facts.length} dữ kiện, ${providedIssues(r).length} án, blocking ${r.blocking})`);
  ok('replay build thật: bản đang nằm trên đĩa giờ review sạch, không phải xin model viết lại');
} else console.log('  (bỏ replay trên đĩa: project mẫu không còn ở đây)');

console.log(`\n${n} nhóm assert đạt — máy so trích dẫn dữ kiện`);
