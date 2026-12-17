import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { loadConfig, ROOT } from '../src/config.mjs';
import { Agent, availableFonts } from '../src/agent.mjs';
import { compileAudioPlan, audioPlanKey } from '../src/audio-plan.mjs';
import { reviewAudioStems } from '../src/audio-review.mjs';
import { guardVisualPatch, sequenceSamples } from '../src/review-loop.mjs';
import { productionReport } from '../src/production.mjs';
import { runtimeApi } from '../src/prompts.mjs';
import { renderAudioStems } from '../src/render.mjs';
import { captureFrames, jpegSize, parseCritique } from '../src/critique.mjs';
import { validateProject } from '../src/validate.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { encodeWav, parseWav } from '../src/wav.mjs';
import { resolveModelFor } from '../src/llm.mjs';

let count = 0; const pass = text => { count++; console.log('✔ ' + text); };
const note = { kind: 'tone', wave: 'sine', midi: 60, dur: .6, attack: .03, release: .12, sustain: .5, gain: .1, pan: -.4, filterHz: 3500 };
const authored = { intent: 'từng bước nối hình', ending: 'nốt ngắn khép lại rồi yên', musicGain: .3, sfxGain: .7, duck: .4, space: .2,
  sections: [{ id: 'intro', start: 0, end: 2, intent: 'mở nhẹ', harmony: 'C đơn âm', timbre: 'sóng sine tổng hợp', notes: [{ id: 'n1', offset: .1, ...note }, { id: 'n2', offset: 1.2, ...note, midi: 67 }] }],
  cues: [{ id: 'c1', eventId: 's1-open', priority: 'nhỏ', offset: 0, ...note, kind: 'noise', dur: .15, release: .08, pan: .7 }] };
const tl = { duration: 2, fps: 30, bpm: 100, scenes: [{ start: 0, dur: 2 }], events: [{ id: 's1-open', scene: 0, t: .7, action: 'nối xong đường' }],
  shots: [{ id: 's1-main', scene: 0, start: 0, dur: 2, acceptanceAt: 1.8, acceptanceFrame: 'đường nối hoàn thành' }], vo: [{ t: .3, d: .8, file: 'vo.wav', x: 'thử lời', scene: 0 }] };
const plan = compileAudioPlan(authored, tl); tl.audioPlan = plan;
assert.equal(plan.events.find(e => e.id === 'c1').t, .7); assert.equal(plan.events.find(e => e.id === 'n2').midi, 67);
assert.equal(plan.version, 2);
const rich = compileAudioPlan({ ...authored, reverbTime: 1.8,
  sections: [{ ...authored.sections[0], id: 'intro2', groove: { bpm: 100, swing: .12, humanizeMs: 6, velocityJitter: .2 },
    voicing: { bass: 'bass sine giu nhip', pad: 'pad triangle giu hoa am', arp: 'arp sine chay 8 not', lead: 'lead mo rong cao do' },
    harmonyPreset: 'Am-F-C-G', notes: [{ id: 'n9', offset: .1, ...note }] }],
  cues: [{ ...authored.cues[0], id: 'c9', duckOverride: .3, panAuto: true }] }, tl);
assert.equal(rich.sections[0].groove.swing, .12);
assert.equal(rich.sections[0].voicing.bass.slice(0, 4), 'bass');
assert.equal(rich.sections[0].harmonyPreset, 'Am-F-C-G');
assert.equal(rich.events.find(e => e.id === 'c9').duckOverride, .3);
assert.equal(rich.events.find(e => e.id === 'c9').panAuto, true);
assert.equal(rich.reverbTime, 1.8);
assert.throws(() => compileAudioPlan({ ...authored, sections: [{ ...authored.sections[0], id: 'bad1', groove: { swing: 9 } }] }, tl));
assert.throws(() => compileAudioPlan({ ...authored, cues: [{ ...authored.cues[0], id: 'bad2', duckOverride: 9 }] }, tl));
pass('Audio phase1: groove/voicing/harmonyPreset/reverbTime/duckOverride/panAuto tuong thich nguoc');
for (const bad of [ { ...authored, cues: [{ ...authored.cues[0], eventId: 'invented' }] },
  { ...authored, cues: [{ ...authored.cues[0], kind: 'sample', file: 'fake.wav' }] },
  { ...authored, cues: [{ ...authored.cues[0], gain: '0.5' }] },
  { ...authored, cues: [{ ...authored.cues[0], dur: .01 }] },
  { ...authored, cues: [{ ...authored.cues[0], id: 'n1' }] } ]) assert.throws(() => compileAudioPlan(bad, tl));
