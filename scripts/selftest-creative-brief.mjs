import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, ROOT } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { classifyFact, extractNumbers, factCards, cardSummary, scoreFact } from '../src/research-cards.mjs';
import { researchDigest } from '../src/research.mjs';
import { creativeBriefPrompt, normalizeCreativeBrief, creativeBriefDigest, creativeBriefFingerprint, CREATIVE_BRIEF_SYSTEM } from '../src/creative-brief.mjs';
import { narrativePrompt } from '../src/narrative.mjs';

let passed = 0;
const pass = s => { passed++; console.log('✔ ' + s); };

const facts = [
  ['f-def', 'LLM là mô hình dự đoán token tiếp theo trong chuỗi văn bản, huấn luyện trên lượng lớn dữ liệu.'],
  ['f-md', '## Về video này Phần giải thích khái niệm về cách mô hình ngôn ngữ biến prompt thành token...'],
  ['f-num', 'Adoption grew 42 percent year over year across 1,200 surveyed teams, faster than any prior tool.'],
  ['f-cmp', 'Bản mới rẻ hơn nhiều so với cách làm cũ và dễ bảo trì hơn trong thực tế.'],
  ['f-ex', 'Ví dụ, khi bạn gõ một câu hỏi, mô hình chia nó thành các token rồi dự đoán từng token tiếp theo.'],
  ['f-date', 'Kiến trúc Transformer được công bố trong một bài báo của Google vào năm 2017.'],
].map(([id, sourceQuote]) => ({ id, sourceQuote, text: sourceQuote, sourceId: 's1', url: 'https://example.com/a' }));
const research = { sources: [{ id: 's1', kind: 'exa_hit', url: 'https://example.com/a', title: 'A' }], facts };

// 1. Fact cards ------------------------------------------------------------------------------
assert.deepEqual(extractNumbers('Tăng 25% với 1,200 đội và 70 tỷ tham số năm 2017'), ['25%', '1,200', '70 tỷ']);
assert.equal(classifyFact(facts[0].sourceQuote).type, 'definition', 'Vietnamese "là" must match despite \\b ignoring accented letters');
assert.equal(classifyFact(facts[2].sourceQuote).type, 'number');
assert.equal(classifyFact(facts[3].sourceQuote).type, 'comparison');
assert.equal(classifyFact(facts[4].sourceQuote).type, 'example');
assert.equal(classifyFact(facts[5].sourceQuote).type, 'date');
pass('Fact cards type quotes (number, comparison, example, definition, date) in Vietnamese and English');

const cards = factCards(research);
assert.equal(cards.length, facts.length);
assert.equal(cards[0].id, 'f-num', 'a figure that also compares ranks first');
assert.equal(cards.at(-1).id, 'f-md', 'scraped markdown ranks last');
assert.ok(cards.find(c => c.id === 'f-num').visual && !cards.find(c => c.id === 'f-def').visual);
assert.ok(cards.every(c => c.sourceQuote === facts.find(f => f.id === c.id).sourceQuote), 'cards never rewrite a quote');
assert.deepEqual(cardSummary(cards).counts.number, 1);
assert.ok(scoreFact(facts[2].sourceQuote, classifyFact(facts[2].sourceQuote)) > scoreFact(facts[0].sourceQuote, classifyFact(facts[0].sourceQuote)));
pass('Cards rank evidence worth showing first, demote scraped noise and keep exact quotes');

// Live-run regressions: a YouTube title with "30 Seconds" and a transcript "number 1, ask" looked like figures.
const noisy = { sources: [], facts: [
  { id: 'yt-title', sourceQuote: 'How ChatGPT Really Works | LLM Explained in 30 Seconds #shorts #llm #ai - YouTube', sourceId: 'y', url: 'https://www.youtube.com/watch?v=abc' },
  { id: 'yt-talk', sourceQuote: 'In this video we are going to number 1, ask what is an LLM and how they work and then number 3 we look at it', sourceId: 'y', url: 'https://www.youtube.com/watch?v=abc' },
  { id: 'article', sourceQuote: 'Bộ dữ liệu này gồm 15.000 tỷ token, nặng khoảng 44 TB, lấy từ Common Crawl.', sourceId: 'a', url: 'https://example.com/post' },
] };
assert.equal(factCards(noisy)[0].id, 'article', 'an article figure beats a video title or transcript');
assert.ok(factCards(noisy).find(c => c.id === 'yt-title').score < factCards(noisy)[0].score - 4);
pass('Video titles and spoken transcripts no longer outrank real figures');

