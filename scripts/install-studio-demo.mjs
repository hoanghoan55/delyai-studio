import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, ROOT } from '../src/config.mjs';
const cfg = loadConfig();
for (const [id, file, title, duration] of [
  ['creative-cafe', 'creative_cafe.js', 'Một khoảng nghỉ thơm — Three.js / GSAP', 15],
  ['creative-dna', 'creative_dna.js', 'DNA — khoa học / Three.js / SVG', 12],
]) {
  const dir = path.join(cfg.projectsDir, id); fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, 'project.js'))) fs.copyFileSync(path.join(ROOT, 'examples', file), path.join(dir, 'project.js'));
  if (!fs.existsSync(path.join(dir, 'meta.json'))) fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ id, title, duration, format: 'youtube', status: 'imported', standalone: true, versions: 1, createdAt: new Date().toISOString() }, null, 2));
  console.log(`Demo ${id}: node bin/motion-agent.mjs render ${id}`);
}
