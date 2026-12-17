// Recheck baselines for early A/B rows; validate only isolated copies.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { validateProject } from '../src/validate.mjs';
import { compareEditVisualWarnings } from '../src/edit-visual-regression.mjs';
const root = path.resolve('bench/edit-real-ab-2026-10-30'), projectsDir = path.join(root, 'projects');
const source = path.resolve('bench/recheck-2026-10-30T09-25-08-pipeline/projects');
const file = path.join(root, 'results.json'), report = JSON.parse(fs.readFileSync(file, 'utf8'));
const cfg = loadConfig({ projectsDir });
for (const row of report.rows.filter(x => x.technicalPass && !Array.isArray(x.baselineWarnings))) {
  const id = `audit-${row.caseIndex + 1}-${row.variant}`, dir = path.join(projectsDir, id);
  if (!fs.existsSync(dir)) fs.cpSync(path.join(source, row.id), dir, { recursive: true });
  try {
    const baseline = await validateProject(cfg, id); row.auditBaselineTechnicalPass = baseline.ok;
    row.baselineWarnings = baseline.warns; row.layoutRegressions = compareEditVisualWarnings(baseline.warns, row.technicalWarnings).regressions;
    row.localGateWouldReject = row.layoutRegressions.length > 0;
  } catch (error) { row.auditError = error.message; }
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ caseIndex: row.caseIndex, variant: row.variant, baselineOk: row.auditBaselineTechnicalPass, regressions: row.layoutRegressions?.length, error: row.auditError }));
}
