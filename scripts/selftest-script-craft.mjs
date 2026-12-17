import assert from 'node:assert/strict';
import {
  ARCHETYPES,
  HOOK_TYPES,
  CREATIVE_BRIEF_SYSTEM,
  normalizeCreativeBrief,
  creativeBriefPrompt,
  creativeBriefDigest,
} from '../src/creative-brief.mjs';
import { NARRATIVE_SYSTEM, narrativePrompt, normalizeNarrative } from '../src/narrative.mjs';
import { buildNarrativeGenreGuide } from '../src/script-genres.mjs';
import { STORYBOARD_SYSTEM, storyboardPrompt, CODEGEN_SYSTEM, codegenPrompt, runtimeApi } from '../src/prompts.mjs';
import { REEL_CODEGEN_SYSTEM } from '../src/reel/codegen.mjs';
import { exaQueriesFromBrief } from '../src/research.mjs';
import { repairStoryboardV4 } from '../src/agent.mjs';
import { reviewStoryboardStructure } from '../src/event-plan.mjs';

// 1. Constants & archetype/hook coverage
assert.ok(ARCHETYPES.includes('satire'), 'ARCHETYPES must support satire');
assert.ok(HOOK_TYPES.includes('in_media_res'), 'HOOK_TYPES must support in_media_res');

// 2. Duration-scaled arc steps (15s->3, 30s->4, 60s->8, 120s->12)
const sampleResearch = { facts: [] };
const mkRaw = (stepsCount) => ({
  videoType: 'story',
  archetype: 'satire',
  thesis: 'Khán giả cười trước rồi tự kiểm chứng sau.',
  viewerQuestion: 'Sao cái tên bị trêu thành tâm điểm?',
  motif: { subject: 'Cục ngọc 3D đội mũ bảo hiểm', why: 'Biến hình theo từng chặng' },
  hook: {
    options: [{ type: 'in_media_res', text: 'Bắt đầu thẳng vào cú lật bất ngờ.' }],
    chosen: 0,
    reason: 'Giữ chân 3 giây đầu',
  },
  arc: Array.from({ length: stepsCount }, (_, i) => ({
    purpose: `Bước ${i + 1}`,
    emotion: 'tò mò',
    ...(i === 2 ? { rehook: 'Nhưng ngay lúc đó...' } : {}),
  })),
  callback: 'Nhắc lại bảng tên đầu clip với góc nhìn mới.',
});

assert.equal(normalizeCreativeBrief(mkRaw(12), sampleResearch, { duration: 15 }).arc.length, 3);
assert.equal(normalizeCreativeBrief(mkRaw(12), sampleResearch, { duration: 30 }).arc.length, 4);
assert.equal(normalizeCreativeBrief(mkRaw(12), sampleResearch, { duration: 60 }).arc.length, 8);
const cb120 = normalizeCreativeBrief(mkRaw(14), sampleResearch, { duration: 120 });
assert.equal(cb120.arc.length, 12);
assert.equal(cb120.archetype, 'satire');
assert.equal(cb120.arc[2].rehook, 'Nhưng ngay lúc đó...');
assert.equal(cb120.callback, 'Nhắc lại bảng tên đầu clip với góc nhìn mới.');

assert.match(creativeBriefPrompt({ brief: 'Test 120s', duration: 120 }), /12 bước cung/);
const digest120 = creativeBriefDigest(cb120);
assert.ok(digest120.includes('Visual-Verbal Counterpoint'), 'digest must instruct separation of visuals and narration');
assert.ok(digest120.includes('callback'), 'digest must pass callback down to scriptwriter');

