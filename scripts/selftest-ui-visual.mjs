#!/usr/bin/env node
/* Cổng chống tái phát giao diện (spec 2026-10-19 Task 13).
 *
 *   node scripts/selftest-ui-visual.mjs [--update-baseline] [--only=studio|projects|collection|workspace]
 *
 * Dựng server thật trên web/dist, mở 4 màn hình ở 1440/768/390 bằng inspect.mjs, rồi:
 *   - FAIL nào là FAIL của CI, không có ngoại lệ;
 *   - WARN nào NHIỀU HƠN baseline trong docs/VALIDATION-UI.json thì cũng fail (hồi quy),
 *     WARN mới xuất hiện phải được giải trình bằng --allow-warn rồi mới chấp nhận.
 *
 * Lý do không chạy inspect.mjs trên web/dist tĩnh: UI đọc /api/projects, /api/templates và
 * /projects/<id>/*. Không có server thật thì 3 màn hình trong 4 sẽ đo được trạng thái lỗi, tức
 * baseline đóng băng sai thứ cần bảo vệ.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { startServer } from '../src/server.mjs';
import { ProjectCollections } from '../src/project-collections.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const hasFlag = n => args.includes('--' + n);
const only = (args.find(a => a.startsWith('--only=')) || '').split('=')[1] || null;
const allowWarn = (args.find(a => a.startsWith('--allow-warn=')) || '').split('=')[1] || '';
const allowedWarnIds = new Set(allowWarn.split(',').map(s => s.trim()).filter(Boolean));
const updateBaseline = hasFlag('update-baseline');

const DIST = path.join(root, 'web', 'dist');
if (!fs.existsSync(path.join(DIST, 'app.html'))) {
  console.error('✘ web/dist/app.html chưa có — chạy `npm run build` trước, cổng này đo BẢN DỰNG thật');
  process.exit(1);
}

/* inspect.mjs của skill design-taste-frontend nằm ngoài repo; nếu máy không có thì báo rõ thay vì
   im lặng xanh. */
const INSPECT = 'C:/Users/ADMIN/.agents/skills/design-taste-frontend/scripts/inspect.mjs';
if (!fs.existsSync(INSPECT)) {
  console.error('✘ Không thấy inspect.mjs ở ' + INSPECT);
  process.exit(1);
}

fs.mkdirSync(path.join(root, '.test-tmp'), { recursive: true });
const projectsDir = fs.mkdtempSync(path.join(root, '.test-tmp', 'ui-visual-'));
const cfg = { ...loadConfig(), projectsDir, port: 0, host: '127.0.0.1' };
const agent = new Agent(cfg);
const groups = new ProjectCollections(agent);

/* Hạt giống tối thiểu: 1 collection có 2 video (một video mới, một video đã xuất) để workspace
   không rơi vào trạng thái rỗng — trạng thái rỗng đo đẹp một cách dối. */
const collection = await groups.create('Bộ mẫu kiểm tra giao diện');
const vBuilt = await groups.createVideo(collection.id, { brief: 'Video đã dựng để đo giao diện', duration: 45, format: 'youtube' });
agent.saveMeta(vBuilt, { status: 'done', duration: 45, render: { width: 1920, height: 1080 } });

const app = await startServer(cfg);
const base = 'http://127.0.0.1:' + app.address().port;
const outRoot = path.join(root, '.test-tmp', 'ui-visual-out');

const SCREENS = [
  { id: 'studio', label: 'Studio / Kiem pha mau', url: base + '/', widths: '1440,768,390' },
  { id: 'projects', label: 'Project cua toi', url: base + '/?view=projects', widths: '1440,768,390' },
  { id: 'collection', label: 'Collection', url: base + '/?c=' + encodeURIComponent(collection.id), widths: '1440,768,390' },
  { id: 'workspace', label: 'Workspace video', url: base + '/?p=' + encodeURIComponent(vBuilt), widths: '1440,768,390' },
].filter(s => !only || only === s.id);

const runInspect = args => new Promise(resolve => {
  const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', d => { stdout += d; });
  child.stderr.on('data', d => { stderr += d; });
  child.on('error', error => resolve({ error, status: null, stdout, stderr }));
  child.on('close', status => resolve({ status, stdout, stderr }));
});

