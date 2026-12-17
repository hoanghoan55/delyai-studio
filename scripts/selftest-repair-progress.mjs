import assert from 'node:assert/strict';
import { REPAIR_LIMITS, classifyRepair, repairProgressDecision, repairPromptBytes, uniqueRepairIssues } from '../src/repair-context.mjs';
import { buildGlobalRepairMessages } from '../src/agent.mjs';
const sb={scenes:[{name:'one'},{name:'two'}]},tl={scenes:[{start:0,dur:2},{start:2,dur:2}]},body='function s1(t){} function s2(t){}';
const first=repairProgressDecision({currentErrors:['scene 1 render failed'],body,sb,tl});assert.equal(first.continue,true);assert.deepEqual(first.sceneIndexes,[0]);
const same=repairProgressDecision({previousErrors:['scene 1 render failed'],currentErrors:['scene 1 render failed'],body,sb,tl,callsUsed:1});assert.equal(same.reason,'no_progress');
const improved=repairProgressDecision({previousErrors:['scene 1 render failed','scene 2 render failed'],currentErrors:['scene 2 render failed'],body,sb,tl,callsUsed:1});assert.equal(improved.progress.progress.resolved,1);
assert.equal(repairProgressDecision({currentErrors:['scene 1 error'],body,sb,tl,callsUsed:2}).reason,'call_budget');
assert.equal(uniqueRepairIssues(['same issue',' SAME  ISSUE ']).length,1);
assert.equal(repairPromptBytes([{role:'user',content:'á'}]),Buffer.byteLength(JSON.stringify([{role:'user',content:'á'}]),'utf8'));
assert.deepEqual(REPAIR_LIMITS,{maxCalls:2,maxPromptBytes:262144,maxTokens:16000,maxStreamBytes:65536,callTimeoutMs:150000,retries:0});

const sb6 = { scenes: Array.from({ length: 6 }, (_, i) => ({ name: `scene-${i + 1}`, dur: 5 })) };
const tl6 = { scenes: Array.from({ length: 6 }, (_, i) => ({ start: i * 5, dur: 5 })) };
const header6 = '// h1\n// h2\n// h3\n// h4\n// h5\n';
const body6 = [
  'function s1(t){}',
  'function s2(t){}',
  'function s3(t){}',
  'function s4(t){}',
  'function s5(t){\n  // s5 body\n  return 1;\n}',
  'function s6(t){}',
].join('\n');
const localIssues = [
  's5 dòng 210, timeline intro: GSAP target x được tạo lại trong draw',
  's5: draw(t) nhận giây LOCAL của cảnh; không trừ SS/R.sceneStart thêm lần nữa.',
  'setup5: trùng UI key "hero"',
  'Cảnh 5: CHỮ BỊ UI CHE tại project.js:212 — vùng TRÊN (PROJECT.ui)',
  'Cảnh 5: HỞ NỀN — khoảng trống đáy khung hình',
];
for (const issue of localIssues) {
  const cls = classifyRepair({ errors: [issue], body: body6, sb: sb6, tl: tl6, header: header6 });
  assert.equal(cls.kind, 'scene', `Expected scene classification for: ${issue}`);
  assert.deepEqual(cls.sceneIndexes, [4], `Expected sceneIndexes [4] for: ${issue}`);
}
const lineMapped = classifyRepair({
  errors: ['TypeError: cannot read properties of undefined at project.js:11'],
  body: body6,
  sb: sb6,
  tl: tl6,
  header: header6,
});
assert.equal(lineMapped.kind, 'scene');
assert.deepEqual(lineMapped.sceneIndexes, [4]);

const bigSb = { scenes: Array.from({ length: 16 }, (_, i) => ({ name: `scene-${i + 1}`, dur: 5.5 })) };
const padComment = '// ' + 'x'.repeat(15000);
const bigBody = [
  'function sharedHelper(){ return 42; }',
  ...Array.from({ length: 16 }, (_, i) => `function s${i + 1}(t){\n${padComment}\n  return t + sharedHelper();\n}`),
].join('\n');
const globalMsgs = buildGlobalRepairMessages({
  body: bigBody,
  ask: 'Cảnh 8: lỗi không xác định',
  sb: bigSb,
  header: '',
  hasAudioPlan: true,
});
assert.ok(repairPromptBytes(globalMsgs) <= REPAIR_LIMITS.maxPromptBytes);
const joinedMsgs = globalMsgs.map((m) => m.content || '').join('\n');
assert.ok(joinedMsgs.includes('function s8('));
assert.ok(joinedMsgs.includes('function sharedHelper('));

const brokenSyntaxBody = "function s3(t){}\nfunction s4(t){\n  type('QUY TRÌ\n}\nfunction s5(t){}";
const syntaxCls = classifyRepair({
  errors: ['Lỗi cú pháp: Unterminated string constant (cảnh 4 dòng 3)'],
  body: brokenSyntaxBody,
  sb: sb6,
  tl: tl6,
  header: header6,
});
assert.equal(syntaxCls.kind, 'global', 'Unparseable JS body must route to global repair instead of scene scope_unavailable');

console.log('Repair call ceiling, timeout, no-progress rail, and UTF-8 prompt accounting OK');
