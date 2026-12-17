#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-pipeline-test-'));
const srvDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-pipeline-srv-'));
const emptyEnvPath = path.join(tmpDir, 'empty.env');
fs.writeFileSync(emptyEnvPath, '', 'utf8');
process.env.MOTION_ENV = emptyEnvPath;

const SENSITIVE_ENV_KEYS = [
  'R2_ACCOUNT_ID',
  'R2_ENDPOINT',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'RESEND_API_KEY',
];
function clearSensitiveEnv() {
  for (const k of SENSITIVE_ENV_KEYS) delete process.env[k];
}
clearSensitiveEnv();

import { wantsNoTts, narrativePrompt } from '../src/narrative.mjs';
import { storyboardPrompt, storyboardBiblePrompt, codegenPrompt } from '../src/prompts.mjs';
import { loadConfig } from '../src/config.mjs';
import { Agent, renderBlock } from '../src/agent.mjs';
import { ingestProjectMedia } from '../src/research.mjs';
import { buildFallbackReelPlan } from '../src/reel/schema.mjs';
import { startServer } from '../src/server.mjs';

// 1. wantsNoTts must NOT override an explicit voice selection (Review Focus #4)
assert.equal(wantsNoTts('Làm video motion graphics 15s', { provider: 'vieneu', voiceId: 'NgocHuyen' }), false);
assert.equal(wantsNoTts('Làm video motion graphics không lời 15s', { provider: 'vieneu', voiceId: 'NgocHuyen' }), false);
assert.equal(wantsNoTts('Làm video không thoại 15s', { provider: 'vieneu' }), false);
assert.equal(wantsNoTts('Làm video motion graphics 15s', { provider: 'default', voiceId: 'Trúc Ly' }), false);
assert.equal(wantsNoTts('Làm video không thoại 15s', { provider: 'none' }), true);
assert.equal(wantsNoTts('Làm video không thoại 15s'), true);
assert.equal(wantsNoTts('Làm video motion graphics 15s', { provider: 'default' }), false);

