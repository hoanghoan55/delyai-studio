#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { startServer } from '../src/server.mjs';
import { encodeWav } from '../src/wav.mjs';
import {
  clearVieNeuVoiceCache,
  DEFAULT_EN_PREVIEW_TEXT,
  ELEVENLABS_DEFAULT_EN_VOICE_ID,
  ELEVENLABS_DEFAULT_MODEL,
  ELEVENLABS_PRESET_VOICES,
  findStaticVoicePreview,
  getVieNeuVoices,
  getVoiceCatalog,
  listVisibleTtsProviders,
  synthesizeVoicePreview,
  VIENEU_DEFAULT_VOICE,
  VIENEU_PRESET_VOICES,
} from '../src/vieneu-voices.mjs';
import { detectExplicitLanguageDirective, detectNaturalPromptLanguage, normalizeLanguage } from '../src/language.mjs';
import { narrativePrompt } from '../src/narrative.mjs';
import { creativeBriefPrompt } from '../src/creative-brief.mjs';
import { codegenPrompt } from '../src/prompts.mjs';
import { resolveScriptGenre } from '../src/script-genres.mjs';
import { stripStyleAndMetaDirectives } from '../src/research.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vieneu-voices-test-'));
const envKeys = [
  'MOTION_ENV',
  'TTS_URL',
  'TTS_KEY',
  'TTS_VOICE_ID',
  'TTS_VOICE_NAME',
  'TTS_PROVIDER',
  'TTS_VIENEU_URL',
  'TTS_VIENEU_KEY',
  'TTS_VIENEU_VOICE_ID',
  'TTS_VIENEU_VOICE_NAME',
  'TTS_OMNIVOICE_URL',
  'TTS_OMNIVOICE_KEY',
  'TTS_ELEVEN_URL',
  'TTS_ELEVEN_KEY',
  'TTS_ELEVEN_MODEL',
];
const savedEnv = Object.fromEntries(envKeys.map(k => [k, process.env[k]]));

const withIsolatedEnv = (lines, fn) => {
  const envFile = path.join(root, `env-${Math.random().toString(36).slice(2)}.env`);
  fs.writeFileSync(envFile, lines.join('\n'));
  for (const k of envKeys) delete process.env[k];
  process.env.MOTION_ENV = envFile;
  try {
    return fn();
  } finally {
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  }
};

