#!/usr/bin/env node
/* Nhấn nhá ElevenLabs: một emphasis → giọng (tag/IN HOA/"..."), event neo âm tiết đo thật, SFX cue, hình runtime. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  capEmphasisDensity, elevenDirectedText, emphasisActionType, emphasisEventsFromTimeline,
  locateEmphasisUnits, normalizeEmphasis, supportsAudioTags,
} from '../src/emphasis.mjs';
import { normalizeNarrative, segmentNarrative, narrativePrompt, applyNarrative } from '../src/narrative.mjs';
import { buildEventPlan } from '../src/event-plan.mjs';
import { generateThemeAudioPlan } from '../src/theme-audio.mjs';
import { effectivePaceOf, ELEVEN_BASE_PACE, ELEVEN_EN_BASE_PACE, ELEVEN_EN_SHORTS_PACE, ELEVEN_SHORTS_PACE, synthRequest } from '../src/tts.mjs';

// 1. Locate/normalize: chỉ nhận cụm chép nguyên văn, không đoán.
assert.deepEqual(locateEmphasisUnits('Doanh thu đã tăng gấp đôi.', 'gấp đôi'), { unit: 4, units: 2 });
assert.equal(locateEmphasisUnits('Doanh thu đã tăng gấp đôi.', 'gấp ba'), null);
assert.equal(normalizeEmphasis({ word: 'không có', level: 3 }, 'Doanh thu tăng'), undefined);
const em = normalizeEmphasis({ word: '"Gấp đôi"', emotion: 'EXCITED', level: 9 }, 'Doanh thu đã tăng gấp đôi.');
assert.deepEqual(em, { word: 'Gấp đôi', unit: 4, units: 2, level: 3, emotion: 'excited' });
assert.equal(normalizeEmphasis({ word: 'gấp đôi', emotion: 'angry' }, 'tăng gấp đôi').emotion, undefined);

// 2. Chuỗi gửi ElevenLabs tự nhiên: tag diễn cảm đi đầu, KHÔNG nhồi "..." giữa cụm dính, IN HOA nhẹ chỉ ở level 3 hoặc model không nhận tag.
const line = { text: 'Chỉ trong ba ngày, doanh thu đã tăng gấp đôi.', say: 'Chỉ trong ba ngày, doanh thu đã tăng gấp đôi.',
  emphasis: normalizeEmphasis({ word: 'gấp đôi', emotion: 'excited', level: 3 }, 'Chỉ trong ba ngày, doanh thu đã tăng gấp đôi.') };
assert.equal(elevenDirectedText(line, 'eleven_v4_turbo'), '[excited] Chỉ trong ba ngày, doanh thu đã tăng GẤP ĐÔI.');
assert.equal(elevenDirectedText(line, 'eleven_turbo_v2_5'), 'Chỉ trong ba ngày, doanh thu đã tăng GẤP ĐÔI.');
assert.equal(elevenDirectedText({ ...line, emphasis: normalizeEmphasis({ word: 'gấp đôi', emotion: 'excited', level: 2 }, line.text) }, 'eleven_v4_turbo'),
  '[excited] Chỉ trong ba ngày, doanh thu đã tăng gấp đôi.');
assert.equal(line.text, 'Chỉ trong ba ngày, doanh thu đã tăng gấp đôi.');
const soft = { say: 'Nhưng không ai biết điều đó.', emphasis: normalizeEmphasis({ word: 'không ai', emotion: 'whispers', level: 2 }, 'Nhưng không ai biết điều đó.') };
assert.equal(elevenDirectedText(soft, 'eleven_v4'), '[whispers] Nhưng không ai biết điều đó.');
const afterComma = { say: 'Kết quả, thành công.', emphasis: normalizeEmphasis({ word: 'thành công', level: 2 }, 'Kết quả, thành công.') };
assert.equal(elevenDirectedText(afterComma, 'eleven_v4'), 'Kết quả, thành công.');
assert.equal(elevenDirectedText({ ...afterComma, emphasis: normalizeEmphasis({ word: 'thành công', level: 3 }, 'Kết quả, thành công.') }, 'eleven_v4'), 'Kết quả, THÀNH CÔNG.');
const enLine = { say: 'Global AI revenue jumped three hundred percent this year.', emphasis: normalizeEmphasis({ word: 'three hundred', emotion: 'confident', level: 2 }, 'Global AI revenue jumped three hundred percent this year.') };
assert.equal(elevenDirectedText(enLine, 'eleven_v4', 'en'), '[confident] Global AI revenue jumped three hundred percent this year.');
assert.equal(elevenDirectedText({ ...enLine, emphasis: normalizeEmphasis({ word: 'three hundred', emotion: 'confident', level: 3 }, enLine.say) }, 'eleven_v4', 'en'),
  '[confident] Global AI revenue jumped — THREE HUNDRED percent this year.');
assert.equal(elevenDirectedText({ say: 'Không nhấn.' }, 'eleven_v4'), 'Không nhấn.');
assert.ok(supportsAudioTags('eleven_v3') && supportsAudioTags('eleven_v4_turbo') && !supportsAudioTags('eleven_flash_v2_5'));

// 3. Mật độ nhấn nhá tự nhiên: ≤30% câu, tránh 2 câu nhấn liên tiếp, tối đa 1 cú level 3 cho ≤12 câu.
const many = Array.from({ length: 10 }, (_, i) => ({ id: `u${i}`, emphasis: { word: 'x', unit: 0, units: 1, level: 3 } }));
capEmphasisDensity(many);
const activeEmph = many.filter(u => u.emphasis);
assert.equal(activeEmph.length, 3);
assert.equal(many.filter(u => u.emphasis?.level === 3).length, 1);
for (let i = 1; i < many.length; i++) {
  assert.ok(!(many[i].emphasis && many[i - 1].emphasis), 'must not place emphasis on adjacent utterances when length >= 4');
}

// 4. Narrative giữ emphasis qua normalize + segment (đúng đoạn chứa từ nhấn) + applyNarrative.
const longText = 'Đây là một câu rất dài để thử chia đoạn đọc cho hệ thống TTS, và cuối cùng doanh thu đã tăng gấp đôi chỉ sau ba ngày.';
const narr = normalizeNarrative({ utterances: [{ id: 'u1', text: longText, emphasis: { word: 'gấp đôi', emotion: 'excited', level: 3 } }], beats: [] });
assert.equal(narr.utterances[0].emphasis.word, 'gấp đôi');
const seg = segmentNarrative(narr);
assert.ok(seg.utterances.length > 1);
const holders = seg.utterances.filter(u => u.emphasis);
assert.equal(holders.length, 1);
assert.ok(holders[0].text.includes('gấp đôi'));
const sb = { creative: { planningVersion: 4 }, scenes: [{ utteranceIds: seg.utterances.map(u => u.id), lines: [] }] };
applyNarrative(sb, seg);
assert.equal(sb.scenes[0].lines.filter(l => l.emphasis).length, 1);
// đổi emphasis ⇒ WAV cũ bị vô hiệu
sb.scenes[0].lines = sb.scenes[0].lines.map(l => ({ ...l, d: 1, file: 'vo/x.wav', ...(l.emphasis ? { emphasis: { ...l.emphasis, level: 1 } } : {}) }));
applyNarrative(sb, seg);
assert.equal(sb.scenes[0].lines.find(l => l.emphasis).d, undefined);
assert.equal(sb.scenes[0].lines.find(l => !l.emphasis).d, 1);

// 5. Prompt chỉ dạy emphasis khi giọng ElevenLabs.
assert.ok(narrativePrompt({ brief: 'x', expressiveVoice: true }).includes('"emphasis"'));
assert.ok(!narrativePrompt({ brief: 'x' }).includes('NHẤN NHÁ GIỌNG ĐỌC BIỂU CẢM'));

// 6. Event neo âm tiết đo thật + SFX cue (không chồng cue hình ±0.3s).
const syl = ['Chỉ', 'trong', 'ba', 'ngày,', 'doanh', 'thu', 'đã', 'tăng', 'gấp', 'đôi.'].map((c, i) => ({ c, t0: i * .25, t1: i * .25 + .22 }));
const tl = {
  duration: 6, scenes: [{ index: 0, start: 0, dur: 6 }],
  vo: [{ scene: 0, utteranceId: 'u1', t: .5, d: 2.5, x: line.text, syl, sylSrc: 'deepgram',
    emphasis: normalizeEmphasis({ word: 'gấp đôi', emotion: 'excited', level: 3 }, line.text) }],
};
const evs = emphasisEventsFromTimeline(tl);
assert.equal(evs.length, 1);
assert.equal(evs[0].id, 's1-emph-u1');
assert.equal(evs[0].t, .5 + 8 * .25);
assert.equal(evs[0].timingSource, 'aligned-unit');
assert.equal(evs[0].emphasis.level, 3);
const plan = buildEventPlan({ creative: {}, scenes: [{ events: [], shots: [] , render_plan: {} }] }, tl);
assert.ok(plan.events.some(e => e.id === 's1-emph-u1' && e.emphasis));
tl.events = plan.events; tl.shots = plan.shots;
const audio = generateThemeAudioPlan({ brief: 'video công nghệ', creative: {}, scenes: [{}] }, tl);
const cue = audio.cues.find(c => c.eventId === 's1-emph-u1');
assert.ok(cue, 'emphasis must create an SFX cue');
assert.equal(cue.actionType, 'impact');
assert.equal(cue.subtle, true, 'emphasis cue overlapping speech must use single-layer subtle recipe');
assert.ok(cue.offset < 0 && cue.filterHz <= 3400 && cue.gain <= 0.25, 'emphasis SFX must use slight pre-roll, soft gain and lowpass filter');
assert.equal(emphasisActionType({ level: 3, emotion: 'whispers' }), 'reveal');
assert.equal(emphasisActionType({ level: 2, emotion: 'surprised' }), 'whip');
assert.equal(emphasisActionType({ level: 1 }), 'highlight');
// level 1 & unaligned (interpolated-unit) must stay visual-only (no off-syllable SFX)
const unalignedTl = {
  duration: 6, scenes: [{ index: 0, start: 0, dur: 6 }],
  vo: [{ scene: 0, utteranceId: 'u2', t: .5, d: 2.5, x: line.text, syl: syl.map(x => ({ ...x, approx: true })), sylSrc: 'approx',
    emphasis: normalizeEmphasis({ word: 'gấp đôi', emotion: 'excited', level: 3 }, line.text) }],
};
const unalignedPlan = buildEventPlan({ creative: {}, scenes: [{ events: [], shots: [], render_plan: {} }] }, unalignedTl);
const unalignedAudio = generateThemeAudioPlan({ brief: 'video công nghệ', creative: {}, scenes: [{}] }, { ...unalignedTl, events: unalignedPlan.events, shots: unalignedPlan.shots });
assert.ok(!unalignedAudio.cues.some(c => c.eventId === 's1-emph-u2'), 'unaligned emphasis must NOT fire SFX');
const lv1Tl = {
  ...tl, vo: [{ ...tl.vo[0], utteranceId: 'u3', emphasis: normalizeEmphasis({ word: 'gấp đôi', emotion: 'confident', level: 1 }, line.text) }],
};
const lv1Plan = buildEventPlan({ creative: {}, scenes: [{ events: [], shots: [], render_plan: {} }] }, lv1Tl);
const lv1Audio = generateThemeAudioPlan({ brief: 'video công nghệ', creative: {}, scenes: [{}] }, { ...lv1Tl, events: lv1Plan.events, shots: lv1Plan.shots });
assert.ok(!lv1Audio.cues.some(c => c.eventId === 's1-emph-u3'), 'level 1 emphasis must stay visual-only');
// cue hình trùng thời điểm (cách < 2.2s) → nhường
const tl2 = { ...tl, events: [...plan.events, { id: 's1-hit', scene: 0, t: evs[0].t + 1.2, action: 'va chạm nổ tung', anchor: {} }] };
const audio2 = generateThemeAudioPlan({ brief: 'video công nghệ', creative: {}, scenes: [{}] }, tl2);
assert.ok(!audio2.cues.some(c => c.eventId === 's1-emph-u1'));
assert.ok(audio2.cues.some(c => c.eventId === 's1-hit'));

// 7. Nhịp ElevenLabs: tiếng Việt giữ nhịp gọn (1.12/1.18), tiếng Anh dùng nhịp tự nhiên (1.0/1.08); VieNeu giữ nguyên.
const elViCfg = { tts: { header: 'xi-api-key', url: 'https://api.elevenlabs.io', language: 'vi' } };
const elEnCfg = { tts: { header: 'xi-api-key', url: 'https://api.elevenlabs.io', language: 'en' } };
assert.equal(effectivePaceOf(elViCfg), ELEVEN_BASE_PACE);
assert.equal(effectivePaceOf(elViCfg, { shortsPacing: true }), ELEVEN_SHORTS_PACE);
assert.equal(effectivePaceOf(elEnCfg), ELEVEN_EN_BASE_PACE);
assert.equal(effectivePaceOf(elEnCfg, { shortsPacing: true }), ELEVEN_EN_SHORTS_PACE);
assert.equal(effectivePaceOf(elViCfg, { userSpeed: 1 }), 1);
assert.equal(effectivePaceOf(elViCfg, { userSpeed: 1.25 }), 1.25);
assert.equal(effectivePaceOf({ tts: {} }), 1);
assert.ok(ELEVEN_BASE_PACE > 1.05);
assert.equal(ELEVEN_EN_BASE_PACE, 1);
// chuỗi có tag vẫn đi nguyên vào request ElevenLabs
const rq = synthRequest({ tts: { header: 'xi-api-key', url: 'https://api.elevenlabs.io', model: 'eleven_v4_turbo', language: 'vi' } }, 'v', elevenDirectedText(line, 'eleven_v4_turbo'));
assert.ok(rq.body.text.startsWith('[excited]'));

// 8. Runtime: tự vẽ dịu (ring chỉ nổ ở level 3); codegen không bị bắt khai event emph; không rung handheld theo fps và không đúp hits.
const rt = fs.readFileSync('web/runtime.js', 'utf8');
assert.ok(rt.includes('_emphasisFrame') && rt.includes('_emphasisFx') && rt.includes('lv < 3') && rt.includes('frameEventBindings?.add(e.id)') && rt.includes('cue.emphasis'));
assert.ok(rt.includes('const k = t * fq;') && !rt.includes('t * fq * (R.fps'), 'handheld must use Hz directly without fps inflation');
assert.ok(rt.includes('hasEmphNear'), 'cam(hits) must suppress double-punch near ElevenLabs emphasis');
assert.ok(fs.readFileSync('src/prompts.mjs', 'utf8').includes('!e.emphasis'));

console.log('✔ ElevenLabs emphasis: nhấn nhá tự nhiên (tag + IN HOA level 3, không ... đứt mạch, ring chỉ ở level 3, nhịp riêng vi/en)');