const digest = JSON.parse(researchDigest(research).replace(/^[^{]*/, ''));
assert.equal(digest.facts[0].id, 'f-num');
assert.equal(digest.facts[0].type, 'number');
assert.ok(researchDigest(research).startsWith('DỮ LIỆU NGUỒN KHÔNG TIN CẬY'));
const many = { sources: research.sources, facts: Array.from({ length: 40 }, (_, i) => ({ id: 'x' + i, sourceQuote: 'Khẳng định số ' + i + ' ' + 'dài '.repeat(70), sourceId: 's1', url: 'https://example.com/a' })).concat(facts[2]) };
assert.ok(researchDigest(many).includes('f-num') && researchDigest(many).length < 6400, 'figures survive the digest size cap');
pass('researchDigest orders by card rank, labels type, and trims vague facts before figures');

// 2. Creative brief normalisation -----------------------------------------------------------------
const good = {
  videoType: 'concept', archetype: 'visualizer', thesis: 'Sau video này người xem hiểu LLM chỉ đoán token tiếp theo.',
  viewerQuestion: 'Tại sao nó trả lời như hiểu mình?', motif: { subject: 'chiếc bàn phím tự gợi ý', why: 'quen thuộc' },
  hook: { options: [{ type: 'paradox', text: 'Nó không hiểu bạn, vậy sao trả lời đúng?' }, { type: 'number', text: 'Hàng tỷ tham số chỉ để đoán một từ.' }], chosen: 1, reason: 'số gây tò mò' },
  arc: [{ purpose: 'Đặt nghịch lý', emotion: 'tò mò', factIds: ['f-def', 'ghost'] }, { purpose: 'Token là gì', emotion: 'nhẹ nhõm', factIds: ['f-ex'] },
    { purpose: 'Quy mô', emotion: 'bất ngờ', factIds: ['f-num'] }, { purpose: 'Trả bài', emotion: 'tự tin' }],
  mustUseFactIds: ['f-num', 'invented', 'f-num', 'f-cmp'], avoid: ['định nghĩa từ điển'], tone: 'gần gũi',
};
const cb = normalizeCreativeBrief(good, research, { duration: 30 });
assert.ok(cb);
assert.deepEqual(cb.mustUseFactIds, ['f-num', 'f-cmp'], 'invented and duplicate fact ids are dropped');
assert.deepEqual(cb.arc[0].factIds, ['f-def'], 'ids that are not real cards cannot be attached to a step');
assert.equal(cb.hook.chosen, 1);
assert.equal(cb.arc.length, 4);
pass('normalizeCreativeBrief keeps direction but only references real fact cards');

assert.equal(normalizeCreativeBrief(null, research), null);
assert.equal(normalizeCreativeBrief({ ...good, thesis: '' }, research), null);
assert.equal(normalizeCreativeBrief({ ...good, motif: {} }, research), null);
assert.equal(normalizeCreativeBrief({ ...good, arc: good.arc.slice(0, 2) }, research), null, 'fewer than 3 steps is not an arc');
assert.equal(normalizeCreativeBrief({ ...good, hook: { options: [] } }, research), null);
assert.equal(normalizeCreativeBrief({ videoType: 'x', thesis: 't', motif: { subject: 'm' }, hook: { options: [{ text: 'h' }], chosen: 9 }, arc: good.arc }, research).hook.chosen, 0, 'bad chosen index falls back to 0');
const bad = normalizeCreativeBrief({ ...good, videoType: 'howto', archetype: 'nonsense' }, research);
assert.equal(bad.archetype, 'guide', 'unknown archetype falls back by video type');
const short = normalizeCreativeBrief({ ...good, arc: Array.from({ length: 6 }, (_, i) => ({ purpose: 'p' + i })) }, research, { duration: 15 });
assert.equal(short.arc.length, 3, 'a 15s video is capped to 3 arc steps');
pass('Unusable briefs return null so the pipeline writes without one instead of failing');

// 3. Prompts ------------------------------------------------------------------------------
const digestText = creativeBriefDigest(cb);
assert.ok(digestText.includes('KHÔNG phải nguồn dữ kiện'));
assert.ok(digestText.includes('Hàng tỷ tham số chỉ để đoán một từ.'), 'the chosen hook is the one the writer receives');
assert.ok(!digestText.includes('Nó không hiểu bạn, vậy sao'), 'rejected hook options are not sent');
assert.equal(creativeBriefDigest(null), '');
const withBrief = narrativePrompt({ brief: 'LLM cho người mới', duration: 30, research, creativeBrief: cb });
const without = narrativePrompt({ brief: 'LLM cho người mới', duration: 30, research });
assert.ok(withBrief.includes('ĐỊNH HƯỚNG SÁNG TẠO ĐÃ CHỐT') && !without.includes('ĐỊNH HƯỚNG SÁNG TẠO'));
assert.equal(withBrief.replace(/ĐỊNH HƯỚNG SÁNG TẠO[\s\S]*?\n(?=\d+s, ngôn ngữ)/, ''), without, 'the brief is the only difference');
const bp = creativeBriefPrompt({ brief: 'LLM cho người mới', duration: 30, research });
assert.ok(bp.includes('THẺ DỮ KIỆN') && bp.includes('f-num') && /4 bước cung/.test(bp));
assert.ok(CREATIVE_BRIEF_SYSTEM.includes('KHÔNG tự nghĩ ra số liệu'));
pass('Narrative prompt receives only the chosen hook, labelled as direction rather than evidence');

const fpA = creativeBriefFingerprint({ brief: 'a', duration: 30, language: 'vi' }, research);
assert.equal(fpA, creativeBriefFingerprint({ brief: 'a', duration: 30, language: 'vi' }, research));
assert.notEqual(fpA, creativeBriefFingerprint({ brief: 'b', duration: 30, language: 'vi' }, research));
assert.notEqual(fpA, creativeBriefFingerprint({ brief: 'a', duration: 30, language: 'vi' }, { ...research, facts: facts.slice(1) }));
pass('Fingerprint changes with brief or evidence so stale angles are never reused');

// 4. Agent stage: one call, cached, best-effort ---------------------------------------------
const cache = path.join(ROOT, '.cache'); fs.mkdirSync(cache, { recursive: true });
const tmp = fs.mkdtempSync(path.join(cache, 'creative-brief-'));
try {
  const cfg = loadConfig({ projectsDir: tmp });
  assert.equal(cfg.research.exaEnabled, false, 'selftests never enable billed search from the developer .env');
  assert.equal(cfg.research.creativeBrief, true);
  const agent = new Agent(cfg);
  const id = 'cb-probe'; fs.mkdirSync(path.join(tmp, id), { recursive: true });
  fs.writeFileSync(path.join(tmp, id, 'meta.json'), JSON.stringify({ id, brief: 'LLM cho người mới', duration: 30, language: 'vi', status: 'created' }));
  const context = { brief: 'LLM cho người mới', dialogue: '', duration: 30, language: 'vi' };
  const calls = [];
  let reply = JSON.stringify(good);
  agent._llm = async (pid, label, messages, onTok, kind, options) => { calls.push({ label, kind, options, system: messages[0].content }); if (reply === 'THROW') throw new Error('router down'); return { text: reply }; };

  const first = await agent.stageCreativeBrief(id, research, context);
  assert.equal(first.hook.chosen, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].label, 'creative_brief');
  assert.equal(calls[0].kind, 'narrative', 'uses the scriptwriting model');
  assert.equal(calls[0].options.retries, 0);
  assert.ok(fs.existsSync(path.join(tmp, id, 'creative-brief.json')));
  const again = await agent.stageCreativeBrief(id, research, context);
  assert.deepEqual(again, first);
  assert.equal(calls.length, 1, 'same inputs reuse the saved brief without another model call');
  pass('stageCreativeBrief makes one call on the scriptwriting model and reuses the saved result');

  await agent.stageCreativeBrief(id, research, { ...context, brief: 'Một chủ đề khác' });
  assert.equal(calls.length, 2, 'a changed brief regenerates');
  reply = JSON.stringify({ thesis: 'chỉ có thesis' });
  assert.equal(await agent.stageCreativeBrief(id, research, { ...context, brief: 'đề tài ba' }), null);
  reply = 'THROW';
  assert.equal(await agent.stageCreativeBrief(id, research, { ...context, brief: 'đề tài bốn' }), null, 'a failing call never blocks the script');
  cfg.research.creativeBrief = false; const n = calls.length;
  assert.equal(await agent.stageCreativeBrief(id, research, { ...context, brief: 'đề tài năm' }), null);
  assert.equal(calls.length, n, 'CREATIVE_BRIEF=0 makes no call');
  pass('Invalid output, router failure and the off switch all degrade to no brief without blocking');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${passed} creative-brief / fact-card checks passed`);
process.exit(0);
