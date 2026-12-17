import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { validateProject } from '../src/validate.mjs';
import { pacingReport, speechRateOf } from '../src/timeline.mjs';

const cfg = loadConfig();
const report = [];
for (const prefix of ['20261014-182347', '20261014-182850', '20261014-183241']) {
  const id = fs.readdirSync(cfg.projectsDir).find(x => x.startsWith(prefix));
  if (!id) { report.push({ prefix, missing: true }); continue; }
  // Validate a disposable copy: the validator writes previews and cue sheets.
  const tempId = 'phase-a-audit-' + prefix, dir = path.join(cfg.projectsDir, tempId);
  if (fs.existsSync(dir)) throw new Error('Audit destination already exists: ' + dir);
  fs.cpSync(path.join(cfg.projectsDir, id), dir, { recursive: true });
  try {
    const sb = JSON.parse(fs.readFileSync(path.join(dir, 'storyboard.json')));
    const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json')));
    const validation = await validateProject(cfg, tempId);
    report.push({ id, pacing: pacingReport(tl, { creative: sb.creative }), speechRate: speechRateOf(sb, tl),
      validation, mp4Exists: fs.existsSync(path.join(dir, 'out.mp4')) });
    console.log(id + ': technical=' + validation.ok + ', pacing=' + report.at(-1).pacing.ok);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const label = process.argv[2] || 'after';
if (!/^[a-z-]+$/.test(label)) throw new Error('Invalid report label');
fs.mkdirSync(path.join(cfg.root, 'bench'), { recursive: true });
fs.writeFileSync(path.join(cfg.root, 'bench', `phase-a-${label}.json`), JSON.stringify(report, null, 2));
