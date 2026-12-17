// Offline prompt-size comparison using existing benchmark projects; does not call 9router.
import fs from 'node:fs';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';

const base = process.argv[2] || 'bench/recheck-2026-10-30T09-25-08-pipeline/projects';
const projectsDir = path.resolve(base);
const agent = new Agent({ projectsDir, router: { maxTokens: 8000 } });
const rows = [];
for (const id of fs.readdirSync(projectsDir)) {
  const dir = path.join(projectsDir, id);
  if (!['meta.json', 'body.js', 'header.js', 'timeline.json', 'storyboard.json'].every(name => fs.existsSync(path.join(dir, name)))) continue;
  try {
    const instruction = 'Điều chỉnh bố cục của cảnh để chữ dễ đọc hơn';
    const full = agent._prepareEdit(id, instruction, { kind: 'project' });
    const scoped = agent._prepareEdit(id, instruction, { kind: 'scene', sceneIndex: 0 });
    rows.push({ id, scope: scoped.scope.kind, fallback: scoped.reason || null, fullInputEstimate: full.estimate.inputTokens,
      sceneInputEstimate: scoped.estimate.inputTokens, reduction: 1 - scoped.estimate.inputTokens / full.estimate.inputTokens });
  } catch (error) { rows.push({ id, error: error.message }); }
}
const reductions = rows.filter(row => row.scope === 'scene').map(row => row.reduction).sort((a, b) => a - b);
const n = reductions.length, median = n ? (reductions[Math.floor((n - 1) / 2)] + reductions[Math.floor(n / 2)]) / 2 : null;
console.log(JSON.stringify({ mode: 'offline-utf8-estimate-not-provider-tokens', totalProjects: rows.length, scopedProjects: n, medianReduction: median, rows }, null, 2));