pass('Audio builder giữ MIDI/cue event thật; từ chối ID giả, sample giả, sai kiểu, envelope và ID trùng');
const libraryTl = { ...tl, duration: 24, bpm: 130 };
const libraryRaw = { ...authored, sections: [{ ...authored.sections[0], end: 24, bgmId: 'tech-pulse-60s', bgmGain: .4, notes: [] }],
  cues: [{ id: 'sample-pop', eventId: 's1-open', priority: 'nhẹ', kind: 'sample', sampleId: 'pop', gain: .25, pan: .5 }] };
const libraryPlan = compileAudioPlan(libraryRaw, libraryTl);
assert.notEqual(audioPlanKey({}, libraryTl), audioPlanKey({}, { ...libraryTl, bpm: 100 }));
assert.equal(libraryPlan.events.find(e => e.kind === 'bgm').playbackRate, 1.25);
assert.equal(libraryPlan.events.find(e => e.kind === 'sample').file, 'pop.wav');
assert.equal(libraryPlan.events.find(e => e.kind === 'sample').dur, .16);
assert.ok(Math.abs(compileAudioPlan({ ...libraryRaw, sections: [{ ...libraryRaw.sections[0], groove: { bpm: 80 } }] }, libraryTl).events[0].playbackRate - (80 / 104)) < 1e-6);
for (const sampleId of ['../pop', 'C:\\pop', '/pop', 'https://host/pop', 'missing', '%2e%2e']) {
  assert.throws(() => compileAudioPlan({ ...libraryRaw, cues: [{ ...libraryRaw.cues[0], sampleId }] }, libraryTl));
}
assert.throws(() => compileAudioPlan({ ...libraryRaw, sections: [{ ...libraryRaw.sections[0], bgmId: '../tech-pulse-60s' }] }, libraryTl));
assert.throws(() => compileAudioPlan({ ...libraryRaw, sections: [{ ...libraryRaw.sections[0], bgmGain: 9 }] }, libraryTl));
pass('Sample/BGM chỉ dùng ID catalog; mặc định duration mẫu, BPM theo timeline/groove; chặn ID/path giả');
for (const type of ['sfx', 'bgm']) {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', type, 'manifest.json')));
  for (const entry of manifest.samples || manifest.loops) {
    const filePath = path.join(ROOT, 'assets', type, entry.file);
    const rawBuf = fs.readFileSync(filePath);
    if (entry.file.endsWith('.wav')) {
      const wav = parseWav(rawBuf);
      assert.equal(wav.sr, 44100); assert.ok(Math.abs(wav.samples.length / wav.sr - entry.dur) < .001);
      let peak = 0; for (const x of wav.samples) { assert.ok(Number.isFinite(x)); peak = Math.max(peak, Math.abs(x)); }
      assert.ok(peak > .01 && peak < 1, entry.id);
      assert.ok(Math.abs(wav.samples[0] - wav.samples.at(-1)) < .002, `${entry.id}: loop seam`);
      if (type === 'bgm') assert.equal(entry.dur, entry.bars * 4 * 60 / entry.bpm);
    } else {
      assert.ok(rawBuf.length > 100000, `${entry.id}: MP3 size must exceed 100 KB`);
      assert.ok(entry.bpm > 0 && entry.dur > 0 && entry.bars > 0, entry.id);
    }
  }
}
pass('19 WAV local: đúng duration/sample rate, không clipping, biên nối loop không nhảy mức lớn');
const upgradeRaw = { ...authored, sections: [{ ...authored.sections[0], end: 24, notes: [],
  arrangement: { style: 'upbeat', energy: .7, rootMidi: 60, mode: 'major', layers: ['bass', 'pad', 'arp', 'drums'] },
  groove: { bpm: 100, swing: .15, humanizeMs: 6, velocityJitter: .2 } }],
  cues: [{ id: 'type', eventId: 's1-open', kind: 'action', actionType: 'typing', count: 8, span: .6, priority: 1 }] };
