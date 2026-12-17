import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { canvasFor } from '../src/validate.mjs';
const root = path.resolve('bench/edit-real-ab-2026-10-30'), id = 'case-9-scene';
const cfg = loadConfig({ projectsDir: path.join(root, 'projects') });
const canvas = canvasFor(path.join(cfg.projectsDir, id)), server = await startStaticServer(cfg), browser = await launchBrowser(cfg), rows = [];
try {
  for (const target of [240, 640]) for (let run = 0; run < 3; run++) {
    const scale = Math.min(1, target / Math.max(canvas.CW, canvas.CH)), w = Math.round(canvas.CW * scale), h = Math.round(canvas.CH * scale);
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = []; page.on('response', response => { if (response.url().includes('timeline.json') && !response.ok()) errors.push(`timeline HTTP ${response.status()}`); });
    await page.goto(pageUrl(server.base, id, { w, h }, cfg)); await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    const data = await page.evaluate(async () => {
      if (window.__error) throw new Error(window.__error);
      const p = window.__p, samples = [];
      for (const f of [.35, .75]) {
        const frame = Math.round((p.starts[0] + p.proj.SCENES[0].dur * f) * p.fps), at = frame / p.fps;
        const jpeg = await window.__frame(frame, false);
        const cues = p._captionCues || p.timeline?.vo || [];
        const cue = [...cues].reverse().find(v => at >= v.t - .04);
        samples.push({ at, caption: cue && at <= cue.t + cue.d + .3 ? cue.x : null, jpeg });
      }
      return { vo: p.timeline?.vo?.length || 0, fps: p.fps, fontOk: p.fontOk, samples };
    });
    for (let i = 0; i < data.samples.length; i++) {
      const sample = data.samples[i], bytes = Buffer.from(sample.jpeg, 'base64');
      if (!run) fs.writeFileSync(path.join(root, `diagnostic-${target}-${i + 1}.jpg`), bytes);
      delete sample.jpeg; sample.sha256 = createHash('sha256').update(bytes).digest('hex');
    }
    rows.push({ target, run, ...data, errors }); await page.close();
  }
} finally { await browser.close(); await server.close(); }
fs.writeFileSync(path.join(root, 'render-diagnostic.json'), JSON.stringify(rows, null, 2));
console.log(JSON.stringify(rows));