try {
  // 1. OmniVoice is stripped, while ElevenLabs loads with eleven_v4 default and never hijacks default cfg.ttsProvider.
  const cfg = withIsolatedEnv([
    'TTS_URL=https://example-workspace--vieneu-tts.modal.run',
    'TTS_KEY=k-modal',
    'TTS_VOICE_NAME=Hải Đăng',
    'TTS_PROVIDER=elevenlabs',
    'TTS_OMNIVOICE_URL=https://tts.delyai.site',
    'TTS_OMNIVOICE_KEY=k-omni',
    'TTS_ELEVEN_URL=https://api.elevenlabs.io',
    'TTS_ELEVEN_KEY=k-eleven',
    'TTS_ELEVEN_MODEL=',
  ], () => loadConfig({ projectsDir: root }));

  assert.deepEqual(Object.keys(cfg.ttsProviders).sort(), ['elevenlabs', 'vieneu']);
  assert.equal(cfg.ttsProvider, '');
  assert.equal(cfg.ttsProviders.vieneu.label, 'VieNeu');
  assert.equal(cfg.ttsProviders.vieneu.key, 'k-modal');
  assert.equal(cfg.ttsProviders.elevenlabs.header, 'xi-api-key');
  assert.equal(cfg.ttsProviders.elevenlabs.model, ELEVENLABS_DEFAULT_MODEL);
  assert.equal(ELEVENLABS_DEFAULT_MODEL, 'eleven_v4');
  const visible = listVisibleTtsProviders(cfg);
  assert.deepEqual(visible.map(p => p.id).sort(), ['elevenlabs', 'vieneu']);
  assert.equal(visible.find(p => p.id === 'elevenlabs')?.minPlan, 'pro');

  const fullCatalog = await getVoiceCatalog(cfg, { refresh: false });
  assert.equal(fullCatalog.elevenLabsAvailable, true);
  assert.equal(ELEVENLABS_PRESET_VOICES.length, 19);
  assert.equal(ELEVENLABS_PRESET_VOICES.filter(v => v.language === 'vi').length, 9);
  assert.equal(ELEVENLABS_PRESET_VOICES.filter(v => v.language === 'en').length, 10);
  assert.equal(VIENEU_PRESET_VOICES.length, 21);
  assert.ok(VIENEU_PRESET_VOICES.every(v => v.language === 'vi'));
  assert.equal(fullCatalog.voices.find(v => v.id === ELEVENLABS_DEFAULT_EN_VOICE_ID)?.language, 'en');
  assert.equal(
    fullCatalog.voices.find(v => v.id === 'wTJvwlFAK7sKSnLggHpF')?.name,
    'Bin - Playful, Friendly & Expressive',
  );
  assert.equal(
    fullCatalog.voices.find(v => v.id === 'DvG3I1kDzdBY3u4EzYh6')?.name,
    'Ngân Nguyễn - Inspirational Narrator',
  );
  assert.equal(
    fullCatalog.voices.find(v => v.id === 'nPczCjzI2devNBz1zQrb')?.name,
    'Brian - Deep, Resonant and Comforting',
  );

  // 1b. Static pre-generated manifest covers all 21 VieNeu presets + 19 ElevenLabs voices (9 vi + 10 en) with >4 KB MP3s.
  const manifestFile = path.join(cfg.root, 'assets', 'voice-previews', 'manifest.json');
  assert.ok(fs.existsSync(manifestFile), 'assets/voice-previews/manifest.json must exist');
  const staticManifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  assert.equal(staticManifest.format, 'mp3');
  for (const v of VIENEU_PRESET_VOICES) {
    const pv = findStaticVoicePreview(cfg.root, { provider: 'vieneu', voiceId: v.id });
    assert.ok(pv && fs.statSync(pv.filePath).size > 4096, `Missing valid static MP3 for VieNeu preset ${v.id}`);
    assert.ok(fullCatalog.voices.find(x => x.id === v.id)?.previewUrl?.startsWith('/assets/voice-previews/'));
  }
  for (const v of ELEVENLABS_PRESET_VOICES) {
    const pv = findStaticVoicePreview(cfg.root, { provider: 'elevenlabs', voiceId: v.id });
    assert.ok(pv && fs.statSync(pv.filePath).size > 4096, `Missing valid static MP3 for ElevenLabs preset ${v.id}`);
    assert.ok(fullCatalog.voices.find(x => x.id === v.id)?.previewUrl?.startsWith('/assets/voice-previews/'));
  }

  // 2. Remote Modal URL never triggers live /v1/voices when refresh=false; returns VieNeu presets with Hải Đăng default.
  clearVieNeuVoiceCache();
  let remoteFetches = 0;
  const idleCatalog = await getVieNeuVoices(cfg, {
    refresh: false,
    listFn: async () => {
      remoteFetches++;
      return [];
    },
  });
  assert.equal(remoteFetches, 0, 'Idle config fetch must not wake remote Modal container');
  assert.equal(idleCatalog.provider, 'vieneu');
  assert.equal(idleCatalog.defaultVoice, VIENEU_DEFAULT_VOICE);
  assert.equal(VIENEU_DEFAULT_VOICE, 'Hải Đăng');
  assert.ok(idleCatalog.voices.length >= 21);
  assert.equal(idleCatalog.voices[0].id, 'Hải Đăng');
  assert.ok(!idleCatalog.voices.some(v => ['motion_agent_voice', 'Mạnh Dũng', 'Minh Quân', 'Đăng Khôi', 'Anh Khôi'].includes(v.id)));

  // 3. Explicit refresh=true merges live voices, strips technical alias & removed voices, normalizes NFD/NFC, preserves user custom voice.
  const liveCatalog = await getVieNeuVoices(cfg, {
    refresh: true,
    listFn: async () => [
      { voice_id: 'motion_agent_voice', name: 'motion_agent_voice', label: 'alias' },
      { voice_id: 'Mạnh Dũng', name: 'Mạnh Dũng', label: 'removed' },
      { voice_id: 'Minh Đức'.normalize('NFD'), name: 'Minh Đức'.normalize('NFD'), label: 'Minh Đức (Nam · Bắc · Phong cách tin tức)' },
      { voice_id: 'Hải Đăng', name: 'Hải Đăng', label: 'Hải Đăng (Nam · Bắc · Phong cách tin tức)' },
      { voice_id: 'Trúc Ly', name: 'Trúc Ly', label: 'Trúc Ly (Nữ · Bắc · Phong cách tự nhiên)' },
      { voice_id: 'Giọng Studio Riêng', name: 'Giọng Studio Riêng', label: 'custom' },
    ],
  });
  assert.equal(liveCatalog.source, 'live');
  assert.equal(liveCatalog.voices[0].id, 'Hải Đăng');
  const minhDuc = liveCatalog.voices.find(v => v.id === 'Minh Đức');
  assert.ok(minhDuc && minhDuc.description.includes('Nam · Bắc'));
  assert.equal(minhDuc.gender, 'male');
  assert.equal(minhDuc.region, 'Bắc');
  assert.ok(liveCatalog.voices.some(v => v.id === 'Giọng Studio Riêng'));
  assert.ok(!liveCatalog.voices.some(v => v.id === 'motion_agent_voice' || v.id === 'Mạnh Dũng'));

  // Graceful fallback with warning if live refresh throws.
  clearVieNeuVoiceCache();
  const fallbackCatalog = await getVieNeuVoices(cfg, {
    refresh: true,
    listFn: async () => { throw new Error('offline'); },
  });
  assert.equal(fallbackCatalog.source, 'preset');
  assert.ok(fallbackCatalog.warning && fallbackCatalog.voices.length >= 21);

  // 4. Mock VieNeu + ElevenLabs HTTP servers & SaaS Pro+ gating checks.
  const sampleWav = encodeWav(Float32Array.from({ length: 4800 }, (_, i) => 0.25 * Math.sin((2 * Math.PI * 440 * i) / 24000)), 24000);
  let liveVoiceCalls = 0;
  const synthCalls = [];
  const elevenCalls = [];
  const mockTts = http.createServer((req, res) => {
    if (req.url === '/v1/voices') {
      liveVoiceCalls++;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        voices: [
          { voice_id: 'motion_agent_voice', name: 'motion_agent_voice', label: 'alias' },
          { voice_id: 'Trúc Ly', name: 'Trúc Ly', label: 'Trúc Ly (Nữ · Bắc)' },
          { voice_id: 'Hải Đăng', name: 'Hải Đăng', label: 'Hải Đăng (Nam · Bắc)' },
          { voice_id: 'Minh Triết', name: 'Minh Triết', label: 'Minh Triết (Nam · Nam)' },
        ],
      }));
      return;
    }
    if (req.method === 'POST' && req.url.startsWith('/v1/text-to-speech/')) {
      const voicePart = decodeURIComponent(req.url.slice('/v1/text-to-speech/'.length));
      synthCalls.push(voicePart);
      // Small delay on Minh Triết so concurrent preview requests exercise previewInFlight dedup.
      const delay = voicePart === 'Minh Triết' ? 60 : 5;
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'audio/wav' });
        res.end(sampleWav);
      }, delay);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  const mockEleven = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    let bodyText = '';
    for await (const chunk of req) bodyText += chunk;
    const body = bodyText ? JSON.parse(bodyText) : null;
    elevenCalls.push({
      method: req.method,
      path: u.pathname,
      outputFormatQuery: u.searchParams.get('output_format'),
      xiApiKey: req.headers['xi-api-key'],
      body,
    });
    res.writeHead(200, { 'content-type': 'audio/wav' });
    res.end(sampleWav);
  });
  await Promise.all([
    new Promise(r => mockTts.listen(0, '127.0.0.1', r)),
    new Promise(r => mockEleven.listen(0, '127.0.0.1', r)),
  ]);
  const mockUrl = `http://127.0.0.1:${mockTts.address().port}`;
  const mockElevenUrl = `http://127.0.0.1:${mockEleven.address().port}`;

  clearVieNeuVoiceCache();
  const srvCfg = withIsolatedEnv([
    `TTS_URL=${mockUrl}`,
    'TTS_KEY=k-local',
    `TTS_VIENEU_URL=${mockUrl}`,
    'TTS_VIENEU_KEY=k-local',
    'TTS_OMNIVOICE_URL=https://tts.delyai.site',
    `TTS_ELEVEN_URL=${mockElevenUrl}`,
    'TTS_ELEVEN_KEY=k-eleven-secret',
    'TTS_ELEVEN_MODEL=eleven_v4_turbo',
    'PORT=0',
  ], () => loadConfig({ projectsDir: root, host: '127.0.0.1', port: 0 }));

  // Defensive legacy filtering even if caller mutates cfg.ttsProviders manually.
  srvCfg.ttsProviders.omnivoice = { id: 'omnivoice', label: 'OmniVoice', url: 'http://omni', header: 'bearer' };

  const server = await startServer(srvCfg);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const confRes = await fetch(baseUrl + '/api/config');
    assert.equal(confRes.status, 200);
    const conf = await confRes.json();
    assert.deepEqual(conf.ttsProviders.map(p => p.id).sort(), ['elevenlabs', 'vieneu']);
    assert.equal(conf.defaultTtsVoice, 'Hải Đăng');
    assert.ok(conf.ttsVoices.some(v => v.id === 'Minh Triết'));
    assert.equal(conf.ttsVoices.filter(v => v.provider === 'elevenlabs').length, 19);
    for (const [id, expectedName, expectedLang] of [
      ['wTJvwlFAK7sKSnLggHpF', 'Bin - Playful, Friendly & Expressive', 'vi'],
      ['SdmGnkViMeeyj8437zXa', 'Nam - Deep, Calm & Versatile Vietnamese', 'vi'],
      ['XolLxOOJgILOYLdPPksM', 'Nguyen Vu - Calm Inspirational Narrator', 'vi'],
      ['mqUFuKPOFCIdUubk2RVb', 'Bao Yen - Southern Vietnamese', 'vi'],
      ['UsgbMVmY3U59ijwK5mdh', 'Trieu Duong - Deep, Calm and Resonant', 'vi'],
      ['3VnrjnYrskPMDsapTr8X', 'Tung Dang - Deep, Warm and Resonant', 'vi'],
      ['IGtlBHdBES5Eg7GWNRLm', 'Minh Trung - Narration, Storytelling & Educational', 'vi'],
      ['DvG3I1kDzdBY3u4EzYh6', 'Ngân Nguyễn - Inspirational Narrator', 'vi'],
      ['jpmnSYDOADVEpZksbLmc', 'Nhung - Clear, Formal and Professional', 'vi'],
      ['nPczCjzI2devNBz1zQrb', 'Brian - Deep, Resonant and Comforting', 'en'],
      ['JBFqnCBsd6RMkjVDRZzb', 'George - Warm, Captivating Storyteller', 'en'],
      ['EXAVITQu4vr4xnSDxMaL', 'Sarah - Mature, Reassuring, Confident', 'en'],
      ['cgSgspJ2msm6clMCkdW9', 'Jessica - Playful, Bright, Warm', 'en'],
    ]) {
      const hit = conf.ttsVoices.find(v => v.id === id);
      assert.ok(hit, 'Missing curated ElevenLabs voice ' + id);
      assert.equal(hit.name, expectedName);
      assert.equal(hit.language, expectedLang);
      assert.equal(hit.minPlan, 'pro');
      assert.ok(hit.previewUrl?.startsWith('/assets/voice-previews/'), 'ElevenLabs voice must expose previewUrl');
    }
    assert.ok(conf.ttsVoices.find(v => v.id === 'Hải Đăng')?.previewUrl === '/assets/voice-previews/vieneu-hai-dang.mp3');
    assert.ok(liveVoiceCalls >= 1);

    const staticElMp3 = await fetch(baseUrl + '/assets/voice-previews/elevenlabs-wTJvwlFAK7sKSnLggHpF.mp3');
    assert.equal(staticElMp3.status, 200);
    assert.equal(staticElMp3.headers.get('content-type'), 'audio/mpeg');
    const staticElBuf = Buffer.from(await staticElMp3.arrayBuffer());
    assert.ok(staticElBuf.length > 4096);

    const staticEnMp3 = await fetch(baseUrl + '/assets/voice-previews/elevenlabs-nPczCjzI2devNBz1zQrb.mp3');
    assert.equal(staticEnMp3.status, 200);
    assert.equal(staticEnMp3.headers.get('content-type'), 'audio/mpeg');
    assert.ok((await staticEnMp3.arrayBuffer()).byteLength > 4096);

    const staticVnMp3 = await fetch(baseUrl + '/assets/voice-previews/vieneu-hai-dang.mp3');
    assert.equal(staticVnMp3.status, 200);
    assert.equal(staticVnMp3.headers.get('content-type'), 'audio/mpeg');
    assert.ok((await staticVnMp3.arrayBuffer()).byteLength > 4096);

    // /api/config must include preset/cached ttsVoices and default Hải Đăng.
    const guestConfRes = await fetch(baseUrl + '/api/config');
    assert.equal(guestConfRes.status, 200);
    const guestConf = await guestConfRes.json();
    assert.equal(guestConf.defaultTtsVoice, 'Hải Đăng');
    assert.ok(Array.isArray(guestConf.ttsVoices) && guestConf.ttsVoices.some(v => v.id === 'Minh Triết'));
    assert.ok(guestConf.ttsVoices.some(v => v.id === 'wTJvwlFAK7sKSnLggHpF'));
    assert.ok(guestConf.ttsVoices.some(v => v.id === 'nPczCjzI2devNBz1zQrb'));

    const refRes = await fetch(baseUrl + '/api/voices?refresh=1');
    assert.equal(refRes.status, 200);
    const refBody = await refRes.json();
    assert.equal(refBody.ok, true);
    assert.equal(refBody.provider, 'vieneu');
    assert.ok(refBody.voices.some(v => v.id === 'Minh Triết'));
    assert.equal(refBody.voices.filter(v => v.provider === 'elevenlabs').length, 19);

    // Test Agent.create + cfgFor with ttsVoiceId & uncurated/removed provider stripping.
    const ag = new Agent(srvCfg);
    const id1 = ag.create('Test voice', { duration: 15, tts: { provider: 'vieneu', voiceId: 'Minh Đức', voiceName: 'Minh Đức' } });
    assert.equal(ag.cfgFor(id1).tts.voiceId, 'Minh Đức');
    const id2 = ag.create('Uncurated elevenlabs voice project', { duration: 15, tts: { provider: 'elevenlabs', voiceId: 'abc' } });
    assert.equal(ag.meta(id2).tts, undefined);
    const idElValid = ag.create('Curated elevenlabs voice project', { duration: 15, tts: { provider: 'elevenlabs', voiceId: 'wTJvwlFAK7sKSnLggHpF' } });
    assert.equal(ag.meta(idElValid).tts?.provider, 'elevenlabs');
    assert.equal(ag.meta(idElValid).tts?.voiceName, 'Bin - Playful, Friendly & Expressive');
    assert.equal(ag.cfgFor(idElValid).tts.header, 'xi-api-key');
    assert.equal(ag.cfgFor(idElValid).tts.model, 'eleven_v4_turbo');
    assert.equal(ag.cfgFor(idElValid).tts.voiceId, 'wTJvwlFAK7sKSnLggHpF');

    const idLegacyStored = ag.create('Stored legacy voice', { duration: 15 });
    ag.saveMeta(idLegacyStored, { tts: { provider: 'elevenlabs', voiceId: '6adFm46eyy74snVn6YrT' } });
    assert.notEqual(ag.cfgFor(idLegacyStored).tts.voiceId, '6adFm46eyy74snVn6YrT');
    ag.saveMeta(idLegacyStored, { tts: { provider: 'omnivoice', voiceId: 'legacy-omni' } });
    assert.notEqual(ag.cfgFor(idLegacyStored).tts.voiceId, 'legacy-omni');
    assert.equal(ag.cfgFor(idLegacyStored).tts.voiceId, srvCfg.tts.voiceId);
    assert.equal(ag.cfgFor(idLegacyStored).tts.voiceName, 'Hải Đăng');

    // Test POST /api/chat persists VieNeu voiceId, rejects uncurated ElevenLabs voiceId, and clears voiceId on empty string.
    const waitIdle = async (projectId) => {
      for (let i = 0; i < 80; i++) {
        if (ag.meta(projectId).status !== 'running') return;
        await new Promise(r => setTimeout(r, 25));
      }
    };
    const chatId = ag.create('Chat voice persistence', { duration: 15 });
    ag.saveMeta(chatId, {
      autoPilot: false,
      briefIntake: { subject: 'Demo', audience: '', outcome: '', pending: null, complete: false },
    });

    const chat1 = await fetch(baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: chatId, message: 'Chọn giọng Minh Đức', ttsProvider: 'vieneu', ttsVoiceId: 'Minh Đức' }),
    });
    assert.equal(chat1.status, 202);
    await waitIdle(chatId);
    assert.equal(ag.meta(chatId).tts?.provider, 'vieneu');
    assert.equal(ag.meta(chatId).tts?.voiceId, 'Minh Đức');
    assert.equal(ag.cfgFor(chatId).tts.voiceId, 'Minh Đức');

    const chat2 = await fetch(baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: chatId, message: 'Thử voice ngoài danh sách', ttsProvider: 'elevenlabs', ttsVoiceId: '6adFm46eyy74snVn6YrT' }),
    });
    assert.equal(chat2.status, 202);
    await waitIdle(chatId);
    assert.notEqual(ag.meta(chatId).tts?.provider, 'elevenlabs');
    assert.notEqual(ag.meta(chatId).tts?.voiceId, '6adFm46eyy74snVn6YrT');
    assert.equal(ag.cfgFor(chatId).tts.voiceId, 'Minh Đức');

    const chat3 = await fetch(baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: chatId, message: 'Về giọng mặc định', ttsProvider: 'vieneu', ttsVoiceId: '' }),
    });
    assert.equal(chat3.status, 202);
    await waitIdle(chatId);
    assert.equal(ag.meta(chatId).tts?.voiceId, undefined);
    assert.equal(ag.cfgFor(chatId).tts.voiceId, srvCfg.tts.voiceId);
    assert.equal(ag.cfgFor(chatId).tts.voiceName, 'Hải Đăng');

    // Test ElevenLabs voice selection, English auto-routing, and free static MP3 preview in open-source local mode.
    const postJson = (urlPath, body, method = 'POST') => fetch(baseUrl + urlPath, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

    const pvStaticEl = await postJson('/api/voices/preview', { voiceId: 'wTJvwlFAK7sKSnLggHpF', provider: 'elevenlabs', text: 'Chào từ local' });
    assert.equal(pvStaticEl.status, 200, 'Must preview ElevenLabs static sample');
    assert.equal(pvStaticEl.headers.get('content-type'), 'audio/mpeg');
    assert.equal(pvStaticEl.headers.get('x-voice-provider'), 'elevenlabs');
    assert.equal(pvStaticEl.headers.get('x-voice-preview-cached'), '1');
    assert.equal(pvStaticEl.headers.get('x-voice-preview-source'), 'static');
    assert.equal(elevenCalls.length, 0, 'Static preview must make zero ElevenLabs calls');

    const ownedId = ag.create('Local ElevenLabs test', { duration: 15 });
    ag.saveMeta(ownedId, { autoPilot: false, briefIntake: { subject: 'Demo', audience: '', outcome: '', pending: null, complete: false } });
    const patchOk = await postJson(`/api/projects/${ownedId}/tts`, { ttsProvider: 'elevenlabs', ttsVoiceId: 'DvG3I1kDzdBY3u4EzYh6' }, 'PATCH');
    assert.equal(patchOk.status, 200, 'Local mode must save ElevenLabs voice');
    const patchJson = await patchOk.json();
    assert.equal(patchJson.tts?.provider, 'elevenlabs');
    assert.equal(patchJson.tts?.voiceId, 'DvG3I1kDzdBY3u4EzYh6');
    assert.equal(patchJson.tts?.voiceName, 'Ngân Nguyễn - Inspirational Narrator');
    assert.equal(ag.cfgFor(ownedId).tts.model, 'eleven_v4_turbo');
    assert.equal(ag.cfgFor(ownedId).tts.header, 'xi-api-key');

    const chatOk = await postJson('/api/chat', {
      id: ownedId,
      message: 'Đổi sang giọng Bin',
      ttsProvider: 'elevenlabs',
      ttsVoiceId: 'wTJvwlFAK7sKSnLggHpF',
    });
    assert.equal(chatOk.status, 202, 'Local mode must persist ElevenLabs via chat');
    await waitIdle(ownedId);
    assert.equal(ag.meta(ownedId).tts?.voiceId, 'wTJvwlFAK7sKSnLggHpF');
    assert.equal(ag.meta(ownedId).tts?.voiceName, 'Bin - Playful, Friendly & Expressive');

    const enAutoChat = await postJson('/api/chat', {
      message: 'Create an English product launch reel',
      language: 'en',
      format: 'youtube',
    });
    assert.equal(enAutoChat.status, 202, 'English video must auto-route to ElevenLabs EN voice');
    const enAutoJson = await enAutoChat.json();
    await waitIdle(enAutoJson.id);
    assert.equal(ag.meta(enAutoJson.id).language, 'en');
    assert.equal(ag.meta(enAutoJson.id).tts?.provider, 'elevenlabs');
    assert.equal(ag.meta(enAutoJson.id).tts?.voiceId, ELEVENLABS_DEFAULT_EN_VOICE_ID);
    assert.equal(ag.cfgFor(enAutoJson.id).tts.language, 'en');
    assert.equal(ag.cfgFor(enAutoJson.id).deepgram.language, 'en');

    const enNoTts = await postJson('/api/chat', { message: 'Create a pure kinetic typography reel', language: 'en', noTts: true });
    assert.equal(enNoTts.status, 202, 'Must allow English noTts video');
    const enNoTtsJson = await enNoTts.json();
    await waitIdle(enNoTtsJson.id);
    assert.equal(ag.meta(enNoTtsJson.id).language, 'en');
    assert.equal(ag.meta(enNoTtsJson.id).noTts, true);

    const enDefer = await postJson('/api/chat', { message: 'Test deferRun video', language: 'en', format: 'tiktok', deferRun: true });
    assert.equal(enDefer.status, 201);
    const enDeferJson = await enDefer.json();
    assert.equal(ag.meta(enDeferJson.id).language, 'en');

    // Test POST /api/voices/preview: validation, zero-API static MP3 reuse, live fallback + disk cache, and concurrent dedup.
    const pvNone = await fetch(baseUrl + '/api/voices/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ voiceId: 'none' }),
    });
    assert.equal(pvNone.status, 400);

    const pvProviderName = await fetch(baseUrl + '/api/voices/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ voiceId: 'elevenlabs' }),
    });
    assert.equal(pvProviderName.status, 400);

    const pvUncurated = await fetch(baseUrl + '/api/voices/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ voiceId: '6adFm46eyy74snVn6YrT', provider: 'elevenlabs' }),
    });
    assert.equal(pvUncurated.status, 400);

    // Default VieNeu voice serves pre-generated static MP3 with ZERO VieNeu API calls.
    const pvStaticDef1 = await fetch(baseUrl + '/api/voices/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ voiceId: '' }),
    });
    assert.equal(pvStaticDef1.status, 200);
    assert.equal(pvStaticDef1.headers.get('content-type'), 'audio/mpeg');
    assert.equal(pvStaticDef1.headers.get('x-voice-preview-cached'), '1');
    assert.equal(pvStaticDef1.headers.get('x-voice-preview-source'), 'static');
    assert.equal(decodeURIComponent(pvStaticDef1.headers.get('x-voice-id') || ''), 'Hải Đăng');
    assert.equal(synthCalls.length, 0);

    const pvStaticDef2 = await fetch(baseUrl + '/api/voices/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ voiceId: 'Hải Đăng' }),
    });
    assert.equal(pvStaticDef2.status, 200);
    assert.equal(pvStaticDef2.headers.get('content-type'), 'audio/mpeg');
    assert.equal(pvStaticDef2.headers.get('x-voice-preview-source'), 'static');
    assert.equal(synthCalls.length, 0);

    // Non-static custom VieNeu voice still exercises live synth + disk cache reuse.
    const pvCustom1 = await fetch(baseUrl + '/api/voices/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ voiceId: 'Giọng Studio Riêng' }),
    });
    assert.equal(pvCustom1.status, 200);
    assert.equal(pvCustom1.headers.get('content-type'), 'audio/wav');
    assert.equal(pvCustom1.headers.get('x-voice-preview-cached'), '0');
    assert.equal(pvCustom1.headers.get('x-voice-preview-source'), 'live');
    const wav1 = Buffer.from(await pvCustom1.arrayBuffer());
    assert.equal(wav1.toString('ascii', 0, 4), 'RIFF');
    assert.equal(synthCalls.length, 1);

    const pvCustom2 = await fetch(baseUrl + '/api/voices/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ voiceId: 'Giọng Studio Riêng' }),
    });
    assert.equal(pvCustom2.status, 200);
    assert.equal(pvCustom2.headers.get('content-type'), 'audio/wav');
    assert.equal(pvCustom2.headers.get('x-voice-preview-cached'), '1');
    assert.equal(pvCustom2.headers.get('x-voice-preview-source'), 'live');
    const wav2 = Buffer.from(await pvCustom2.arrayBuffer());
    assert.ok(wav2.equals(wav1));
    assert.equal(synthCalls.length, 1);

    // Bypass static via custom text for VieNeu exercises concurrent previewInFlight dedup.
    const [pvRaceA, pvRaceB] = await Promise.all([
      fetch(baseUrl + '/api/voices/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ voiceId: 'Minh Triết', text: 'Xin chào Minh Triết' }),
      }),
      fetch(baseUrl + '/api/voices/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ voiceId: 'Minh Triết', text: 'Xin chào Minh Triết' }),
      }),
    ]);
    assert.equal(pvRaceA.status, 200);
    assert.equal(pvRaceB.status, 200);
    assert.equal(synthCalls.length, 2);
    assert.equal(synthCalls[1], 'Minh Triết');

    // Direct bypassStatic + disableStaticVoicePreviews server check verifies live ElevenLabs wire & Free/Creator 403 gating.
    const liveEl1 = await synthesizeVoicePreview(srvCfg, { voiceId: 'SdmGnkViMeeyj8437zXa', provider: 'elevenlabs', bypassStatic: true });
    assert.equal(liveEl1.cached, false);
    assert.equal(liveEl1.static, false);
    const liveEl2 = await synthesizeVoicePreview(srvCfg, { voiceId: 'SdmGnkViMeeyj8437zXa', provider: 'elevenlabs', bypassStatic: true });
    assert.equal(liveEl2.cached, true);
    assert.equal(liveEl2.static, false);
    assert.equal(elevenCalls.length, 1);
    assert.equal(elevenCalls[0].xiApiKey, 'k-eleven-secret');
    assert.equal(elevenCalls[0].outputFormatQuery, 'mp3_44100_128');
    assert.equal(elevenCalls[0].body.model_id, 'eleven_v4_turbo');
    assert.equal(elevenCalls[0].body.language_code, 'vi');

    const liveEn1 = await synthesizeVoicePreview(srvCfg, { voiceId: ELEVENLABS_DEFAULT_EN_VOICE_ID, provider: 'elevenlabs', bypassStatic: true });
    assert.equal(liveEn1.cached, false);
    assert.equal(liveEn1.static, false);
    assert.equal(elevenCalls.length, 2);
    assert.equal(elevenCalls[1].body.language_code, 'en');
    assert.equal(elevenCalls[1].body.text, DEFAULT_EN_PREVIEW_TEXT);

    const noStaticServer = await startServer({ ...srvCfg, disableStaticVoicePreviews: true });
    const noStaticUrl = `http://127.0.0.1:${noStaticServer.address().port}`;
    try {
      const pvLive = await fetch(noStaticUrl + '/api/voices/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ voiceId: 'wTJvwlFAK7sKSnLggHpF', provider: 'elevenlabs' }),
      });
      assert.equal(pvLive.status, 200);
      assert.equal(pvLive.headers.get('content-type'), 'audio/wav');
      assert.equal(pvLive.headers.get('x-voice-preview-source'), 'live');
      assert.equal(elevenCalls.length, 3);
    } finally {
      noStaticServer.closeAllConnections?.();
      noStaticServer.close();
    }

    // Test UI files render VieNeu + ElevenLabs Pro voices (vi + en), language switcher, static preview, read-only sample caption, and no OmniVoice.
    const chatSrc = fs.readFileSync(path.join(process.cwd(), 'web', 'src', 'Chat.jsx'), 'utf8');
    const pickerSrc = fs.readFileSync(path.join(process.cwd(), 'web', 'src', 'VoicePicker.jsx'), 'utf8');
    const audioPickerSrc = fs.readFileSync(path.join(process.cwd(), 'web', 'src', 'AudioStudioPicker.jsx'), 'utf8');
    const sceneSrc = fs.readFileSync(path.join(process.cwd(), 'web', 'src', 'SceneWorkspace.jsx'), 'utf8');
    assert.ok(chatSrc.includes('VoiceStudioTrigger') && chatSrc.includes('BgmStudioTrigger'));
    assert.ok(chatSrc.includes('ttsProviderSel'));
    assert.ok(chatSrc.includes('pickLanguageSelection'));
    assert.ok(!/OmniVoice/i.test(chatSrc));
    assert.ok(pickerSrc.includes('VoiceCatalogPopover'));
    assert.ok(pickerSrc.includes('VoiceLanguagePills'));
    assert.ok(pickerSrc.includes('DEFAULT_EN_VOICE_PREVIEW_SAMPLE'));
    assert.ok(pickerSrc.includes('VieNeuVoiceOptions'));
    assert.ok(pickerSrc.includes('VoicePreviewMiniBtn'));
    assert.ok(pickerSrc.includes('groupVieNeuVoices'));
    assert.ok(pickerSrc.includes('resolveStaticPreviewUrl'));
    assert.ok(pickerSrc.includes('vp-sample-readonly'));
    assert.ok(!pickerSrc.includes('vp-sample-input'));
    assert.ok(!/OmniVoice/i.test(pickerSrc));
    assert.ok(audioPickerSrc.includes('AudioStudioPopover'));
    assert.ok(audioPickerSrc.includes('VoiceCatalogBody'));
    assert.ok(audioPickerSrc.includes('VoiceLanguagePills'));
    assert.ok(audioPickerSrc.includes('vp-sample-readonly'));
    assert.ok(!audioPickerSrc.includes('vp-sample-input'));
    assert.ok(sceneSrc.includes('VieNeuVoiceOptions'));
    assert.ok(sceneSrc.includes('VoicePreviewMiniBtn'));

    // English language detection, prompt contracts, genre inference, and query sanitization.
    assert.equal(normalizeLanguage('en-US'), 'en');
    assert.equal(normalizeLanguage('vi-VN'), 'vi');
    assert.equal(detectExplicitLanguageDirective('Tạo video giới thiệu AI bằng tiếng Anh'), 'en');
    assert.equal(detectExplicitLanguageDirective('Make a product demo in Vietnamese'), 'vi');
    assert.equal(detectNaturalPromptLanguage('Create a 30s cyberpunk product launch promo for our AI code editor'), 'en');
    assert.equal(detectNaturalPromptLanguage('Tạo video giới thiệu AI'), 'vi');
    assert.ok(narrativePrompt({ brief: 'AI SaaS launch', language: 'en', expressiveVoice: true }).includes('ENGLISH SCRIPT & PROSODY CONTRACT'));
    assert.ok(creativeBriefPrompt({ brief: 'AI SaaS launch', language: 'en' }).includes('ENGLISH LANGUAGE CONTRACT'));
    assert.ok(codegenPrompt({ sb: { title: 'AI Launch', language: 'en', scenes: [] }, tl: { duration: 15, language: 'en', scenes: [], vo: [] }, header: '' }).includes('ENGLISH ON-SCREEN TEXT CONTRACT'));
    assert.equal(resolveScriptGenre({ brief: 'Step by step tutorial to build an API in Python' }), 'tutorial');
    const cleanQuery = stripStyleAndMetaDirectives('Explain NVIDIA Blackwell GPU architecture in English');
    assert.ok(/NVIDIA Blackwell GPU/i.test(cleanQuery) && !/in English/i.test(cleanQuery));
  } finally {
    server.closeAllConnections?.();
    server.close();
    mockTts.close();
    mockEleven.close();
  }

  console.log('vieneu & elevenlabs voices: PASS (VieNeu 21 vi + 19 ElevenLabs Pro voices (9 vi + 10 en), EN gating & contracts, zero OmniVoice)');
} finally {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows SQLite lock on temp dir */ }
}
