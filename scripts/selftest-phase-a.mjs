import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, ROOT } from '../src/config.mjs';
import { Agent, normalizeStoryboard, renderBlock, wordBudgetOf } from '../src/agent.mjs';
import { buildFreeTimeline, speechBudgetOf, speechRateOf, pacingReport } from '../src/timeline.mjs';
import { productionReport } from '../src/production.mjs';
import { parseCritique } from '../src/critique.mjs';
import { animationStateDiagnostics, seekOrderAudit } from '../src/motion-audit.mjs';
import { validateProject, staticCheck } from '../src/validate.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { buildTools } from '../src/ai-tools.mjs';

let count = 0;
const pass = text => { count++; console.log('✔ ' + text); };
const sb = { scenes: [{ lines: [{ text: 'tiếng '.repeat(180).trim() }] }] };
const tl = { duration: 60, scenes: [{ start: 0, dur: 60 }], vo: [{ t: .1, d: 30 }] };
let budget = 0;
for (let i = 0; i < 6; i++) {
  const rate = speechRateOf(sb, tl);
  assert.equal(rate.spokenUnitsPerSec, 6); assert.equal(rate.unitsPerVideoSec, 3);
  budget = speechBudgetOf({ duration: 60, voiceFraction: .65, rate }).textBudget;
  assert.equal(budget, 234);
}
assert.equal(speechBudgetOf({ duration: 60, rate: { wordsPerVideoSec: .01 } }).measured, false);
assert.equal(speechRateOf(sb, { ...tl, vo: [] }).spokenUnitsPerSec, null);
assert.equal(wordBudgetOf({ duration: 60, storyboard: { ...sb, creative: { narration: 'voiceover', voiceFraction: .65 } } }).kind, 'speech-seconds');
pass('Spoken-WPS và video-WPS tách đơn vị; hiệu chỉnh lặp không giảm lời theo cấp số');

const gpuPacing = pacingReport({ duration: 60, scenes: [{ start: 0, dur: 60 }], vo: [{ t: 0, d: 52.48 }] }, { creative: { narration: 'voiceover', voiceFraction: .65 } });
assert.equal(gpuPacing.tail, 7.52); assert.equal(gpuPacing.ok, false);
const silent = normalizeStoryboard({ creative: { narration: 'none' }, scenes: [{ dur: 5, lines: [], holds: [{
  start: 0, end: 5, payoff: 4.8, pauseIntent: 'chờ mưa lắng', visualActivity: 'giọt nước lan thành vòng', soundIntent: 'đuôi tiếng mưa',
}] }] }, { fonts: ['Geist'], language: 'vi' });
const silentTl = buildFreeTimeline({ scenes: silent.scenes, target: 5 });
assert.equal(pacingReport(silentTl, { creative: silent.creative }).ok, true);
assert.equal(pacingReport({ ...silentTl, scenes: silentTl.scenes.map(s => ({ ...s, holds: [] })) }, { creative: silent.creative }).ok, false);
assert.equal(pacingReport({ ...silentTl, scenes: silentTl.scenes.map(s => ({ ...s, holds: [] })) }, { creative: { narration: 'sparse' } }).ok, false);
pass('Đuôi 7.52s bị báo; film không lời có hold/payoff hợp lệ, none/sparse không tự PASS');

const p = productionReport({ validation: { ok: true }, pacing: { ok: false, bad: ['tail'] }, critique: { problems: [{ scene: 1, severity: 'high', problem: 'UI sai vị trí' }] } });
assert.equal(p.technical, 'pass'); assert.equal(p.editorial, 'needs_review'); assert.equal(p.art, 'reviewed_with_issues'); assert.equal(p.export, 'not_rendered');
assert.equal(productionReport({ critique: { error: 'offline', problems: [] } }).art, 'unreviewed');
assert.equal(productionReport({ render: { size: 123 } }).export, 'not_rendered');
assert.equal(renderBlock({ validation: { ok: true, motionAudit: { ok: false } } }, { force: true }).code, 'motion');
assert.equal(renderBlock({ validation: { ok: true } }, { force: true }).code, 'motion_unreviewed');
assert.throws(() => parseCritique('service unavailable', 1, { strict: true }));
assert.deepEqual(parseCritique('{"problems":[]}', 1, { strict: true }), []);
pass('Technical PASS độc lập editorial/art/export; critic lỗi/JSON sai là unreviewed');