// 3. narrativePrompt scales beat target, injects YouTube craft, and gates comedy block
const p120Humor = narrativePrompt({
  brief: 'Làm clip 3D 120s hài hước bắt trend meme quay xe',
  duration: 120,
  language: 'vi',
  creativeBrief: cb120,
});
assert.ok(p120Humor.includes('10–13 beats'), '120s narrative prompt must target 10-13 beats');
assert.ok(p120Humor.includes('Visual-Verbal Counterpoint'), 'must forbid reading 3D props aloud');
assert.ok(p120Humor.includes('re-hook'), 'long videos must include re-hook guidance');
assert.ok(p120Humor.includes('Luật bộ ba bẻ lái'), 'humor/meme brief must activate Rule of Three & deadpan craft');
assert.ok(p120Humor.includes('CẤM viết câu disclaimer'), 'must block administrative disclaimer outro');

const p30Howto = narrativePrompt({
  brief: 'Hướng dẫn cài đặt Node.js trong 30 giây từng bước',
  duration: 30,
  language: 'vi',
});
assert.ok(p30Howto.includes('5–6 beats'), '30s narrative prompt must target 5-6 beats');
assert.ok(!p30Howto.includes('Luật bộ ba bẻ lái'), 'dry howto brief should not activate meme/comedy block');

// 5. 3-second subject lock & Proof-over-Poetry across brief/genre/narrative
assert.ok(CREATIVE_BRIEF_SYSTEM.includes('Khóa Chủ Thể 3 Giây Đầu') && CREATIVE_BRIEF_SYSTEM.includes('Proof-over-Poetry'));
assert.ok(NARRATIVE_SYSTEM.includes('Chi tiết đắt & Khóa chủ thể sớm'));

const docGuide = buildNarrativeGenreGuide({ genreId: 'documentary', duration: 30, beatRange: '4–5 beats' });
assert.ok(docGuide.includes('Khóa bối cảnh/chủ thể ngay 3 giây đầu'));
assert.ok(docGuide.includes('CẤM câu đệm triết lý sáo rỗng'));

const commGuide = buildNarrativeGenreGuide({ genreId: 'commercial', duration: 30, beatRange: '4–6 beats' });
assert.ok(commGuide.includes('Gọi tên sản phẩm/thương hiệu'));

const expGuide = buildNarrativeGenreGuide({ genreId: 'explainer', duration: 30, beatRange: '5–6 beats' });
assert.ok(expGuide.includes('Proof-over-Poetry'));

const p30Silent = narrativePrompt({
  brief: 'Giới thiệu Gemini 4 Carbon không thoại',
  duration: 30,
  language: 'vi',
  noTts: true,
});
assert.ok(p30Silent.includes('KHÓA CHỦ THỂ 3 GIÂY ĐẦU & TƯƠNG PHẢN NHỊP ĐỘ'));

// 6. Visual Complexity Budget & Asymmetric Pacing in storyboard prompts
assert.ok(STORYBOARD_SYSTEM.includes('Focal Hero') && STORYBOARD_SYSTEM.includes('>=35%'));
const sbP = storyboardPrompt({ brief: 'Giới thiệu Gemini 4 Carbon không thoại', duration: 30, language: 'vi', noTts: true });
assert.ok(sbP.includes('Chống băm cảnh vụn') && sbP.includes('Ngân sách độ phức tạp khung hình'));
assert.ok(sbP.includes('CẤM chia đều 5–7 cảnh'));

// 7. Domain- & language-aware 2nd research query (preserving 'statistics')
const qHist = exaQueriesFromBrief('làm video về quá trình chống thực dân Pháp của Việt Nam');
assert.equal(qHist.length, 2);
assert.ok(qHist[1].includes('mốc thời gian') && qHist[1].includes('statistics'));
const qTech = exaQueriesFromBrief('video giới thiệu gemini 4 carbon phong cách vẽ tay');
assert.equal(qTech.length, 2);
assert.ok(qTech[1].includes('benchmark') && qTech[1].includes('statistics'));

