import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTemplate, listTemplates, validateTemplateInputs } from '../src/templates/catalog.mjs';
import { compileTemplateScenes } from '../src/templates/scene-kit.mjs';
import { Agent, normalizeStoryboard } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { makeHeader } from '../src/timeline.mjs';
import { launchBrowser, pageUrl, startStaticServer } from '../src/browser.mjs';
import { ProjectCollections } from '../src/project-collections.mjs';
import { startServer } from '../src/server.mjs';

const templates = listTemplates();
assert.deepEqual(templates.map(t => t.id), ['repo-intro', 'comparison']);
assert.equal(getTemplate('comparison', 1).compiler, 'comparison-v1');
assert.equal(getTemplate('comparison', 2), null);

const repo = getTemplate('repo-intro', 1);
assert.equal(validateTemplateInputs(repo, { url: 'https://github.com/acme/widget' }).ok, true);
assert.equal(validateTemplateInputs(repo, { description: 'Tool for teams' }).ok, true);
assert.equal(validateTemplateInputs(repo, {}).ok, false);

const comparison = getTemplate('comparison', 1);
const required = { optionA: 'Haiku', optionB: 'Model B', criteria: 'Chi phí, tốc độ' };
assert.equal(validateTemplateInputs(comparison, required).ok, true);
assert.equal(validateTemplateInputs(comparison, { ...required, optionA: '' }).ok, false);
assert.equal(validateTemplateInputs(comparison, { ...required, sources: 'x'.repeat(1001) }).ok, false);

