import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Agent } from '../src/agent.mjs';
import { normalizeNarrative, reviewNarrative, applyNarrative, narrativePrompt, narrativeBudget } from '../src/narrative.mjs';
import { loadConfig } from '../src/config.mjs';
import { encodeWav } from '../src/wav.mjs';
import { TIMING_EDIT_SYSTEM } from '../src/editorial.mjs';

let count = 0; const pass = s => { count++; console.log('✔ ' + s); };
const text = 'Một bộ định tuyến phục vụ nhiều thiết bị trong nhà. Khi cân nhắc nâng cấp, hãy kiểm tra thiết bị tương thích và nhu cầu sử dụng của cả gia đình. Đặt bộ định tuyến ở vị trí thoáng, đo tốc độ tại nơi thường làm việc, rồi so sánh kết quả trước khi quyết định mua thiết bị mới.';
const direction = 'Giải thích chậm rãi, dễ hiểu; nhấn nhẹ vào điều kiện cần kiểm tra.';
const raw = { audience: 'người học', viewerQuestion: 'Khi nào cần nâng cấp?', takeaway: 'xem nhu cầu', narration: 'voiceover', voiceFraction: .65,
  script: text, utterances: [{ id: 'u1', text, say: direction }], facts: [], unknowns: [],
  beats: [{ id: 'b1', claim: 'xem nhu cầu', evidence: 'thiết bị kết nối', contribution: 'xem nhu cầu', utteranceIds: ['u1'] }], ending: { form: 'resolve', reason: 'trả lời' } };
const n = normalizeNarrative(raw);
assert.equal(n.utterances[0].say, text); assert.equal(n.utterances[0].deliveryNote, direction);
assert.deepEqual(normalizeNarrative(n), n); assert.equal(reviewNarrative({ ...n, utterances: [{ ...n.utterances[0], say: direction }] }).blocking, true);
const staleScript = normalizeNarrative({ ...raw, script: 'Bản lời cũ không còn đúng.' });
assert.equal(staleScript.script, text); assert.equal(reviewNarrative(staleScript).blocking, false);
assert.equal(normalizeNarrative({ ...raw, narration: 'none', utterances: [] }).script, '');
assert.doesNotMatch(narrativePrompt({ brief: 'test' }), /"say":"cách đọc tự nhiên"/);
assert.match(TIMING_EDIT_SYSTEM, /tự gọi TTS rồi đo WAV/);
pass('Response thực tế có say=hướng dẫn diễn xuất được chuẩn hóa thành text, note tách riêng và idempotent');

const stale = () => ({ title: 'Test', font: 'Geist', bpm: 100, creative: { planningVersion: 4, narration: 'voiceover', voiceFraction: .65 }, productionKit: {},
  scenes: [{ dur: 15, lead: .1, tail: .3, utteranceIds: ['u1'], events: [], holds: [], render_plan: {}, lines: [{ id: 'u1', text, say: direction, d: 2, file: 'old.wav', syl: [{ c: 'Giải', t0: 0, t1: .2 }], sylSrc: 'deepgram' }] }] });
const corrected = applyNarrative(stale(), raw).scenes[0].lines[0];
assert.equal(corrected.say, text); for (const key of ['d','file','syl','sylSrc']) assert.equal(Object.hasOwn(corrected, key), false);
const measured = stale(); measured.scenes[0].lines[0].say = text;
assert.equal(applyNarrative(measured, n).scenes[0].lines[0].d, 2);
pass('Đổi nội dung nói bỏ WAV/STT metadata cũ; đoạn đã đo đúng nội dung vẫn giữ thời lượng');

