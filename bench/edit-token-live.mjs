// Paid, opt-in A/B benchmark. Reads old projects and never writes to them.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { Agent, looksLikeCode } from '../src/agent.mjs';
import { chat, resolveModelFor } from '../src/llm.mjs';
import { applyPatches } from '../src/patch.mjs';
import { guardVisualPatch } from '../src/review-loop.mjs';

if (!process.argv.includes('--live')) throw new Error('Use --live to run paid model calls');
const limitAt = process.argv.indexOf('--limit'), limit = limitAt >= 0 ? Number(process.argv[limitAt + 1]) : 10;
const variantAt = process.argv.indexOf('--variant'), variants = variantAt >= 0 ? [process.argv[variantAt + 1]] : ['project', 'scene'];
const effortAt = process.argv.indexOf('--reasoning-effort'), reasoningEffort = effortAt >= 0 ? process.argv[effortAt + 1] : undefined;
if (reasoningEffort && !['none', 'minimal', 'low', 'medium', 'high'].includes(reasoningEffort)) throw new Error('Invalid --reasoning-effort');
if (variants.some(variant => !['project', 'scene'].includes(variant))) throw new Error('Invalid --variant');
const outputAt = process.argv.indexOf('--output'), resultFile = path.resolve(outputAt >= 0 ? process.argv[outputAt + 1] : 'bench/edit-token-live-results.json');
const projectsDir = path.resolve('bench/recheck-2026-10-30T09-25-08-pipeline/projects');
const cfg = loadConfig({ projectsDir });
cfg.router = { ...cfg.router, callTimeoutMs: Math.min(cfg.router.callTimeoutMs || 180000, 180000) };
const agent = new Agent(cfg), model = await resolveModelFor(cfg, 'code');
const projects = fs.readdirSync(projectsDir).filter(id => ['meta.json', 'body.js', 'header.js', 'timeline.json', 'storyboard.json'].every(file => fs.existsSync(path.join(projectsDir, id, file))));
const cases = projects.map(id => ({ id, sceneIndex: 0 }));
if (projects.length) cases.push({ id: projects[0], sceneIndex: 1 });
const result = { mode: 'real-9router-prompt-ab-no-visual-review', model, started: new Date().toISOString(), rows: [] };
const save = () => fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
benchmark: for (const item of cases.slice(0, Math.max(0, limit))) {
  const instruction = `Điều chỉnh bố cục cảnh ${item.sceneIndex + 1} để chữ dễ đọc hơn, giữ nguyên nội dung và phong cách.`;
  for (const variant of variants) {
    const scope = variant === 'scene' ? { kind: 'scene', sceneIndex: item.sceneIndex } : { kind: 'project' };
    const prepared = agent._prepareEdit(item.id, instruction, scope);
    if (variant === 'project') prepared.messages[1].content += '\nChỉ trả JSON {"patches":[{"find":"đoạn nguyên văn","replace":"đoạn mới"}]}; không in toàn bộ code.';
    const start = Date.now();
    const row = { ...item, variant, actualScope: prepared.scope.kind, estimate: prepared.estimate, model, reasoningEffort: reasoningEffort || null };
    try {
      const r = await chat(cfg, { messages: prepared.messages, model, maxTokens: 4000, maxStreamBytes: 16000, reasoningEffort, retries: 0 });
      const patched = applyPatches(prepared.body, r.text);
      row.usage = r.usage; row.model = r.model; row.reasoningChars = r.reasoning.chars; row.outputChars = r.text.length; row.patchApplied = patched != null && looksLikeCode(patched);
      if (row.patchApplied) {
        try { guardVisualPatch(prepared.body, patched, [{ scene: item.sceneIndex + 1 }]); row.sceneOnly = true; }
        catch { row.sceneOnly = false; }
      }
    } catch (error) { row.error = error.message; row.errorCode = error.code || null; row.usage = error.usage || null; }
    row.seconds = (Date.now() - start) / 1000;
    result.rows.push(row); save(); console.log(JSON.stringify(row));
    // Never repeat paid calls after a failed/unknown response or an ignored output limit.
    if (row.error || !Number.isFinite(row.usage?.completion_tokens) || row.usage.completion_tokens > 4000) {
      result.stopped = 'Provider error, missing usage, or output exceeded the requested token limit';
      break benchmark;
    }
  }
}
result.finished = new Date().toISOString(); save();
