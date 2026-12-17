import assert from 'node:assert/strict';
import { classifyRepair } from '../src/repair-context.mjs';
import { narrativeBudgetEdit, normalizeNarrative } from '../src/narrative.mjs';
import { codegenPrompt, CODEGEN_SYSTEM } from '../src/prompts.mjs';
import { findProviderCallFailure, providerCallFailureMessage, shouldFallbackAfterEmptyOutput } from '../src/provider-errors.mjs';

const board = { scenes: Array.from({ length: 6 }, (_, i) => ({ name: `scene ${i + 1}` })) };
const timeline = { scenes: board.scenes };
const visualContractErrors = [
  'Cảnh 1 khai d3 nhưng không render layer thật (đã đo: canvas2d; kế hoạch chuẩn: PROJECT.renderPlans[0])',
  'Cảnh 1 khai GSAP nhưng không seek timeline thật',
  'SFX/animation chưa cùng event clock: s1-e1-open-book (cảnh 1)',
  'Cảnh 6 khai GSAP nhưng không seek timeline thật',
];
assert.deepEqual(classifyRepair({ errors: visualContractErrors, body: 'function s1(){} function s6(){}', sb: board, tl: timeline }), {
  kind: 'scene', sceneIndexes: [0, 5], reasons: visualContractErrors,
});
assert.equal(classifyRepair({ errors: ['Shared helper PROJECT.renderScene is invalid in scene 1'], body: 'x', sb: board, tl: timeline }).kind, 'global');
assert.equal(classifyRepair({ errors: ['PROJECT.duration is inconsistent'], body: 'x', sb: board, tl: timeline }).kind, 'global');

const n = normalizeNarrative({
  narration: 'voiceover', voiceFraction: 0.9,
  utterances: [{ id: 'u1', text: 'Một ý ngắn.' }, { id: 'u2', text: 'Ý ngắn thứ hai.' }],
});
const budget = narrativeBudgetEdit(n, { duration: 30, language: 'vi' });
assert.ok(budget.targetUnits >= Math.ceil(budget.minUnits * 1.05), 'one-shot correction aims above the hard floor');
assert.ok(budget.targetUnits <= budget.maxUnits, 'cushion remains within the existing ceiling');

const prompt = codegenPrompt({
  sb: { title: 'probe', scenes: [{ name: 'SVG scene', lines: [], render_plan: { engines: ['svg'], animation: 'GSAP timeline' } }] },
  tl: { scenes: [{ start: 0, dur: 3 }], vo: [], duration: 3, fps: 30, bpm: 100, bar: 2.4, events: [{ id: 's1-open', scene: 0, t: 1 }], shots: [],
    audioPlan: { events: [{ bus: 'sfx', eventId: 's1-open' }] } },
  header: '',
});
assert.match(prompt, /Các cảnh khai GSAP: s1.*V\.seek hoặc V\.animate/s);
assert.match(prompt, /Các cảnh khai SVG: s1.*V\.svg.*V\.drawSVG/s);
assert.match(prompt, /Event có SFX trong cụm này: s1-open[\s\S]*const elapsed_s1_open = V\.eventElapsed\('s1-open', t\)/);
assert.match(CODEGEN_SYSTEM, /document, window, localStorage/);