// 8. Deterministic same-beat micro-scene merging in repairStoryboardV4
const splitNarr = normalizeNarrative({
  narration: 'full',
  voiceFraction: 0.72,
  beats: [
    { id: 'b1', goal: '1858 context', claim: '1858 Đà Nẵng', utteranceIds: ['u1'], evidence: 'Map 1858' },
    { id: 'b2', goal: 'Treaties', claim: '1884 Patenôtre', utteranceIds: ['u2', 'u3'], evidence: 'Treaty seal' },
    { id: 'b3', goal: 'Turning point', claim: '1930-1945', utteranceIds: ['u4', 'u5'], evidence: 'Timeline peak' },
    { id: 'b4', goal: 'Victory', claim: '1954 Điện Biên Phủ', utteranceIds: ['u6'], evidence: 'Flag' },
  ],
  utterances: [
    { id: 'u1', text: 'Tháng chín năm 1858, tiếng súng Pháp nổ ở Đà Nẵng mở đầu cuộc xâm lược.', say: 'Tháng chín năm 1858, tiếng súng Pháp nổ ở Đà Nẵng mở đầu cuộc xâm lược.' },
    { id: 'u2', text: 'Suốt hai mươi sáu năm sau đó, triều đình Huế lần lượt nhượng bộ từng vùng đất.', say: 'Suốt hai mươi sáu năm sau đó, triều đình Huế lần lượt nhượng bộ từng vùng đất.' },
    { id: 'u3', text: 'Thất thủ năm 1884.', say: 'Thất thủ năm 1884.' },
    { id: 'u4', text: 'Các phong trào Cần Vương và Đông Du liên tiếp bùng nổ khắp ba kỳ.', say: 'Các phong trào Cần Vương và Đông Du liên tiếp bùng nổ khắp ba kỳ.' },
    { id: 'u5', text: 'Bước ngoặt 1945.', say: 'Bước ngoặt 1945.' },
    { id: 'u6', text: 'Đỉnh cao 1954 tại Điện Biên Phủ buộc Pháp ký Hiệp định Genève lịch sử.', say: 'Đỉnh cao 1954 tại Điện Biên Phủ buộc Pháp ký Hiệp định Genève lịch sử.' },
  ],
});
const makeRP = label => ({
  focalEntity: label,
  meaningBefore: 'Chưa rõ bối cảnh',
  meaningAfter: 'Nắm được mốc sử',
  visibleEvent: `Hiện ${label}`,
  cameraPurpose: 'Dẫn điểm nhìn vào mốc chính',
  composition: 'Lệch trục trái 35% giấy trống',
  acceptanceFrame: `Thấy rõ ${label}`,
});
const splitSb = {
  creative: { planningVersion: 4, narration: 'full', archetype: 'documentary', voiceFraction: 0.72 },
  scenes: [
    { id: 's1', dur: 3.5, utteranceIds: ['u1'], render_plan: makeRP('1858') },
    { id: 's2', dur: 3.2, utteranceIds: ['u2'], render_plan: makeRP('1862-1883') },
    { id: 's3', dur: 1.6, utteranceIds: ['u3'], render_plan: makeRP('1884') },
    { id: 's4', dur: 3.1, utteranceIds: ['u4'], render_plan: makeRP('Cần Vương') },
    { id: 's5', dur: 1.7, utteranceIds: ['u5'], render_plan: makeRP('1945') },
    { id: 's6', dur: 3.4, utteranceIds: ['u6'], render_plan: makeRP('1954') },
  ],
};
const repairedSplit = repairStoryboardV4(splitSb, splitNarr);
assert.equal(repairedSplit.storyboard.scenes.length, 4, 'same-beat short splinter scenes must merge back to 4 beats');
assert.ok(repairedSplit.repairs.some(r => r.includes('gộp cảnh thoại quá ngắn')), 'must record micro-scene repair message');
assert.deepEqual(repairedSplit.storyboard.scenes[1].utteranceIds, ['u2', 'u3']);
assert.equal(repairedSplit.storyboard.scenes[1].dur, 4.8);
assert.equal(repairedSplit.storyboard.scenes[1].shots.length, 2, 'merged scene must preserve visual progression as shots[]');
assert.deepEqual(reviewStoryboardStructure(repairedSplit.storyboard), [], 'merged storyboard must pass structure review');

