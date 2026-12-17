// Ten paired paid edits using previously validated, independent source videos.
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
import { createEditEvidence } from '../src/edit-evidence.mjs';
import { beginEditTransaction, commitEditTransaction } from '../src/edit-transaction.mjs';

if (!process.argv.includes('--live')) throw new Error('Use --live for paid benchmark calls');
const priorRoot = path.resolve('bench/edit-clean-ten-2026-10-30'), root = path.resolve('bench/edit-v2-2026-10-30');
const prior = JSON.parse(fs.readFileSync(path.join(priorRoot, 'results.json'))), extra = JSON.parse(fs.readFileSync(path.join(priorRoot, 'corpus-baselines.json'))).find(x => x.accepted);
const cases = [...prior.cases, extra];
if (cases.length !== 10 || new Set(cases.map(x => x.id)).size !== 10) throw new Error('Need ten independent validated baselines');
const projectsDir = path.join(root, 'projects'); fs.mkdirSync(projectsDir, { recursive: true });
const cfg = { ...loadConfig(), projectsDir }; cfg.router = { ...cfg.router, callTimeoutMs: 120000 };
const agent = new Agent(cfg), model = 'gemini/gemini-3.5-flash-lite', critic = await resolveModelFor(cfg, 'critic');
const resultFile = path.join(root, 'results.json');
if (fs.existsSync(resultFile)) throw new Error('Results already exist');
const report = { started: new Date().toISOString(), model, critic, cases: cases.map(({ id, baselineId, baselineWarnings }) => ({ id, baselineId, baselineWarnings })), rows: [] };
const save = () => fs.writeFileSync(resultFile, JSON.stringify(report, null, 2)); save();
const runValidator = promisify(execFile); let halt = null;
async function validate(id) {
  const { stdout } = await runValidator(process.execPath, ['bench/edit-clean-validate.mjs', projectsDir, id], { timeout: 90000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
  const line = stdout.split(/\r?\n/).findLast(x => x.startsWith('BENCH_VALIDATE_JSON='));
  if (!line) throw new Error('Validator returned no result');
  return JSON.parse(line.slice('BENCH_VALIDATE_JSON='.length));
}
const instruction = 'Điều chỉnh bố cục cảnh 1 để chữ dễ đọc hơn, giữ nguyên nội dung và phong cách.';
async function run({ item, index, variant }) {
  const id = `case-${index + 1}-${variant}`, dir = path.join(projectsDir, id), row = { caseIndex: index, project: item.id, variant, started: new Date().toISOString() };
  let evidence;
  try {
    if (fs.existsSync(dir)) throw new Error('Candidate exists');
    const src = path.join(priorRoot, 'projects', item.baselineId);
    fs.cpSync(src, dir, { recursive: true, filter: file => { const rel = path.relative(src, file); return !rel || !['history', 'llm', 'critic', 'out.mp4', 'preview.jpg', 'edit-evidence'].includes(rel.split(path.sep)[0]); } });
    const prepared = agent._prepareEdit(id, instruction, variant === 'scene' ? { kind: 'scene', sceneIndex: 0 } : { kind: 'project' });
    row.actualScope = prepared.scope.kind;
    if (variant === 'scene' && prepared.scope.kind !== 'scene') throw new Error('Scene extraction unavailable');
    if (variant === 'project') prepared.messages[1].content += '\nGiữ nguyên nội dung và các cảnh khác. Chỉ trả JSON {"patches":[{"find":"đoạn nguyên văn","replace":"đoạn mới"}]}; không in toàn bộ file.';
    const before = await captureEditScene(cfg, id, 0); evidence = createEditEvidence(dir, 0); evidence.save('before', before);
    const started = Date.now(); let response;
    try { response = await chat(cfg, { messages: prepared.messages, model, maxTokens: 4000, maxStreamBytes: 16000, retries: 0 }); }
    catch (error) { if (!error.usage) halt = 'Model error without usage'; throw error; }
    finally { row.generationSeconds = (Date.now() - started) / 1000; }
    row.usage = response.usage; row.reportedModel = response.model;
    fs.writeFileSync(path.join(dir, 'edit-evidence', evidence.id, 'model-output.txt'), response.text);
    if (!Number.isFinite(row.usage?.prompt_tokens) || !Number.isFinite(row.usage?.completion_tokens)) { halt = 'Provider did not report usage'; throw new Error(halt); }
    if (row.usage.completion_tokens > 4000) { halt = 'Provider exceeded requested output limit'; throw new Error(halt); }
    const patched = applyPatches(prepared.body, response.text);
    if (!patched || patched === prepared.body || !looksLikeCode(patched)) throw new Error('Patch invalid or unchanged');
    row.patchValid = true; guardVisualPatch(prepared.body, patched, [{ scene: 1 }]); guardSceneText(prepared.body, patched, 0, instruction);
    beginEditTransaction(dir, agent.meta(id));
    try {
      agent._writeProject(id, patched, 'paired v2 benchmark');
      const after = await captureEditScene(cfg, id, 0); evidence.save('after', after);
      const valid = await validate(id); row.technicalPass = valid.ok; row.technicalErrors = valid.errors || [];
      if (!valid.ok) throw new Error('Technical validation failed');
      row.layoutRegressions = compareEditVisualWarnings(item.baselineWarnings, valid.warns).regressions;
      if (row.layoutRegressions.length) throw new Error('New measurable layout warning');
      const started = Date.now(); let review;
      try { review = await chat(cfg, { messages: editVisionMessages(instruction, before, after), model: critic, maxTokens: 2048, maxStreamBytes: 8192, retries: 0 }); }
      catch (error) { if (!error.usage) halt = 'Critic error without usage'; throw error; }
      finally { row.criticSeconds = (Date.now() - started) / 1000; }
      row.criticUsage = review.usage;
      if (!Number.isFinite(row.criticUsage?.prompt_tokens) || !Number.isFinite(row.criticUsage?.completion_tokens)) { halt = 'Critic did not report usage'; throw new Error(halt); }
      row.visual = parseEditVision(review.text); evidence.update({ review: row.visual });
      if (row.visual.regression) throw new Error('Visual regression');
      evidence.update({ status: 'accepted' }); commitEditTransaction(dir); row.accepted = true;
    } catch (error) { agent._recoverEditTransaction(id); row.rolledBack = true; throw error; }
  } catch (error) {
    row.error = error.message; row.errorCode = error.code || null; if (!row.usage && error.usage) row.usage = error.usage;
    if (evidence) { try { evidence.update({ status: row.rolledBack ? 'rolled_back' : 'rejected', error: error.message }); } catch {} }
  }
  row.finished = new Date().toISOString(); report.rows.push(row); save(); console.log(JSON.stringify({ stage: 'edit', ...row }));
}
const jobs = cases.flatMap((item, index) => ['project', 'scene'].map(variant => ({ item, index, variant }))); let next = 0;
async function worker() { while (!halt) { const i = next++; if (i >= jobs.length) return; await run(jobs[i]); } }
await Promise.all(Array.from({ length: 3 }, worker));
if (halt) report.stopped = halt;
report.finished = new Date().toISOString(); save();