const storyboard = { scenes: [
  { name: 'Mở bài', templateType: 'hook', visual: 'Câu hỏi chọn lựa', templateProps: { headline: 'Chọn model nào?' } },
  { name: 'Đối chiếu', templateType: 'compare', visual: 'Hai phương án', templateProps: {
    headline: 'So sánh theo workload', leftLabel: 'Haiku', rightLabel: 'Model B',
    leftPoints: ['Chi phí thấp', 'Nhanh'], rightPoints: ['Nhiều tính năng'], verdict: 'Phụ thuộc workload',
  } },
  { name: 'Bằng chứng', templateType: 'proof', visual: 'Nguồn giá và tốc độ', templateProps: { headline: 'Đo trên cùng tác vụ', stat: '$1', label: 'mỗi đơn vị' } },
  { name: 'Kết luận', templateType: 'close', visual: 'Thử nghiệm', templateProps: { headline: 'Tự đo trước khi chọn', cta: 'Chạy thử trên workload của bạn' } },
] };
const timeline = { scenes: [{ dur: 3 }, { dur: 6 }, { dur: 4 }, { dur: 3 }] };
const normalized = normalizeStoryboard({ ...storyboard, scenes: storyboard.scenes.map(scene => ({ ...scene, lines: [{ text: 'Narration' }] })) }, { fonts: ['Be Vietnam Pro'], language: 'vi' });
assert.deepEqual(normalized.scenes[1].templateProps.leftPoints, ['Chi phí thấp', 'Nhanh']);
assert.equal(normalized.scenes[1].templateProps.verdict, 'Phụ thuộc workload');
const body = compileTemplateScenes(storyboard, timeline, comparison);
assert.match(body, /function s2\(t\)/);
assert.match(body, /Haiku/); assert.match(body, /Model B/); assert.match(body, /Chi phí thấp/);
assert.match(body, /Phụ thuộc workload/);
assert.match(body, /const SCENES=/);
assert.throws(() => compileTemplateScenes({ scenes: storyboard.scenes.slice(0, 1) }, timeline, comparison), /không khớp/);
assert.throws(() => compileTemplateScenes({ scenes: [{ ...storyboard.scenes[0], templateType: 'unknown' }, ...storyboard.scenes.slice(1)] }, timeline, comparison), /không hỗ trợ/);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const template of templates) {
  for (const asset of [template.poster, template.preview, template.previewVideo].filter(Boolean)) {
    assert.ok(fs.existsSync(path.join(root, 'web/public', asset.replace(/^\/app\//, ''))), `${template.id} local preview asset exists: ${asset}`);
  }
}
const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'template-browser-'));
const cfg = { ...loadConfig(), root, projectsDir, port: 0, host: '127.0.0.1' };
const agent = new Agent(cfg), collections = new ProjectCollections(agent);
const project = collections.create('Template test project');
const pinnedVideo = collections.createVideo(project.id, { brief: 'Compare models for API cost planning', duration: 30,
  templateRef: { id: 'comparison', version: 1 }, templateInputs: { ...required, sources: 'https://example.com/pricing' } });
const pinned = agent.meta(pinnedVideo);
assert.deepEqual(pinned.templateSnapshot, { id: 'comparison', version: 1, compiler: 'comparison-v1', sceneTypes: comparison.sceneTypes });
assert.equal(pinned.templateInputs.optionA, 'Haiku');
assert.ok(pinned.brief.includes('Tiêu chí cần so sánh: Chi phí, tốc độ'));
assert.ok(pinned.brief.includes('Nguồn hoặc URL tham khảo: https://example.com/pricing'));
assert.equal(fs.existsSync(path.join(agent.dir(pinnedVideo), 'out.mp4')), false, 'creating a template draft does not render or charge');
const apiServer = await startServer(cfg);
try {
  const base = `http://127.0.0.1:${apiServer.address().port}`;
  const response = await fetch(`${base}/api/templates`);
  assert.equal(response.status, 200);
  const exposed = await response.json();
  assert.ok(exposed.some(t => t.id === 'comparison' && t.inputs.some(field => field.id === 'optionA' && field.required)));
} finally { await new Promise(resolve => apiServer.close(resolve)); }
const id = 'comparison-preview-test', dir = path.join(projectsDir, id);
fs.mkdirSync(dir);
const renderTimeline = { bpm: 120, bar: 2, fps: 30, duration: 16, vo: [], sharedDesign: { version: 0, visual: {
  font: 'Arial', palette: { ink: '#101927', paper: '#F5F7FA', accent1: '#36D1C4', accent2: '#FF765D', accent3: '#A7B6FF' },
} }, scenes: [0, 3, 9, 13].map((start, i) => ({ start, dur: [3, 6, 4, 3][i], bars: [1, 3, 2, 2][i], name: `s${i + 1}` })) };
const header = makeHeader({ title: 'Comparison test', font: 'Arial', tl: renderTimeline });
fs.writeFileSync(path.join(dir, 'project.js'), `${header}\n${compileTemplateScenes(storyboard, renderTimeline, comparison)}`);
const server = await startStaticServer(cfg), browser = await launchBrowser(cfg);
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  for (const [width, height] of [[640, 360], [360, 640], [500, 500]]) {
    await page.setViewportSize({ width, height });
    await page.goto(pageUrl(server.base, id, { w: width, h: height, notl: 1 }));
    await page.waitForFunction(() => window.__ready || window.__error);
    assert.equal(await page.evaluate(() => window.__error || null), null);
    const portrait = height > width;
    const panels = await page.evaluate(({ width, height, portrait }) => {
      window.__frame(120, true); const ctx = window.__p.canvas.getContext('2d');
      const pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
      return portrait ? [pixel(width * .6, height * .28), pixel(width * .6, height * .61)]
        : [pixel(width * .3, height * .35), pixel(width * .72, height * .45)];
    }, { width, height, portrait });
    assert.deepEqual(panels, [[16, 25, 39, 255], [16, 25, 39, 255]], `both comparison panels render at ${width}x${height}`);
  }
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto(pageUrl(server.base, id, { w: 640, h: 360, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error);
  assert.equal(await page.evaluate(() => window.__error || null), null);
  const frameA = await page.evaluate(() => window.__frame(120, true));
  await page.evaluate(() => window.__frame(360, true));
  const frameB = await page.evaluate(() => window.__frame(120, true));
  assert.equal(frameA, frameB, 'the comparison scene is deterministic after seeking backward');
  const previewDuration = await page.evaluate(async () => {
    const video = document.createElement('video'); video.muted = true; video.playsInline = true;
    video.src = '/app/templates/comparison/preview.webm'; document.body.append(video);
    await new Promise((resolve, reject) => { video.onloadedmetadata = resolve; video.onerror = () => reject(new Error('Comparison preview could not be decoded')); });
    await video.play(); video.pause(); return video.duration;
  });
  assert.ok(previewDuration >= 4 && previewDuration <= 7, `hover preview duration ${previewDuration}`);
  await page.close();
} finally {
  await browser.close(); await server.close(); fs.rmSync(projectsDir, { recursive: true, force: true });
}

console.log('✔ Catalog, schema validation, comparison scene codegen, real Chromium pixels and seek determinism');