let exitCode = 0;
let broken = 0;
const results = [];
try {
  for (const s of SCREENS) {
    const out = path.join(outRoot, s.id);
    fs.rmSync(out, { recursive: true, force: true });
    const run = await runInspect([INSPECT, s.url, '--app', '--json', '--out', out, '--widths', s.widths]);
    if (run.error || run.status === null) {
      console.log('✘ ' + s.label + ' — inspect.mjs không chạy được: ' + (run.error ? run.error.message : 'bị giết, code ' + run.status));
      if (run.stderr) console.log('    ' + String(run.stderr).split('\n').slice(0, 6).join('\n    '));
      exitCode = 1;
      broken++;
      continue;
    }
    const reportPath = path.join(out, 'report.json');
    if (!fs.existsSync(reportPath)) {
      const err = String(run.stderr || '');
      const sandbox = /EPERM|operation not permitted/.test(err);
      console.log('✘ ' + s.label + ' — inspect.mjs không ghi report.json (exit ' + run.status + ')');
      if (sandbox) console.log('    sandbox chặn đọc cây thư mục ngoài workspace (EPERM lstat). Chạy lại với quyền ngoài sandbox:');
      if (sandbox) console.log('      node scripts/selftest-ui-visual.mjs --update-baseline');
      if (run.stdout) console.log('    ' + String(run.stdout).split('\n').slice(0, 8).join('\n    '));
      else if (run.stderr) console.log('    ' + err.split('\n').slice(0, 6).join('\n    '));
      exitCode = 1;
      broken++;
      continue;
    }
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    const findings = report.findings || [];
    const fails = findings.filter(f => f.level === 'FAIL');
    const warns = findings.filter(f => f.level === 'WARN');
    results.push({ id: s.id, label: s.label, url: s.url.replace(base, ''), fail: fails.length, warn: warns.length, warns: warns.map(w => w.id), exit: run.status });
    console.log((fails.length ? '✘' : '✔') + ' ' + s.label + ' — FAIL ' + fails.length + ' · WARN ' + warns.length + (warns.length ? ' (' + warns.map(w => w.id).join(', ') + ')' : ''));
    for (const f of fails) console.log('    FAIL ' + f.id + ' @' + f.width + ' — ' + f.message);
  }
} finally {
  await new Promise(r => app.close(r));
  fs.rmSync(projectsDir, { recursive: true, force: true });
}

const baselinePath = path.join(root, 'docs', 'VALIDATION-UI.json');
const totalFail = results.reduce((n, r) => n + r.fail, 0);
const totalWarn = results.reduce((n, r) => n + r.warn, 0);
const summary = { generatedAt: new Date().toISOString().slice(0, 10), inspector: 'design-taste-frontend/inspect.mjs --app', widths: [1440, 768, 390], screens: results, fail: totalFail, warn: totalWarn };

if (totalFail > 0) { console.log('\n✘ Cổng giao diện: ' + totalFail + ' FAIL. Sửa trước khi commit.'); exitCode = 1; }

if (updateBaseline) {
  /* Không được ghi baseline rỗng: một baseline đo từ 4 màn hình hỏng sẽ biến mọi hồi quy sau này
     thành "vẫn 0 WARN" và cổng sẽ im lặng đúng lúc nó cần kêu. */
  if (broken) { console.log('\n✘ Không ghi baseline: ' + broken + '/4 màn hình không đo được. Chạy ngoài sandbox rồi thử lại.'); process.exit(1); }
  fs.writeFileSync(baselinePath, JSON.stringify(summary, null, 2) + '\n');
  console.log('\n✔ Baseline đã ghi vào docs/VALIDATION-UI.json (FAIL ' + totalFail + ' · WARN ' + totalWarn + ')');
  if (totalFail > 0) exitCode = 1;
  process.exit(exitCode);
}

if (!fs.existsSync(baselinePath)) {
  console.log('\n✘ Chưa có docs/VALIDATION-UI.json. Chạy lần đầu ngoài sandbox:\n    npm run build\n    node scripts/selftest-ui-visual.mjs --update-baseline');
  process.exit(1);
}
const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));

let regress = 0;
for (const r of results) {
  const was = (baseline.screens || []).find(s => s.id === r.id);
  if (!was) { console.log('    · màn hình mới "' + r.id + '" chưa có trong baseline — cần chạy --update-baseline có chủ ý'); regress++; continue; }
  if (r.warn > was.warn) {
    const added = r.warns.filter(id => !(was.warns || []).includes(id));
    console.log('    hồi quy WARN ở "' + r.id + '": ' + was.warn + ' → ' + r.warn + (added.length ? ' (mới: ' + added.join(', ') + ')' : ''));
    for (const id of added) if (!allowedWarnIds.has(id)) regress++;
  }
}

if (regress > 0) { console.log('\n✘ Cổng giao diện: ' + regress + ' hồi quy WARN chưa được biện hóa. Sửa, hoặc giải trình bằng --allow-warn=<id> rồi --update-baseline.'); exitCode = 1; }
if (!exitCode) console.log('\n✔ Cổng giao diện xanh: FAIL ' + totalFail + ' · WARN ' + totalWarn + '.');
process.exit(exitCode);