/* Engine-scoped + chunk-scoped codegen prompt trimming + Chunk 0 boundary */
const makeSvgScene = i => ({
  name: `Cảnh ${i + 1}`,
  dur: 3,
  beat: 'reveal',
  visual: `Vẽ luồng bắt tay bước ${i + 1}`,
  utteranceIds: [`u${i + 1}`],
  render_plan: { engines: ['canvas2d', 'svg'], animation: 'GSAP timeline', construction: 'SVG vector + Canvas 2D' },
  lines: [{ text: `Câu lời số ${i + 1}.`, utteranceId: `u${i + 1}` }],
});
const scopedSb = {
  title: 'HTTPS',
  palette: { ink: '#14213D', paper: '#F7F3EA', accent1: '#2F6FED', accent2: '#D9A441', accent3: '#CFC8B8' },
  creative: { planningVersion: 4, narration: 'voiceover', alternatives: ['ignored A', 'ignored B'], rationale: 'ignored rationale', direction: 'flat minimalist' },
  narrative: {
    version: 4, audience: 'all', viewerQuestion: 'q', takeaway: 't', narration: 'voiceover', ending: { form: 'hold' },
    beats: Array.from({ length: 5 }, (_, i) => ({ id: `b${i + 1}`, claim: `claim ${i + 1}`, utteranceIds: [`u${i + 1}`], factIds: [`f${i + 1}`] })),
    utterances: Array.from({ length: 5 }, (_, i) => ({ id: `u${i + 1}`, text: `Câu lời số ${i + 1}.` })),
    facts: Array.from({ length: 5 }, (_, i) => ({ id: `f${i + 1}`, text: `fact ${i + 1}`, sourceQuote: 'X'.repeat(600) })),
  },
  visualAssets: [{ id: 'research-unused', kind: 'image', file: 'media/research-unused.png' }],
  scenes: Array.from({ length: 5 }, (_, i) => makeSvgScene(i)),
};
const scopedTl = {
  duration: 15, fps: 30, bpm: 96, bar: 2.5,
  scenes: Array.from({ length: 5 }, (_, i) => ({ index: i, start: i * 3, dur: 3, bars: 1.2 })),
  vo: Array.from({ length: 5 }, (_, i) => ({ t: i * 3 + 0.1, d: 2.4, x: `Câu lời số ${i + 1}.`, s: i })),
  events: [{ id: 'e1', scene: 0, t: 0.5 }, { id: 'e4', scene: 3, t: 9.5 }],
  shots: [],
  audioPlan: { events: [{ bus: 'sfx', eventId: 'e1' }, { bus: 'sfx', eventId: 'e4' }] },
};
const chunk0Prompt = codegenPrompt({
  sb: scopedSb, tl: scopedTl, format: 'youtube', contextMode: 'compact-v1',
  header: 'const PROJECT={dur:15};const SS=[0,3,6,9,12];const VO=[];',
  chunk: { index: 0, scenes: [0], names: ['s1'] },
});
assert.match(chunk0Prompt, /TUYỆT ĐỐI KHÔNG viết thân hàm cho các cảnh ngoài cụm \(s2, s3, s4, s5\)/, 'Chunk 0 partial phải cấm viết s2..s5');
for (const forbidden of ['kit.servers', 'V.renderShader', 'V.drawHTML', 'V.drawVideo', 'V.drawLottie', 'V.drawChart', 'research-unused', 'ignored rationale']) {
  assert.ok(!chunk0Prompt.includes(forbidden), `engine-scoped prompt phải bỏ phần không dùng: ${forbidden}`);
}
for (const required of ['V.svg', 'V.drawSVG', 'V.animate', 'M.spring', 'PROJECT.safe', 'const SCENES=[...]', 'const elapsed_e1']) {
  assert.ok(chunk0Prompt.includes(required), `engine-scoped prompt thiếu phần bắt buộc: ${required}`);
}
assert.ok(chunk0Prompt.length < 55000, `Chunk 0 scoped prompt (${chunk0Prompt.length}c) phải nhỏ hơn 55 KB`);

const deniedSocket = Object.assign(new Error('connect EACCES 103.252.123.86:443'), { code: 'EACCES', address: '103.252.123.86', port: 443 });
const apiError = Object.assign(new Error('Cannot connect to API'), { name: 'AI_APICallError', url: 'https://api.vilao.ai/v1/chat/completions', cause: deniedSocket });
const retryError = Object.assign(new Error('Failed after retries'), { name: 'AI_RetryError', errors: [apiError], lastError: apiError });
const noOutputError = Object.assign(new Error('No output generated. Check the stream for errors.'), { name: 'NoOutputGeneratedError', cause: retryError });
assert.equal(findProviderCallFailure(noOutputError), apiError, 'unwrap provider connectivity errors from the AI SDK wrapper chain');
assert.match(providerCallFailureMessage(noOutputError), /EACCES.*103\.252\.123\.86:443/);
assert.equal(shouldFallbackAfterEmptyOutput({ eligible: true, emptyOutput: true, noActions: true, noArtifacts: true, error: noOutputError }), false,
  'do not rerun the same failed provider through sequential pipeline');
assert.equal(shouldFallbackAfterEmptyOutput({ eligible: true, emptyOutput: true, noActions: true, noArtifacts: true,
  error: Object.assign(new Error('No output generated'), { name: 'NoOutputGeneratedError' }) }), true,
  'preserve sequential fallback for a genuine empty model turn without provider request errors');
console.log('✔ Scene-local renderPlans stay scoped; codegen specifies real GSAP seek, SVG setup/draw, event clock and sandbox-safe APIs; narrative correction has a bounded cushion');
