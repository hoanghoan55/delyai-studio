import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { normalizeNarrative, segmentNarrative, reviewNarrative, applyNarrative } from '../src/narrative.mjs';
import { buildTimeline } from '../src/timeline.mjs';
import { buildEventPlan } from '../src/event-plan.mjs';

// Three natural paragraphs matching the shape of a real 30-second project.
const paragraphs = [
  'Trong terminal, một yêu cầu nhỏ thường kéo theo nhiều bước: lần theo code, sửa file, chạy lệnh, rồi kiểm tra lại. Claude Code làm việc ngay trong terminal, cùng bạn xử lý cả dự án.',
  'Bạn cần hiểu codebase trước khi đổi một dòng. Claude Code hiểu cả codebase, tự chạy lệnh, sửa file và chạy test.',
  'Khi thay đổi đã sẵn sàng, Claude Code có thể commit. Đây là trợ lý AI lập trình trong terminal, để bạn thử ngay trong dự án của mình và xem liệu có hợp với nhịp làm việc mỗi ngày. Bạn nêu mục tiêu, theo dõi từng bước xử lý và kiểm tra thay đổi trước khi quyết định áp dụng vào công việc.',
];
const raw = { audience: 'developers', viewerQuestion: 'How can I try it?', takeaway: 'Try it in a project', narration: 'voiceover', voiceFraction: .75,
  script: paragraphs.join(' '), utterances: paragraphs.map((text, i) => ({ id: `u${i + 1}`, text, beatIds: [`b${i + 1}`] })),
  beats: paragraphs.map((_, i) => ({ id: `b${i + 1}`, claim: `claim ${i}`, evidence: `evidence ${i}`, relation: i ? 'follows' : '', contribution: `new ${i}`, utteranceIds: [`u${i + 1}`], factIds: [] })),
  facts: [], unknowns: [], ending: { form: 'invitation', reason: 'try' }, reviewIssues: [] };
const source = normalizeNarrative(raw), segmented = segmentNarrative(source);
assert.ok(segmented.utterances.length >= 7 && segmented.utterances.length <= 12);
assert.equal(segmented.script, source.script, 'every spoken word and punctuation remains unchanged');
assert.deepEqual(segmentNarrative(segmented), segmented, 'a retry cannot subdivide again');
assert.equal(reviewNarrative(segmented, { duration: 30 }).blocking, false);
assert.ok(segmented.utterances.every(u => u.text === u.say));
assert.ok(segmented.utterances.every(u => u.text.trim().split(/\s+/u).length <= 20));
assert.deepEqual(segmented.beats[0].utteranceIds, segmented.utterances.filter(u => u.sourceId === 'u1').map(u => u.id));

const render_plan = { focalEntity: 'script', meaningBefore: 'question', meaningAfter: 'answer', visibleEvent: 'show invitation', cameraPurpose: 'read', composition: 'center', acceptanceFrame: 'invitation visible' };
const storyboard = { creative: { planningVersion: 4 }, scenes: [1, 2, 3].map(i => ({ name: `s${i}`, render_plan,
  utteranceIds: segmented.utterances.filter(u => u.sourceId === `u${i}`).map(u => u.id), lines: [], events: [] })) };
applyNarrative(storyboard, segmented);
const flat = storyboard.scenes.flatMap(s => s.lines);
assert.equal(flat.length, segmented.utterances.length);
assert.equal(flat.map(l => l.text).join(' '), source.script);
assert.ok(storyboard.scenes.every(s => s.lines.slice(1).every(l => l.gap === 0)));
flat.forEach((line, i) => { line.d = 2.5; line.file = `vo/vo-${String(i + 1).padStart(2, '0')}.wav`; });
storyboard.scenes[2].events.push({ id: 'last', action: 'show invitation', anchor: { utteranceId: flat.at(-1).id, edge: 'end' } });
const timeline = buildTimeline({ scenes: storyboard.scenes, timing: 'editorial', target: 30 });
assert.equal(timeline.vo.length, segmented.utterances.length);
assert.equal(new Set(timeline.vo.map(v => v.file)).size, segmented.utterances.length);
assert.equal(buildEventPlan(storyboard, timeline).ok, true);

const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-segments-'));
try {
  const agent = new Agent({ ...loadConfig(), projectsDir });
  const id = agent.create('A 30-second video for developers', { duration: 30 });
  agent._llm = async () => ({ text: JSON.stringify(raw) });
  const result = await agent.stageNarrative(id);
  assert.equal(result.utterances.length, segmented.utterances.length);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(agent.dir(id), 'narrative.json'))).utterances, result.utterances);
} finally { fs.rmSync(projectsDir, { recursive: true, force: true }); }
console.log(`✔ 30s narrative: 3 paragraphs → ${segmented.utterances.length} ordered TTS clips; script, beats, scene clock and event survive`);
