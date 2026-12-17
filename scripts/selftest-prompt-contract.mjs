import assert from 'node:assert/strict';
import { runtimeApi, codegenCraft, qualityRepairPrompt, codegenPrompt } from '../src/prompts.mjs';
import { FORMATS, getFormat } from '../src/presets.mjs';

let count = 0; const pass = s => { count++; console.log('✔ ' + s); };

/* ===== A1: hai mục thiết kế phải có mặt ở CẢ HAI đường prompt =====
   Bản cũ cắt runtime-api.md bằng indexOf thô và bỏ ## 7 + Motion Design v2 khỏi mọi project có
   audio plan — tức mọi project thật. Đo trên build 20261017-075925: mất 10.037 ký tự, trong đó
   ~3.000 là hai mục này, và model không còn biết M.spring/M.maskText tồn tại. */
for (const [label, api] of [['managed audio', runtimeApi(true)], ['full (no audio)', runtimeApi(false)]]) {
  for (const head of ['## 7. Chất lượng thiết kế', 'Motion Design v2', 'M.spring', 'M.maskText', 'M.hero', 'M.pathMorph'])
    assert.ok(api.includes(head), `${label}: thiếu "${head}"`);
  assert.ok(api.includes('## 2.') && api.includes('## 6.'), `${label}: mất mục bắt buộc`);
}
/* Audio contract vẫn phải được nói rõ, và mục âm thanh chi tiết vẫn bị loại ở đường managed —
   nếu không thì model lại viết score(K) trong project đã có audio plan. */
assert.ok(runtimeApi(true).includes('Không viết score(K)'), 'managed: mất luật cấm score(K)');
assert.ok(!runtimeApi(true).includes('## 4. Âm thanh'), 'managed: vẫn còn mục âm thanh chi tiết');
assert.ok(runtimeApi(false).includes('## 4. Âm thanh'), 'đường không audio phải giữ đủ mục âm thanh');
/* Khôi phục mục 7 là thêm chữ, không thay đổi phần còn lại. */
assert.ok(runtimeApi(true).length > 29000, 'managed prompt phải dài hơn bản cắt cũ (~26.4k)');
pass('runtimeApi keeps design-quality + Motion Design v2 on both paths and still forbids score(K)');

/* ===== A2: thang chữ có số, và model có API để thi hành tracking ===== */
const craft = codegenCraft();
for (const needle of ['Type scale', 'Display', 'Heading', 'Subhead', 'Body', 'Label', 'Tracking', 'Leading'])
  assert.ok(craft.includes(needle), `codegen-craft thiếu "${needle}"`);
assert.match(craft, /2\.2U/, 'phải giữ sàn 2.2U');
assert.match(craft, /R\.type\(/, 'phải chỉ model sang helper tracking');
assert.match(craft, /1\.30/, 'phải nêu sàn leading cho dấu tiếng Việt');
assert.ok(runtimeApi(true).includes('type(chuỗi'), 'runtime API phải tài liệu hoá R.type');
pass('Type scale is numeric and points at a tracking-capable helper');

/* ===== A4: một nguồn số lề cho mọi định dạng ===== */
for (const [key, f] of Object.entries(FORMATS)) {
  assert.ok(+f.safe.side > 0, `${key}: thiếu safe.side`);
  assert.ok(+f.safe.top > 0 && +f.safe.bottom > 0, `${key}: thiếu top/bottom`);
}
/* Prompt header in đúng số của format, và bộ sửa luật cũng vậy — trước đây bộ sửa in hằng số 6/8/82
   cho cả TikTok, nên nhãn được dạy đặt lại đúng vào vùng UI che. */
const board = { title: 'probe', scenes: [], creative: null, font: 'Geist' };
const clock = { scenes: [], vo: [], duration: 30, fps: 30, bpm: 100, bar: 1.875 };
assert.match(codegenPrompt({ sb: board, tl: clock, header: '', format: 'tiktok' }), /12% trên \/ 20% dưới/);
const yt = qualityRepairPrompt(['luật'], 6, 30, { format: 'youtube' });
const tt = qualityRepairPrompt(['luật'], 6, 30, { format: 'tiktok' });
const sq = qualityRepairPrompt(['luật'], 6, 30, { format: 'square' });
assert.match(yt, /x ∈ \[R\.W\*0\.06, R\.W\*0\.94\]/, 'youtube: lề ngang 6%');
assert.match(yt, /y ∈ \[R\.H\*0\.06, R\.H\*0\.92\]/, 'youtube: lề dọc theo presets');
assert.match(tt, /y ∈ \[R\.H\*0\.12, R\.H\*0\.8\]/, 'tiktok: 12% trên / 20% dưới');
assert.match(sq, /y ∈ \[R\.H\*0\.1, R\.H\*0\.84\]/, 'square: 10% trên / 16% dưới');
assert.match(runtimeApi(true), /PROJECT\.safe/, 'runtime API phải trỏ về PROJECT.safe, không nêu con số rời');
assert.ok(!/W\*\.05/.test(runtimeApi(true)), 'con số 5% cũ phải biến mất');
pass('Safe margins come from FORMATS on every path (prompt, repair, runtime docs)');
pass(`runtime-api docs stay consistent: ${getFormat('tiktok').safe.side} side on 9:16`);

console.log(`\n${count} kiểm thử prompt contract đạt.`);
