import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { startServer } from '../src/server.mjs';

const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-edit-ui-'));
const cfg = loadConfig({ projectsDir, host: '127.0.0.1', port: 0, userEditTokenBudget: 0, sceneEditScopedEnabled: true });
const agent = new Agent(cfg), id = agent.create('Scene edit UI'), dir = agent.dir(id);
const body = "function s1(t) { return 'old'; }\nconst SCENES = [{dur:2, draw:s1}];\nfunction score(K) {}";
for (const [file, data] of Object.entries({ 'project.js': body, 'body.js': body, 'header.js': '',
  'storyboard.json': JSON.stringify({ scenes: [{ name: 'Intro', visual: 'Một cảnh', lines: [] }], palette: {}, font: 'Arial' }),
  'timeline.json': JSON.stringify({ scenes: [{ start: 0, dur: 2, bars: 1 }], vo: [] }) })) fs.writeFileSync(path.join(dir, file), data);
const server = await startServer(cfg);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/?p=${encodeURIComponent(id)}`);
  await page.locator('#panel-tab-storyboard').click();
  await page.locator('.scene-h').first().click();
  await page.locator('#msg').fill('Dời tiêu đề lên trên');
  await page.getByRole('button', { name: 'Ước tính sửa cảnh' }).click();
  await page.getByText('Đã lưu yêu cầu.', { exact: false }).waitFor();
  assert.match(await page.locator('.edit-budget-card').innerText(), /Giới hạn chỉnh sửa tự động cho video này đã đạt mức tối đa/);
  assert.equal(agent.meta(id).editBudget.pending.instruction, 'Dời tiêu đề lên trên');
  let submitted;
  await page.route(/\/api\/projects\/[^/]+\/edit$/, async route => {
    submitted = route.request().postDataJSON();
    await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ id, status: 'started' }) });
  });
  await page.getByRole('button', { name: /Mở rộng giới hạn chỉnh sửa lần này/ }).click();
  assert.ok(submitted.extraTokens > 0); assert.equal(submitted.scope.sceneIndex, 0);
  await page.reload();
  await page.getByText('Yêu cầu sửa đã lưu:', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Xóa yêu cầu' }).click();
  await page.getByText('Yêu cầu sửa đã lưu:', { exact: false }).waitFor({ state: 'detached' });
  assert.equal(agent.meta(id).editBudget.pending, null);
  assert.equal(fs.readFileSync(path.join(dir, 'project.js'), 'utf8'), body);
  console.log('Scene edit UI preflight and pending-request recovery passed');
} finally {
  await browser.close(); await new Promise(resolve => server.close(resolve)); fs.rmSync(projectsDir, { recursive: true, force: true });
}
