import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { validateProject } from '../src/validate.mjs';
const base = path.resolve('bench/edit-real-ab-2026-10-30/projects'), candidate = path.resolve('bench/edit-route-flash-35-2026-10-30/projects');
const pairs = [{ root: base, id: 'audit-4-project', name: 'before' }, { root: candidate, id: 'case-2-route-1', name: 'after' }], rows = [];
for (let run = 0; run < 3; run++) for (const item of pairs) {
  const result = await validateProject(loadConfig({ projectsDir: item.root }), item.id);
  const row = { run, name: item.name, ok: result.ok, warnings: result.warns.filter(x => /cảnh 9.*ĐÈ NHAU/i.test(x)) };
  rows.push(row); console.log(JSON.stringify({ run, name: item.name, ok: row.ok, count: row.warnings.length }));
}
fs.writeFileSync(path.resolve('bench/edit-route-flash-35-2026-10-30/warning-repeat-after-fix.json'), JSON.stringify(rows, null, 2));
