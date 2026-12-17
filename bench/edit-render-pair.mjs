import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { renderProject } from '../src/render.mjs';

const root = path.resolve('bench/edit-v2-2026-10-30'), projectsDir = path.join(root, 'projects');
const src = path.resolve('bench/edit-clean-ten-2026-10-30/projects/baseline-1'), copy = path.join(projectsDir, 'review-original-1');
if (fs.existsSync(copy)) throw new Error('Review copy already exists');
fs.cpSync(src, copy, { recursive: true, filter: file => { const rel = path.relative(src, file); return !rel || !['history', 'llm', 'critic', 'out.mp4', 'preview.jpg', 'edit-evidence'].includes(rel.split(path.sep)[0]); } });
const cfg = { ...loadConfig(), projectsDir }, rows = [];
for (const [label, id] of [['before', 'review-original-1'], ['after', 'replay-case-1-scene']]) {
  const out = path.join(root, `full-video-${label}.mp4`);
  if (fs.existsSync(out)) throw new Error(`Render already exists: ${out}`);
  const started = Date.now();
  try {
    const result = await renderProject(cfg, id, { width: 640, height: 360, fps: 24, out, loudnorm: false });
    rows.push({ label, result, elapsedSeconds: (Date.now() - started) / 1000 });
  } catch (error) { rows.push({ label, error: error.message, elapsedSeconds: (Date.now() - started) / 1000 }); }
  fs.writeFileSync(path.join(root, 'full-video-render.json'), JSON.stringify(rows, null, 2));
  console.log(JSON.stringify(rows.at(-1)));
}
