// One opt-in, paid control case: the same untouched scene is supplied twice.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { chat, resolveModelFor } from '../src/llm.mjs';
import { captureEditScene, editVisionMessages, parseEditVision } from '../src/edit-vision.mjs';
import { launchBrowser } from '../src/browser.mjs';

if (!process.argv.includes('--live')) throw new Error('Use --live to make one paid call');
const projectsDir = path.resolve('bench/recheck-2026-10-30T09-25-08-pipeline/projects');
const cfg = loadConfig({ projectsDir });
cfg.router = { ...cfg.router, callTimeoutMs: 120000 };
const id = '20261030-092508-video-20-giay-gioi-thieu-den-ban-chong-c';
const model = await resolveModelFor(cfg, 'critic'), image = await captureEditScene(cfg, id, 0), regressionControl = process.argv.includes('--regression-control');
let after = image;
if (regressionControl) {
  const browser = await launchBrowser(cfg);
  try {
    const page = await browser.newPage();
    after = await page.evaluate(async base64 => {
      const image = new Image(); image.src = 'data:image/jpeg;base64,' + base64; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', .45).split(',')[1];
    }, image);
  } finally { await browser.close(); }
}
const result = { mode: regressionControl ? 'blank-image-vision-control' : 'same-image-vision-control', model, imageBytes: Buffer.byteLength(image, 'base64'), started: new Date().toISOString() };
const start = Date.now();
try {
  const response = await chat(cfg, { model, messages: editVisionMessages('Giữ nguyên cảnh.', image, after), maxTokens: 2048, maxStreamBytes: 8192, retries: 0 });
  result.usage = response.usage; result.reasoningChars = response.reasoning.chars;
  result.assessment = parseEditVision(response.text); result.controlPassed = result.assessment.regression === regressionControl;
} catch (error) { result.error = error.message; result.usage = error.usage || null; }
result.seconds = (Date.now() - start) / 1000; result.finished = new Date().toISOString();
fs.writeFileSync(regressionControl ? 'bench/edit-vision-blank-control-2026-10-30.json' : 'bench/edit-vision-control-2026-10-30.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
