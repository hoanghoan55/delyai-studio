import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { Writable } from 'node:stream';
import { loadConfig } from '../src/config.mjs';
import { encodeStereoWav, encodeWav, parseWav } from '../src/wav.mjs';
import { SHORTS_BASE_PACE, effectivePaceOf } from '../src/tts.mjs';
import { Agent, renderBlock, tempoCorrection } from '../src/agent.mjs';
import {
  attachStagedCustomVoToProject,
  deleteUserBgm,
  getUserBgmTrack,
  ingestCustomVo,
  ingestUserBgm,
  listBgmLibrary,
  lockCustomVoNarrative,
  updateCustomVoTranscript,
  userBgmDir,
  userVoStagingDir,
} from '../src/audio-uploads.mjs';
import { analyzeAudioFileRhythm, analyzeWavRhythm, resolveProjectMusicRhythm } from '../src/audio-rhythm.mjs';
import { generateThemeAudioPlan } from '../src/theme-audio.mjs';
import { audioPlanKey, compileAudioPlan } from '../src/audio-plan.mjs';
import { codegenPrompt } from '../src/prompts.mjs';
import { staticRoutes } from '../src/http.mjs';
import { startServer } from '../src/server.mjs';
import { buildCustomVoTimeline, buildFreeTimeline, makeHeader } from '../src/timeline.mjs';

function makeToneSamples({ sr = 24000, duration = 2.5, freq = 320, amp = 0.28 }) {
  const n = Math.round(sr * duration);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = amp * Math.sin(2 * Math.PI * freq * (i / sr));
  }
  return out;
}

function makeTwoSegmentSpeechWav({ sr = 24000, totalSec = 4.8 } = {}) {
  const n = Math.round(sr * totalSec);
  const out = new Float32Array(n);
  const burst = (startSec, endSec, baseFreq) => {
    const a = Math.max(0, Math.floor(startSec * sr));
    const b = Math.min(n, Math.floor(endSec * sr));
    for (let i = a; i < b; i++) {
      const t = i / sr;
      const env = Math.min(1, (i - a) / (sr * 0.04), (b - i) / (sr * 0.04));
      out[i] = env * 0.35 * (
        0.65 * Math.sin(2 * Math.PI * baseFreq * t) +
        0.35 * Math.sin(2 * Math.PI * (baseFreq * 1.9) * t)
      );
    }
  };
  burst(0.3, 1.9, 210);
  burst(2.8, 4.5, 240);
  return encodeWav(out, sr);
}

function makeMixedSpeechAndBeatWav({ sr = 44100, totalSec = 10.0, bpm = 122 } = {}) {
  const n = Math.round(sr * totalSec);
  const out = new Float32Array(n);
  const beatSec = 60 / bpm;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const phase = (t % beatSec) / beatSec;
    const beatPos = t % beatSec;
    const isDropZone = t >= 6.0;
    const kickEnv = beatPos < 0.14 ? Math.exp(-beatPos / 0.032) : 0;
    const kickFreq = 52 + 88 * Math.exp(-beatPos / 0.02);
    const kick = kickEnv * (isDropZone ? 0.55 : 0.36) * Math.sin(2 * Math.PI * kickFreq * beatPos);
    const bassFreq = Math.floor(t / (beatSec * 4)) % 2 === 0 ? 55 : 65.41;
    const bass = (0.14 + (isDropZone ? 0.1 : 0)) * (1 - 0.3 * phase) * Math.sin(2 * Math.PI * bassFreq * t);
    const hatPos = ((t + beatSec * 0.5) % beatSec);
    const hat = hatPos < 0.04 ? Math.exp(-hatPos / 0.008) * 0.08 * Math.sin(2 * Math.PI * 5200 * t) : 0;
    out[i] = kick + bass + hat;
  }
  const addVoice = (aSec, bSec, f0) => {
    const a = Math.round(aSec * sr), b = Math.min(n, Math.round(bSec * sr));
    for (let i = a; i < b; i++) {
      const t = i / sr;
      const env = Math.min(1, (i - a) / (sr * 0.04), (b - i) / (sr * 0.04));
      out[i] += env * 0.22 * (Math.sin(2 * Math.PI * f0 * t) + 0.5 * Math.sin(2 * Math.PI * f0 * 1.8 * t));
    }
  };
  addVoice(0.6, 3.6, 220);
  addVoice(4.4, 7.9, 250); // leaves 7.9..10.0 (2.1s) music tail
  return encodeWav(out, sr);
}

function invokeStaticRoute(cfg, reqPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = { method, headers: {} };
    const headers = {};
    const chunks = [];
    let status = 200;
    const res = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        cb();
      },
    });
    res.setHeader = (k, v) => { headers[String(k).toLowerCase()] = String(v); };
    res.getHeader = k => headers[String(k).toLowerCase()];
    res.writeHead = (code, hdrs = {}) => {
      status = code;
      for (const [k, v] of Object.entries(hdrs)) {
        headers[String(k).toLowerCase()] = String(v);
      }
      return res;
    };
    const origEnd = res.end.bind(res);
    res.end = (chunk, enc, cb) => {
      origEnd(chunk, enc, () => {
        resolve({ status, headers, body: Buffer.concat(chunks) });
        cb?.();
      });
    };
    res.on('error', reject);
    const url = new URL(`http://localhost${reqPath}`);
    const handled = staticRoutes(cfg, req, res, url);
    if (!handled) {
      resolve({ status: 404, headers, body: Buffer.alloc(0), handled: false });
    }
  });
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'delyai-audio-uploads-'));

