import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';
import {
  normalizeBrandKit,
  materializeBrandKitMedia,
  brandVoicePromptBlock,
  ensureBrandMascotInCode,
} from '../src/brand-kits.mjs';
import { extractUserVideoTemplate } from '../src/user-templates.mjs';
import { normalizeStoryboard } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { makeHeader } from '../src/timeline.mjs';
import { validateProject } from '../src/validate.mjs';
import { launchBrowser, pageUrl, startStaticServer } from '../src/browser.mjs';
import { startServer } from '../src/server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TINY_PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const tempDirs = [];
const makeTempDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

let passed = 0;
const ok = (msg) => {
  console.log(`✔ ${msg}`);
  passed++;
};

try {
  // ── Test 1: Normalization, Voice DNA Prompts, Materializer & AST Injection ──
  assert.throws(() => normalizeBrandKit({ name: '' }), { status: 400 }, 'rejects empty brand name');
  assert.throws(
    () => normalizeBrandKit({ name: 'BadImg', mascot: { enabled: true, mode: 'custom_image', imageDataUrl: 'data:text/plain;base64,SGk=' } }),
    { status: 400 },
    'rejects non-image mascot upload',
  );

  const presetKit = normalizeBrandKit({
    name: 'Tech Thực Chiến',
    isDefault: true,
    voiceDna: {
      enabled: true,
      persona: 'Kỹ sư AI nói thẳng vào trọng tâm',
      pronouns: 'mình - các bạn',
      toneTags: ['Thực chiến', 'Súc tích'],
      signatureHook: 'Khoan đã, đừng bỏ qua con số này!',
      signatureCta: 'Bấm lưu lại ngay nếu bạn thấy hữu ích!',
      vocabularyDo: 'hiệu suất thật, đo kiểm chứng',
      vocabularyAvoid: 'thổi phồng, siêu phẩm',
      writingSample: 'Nói thẳng luôn nha các bạn, đừng tin quảng cáo suông. Mình tự đo kiểm chứng rồi mới chia sẻ.',
    },
    mascot: {
      enabled: true,
      name: 'Cú Tech',
      mode: 'preset',
      variant: 'bird',
      accessory: 'glasses',
      placement: 'corner_host',
      side: 'right',
    },
    visual: {
      lockPalette: true,
      palette: { ink: '#F8FAFC', paper: '#0F172A', accent1: '#7C3AED', accent2: '#22D3EE', accent3: '#F59E0B' },
      font: 'Be Vietnam Pro',
    },
  });

  const voiceBlock = brandVoicePromptBlock(presetKit, { language: 'vi' });
  assert.ok(voiceBlock.includes('mình - các bạn'), 'prompt includes brand pronouns');
  assert.ok(voiceBlock.includes('thổi phồng, siêu phẩm'), 'prompt includes forbidden words');
  assert.ok(voiceBlock.includes('Nói thẳng luôn nha các bạn'), 'prompt includes writing sample');

  const baseSceneCode = `
function s1(t) {
  const w = R.W, h = R.H;
  bg('#0F172A');
  R.ctx.fillStyle = '#F8FAFC';
  R.ctx.font = '700 46px "Be Vietnam Pro"';
  R.ctx.fillText('Mở màn Test', w * 0.08, h * 0.28, w * 0.65);
}
function s2(t) {
  const w = R.W, h = R.H;
  bg('#111827');
  R.ctx.fillStyle = '#F8FAFC';
  R.ctx.font = '700 46px "Be Vietnam Pro"';
  R.ctx.fillText('Kết thúc Test', w * 0.08, h * 0.28, w * 0.65);
}
const SCENES = [
  { dur: 3.5, draw: s1, name: 'S1' },
  { dur: 3.5, draw: s2, name: 'S2' },
];
function score(K) {}
`;

  const injPreset = ensureBrandMascotInCode(baseSceneCode, presetKit);
  parse(injPreset.code, { ecmaVersion: 'latest', sourceType: 'script' });
  assert.equal(injPreset.injectedSetup, true, 'injects setup(V) registration');
  assert.equal(injPreset.injectedScenes, 2, 'injects mascot draw into all scenes for corner_host');
  assert.ok(injPreset.code.includes("cartoonMascot('brand-mascot'"), 'uses V.kit.cartoonMascot');
  assert.ok(injPreset.code.includes('drawSvgRig'), 'calls V.kit.drawSvgRig');

  // Test custom image mascot materializer + custom mouth placement injection
  const customKit = normalizeBrandKit({
    name: 'Custom Photo Puppet',
    mascot: {
      enabled: true,
      mode: 'custom_image',
      imageDataUrl: TINY_PNG_DATA_URL,
      mouthX: 192,
      mouthY: 240,
      mouthScale: 1.2,
      showEyes: true,
      eyeY: 160,
      placement: 'hero_intro_outro',
      side: 'left',
    },
  });
  const mediaTmp = makeTempDir('bkit-media-');
  const relImg = materializeBrandKitMedia(customKit, mediaTmp);
  assert.equal(relImg, 'media/brand-mascot.png', 'writes decoded mascot image into project media dir');
  assert.ok(fs.existsSync(path.join(mediaTmp, relImg)), 'mascot file exists on disk');

  const injCustom = ensureBrandMascotInCode(baseSceneCode, customKit, { mascotRelFile: relImg });
  parse(injCustom.code, { ecmaVersion: 'latest', sourceType: 'script' });
  assert.ok(injCustom.code.includes("svgRig('brand-mascot'"), 'registers custom_image svgRig');
  assert.ok(injCustom.code.includes('media/brand-mascot.png'), 'binds materialized image path into svgRig');
  assert.ok(injCustom.code.includes('pivot: [192, 240]'), 'applies custom mouth pivot coordinates');

  const partialDesign = {
    version: 0,
    visual: { palette: presetKit.visual.palette, font: 'Inter' },
    defaults: { format: 'youtube' },
  };
  const lockSb = normalizeStoryboard({
    title: 'Brand Lock Regression',
    palette: { ink: '#000000', paper: '#FFFFFF', accent1: '#111111', accent2: '#222222', accent3: '#333333' },
    font: 'Unbounded',
    creative: { planningVersion: 4, narration: 'vo', voiceFraction: 0.9, direction: 'Minimal crisp cards' },
    productionKit: { cameraConvention: 'Static center lock', entities: [], helperSignatures: [] },
    scenes: [
      {
        name: 'Hook',
        dur: 4,
        utteranceIds: ['u1'],
        shots: [{ id: 'sh1', from: 0, to: 1, purpose: 'Introduce', focal: 'Hero card' }],
        events: [],
        render_plan: { engines: ['canvas2d'] },
        lines: [{ id: 'u1', text: 'Xin chào các bạn.' }],
      },
    ],
  }, { fonts: ['Geist', 'Inter', 'Unbounded'], language: 'vi', design: partialDesign, format: 'youtube' });
  assert.equal(lockSb.palette.accent1, presetKit.visual.palette.accent1, 'locks Brand Kit palette via partial sharedDesign');
  assert.equal(lockSb.font, 'Inter', 'locks Brand Kit font via partial sharedDesign');
  assert.equal(lockSb.creative?.direction, 'Minimal crisp cards', 'preserves storyboard creative.direction');
  assert.equal(lockSb.productionKit?.cameraConvention, 'Static center lock', 'preserves storyboard productionKit');
  ok('Brand Kit normalization, Voice DNA prompts, custom PNG materializer, partial sharedDesign & AST injector pass');

  // ── Test 2: Chromium validateProject + VO Lip-Sync Animation + Seek Determinism ──
  const lipProjectsDir = makeTempDir('bkit-lipsync-');
  const rawCfg = loadConfig();
  for (const envKey of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'CLOUDFLARE_R2_BUCKET', 'CLOUDFLARE_ACCOUNT_ID']) {
    delete process.env[envKey];
  }
  const lipCfg = { ...rawCfg, root, projectsDir: lipProjectsDir, port: 0, host: '127.0.0.1' };
  const lipId = 'brand-mascot-lipsync-val';
  const lipDir = path.join(lipProjectsDir, lipId);
  fs.mkdirSync(lipDir, { recursive: true });

  const lipTl = {
    bpm: 120,
    bar: 2,
    fps: 30,
    duration: 7,
    vo: [
      {
        scene: 0,
        t: 0.1,
        d: 2.0,
        x: 'Xin chào các bạn',
        say: 'Xin chào các bạn',
        syl: [
          { c: 'Xin', t0: 0.0, t1: 0.45 },
          { c: 'chào', t0: 0.48, t1: 1.0 },
          { c: 'các', t0: 1.05, t1: 1.5 },
          { c: 'bạn', t0: 1.55, t1: 1.95 },
        ],
      },
    ],
    sharedDesign: { version: 0, visual: { font: 'Be Vietnam Pro', palette: presetKit.visual.palette } },
    scenes: [
      { index: 0, name: 'S1', start: 0, dur: 3.5, bars: 1.75 },
      { index: 1, name: 'S2', start: 3.5, dur: 3.5, bars: 1.75 },
    ],
  };
  const staticSceneCode = `
function s1(t) {
  const w = R.W, h = R.H;
  bg('#0F172A');
  R.ctx.fillStyle = '#F8FAFC';
  R.ctx.font = '700 46px "Be Vietnam Pro"';
  R.ctx.fillText('Mascot đang nói', w * 0.08, h * 0.28, w * 0.65);
}
function s2(t) {
  const w = R.W, h = R.H;
  bg('#0F172A');
  R.ctx.fillStyle = '#F8FAFC';
  R.ctx.font = '700 46px "Be Vietnam Pro"';
  R.ctx.fillText('Kết thúc rõ nét', w * 0.08, h * 0.28, w * 0.65);
}
const SCENES = [
  { dur: 3.5, draw: s1, name: 'S1' },
  { dur: 3.5, draw: s2, name: 'S2' },
];
function score(K) {}
`;
  const lipInj = ensureBrandMascotInCode(staticSceneCode, {
    ...presetKit,
    mascot: { ...presetKit.mascot },
  });
  // Disable breath in a copy just to isolate mouth pixel change? Even with breath=0.024, mouth opens wide on speech!
  const lipHeader = makeHeader({
    title: 'Brand Mascot Test',
    font: 'Be Vietnam Pro',
    tl: lipTl,
    format: 'youtube',
    creative: { planningVersion: 3, narration: 'continuous', voiceFraction: 0.6 },
    renderPlans: [{ engines: ['canvas2d', 'svg'] }, { engines: ['canvas2d', 'svg'] }],
  });
  fs.writeFileSync(path.join(lipDir, 'timeline.json'), JSON.stringify(lipTl, null, 2));
  fs.writeFileSync(path.join(lipDir, 'header.js'), lipHeader);
  fs.writeFileSync(path.join(lipDir, 'body.js'), lipInj.code);
  fs.writeFileSync(path.join(lipDir, 'project.js'), `${lipHeader}\n${lipInj.code}\n`);

  const browser = await launchBrowser(lipCfg);
  const staticSrv = await startStaticServer(lipCfg);
  try {
    const rep = await validateProject(lipCfg, lipId, { browser, base: staticSrv.base });
    assert.equal(rep.ok, true, `Chromium validateProject failed: ${(rep.errors || []).join('; ')}`);

    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.goto(pageUrl(staticSrv.base, lipId, { w: 640, h: 360, notl: 1 }));
    await page.waitForFunction(() => window.__ready || window.__error);
    assert.equal(await page.evaluate(() => window.__error || null), null);

    // Frame 22 (~0.73s, mid-"chào" syllable) vs Frame 80 (~2.67s, after VO ended)
    const talkSnap1 = await page.evaluate(() => {
      window.__frame(22, true);
      return window.__p.canvas.toDataURL('image/png');
    });
    const silentSnap = await page.evaluate(() => {
      window.__frame(80, true);
      return window.__p.canvas.toDataURL('image/png');
    });
    const talkSnapBack = await page.evaluate(() => {
      window.__frame(22, true);
      return window.__p.canvas.toDataURL('image/png');
    });
    assert.notEqual(talkSnap1, silentSnap, 'mascot animates mouth/pose between active speech and silence');
    assert.equal(talkSnap1, talkSnapBack, 'mascot frame is 100% deterministic after backward seek');
    await page.close();
  } finally {
    await staticSrv.close();
    await browser.close();
  }
  ok('Chromium validateProject PASS, mascot VO lip-sync motion & backward-seek determinism verified');

  // ── Test 3: End-to-End HTTP Brand Kit + User Template Combined Flow ──────────
  let lastRouterPrompt = '';
  const mockRouter = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const reqJson = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    const msgs = reqJson.messages || [];
    const textContent = msgs.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content || ''))).join('\n');
    const isCritic = msgs.some((m) => Array.isArray(m.content) && m.content.some((p) => p?.type === 'image_url'));
    let payloadObj;
    if (textContent.includes('TEMPLATE SLOTS TO FILL')) {
      lastRouterPrompt = textContent;
      payloadObj = {
        title: 'Bản Tin Tech Thực Chiến',
        scenes: [
          { index: 0, label: 'Mở đầu Brand', narration: '' },
          { index: 1, label: 'Chốt Brand', narration: '' },
        ],
        slotValues: {},
      };
    } else if (isCritic) {
      payloadObj = { pass: true, problems: [], summary: 'Visual clean' };
    } else {
      payloadObj = {};
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-bkit-mock',
      model: 'mock-model',
      choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(payloadObj) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 60, total_tokens: 160 },
    }));
  });
  await new Promise((resolve) => mockRouter.listen(0, '127.0.0.1', resolve));
  const mockRouterPort = mockRouter.address().port;

  const e2eDir = makeTempDir('bkit-e2e-');
  const e2eCfg = {
    ...rawCfg,
    root,
    projectsDir: e2eDir,
    port: 0,
    host: '127.0.0.1',
    pipelineBackgroundReview: false,
    autoVisualPatch: false,
    router: {
      ...rawCfg.router,
      url: `http://127.0.0.1:${mockRouterPort}/v1`,
      key: 'test-key',
      model: 'mock-model',
      maxTokens: 4000,
    },
  };

  // Seed source template project
  const srcId = '20261207-bkit-template-src';
  const srcDir = path.join(e2eDir, srcId);
  fs.mkdirSync(srcDir, { recursive: true });
  const srcSb = {
    title: 'Khuôn Gốc',
    format: 'youtube',
    language: 'vi',
    duration: 7,
    palette: { ink: '#111111', paper: '#FFFFFF', accent1: '#2563EB', accent2: '#F59E0B', accent3: '#10B981' },
    font: 'Be Vietnam Pro',
    creative: { planningVersion: 3, narration: 'none', voiceFraction: 0 },
    scenes: [
      { name: 'S1', dur: 3.5, lines: [], render_plan: { engines: ['canvas2d'] } },
      { name: 'S2', dur: 3.5, lines: [], render_plan: { engines: ['canvas2d'] } },
    ],
  };
  const srcTl = {
    bpm: 120,
    bar: 2,
    fps: 30,
    duration: 7,
    vo: [],
    scenes: [
      { index: 0, name: 'S1', start: 0, dur: 3.5, bars: 1.75 },
      { index: 1, name: 'S2', start: 3.5, dur: 3.5, bars: 1.75 },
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
    id: srcId, title: srcSb.title, status: 'ready', format: 'youtube', duration: 7, noTts: true, createdAt: new Date().toISOString(),
  }, null, 2));
  fs.writeFileSync(path.join(srcDir, 'storyboard.json'), JSON.stringify(srcSb, null, 2));
  fs.writeFileSync(path.join(srcDir, 'timeline.json'), JSON.stringify(srcTl, null, 2));
  fs.writeFileSync(path.join(srcDir, 'header.js'), srcHeader);
  fs.writeFileSync(path.join(srcDir, 'body.js'), staticSceneCode);
  fs.writeFileSync(path.join(srcDir, 'project.js'), `${srcHeader}\n${staticSceneCode}\n`);

  const apiSrv = await startServer(e2eCfg);
  try {
    const apiBase = `http://127.0.0.1:${apiSrv.address().port}`;

    // Create Brand Kit via POST /api/brand-kits
    const createBkRes = await fetch(`${apiBase}/api/brand-kits`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Tech Thực Chiến',
        tagline: 'Review thật không nói quá',
        isDefault: true,
        voiceDna: {
          enabled: true,
          pronouns: 'mình - các bạn',
          vocabularyAvoid: 'thổi phồng, siêu phẩm',
          writingSample: 'Nói thẳng với các bạn luôn là con số đo thực tế quan trọng nhất.',
        },
        mascot: {
          enabled: true,
          name: 'Cú Tech',
          mode: 'preset',
          variant: 'bird',
          accessory: 'glasses',
          placement: 'corner_host',
          side: 'right',
        },
        visual: {
          lockPalette: true,
          palette: { ink: '#F8FAFC', paper: '#0F172A', accent1: '#7C3AED', accent2: '#22D3EE', accent3: '#F59E0B' },
          font: 'Be Vietnam Pro',
        },
      }),
    });
    assert.equal(createBkRes.status, 201, 'POST /api/brand-kits returns 201');
    const createdBk = (await createBkRes.json()).brandKit;
    assert.ok(createdBk?.id, 'returns new brandKit ID');

    // Patch & list verify
    const patchRes = await fetch(`${apiBase}/api/brand-kits/${encodeURIComponent(createdBk.id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tagline: 'Cập nhật Tagline mới' }),
    });
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).brandKit.tagline, 'Cập nhật Tagline mới');

    // Save template via POST /api/user-templates
    const tplSaveRes = await fetch(`${apiBase}/api/user-templates`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: srcId, name: 'Khuôn Kết Hợp Brand' }),
    });
    assert.equal(tplSaveRes.status, 201);
    const tplId = (await tplSaveRes.json()).template?.id;

    // Clone video WITH Brand Kit + User Template
    const chatRes = await fetch(`${apiBase}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        message: 'Tạo video theo khuôn và thương hiệu mới',
        userTemplateId: tplId,
        userTemplateMode: 'strict',
        brandKitId: createdBk.id,
        noTts: true,
        duration: 15,
        autoPilot: true,
      }),
    });
    assert.equal(chatRes.status, 202, 'POST /api/chat with brandKitId + userTemplateId accepted');
    const { id: outProjId } = await chatRes.json();

    let outMeta = null;
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const pr = await fetch(`${apiBase}/api/projects/${encodeURIComponent(outProjId)}`);
      if (!pr.ok) continue;
      const pj = await pr.json();
      const st = pj.meta?.status;
      if (st === 'ready' || st === 'error' || st === 'needs_fix') {
        outMeta = pj.meta;
        break;
      }
    }
    assert.ok(outMeta, 'combined Brand Kit + Template build completed');
    assert.equal(outMeta.status, 'ready', `build status: ${outMeta.error || outMeta.status}`);
    assert.equal(outMeta.validation?.ok, true, `Chromium validation: ${(outMeta.validation?.errors || []).join('; ')}`);
    assert.ok(lastRouterPrompt.includes('mình - các bạn'), 'slot-fill LLM received Brand Voice DNA');
    assert.ok(lastRouterPrompt.includes('thổi phồng, siêu phẩm'), 'slot-fill LLM received forbidden words');

    const outSb = JSON.parse(fs.readFileSync(path.join(e2eDir, outProjId, 'storyboard.json'), 'utf8'));
    assert.equal(outSb.palette.accent1, '#7C3AED', 'Brand Kit locked accent1 overrides template palette');

    const outProjectJs = fs.readFileSync(path.join(e2eDir, outProjId, 'project.js'), 'utf8');
    assert.ok(outProjectJs.includes("cartoonMascot('brand-mascot'"), 'final project.js registers lip-sync brand-mascot');
    assert.ok(outProjectJs.includes("drawSvgRig('brand-mascot'"), 'final project.js draws lip-sync brand-mascot');

    // Clean delete Brand Kit
    const delBkRes = await fetch(`${apiBase}/api/brand-kits/${encodeURIComponent(createdBk.id)}`, { method: 'DELETE' });
    assert.equal(delBkRes.status, 200);
    await new Promise((r) => setTimeout(r, 120));
  } finally {
    await new Promise((resolve) => apiSrv.close(resolve));
    await new Promise((resolve) => mockRouter.close(resolve));
  }
  ok('End-to-end HTTP Brand Kit CRUD + User Template synergy + mascot injection + palette lock pass');

  console.log(`\nTất cả ${passed} bộ kiểm thử Brand Kit ĐẠT.`);
} finally {
  for (const d of tempDirs) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
  }
}