const original = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/gpu-state.project.js'), 'utf8');
assert.equal(animationStateDiagnostics(original).length, 6);
const fixed = original.replace(/const rig = (\{[^;]+\});\s*\n\s*V\.seek\('(s\d+)-print-motion'/g,
  (_, state, scene) => `const rig = V.object('${scene}-state', () => (${state}));\n  V.seek('${scene}-print-motion'`);
assert.notEqual(fixed, original); assert.deepEqual(staticCheck(fixed), []);
assert.equal(animationStateDiagnostics(`function s1(t){const text="const rig = {}; V.seek('x',t,tl=>tl.to(rig,{}))";}`).length, 0);
assert.equal(animationStateDiagnostics(`function s1(t){const rig=V.object('x',()=>{const state={x:0};return state;});V.seek('x',t,tl=>tl.to(rig,{x:1}));}`).length, 0);
pass('Chẩn đoán bắt đủ 6 local GSAP targets của GPU thật, không bắt state trong cache/comment/string');

const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'studio-a-')) });
const id = 'gpu', dir = path.join(cfg.projectsDir, id); fs.mkdirSync(dir);
const write = code => fs.writeFileSync(path.join(dir, 'project.js'), code);
write(original);
const srv = await startStaticServer(cfg), browser = await launchBrowser(cfg);
try {
  const page = await browser.newPage();
  const load = async () => {
    await page.goto(pageUrl(srv.base, id, { w: 320, h: 180, notl: 1 }));
    await page.waitForFunction(() => window.__ready || window.__error);
    assert.equal(await page.evaluate(() => window.__error || null), null);
  };
  await load();
  const broken = await page.evaluate(seekOrderAudit);
  assert.equal(broken.ok, false); assert.ok(broken.scenes.some(s => s.changedFraction > .01));
  const rejected = await validateProject(cfg, id, { base: srv.base, browser });
  assert.equal(rejected.ok, false); assert.match(rejected.errors[0], /s1-print-motion/);
  pass('Fixture GPU thật bị bắt bởi pixel seek audit và validator trước patch');
  write(fixed); await load();
  const repaired = await page.evaluate(seekOrderAudit);
  assert.equal(repaired.ok, true, JSON.stringify(repaired));
  fs.mkdirSync(path.join(ROOT, '.cache/phase-a'), { recursive: true });
  for (const t of [6, 34, 58]) {
    const b64 = await page.evaluate(t => window.__frame(Math.round(t * 30), true), t);
    fs.writeFileSync(path.join(ROOT, `.cache/phase-a/gpu-${t}s.png`), Buffer.from(b64, 'base64'));
  }
  const validation = await validateProject(cfg, id, { base: srv.base, browser });
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  assert.equal(validation.motionAudit.directVsSequential.ok, true);
  pass('GPU patch đúng vùng state: seek/shuffle và fresh direct–sequential nhất quán');
  const minimal = `const PROJECT={title:'control',font:'Geist',dur:1,fps:30,bpm:100,captions:false,motion:{version:3}};const SS=[0],VO=[];let seen=false;function s1(t){if(t<.1)seen=true;bg(seen?'#ff0000':'#0000ff');}const SCENES=[{dur:1,draw:s1}];function score(K){}`;
  write(minimal);
  const orderDependent = await validateProject(cfg, id, { base: srv.base, browser });
  assert.equal(orderDependent.motionAudit.directVsSequential.ok, false);
  pass('Control tích lũy state qua đầu cảnh bị fresh-vs-sequential bắt dù validator đã warm up');
  write(minimal.replace("if(t<.1)seen=true;bg(seen?'#ff0000':'#0000ff');", "const state=V.animate('hold',t,()=>({x:0}),(tl,s)=>tl.fromTo(s,{x:0},{x:1,duration:1,ease:'none'}));bg('#000000');ctx.fillStyle='#ff0000';ctx.fillRect(state.x*100,20,20,20);"));
  await load();
  const anim = await page.evaluate(seekOrderAudit); assert.equal(anim.ok, true);
  const stateValue = await page.evaluate(() => {window.__p.drawAt(.5,true);return window.__p.studio.animations.get('hold').x;});
  assert.ok(Math.abs(stateValue - .5) < 1e-6);
  pass('V.animate trả state ổn định và seek được giá trị chính xác');
  const agent = new Agent(cfg);
  agent.saveMeta(id, { validation: { ok: true }, versions: 1 });
  const finish = await buildTools(agent, id, {}).finish.execute({});
  assert.match(finish, /chưa xuất MP4/);
  /* 18/10: "chưa đo gì" là CHƯA TỚI LƯỢC (pending), không còn là needs_review — nhưng finish vẫn phải
     NÊU trần tình trạng đó chứ không được im cho trông như đã duyệt. Chấp nhận cả hai nhãn để lock ý
     "có mặt trong chuỗi finish", và khoá riêng chữ mới. */
  assert.match(finish, /needs_review|chưa tới lượt đo/, 'finish phải nêu tình trạng biên tập, không được bỏ trống');
  assert.match(finish, /không phải hàng rào/, 'lý do chờ phải nói là chưa tới lượt, không phải có lỗi');
  agent.saveMeta(id, { render: { size: 123, verified: true, version: 1, frames: 30, seconds: 1 } });
  assert.equal(agent.productionState(id).export, 'not_rendered');
  agent._writeProject(id, minimal, 'visual patch');
  assert.equal(agent.meta(id).validation, null); assert.equal(agent.meta(id).render, null);
  pass('Finish không bịa MP4; sửa hình vô hiệu hóa QA/critic/export cũ');
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({ scenes: [{ name: 'control', lines: [] }] }));
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify({ scenes: [{ start: 0, dur: 1 }], vo: [], fps: 30 }));
  agent.saveMeta(id, { validation: { ok: true } });
  agent._llm = async () => { throw new Error('test critic offline'); };
  assert.equal(await agent.stageCritique(id), null);
  assert.equal(agent.productionState(id).art, 'unreviewed');
  assert.match(agent.meta(id).critique.error, /test critic offline/);
  pass('Lỗi dịch vụ critic thực sự đi qua pipeline được lưu unreviewed, không thành review sạch');
  const qaAgent = new Agent({ ...cfg, qa: { preset: 'web', python: path.join(dir, 'missing-python') } });
  let done = 0; qaAgent._qaDone = () => { done++; };
  await qaAgent.stageQA(id, { out: path.join(dir, 'out.mp4') });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(done, 1);
  pass('QA process spawn lỗi chỉ kết thúc một lần, không ghi metadata sau khi task đã dọn xong');
  await page.close();
} finally {
  await browser.close(); await srv.close();
  fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}
console.log(`\n${count} kiểm thử Phase A đạt.`);