try {
  const baseCfg = loadConfig();
  const cfg = {
    ...baseCfg,
    projectsDir: path.join(tmpRoot, 'projects'),
    deepgram: { ...(baseCfg.deepgram || {}), key: '' },
  };
  fs.mkdirSync(cfg.projectsDir, { recursive: true });

  // 1. User BGM library ingest / list / get / staticRoutes / delete
  const bgmWav = encodeWav(makeToneSamples({ sr: 24000, duration: 2.5, freq: 260 }), 24000);
  const bgmIngest = await ingestUserBgm(cfg, {
    buffer: bgmWav,
    originalName: 'Chill Lo-Fi Test.wav',
    mime: 'audio/wav',
  });
  assert.ok(bgmIngest.track?.id?.startsWith('u-bgm-'), 'id nhac nen phai bat dau bang u-bgm-');
  assert.ok(bgmIngest.track.dur >= 2.2 && bgmIngest.track.dur <= 2.8, 'dur nhac nen trong khoang 2.2-2.8s');
  assert.equal(bgmIngest.track.url, `/user-bgm/${bgmIngest.track.file}`);
  assert.ok(fs.existsSync(path.join(userBgmDir(cfg), bgmIngest.track.file)), 'file wav nhac nen da luu tren dia');

  const lib = listBgmLibrary(cfg);
  assert.deepEqual(
    lib.builtin.map(t => t.id),
    [
      'tech-pulse-60s',
      'tech-groove-30s',
      'tech-showreel-30s',
      'funk-shorts-60s',
      'funk-shorts-30s',
      'funk-showreel-30s',
      'story-pulse-60s',
      'story-flow-30s',
      'story-showreel-30s',
      'synth-indie-120s',
      'synth-indie-60s',
      'synth-indie-showreel-30s',
      'neosoul-groove-60s',
      'neosoul-groove-30s',
      'neosoul-showreel-30s',
      'neosoul-vocal-showreel-30s',
      'cinematic-doc-120s',
      'cinematic-doc-90s',
      'cinematic-doc-showreel-30s',
      'chill-rnb-120s',
      'chill-rnb-90s',
      'chill-rnb-30s',
      'chill-rnb-showreel-30s',
      'noir-dossier-120s',
      'noir-dossier-90s',
      'noir-dossier-showreel-30s',
      'news-pulse-90s',
      'news-pulse-60s',
      'news-pulse-showreel-30s',
      'piano-healing-90s',
      'piano-healing-60s',
      'piano-healing-showreel-30s',
      'epic-history-90s',
      'epic-history-60s',
      'epic-history-showreel-30s',
      'viet-heritage-90s',
      'viet-heritage-60s',
      'viet-heritage-showreel-30s',
      'quirky-comedy-90s',
      'quirky-comedy-60s',
      'quirky-comedy-showreel-30s',
      'acoustic-koc-90s',
      'acoustic-koc-60s',
      'acoustic-koc-showreel-30s',
      'luxury-velvet-90s',
      'luxury-velvet-60s',
      'luxury-velvet-showreel-30s',
      'cyber-pulse-90s',
      'cyber-pulse-60s',
      'cyber-pulse-showreel-30s',
      'curious-science-90s',
      'curious-science-60s',
      'curious-science-showreel-30s',
      'lofi-focus-90s',
      'lofi-focus-60s',
      'lofi-focus-showreel-30s',
      'kinetic-showreel-90s',
      'kinetic-showreel-60s',
      'kinetic-showreel-30s',
    ],
    'phai co dung 59 built-in BGM tracks'
  );
  assert.ok(lib.user.some(t => t.id === bgmIngest.track.id), 'thu vien user phai co track vua tai len');
  const resolvedTrack = getUserBgmTrack(cfg, bgmIngest.track.id);
  assert.equal(resolvedTrack?.file, bgmIngest.track.file);

  // 2. customBgm audio plan + musicCuts + vine-boom retention + audioPlanKey
  const sampleTl = {
    duration: 18,
    bpm: 100,
    scenes: [
      { start: 0, dur: 9, name: 'Hook' },
      { start: 9, dur: 9, name: 'Twist' },
    ],
    events: [
      { id: 's1-pop', scene: 0, t: 1.4, action: 'Bat chu lon bat ngo', kind: 'boom' },
    ],
    vo: [
      { t: 0.4, d: 3.2 },
      { t: 9.6, d: 0.75, beatRole: 'twist-bw' },
    ],
  };
  const customUserBgm = {
    mode: 'user',
    id: bgmIngest.track.id,
    file: bgmIngest.track.file,
    name: bgmIngest.track.name,
    gain: 0.31,
  };
  const sbBase = {
    brief: 'Video ke chuyen tam ly co cu be lai',
    creative: {
      intent: 'Ke chuyen kich tinh',
      archetype: 'quahd-short',
    },
    scenes: [{ name: 'Mo dau' }, { name: 'Cao trao' }],
  };

  const userPlan = generateThemeAudioPlan({ ...sbBase, customBgm: customUserBgm }, sampleTl);
  assert.equal(userPlan.sections[0]?.bgmGain, 0.31);
  assert.deepEqual(userPlan.sections[0]?.customBgm, {
    id: bgmIngest.track.id,
    file: bgmIngest.track.file,
    name: bgmIngest.track.name,
  });
  assert.ok(Array.isArray(userPlan.musicCuts) && userPlan.musicCuts.length >= 1, 'musicCuts phai duoc tao va giu nguyen');
  assert.equal(userPlan.musicCuts[0].resumeSfx, 'vine-boom', 'resumeSfx vine-boom phai duoc giu');

  const userCompiled = compileAudioPlan(userPlan, sampleTl);
  const userBgmEvt = userCompiled.events.find(e => e.kind === 'bgm' && e.bus === 'music');
  assert.ok(userBgmEvt, 'compileAudioPlan phai sinh event bgm');
  assert.equal(userBgmEvt.bgmSource, 'user');
  assert.equal(userBgmEvt.file, bgmIngest.track.file);
  assert.equal(userBgmEvt.playbackRate, 1);
  assert.ok(userCompiled.musicCuts?.length >= 1, 'compiled audioPlan phai giu musicCuts');
  assert.ok(userCompiled.events.some(e => e.bus === 'sfx' && e.sampleId === 'vine-boom'), 'compiled audioPlan phai giu vine-boom resume SFX');

  const builtinPick = lib.builtin[0];
  assert.ok(builtinPick, 'phai co it nhat 1 built-in BGM trong manifest');
  const builtinPlan = generateThemeAudioPlan({
    ...sbBase,
    customBgm: { mode: 'builtin', id: builtinPick.id, gain: 0.27 },
  }, sampleTl);
  assert.equal(builtinPlan.sections[0]?.bgmId, builtinPick.id);
  const builtinCompiled = compileAudioPlan(builtinPlan, sampleTl);
  const builtinBgmEvt = builtinCompiled.events.find(e => e.kind === 'bgm' && e.bus === 'music');
  assert.equal(builtinBgmEvt?.kind, 'bgm');
  assert.equal(builtinBgmEvt?.bgmId, builtinPick.id);
  assert.equal(builtinBgmEvt?.file, builtinPick.file);
  assert.equal(builtinBgmEvt?.bgmSource, undefined);

  const keyNoBgm = audioPlanKey(sbBase, sampleTl, sbBase.brief, null);
  const keyWithBgm = audioPlanKey(sbBase, sampleTl, sbBase.brief, customUserBgm);
  assert.notEqual(keyNoBgm, keyWithBgm, 'audioPlanKey phai thay doi khi customBgm thay doi');

  // 3A. Custom VO with mocked Deepgram STT
  const voWavBuf = makeTwoSegmentSpeechWav({ sr: 24000, totalSec: 4.8 });
  const stageADir = path.join(userVoStagingDir(cfg), 'st-test-dg');
  const voWithDg = await ingestCustomVo(
    cfg,
    { buffer: voWavBuf, originalName: 'voice-mock-dg.wav', mime: 'audio/wav' },
    stageADir,
    {
      id: 'st-test-dg',
      transcribeFn: async () => {
        const w1 = [
          { w: 'Xin', punctuated: 'Xin', t0: 0.3, t1: 0.6 },
          { w: 'chao', punctuated: 'chao', t0: 0.65, t1: 0.95 },
          { w: 'cac', punctuated: 'cac', t0: 1.0, t1: 1.35 },
          { w: 'ban', punctuated: 'ban.', t0: 1.4, t1: 1.9 },
        ];
        const w2 = [
          { w: 'Hom', punctuated: 'Hom', t0: 2.8, t1: 3.1 },
          { w: 'nay', punctuated: 'nay', t0: 3.12, t1: 3.35 },
          { w: 'chung', punctuated: 'chung', t0: 3.38, t1: 3.65 },
          { w: 'ta', punctuated: 'ta', t0: 3.68, t1: 3.9 },
          { w: 'thu', punctuated: 'thu', t0: 3.95, t1: 4.18 },
          { w: 'moi', punctuated: 'moi.', t0: 4.2, t1: 4.5 },
        ];
        return {
          dur: 4.8,
          transcript: 'Xin chao cac ban. Hom nay chung ta thu moi.',
          utterances: [
            { t0: 0.3, t1: 1.9, text: 'Xin chao cac ban.', words: w1 },
            { t0: 2.8, t1: 4.5, text: 'Hom nay chung ta thu moi.', words: w2 },
          ],
          words: [...w1, ...w2],
        };
      },
    },
  );
  assert.equal(voWithDg.sttSrc, 'deepgram');
  assert.equal(voWithDg.segments.length, 2);
  assert.ok(fs.existsSync(path.join(stageADir, 'uploaded-vo.wav')));
  assert.ok(fs.existsSync(path.join(stageADir, 'vo-01.wav')));
  assert.ok(fs.existsSync(path.join(stageADir, 'vo-02.wav')));

  const updatedDg = updateCustomVoTranscript(stageADir, 'Cau thu nhat.\nCau thu hai.');
  assert.equal(updatedDg.segments[0].text, 'Cau thu nhat.');
  assert.equal(updatedDg.segments[1].text, 'Cau thu hai.');
  assert.equal(updatedDg.segments[0].sylSrc, 'deepgram');
  assert.equal(updatedDg.segments[0].syl.length, 3);

  const targetProjDir = path.join(cfg.projectsDir, 'proj-test-vo');
  fs.mkdirSync(targetProjDir, { recursive: true });
  const attachedVo = attachStagedCustomVoToProject(cfg, 'st-test-dg', targetProjDir, {
    transcript: 'Mo dau ngan gon.\nKet thuc ro rang.',
  });
  assert.equal(attachedVo.segments[0].text, 'Mo dau ngan gon.');
  assert.equal(attachedVo.segments[1].text, 'Ket thuc ro rang.');
  assert.ok(fs.existsSync(path.join(targetProjDir, 'vo', 'uploaded-vo.wav')));
  assert.ok(fs.existsSync(path.join(targetProjDir, 'vo', 'vo-01.wav')));
  assert.ok(fs.existsSync(path.join(targetProjDir, 'vo', 'vo-02.wav')));

  // 3B. Custom VO energy fallback + lockCustomVoNarrative + buildFreeTimeline duration fidelity
  const stageBDir = path.join(userVoStagingDir(cfg), 'st-test-fb');
  const voFallback = await ingestCustomVo(
    cfg,
    { buffer: voWavBuf, originalName: 'voice-fallback.wav', mime: 'audio/wav' },
    stageBDir,
    { id: 'st-test-fb' },
  );
  assert.equal(voFallback.sttSrc, 'silence');
  assert.equal(voFallback.segments.length, 2, 'energy fallback phai tach dung 2 doan thoai');
  assert.ok(String(voFallback.warning || '').length > 0, 'phai co canh bao khi khong co Deepgram');

  const lockedNar = lockCustomVoNarrative({
    beats: [
      { id: 'b1', goal: 'Hook', visual: 'Scene 1' },
      { id: 'b2', goal: 'Answer', visual: 'Scene 2' },
    ],
  }, voFallback);
  assert.equal(lockedNar.utterances.length, 2);
  assert.equal(lockedNar.utterances[0].id, voFallback.segments[0].id);

  // Mirror stageVoice scene alignment calculation and verify buildFreeTimeline matches uploaded audio length
  const seg0 = voFallback.segments[0];
  const seg1 = voFallback.segments[1];
  const scenes = [
    {
      name: 'Canh 1',
      lead: seg0.start,
      tail: Math.max(0.05, +(seg1.start - seg0.end).toFixed(3)),
      lines: [{ id: seg0.id, text: seg0.text, say: seg0.text, d: seg0.d, file: seg0.file }],
    },
    {
      name: 'Canh 2',
      lead: 0,
      tail: Math.max(0.15, +(voFallback.duration - seg1.end).toFixed(3)),
      lines: [{ id: seg1.id, text: seg1.text, say: seg1.text, d: seg1.d, file: seg1.file }],
    },
  ];
  const tl = buildFreeTimeline({ scenes, bpm: 100, fps: 30, target: voFallback.duration, allocateSlack: false });
  assert.ok(
    Math.abs(tl.duration - voFallback.duration) < 0.25,
    `timeline duration (${tl.duration}) phai khop file goc (${voFallback.duration}) trong 0.25s`,
  );

  // 4. staticRoutes serving & path traversal rejection
  const rBgm = await invokeStaticRoute(cfg, `/user-bgm/${bgmIngest.track.file}`);
  assert.equal(rBgm.status, 200, 'GET /user-bgm/<file> phai tra 200');
  assert.ok(rBgm.body.length > 1000, 'noi dung wav /user-bgm phai hop le');

  const rVo = await invokeStaticRoute(cfg, '/user-vo-staging/st-test-fb/uploaded-vo.wav');
  assert.equal(rVo.status, 200, 'GET /user-vo-staging/... phai tra 200');
  assert.ok(rVo.body.length > 1000, 'noi dung wav /user-vo-staging phai hop le');

  const rTrav = await invokeStaticRoute(cfg, '/user-bgm/../../package.json');
  assert.ok(rTrav.status === 403 || rTrav.status === 404, `path traversal phai bi chan (403/404), nhan ${rTrav.status}`);

  // Clean delete check for user BGM
  const afterDel = deleteUserBgm(cfg, bgmIngest.track.id);
  assert.equal(afterDel.removed, bgmIngest.track.id);
  assert.ok(!fs.existsSync(path.join(userBgmDir(cfg), bgmIngest.track.file)), 'file wav BGM phai bi xoa sau deleteUserBgm');
  assert.equal(getUserBgmTrack(cfg, bgmIngest.track.id), null);

  // 5. Stereo WAV encoder + energetic Shorts pace guard + native built-in BGM BPM lock
  const stL = makeToneSamples({ sr: 44100, duration: 1.5, freq: 220, amp: 0.4 });
  const stR = makeToneSamples({ sr: 44100, duration: 1.5, freq: 440, amp: 0.4 });
  const stWav = encodeStereoWav(stL, stR, 44100);
  const stParsed = parseWav(stWav);
  assert.ok(stParsed && stParsed.sr === 44100);
  assert.ok(Math.abs(stParsed.samples.length / stParsed.sr - 1.5) < 0.01, 'stereo WAV phai giu dung do dai 1.5s');

  assert.equal(effectivePaceOf({ tts: {} }, { shortsPacing: true }), SHORTS_BASE_PACE);
  assert.equal(effectivePaceOf({ tts: { tempo: 1.05 } }, { shortsPacing: true }), +(SHORTS_BASE_PACE * 1.05).toFixed(3));
  assert.equal(effectivePaceOf({ tts: { pace: 1.2 } }, { shortsPacing: true }), 1.2);
  assert.equal(effectivePaceOf({ tts: { tempo: 1.1 } }, { shortsPacing: false }), 1.1);
  assert.equal(effectivePaceOf({ tts: { tempo: 0.9 } }, { shortsPacing: false }), 0.9);

  const shortsSkip = tempoCorrection({ want: 60, got: 50.7, speech: 45.25, units: 249, minFactor: 1.0 });
  assert.equal(shortsSkip?.skipped, 'keep-energetic-pace', 'Shorts nhanh gon khong bi lam cham xuong 0.83x');

  const nativeBgmPlan = generateThemeAudioPlan({
    ...sbBase,
    customBgm: { mode: 'builtin', id: 'tech-pulse-60s', gain: 0.28 },
  }, sampleTl);
  assert.equal(nativeBgmPlan.sections[0]?.groove?.bpm, 104, 'built-in BGM phai giu nguyen BPM goc');
  assert.equal(nativeBgmPlan.mix?.musicDuckDb, -4.5);
  const nativeCompiled = compileAudioPlan(nativeBgmPlan, sampleTl);
  const nativeBgmEvt = nativeCompiled.events.find(e => e.kind === 'bgm' && e.bus === 'music');
  assert.equal(nativeBgmEvt?.playbackRate, 1, 'built-in BGM khong bi meo cao do playbackRate');

  // 5B. customBgm { mode: 'none' } disables music while keeping SFX cues; captions toggle persists via HTTP PATCH
  const mutedBgmPlan = generateThemeAudioPlan({
    ...sbBase,
    customBgm: { mode: 'none' },
  }, sampleTl);
  assert.equal(mutedBgmPlan.musicGain, 0, 'customBgm mode=none phai dat musicGain=0');
  assert.equal(mutedBgmPlan.sections.length, 0, 'customBgm mode=none khong duoc sinh music section');
  assert.ok(mutedBgmPlan.cues.length >= 1, 'customBgm mode=none van phai giu SFX cues');

  const patchServer = await startServer({ ...cfg, port: 0, host: '127.0.0.1' });
  try {
    const patchBase = `http://127.0.0.1:${patchServer.address().port}`;
    const patchAgent = new Agent(cfg);
    const patchId = patchAgent.create('Test BGM mute & captions toggle HTTP', {
      duration: 18,
      format: 'youtube',
      tts: { provider: 'vieneu', voiceId: 'Hải Đăng' },
    });
    const pDir = patchAgent.dir(patchId);
    const patchSb = {
      title: 'Test BGM mute & captions toggle',
      font: 'Be Vietnam Pro',
      creative: { planningVersion: 4, narration: 'voiceover', intent: 'test', direction: 'modern' },
      motion: { version: 2, captions: true },
      scenes: [{ name: 'Hook', visual: 'intro', lines: [{ id: 'u1', text: 'Xin chao', say: 'Xin chao', d: 2 }], render_plan: {} }],
    };
    const patchTl = {
      duration: 18,
      bpm: 100,
      bar: 2.4,
      fps: 30,
      scenes: [{ start: 0, dur: 18, bars: 7, name: 'Hook' }],
      events: [{ id: 'e1', scene: 0, t: 1.0, action: 'reveal' }],
      shots: [{ id: 's1', scene: 0, from: 0, to: 1 }],
      vo: [{ t: 0.4, d: 2.0, x: 'Xin chao', scene: 0 }],
    };
    fs.writeFileSync(path.join(pDir, 'storyboard.json'), JSON.stringify(patchSb, null, 2));
    fs.writeFileSync(path.join(pDir, 'timeline.json'), JSON.stringify(patchTl, null, 2));
    fs.writeFileSync(path.join(pDir, 'body.js'), 'const SCENES = [{ dur: 18, draw() {} }];');
    patchAgent._writeProject(patchId, 'const SCENES = [{ dur: 18, draw() {} }];', 'seed');

    const rBgmOff = await fetch(`${patchBase}/api/projects/${patchId}/bgm`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'none' }),
    });
    assert.equal(rBgmOff.status, 200, 'PATCH /bgm mode=none phai tra 200');
    const jBgmOff = await rBgmOff.json();
    assert.deepEqual(jBgmOff.customBgm, { mode: 'none' });
    const tlAfterMute = JSON.parse(fs.readFileSync(path.join(pDir, 'timeline.json'), 'utf8'));
    assert.equal(tlAfterMute.audioPlan.events.filter(e => e.kind === 'bgm').length, 0, 'PATCH /bgm mode=none phai bo toan bo su kien nhac nen');

    const rCapOff = await fetch(`${patchBase}/api/projects/${patchId}/captions`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ captions: false }),
    });
    assert.equal(rCapOff.status, 200, 'PATCH /captions false phai tra 200');
    const jCapOff = await rCapOff.json();
    assert.equal(jCapOff.captions, false);
    assert.ok(fs.readFileSync(path.join(pDir, 'header.js'), 'utf8').includes('"captions":false'), 'header.js phai ghi captions:false');
    assert.ok(fs.readFileSync(path.join(pDir, 'project.js'), 'utf8').includes('"captions":false'), 'project.js phai ghi captions:false');

    const rCapOn = await fetch(`${patchBase}/api/projects/${patchId}/captions`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ captions: true }),
    });
    assert.equal(rCapOn.status, 200, 'PATCH /captions true phai tra 200');
    const jCapOn = await rCapOn.json();
    assert.equal(jCapOn.captions, true);
    assert.ok(fs.readFileSync(path.join(pDir, 'header.js'), 'utf8').includes('"captions":{"y":'), 'header.js phai bat lai captions khi true');
  } finally {
    await new Promise(resolve => patchServer.close(resolve));
  }

  // 6. Custom VO 30s with 51 words & 2.03s tail: stageTimingReview & renderBlock must pass without _llm timing_edit
  const customSegs = [
    { id: 'u1', start: 0.46, end: 3.52, d: 3.06, text: 'Claude Code tro ly lap trinh ngay trong terminal', file: 'vo/vo-01.wav' },
    { id: 'u2', start: 3.52, end: 8.0, d: 4.48, text: 'cai dat chi voi mot dong lenh', file: 'vo/vo-02.wav' },
    { id: 'u3', start: 8.0, end: 13.44, d: 5.44, text: 'No doc ca kho ma suy nghi roi sua nhieu tep', file: 'vo/vo-03.wav' },
    { id: 'u4', start: 13.44, end: 19.495, d: 6.055, text: 'tu viet tu chay tu kiem chung ket qua', file: 'vo/vo-04.wav' },
    { id: 'u5', start: 19.495, end: 24.535, d: 5.04, text: 'Dung duoc o terminal IDE web va ca dien thoai', file: 'vo/vo-05.wav' },
    { id: 'u6', start: 24.535, end: 27.715, d: 3.18, text: 'Go Claude bat dau ngay', file: 'vo/vo-06.wav' },
  ];
  const regAgent = new Agent(cfg);
  const regId = regAgent.create('Tao video gioi thieu Claude Code', {
    duration: 30,
    format: 'tiktok',
    customVo: { id: 'st-reg', originalName: 'mix.m4a', duration: 30, sttSrc: 'deepgram', segments: customSegs },
  });
  const regDir = regAgent.dir(regId);
  fs.mkdirSync(path.join(regDir, 'vo'), { recursive: true });
  for (const s of customSegs) {
    fs.writeFileSync(path.join(regDir, s.file), bgmWav.subarray(0, 44 + 4800));
  }
  const baseShot = {
    id: 'a',
    from: 0,
    to: 1,
    engines: ['svg'],
    reason: 'diagram',
    focalEntity: 'terminal',
    meaningBefore: 'empty',
    meaningAfter: 'ready',
    visibleEvent: 'open terminal',
    cameraPurpose: 'focus',
    composition: 'center',
    acceptanceFrame: 'ready',
  };
  const regSb = {
    title: 'Claude Code',
    font: 'Be Vietnam Pro',
    bpm: 100,
    productionKit: { materials: ['ink'], helperSignatures: [], cameraConvention: 'static', entities: ['terminal'] },
    creative: { planningVersion: 4, narration: 'voiceover', voiceFraction: 0.9, intent: 'intro', ending: 'resolve' },
    scenes: [
      {
        name: 'Scene 1',
        lead: 0.46,
        tail: 0.03,
        render_plan: baseShot,
        shots: [baseShot],
        events: [],
        holds: [],
        utteranceIds: ['u1', 'u2', 'u3'],
        lines: [
          { id: 'u1', text: customSegs[0].text, say: customSegs[0].text, d: customSegs[0].d, gap: 0.02, file: customSegs[0].file },
          { id: 'u2', text: customSegs[1].text, say: customSegs[1].text, d: customSegs[1].d, gap: 0.077, file: customSegs[1].file },
          { id: 'u3', text: customSegs[2].text, say: customSegs[2].text, d: customSegs[2].d, gap: 0.06, file: customSegs[2].file },
        ],
      },
      {
        name: 'Scene 2',
        lead: 0.03,
        tail: 2.03,
        render_plan: { ...baseShot, id: 'b' },
        shots: [{ ...baseShot, id: 'b' }],
        events: [],
        holds: [],
        utteranceIds: ['u4', 'u5', 'u6'],
        lines: [
          { id: 'u4', text: customSegs[3].text, say: customSegs[3].text, d: customSegs[3].d, gap: 0.078, file: customSegs[3].file },
          { id: 'u5', text: customSegs[4].text, say: customSegs[4].text, d: customSegs[4].d, gap: 0.02, file: customSegs[4].file },
          { id: 'u6', text: customSegs[5].text, say: customSegs[5].text, d: customSegs[5].d, gap: 0, file: customSegs[5].file },
        ],
      },
    ],
  };
  fs.writeFileSync(path.join(regDir, 'storyboard.json'), JSON.stringify(regSb, null, 2));
  regAgent.saveMeta(regId, { planningVersion: 4, timingReview: { attempts: 1, status: 'needs_review' } });
  regAgent.stageTimeline(regId);
  regAgent._llm = async () => { throw new Error('LLM timing_edit must never be called for Custom VO'); };
  const customTimingRes = await regAgent.stageTimingReview(regId);
  assert.equal(customTimingRes.status, 'pass', 'Custom VO stageTimingReview phai pass bat ke 51/118 don vi hoac duoi >2s');
  assert.equal(customTimingRes.customVoLocked, true);
  assert.equal(customTimingRes.problems.length, 0);
  assert.equal(customTimingRes.pacing?.unexplained?.length || 0, 0, 'duoi Custom VO >2s phai duoc bo hold tu dong');
  assert.equal(renderBlock({ customVo: { segments: [{ id: 'u1' }] }, durationDrift: { want: 30, got: 30.4, pct: 0.013 } }), null, 'renderBlock phai bo qua drift cho Custom VO');

  // 7. Rhythm analysis accuracy on all built-in BGM tracks + user BGM sidecars + embedded-music Custom VO + runtime/studio API
  const builtinMan = JSON.parse(fs.readFileSync(path.join(baseCfg.root, 'assets', 'bgm', 'manifest.json'), 'utf8'));
  for (const loop of builtinMan.loops) {
    const analyzed = analyzeAudioFileRhythm(path.join(baseCfg.root, 'assets', 'bgm', loop.file), { ffmpeg: baseCfg.ffmpeg, isVoiceUpload: false, hintBpm: loop.bpm });
    assert.ok(analyzed && Math.abs(analyzed.bpm - loop.bpm) <= 1.5, `Built-in BGM ${loop.id}: expected ${loop.bpm} BPM, got ${analyzed?.bpm}`);
    const minConf = loop.id.startsWith('piano-healing-')
      ? 0
      : loop.id.startsWith('story-')
        ? 0.01
        : loop.id === 'noir-dossier-showreel-30s'
          ? 0.1
          : (loop.id.startsWith('cinematic-doc-') || loop.id.startsWith('chill-rnb-') || loop.id === 'viet-heritage-showreel-30s' || loop.id === 'luxury-velvet-showreel-30s')
            ? 0.15
            : 0.4;
    assert.ok(analyzed.beatConfidence >= minConf, `Built-in BGM ${loop.id} beatConfidence qua thap: ${analyzed.beatConfidence}`);
    assert.equal(analyzed.hasEmbeddedMusic, false);
  }
  const resolvedBuiltin = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 30, customBgm: { mode: 'builtin', id: 'tech-pulse-60s' } }, 30);
  assert.ok(resolvedBuiltin && Math.abs(resolvedBuiltin.bpm - 104) <= 1.5, 'resolveProjectMusicRhythm must resolve built-in MP3 BPM');
  const resolvedFunk = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 30, customBgm: { mode: 'builtin', id: 'funk-shorts-60s' } }, 30);
  assert.ok(resolvedFunk && Math.abs(resolvedFunk.bpm - 100) <= 1.5, 'resolveProjectMusicRhythm must resolve funk-shorts-60s ~100 BPM');
  const resolvedStory = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 30, customBgm: { mode: 'builtin', id: 'story-showreel-30s' } }, 30);
  assert.ok(resolvedStory && Math.abs(resolvedStory.bpm - 132) <= 1.5, 'resolveProjectMusicRhythm must resolve story-showreel-30s ~132 BPM');
  const resolvedSynthIndie = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 60, customBgm: { mode: 'builtin', id: 'synth-indie-120s' } }, 60);
  assert.ok(resolvedSynthIndie && Math.abs(resolvedSynthIndie.bpm - 125) <= 1.5, 'resolveProjectMusicRhythm must resolve synth-indie-120s ~125 BPM');
  const resolvedNeosoul = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 60, customBgm: { mode: 'builtin', id: 'neosoul-groove-60s' } }, 60);
  assert.ok(resolvedNeosoul && Math.abs(resolvedNeosoul.bpm - 105) <= 1.5, 'resolveProjectMusicRhythm must resolve neosoul-groove-60s ~105 BPM');
  const resolvedCinematic = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 90, customBgm: { mode: 'builtin', id: 'cinematic-doc-90s' } }, 90);
  assert.ok(resolvedCinematic && Math.abs(resolvedCinematic.bpm - 105) <= 1.5, 'resolveProjectMusicRhythm must resolve cinematic-doc-90s ~105 BPM');
  const resolvedChillRnb = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 90, customBgm: { mode: 'builtin', id: 'chill-rnb-90s' } }, 90);
  assert.ok(resolvedChillRnb && Math.abs(resolvedChillRnb.bpm - 96) <= 1.5, 'resolveProjectMusicRhythm must resolve chill-rnb-90s ~96 BPM');
  const resolvedNoirDossier = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 90, customBgm: { mode: 'builtin', id: 'noir-dossier-90s' } }, 90);
  assert.ok(resolvedNoirDossier && Math.abs(resolvedNoirDossier.bpm - 90) <= 1.5, 'resolveProjectMusicRhythm must resolve noir-dossier-90s ~90 BPM');
  const resolvedNewsPulse = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 60, customBgm: { mode: 'builtin', id: 'news-pulse-60s' } }, 60);
  assert.ok(resolvedNewsPulse && Math.abs(resolvedNewsPulse.bpm - 120) <= 1.5, 'resolveProjectMusicRhythm must resolve news-pulse-60s ~120 BPM');
  const resolvedPianoHealing = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 90, customBgm: { mode: 'builtin', id: 'piano-healing-90s' } }, 90);
  assert.ok(resolvedPianoHealing && Math.abs(resolvedPianoHealing.bpm - 76) <= 1.5, 'resolveProjectMusicRhythm must resolve piano-healing-90s ~76 BPM');
  const resolvedEpicHistory = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 90, customBgm: { mode: 'builtin', id: 'epic-history-90s' } }, 90);
  assert.ok(resolvedEpicHistory && Math.abs(resolvedEpicHistory.bpm - 90) <= 1.5, 'resolveProjectMusicRhythm must resolve epic-history-90s ~90 BPM');
  const resolvedVietHeritage = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 90, customBgm: { mode: 'builtin', id: 'viet-heritage-90s' } }, 90);
  assert.ok(resolvedVietHeritage && Math.abs(resolvedVietHeritage.bpm - 80) <= 1.5, 'resolveProjectMusicRhythm must resolve viet-heritage-90s ~80 BPM');
  const resolvedQuirkyComedy = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 60, customBgm: { mode: 'builtin', id: 'quirky-comedy-60s' } }, 60);
  assert.ok(resolvedQuirkyComedy && Math.abs(resolvedQuirkyComedy.bpm - 110) <= 1.5, 'resolveProjectMusicRhythm must resolve quirky-comedy-60s ~110 BPM');
  const resolvedAcousticKoc = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 60, customBgm: { mode: 'builtin', id: 'acoustic-koc-60s' } }, 60);
  assert.ok(resolvedAcousticKoc && Math.abs(resolvedAcousticKoc.bpm - 120) <= 1.5, 'resolveProjectMusicRhythm must resolve acoustic-koc-60s ~120 BPM');
  const resolvedLuxuryVelvet = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 90, customBgm: { mode: 'builtin', id: 'luxury-velvet-90s' } }, 90);
  assert.ok(resolvedLuxuryVelvet && Math.abs(resolvedLuxuryVelvet.bpm - 100) <= 1.5, 'resolveProjectMusicRhythm must resolve luxury-velvet-90s ~100 BPM');
  const resolvedCyberPulse = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 60, customBgm: { mode: 'builtin', id: 'cyber-pulse-60s' } }, 60);
  assert.ok(resolvedCyberPulse && Math.abs(resolvedCyberPulse.bpm - 95) <= 1.5, 'resolveProjectMusicRhythm must resolve cyber-pulse-60s ~95 BPM');
  const resolvedCuriousScience = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 90, customBgm: { mode: 'builtin', id: 'curious-science-90s' } }, 90);
  assert.ok(resolvedCuriousScience && Math.abs(resolvedCuriousScience.bpm - 110) <= 1.5, 'resolveProjectMusicRhythm must resolve curious-science-90s ~110 BPM');
  const resolvedLofiFocus = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 60, customBgm: { mode: 'builtin', id: 'lofi-focus-60s' } }, 60);
  assert.ok(resolvedLofiFocus && Math.abs(resolvedLofiFocus.bpm - 80) <= 1.5, 'resolveProjectMusicRhythm must resolve lofi-focus-60s ~80 BPM');
  const resolvedKineticShowreel = resolveProjectMusicRhythm({ ...baseCfg, projectsDir: cfg.projectsDir }, null, { duration: 30, customBgm: { mode: 'builtin', id: 'kinetic-showreel-30s' } }, 30);
  assert.ok(resolvedKineticShowreel && Math.abs(resolvedKineticShowreel.bpm - 128) <= 1.5, 'resolveProjectMusicRhythm must resolve kinetic-showreel-30s ~128 BPM');

  // User BGM ingest writes .rhythm.json & detects BPM; delete removes sidecar
  const synthBeatWav = makeMixedSpeechAndBeatWav({ sr: 44100, totalSec: 8.0, bpm: 122 });
  const rhyBgm = await ingestUserBgm(cfg, {
    buffer: synthBeatWav,
    originalName: 'Synth Beat 122.wav',
    mime: 'audio/wav',
  });
  assert.ok(rhyBgm.track?.rhythm, 'ingestUserBgm phai luu rhythm summary');
  assert.ok(rhyBgm.track.rhythm.bpm >= 120.5 && rhyBgm.track.rhythm.bpm <= 123.5, `User BGM BPM phai ~122, nhan ${rhyBgm.track.rhythm.bpm}`);
  const rhySidecar = path.join(userBgmDir(cfg), `${rhyBgm.track.id}.rhythm.json`);
  assert.ok(fs.existsSync(rhySidecar), 'ingestUserBgm phai ghi file .rhythm.json');

  // Clean VO must remain sr=44100 stereo & hasEmbeddedMusic=false
  assert.equal(voWithDg.sr, 44100);
  assert.equal(voWithDg.rhythm?.hasEmbeddedMusic, false);
  assert.equal(voFallback.rhythm?.hasEmbeddedMusic, false);
  const cleanVoPlan = generateThemeAudioPlan({ ...sbBase, customVo: voFallback }, sampleTl);
  assert.ok(cleanVoPlan.musicGain > 0 && cleanVoPlan.sections.length === 1, 'VO sach khong co nhac van phai co nhac nen AI');

  // Mixed speech + 122 BPM music Custom VO
  const mixedWav = makeMixedSpeechAndBeatWav({ sr: 44100, totalSec: 10.0, bpm: 122 });
  const stageMixedDir = path.join(userVoStagingDir(cfg), 'st-test-mixed');
  const voMixed = await ingestCustomVo(
    cfg,
    { buffer: mixedWav, originalName: 'voice-with-bgm.wav', mime: 'audio/wav' },
    stageMixedDir,
    { id: 'st-test-mixed' },
  );
  assert.equal(voMixed.rhythm?.hasEmbeddedMusic, true, 'VO co nhac nen phai duoc nhan dien hasEmbeddedMusic=true');
  assert.ok(voMixed.rhythm.bpm >= 120.5 && voMixed.rhythm.bpm <= 123.5, `BPM nhac trong VO phai ~122, nhan ${voMixed.rhythm.bpm}`);

  const mixedProjId = 'proj-mixed-vo-rhythm';
  const mixedProjDir = path.join(cfg.projectsDir, mixedProjId);
  fs.mkdirSync(mixedProjDir, { recursive: true });
  const attachedMixed = attachStagedCustomVoToProject(cfg, 'st-test-mixed', mixedProjDir, {
    transcript: 'Mo dau ngan gon voi nhac nen.\nPhan chinh ket noi nhip dap.',
  });
  assert.ok(fs.existsSync(path.join(mixedProjDir, 'vo', 'vo-rhythm.json')), 'attachStagedCustomVoToProject phai chep vo-rhythm.json');

  // Exact custom VO timeline + zero drift + auto music suppression + explicit BGM override
  const mixedScenes = attachedMixed.segments.map((s, idx) => ({
    name: `Scene ${idx + 1}`,
    intensity: idx === 0 ? 0.6 : 0.85,
    render_plan: { ...baseShot, id: `sh-${idx}` },
    shots: [{ ...baseShot, id: `sh-${idx}` }],
    events: [],
    holds: [],
    lines: [{ id: s.id, text: s.text, say: s.text, d: s.d, file: s.file, syl: s.syl, sylSrc: s.sylSrc }],
  }));
  const mixedAgent = new Agent(cfg);
  const autoMeta = { duration: 10, customVo: attachedMixed, customBgm: null };
  const resolvedVoRhythm = resolveProjectMusicRhythm(cfg, mixedProjDir, autoMeta, 10);
  assert.equal(resolvedVoRhythm?.source, 'custom-vo-bgm');
  const mixedTl = buildCustomVoTimeline({
    scenes: mixedScenes,
    customVo: attachedMixed,
    bpm: resolvedVoRhythm.bpm,
    fps: 30,
    musicRhythm: resolvedVoRhythm,
  });
  assert.equal(mixedTl.customVoTrack?.file, 'vo/uploaded-vo.wav');
  assert.equal(mixedTl.customVoTrack?.hasEmbeddedMusic, true);
  for (let i = 0; i < attachedMixed.segments.length; i++) {
    assert.ok(Math.abs(mixedTl.vo[i].t - attachedMixed.segments[i].start) < 0.002, 'Custom VO tl.vo phai khop tuyet doi seg.start');
  }
  mixedTl.events = [{ id: 's1-pop', scene: 0, t: 1.0, action: 'Bat chu lon xuat hien bat ngo', kind: 'boom' }];
  mixedTl.shots = [{ id: 's1-sh-0', scene: 0, start: 0, dur: mixedTl.scenes[0].dur }];
  mixedTl.rhythm = { ...attachedMixed.rhythm, source: 'custom-vo-bgm', drops: resolvedVoRhythm.drops, bars: resolvedVoRhythm.bars, hits: resolvedVoRhythm.hits };

  const suppressedPlan = generateThemeAudioPlan({ ...sbBase, customVo: attachedMixed }, mixedTl);
  assert.equal(suppressedPlan.musicGain, 0, 'VO da co nhac nen phai tat nhac AI (musicGain=0)');
  assert.equal(suppressedPlan.sections.length, 0);
  assert.equal(suppressedPlan.embeddedVoMusic, true);
  assert.ok(suppressedPlan.cues.length >= 1, 'SFX cues van phai duoc giu nguyen');
  const compiledSuppressed = compileAudioPlan(suppressedPlan, mixedTl);
  assert.equal(compiledSuppressed.musicGain, 0);
  assert.equal(compiledSuppressed.embeddedVoMusic, true);
  assert.notEqual(
    audioPlanKey(sbBase, mixedTl, sbBase.brief, null, attachedMixed),
    audioPlanKey(sbBase, mixedTl, sbBase.brief, null, voFallback),
    'audioPlanKey phai phan biet VO co nhac nen vs VO sach',
  );

  // Explicit user BGM override beats VO embedded music
  const overrideMeta = {
    duration: 10,
    customVo: attachedMixed,
    customBgm: { mode: 'user', id: rhyBgm.track.id, file: rhyBgm.track.file, name: rhyBgm.track.name, rhythm: rhyBgm.track.rhythm },
  };
  const resolvedOverride = resolveProjectMusicRhythm(cfg, mixedProjDir, overrideMeta, 10);
  assert.equal(resolvedOverride?.source, 'user-bgm');

  // makeHeader & codegenPrompt emit PROJECT.rhythm and scene-local beat/drop guidance
  const mixedSb = {
    title: 'Mixed Test',
    font: 'Inter',
    bpm: mixedTl.bpm,
    palette: { ink: '#0F172A', paper: '#F8FAFC', accent1: '#38BDF8', accent2: '#818CF8', accent3: '#F43F5E' },
    creative: { planningVersion: 4, narration: 'voiceover', intent: 'test', direction: 'modern' },
    scenes: mixedScenes,
  };
  mixedTl.audioPlan = compiledSuppressed;
  const hdr = makeHeader({ title: mixedSb.title, font: mixedSb.font, tl: mixedTl, format: 'tiktok', creative: mixedSb.creative });
  assert.ok(hdr.includes('"rhythm":'), 'makeHeader phai xuat PROJECT.rhythm');
  const cgPrompt = codegenPrompt({ sb: mixedSb, tl: mixedTl, header: hdr, format: 'tiktok', musicRhythm: resolvedVoRhythm });
  assert.ok(cgPrompt.includes('# NHỊP NHẠC THẬT ĐÃ PHÂN TÍCH'), 'codegenPrompt phai chen section nhip nhac that');
  assert.ok(cgPrompt.includes('V.bgmBass()'), 'codegenPrompt phai huong dan dung V.bgmBass()');
  assert.ok(cgPrompt.includes('TUYỆT ĐỐI CẤM'), 'codegenPrompt co VO phai cam gan nhip trong vao scale/vi tri chu va the');
  const silentSb = { ...mixedSb, creative: { ...mixedSb.creative, narration: 'none' }, scenes: mixedSb.scenes.map(sc => ({ ...sc, lines: [] })) };
  const cgSilentPrompt = codegenPrompt({ sb: silentSb, tl: { ...mixedTl, vo: [] }, header: hdr, format: 'tiktok', musicRhythm: resolvedVoRhythm });
  assert.ok(cgSilentPrompt.includes('V.bgmBar()') && cgSilentPrompt.includes('V.bgmDrop()'), 'codegenPrompt khong thoai phai giu V.bgmBar() va V.bgmDrop()');

  deleteUserBgm(cfg, rhyBgm.track.id);
  assert.ok(!fs.existsSync(rhySidecar), 'deleteUserBgm phai xoa file .rhythm.json');

  // Real user mix.m4a on disk (if present)
  const mixProjDirName = fs.readdirSync(baseCfg.projectsDir).find(d => d.startsWith('20261201-124835-'));
  if (mixProjDirName) {
    const mixWav = path.join(baseCfg.projectsDir, mixProjDirName, 'vo', 'uploaded-vo.wav');
    const mixMetaFile = path.join(baseCfg.projectsDir, mixProjDirName, 'vo', 'custom-vo.json');
    if (fs.existsSync(mixWav)) {
      const segs = fs.existsSync(mixMetaFile) ? JSON.parse(fs.readFileSync(mixMetaFile, 'utf8')).segments : null;
      const realRhy = analyzeWavRhythm(mixWav, { segments: segs, isVoiceUpload: true });
      assert.equal(realRhy?.hasEmbeddedMusic, true, 'File mix.m4a that phai duoc nhan dien co nhac nen');
      assert.ok(realRhy.bpm >= 118 && realRhy.bpm <= 122, `mix.m4a that BPM phai trong 118..122, nhan ${realRhy.bpm}`);
    }
  }

  // Runtime + Studio rhythm helper seek-safety in isolated Node vm sandbox
  const rtSrc = fs.readFileSync(path.join(baseCfg.root, 'web', 'runtime.js'), 'utf8');
  const stSrc = fs.readFileSync(path.join(baseCfg.root, 'web', 'studio.js'), 'utf8');
  const sandbox = {
    globalThis: null,
    console,
    Math,
    Number,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    Promise,
    JSON,
    Error,
    Symbol,
    URL,
    Blob: class {},
    Image: class {},
    DOMParser: class {},
    XMLSerializer: class {},
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    setTimeout,
    clearTimeout,
    document: { createElement: () => ({ getContext: () => null }) },
    navigator: {},
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(rtSrc, sandbox);
  vm.runInContext(stSrc, sandbox);
  const { R } = sandbox.MotionRuntime;
  const studio = new sandbox.MotionStudio(R, {});
  R.bpm = resolvedVoRhythm.bpm;
  R.sceneStart = 0;
  R.rhythmData = resolvedVoRhythm;
  const sampleAt = t => {
    R.now = t;
    return [R.bgmBeat(), R.bgmBar(), R.bgmBass(), R.bgmEnergy(), R.bgmDrop(), R.bgmHit(), R.bgmNextBeat(t), studio.bgmBeat(), studio.bgmBass()];
  };
  const s8a = sampleAt(8.0);
  const s1 = sampleAt(1.0);
  const s8b = sampleAt(8.0);
  assert.deepEqual(s8a, s8b, 'R.bgm*/V.bgm* phai tuyet doi seek-safe khi tua 8 -> 1 -> 8');
  assert.ok(s1.every(v => typeof v === 'number' && Number.isFinite(v)), 'Moi ham rhythm phai tra so huu han');
  const firstBeat = resolvedVoRhythm.beats[0] ?? 0;
  R.now = firstBeat;
  assert.ok(studio.bgmBeat() > 0.85, 'Tai dung moc beat dau tien studio.bgmBeat() phai gan 1.0');
  if (resolvedVoRhythm.drops[0]) {
    R.now = resolvedVoRhythm.drops[0].t + 0.01;
    assert.ok(studio.bgmDrop() > 0.4, 'Ngay tai diem drop studio.bgmDrop() phai bat manh');
  }
  R.rhythmData = null;
  R.now = 0.01;
  assert.equal(R.bgmBass(), 0);
  assert.equal(R.bgmDrop(), 0);

  // 9. Custom VO duration guard (before STT) & creditCost matching real VO duration
  const wav65 = encodeWav(makeToneSamples({ sr: 8000, duration: 65 }), 8000);
  let transcribeCalls60 = 0;
  const stage60Dir = path.join(userVoStagingDir(cfg), 'st-guard-60');
  await assert.rejects(
    () => ingestCustomVo(cfg, { buffer: wav65, originalName: 'long-65s.wav', mime: 'audio/wav' }, stage60Dir, {
      id: 'st-guard-60',
      maxDurationSec: 60,
      transcribeFn: async () => { transcribeCalls60++; return { words: [] }; },
    }),
    err => err.status === 403 && err.code === 'DURATION_LOCKED_FREE',
  );
  assert.equal(transcribeCalls60, 0, 'Khong duoc goi STT khi VO vuot tran goi Free 60s');

  const wav125 = encodeWav(makeToneSamples({ sr: 8000, duration: 125 }), 8000);
  let transcribeCalls120 = 0;
  const stage120Dir = path.join(userVoStagingDir(cfg), 'st-guard-120');
  await assert.rejects(
    () => ingestCustomVo(cfg, { buffer: wav125, originalName: 'long-125s.wav', mime: 'audio/wav' }, stage120Dir, {
      id: 'st-guard-120',
      transcribeFn: async () => { transcribeCalls120++; return { words: [] }; },
    }),
    err => err.status === 400 && err.code === 'VO_TOO_LONG',
  );
  assert.equal(transcribeCalls120, 0, 'Khong duoc goi STT khi VO vuot tran he thong 120s');

  const voGuardServer = await startServer({
    ...cfg,
    router: { url: 'http://127.0.0.1:9', model: 'mock-model', key: 'k' },
    port: 0,
    host: '127.0.0.1',
  });
  try {
    const guardBase = `http://127.0.0.1:${voGuardServer.address().port}`;
    const wav45 = encodeWav(makeToneSamples({ sr: 8000, duration: 45 }), 8000);
    const up45 = await fetch(`${guardBase}/api/audio/vo-upload`, {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-file-name': encodeURIComponent('vo-45s.wav'),
        'x-mime-type': 'audio/wav',
      },
      body: wav45,
    });
    assert.equal(up45.status, 201, 'VO 45s hop le');
    const j45 = await up45.json();
    const stagedVo45Id = j45?.customVo?.id;
    assert.ok(stagedVo45Id);

    const createWithVo = await fetch(`${guardBase}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        brief: 'Test VO duration sync',
        duration: 15,
        customVoId: stagedVo45Id,
      }),
    });
    assert.equal(createWithVo.status, 202, 'POST /api/projects voi VO 45s phai duoc tao');
    const { id: createdVoId } = await createWithVo.json();
    await fetch(`${guardBase}/api/projects/${encodeURIComponent(createdVoId)}/cancel`, {
      method: 'POST',
    }).catch(() => {});
    const createdMeta = JSON.parse(fs.readFileSync(path.join(cfg.projectsDir, createdVoId, 'meta.json'), 'utf8'));
    assert.ok(createdMeta.duration >= 44 && createdMeta.duration <= 46, `meta.duration phai dong bo ~45s; got ${createdMeta.duration}`);
  } finally {
    voGuardServer.closeAllConnections?.();
    await new Promise(resolve => voGuardServer.close(resolve));
  }

  console.log('selftest-audio-uploads: OK');
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
