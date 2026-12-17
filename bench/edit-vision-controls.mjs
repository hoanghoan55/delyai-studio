// Ten paid visual controls over five distinct existing projects; never writes to them.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { chat, resolveModelFor } from '../src/llm.mjs';
import { captureEditScene, editVisionMessages, parseEditVision } from '../src/edit-vision.mjs';
import { launchBrowser } from '../src/browser.mjs';

if (!process.argv.includes('--live')) throw new Error('Use --live to make paid calls');
const projectsDir = path.resolve('bench/recheck-2026-10-30T09-25-08-pipeline/projects');
const cfg = loadConfig({ projectsDir }); cfg.router = { ...cfg.router, callTimeoutMs: 120000 };
const projects = fs.readdirSync(projectsDir).filter(id => ['meta.json', 'body.js', 'header.js', 'timeline.json', 'storyboard.json'].every(name => fs.existsSync(path.join(projectsDir, id, name))));
const model = await resolveModelFor(cfg, 'critic'), output = 'bench/edit-vision-controls-2026-10-30.json';
const report = process.argv.includes('--resume') && fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, 'utf8')) : { model, mode: 'five-projects-identical-and-black-controls', started: new Date().toISOString(), rows: [] };
if (report.model !== model) throw new Error('Cannot resume using a different model');
delete report.stopped; delete report.finished;
const save = () => fs.writeFileSync(output, JSON.stringify(report, null, 2));
const browser = await launchBrowser(cfg);
try {
  const page = await browser.newPage();
  benchmark: for (const id of projects) {
    if (report.rows.filter(row => row.variant).length >= 10) break;
    if (report.rows.some(row => row.id === id)) continue;
    let before;
    try { before = await captureEditScene(cfg, id, 0); }
    catch (error) { report.rows.push({ id, error: error.message }); save(); continue; }
    const black = await page.evaluate(async base64 => {
      const image = new Image(); image.src = 'data:image/jpeg;base64,' + base64; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', .45).split(',')[1];
    }, before);
    for (const variant of ['same', 'black']) {
      const row = { id, variant }, start = Date.now();
      try {
        const result = await chat(cfg, { model, messages: editVisionMessages('Giữ nguyên cảnh.', before, variant === 'same' ? before : black), maxTokens: 2048, maxStreamBytes: 8192, retries: 0 });
        row.usage = result.usage; row.assessment = parseEditVision(result.text); row.passed = row.assessment.regression === (variant === 'black');
      } catch (error) { row.error = error.message; row.usage = error.usage || null; }
      row.seconds = (Date.now() - start) / 1000; report.rows.push(row); save(); console.log(JSON.stringify(row));
      if (row.error || !Number.isFinite(row.usage?.completion_tokens) || row.usage.completion_tokens > 2048) { report.stopped = 'error, missing usage, or exceeded output limit'; break benchmark; }
    }
  }
} finally { await browser.close(); report.finished = new Date().toISOString(); save(); }