const shortRapidSb = {
  creative: { planningVersion: 4, narration: 'full', archetype: 'creator_short', voiceFraction: 0.8 },
  scenes: splitSb.scenes.map(s => ({ ...s })),
};
const repairedRapid = repairStoryboardV4(shortRapidSb, splitNarr);
assert.equal(repairedRapid.storyboard.scenes.length, 6, 'creator_short archetype must keep rapid cuts unmerged');

// 9. Silent video core-point chronology, visual-technique stripping & anti-early-fade holds
const qDrawHist = exaQueriesFromBrief('Video vẽ quá trình chống thực dân Pháp của Việt Nam , các cảnh nối liền nhau');
assert.equal(qDrawHist[0], 'quá trình chống thực dân Pháp của Việt Nam', 'must strip "Video vẽ" and ", các cảnh nối liền nhau" before Exa search');
assert.ok(qDrawHist[1].includes('mốc thời gian') && qDrawHist[1].includes('statistics'));
const qKeepDrawTopic = exaQueriesFromBrief('video hướng dẫn học vẽ chân dung');
assert.ok(qKeepDrawTopic[0].includes('học vẽ chân dung'), 'must not strip "vẽ" when it is the real subject noun');

const pSilentHist = narrativePrompt({
  brief: 'Video vẽ quá trình chống thực dân Pháp của Việt Nam , các cảnh nối liền nhau',
  duration: 30,
  language: 'vi',
  noTts: true,
});
assert.ok(pSilentHist.includes('CẤU TRÚC TÀI LIỆU / LỊCH SỬ'), 'silent mode must inject genre guide so documentary maintains chronological rigor');
assert.ok(pSilentHist.includes('CHỮ TRÊN MÀN TỰ GIẢI NGHĨA') && pSilentHist.includes('CHỐNG LẶN SỚM'));

const sbSilentHist = storyboardPrompt({ brief: 'Video vẽ quá trình chống thực dân Pháp', duration: 30, language: 'vi', noTts: true });
assert.ok(sbSilentHist.includes('progress <= 0.20') && sbSilentHist.includes('CHỐNG LẶN SỚM'));

assert.ok(CODEGEN_SYSTEM.includes('t <= Math.min(0.55, dur * 0.20)') && CODEGEN_SYSTEM.includes('t >= dur - 0.12'));
const cgSilent = codegenPrompt({
  sb: { title: 'Chống Pháp 1858-1954', font: 'Be Vietnam Pro', creative: { narration: 'none' }, scenes: [{ name: '1858 Đà Nẵng', visual: 'Bản đồ Đà Nẵng 1858', lines: [], render_plan: { engines: ['canvas2d'] } }] },
  tl: { duration: 30, bpm: 100, bar: 2.4, scenes: [{ start: 0, dur: 4 }], vo: [], events: [], shots: [{ id: 's1-a', scene: 0, from: 0, to: 1 }] },
  header: '',
  format: 'youtube',
});
assert.ok(cgSilent.includes('CHỐNG LẶN NỘI DUNG CHÍNH SỚM') && cgSilent.includes('t = dur'));
assert.ok(REEL_CODEGEN_SYSTEM.includes('st.p <= 0.20') && REEL_CODEGEN_SYSTEM.includes('st.p >= 0.94'));

const apiManaged = runtimeApi(true);
assert.ok(apiManaged.includes('PROJECT.motion?.handoffs?.[i]') && apiManaged.includes('t >= dur - 0.12'));

console.log('selftest-script-craft PASS: arc scaling, 3s lock, chronology, query stripping & anti-early-fade holds verified');
