// Paid 10-case A/B benchmark. All modifications are isolated to benchmark copies.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { Agent, looksLikeCode } from '../src/agent.mjs';
import { chat, resolveModelFor, extractJson } from '../src/llm.mjs';
import { applyPatches } from '../src/patch.mjs';
import { guardVisualPatch } from '../src/review-loop.mjs';
import { validateProject, canvasFor } from '../src/validate.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { compareEditVisualWarnings } from '../src/edit-visual-regression.mjs';
import { beginEditTransaction, commitEditTransaction } from '../src/edit-transaction.mjs';
import { assertRuntimeTimeline } from '../src/render-input-check.mjs';

if (!process.argv.includes('--live')) throw new Error('Use --live for paid calls');
const source = path.resolve('bench/recheck-2026-10-30T09-25-08-pipeline/projects');
const root = path.resolve('bench/edit-real-ab-2026-10-30'), projectsDir = path.join(root, 'projects');
fs.mkdirSync(projectsDir, { recursive: true });
const cfg = loadConfig({ projectsDir }); cfg.router = { ...cfg.router, callTimeoutMs: 180000 };
const agent = new Agent(cfg), model = await resolveModelFor(cfg, 'code'), critic = await resolveModelFor(cfg, 'critic');
const ids = fs.readdirSync(source).filter(id => ['meta.json', 'body.js', 'header.js', 'timeline.json', 'storyboard.json', 'project.js'].every(f => fs.existsSync(path.join(source, id, f))));
const cases = [...ids.map(id => ({ id, sceneIndex: 0 })), ...(ids.length ? [{ id: ids[0], sceneIndex: 1 }] : [])].slice(0, 10);
if (cases.length !== 10) throw new Error(`Need 10 complete cases; found ${cases.length}`);
const resultFile = path.join(root, 'results.json');
let report = fs.existsSync(resultFile) && process.argv.includes('--resume') ? JSON.parse(fs.readFileSync(resultFile, 'utf8')) : { started: new Date().toISOString(), model, critic, cases, rows: [] };
if (report.model !== model || report.critic !== critic) throw new Error('Cannot resume with changed models');
if (process.argv.includes('--include-invalid')) report.rows = report.rows.filter(row => row.error !== 'Original project failed technical validation');
const save = () => fs.writeFileSync(resultFile, JSON.stringify(report, null, 2));
const jobs = cases.flatMap((item, caseIndex) => ['project', 'scene'].map(variant => ({ ...item, caseIndex, variant })));
const pending = jobs.filter(job => !report.rows.some(row => row.caseIndex === job.caseIndex && row.variant === job.variant));
save();

async function capture(id, sceneIndex, label) {
  const dir = path.join(projectsDir, id), shape = canvasFor(dir), scale = Math.min(1, 640 / Math.max(shape.CW, shape.CH));
  const width = Math.round(shape.CW * scale), height = Math.round(shape.CH * scale);
  const server = await startStaticServer(cfg); let browser;
  try {
    browser = await launchBrowser(cfg); const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(pageUrl(server.base, id, { w: width, h: height }, cfg));
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    const details = await page.evaluate(() => ({ error: window.__error, info: window.__info() }));
    if (details.error) throw new Error(details.error);
    await assertRuntimeTimeline(page, dir);
    const start = details.info.starts?.[sceneIndex], dur = details.info.durs?.[sceneIndex], fps = details.info.fps || 30;
    if (!Number.isFinite(start) || !Number.isFinite(dur) || dur <= 0) throw new Error('Scene timing missing');
    const frames = [];
    for (const f of [.35, .75]) frames.push(await page.evaluate(i => window.__frame(i, false), Math.round((start + f * dur) * fps)));
    const strip = await page.evaluate(async ({ frames, width, height }) => {
      const c = document.createElement('canvas'); c.width = width * 2; c.height = height; const ctx = c.getContext('2d');
      for (let i = 0; i < 2; i++) { const img = new Image(); img.src = 'data:image/jpeg;base64,' + frames[i]; await img.decode(); ctx.drawImage(img, i * width, 0, width, height); }
      return c.toDataURL('image/jpeg', .8).split(',')[1];
    }, { frames, width, height });
    const file = path.join(root, `${id}-${label}.jpg`); fs.writeFileSync(file, Buffer.from(strip, 'base64'));
    return { image: strip, file: path.relative(root, file) };
  } finally { if (browser) await browser.close().catch(() => {}); await server.close?.().catch(() => {}); }
}