const upgradeTl = { ...libraryTl, scenes: [{ start: 0, dur: 24 }], events: [{ ...tl.events[0], scene: 0 }] };
const upgradedPlan = compileAudioPlan(upgradeRaw, upgradeTl);
assert.deepEqual(upgradedPlan, compileAudioPlan(upgradeRaw, upgradeTl));
const typed = upgradedPlan.events.filter(e => e.groupId === 'type');
assert.equal(typed.length, 12, '8 typed transients + 4 pitched ticks');
assert.equal(typed.filter(e => e.kind === 'noise').length, 8);
assert.equal(typed.filter(e => e.kind === 'tone').length, 4);
assert.ok(typed.every(e => e.eventId === 's1-open' && e.t >= .7 && e.t + e.dur <= 24));
assert.ok(upgradedPlan.events.filter(e => e.bus === 'music').length > 150);
assert.ok(upgradedPlan.events.some(e => e.filterType === 'highpass'));
const straightPlan = compileAudioPlan({ ...upgradeRaw, sections: [{ ...upgradeRaw.sections[0], groove: { bpm: 100, swing: 0, humanizeMs: 0, velocityJitter: 0 } }] }, upgradeTl);
assert.notDeepEqual(upgradedPlan.events.map(e => [e.t, e.gain]), straightPlan.events.map(e => [e.t, e.gain]));
const cinematicPlan = compileAudioPlan({ ...upgradeRaw, sections: [{ ...upgradeRaw.sections[0], arrangement: { ...upgradeRaw.sections[0].arrangement, style: 'cinematic' } }] }, upgradeTl);
assert.notEqual(cinematicPlan.events.length, upgradedPlan.events.length, 'style changes actual rhythm');
const defaultKey = compileAudioPlan({ ...upgradeRaw, sections: [{ ...upgradeRaw.sections[0], arrangement: { style: 'upbeat' } }],
  cues: [{ ...upgradeRaw.cues[0], actionType: 'reveal' }] }, upgradeTl);
const defaultEvents = defaultKey.events.filter(e => e.groupId === 'type');
assert.equal(defaultEvents.find(e => e.kind === 'tone').midi, 72, 'action cue follows default C root');
assert.ok(defaultEvents.some(e => e.kind === 'noise'), 'reveal keeps its transient layer');
assert.doesNotThrow(() => compileAudioPlan({ ...upgradeRaw, sections: [{ ...upgradeRaw.sections[0], start: 41.1, end: 83.53 }] },
  { ...upgradeTl, duration: 83.53333333333333, bpm: 115 }));
const boundedAction = compileAudioPlan({ ...authored, sections: [], cues: [{ ...upgradeRaw.cues[0], span: 2 }] }, { ...tl, events: [{ ...tl.events[0], t: 1.9, scene: 0 }] });
assert.ok(boundedAction.events.every(e => e.t + e.dur <= 2 + 1e-6));
assert.throws(() => compileAudioPlan({ ...upgradeRaw, cues: [{ ...upgradeRaw.cues[0], count: 2.5 }] }, upgradeTl));
assert.throws(() => compileAudioPlan({ ...upgradeRaw, mix: { musicDuckDb: -30 } }, upgradeTl));
pass('Action groups neo event/cảnh thật; phối bass/pad/arp/drums deterministic, groove đổi thời điểm/velocity thật');
assert.throws(() => compileAudioPlan({ ...authored, sections: [], cues: [] }, tl), /silenceIntent/);
assert.equal(compileAudioPlan({ ...authored, sections: [], cues: [], silenceIntent: 'nghe lời thôi' }, tl).events.length, 0);
assert.doesNotMatch(runtimeApi(true), /Am–F–C–G|kick trên mỗi phách|Mỗi lần xuất hiện có SFX/);
assert.match(runtimeApi(false), /Am–F–C–G/);
assert.equal(await resolveModelFor({ router: { audioModel: 'test-audio' } }, 'audio_plan'), 'test-audio');
pass('Im lặng có chủ đích hợp lệ; prompt v4 bỏ công thức nhạc cũ; audio có route model riêng');

const body = "function s1(t){bg('#000000');ctx.fillStyle='#00ff00';ctx.fillRect(20+t*30,30,20,20);}\nconst SCENES=[{dur:2,draw:s1}];\nfunction score(K){throw new Error('visual score must never execute');}";
const bodyBound = body.replace('function s1(t){', "function s1(t){V.eventElapsed('s1-open',t);");
const problems = [{ scene: 1, severity: 'high', owner: 'visual', problem: 'vị trí sai' }];
guardVisualPatch(body, body.replace('20+t*30', '40+t*30'), problems);
assert.throws(() => guardVisualPatch(body, body.replace('dur:2', 'dur:3'), problems), /phạm vi/);
assert.throws(() => guardVisualPatch(body, body.replace('visual score', 'changed score'), problems), /phạm vi/);
assert.throws(() => guardVisualPatch(body, body, problems), /không thay đổi/);
const samples = sequenceSamples({ start: 0, dur: 2, fps: 30, events: tl.events, shots: tl.shots });
assert.deepEqual(samples.map(s => s.role), ['before', 'during', 'after', 'acceptance']);
assert.equal(samples[1].at, .7); assert.equal(samples[3].at, 1.8);
assert.throws(() => parseCritique('{"problems":[{"scene":1,"problem":"sai dữ kiện","owner":"unknown"}]}', 1, { strict: true, requireOwner: true }), /owner/);
pass('Visual patch chỉ thay scene được giao; mẫu ảnh ghi thời điểm trước/trong/sau và tiêu chí nghiệm thu');

