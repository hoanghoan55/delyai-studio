// Re-evaluate the already paid response with the corrected array patch parser.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadConfig } from '../src/config.mjs';
import { Agent, looksLikeCode } from '../src/agent.mjs';
import { applyPatches } from '../src/patch.mjs';
import { guardVisualPatch } from '../src/review-loop.mjs';
import { guardSceneText } from '../src/scene-edit.mjs';
import { compareEditVisualWarnings } from '../src/edit-visual-regression.mjs';
import { captureEditScene, editVisionMessages, parseEditVision } from '../src/edit-vision.mjs';
import { createEditEvidence } from '../src/edit-evidence.mjs';
import { chat, resolveModelFor } from '../src/llm.mjs';
import { beginEditTransaction, commitEditTransaction } from '../src/edit-transaction.mjs';

if (!process.argv.includes('--live')) throw new Error('Use --live for paid critic');
const root = path.resolve('bench/edit-v2-2026-10-30'), projectsDir = path.join(root, 'projects'), priorRoot = path.resolve('bench/edit-clean-ten-2026-10-30');
const report = JSON.parse(fs.readFileSync(path.join(root, 'results.json'))), caseRow = report.rows.find(x => x.caseIndex === 0 && x.variant === 'scene');
const old = path.join(projectsDir, 'case-1-scene'), output = path.join(old, 'edit-evidence', fs.readdirSync(path.join(old, 'edit-evidence'))[0], 'model-output.txt');
const id = 'replay-case-1-scene', dir = path.join(projectsDir, id), src = path.join(priorRoot, 'projects', report.cases[0].baselineId);
if (fs.existsSync(dir)) throw new Error('Replay already exists');
fs.cpSync(src, dir, { recursive: true, filter: file => { const rel = path.relative(src, file); return !rel || !['history', 'llm', 'critic', 'out.mp4', 'preview.jpg', 'edit-evidence'].includes(rel.split(path.sep)[0]); } });
const cfg = { ...loadConfig(), projectsDir }; cfg.router = { ...cfg.router, callTimeoutMs: 120000 };
const agent = new Agent(cfg), body = fs.readFileSync(path.join(dir, 'body.js'), 'utf8'), text = fs.readFileSync(output, 'utf8');
const instruction = 'Điều chỉnh bố cục cảnh 1 để chữ dễ đọc hơn, giữ nguyên nội dung và phong cách.';
const row = { sourceCase: caseRow.caseIndex + 1, sourceVariant: caseRow.variant, modelGenerationCalls: 0, started: new Date().toISOString() };
let evidence;
try {
  const next = applyPatches(body, text);
  if (!next || next === body || !looksLikeCode(next)) throw new Error('Patch invalid or unchanged');
  row.patchValid = true; guardVisualPatch(body, next, [{ scene: 1 }]); guardSceneText(body, next, 0, instruction);
  const before = await captureEditScene(cfg, id, 0); evidence = createEditEvidence(dir, 0); evidence.save('before', before);
  beginEditTransaction(dir, agent.meta(id));
  try {
    agent._writeProject(id, next, 'replay corrected patch parser');
    const after = await captureEditScene(cfg, id, 0); evidence.save('after', after);
    const { stdout } = await promisify(execFile)(process.execPath, ['bench/edit-clean-validate.mjs', projectsDir, id], { timeout: 90000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
    const line = stdout.split(/\r?\n/).findLast(x => x.startsWith('BENCH_VALIDATE_JSON='));
    if (!line) throw new Error('Missing validator result');
    const valid = JSON.parse(line.slice('BENCH_VALIDATE_JSON='.length)); row.technicalPass = valid.ok; row.technicalErrors = valid.errors;
    if (!valid.ok) throw new Error('Technical validation failed');
    row.layoutRegressions = compareEditVisualWarnings(report.cases[0].baselineWarnings, valid.warns).regressions;
    if (row.layoutRegressions.length) throw new Error('New measurable layout warning');
    const started = Date.now();
    const review = await chat(cfg, { messages: editVisionMessages(instruction, before, after), model: await resolveModelFor(cfg, 'critic'), maxTokens: 2048, maxStreamBytes: 8192, retries: 0 });
    row.criticSeconds = (Date.now() - started) / 1000; row.criticUsage = review.usage;
    if (!Number.isFinite(review.usage?.completion_tokens) || review.usage.completion_tokens > 2048) throw new Error('Critic exceeded output limit or omitted usage');
    row.visual = parseEditVision(review.text); evidence.update({ review: row.visual });
    if (row.visual.regression) throw new Error('Visual regression');
    evidence.update({ status: 'accepted' }); commitEditTransaction(dir); row.accepted = true;
  } catch (error) { agent._recoverEditTransaction(id); row.rolledBack = true; throw error; }
} catch (error) { row.error = error.message; if (evidence) evidence.update({ status: row.rolledBack ? 'rolled_back' : 'rejected', error: error.message }); }
row.finished = new Date().toISOString();
fs.writeFileSync(path.join(root, 'patch-replay.json'), JSON.stringify(row, null, 2)); console.log(JSON.stringify(row));
