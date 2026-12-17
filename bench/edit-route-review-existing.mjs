// Review an already generated isolated candidate after the local validator fix.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { chat, resolveModelFor } from '../src/llm.mjs';
import { captureEditScene, editVisionMessages, parseEditVision } from '../src/edit-vision.mjs';
import { guardSceneText } from '../src/scene-edit.mjs';
import { guardVisualPatch } from '../src/review-loop.mjs';
import { validateProject } from '../src/validate.mjs';
import { compareEditVisualWarnings } from '../src/edit-visual-regression.mjs';
if (!process.argv.includes('--live')) throw new Error('Use --live for one paid visual review');
const root = path.resolve('bench/edit-route-flash-35-2026-10-30'), projectsDir = path.join(root, 'projects');
const sourceRoot = path.resolve('bench/recheck-2026-10-30T09-25-08-pipeline/projects'), sourceId = '20261030-100600-video-45-giay-gioi-thieu-may-loc-khong-k';
const beforeId = 'case-2-before-review', afterId = 'case-2-route-1';
if (!fs.existsSync(path.join(projectsDir, beforeId))) fs.cpSync(path.join(sourceRoot, sourceId), path.join(projectsDir, beforeId), { recursive: true });
const cfg = loadConfig({ projectsDir }); cfg.router = { ...cfg.router, callTimeoutMs: 120000 };
const instruction = 'Điều chỉnh bố cục cảnh 1 để chữ dễ đọc hơn, giữ nguyên nội dung và phong cách.';
const row = { id: afterId, started: new Date().toISOString(), pass: false };
try {
  const old = fs.readFileSync(path.join(projectsDir, beforeId, 'body.js'), 'utf8'), next = fs.readFileSync(path.join(projectsDir, afterId, 'body.js'), 'utf8');
  guardVisualPatch(old, next, [{ scene: 1 }]); guardSceneText(old, next, 0, instruction);
  const baseline = await validateProject(cfg, beforeId), candidate = await validateProject(cfg, afterId);
  row.baselineOk = baseline.ok; row.technicalPass = candidate.ok; row.layoutRegressions = compareEditVisualWarnings(baseline.warns, candidate.warns).regressions;
  if (!baseline.ok || !candidate.ok || row.layoutRegressions.length) throw new Error('Technical/layout check failed');
  const before = await captureEditScene(cfg, beforeId, 0), after = await captureEditScene(cfg, afterId, 0), critic = await resolveModelFor(cfg, 'critic'), start = Date.now();
  const result = await chat(cfg, { messages: editVisionMessages(instruction, before, after), model: critic, maxTokens: 2048, maxStreamBytes: 8192, retries: 0 });
  row.critic = critic; row.seconds = (Date.now() - start) / 1000; row.usage = result.usage; row.visual = parseEditVision(result.text); row.pass = !row.visual.regression;
} catch (error) { row.error = error.message; if (error.usage) row.usage = error.usage; }
row.finished = new Date().toISOString(); fs.writeFileSync(path.join(root, 'case-2-review-after-fix.json'), JSON.stringify(row, null, 2)); console.log(JSON.stringify(row));
