#!/usr/bin/env node
import assert from 'node:assert/strict';
import { applyPatches, explainPatchFailure, hasPatchBlock } from '../src/patch.mjs';

const body = Array.from({ length: 12 }, (_, i) => `function s${i + 1}(t) { return ${i + 1}; }`).join('\n') + '\nconst SCENES = [];';

// 1. >8 patches (12 patches across a 90s multi-scene video) + prose before raw JSON
const p12 = JSON.stringify({
  patches: Array.from({ length: 12 }, (_, i) => ({ find: `return ${i + 1};`, replace: `return ${i + 101};` })),
});
const r1 = applyPatches(body, `Tôi đã sửa toàn bộ 12 cảnh:\n${p12}\nXong.`);
assert.ok(r1 && r1.includes('return 101;') && r1.includes('return 112;'), '12 patches with surrounding prose must apply');

// 2. Fenced ```js scene function replacement
const fencedJs = 'Tôi đã sửa lại cảnh 2:\n```js\nfunction s2(t) { return 999; }\n```';
const r2 = applyPatches(body, fencedJs);
assert.ok(r2 && r2.includes('return 999;') && r2.includes('return 1;'), 'fenced ```js scene function must apply');

// 3. Plain ``` fence (no "json" tag) + trailing commas in JSON
const trailingComma = '```\n{"patches":[{"find":"return 3;","replace":"return 333;",},]}\n```';
assert.equal(hasPatchBlock(trailingComma), true);
const r3 = applyPatches(body, trailingComma);
assert.ok(r3 && r3.includes('return 333;'), 'plain fence with trailing comma JSON must apply');

// 4. replaceAll support for repeated patterns
const repeatedBody = 'function s1(t){ctx.shadowBlur=12;}\nfunction s2(t){ctx.shadowBlur=12;}\nconst SCENES=[];';
const r4 = applyPatches(repeatedBody, JSON.stringify({ patches: [{ find: 'ctx.shadowBlur=12;', replace: 'ctx.shadowBlur=0;', replaceAll: true }] }));
assert.equal(r4, 'function s1(t){ctx.shadowBlur=0;}\nfunction s2(t){ctx.shadowBlur=0;}\nconst SCENES=[];');

// 5. Scoped single-scene ```js reply that accidentally includes SCENES or other scenes must still splice ONLY target s2
const fullSceneEcho = '```js\nfunction s1(t) { return 888; }\nfunction s2(t) { return 222; }\nconst SCENES = [{ dur: 99, draw: s2 }];\n```';
const r5 = applyPatches(body, fullSceneEcho, ['s2', 'setup2']);
assert.ok(r5 && r5.includes('return 222;') && r5.includes('return 1;') && !r5.includes('return 888;') && !r5.includes('dur: 99'),
  'scoped applyPatches must splice only s2 even if model echoes SCENES or s1');

// 6. Arrow function binding `const s2 = (t) => ...`, slugged `function s2_paradox_confession(t)`, and unclosed fence
const arrowReply = '```js\nconst s2 = (t) => { return 234; };\n```';
const r6 = applyPatches(body, arrowReply, ['s2', 'setup2']);
assert.ok(r6 && r6.includes('function s2(t) { return 234; }'), 'arrow binding const s2 must normalize to function s2(t)');

const slugReply = '```js\nfunction s2_paradox_confession(t) { return 245; }\n```';
const r7 = applyPatches(body, slugReply, ['s2', 'setup2']);
assert.ok(r7 && r7.includes('function s2(t) { return 245; }'), 'slugged function s2_paradox_confession must map to s2');

const unclosedReply = 'Đây là cảnh 2:\n```js\nfunction s2(t) { return 256; }';
const r8 = applyPatches(body, unclosedReply, ['s2', 'setup2']);
assert.ok(r8 && r8.includes('return 256;'), 'unclosed trailing js fence must still apply complete function');

// 7. explainPatchFailure returns specific diagnostics
assert.match(explainPatchFailure(body, '{"patches":[]}'), /rỗng/);
assert.match(explainPatchFailure(body, '```json\n{"patches":[{"find":"missing"}\n```'), /lỗi cú pháp/);
assert.match(explainPatchFailure(body, '{"patches":[{"find":"khong ton tai","replace":"x"}]}'), /không khớp duy nhất/);
assert.match(explainPatchFailure(body, '```js\nfunction s2(t) { const a = 1;'), /cắt cụt/);

console.log('✔ Tất cả 8 nhóm kiểm tra applyPatches & explainPatchFailure đều đạt.');
