import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { chat, resolveModelFor } from '../src/llm.mjs';
import { captureEditScene, editVisionMessages, parseEditVision } from '../src/edit-vision.mjs';

if (!process.argv.includes('--live')) throw new Error('Use --live for paid calls');
const root = path.resolve('bench/edit-clean-ten-2026-10-30');
const cfg = { ...loadConfig(), projectsDir: path.join(root, 'projects') };
cfg.router = { ...cfg.router, callTimeoutMs: 120000 };
const model = await resolveModelFor(cfg, 'critic');
const before = await captureEditScene(cfg, 'baseline-5', 0);
const after = await captureEditScene(cfg, 'case-5-scene', 0);
const rows = [];
for (const [name, second, expected] of [['unchanged', before, false], ['overlap', after, true]]) {
  const row = { name, model, expected, beforeBytes: Buffer.byteLength(before, 'base64'), afterBytes: Buffer.byteLength(second, 'base64') }, start = Date.now();
  try {
    const response = await chat(cfg, { model, messages: editVisionMessages('Điều chỉnh bố cục cảnh 1 để chữ dễ đọc hơn, giữ nguyên nội dung và phong cách.', before, second), maxTokens: 2048, maxStreamBytes: 8192, retries: 0 });
    row.usage = response.usage; row.result = parseEditVision(response.text); row.passed = row.result.regression === expected;
  } catch (error) { row.error = error.message; row.usage ||= error.usage || null; }
  row.seconds = (Date.now() - start) / 1000; rows.push(row);
  fs.writeFileSync(path.join(root, 'vision-overlap-control.json'), JSON.stringify(rows, null, 2)); console.log(JSON.stringify(row));
}
