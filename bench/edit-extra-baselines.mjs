import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';

const cfg = loadConfig(), root = path.resolve('bench/edit-clean-ten-2026-10-30');
const dest = path.join(root, 'projects'), agent = new Agent({ ...cfg, projectsDir: dest });
const prior = JSON.parse(fs.readFileSync(path.join(root, 'results.json'), 'utf8'));
const known = new Set([...prior.cases, ...prior.excluded].map(x => x.id));
const needed = ['meta.json', 'body.js', 'header.js', 'timeline.json', 'storyboard.json', 'project.js'];
const attempts = [], run = promisify(execFile);
for (const id of fs.readdirSync(cfg.projectsDir).sort()) {
  const src = path.join(cfg.projectsDir, id);
  if (known.has(id) || !needed.every(x => fs.existsSync(path.join(src, x)))) continue;
  let meta, timeline;
  try { meta = JSON.parse(fs.readFileSync(path.join(src, 'meta.json'))); timeline = JSON.parse(fs.readFileSync(path.join(src, 'timeline.json'))); } catch { continue; }
  if (meta.validation?.ok || !timeline.scenes?.length || Number(timeline.dur || meta.validation?.dur || 0) > 60) continue;
  const copyId = `extra-baseline-${attempts.length + 1}`, target = path.join(dest, copyId);
  if (fs.existsSync(target)) throw new Error(`Benchmark copy exists: ${target}`);
  fs.cpSync(src, target, { recursive: true, filter: file => { const rel = path.relative(src, file); return !rel || !['history', 'llm', 'critic', 'out.mp4', 'preview.jpg', 'edit-evidence'].includes(rel.split(path.sep)[0]); } });
  try {
    if (agent._prepareEdit(copyId, 'Điều chỉnh bố cục, giữ nguyên nội dung', { kind: 'scene', sceneIndex: 0 }).scope.kind !== 'scene') throw new Error('Scene extraction unavailable');
    const { stdout } = await run(process.execPath, ['bench/edit-clean-validate.mjs', dest, copyId], { timeout: 45000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
    const line = stdout.split(/\r?\n/).findLast(s => s.startsWith('BENCH_VALIDATE_JSON='));
    if (!line) throw new Error('Missing validator result');
    const v = JSON.parse(line.slice('BENCH_VALIDATE_JSON='.length));
    if (!v.ok) throw new Error((v.errors || []).slice(0, 2).join('; '));
    attempts.push({ id, baselineId: copyId, baselineWarnings: v.warns, accepted: true });
  } catch (error) { attempts.push({ id, baselineId: copyId, accepted: false, error: error.message }); }
  fs.writeFileSync(path.join(root, 'extra-baselines.json'), JSON.stringify(attempts, null, 2));
  console.log(JSON.stringify(attempts.at(-1)));
  if (attempts.at(-1).accepted) break;
}