const requests = [];
const server = http.createServer(async (req, res) => {
  let body = ''; for await (const chunk of req) body += chunk;
  const j = JSON.parse(body); requests.push(j.text);
  const sr = 16000, length = Math.round(j.text.split(/\s+/).length / 5 * sr);
  res.writeHead(200, { 'content-type': 'audio/wav' }); res.end(encodeWav(Float32Array.from({ length }, (_, i) => Math.sin(i * .08) * .1), sr));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const cfg = loadConfig(); cfg.projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-contract-')); cfg.cacheDir = path.join(cfg.projectsDir, '.cache'); cfg.deepgram = { key: '' };
cfg.tts = { ...cfg.tts, url: `http://127.0.0.1:${server.address().port}`, key: 'mock', voiceId: 'mock', header: 'x-api-key' };
const agent = new Agent(cfg), id = agent.create('speech contract test', { duration: 15 }), dir = agent.dir(id);
const write = (name, obj) => fs.writeFileSync(path.join(dir, name), JSON.stringify(obj));
try {
  write('narrative.json', raw); write('storyboard.json', stale()); fs.mkdirSync(path.join(dir, 'vo'));
  write('timeline.json', { duration: 12.733333333333333, vo: [] });
  agent.saveMeta(id, { syllables: { timed: 1 }, timingReview: { attempts: 1 }, durationDrift: { want: 15, got: 12.733333333333333, pct: -.151 }, validation: { ok: true }, render: { verified: true } });
  assert.equal(agent.resumeFrom(id), 'tts'); assert.throws(() => agent.stageTimeline(id), /TTS cũ khác/);
  await assert.rejects(agent.stageTimingReview(id), /WAV chưa khớp/);
  pass('Project cũ có timeline/WAV vẫn resume từ TTS khi say sai; không dùng lượt timing edit để chữa sai audio');
  await agent.stageVoice(id); await agent.stageAnalyze(id); agent.stageTimeline(id);
  assert.deepEqual(requests, [text]);
  const sb = JSON.parse(fs.readFileSync(path.join(dir, 'storyboard.json'))), line = sb.scenes[0].lines[0];
  assert.equal(line.say, text); assert.ok(line.d > 6); assert.equal(line.deliveryNote, direction);
  assert.ok(line.syl.some(s => s.c.startsWith('tuyến'))); assert.ok(!line.syl.some(s => s.c === 'Giải'));
  assert.equal(agent.meta(id).render, null); assert.equal(agent.meta(id).timingReview, null);
  assert.ok(agent.meta(id).speechRate.spokenUnitsPerSec > 4.9);
  pass('Request HTTP TTS nhận nguyên văn cả đoạn; WAV/STT/tốc độ đo theo đúng nội dung, invalidation số đo cũ');
  await agent.stageVoice(id); assert.equal(requests.length, 1);
  pass('Tạo lại đoạn nói không đổi dùng cache, không tăng số request hoặc chia nhỏ voice theo quota');
  write('storyboard.json', { ...stale(), creative: { planningVersion: 3 } });
  await agent.stageVoice(id); assert.equal(requests.at(-1), direction);
  pass('Legacy v3 giữ hợp đồng say cũ; thay đổi chỉ áp dụng canonical narrative v4');

  assert.equal(narrativeBudget({ narration: 'voiceover', voiceFraction: 0.80 }, { duration: 30, language: 'vi' }).voiceFraction, 0.80);
  const gapNar = {
    audience: 'người học', viewerQuestion: 'Tại sao?', takeaway: 'do nhịp sinh học', narration: 'voiceover', voiceFraction: 0.82,
    script: 'Câu một dài tự nhiên để kiểm tra nhịp thở. Câu hai tiếp nối mạch lạc.',
    utterances: [
      { id: 'u1a', sourceId: 'u1', text: 'Câu một dài tự nhiên', say: 'Câu một dài tự nhiên' },
      { id: 'u1b', sourceId: 'u1', text: 'để kiểm tra nhịp thở.', say: 'để kiểm tra nhịp thở.' },
      { id: 'u2', sourceId: 'u2', text: 'Câu hai tiếp nối mạch lạc.', say: 'Câu hai tiếp nối mạch lạc.' },
    ],
    facts: [], unknowns: [],
    beats: [{ id: 'b1', claim: 'c1', evidence: 'ev', contribution: 'c1', utteranceIds: ['u1a', 'u1b', 'u2'] }],
    ending: { form: 'resolve', reason: 'rõ ràng' },
  };
  const expApplied = applyNarrative({ creative: { planningVersion: 4, scriptGenre: 'explainer' }, scenes: [{ utteranceIds: ['u1a', 'u1b', 'u2'], lines: [] }] }, gapNar);
  assert.equal(expApplied.scenes[0].lines[1].gap, 0);
  assert.equal(expApplied.scenes[0].lines[2].gap, 0.26);
  const shortApplied = applyNarrative({ creative: { planningVersion: 4, scriptGenre: 'creator_short' }, scenes: [{ utteranceIds: ['u1a', 'u1b', 'u2'], lines: [] }] }, gapNar);
  assert.equal(shortApplied.scenes[0].lines[2].gap, 0.15);
  pass('narrativeBudget giữ voiceFraction 0.80 và applyNarrative chừa gap 0.26s cho explainer / 0.15s cho creator_short');
} finally { server.closeAllConnections(); await new Promise(r => server.close(r)); fs.rmSync(cfg.projectsDir, { recursive: true, force: true }); }
console.log(`\n${count} kiểm thử speech contract đạt.`);
