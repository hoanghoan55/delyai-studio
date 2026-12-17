import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { validateProject } from '../src/validate.mjs';
const root = path.resolve('bench/edit-real-ab-2026-10-30'), projectsDir = path.join(root, 'projects'), cfg = loadConfig({ projectsDir });
const ids = ['audit-1-project', 'audit-1-scene', 'audit-4-project', 'audit-4-scene'], rows = [];
for (let run = 0; run < 3; run++) {
  const results = await Promise.all(ids.map(async id => {
    const start = Date.now();
    try {
      const rep = await validateProject(cfg, id);
      return { id, run, ok: rep.ok, errors: rep.errors, scenes: rep.motionAudit?.scenes, seconds: (Date.now() - start) / 1000 };
    } catch (error) { return { id, run, error: error.message }; }
  }));
  rows.push(...results); console.log(JSON.stringify(results.map(({ id, run, ok, errors, error }) => ({ id, run, ok, errors, error }))));
  fs.writeFileSync(path.join(root, 'validator-parallel-diagnostic.json'), JSON.stringify(rows, null, 2));
}