try {
  const loadedCfg = loadConfig();
  clearSensitiveEnv();
  const cfg = { ...loadedCfg, projectsDir: tmpDir, cacheDir: path.join(tmpDir, '.cache') };
  const agent = new Agent(cfg);

  // 2. Default noTts 15s/30s projects use full creative AI codegen (mode: undefined); explicit mode: 'reel' preserves Reel compiler pipeline
  const idCreative15 = agent.create('Giới thiệu Claude Code trong terminal', { duration: 15, noTts: true, format: 'youtube' });
  assert.equal(agent.meta(idCreative15).mode, undefined, '15s noTts must default to creative AI pipeline, not forced reel');
  assert.equal(agent.meta(idCreative15).noTts, true);

  const idCreative30 = agent.create('Giới thiệu Delyai 30s', { duration: 30, noTts: true, format: 'tiktok' });
  assert.equal(agent.meta(idCreative30).mode, undefined, '30s noTts must default to creative AI pipeline, not forced reel');
  assert.equal(agent.meta(idCreative30).noTts, true);

  // Silent creative prompts enforce Show-Don't-Explain, Kinetic Typography, 3-layer motion & SFX bindings
  const silNarr = narrativePrompt({ brief: 'Ra mắt AI Engine 30s', duration: 30, noTts: true });
  assert.ok(/SHOW,\s*DON'T EXPLAIN/i.test(silNarr) && /narration":\s*"none"/.test(silNarr));
  const silSb = storyboardPrompt({ brief: 'Ra mắt AI Engine 15s', duration: 15, noTts: true });
  assert.ok(/CHẾ ĐỘ MOTION GRAPHICS SÁNG TẠO TỰ DO/.test(silSb) && /Kinetic Typography/.test(silSb));
  const silBible = storyboardBiblePrompt({ brief: 'Ra mắt AI Engine 30s', duration: 30, noTts: true });
  assert.ok(/QUY ƯỚC SHOWREEL KHÔNG THOẠI/.test(silBible) && /Visual/i.test(silBible));
  const silCode = codegenPrompt({
    sb: { title: 'Silent AI', font: 'Inter', creative: { narration: 'none' }, scenes: [{ name: 'Hook', visual: 'AI pulse', lines: [], render_plan: { engines: ['three', 'canvas2d'] } }] },
    tl: { duration: 15, bpm: 118, bar: 2.03, scenes: [{ start: 0, dur: 4 }], vo: [], events: [{ id: 'e1', scene: 0, t: 0.2, action: 'impact' }], shots: [{ id: 's1', scene: 0, from: 0, to: 1 }], audioPlan: { events: [] } },
    header: '',
    format: 'youtube',
  });
  assert.ok(/3 tầng chuyển động đồng thời/.test(silCode) && /V\.eventElapsed/.test(silCode) && /Kinetic Typography/.test(silCode));

  // agent.chat on a 15s noTts project without mode:'reel' keeps mode undefined (never hijacks into reel blocks)
  const chatCreatedNoTts = agent.create('Tạo video giới thiệu ngắn', { duration: 15, noTts: true, format: 'youtube' });
  assert.equal(agent.meta(chatCreatedNoTts).mode, undefined);

  const id15 = agent.create('Giới thiệu Claude Code trong terminal', { duration: 15, noTts: true, mode: 'reel', format: 'youtube' });
  assert.equal(agent.meta(id15).mode, 'reel');
  assert.equal(agent.meta(id15).noTts, true);

  const id30 = agent.create('Giới thiệu Delyai 30s', { duration: 30, noTts: true, mode: 'reel', format: 'tiktok' });
  assert.equal(agent.meta(id30).mode, 'reel');
  assert.equal(agent.meta(id30).noTts, true);

  const id45 = agent.create('Giới thiệu Claude Code 45s', { duration: 45, noTts: true, format: 'youtube' });
  assert.equal(agent.meta(id45).mode, undefined);

  const idVoice = agent.create('Làm video motion graphics 15s', {
    duration: 15,
    tts: { provider: 'vieneu', voiceId: 'NgocHuyen' },
    format: 'youtube',
  });
  assert.equal(agent.meta(idVoice).mode, undefined);
  assert.equal(agent.meta(idVoice).noTts, undefined);

  // 2b. Director messages + retry + fallback contract
  const { reelDirectorMessages, planReelWithDirector } = await import('../src/reel/director.mjs');
  const dirMsgs = reelDirectorMessages({
    brief: 'Giới thiệu Delyai',
    duration: 15,
    format: 'youtube',
    research: {
      sources: [{ id: 's1', title: 'Delyai Studio', url: 'https://delyai.site', quotes: ['Dựng video tự động 60fps'] }],
      facts: [{ id: 'f1', text: 'Xuất MP4 60fps mượt mà', sourceQuote: 'Xuất MP4 60fps mượt mà' }],
    },
    assets: [
      { id: 'upload-logo', kind: 'image', role: 'logo', width: 512, height: 512 },
      { id: 'upload-demo', kind: 'video', role: 'screen-recording', width: 1920, height: 1080, duration: 10, userNote: 'Màn hình chỉnh sửa', segments: [{ from: 1, to: 4, label: 'timeline' }] },
      { id: 'research-bad', kind: 'image', role: 'screenshot', usable: false },
    ],
  });
  assert.ok(Array.isArray(dirMsgs) && dirMsgs.length >= 2);
  const msgBlob = dirMsgs.map(m => m.content).join('\n');
  assert.ok(msgBlob.includes('upload-demo') && msgBlob.includes('Màn hình chỉnh sửa'));
  assert.ok(!msgBlob.includes('research-bad'), 'Unusable research screenshot must not be offered as usable product media');

  let llmAttempts = 0;
  const retryPlan = buildFallbackReelPlan({ brandName: 'RetryBrand', duration: 15 });
  const retried = await planReelWithDirector({
    brief: 'Retry test',
    duration: 15,
    format: 'youtube',
    assets: [],
    callLlm: async (msgs) => {
      llmAttempts++;
      if (llmAttempts === 1) return { text: JSON.stringify({ bpm: 99, bars: 8, blocks: [] }) };
      assert.ok(msgs.some(m => m.content.includes('128')), 'Retry must feed validation error back to LLM');
      return { text: JSON.stringify(retryPlan) };
    },
  });
  assert.equal(llmAttempts, 2);
  assert.equal(retried.source, 'llm');
  assert.equal(retried.plan.bpm, 128);

  // 3. stageReelBuild builds reel-plan.json, timeline.json, audio-plan.json, project.js deterministically
  let fallbackCalls = 0;
  const built = await agent.stageReelBuild(id15, {
    callLlm: async (msgs) => {
      if (String(msgs?.[0]?.content || '').includes('Đạo diễn')) fallbackCalls++;
      return { text: 'not valid json — force fallback after 2 retries' };
    },
  });
  assert.equal(fallbackCalls, 2, 'Director must retry up to 2 calls before fallback');
  assert.equal(built.timeline.duration, 15);
  assert.equal(built.timeline.bpm, 128);
  for (const name of ['reel-plan.json', 'storyboard.json', 'timeline.json', 'event-plan.json', 'audio-plan.json', 'header.js', 'body.js', 'project.js', 'pacing.json']) {
    assert.ok(fs.existsSync(path.join(agent.dir(id15), name)), `Missing artifact ${name}`);
  }
  assert.equal(renderBlock(agent.meta(id15), { force: false }), null, 'Compiled reel must pass renderGate without TTS-only blocks');

  // 4. updateReelBlock locks a block and recompiles without calling LLM
  const verBefore = agent.meta(id15).versions || 0;
  const updated = agent.updateReelBlock(id15, {
    blockId: built.plan.blocks[1].id,
    text: 'SIÊU TỐC',
    bg: 'electric',
  });
  const locked = updated.plan.blocks[1];
  assert.equal(locked.locked, true);
  assert.equal(locked.text, 'SIÊU TỐC');
  assert.equal(locked.bg, 'electric');
  assert.equal(agent.meta(id15).versions, verBefore + 1);
  assert.equal(agent.meta(id15).status, 'ready');
  assert.equal(renderBlock(agent.meta(id15), { force: false }), null);

  // 4b. Invalid updateReelBlock throws 400/422 and preserves saved files
  const savedBeforeError = fs.readFileSync(path.join(agent.dir(id15), 'reel-plan.json'), 'utf8');
  assert.throws(
    () => agent.updateReelBlock(id15, {
      blockId: built.plan.blocks[1].id,
      text: 'Một hai ba bốn năm sáu bảy tám chín',
    }),
    err => (err.status === 422 || err.status === 400)
  );
  assert.equal(fs.readFileSync(path.join(agent.dir(id15), 'reel-plan.json'), 'utf8'), savedBeforeError);

  // 4c. Chat edit through agent.chat and agent.preflightEdit/edit preserve mode === 'reel' and locked blocks!
  await agent.chat(id15, 'Đổi phong cách toàn video sang rực rỡ hơn', {
    callLlm: async () => ({ text: JSON.stringify(buildFallbackReelPlan({ brandName: 'Claude Mới', duration: 15 })) }),
  });
  const afterChatMeta = agent.meta(id15);
  assert.equal(afterChatMeta.mode, 'reel', 'agent.chat must NOT overwrite meta.mode to agent');
  const planAfterChat = JSON.parse(fs.readFileSync(path.join(agent.dir(id15), 'reel-plan.json'), 'utf8'));
  const preservedBlock = planAfterChat.blocks.find(b => b.id === built.plan.blocks[1].id);
  assert.ok(preservedBlock, 'Locked block must survive chat edit');
  assert.equal(preservedBlock.locked, true);
  assert.equal(preservedBlock.text, 'SIÊU TỐC');
  assert.equal(preservedBlock.bg, 'electric');

  const preflightRes = agent.preflightEdit(id15, 'Tinh chỉnh nhịp cao trào');
  assert.equal(preflightRes.status, 'ready');
  const editRes = await agent.edit(id15, 'Tinh chỉnh nhịp cao trào', {
    callLlm: async () => ({ text: JSON.stringify(buildFallbackReelPlan({ brandName: 'Claude Edit', duration: 15 })) }),
    validate: false,
  });
  assert.equal(editRes.status, 'applied');
  assert.equal(agent.meta(id15).mode, 'reel');
  const planAfterEdit = JSON.parse(fs.readFileSync(path.join(agent.dir(id15), 'reel-plan.json'), 'utf8'));
  const preservedAfterEdit = planAfterEdit.blocks.find(b => b.id === built.plan.blocks[1].id);
  assert.equal(preservedAfterEdit.text, 'SIÊU TỐC');
  assert.equal(preservedAfterEdit.locked, true);

  // 5. Media switching in updateReelBlock clears stale in/out and validates bounds
  const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const tempMp4 = path.join(tmpDir, 'demo-clip.mp4');
  const ffGen = spawnSync(cfg.ffmpeg || 'ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=10:d=8',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', tempMp4,
  ], { encoding: 'utf8', windowsHide: true });
  let addedMedia;
  if (ffGen.status === 0 && fs.existsSync(tempMp4)) {
    addedMedia = ingestProjectMedia(agent.dir(id30), [
      { name: 'demo-clip.mp4', buffer: fs.readFileSync(tempMp4) },
      { name: 'screen-shot.png', buffer: png1x1, role: 'screenshot', width: 1280, height: 800 },
    ], { ffmpeg: cfg.ffmpeg });
  } else {
    fs.mkdirSync(path.join(agent.dir(id30), 'media'), { recursive: true });
    fs.writeFileSync(path.join(agent.dir(id30), 'media', 'demo-clip.mp4'), Buffer.from('ftypisom'));
    fs.writeFileSync(path.join(agent.dir(id30), 'media', 'screen-shot.png'), png1x1);
    addedMedia = [
      { id: 'upload-demo-video', kind: 'video', file: 'media/demo-clip.mp4', role: 'screen-recording', width: 1280, height: 720, duration: 8 },
      { id: 'upload-shot-image', kind: 'image', file: 'media/screen-shot.png', role: 'screenshot', width: 1280, height: 800 },
    ];
    fs.writeFileSync(path.join(agent.dir(id30), 'visual-assets.json'), JSON.stringify({ assets: addedMedia }, null, 2));
  }
  const vidAsset = addedMedia.find(a => a.kind === 'video');
  const imgAsset = addedMedia.find(a => a.kind === 'image');
  assert.ok(vidAsset && !vidAsset.probeFailed && imgAsset && !imgAsset.probeFailed);

  const built30 = await agent.stageReelBuild(id30, { callLlm: async () => ({ text: '{}' }) });
  const prodBlock = built30.plan.blocks.find(b => b.skill === 'productHero' || b.skill === 'productFlow');
  assert.ok(prodBlock);

  const withVid = agent.updateReelBlock(id30, {
    blockId: prodBlock.id,
    userMedia: { assetId: vidAsset.id, in: 1.5, out: 4.5, focus: [0.2, 0.2, 0.6, 0.6], frameStyle: 'device-browser' },
  });
  const vidBlock = withVid.plan.blocks.find(b => b.id === prodBlock.id);
  assert.equal(vidBlock.locked, true);
  assert.equal(vidBlock.userMedia.in, 1.5);
  assert.equal(vidBlock.userMedia.out, 4.5);

  // Switch assetId to image without in/out -> must NOT keep stale in/out from video
  const withImg = agent.updateReelBlock(id30, {
    blockId: prodBlock.id,
    userMedia: { assetId: imgAsset.id, frameStyle: 'editorial' },
  });
  const imgBlock = withImg.plan.blocks.find(b => b.id === prodBlock.id);
  assert.equal(imgBlock.userMedia.assetId, imgAsset.id);
  assert.equal(imgBlock.userMedia.in, undefined);
  assert.equal(imgBlock.userMedia.out, undefined);
  assert.equal(imgBlock.media?.in, undefined);
  assert.equal(imgBlock.media?.out, undefined);

  // Invalid video bounds (in >= out / out > duration) must fail 422 without corrupting saved plan
  assert.throws(
    () => agent.updateReelBlock(id30, { blockId: prodBlock.id, userMedia: { assetId: vidAsset.id, in: 5, out: 3 } }),
    err => err.status === 422 || err.status === 400
  );
  assert.throws(
    () => agent.updateReelBlock(id30, { blockId: prodBlock.id, userMedia: { assetId: vidAsset.id, in: 1, out: 25 } }),
    err => err.status === 422 || err.status === 400
  );

  // Span change re-adjusts neighboring blocks cleanly to maintain 16 bars
  const spanUpdated = agent.updateReelBlock(id30, { blockId: prodBlock.id, span: 1 });
  assert.equal(spanUpdated.plan.blocks.find(b => b.id === prodBlock.id).span, 1);
  assert.equal(spanUpdated.plan.blocks.reduce((s, b) => s + b.span, 0), 16);

  // 6. HTTP API checks: default 15s for silent chat/create, mock LLM router + real Chromium validate, GET /api/projects/:id, PATCH /reel-block, default smooth render
  const mockPlan15 = buildFallbackReelPlan({ brandName: 'Showreel AI', duration: 15 });
  const mockRouter = http.createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'mock-reel-model' }] }));
      return;
    }
    if (req.url === '/v1/chat/completions') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          id: 'mock-chat',
          model: 'mock-reel-model',
          choices: [{ message: { content: JSON.stringify(mockPlan15) }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 120, completion_tokens: 240, total_tokens: 360 },
        }));
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => mockRouter.listen(0, '127.0.0.1', resolve));
  const mockRouterUrl = `http://127.0.0.1:${mockRouter.address().port}`;
  const baseSrvCfg = loadConfig();
  clearSensitiveEnv();
  const srvCfg = {
    ...baseSrvCfg,
    projectsDir: srvDir,
    cacheDir: path.join(srvDir, '.cache'),
    port: 0,
    host: '127.0.0.1',
    router: { ...baseSrvCfg.router, url: mockRouterUrl, key: '', fallbackKey: '', model: 'mock-reel-model' },
    research: { ...baseSrvCfg.research, exaEnabled: false, braveEnabled: false },
  };
  const app = await startServer(srvCfg);
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    // 6a-0. POST /api/projects with noTts=true & omitted duration defaults to 15s and keeps mode=undefined (creative AI codegen)
    const origGenerate = app.agent.generate.bind(app.agent);
    app.agent.generate = async () => ({ ok: true });
    const directCreate = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ brief: 'Giới thiệu sản phẩm mới không lời', noTts: true }),
    });
    assert.equal(directCreate.status, 202);
    const directJson = await directCreate.json();
    const directMeta = app.agent.meta(directJson.id);
    assert.equal(directMeta.duration, 15);
    assert.equal(directMeta.noTts, true);
    assert.equal(directMeta.mode, undefined, 'HTTP POST /api/projects noTts must default to creative AI pipeline, not mode=reel');
    {
      const td = Date.now();
      let directDetail = null;
      while (Date.now() - td < 10000) {
        directDetail = await (await fetch(`${base}/api/projects/${encodeURIComponent(directJson.id)}`)).json();
        if (!directDetail.running) break;
        await new Promise(r => setTimeout(r, 50));
      }
      assert.ok(directDetail && !directDetail.running);
    }
    app.agent.generate = origGenerate;

    // Default POST /api/chat with noTts=true keeps mode=undefined (never coerced into reel)
    const origChat = app.agent.chat.bind(app.agent);
    app.agent.chat = async (pid) => app.agent.meta(pid);
    const chatCreative = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Tạo video 30s không thoại bằng Three.js', duration: 30, noTts: true, ttsProvider: 'none' }),
    });
    assert.equal(chatCreative.status, 202);
    const chatCreativeJson = await chatCreative.json();
    assert.equal(app.agent.meta(chatCreativeJson.id).duration, 30);
    assert.equal(app.agent.meta(chatCreativeJson.id).noTts, true);
    assert.equal(app.agent.meta(chatCreativeJson.id).mode, undefined, 'POST /api/chat noTts 30s must NOT force mode=reel');
    app.agent.chat = origChat;

    // 6a. Explicit mode:'reel' project via POST /api/chat completes full reel build + Chromium validate
    const httpId = app.agent.create('Showreel giới thiệu ứng dụng AI', { duration: 15, noTts: true, mode: 'reel', format: 'youtube' });
    const chatCreate = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: httpId, message: 'Dựng Showreel giới thiệu ứng dụng AI 15s' }),
    });
    assert.equal(chatCreate.status, 202);
    assert.equal(app.agent.meta(httpId).duration, 15);
    assert.equal(app.agent.meta(httpId).mode, 'reel');

    // Wait explicitly for background chat job (including real Chromium stageValidate) to finish
    const t0 = Date.now();
    let settledDetail = null;
    while (Date.now() - t0 < 30000) {
      settledDetail = await (await fetch(`${base}/api/projects/${encodeURIComponent(httpId)}`)).json();
      if (!settledDetail.running && settledDetail.meta?.status !== 'running') break;
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(settledDetail && !settledDetail.running, 'HTTP chat reel build must finish within 30s');
    assert.notEqual(settledDetail.meta.status, 'error', `Reel build failed: ${settledDetail.meta.error}`);

    // 6b. GET /api/projects/:id exposes mode: 'reel', reelPlan, hasPreview, and renderGate: null
    const detail = await (await fetch(`${base}/api/projects/${encodeURIComponent(httpId)}`)).json();
    assert.equal(detail.meta.mode, 'reel');
    assert.equal(detail.hasPreview, true, 'Compiled reel must have preview files for Preview iframe');
    assert.equal(detail.meta.validation?.ok, true, 'Chromium validateProject must pass on compiled reel');
    assert.ok(detail.reelPlan && Array.isArray(detail.reelPlan.blocks) && detail.reelPlan.blocks.length >= 4);
    assert.equal(detail.renderGate, null);

    // 6c. PATCH /api/projects/:id/reel-block updates block and persists
    const targetBlockId = detail.reelPlan.blocks[1].id;
    const patchRes = await fetch(`${base}/api/projects/${encodeURIComponent(httpId)}/reel-block`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ blockId: targetBlockId, text: 'CỰC NHANH', bg: 'pop' }),
    });
    assert.equal(patchRes.status, 200);
    const patchJson = await patchRes.json();
    assert.equal(patchJson.ok, true);
    assert.equal(patchJson.reelPlan.blocks[1].text, 'CỰC NHANH');
    assert.equal(patchJson.reelPlan.blocks[1].bg, 'pop');
    assert.equal(patchJson.reelPlan.blocks[1].locked, true);
    assert.equal(patchJson.timeline.duration, 15);

    const afterPatchDetail = await (await fetch(`${base}/api/projects/${encodeURIComponent(httpId)}`)).json();
    assert.equal(afterPatchDetail.reelPlan.blocks[1].text, 'CỰC NHANH');

    // Invalid PATCH returns 422 without corrupting saved reel-plan.json
    const badPatchRes = await fetch(`${base}/api/projects/${encodeURIComponent(httpId)}/reel-block`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ blockId: targetBlockId, text: 'Một hai ba bốn năm sáu bảy' }),
    });
    assert.equal(badPatchRes.status, 422);

    // 6d. POST /api/projects/:id/render defaults quality to 'smooth' (60fps) for reel mode
    let capturedRenderOpts = null;
    app.agent.render = async (_pid, opts) => {
      capturedRenderOpts = opts;
      return { out: path.join(app.agent.dir(httpId), 'out.mp4'), size: 1234, frames: 900, seconds: 15, fps: opts.fps, width: 1920, height: 1080 };
    };
    const renderRes = await fetch(`${base}/api/projects/${encodeURIComponent(httpId)}/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(renderRes.status, 202);
    const tRender = Date.now();
    while (Date.now() - tRender < 5000 && !capturedRenderOpts) {
      await new Promise(r => setTimeout(r, 40));
    }
    assert.ok(capturedRenderOpts, 'Render endpoint must invoke agent.render');
    assert.equal(capturedRenderOpts.fps, 60, 'Reel export must default to smooth (60fps)');

    // 6e. Explicit noTts: false is not coerced into noTts: true or mode: 'reel'
    const explicitVoId = app.agent.create('Video không thoại 30s', { noTts: false });
    assert.equal(app.agent.meta(explicitVoId).noTts, undefined);
    assert.equal(app.agent.meta(explicitVoId).mode, undefined);

    // 6f. Span expansion when dropping interior block separates two identical unlocked neighbors
    const spanCollisionId = app.agent.create('Test span collision', { duration: 15, noTts: true, mode: 'reel' });
    await app.agent.stageReelBuild(spanCollisionId, { callLlm: async () => ({ text: 'bad' }) });
    const scPlan = JSON.parse(fs.readFileSync(path.join(app.agent.dir(spanCollisionId), 'reel-plan.json'), 'utf8'));
    // Force blocks[2] and blocks[4] to have identical skill/bg separated by unlocked 1-bar blocks[3]
    scPlan.blocks[2].skill = 'shapeMorph'; scPlan.blocks[2].bg = 'electric'; scPlan.blocks[2].locked = false;
    scPlan.blocks[3].skill = 'easingLines'; scPlan.blocks[3].bg = 'paper'; scPlan.blocks[3].span = 1; scPlan.blocks[3].locked = false;
    scPlan.blocks[4].skill = 'shapeMorph'; scPlan.blocks[4].bg = 'electric'; scPlan.blocks[4].locked = false;
    fs.writeFileSync(path.join(app.agent.dir(spanCollisionId), 'reel-plan.json'), JSON.stringify(scPlan, null, 2));
    const rebalanced = app.agent.updateReelBlock(spanCollisionId, {
      blockId: scPlan.blocks[1].id,
      span: scPlan.blocks[1].span + 1,
    });
    assert.equal(rebalanced.plan.blocks.reduce((s, b) => s + b.span, 0), 8);

    // 6g. Fallback path in planReelWithDirector preserves locked product blocks even when 2 product assets exist
    const { planReelWithDirector } = await import('../src/reel/director.mjs');
    const twoVideos = [
      { id: 'upload-v1-video', kind: 'video', role: 'screen-recording', duration: 6, width: 1280, height: 720, file: 'media/v1.mp4' },
      { id: 'upload-v2-video', kind: 'video', role: 'screen-recording', duration: 6, width: 1280, height: 720, file: 'media/v2.mp4' },
    ];
    const prevWithLockedProd = structuredClone(scPlan);
    prevWithLockedProd.blocks[4] = {
      id: 'b-user-locked-prod',
      bar: prevWithLockedProd.blocks[4].bar,
      span: prevWithLockedProd.blocks[4].span,
      skill: 'productHero',
      chapter: '03 — Product',
      bg: 'paper',
      locked: true,
      userMedia: { assetId: 'upload-v1-video', in: 1, out: 4 },
    };
    const fbDirRes = await planReelWithDirector({
      brief: 'Showreel sản phẩm',
      duration: 15,
      format: 'youtube',
      assets: twoVideos,
      prevPlan: prevWithLockedProd,
      callLlm: async () => ({ text: 'invalid json' }),
    });
    assert.equal(fbDirRes.source, 'fallback');
    assert.ok(fbDirRes.plan.blocks.some(b => b.id === 'b-user-locked-prod' && b.locked === true), 'Fallback must preserve locked product block');
    assert.ok(fbDirRes.plan.blocks.filter(b => b.skill === 'productHero' || b.skill === 'productFlow').length <= 2);
  } finally {
    await new Promise(r => app.close(r));
    await new Promise(r => mockRouter.close(r));
  }
} finally {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(srvDir, { recursive: true, force: true }); } catch {}
}

console.log('✔ selftest-reel-pipeline passed');
