import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { canvasFor } from '../src/validate.mjs';
import { assertRuntimeTimeline } from '../src/render-input-check.mjs';

const root = path.resolve('bench/edit-clean-ten-2026-10-30');
const report = JSON.parse(fs.readFileSync(path.join(root, 'results.json'), 'utf8'));
const cfg = { ...loadConfig(), projectsDir: path.join(root, 'projects') };
const out = path.join(root, 'visual-manual'); fs.mkdirSync(out, { recursive: true });
const server = await startStaticServer(cfg), browser = await launchBrowser(cfg);
try {
  for (const row of report.rows.filter(r => r.variant === 'scene' && r.accepted)) {
    for (const [label, id] of [['before', `baseline-${row.caseIndex + 1}`], ['after', `case-${row.caseIndex + 1}-scene`]]) {
      const { CW, CH } = canvasFor(path.join(cfg.projectsDir, id)), scale = Math.min(1, 640 / Math.max(CW, CH));
      const width = Math.round(CW * scale), height = Math.round(CH * scale);
      const page = await browser.newPage({ viewport: { width, height } });
      try {
        await page.goto(pageUrl(server.base, id, { w: width, h: height }, cfg));
        await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
        await assertRuntimeTimeline(page, path.join(cfg.projectsDir, id));
        const frames = await page.evaluate(async () => {
          if (window.__error) throw new Error(window.__error);
          const info = window.__info(); const result = [];
          for (const fraction of [.35, .75]) result.push(await window.__frame(Math.round((info.starts[0] + info.durs[0] * fraction) * info.fps), false));
          return result;
        });
        frames.forEach((frame, i) => fs.writeFileSync(path.join(out, `case-${row.caseIndex + 1}-${label}-${i + 1}.jpg`), Buffer.from(frame, 'base64')));
      } finally { await page.close(); }
    }
  }
} finally { await browser.close(); await server.close(); }
console.log('Manual-review frames captured at 640px');
