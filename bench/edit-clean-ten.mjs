// Paid A/B replay over ten distinct projects freshly passing the current validator.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadConfig } from '../src/config.mjs';
import { Agent, looksLikeCode } from '../src/agent.mjs';
import { chat, resolveModelFor } from '../src/llm.mjs';
import { applyPatches } from '../src/patch.mjs';
import { guardVisualPatch } from '../src/review-loop.mjs';
import { guardSceneText } from '../src/scene-edit.mjs';
import { compareEditVisualWarnings } from '../src/edit-visual-regression.mjs';
import { captureEditScene, editVisionMessages, parseEditVision } from '../src/edit-vision.mjs';
import { beginEditTransaction, commitEditTransaction } from '../src/edit-transaction.mjs';

if (!process.argv.includes('--live')) throw new Error('Use --live for paid benchmark calls');
const baseCfg = loadConfig(), prior = path.resolve('bench/recheck-2026-10-30T09-25-08-pipeline/projects'), root = path.resolve('bench/edit-clean-ten-2026-10-30'), projectsDir = path.join(root, 'projects');
fs.mkdirSync(projectsDir, { recursive: true });
const cfg = { ...baseCfg, projectsDir, router: { ...baseCfg.router, callTimeoutMs: 120000 } }, agent = new Agent(cfg);
const model = 'gemini/gemini-3.5-flash-lite', critic = await resolveModelFor(cfg, 'critic');
const output = path.join(root, 'results.json'), report = process.argv.includes('--resume') && fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, 'utf8')) : { started: new Date().toISOString(), model, critic, cases: [], excluded: [], rows: [] };
if (report.rows.length) throw new Error('Resuming a benchmark after paid calls requires manual review');
const save = () => fs.writeFileSync(output, JSON.stringify(report, null, 2));
const execFileAsync = promisify(execFile);
async function validateProject(_cfg, id) {
  const { stdout } = await execFileAsync(process.execPath, ['bench/edit-clean-validate.mjs', projectsDir, id], { timeout: 90000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
  const line = stdout.split(/\r?\n/).findLast(s => s.startsWith('BENCH_VALIDATE_JSON='));
  if (!line) throw new Error('Validator returned no result');
  return JSON.parse(line.slice('BENCH_VALIDATE_JSON='.length));
}
const required = ['meta.json', 'body.js', 'header.js', 'timeline.json', 'storyboard.json', 'project.js'];
const sources = [];
for (const sourceRoot of [prior, baseCfg.projectsDir]) for (const id of fs.readdirSync(sourceRoot).sort()) {
  const dir = path.join(sourceRoot, id); if (!required.every(file => fs.existsSync(path.join(dir, file)))) continue;
  if (sources.some(x => x.id === id)) continue;
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')), tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'));
    if (!m.validation?.ok || !tl.scenes?.length || Number(tl.dur || m.validation.dur || 0) > 60) continue;
    sources.push({ id, dir });
  } catch { /* ignore incomplete input */ }
}
function copy(from, to) {
  fs.cpSync(from, to, { recursive: true, filter: file => {
    const rel = path.relative(from, file); if (!rel) return true;
    const first = rel.split(path.sep)[0];
    return !['history', 'llm', 'critic', 'out.mp4', 'preview.jpg'].includes(first);
  } });
}
for (const item of process.argv.includes('--allow-partial') ? [] : sources) {
  if (report.cases.length >= 10) break;
  if (report.cases.some(x => x.id === item.id) || report.excluded.some(x => x.id === item.id)) continue;
  const id = `baseline-${report.cases.length + 1}`, dir = path.join(projectsDir, id);
  // Fresh unique directory for each trial: don't overwrite or delete existing user data.
  if (fs.existsSync(dir)) throw new Error(`Benchmark copy already exists: ${dir}`);
  copy(item.dir, dir);
  try {
    const prepared = agent._prepareEdit(id, 'Điều chỉnh bố cục cảnh 1 để chữ dễ đọc hơn, giữ nguyên nội dung và phong cách.', { kind: 'scene', sceneIndex: 0 });
    if (prepared.scope.kind !== 'scene') throw new Error('Scene extraction unavailable');
    const baseline = await validateProject(cfg, id);
    if (!baseline.ok) throw new Error((baseline.errors || []).slice(0, 2).join('; '));
    report.cases.push({ id: item.id, baselineId: id, baselineWarnings: baseline.warns });
    console.log(JSON.stringify({ stage: 'baseline', id: item.id, accepted: true, count: report.cases.length }));
  } catch (error) {
    report.excluded.push({ id: item.id, error: error.message });
    // Keep this failed trial, then use a new name without deleting data.
    fs.renameSync(dir, path.join(projectsDir, `excluded-${report.excluded.length}`));
    console.log(JSON.stringify({ stage: 'baseline', id: item.id, accepted: false, error: error.message }));
  }
  save();
}
if (report.cases.length < 10 && !process.argv.includes('--allow-partial')) { report.stopped = 'Fewer than ten distinct projects pass the current validator'; report.finished = new Date().toISOString(); save(); process.exit(0); }
if (!report.cases.length) throw new Error('No validated projects');
delete report.stopped;
report.partialSample = report.cases.length < 10;
let halt = null;
const jobs = report.cases.flatMap((item, i) => ['project', 'scene'].map(variant => ({ item, index: i, variant })));
async function run({ item, index, variant }) {
  const copyId = `case-${index + 1}-${variant}`, dir = path.join(projectsDir, copyId), row = { caseIndex: index, project: item.id, variant, model, started: new Date().toISOString() };
  try {
    if (fs.existsSync(dir)) throw new Error(`Benchmark candidate already exists: ${dir}`);
    copy(path.join(projectsDir, item.baselineId), dir);
    const instruction = 'Điều chỉnh bố cục cảnh 1 để chữ dễ đọc hơn, giữ nguyên nội dung và phong cách.';
    const prepared = agent._prepareEdit(copyId, instruction, variant === 'scene' ? { kind: 'scene', sceneIndex: 0 } : { kind: 'project' });
    row.actualScope = prepared.scope.kind;
    if (variant === 'scene' && prepared.scope.kind !== 'scene') throw new Error('Scene extraction unavailable');
    if (variant === 'project') prepared.messages[1].content += '\nGiữ nguyên nội dung và các cảnh khác. Chỉ trả JSON {"patches":[{"find":"đoạn nguyên văn","replace":"đoạn mới"}]}; không in toàn bộ file.';
    const before = await captureEditScene(cfg, copyId, 0), started = Date.now(); let response;
    try { response = await chat(cfg, { messages: prepared.messages, model, maxTokens: 4000, maxStreamBytes: 16000, retries: 0 }); }
    finally { row.generationSeconds = (Date.now() - started) / 1000; }
    row.usage = response.usage; row.reportedModel = response.model;
    if (!Number.isFinite(row.usage?.prompt_tokens) || !Number.isFinite(row.usage?.completion_tokens)) { halt = 'Provider did not report usage'; throw new Error(halt); }
    if (row.usage.completion_tokens > 4000) { halt = 'Provider exceeded requested output limit'; throw new Error(halt); }
    const patched = applyPatches(prepared.body, response.text);
    if (!patched || patched === prepared.body || !looksLikeCode(patched)) throw new Error('Patch invalid or unchanged');
    row.patchValid = true; guardVisualPatch(prepared.body, patched, [{ scene: 1 }]); guardSceneText(prepared.body, patched, 0, instruction);
    beginEditTransaction(dir, agent.meta(copyId));
    try {
      agent._writeProject(copyId, patched, 'clean benchmark');
      const valid = await validateProject(cfg, copyId); row.technicalPass = valid.ok; row.technicalErrors = valid.errors || [];
      if (!valid.ok) throw new Error('Technical validation failed');
      row.layoutRegressions = compareEditVisualWarnings(item.baselineWarnings, valid.warns).regressions;
      if (row.layoutRegressions.length) throw new Error('New measurable layout warning');
      const after = await captureEditScene(cfg, copyId, 0), started = Date.now();
      const review = await chat(cfg, { messages: editVisionMessages(instruction, before, after), model: critic, maxTokens: 2048, maxStreamBytes: 8192, retries: 0 });
      row.criticSeconds = (Date.now() - started) / 1000; row.criticUsage = review.usage; row.visual = parseEditVision(review.text);
      if (row.visual.regression) throw new Error('Visual regression');
      commitEditTransaction(dir); row.accepted = true;
    } catch (error) { agent._recoverEditTransaction(copyId); row.rolledBack = true; throw error; }
  } catch (error) { row.error = error.message; row.errorCode = error.code || null; if (!row.usage && error.usage) row.usage = error.usage; }
  row.finished = new Date().toISOString(); report.rows.push(row); save();
  console.log(JSON.stringify({ stage: 'edit', ...row }));
}
let next = 0;
async function worker() { for (;;) { if (halt) return; const i = next++; if (i >= jobs.length) return; await run(jobs[i]); } }
await Promise.all(Array.from({ length: 4 }, worker));
if (halt) report.stopped = halt;
report.finished = new Date().toISOString(); save();
