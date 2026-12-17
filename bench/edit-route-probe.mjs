// Opt-in paid route smoke test: one case per model, then one more only for routes passing the first.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { Agent, looksLikeCode } from '../src/agent.mjs';
import { chat, resolveModelFor } from '../src/llm.mjs';
import { applyPatches } from '../src/patch.mjs';
import { guardVisualPatch } from '../src/review-loop.mjs';
import { validateProject } from '../src/validate.mjs';
import { captureEditScene, editVisionMessages, parseEditVision } from '../src/edit-vision.mjs';
import { compareEditVisualWarnings } from '../src/edit-visual-regression.mjs';
import { guardSceneText } from '../src/scene-edit.mjs';

if (!process.argv.includes('--live')) throw new Error('Use --live to run paid route probes');
const nameAt = process.argv.indexOf('--run-name'), runName = nameAt >= 0 ? process.argv[nameAt + 1] : 'edit-route-probe-2026-10-30';
if (!/^[a-zA-Z0-9_-]+$/.test(runName)) throw new Error('Invalid run name');
const source = path.resolve('bench/recheck-2026-10-30T09-25-08-pipeline/projects'), root = path.resolve('bench', runName), projectsDir = path.join(root, 'projects');
fs.mkdirSync(projectsDir, { recursive: true });
const cfg = loadConfig({ projectsDir }); cfg.router = { ...cfg.router, callTimeoutMs: 120000 };
const agent = new Agent(cfg), critic = await resolveModelFor(cfg, 'critic');
const modelAt = process.argv.indexOf('--model');
const models = modelAt >= 0 ? [process.argv[modelAt + 1]] : ['nvidia/deepseek-ai/deepseek-v4.1-flash', 'gemini/gemma-4-31b-it', 'qd/efficient'];
if (models.some(model => !model)) throw new Error('Missing model');
const ids = ['20261030-092508-video-20-giay-gioi-thieu-den-ban-chong-c', '20261030-100600-video-45-giay-gioi-thieu-may-loc-khong-k'];
const output = path.join(root, 'results.json'), report = { started: new Date().toISOString(), critic, rows: [] };
const save = () => fs.writeFileSync(output, JSON.stringify(report, null, 2)); save();
async function run(model, modelIndex, caseIndex) {
  const copyId = `case-${caseIndex + 1}-route-${modelIndex + 1}`, dir = path.join(projectsDir, copyId);
  const row = { model, caseIndex, source: ids[caseIndex], at: new Date().toISOString() };
  try {
    fs.cpSync(path.join(source, ids[caseIndex]), dir, { recursive: true });
    const baseline = await validateProject(cfg, copyId); row.baselineOk = baseline.ok;
    if (!baseline.ok) throw new Error('Baseline failed technical validation');
    const instruction = 'Điều chỉnh bố cục cảnh 1 để chữ dễ đọc hơn, giữ nguyên nội dung và phong cách.';
    const prepared = agent._prepareEdit(copyId, instruction, { kind: 'scene', sceneIndex: 0 });
    if (prepared.scope.kind !== 'scene') throw new Error('Scene extraction failed');
    const before = await captureEditScene(cfg, copyId, 0), start = Date.now(); let response;
    try { response = await chat(cfg, { messages: prepared.messages, model, maxTokens: 4000, maxStreamBytes: 16000, retries: 0 }); }
    finally { row.seconds = (Date.now() - start) / 1000; }
    row.usage = response.usage; row.reportedModel = response.model;
    row.responseFile = `${copyId}-response.txt`; fs.writeFileSync(path.join(root, row.responseFile), response.text);
    if (!Number.isFinite(row.usage?.completion_tokens) || !Number.isFinite(row.usage?.prompt_tokens)) throw new Error('Provider did not report usage');
    if (row.usage.completion_tokens > 4000) throw new Error('Provider exceeded requested output token limit');
    const patched = applyPatches(prepared.body, response.text);
    if (!patched || patched === prepared.body || !looksLikeCode(patched)) throw new Error('Patch invalid or unchanged');
    row.patchValid = true; guardVisualPatch(prepared.body, patched, [{ scene: 1 }]); guardSceneText(prepared.body, patched, 0, instruction);
    agent._writeProject(copyId, patched, 'route probe');
    const result = await validateProject(cfg, copyId); row.technicalPass = result.ok;
    if (!result.ok) throw new Error('Technical validation failed: ' + (result.errors || []).slice(0, 2).join('; '));
    row.layoutRegressions = compareEditVisualWarnings(baseline.warns, result.warns).regressions;
    if (row.layoutRegressions.length) throw new Error('New measurable layout warning');
    const after = await captureEditScene(cfg, copyId, 0), critStart = Date.now();
    const review = await chat(cfg, { messages: editVisionMessages(instruction, before, after), model: critic, maxTokens: 2048, maxStreamBytes: 8192, retries: 0 });
    row.criticSeconds = (Date.now() - critStart) / 1000; row.criticUsage = review.usage; row.visual = parseEditVision(review.text);
    if (row.visual.regression) throw new Error('New serious visual issue');
    row.pass = true;
  } catch (error) { row.error = error.message; row.errorCode = error.code || null; if (!row.usage && error.usage) row.usage = error.usage; row.pass = false; }
  report.rows.push(row); save(); console.log(JSON.stringify(row)); return row;
}
const first = await Promise.all(models.map((model, index) => run(model, index, 0)));
const survivors = first.map((row, index) => ({ row, index })).filter(x => x.row.pass);
await Promise.all(survivors.map(x => run(models[x.index], x.index, 1)));
report.finished = new Date().toISOString(); save();