const cfg = loadConfig(); cfg.projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-phase-c-'));
const artifacts = path.join(ROOT, '.cache', 'phase-c'); fs.mkdirSync(artifacts, { recursive: true });
const write = (dir, name, obj) => fs.writeFileSync(path.join(dir, name), JSON.stringify(obj));
let browser, server;
try {
  const agent = new Agent(cfg), id = agent.create('phase c test', { duration: 10 }), dir = agent.dir(id);
  const header = `const PROJECT=${JSON.stringify({ title: 'C', font: 'Geist', dur: 2, fps: 30, bpm: 100, captions: false, motion: { version: 3 }, creative: { planningVersion: 4 }, audioPlan: plan })};const SS=[0],VO=[];\n`;
  fs.writeFileSync(path.join(dir, 'header.js'), header); agent._writeProject(id, body, 'test');
  write(dir, 'timeline.json', tl); write(dir, 'storyboard.json', { title: 'C', creative: { planningVersion: 4 }, scenes: [{ name: 'nối đường', lines: [] }] });
  fs.writeFileSync(path.join(dir, 'vo.wav'), encodeWav(Float32Array.from({ length: 35280 }, (_, i) => Math.sin(i * .043) * .15), 44100));
  server = await startStaticServer(cfg); browser = await launchBrowser(cfg);
  const page = await browser.newPage(); await page.goto(pageUrl(server.base, id, { w: 480, h: 270 }, cfg));
  await page.waitForFunction(() => window.__ready || window.__error);
  assert.equal(await page.evaluate(() => window.__error || null), null);
  const wave = await page.evaluate(async () => {
    const result = {};
    for (const stem of ['mix','vo','music','sfx']) {
      const ac = new OfflineAudioContext(2, 154350, 44100); await window.__p._buildAudio(ac, 0, 0, false, stem);
      const buf = await ac.startRendering(); result[stem] = [...buf.getChannelData(0)];
    }
    let err = 0; for (let i = 0; i < result.mix.length; i++) err = Math.max(err, Math.abs(result.mix[i] - result.vo[i] - result.music[i] - result.sfx[i]));
    return { error: err, tail: Math.max(...result.sfx.slice(40000, 70000).map(Math.abs)),
      musicTail: Math.max(...result.music.slice(100000, 120000).map(Math.abs)) };
  });
  assert.ok(wave.error < 1e-5, `stem sum error ${wave.error}`); assert.ok(wave.tail > 0); assert.equal(wave.musicTail, 0);
  const muted = await page.evaluate(async () => { window.__p.mute.sfx = true; const a = await window.__audio('sfx'); window.__p.mute.sfx = false; return a.metrics.peak; });
  assert.equal(muted, 0);
  pass('Chromium: ba stem cộng đúng mix <1e-6; SFX có đuôi reverb và mute SFX cắt cả đuôi');
  const actual = await renderAudioStems(cfg, id, { base: server.base, tl });
  fs.writeFileSync(path.join(artifacts, 'audio-review.json'), JSON.stringify({ ...actual, additiveMaxError: wave.error }, null, 2));
  for (const [name, stem] of Object.entries(actual.stems)) fs.copyFileSync(path.join(dir, stem.file), path.join(artifacts, `${name}.wav`));
  assert.equal(actual.status, 'measured'); assert.equal(actual.composition, 'unreviewed');
  assert.ok(actual.stems.vo.metrics.rms > 0); assert.ok(actual.stems.sfx.metrics.rms > 0);
  for (const stem of Object.values(actual.stems)) { assert.ok(fs.statSync(path.join(dir, stem.file)).size > 44); assert.ok(stem.loudness, 'FFmpeg phải đo LUFS thật'); }
  assert.equal(actual.stems.mix.cues.find(c => c.id === 'c1').eventId, 's1-open');
  const decoded = await page.evaluate(async () => { const ac = new OfflineAudioContext(2, 44100, 44100), buf = await fetch(window.__p.o.assetBase + '/audio-stems/mix.wav').then(r => r.arrayBuffer()); return (await ac.decodeAudioData(buf)).duration; });
  assert.equal(decoded, 3.5);
  const unclipped = await page.evaluate(() => { const ac = new OfflineAudioContext(1, 1, 44100), buf = ac.createBuffer(1, 1, 44100); buf.getChannelData(0)[0] = 1.5; return MotionRuntime.wavBase64(buf, true); });
  assert.equal(Buffer.from(unclipped, 'base64').readFloatLE(44), 1.5);
  const loudBed = structuredClone(actual.stems); loudBed.vo.metrics.windows.forEach(w => w.rms = .001); loudBed.music.metrics.windows.forEach(w => w.rms = .1);
  assert.ok(reviewAudioStems(loudBed, tl).warnings.some(w => /masking/.test(w)));
  const quietBed = structuredClone(actual.stems);
  quietBed.vo.metrics.windows.forEach(w => w.rms = .1); quietBed.music.metrics.windows.forEach(w => w.rms = .00001);
  assert.ok(reviewAudioStems(quietBed, tl).warnings.some(w => /nhạc nền quá nhỏ/.test(w)));
  assert.ok(!reviewAudioStems(quietBed, { ...tl, audioPlan: { ...tl.audioPlan, musicGain: 0 } }).warnings.some(w => /nhạc nền quá nhỏ/.test(w)));
  loudBed.mix.metrics.clipped = 2; assert.ok(reviewAudioStems(loudBed, tl).warnings.some(w => /full scale/.test(w)));
  const status = productionReport({ versions: 1, audioReview: { ...actual, version: 1 } });
  assert.match(status.audio, /^measured/); assert.equal(status.audioComposition, 'unreviewed');
  assert.equal(productionReport({ versions: 2, audioReview: { ...actual, version: 1 } }).audio, 'unreviewed');
  pass('Stem WAV/LUFS thật + cảnh báo RMS masking/clipping; đo kỹ thuật không biến thành duyệt nhạc');
  const cap = await captureFrames(cfg, id, { tl, starts: [0], dur: [2], fps: 30, base: server.base, sequence: true });
  assert.equal(cap.files[0].samples.length, 4); const strip = jpegSize(fs.readFileSync(path.join(dir, cap.files[0].file)));
  assert.equal(strip.w, 480 * 4); assert.equal(strip.h, 270);
  fs.copyFileSync(path.join(dir, cap.files[0].file), path.join(artifacts, 'sequence.jpg'));
  const jpeg = await page.evaluate(async () => { const img = new Image(); img.src = await fetch(window.__p.o.assetBase + '/critic/s1-sequence.jpg').then(r => r.blob()).then(b => URL.createObjectURL(b)); await img.decode(); return img.naturalWidth; });
  assert.equal(jpeg, strip.w);
  pass('Dải ảnh tồn tại và giải mã được qua server, giữ đúng tỷ lệ bốn thời điểm');
  // No score() in managed projects: both static and browser validation must accept it.
  agent._writeProject(id, body.slice(0, body.indexOf('\nfunction score')), 'managed without score');
  const validation = await validateProject(cfg, id, { base: server.base, browser });
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  assert.ok(!(validation.warns || []).some(x => /quá ít|không có cue SFX|kết cần một chốt/.test(x)), JSON.stringify(validation.warns));
  pass('V4 không cần visual score; validator bỏ quota SFX nhưng vẫn chạy browser/seek');
  const libraryAudio = await page.evaluate(async ({ plan, upgraded }) => {
    const p = window.__p; p.proj.PROJECT.audioPlan = plan; p.dur = 24;
    const render = async (stem, from = 0, duration = 25) => {
      const ac = new OfflineAudioContext(2, Math.round(duration * 44100), 44100);
      const k = await p._buildAudio(ac, from, 0, false, stem), b = await ac.startRendering();
      return { data: b.getChannelData(0), issues: k.issues, cues: k.stats.cues };
    };
    const audio = {}; for (const stem of ['mix', 'vo', 'music', 'sfx']) audio[stem] = await render(stem);
    const peak = a => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    let sumError = 0;
    for (let i = 0; i < audio.mix.data.length; i++) sumError = Math.max(sumError,
      Math.abs(audio.mix.data[i] - audio.vo.data[i] - audio.music.data[i] - audio.sfx.data[i]));
    const repeat = await render('music'); let repeatError = 0;
    for (let i = 0; i < repeat.data.length; i++) repeatError = Math.max(repeatError, Math.abs(repeat.data[i] - audio.music.data[i]));
    const seekAt = 17.4, seek = await render('music', seekAt, 1); let seekError = 0;
    for (let i = 4410; i < 22050; i++) seekError = Math.max(seekError, Math.abs(seek.data[i] - audio.music.data[Math.round(seekAt * 44100) + i]));
    p.mute.music = true; const mutedMusic = peak((await render('music', 0, 2)).data); p.mute.music = false;
    p.mute.sfx = true; const mutedSfx = peak((await render('sfx', 0, 2)).data); p.mute.sfx = false;
    const result = { sumError, repeatError, seekError, mutedMusic, mutedSfx, issues: audio.mix.issues,
      music: peak(audio.music.data), sfx: peak(audio.sfx.data), afterLoop: peak(audio.music.data.slice(17 * 44100, 18 * 44100)),
      afterEnd: peak(audio.music.data.slice(24 * 44100)), cues: audio.mix.cues,
      loaded: [...p._sampleRaw.keys()] };
    const rms = a => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
    p.proj.PROJECT.audioPlan = { ...plan, mix: { mode: 'legacy' } };
    const legacy = await render('music'); result.bedBoostDb = 20 * Math.log10(rms(audio.music.data) / rms(legacy.data));
    p.proj.PROJECT.audioPlan = { ...plan, musicGain: 0 }; result.zeroMusic = peak((await render('music', 0, 2)).data);
    p.proj.PROJECT.audioPlan = { ...plan, sfxGain: 0 }; result.zeroSfx = peak((await render('sfx', 0, 2)).data);
    p.proj.PROJECT.audioPlan = upgraded;
    const arranged = await render('mix', 0, 4), arrangedMusic = await render('music', 0, 4);
    result.arrangedPeak = peak(arranged.data); result.arrangedMusicRms = rms(arrangedMusic.data); result.arrangedIssues = arranged.issues;
    p.proj.PROJECT.audioPlan = { ...plan, events: plan.events.map(e => ({ ...e, file: 'missing-test.wav' })) };
    const fallback = await render('mix', 0, 2); result.fallbackPeak = peak(fallback.data); result.fallbackIssues = fallback.issues;
    return result;
  }, { plan: libraryPlan, upgraded: upgradedPlan });
  assert.deepEqual(libraryAudio.issues, []);
  assert.deepEqual(libraryAudio.loaded.sort(), ['bgm/tech-pulse-60s.mp3', 'sfx/pop.wav']);
  assert.ok(libraryAudio.sumError < 1e-6, JSON.stringify(libraryAudio));
  assert.equal(libraryAudio.repeatError, 0); assert.ok(libraryAudio.seekError < 2e-4, `seek error ${libraryAudio.seekError}`);
  assert.equal(libraryAudio.mutedMusic, 0); assert.equal(libraryAudio.mutedSfx, 0);
  assert.ok(libraryAudio.music > 0 && libraryAudio.sfx > 0 && libraryAudio.afterLoop > 0);
  assert.equal(libraryAudio.afterEnd, 0);
  assert.equal(libraryAudio.fallbackIssues.length, 2); assert.ok(libraryAudio.fallbackPeak > 0);
  assert.ok(libraryAudio.bedBoostDb > 8, JSON.stringify(libraryAudio));
  assert.equal(libraryAudio.zeroMusic, 0); assert.equal(libraryAudio.zeroSfx, 0);
  assert.ok(libraryAudio.arrangedPeak > 0 && libraryAudio.arrangedPeak < 1); assert.ok(libraryAudio.arrangedMusicRms > .01);
  assert.deepEqual(libraryAudio.arrangedIssues, []);
  pass('Chromium: WAV sample/BGM thật, lặp qua biên loop, seek đúng phase/BPM, deterministic, stem sum/mute và fallback thiếu file');
  pass('Mixer: BGM tăng mức thực >8dB so với legacy, gain=0 giữ im lặng; arrangement có năng lượng và không clipping');
  await page.route('**/assets/sfx/delayed-pop.wav', async route => {
    await new Promise(r => setTimeout(r, 300));
    await route.fulfill({ contentType: 'audio/wav', body: fs.readFileSync(path.join(ROOT, 'assets/sfx/pop.wav')) });
  });
  const previewStart = await page.evaluate(async plan => {
    const p = window.__p;
    p.proj.PROJECT.audioPlan = { ...plan, events: plan.events.filter(e => e.kind === 'sample').map(e => ({ ...e, file: 'delayed-pop.wav' })) };
    p.t = 0; await p.play();
    const start = { future: p._K.playBase > p.ac.currentTime, base: p._K.playBase, issues: p._K.issues };
    p.pause(); return start;
  }, libraryPlan);
  assert.equal(previewStart.future, true, JSON.stringify(previewStart)); assert.ok(previewStart.base > .2); assert.deepEqual(previewStart.issues, []);
  pass('Preview: tải sample chậm 300ms vẫn đặt lại clock trước khi phát, không lệch hình/tiếng');
  await page.close();

  const audioAgent = new Agent(cfg, { base: server.base }), audioId = audioAgent.create('audio ownership control'), audioDir = audioAgent.dir(audioId);
  const authoredTl = structuredClone(tl); delete authoredTl.audioPlan;
  write(audioDir, 'timeline.json', authoredTl); write(audioDir, 'storyboard.json', { title: 'Audio', font: 'Catalog Ghost', creative: { planningVersion: 4 }, scenes: [{ name: 'nối', lines: [], render_plan: {} }] });
  fs.copyFileSync(path.join(dir, 'vo.wav'), path.join(audioDir, 'vo.wav'));
  let audioCalls = 0, recipe = authored;
  audioAgent._llm = async (_id, label) => { assert.equal(label, 'audio_plan'); audioCalls++; return { text: JSON.stringify(recipe) }; };
  const generated = await audioAgent.stageAudioPlan(audioId); await audioAgent.stageAudioPlan(audioId); assert.equal(audioCalls, 0);
  assert.equal(generated.sections.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(audioDir, 'audio-plan.json'))).source, 'generated');
  assert.equal(JSON.parse(fs.readFileSync(path.join(audioDir, 'storyboard.json'))).font, availableFonts(cfg)[0]);
  authoredTl.events[0].t = .8; write(audioDir, 'timeline.json', authoredTl);
  assert.equal((await audioAgent.stageAudioPlan(audioId)).events.find(e => e.eventId === 's1-open').t, .8); assert.equal(audioCalls, 0);
  audioAgent._writeProject(audioId, bodyBound, 'audio control');
  const voiceBefore = fs.readFileSync(path.join(audioDir, 'vo.wav'));
  recipe = { ...authored, musicGain: .12 };
  const editedAudio = await audioAgent.edit(audioId, 'Giảm âm lượng nhạc nền');
  assert.equal(editedAudio.ok, true, JSON.stringify(editedAudio.errors)); assert.equal(audioCalls, 1);
  assert.equal(audioAgent.currentBody(audioId), bodyBound); assert.deepEqual(fs.readFileSync(path.join(audioDir, 'vo.wav')), voiceBefore);
  assert.equal(JSON.parse(fs.readFileSync(path.join(audioDir, 'timeline.json'))).audioPlan.musicGain, .12);
  assert.match(audioAgent.meta(audioId).production.audio, /^measured/);
  const savedHeader = fs.readFileSync(path.join(audioDir, 'header.js'), 'utf8');
  recipe = { ...authored, cues: [{ ...authored.cues[0], eventId: 'bad' }] };
  await assert.rejects(audioAgent.edit(audioId, 'Đổi nhạc nền'), /eventId/);
  assert.equal(fs.readFileSync(path.join(audioDir, 'header.js'), 'utf8'), savedHeader); assert.equal(audioAgent.currentBody(audioId), bodyBound);
  pass('Agent audio plan cache đổi theo event clock; sửa nhạc chỉ gọi audio role, giữ visual/WAV, recipe sai rollback');

  // Exercise actual loop mutation and metadata with deterministic model/validator doubles.
  const seed = () => { agent._writeProject(id, body, 'seed'); agent.saveMeta(id, { validation: { ok: true, motionAudit: { ok: true } }, reviewLoop: null }); };
  agent.stageAudioReview = async () => null;
  agent.stageValidate = async () => { const v = { ok: true, motionAudit: { ok: true } }; agent.saveMeta(id, { validation: v }); return v; };
  let criticCalls = 0, editCalls = 0;
  agent.stageCritique = async () => { criticCalls++; const problems = criticCalls === 1 ? [{ scene: 1, severity: 'high', owner: 'visual', problem: 'x' }, { scene: 1, severity: 'med', owner: 'visual', problem: 'y' }] : criticCalls === 2 ? [{ scene: 1, severity: 'med', owner: 'visual', problem: 'y' }] : []; const r = { problems }; agent.saveMeta(id, { critique: r }); return r; };
  agent._llm = async (_id, label) => { assert.equal(label, 'edit'); editCalls++; return { text: JSON.stringify({ patches: [{ find: editCalls === 1 ? '20+t*30' : '40+t*30', replace: editCalls === 1 ? '40+t*30' : '60+t*30' }] }) }; };
  seed(); const clean = await agent.stageReview(id);
  assert.equal(clean.accepted, 2, JSON.stringify(clean)); assert.equal(clean.attempts, 2); assert.equal(clean.status, 'reviewed_clear');
  await agent.stageReview(id); assert.equal(editCalls, 2); assert.equal(criticCalls, 3);
  assert.equal(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'), JSON.stringify(tl));
  pass('Hai patch có tiến bộ được nhận, gọi lại không đốt model; timeline/WAV giữ nguyên');
  seed(); criticCalls = 0; editCalls = 0;
  agent.stageCritique = async () => { criticCalls++; const r = { problems, files: cap.files }; fs.writeFileSync(path.join(dir, cap.files[0].file), criticCalls === 1 ? 'original evidence' : 'candidate evidence'); agent.saveMeta(id, { critique: r }); return r; };
  agent._llm = async () => { editCalls++; return { text: JSON.stringify({ patches: [{ find: '20+t*30', replace: '40+t*30' }] }) }; };
  const rollback = await agent.stageReview(id);
  assert.equal(rollback.accepted, 0); assert.equal(rollback.stop, 'no_improvement'); assert.equal(editCalls, 1);
  assert.equal(agent.currentBody(id), body); assert.equal(fs.readFileSync(path.join(dir, cap.files[0].file), 'utf8'), 'original evidence');
  assert.equal(agent.meta(id).validation.ok, true); assert.equal(agent.meta(id).render, null);
  pass('Không tiến bộ: dừng một lượt, rollback code/ảnh/validation; không giữ export cũ');
  seed();
  agent.stageValidate = async () => ({ ok: false, errors: ['test technical failure'], motionAudit: { ok: false } });
  const broken = await agent.stageReview(id); assert.equal(broken.accepted, 0); assert.equal(agent.currentBody(id), body); assert.equal(agent.meta(id).validation.ok, true);
  pass('Patch làm hỏng technical/seek bị hoàn tác trước khi gọi critic lần nữa');
  seed(); let unsafe = 0;
  agent.stageCritique = async () => ({ problems: [{ ...problems[0], owner: 'script' }, { ...problems[0], owner: 'timing' }, { ...problems[0], owner: 'audio' }] });
  agent._llm = async () => { unsafe++; throw new Error('must not call visual patch'); };
  const routed = await agent.stageReview(id); assert.equal(unsafe, 0); assert.equal(routed.status, 'needs_review'); assert.deepEqual(routed.routes.map(p => p.owner), ['script','timing','audio']);
  pass('Lỗi script/timing/audio được trả đúng owner, không viết lại visual hoặc VO để né lỗi');
  seed(); agent.stageCritique = async () => null;
  assert.equal((await agent.stageReview(id)).status, 'unreviewed'); assert.equal(unsafe, 0);
  pass('Critic mất kết nối giữ unreviewed, không gọi patch hoặc tự nhận đã duyệt');
  let timeoutCalls = 0;
  const slow = http.createServer(async (req, res) => { timeoutCalls++; for await (const chunk of req) {} setTimeout(() => { if (!res.destroyed) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"choices":[{"message":{"content":"{}"}}]}'); } }, 200); });
  await new Promise(r => slow.listen(0, '127.0.0.1', r));
  try {
    const limited = new Agent({ ...cfg, router: { ...cfg.router, url: `http://127.0.0.1:${slow.address().port}`, codeModel: 'test-only', callTimeoutMs: 10000, idleTimeoutMs: 10000 } });
    const limitedId = limited.create('timeout test');
    limited.saveMeta(limitedId, { reviewLoop: { status: 'in_progress', deadlineMs: Date.now() + 80, initialCost: 0, limits: { tokens: 50000 } } });
    await assert.rejects(limited._llm(limitedId, 'edit', [{ role: 'user', content: 'test' }]), /LLM_CALL_TIMEOUT/);
    assert.equal(timeoutCalls, 1);
    limited.saveMeta(limitedId, { reviewLoop: { status: 'in_progress', deadlineMs: Date.now() - 1, initialCost: 0, limits: { tokens: 50000 } } });
    await assert.rejects(limited._llm(limitedId, 'edit', []), /ngân sách/); assert.equal(timeoutCalls, 1);
  } finally { slow.closeAllConnections(); await new Promise(r => slow.close(r)); }
  pass('Review deadline hủy request model thật tới mock chậm, không retry; hết budget không mở request mới');
} finally { await browser?.close(); await server?.close(); fs.rmSync(cfg.projectsDir, { recursive: true, force: true }); }
console.log(`\n${count} kiểm thử Phase C đạt.`);
