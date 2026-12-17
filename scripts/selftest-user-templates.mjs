import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';
import {
  extractUserVideoTemplate,
  compileUserTemplate,
  buildUserTemplateFillPrompt,
  parseUserTemplateFillResponse,
  UserTemplateStore,
} from '../src/user-templates.mjs';
import { loadConfig } from '../src/config.mjs';
import { makeHeader } from '../src/timeline.mjs';
import { validateProject } from '../src/validate.mjs';
import { launchBrowser, pageUrl, startStaticServer } from '../src/browser.mjs';
import { startServer } from '../src/server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDirs = [];
const makeTempDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

// Never touch production R2 during automated selftests
delete process.env.R2_ACCOUNT_ID;
delete process.env.R2_ACCESS_KEY_ID;
delete process.env.R2_SECRET_ACCESS_KEY;
delete process.env.R2_BUCKET;

let passed = 0;
const ok = (msg) => {
  console.log(`✔ ${msg}`);
  passed++;
};

try {
  // ── Test 1: AST Extraction, Scene Attribution & Slot Isolation ─────────────
  const sampleRichBody = `
function setup1(V) {
  V.kit.ui('s1-card', 'browser', {
    title: 'Doanh thu Q1 tăng vọt',
    subtitle: 'Báo cáo nội bộ 2026',
    items: ['Lợi nhuận ròng', 'Chi phí tối ưu'],
  });
}
function setup2(V) {
  V.model('coin-stack');
  V.kit.ui('s2-kpi', 'app', {
    title: 'Hiệu suất bán hàng',
    value: 250,
    unit: 'Đơn / ngày',
  });
}
function s1(t) {
  const w = R.W, h = R.H, p = Math.min(1, t / 0.8);
  bg(DK.tokens.ink);
  DK.badge('MỚI NHẤT', { x: w * 0.08, y: h * 0.12, w: w * 0.22, h: h * 0.07, alpha: p });
  DK.heading('Tăng trưởng đột phá', { x: w * 0.08, y: h * 0.28, w: w * 0.84, size: 62, color: '#F5F7FA' });
  V.kit.drawUI('s1-card', w * 0.08, h * 0.36, w * 0.84, h * 0.5, { t });
}
function s2(t) {
  const w = R.W, h = R.H;
  bg('#101927');
  R.ctx.fillStyle = DK.tokens.paper;
  R.ctx.font = '700 42px "Be Vietnam Pro"';
  R.ctx.fillText('Vươn tầm toàn cầu', w * 0.08, h * 0.2, w * 0.8);
  V.kit.drawUI('s2-kpi', w * 0.08, h * 0.32, w * 0.5, h * 0.45, { t });
}
const SCENES = [
  { dur: 3, draw: s1, name: 'Mở màn' },
  { dur: 3, draw: s2, name: 'Số liệu' },
];
function score(K) {}
`;

  const richSb = {
    title: 'Báo cáo Q1 2026',
    format: 'youtube',
    language: 'vi',
    duration: 6,
    palette: { ink: '#101927', paper: '#F5F7FA', accent1: '#36D1C4', accent2: '#FF765D', accent3: '#A7B6FF' },
    font: 'Be Vietnam Pro',
    scenes: [
      { name: 'Mở màn', dur: 3, lines: [{ text: 'Doanh thu quý một đạt mức kỷ lục mới trên toàn hệ thống.' }], render_plan: { engines: ['canvas2d'] } },
      { name: 'Số liệu', dur: 3, lines: [{ text: 'Tốc độ xử lý đạt hai trăm năm mươi đơn hàng mỗi ngày.' }], render_plan: { engines: ['canvas2d'] } },
    ],
  };

  const extracted = extractUserVideoTemplate({
    code: sampleRichBody,
    sb: richSb,
    tl: { duration: 6, scenes: [{ dur: 3 }, { dur: 3 }] },
    projectId: 'src-rich-1',
    name: 'Khuôn Báo Cáo 2026',
    ownerId: 'user-a',
    projectDir: root,
  });

  assert.equal(extracted.sceneGuides.length, 2, 'extracts both scenes');
  assert.ok(extracted.slots.some((s) => s.kind === 'text' && s.defaultValue === 'Doanh thu Q1 tăng vọt' && s.sceneIdx === 0), 'attributes setup1 V.kit.ui text to scene 0');
  assert.ok(extracted.slots.some((s) => s.kind === 'number' && s.defaultValue === 250 && s.sceneIdx === 1), 'extracts KPI number slot in scene 1');
  assert.ok(extracted.slots.some((s) => s.kind === 'model3d' && s.defaultValue === 'coin-stack' && s.sceneIdx === 1), 'extracts valid .glb model3d slot');
  assert.ok(extracted.slots.some((s) => s.kind === 'text' && s.defaultValue === 'Vươn tầm toàn cầu' && s.sceneIdx === 1), 'extracts ctx.fillText slot');
  assert.ok(!extracted.slots.some((s) => ['s1-card', 's2-kpi', '#101927', '#F5F7FA', '700 42px "Be Vietnam Pro"'].includes(String(s.defaultValue))), 'never captures technical keys, colors, or CSS font strings');

  const verticalSb = { ...richSb };
  delete verticalSb.format;
  const verticalTpl = extractUserVideoTemplate({
    code: sampleRichBody,
    sb: verticalSb,
    tl: { duration: 6, scenes: [{ dur: 3 }, { dur: 3 }] },
    meta: { format: 'tiktok' },
    projectId: 'src-vert-1',
    name: 'Khuôn Dọc Shorts',
    ownerId: 'user-a',
    projectDir: root,
  });
  assert.equal(verticalTpl.format, 'tiktok', 'preserves meta.format tiktok as canonical key');
  assert.equal(verticalTpl.storyboardSkeleton.format, 'tiktok', 'stores tiktok in storyboardSkeleton.format');
  assert.ok(verticalTpl.description.includes('9:16'), 'includes 9:16 ratio label in default template description');

  const modelSlot = extracted.slots.find((s) => s.kind === 'model3d');
  const kpiSlot = extracted.slots.find((s) => s.kind === 'number' && s.defaultValue === 250);
  const heroTitleSlot = extracted.slots.find((s) => s.defaultValue === 'Doanh thu Q1 tăng vọt');
  const compiledRich = compileUserTemplate({
    template: extracted,
    sb: { scenes: [{ label: 'Hook AI' }, { label: 'Bảo mật 3D' }] },
    tl: { scenes: [{ dur: 4.5 }, { dur: 4.2 }] },
    slotValues: {
      [heroTitleSlot.id]: 'Nền tảng AI Y Tế 2026',
      [kpiSlot.id]: 480,
      [modelSlot.id]: 'shield-check',
    },
    projectDir: root,
  });
  parse(compiledRich.code, { ecmaVersion: 'latest', sourceType: 'script' });
  assert.ok(compiledRich.code.includes('Nền tảng AI Y Tế 2026'), 'replaces UI text slot cleanly');
  assert.ok(compiledRich.code.includes('value: 480'), 'replaces KPI number slot cleanly');
  assert.ok(compiledRich.code.includes("'\"shield-check\"'".slice(1, -1)), 'replaces coin-stack with valid model3d shield-check');
  assert.ok(!compiledRich.code.includes('coin-stack'), 'removes replaced model3d defaultValue');
  assert.ok(compiledRich.code.includes('t = t * (3 / 4.5);'), 'injects proportional time scaling into s1(t)');
  assert.equal(compiledRich.stats.scaledScenes, 2, 'scales both scenes proportionally');

  // Regression: v4 runtime helpers (V.chart, type, txt, nfc + measureText lockstep, local helper T, animated counters, templateEvents)
  const v4TemplateCode = `
function setup(V) {
  V.chart('s1-speed', {
    type: 'bar',
    data: [{ label: 'Wi-Fi 6', value: 9.6 }, { label: 'Wi-Fi 7', value: 46 }],
    unit: 'Gbps lý thuyết',
    takeaway: 'Wi-Fi 7 nhanh gấp 5 lần',
    source: 'Số liệu phòng lab',
  });
}
function s1(t) {
  const ev = V.eventElapsed('s1-ev1a', t);
  const countP = Math.min(1, ev / 1.2);
  type('CON SỐ 1', W * 0.1, H * 0.2, { size: 28, color: '#ECFDF5' });
  const numStr = String(Math.round(46 * countP));
  txt(numStr, W * 0.1, H * 0.4, 90, '#10B981');
  txt(Math.round(60 * countP) + '%', W * 0.4, H * 0.4, 70, '#38BDF8');
  V.drawChart('s1-speed', { x: W * 0.5, y: H * 0.2, w: W * 0.4, h: H * 0.5, progress: countP });
}
function s2(t) {
  const T = (str, x, y) => {
    ctx.fillStyle = '#ECFDF5';
    ctx.fillText(nfc(str), x, y);
  };
  T('Ba băng tần', W * 0.1, H * 0.2);
  ctx.fillText(nfc('46'), W * 0.1, H * 0.5);
  const vw = ctx.measureText(nfc('46')).width;
  ctx.fillText(nfc('Gbps'), W * 0.1 + vw + 12, H * 0.5);
}
const SCENES = [
  { dur: 5, draw: s1, name: 'Cảnh 1' },
  { dur: 5, draw: s2, name: 'Cảnh 2' },
];
function score(K) {}
`;
  const v4Tpl = extractUserVideoTemplate({
    code: v4TemplateCode,
    sb: { title: 'V4 Metrics', format: 'youtube', duration: 10, scenes: [{}, {}] },
    tl: {
      duration: 10,
      scenes: [{ start: 0, dur: 5 }, { start: 5, dur: 5 }],
      events: [{ id: 's1-ev1a', scene: 0, t: 0.2, emphasis: true }],
    },
    meta: { format: 'youtube' },
    name: 'Khuôn V4',
    projectDir: root,
  });
  assert.ok(v4Tpl.slots.some((s) => s.sceneIdx === 0 && s.kind === 'text' && s.defaultValue === 'Wi-Fi 7 nhanh gấp 5 lần'), 'attributes V.chart takeaway to s1 via setup(V)');
  assert.ok(v4Tpl.slots.some((s) => s.sceneIdx === 0 && s.kind === 'text' && s.defaultValue === 'CON SỐ 1'), 'extracts type(...) text slot');
  assert.ok(v4Tpl.slots.some((s) => s.sceneIdx === 0 && s.kind === 'number' && s.role === 'counter' && s.defaultValue === 46), 'extracts animated counter number 46');
  assert.ok(v4Tpl.slots.some((s) => s.sceneIdx === 0 && s.kind === 'number' && s.role === 'counter' && s.defaultValue === 60), 'extracts inline counter number 60');
  assert.ok(v4Tpl.slots.some((s) => s.sceneIdx === 0 && s.kind === 'text' && s.role === 'unit' && s.defaultValue === '%'), 'extracts binary suffix unit %');
  assert.ok(v4Tpl.slots.some((s) => s.sceneIdx === 1 && s.kind === 'text' && s.defaultValue === 'Ba băng tần'), 'extracts local helper T(...) text slot');
  const v4LockstepSlot = v4Tpl.slots.find((s) => s.sceneIdx === 1 && s.kind === 'text' && s.defaultValue === '46');
  assert.equal(v4LockstepSlot?.occurrences?.length, 2, 'pairs ctx.fillText(nfc(46)) and ctx.measureText(nfc(46)) lockstep');
  assert.equal(v4Tpl.templateEvents?.length, 1, 'preserves semantic templateEvents from timeline');
  assert.equal(v4Tpl.templateEvents?.[0]?.id, 's1-ev1a', 'keeps event id for cloned timeline reconstruction');
  ok('AST extraction, multi-scene UI/model attribution, and proportional time-scaling pass');

  // ── Test 2: Real Chromium validateProject + Backward-Seek Pixel Determinism ──
  const canvasBody = `
function s1(t) {
  const w = R.W, h = R.H, p = Math.min(1, t / 1.2);
  bg('#090D16');
  DK.badge('PHÂN TÍCH', { x: w * 0.08, y: h * 0.14, w: w * 0.24, h: h * 0.085, alpha: p });
  DK.heading('Tiêu đề gốc cần thay', { x: w * 0.08, y: h * 0.36, w: w * 0.84, size: 54, color: '#F8FAFC' });
  DK.stat('120%', 'Tăng trưởng gốc', { x: w * 0.08, y: h * 0.56, w: w * 0.84, size: 80 });
}
function s2(t) {
  const w = R.W, h = R.H, p = Math.min(1, t / 1.0);
  bg('#0B1120');
  R.ctx.save();
  R.ctx.fillStyle = '#38BDF8';
  R.ctx.fillRect(w * 0.08, h * 0.22, w * 0.24 * Math.max(0.2, p), 8);
  R.ctx.fillStyle = '#F8FAFC';
  R.ctx.font = '700 44px "Be Vietnam Pro"';
  R.ctx.fillText('Kết luận gốc', w * 0.08, h * 0.45, w * 0.82);
  R.ctx.restore();
}
const SCENES = [
  { dur: 3, draw: s1, name: 'Mở đầu' },
  { dur: 3, draw: s2, name: 'Kết thúc' },
];
function score(K) {}
`;
  const tplCanvas = extractUserVideoTemplate({
    code: canvasBody,
    sb: {
      title: 'Canvas Source',
      format: 'youtube',
      language: 'vi',
      palette: { ink: '#F8FAFC', paper: '#0F172A', accent1: '#0284C7', accent2: '#22D3EE', accent3: '#94A3B8' },
      font: 'Be Vietnam Pro',
      scenes: [
        { name: 'Mở đầu', dur: 3, lines: [{ text: 'Cảnh một' }], render_plan: { engines: ['canvas2d'] } },
        { name: 'Kết thúc', dur: 3, lines: [{ text: 'Cảnh hai' }], render_plan: { engines: ['canvas2d'] } },
      ],
    },
    tl: { duration: 6, scenes: [{ dur: 3 }, { dur: 3 }] },
    projectId: 'canvas-src',
    name: 'Canvas Cloner',
    projectDir: root,
  });

  const valMap = {};
  for (const sl of tplCanvas.slots) {
    if (sl.defaultValue === 'PHÂN TÍCH') valMap[sl.id] = 'BẢO MẬT 2026';
    else if (sl.defaultValue === 'Tiêu đề gốc cần thay') valMap[sl.id] = 'Hệ thống AI Tự Động';
    else if (sl.defaultValue === '120%') valMap[sl.id] = '340%';
    else if (sl.defaultValue === 'Tăng trưởng gốc') valMap[sl.id] = 'Tốc độ triển khai';
    else if (sl.defaultValue === 'Kết luận gốc') valMap[sl.id] = 'Bắt đầu ngay hôm nay';
  }
  assert.equal(Object.keys(valMap).length, 5, 'found all 5 visible copy slots on Canvas2D scenes');

  const scaledTl = {
    bpm: 120,
    bar: 2,
    fps: 30,
    duration: 8.7,
    vo: [],
    sharedDesign: { version: 0, visual: tplCanvas.sharedDesignSnapshot },
    scenes: [
      { index: 0, name: 'Mở đầu mới', start: 0, dur: 4.5, bars: 2.25 },
      { index: 1, name: 'Kết thúc mới', start: 4.5, dur: 4.2, bars: 2.1 },
    ],
  };
  const compiledCanvas = compileUserTemplate({
    template: tplCanvas,
    sb: { scenes: [{ label: 'Mở đầu mới' }, { label: 'Kết thúc mới' }] },
    tl: scaledTl,
    slotValues: valMap,
    projectDir: root,
  });

  const valProjectsDir = makeTempDir('utpl-val-');
  const valCfg = { ...loadConfig(), root, projectsDir: valProjectsDir, port: 0, host: '127.0.0.1' };
  const valProjId = 'cloned-canvas-val';
  const valDir = path.join(valProjectsDir, valProjId);
  fs.mkdirSync(valDir, { recursive: true });
  const valHeader = makeHeader({
    title: 'Hệ thống AI Tự Động',
    font: 'Be Vietnam Pro',
    tl: scaledTl,
    format: 'youtube',
    creative: { planningVersion: 3, narration: 'none', voiceFraction: 0 },
    renderPlans: [{ engines: ['canvas2d'] }, { engines: ['canvas2d'] }],
  });
  fs.writeFileSync(path.join(valDir, 'timeline.json'), JSON.stringify(scaledTl, null, 2));
  fs.writeFileSync(path.join(valDir, 'header.js'), valHeader);
  fs.writeFileSync(path.join(valDir, 'body.js'), compiledCanvas.code);
  fs.writeFileSync(path.join(valDir, 'project.js'), `${valHeader}\n${compiledCanvas.code}\n`);

  const browser = await launchBrowser(valCfg);
  const staticSrv = await startStaticServer(valCfg);
  try {
    const rep = await validateProject(valCfg, valProjId, { browser, base: staticSrv.base });
    assert.equal(rep.ok, true, `Chromium validateProject failed: ${(rep.errors || []).join('; ')}`);
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.goto(pageUrl(staticSrv.base, valProjId, { w: 640, h: 360, notl: 1 }));
    await page.waitForFunction(() => window.__ready || window.__error);
    assert.equal(await page.evaluate(() => window.__error || null), null);
    const snapA = await page.evaluate(() => {
      window.__frame(45, true);
      return window.__p.canvas.toDataURL('image/png');
    });
    await page.evaluate(() => window.__frame(180, true));
    const snapB = await page.evaluate(() => {
      window.__frame(45, true);
      return window.__p.canvas.toDataURL('image/png');
    });
    assert.equal(snapA, snapB, 'cloned time-scaled video is 100% deterministic after backward seek');
    await page.close();
  } finally {
    await staticSrv.close();
    await browser.close();
  }
  ok('Chromium validateProject PASS and backward-seek pixel determinism verified');

  // ── Test 3: End-to-End HTTP Server + Zero Codegen LLM Calls ───────────────
  const mockLlmStats = { totalCalls: 0, slotFillCalls: 0, criticCalls: 0, codegenCalls: 0 };
  const mockRouter = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const reqJson = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    mockLlmStats.totalCalls++;
    const msgs = reqJson.messages || [];
    const textContent = msgs.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content || ''))).join('\n');
    const isSlotFill = textContent.includes('TEMPLATE SLOTS TO FILL');
    const isCritic = msgs.some((m) => Array.isArray(m.content) && m.content.some((p) => p?.type === 'image_url'))
      || /critic|chấm|khung hình/i.test(textContent);

    let payloadObj;
    if (isSlotFill) {
      mockLlmStats.slotFillCalls++;
      payloadObj = {
        title: 'AI Y Tế 2026',
        scenes: [
          { index: 0, label: 'Mở đầu AI', narration: '' },
          { index: 1, label: 'Chốt AI', narration: '' },
        ],
        slotValues: valMap,
      };
    } else if (isCritic) {
      mockLlmStats.criticCalls++;
      payloadObj = { pass: true, problems: [], summary: 'Visual clean' };
    } else {
      mockLlmStats.codegenCalls++;
      payloadObj = {};
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-utpl-mock',
      model: 'mock-model',
      choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(payloadObj) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 },
    }));
  });
  await new Promise((resolve) => mockRouter.listen(0, '127.0.0.1', resolve));
  const mockRouterPort = mockRouter.address().port;

  const rawLoadedCfg = loadConfig();
  for (const envKey of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'CLOUDFLARE_R2_BUCKET', 'CLOUDFLARE_ACCOUNT_ID']) {
    delete process.env[envKey];
  }
  const e2eDir = makeTempDir('utpl-e2e-');
  const e2eCfg = {
    ...rawLoadedCfg,
    root,
    projectsDir: e2eDir,
    port: 0,
    host: '127.0.0.1',
    pipelineBackgroundReview: false,
    autoVisualPatch: false,
    router: {
      ...rawLoadedCfg.router,
      url: `http://127.0.0.1:${mockRouterPort}/v1`,
      key: 'test-key',
      model: 'mock-model',
      maxTokens: 4000,
    },
  };

  // Seed a completed source project directly on disk to clone from
  const sourceId = '20261207-source-tpl-demo';
  const srcDir = path.join(e2eDir, sourceId);
  fs.mkdirSync(srcDir, { recursive: true });
  const srcSb = {
    title: 'Video Gốc Tỉ Đô',
    format: 'youtube',
    language: 'vi',
    duration: 6,
    palette: { ink: '#F8FAFC', paper: '#0F172A', accent1: '#0284C7', accent2: '#22D3EE', accent3: '#94A3B8' },
    font: 'Be Vietnam Pro',
    creative: { planningVersion: 3, narration: 'none', voiceFraction: 0 },
    scenes: [
      { name: 'Mở đầu', dur: 3, lines: [], render_plan: { engines: ['canvas2d'] } },
      { name: 'Kết thúc', dur: 3, lines: [], render_plan: { engines: ['canvas2d'] } },
    ],
  };
  const srcTl = {
    bpm: 120,
    bar: 2,
    fps: 30,
    duration: 6,
    vo: [],
    scenes: [
      { index: 0, name: 'Mở đầu', start: 0, dur: 3, bars: 1.5 },
      { index: 1, name: 'Kết thúc', start: 3, dur: 3, bars: 1.5 },
    ],
  };
  const srcHeader = makeHeader({
    title: srcSb.title,
    font: 'Be Vietnam Pro',
    tl: srcTl,
    format: 'youtube',
    creative: srcSb.creative,
    renderPlans: [{ engines: ['canvas2d'] }, { engines: ['canvas2d'] }],
  });
  fs.writeFileSync(path.join(srcDir, 'meta.json'), JSON.stringify({
    id: sourceId,
    title: srcSb.title,
    status: 'ready',
    format: 'youtube',
    duration: 6,
    noTts: true,
    createdAt: new Date().toISOString(),
  }, null, 2));
  fs.writeFileSync(path.join(srcDir, 'storyboard.json'), JSON.stringify(srcSb, null, 2));
  fs.writeFileSync(path.join(srcDir, 'timeline.json'), JSON.stringify(srcTl, null, 2));
  fs.writeFileSync(path.join(srcDir, 'header.js'), srcHeader);
  fs.writeFileSync(path.join(srcDir, 'body.js'), canvasBody);
  fs.writeFileSync(path.join(srcDir, 'project.js'), `${srcHeader}\n${canvasBody}\n`);

  const apiSrv = await startServer(e2eCfg);
  try {
    const apiBase = `http://127.0.0.1:${apiSrv.address().port}`;

    // 1. Save video as User Template via POST /api/user-templates
    const saveRes = await fetch(`${apiBase}/api/user-templates`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: sourceId, name: 'Khuôn Test E2E', description: 'Tự động trích xuất AST' }),
    });
    assert.equal(saveRes.status, 201, 'POST /api/user-templates returns 201');
    const savedPayload = await saveRes.json();
    const tplId = savedPayload.template?.id;
    assert.ok(tplId, 'returns new user template id');
    assert.equal(savedPayload.template.slotCount, 5);

    // 2. List & detail
    const listRes = await fetch(`${apiBase}/api/user-templates`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.ok(listJson.templates.some((t) => t.id === tplId), 'template appears in GET /api/user-templates');

    // 3. Clone new video via POST /api/chat with userTemplateId + strict mode
    const cloneRes = await fetch(`${apiBase}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        message: 'Nhân bản video giới thiệu Hệ thống AI Tự Động mới 2026',
        userTemplateId: tplId,
        userTemplateMode: 'strict',
        noTts: true,
        duration: 15,
        autoPilot: true,
      }),
    });
    assert.equal(cloneRes.status, 202, 'POST /api/chat clone accepted (202)');
    const { id: clonedId } = await cloneRes.json();
    assert.ok(clonedId && clonedId !== sourceId, 'creates distinct cloned project ID');

    // Wait for background build job + Chromium validation to complete
    let clonedMeta = null;
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const pRes = await fetch(`${apiBase}/api/projects/${encodeURIComponent(clonedId)}`);
      if (!pRes.ok) continue;
      const pJson = await pRes.json();
      const st = pJson.meta?.status;
      if (st === 'ready' || st === 'error' || st === 'needs_fix') {
        clonedMeta = pJson.meta;
        break;
      }
    }
    assert.ok(clonedMeta, 'cloned build finished within timeout');
    assert.equal(clonedMeta.status, 'ready', `cloned build failed: ${clonedMeta?.error || clonedMeta?.status}`);
    assert.equal(clonedMeta.validation?.ok, true, `cloned Chromium validation failed: ${(clonedMeta.validation?.errors || []).join('; ')}`);
    assert.equal(mockLlmStats.codegenCalls, 0, 'strict user template clone performs ZERO codegen LLM calls');
    assert.equal(mockLlmStats.slotFillCalls, 1, 'performs exactly 1 structured slot-fill LLM call');

    const clonedProjectJs = fs.readFileSync(path.join(e2eDir, clonedId, 'project.js'), 'utf8');
    assert.ok(clonedProjectJs.includes('Hệ thống AI Tự Động'), 'cloned project.js contains new headline');
    assert.ok(clonedProjectJs.includes('340%'), 'cloned project.js contains new KPI');
    assert.ok(!clonedProjectJs.includes('Tiêu đề gốc cần thay'), 'cloned project.js replaced original template text');

    // 4. Delete template & check prompt helpers too
    const delRes = await fetch(`${apiBase}/api/user-templates/${encodeURIComponent(tplId)}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const listAfterDel = await (await fetch(`${apiBase}/api/user-templates`)).json();
    assert.equal(listAfterDel.templates.some((t) => t.id === tplId), false, 'deleted template removed cleanly');

    // Check R2-compatible store summary & prompt response parser sanity
    const fillBuilt = buildUserTemplateFillPrompt({ template: extracted, brief: 'Video mới', noTts: false });
    assert.ok(fillBuilt.prompt.includes('TEMPLATE SLOTS TO FILL'));
    const parsedFill = parseUserTemplateFillResponse('```json\n{"title":"Mới","scenes":[{"index":0,"label":"A","narration":"Xin chào"}],"slotValues":{}}\n```', extracted, { noTts: false });
    assert.equal(parsedFill.scenes.length, 2, 'normalizes exact scene count');
    assert.ok(new UserTemplateStore(e2eDir).rootDir.endsWith('.user-templates'));
  } finally {
    await new Promise((resolve) => apiSrv.close(resolve));
    await new Promise((resolve) => mockRouter.close(resolve));
  }
  ok('End-to-end HTTP template save -> strict clone -> Chromium ready -> 0 codegen LLM calls pass');

  console.log(`\nTất cả ${passed} bộ kiểm thử User Video Templates ĐẠT.`);
} finally {
  for (const d of tempDirs) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
  }
}