async function jobRun(job) {
  const copyId = `case-${job.caseIndex + 1}-${job.variant}`, dir = path.join(projectsDir, copyId);
  const row = { ...job, copyId, model, started: new Date().toISOString(), patchValid: false, technicalPass: false, rolledBack: false };
  try {
    if (!fs.existsSync(dir)) fs.cpSync(path.join(source, job.id), dir, { recursive: true });
    const instruction = `Điều chỉnh bố cục cảnh ${job.sceneIndex + 1} để chữ dễ đọc hơn, giữ nguyên nội dung và phong cách.`;
    const scope = job.variant === 'scene' ? { kind: 'scene', sceneIndex: job.sceneIndex } : { kind: 'project' };
    const prepared = agent._prepareEdit(copyId, instruction, scope);
    row.actualScope = prepared.scope.kind;
    if (job.variant === 'scene' && prepared.scope.kind !== 'scene') throw new Error('Scene context extraction failed');
    if (job.variant === 'project') prepared.messages[1].content += '\nGiữ nguyên mọi cảnh khác. Chỉ trả JSON {"patches":[{"find":"đoạn nguyên văn","replace":"đoạn mới"}]}; không in toàn bộ code.';
    const baseline = await validateProject(cfg, copyId); row.baselineTechnicalPass = baseline.ok; row.baselineWarnings = baseline.warns || [];
    if (!baseline.ok) {
      row.baselineErrors = (baseline.errors || []).slice(0, 5);
      if (!process.argv.includes('--include-invalid')) throw new Error('Original project failed technical validation');
    }
    const before = await capture(copyId, job.sceneIndex, 'before'); row.beforeFrame = before.file;
    const started = Date.now();
    let response;
    try { response = await chat(cfg, { messages: prepared.messages, model, maxTokens: 4000, maxStreamBytes: 16000, retries: 0 }); }
    finally { row.generationSeconds = (Date.now() - started) / 1000; }
    row.usage = response.usage; row.reportedModel = response.model; row.outputExceeded = Number(response.usage?.completion_tokens) > 4000;
    const patched = applyPatches(prepared.body, response.text);
    if (patched == null || patched === prepared.body || !looksLikeCode(patched)) throw new Error('Patch invalid or unchanged');
    row.patchValid = true;
    guardVisualPatch(prepared.body, patched, [{ scene: job.sceneIndex + 1 }]); row.sceneOnly = true;
    beginEditTransaction(dir, agent.meta(copyId));
    try {
      agent._writeProject(copyId, patched, 'benchmark candidate');
      const valid = await validateProject(cfg, copyId); row.technicalPass = valid.ok; row.technicalErrors = (valid.errors || []).slice(0, 5); row.technicalWarnings = (valid.warns || []).slice(0, 20);
      if (!valid.ok && row.baselineTechnicalPass) throw new Error('Technical validation failed');
      row.layoutRegressions = compareEditVisualWarnings(baseline.warns, valid.warns).regressions;
      if (row.layoutRegressions.length && row.baselineTechnicalPass) throw new Error('New measurable layout warnings');
      const after = await capture(copyId, job.sceneIndex, 'after'); row.afterFrame = after.file;
      const scene = prepared.sb?.scenes?.[job.sceneIndex] || {};
      const prompt = `Đánh giá độc lập cảnh video TRƯỚC và SAU theo hai dải ảnh cùng thời điểm. Yêu cầu: ${instruction}. Mô tả cảnh: ${JSON.stringify(scene).slice(0, 6000)}. Chấm tính dễ đọc, phân cấp/bố cục, mức phù hợp nội dung: điểm tổng 0–10 cho từng ảnh; không suy đoán âm thanh hay chuyển động. Báo lỗi nghiêm trọng mới nếu chữ không đọc được, bị che/cắt, bố cục gây mất nội dung hoặc hình sai chủ đề. Không yêu cầu ảnh sau giống ảnh trước nếu thay đổi phục vụ yêu cầu. Chỉ trả JSON {"beforeScore":number,"afterScore":number,"regression":boolean,"issues":["bằng chứng"]}.`;
      const messages = [{ role: 'system', content: 'Bạn là giám khảo chất lượng video; dựa vào hình thực tế, trung thực khi không chắc.' }, { role: 'user', content: [{ type: 'text', text: prompt + '\nTRƯỚC:' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + before.image } }, { type: 'text', text: 'SAU:' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + after.image } }] }];
      const criticStart = Date.now(); let judged;
      try { judged = await chat(cfg, { messages, model: critic, maxTokens: 2048, maxStreamBytes: 8192, retries: 0 }); }
      finally { row.criticSeconds = (Date.now() - criticStart) / 1000; }
      row.criticUsage = judged.usage;
      const v = extractJson(judged.text);
      if (typeof v.regression !== 'boolean' || !Array.isArray(v.issues) || !Number.isFinite(v.beforeScore) || !Number.isFinite(v.afterScore) || v.beforeScore < 0 || v.beforeScore > 10 || v.afterScore < 0 || v.afterScore > 10) throw new Error('Invalid visual assessment');
      row.visual = v;
      if (v.regression) throw new Error('Visual regression: ' + v.issues.join('; '));
      if (!valid.ok) throw new Error('Baseline and candidate failed technical validation');
      commitEditTransaction(dir); row.accepted = true;
    } catch (error) {
      agent._recoverEditTransaction(copyId);
      row.rolledBack = true; throw error;
    }
  } catch (error) { row.error = error.message; row.errorCode = error.code || null; if (!row.usage && error.usage) row.usage = error.usage; }
  row.finished = new Date().toISOString(); report.rows.push(row); save(); console.log(JSON.stringify(row));
}

let next = 0;
async function worker() { for (;;) { const index = next++; if (index >= pending.length) return; await jobRun(pending[index]); } }
await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
report.finished = new Date().toISOString(); save();
