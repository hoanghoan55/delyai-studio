import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { validateProject } from '../src/validate.mjs';
const root = path.resolve('bench/edit-real-ab-2026-10-30'), projectsDir = path.join(root, 'projects');
const cfg = loadConfig({ projectsDir });
const ids = ['audit-1-project', 'audit-4-project'], rows = [];
for (const id of ids) {
  for (let run = 0; run < 3; run++) {
    const start = Date.now();
    const rep = await validateProject(cfg, id);
    rows.push({ id, run, ok: rep.ok, errors: rep.errors, scenes: rep.motionAudit?.scenes, seconds: (Date.now() - start) / 1000 });
    console.log(JSON.stringify(rows.at(-1)));
  }
}
fs.writeFileSync(path.join(root, 'validator-repeat-diagnostic.json'), JSON.stringify(rows, null, 2));
