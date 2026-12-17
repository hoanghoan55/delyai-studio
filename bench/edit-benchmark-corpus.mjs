import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';

const root = path.resolve('bench/edit-clean-ten-2026-10-30'), projectsDir = path.join(root, 'projects');
const cfg = { ...loadConfig(), projectsDir }, agent = new Agent(cfg), run = promisify(execFile);
const candidates = [
  'bench/visual-quality-model-smoke/20261022-094937-visual-quality-real-model-smoke',
  'bench/visual-quality-model-smoke-2/20261022-104610-atlas-visual-quality-smoke',
  'bench/edit-real-ab-2026-10-30/projects/audit-4-project',
];
const rows = [];
for (const source of candidates) {
  const id = JSON.parse(fs.readFileSync(path.join(source, 'meta.json'))).id, copyId = `corpus-baseline-${rows.length + 1}`, target = path.join(projectsDir, copyId);
  if (fs.existsSync(target)) throw new Error(`Copy exists: ${target}`);
  fs.cpSync(source, target, { recursive: true, filter: file => { const rel = path.relative(source, file); return !rel || !['history', 'llm', 'critic', 'out.mp4', 'preview.jpg', 'edit-evidence'].includes(rel.split(path.sep)[0]); } });
  const row = { id, source, baselineId: copyId };
  try {
    if (agent._prepareEdit(copyId, 'Điều chỉnh bố cục, giữ nguyên nội dung', { kind: 'scene', sceneIndex: 0 }).scope.kind !== 'scene') throw new Error('Scene extraction unavailable');
    const { stdout } = await run(process.execPath, ['bench/edit-clean-validate.mjs', projectsDir, copyId], { timeout: 45000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
    const line = stdout.split(/\r?\n/).findLast(s => s.startsWith('BENCH_VALIDATE_JSON='));
    if (!line) throw new Error('Missing validator result');
    const v = JSON.parse(line.slice('BENCH_VALIDATE_JSON='.length));
    if (!v.ok) throw new Error((v.errors || []).slice(0, 2).join('; '));
    row.baselineWarnings = v.warns; row.accepted = true;
  } catch (error) { row.accepted = false; row.error = error.message; }
  rows.push(row); fs.writeFileSync(path.join(root, 'corpus-baselines.json'), JSON.stringify(rows, null, 2)); console.log(JSON.stringify(row));
  if (row.accepted) break;
}
