import assert from 'node:assert/strict';
import {
  buildCompletionNotice,
  buildCompletedStreamLines,
  computeLiveStreamMetrics,
  computePipelineProgress,
  estimateTokenCount,
  getStepDisplayStream,
  layoutTimelineTitleCues,
  mergePendingStepEvent,
  resolveAgentIdForStep,
  selectLiveStreamSource,
  shouldRenderLiveCodeCanvas,
  tokenizeStreamSegment,
} from '../web/src/tokenStreamFormat.mjs';

// 1. resolveAgentIdForStep across real stage/tool shapes
assert.equal(resolveAgentIdForStep({ stage: 'storyboard' }), 'sunny');
assert.equal(resolveAgentIdForStep({ stage: 'voice' }), 'rumble');
assert.equal(resolveAgentIdForStep({ stage: 'audio_plan' }), 'rumble');
assert.equal(resolveAgentIdForStep({ stage: 'code' }), 'blip');
assert.equal(resolveAgentIdForStep({ stage: 'validate' }), 'footnote');
assert.equal(resolveAgentIdForStep({ stage: 'render' }), 'blip');
assert.equal(resolveAgentIdForStep({ stage: 'agent', tool: 'write_storyboard' }), 'sunny');
assert.equal(resolveAgentIdForStep({ stage: 'agent', tool: 'write_code' }), 'blip');
assert.equal(resolveAgentIdForStep({ stage: 'agent', tool: 'check_project' }), 'footnote');

// 2. estimateTokenCount
assert.equal(estimateTokenCount(''), 0);
assert.equal(estimateTokenCount('   '), 0);
assert.equal(estimateTokenCount('12345678'), 2);

// 3. tokenizeStreamSegment lossless classification & token types
{
  const samples = [
    'DelySound đồng bộ `mix.m4a` theo 120 BPM · 30.0s (6 cảnh)',
    'DelyCode render project.js at 60fps -> out.mp4 1080×1920 64% -14 LUFS',
    'DelyQA xác nhận Project hợp lệ · PASS · Safe Zone đạt 6/6 đoạn',
    '"bpm": 124 · Deepgram STT · VieNeu-TTS · MotionRuntime',
  ];
  for (const sample of samples) {
    const tokens = tokenizeStreamSegment(sample);
    assert.equal(tokens.map(t => t.value).join(''), sample, 'Lossless tokenization failed');
    assert.equal(tokens.every(t => ['plain', 'code', 'num', 'kw'].includes(t.type)), true);
  }

  const mixed = tokenizeStreamSegment('DelyCode chạy `project.js` 60fps 120 BPM · Project hợp lệ');
  assert.equal(mixed.some(t => t.type === 'kw' && t.value === 'DelyCode'), true);
  assert.equal(mixed.some(t => t.type === 'kw' && t.value === 'Project hợp lệ'), true);
  assert.equal(mixed.some(t => t.type === 'code' && t.value === '`project.js`'), true);
  assert.equal(mixed.some(t => t.type === 'code' && t.value === '60fps'), true);
  assert.equal(mixed.some(t => t.type === 'num' && t.value === '120 BPM'), true);
}

// 4. buildCompletedStreamLines truthful extraction
{
  const lines = buildCompletedStreamLines({
    bpm: 120,
    meta: { customVo: { originalName: 'mix.m4a' } },
    streamSteps: [
      { stage: 'storyboard', status: 'done', title: 'Thiết kế phân cảnh', detail: '6 cảnh, 6 câu thoại' },
      { stage: 'voice', status: 'done', title: 'Khởi tạo giọng đọc', detail: 'Đã ghép giọng đọc tải lên (6 phân đoạn · 30.0s)' },
      { stage: 'audio_plan', status: 'done', title: 'Thiết kế âm thanh', detail: '0 phần nhạc · 23 hiệu ứng âm thanh' },
      { stage: 'code', status: 'done', title: 'Dựng hoạt họa & đồ họa', detail: 'Đã tạo hoàn chỉnh 6 phân cảnh hoạt họa' },
      { stage: 'validate', status: 'done', title: 'Kiểm tra & hoàn thiện', detail: 'Project hợp lệ' },
      { stage: 'agent', status: 'done', title: 'Orchestrator', detail: 'Đang xử lý nội dung...' },
    ],
  });
  assert.equal(lines.length, 4);
  assert.equal(lines.some(l => l.includes('6 cảnh, 6 câu thoại')), true);
  assert.equal(lines.some(l => l.includes('mix.m4a')), true);
  assert.equal(lines.some(l => l.includes('120 BPM')), true);
  assert.equal(lines.some(l => l.includes('Orchestrator')), false);

  const emptyLines = buildCompletedStreamLines();
  assert.deepEqual(emptyLines, []);

  const timelineFallback = buildCompletedStreamLines({
    bpm: 128,
    timeline: {
      scenes: [{}, {}, {}],
      vo: [{}, {}],
      audioPlan: { events: [{ bus: 'sfx' }, { bus: 'sfx' }] },
    },
    meta: { validation: { ok: true } },
  });
  assert.equal(timelineFallback.length, 3);
  assert.equal(timelineFallback[1].includes('128 BPM · 2 SFX'), true);
}

// 5. computePipelineProgress
{
  assert.deepEqual(computePipelineProgress([], false), {
    doneCount: 0,
    totalCount: 0,
    errCount: 0,
    totalSec: 0,
    pct: 0,
  });

  const doneProg = computePipelineProgress([
    { status: 'done', durationSec: 0.3 },
    { status: 'done', durationSec: 1.8 },
  ], false);
  assert.equal(doneProg.doneCount, 2);
  assert.equal(doneProg.totalSec, 2.1);
  assert.equal(doneProg.pct, 100);

  const liveProg = computePipelineProgress([
    { status: 'done', durationSec: 0.4 },
    { status: 'active' },
    { status: 'pending' },
    { status: 'pending' },
  ], true);
  assert.equal(liveProg.doneCount, 1);
  assert.equal(liveProg.totalCount, 4);
  assert.equal(liveProg.pct >= 8 && liveProg.pct <= 96, true);

  const errProg = computePipelineProgress([
    { status: 'done', durationSec: 0.5 },
    { status: 'error', durationSec: 0.2 },
  ], false);
  assert.equal(errProg.errCount, 1);
  assert.equal(errProg.pct, 100);
}

// 6. mergePendingStepEvent: zero dropped deltas in 75ms batching
{
  const stepEvs = new Map();
  mergePendingStepEvent(stepEvs, { type: 'tokens', stage: 'storyboard', delta: '{"scenes":[' });
  mergePendingStepEvent(stepEvs, { type: 'tokens', stage: 'storyboard', delta: '{"id":1},' });
  mergePendingStepEvent(stepEvs, { type: 'tokens', stage: 'storyboard', delta: '{"id":2}]}' });
  mergePendingStepEvent(stepEvs, { type: 'tokens', stage: 'code', text: 'function s1(){}' });
  mergePendingStepEvent(stepEvs, { type: 'thinking', stage: 'narrative', text: 'Bắt đầu ' });
  mergePendingStepEvent(stepEvs, { type: 'thinking', stage: 'narrative', text: 'phân tích...' });

  assert.equal(stepEvs.size, 3);
  assert.equal(stepEvs.get('tokens:storyboard').delta, '{"scenes":[{"id":1},{"id":2}]}');
  assert.equal(stepEvs.get('tokens:storyboard').text, '{"scenes":[{"id":1},{"id":2}]}');
  assert.equal(stepEvs.get('tokens:code').delta, 'function s1(){}');
  assert.equal(stepEvs.get('thinking:narrative').text, 'Bắt đầu phân tích...');

  const hugeEvs = new Map();
  mergePendingStepEvent(hugeEvs, { type: 'tokens', stage: 'code', delta: 'a'.repeat(15000) });
  mergePendingStepEvent(hugeEvs, { type: 'tokens', stage: 'code', delta: 'b'.repeat(15000) });
  assert.equal(hugeEvs.get('tokens:code').delta.length, 24000);
  assert.equal(hugeEvs.get('tokens:code').delta.endsWith('b'.repeat(15000)), true);
}

// 7. selectLiveStreamSource: switch cleanly to code / active step
{
  const codeSrc = selectLiveStreamSource({
    think: 'old narrative text',
    codeLive: 'export function scene1() {}',
    steps: [
      { stage: 'narrative', status: 'done', text: 'done text' },
      { stage: 'code', status: 'active', code: 'export function scene2() {}', text: 'fallback' },
    ],
  });
  assert.equal(codeSrc, 'export function scene2() {}');

  const codeFallbackSrc = selectLiveStreamSource({
    think: 'old storyboard json',
    codeLive: 'const V = runtime();',
    steps: [{ stage: 'code', status: 'active', code: '', text: '' }],
  });
  assert.equal(codeFallbackSrc, 'const V = runtime();');

  const structuredSrc = selectLiveStreamSource({
    think: 'global think',
    codeLive: '',
    steps: [{ stage: 'storyboard', status: 'active', isCode: true, text: '{"title":"Demo"}' }],
  });
  assert.equal(structuredSrc, '{"title":"Demo"}');

  assert.equal(selectLiveStreamSource({ think: '', codeLive: 'onlyCode', steps: [] }), 'onlyCode');
  assert.equal(selectLiveStreamSource({ think: 'idleThink', codeLive: '', steps: [] }), 'idleThink');
}

// 8. computeLiveStreamMetrics: monotonic totals across stage switches & >12k think cap
{
  const m1 = computeLiveStreamMetrics({
    streamChars: 14500,
    think: 'x'.repeat(12000),
    codeLive: 'y'.repeat(1000),
    steps: [{ text: 'abc', code: '' }],
  });
  assert.equal(m1.totalChars, 14500);
  assert.equal(m1.tokCount, 3625);

  const m2 = computeLiveStreamMetrics({
    streamChars: 0,
    think: '',
    codeLive: 'z'.repeat(100),
    steps: [{ text: 'a'.repeat(400), code: '' }],
  });
  assert.equal(m2.totalChars, 400);
  assert.equal(m2.tokCount, 100);
}

// 9. getStepDisplayStream: renders active/done tails for structured & non-code steps
{
  for (const stage of ['narrative', 'storyboard', 'audio_plan', 'edit', 'repair', 'thinking']) {
    const res = getStepDisplayStream(
      { stage, isCode: stage !== 'thinking', text: 'X'.repeat(1500), code: '' },
      { isActive: true },
    );
    assert.equal(res.hasStream, true);
    assert.equal(res.text.startsWith('…'), true);
    assert.equal(res.text.length, 1201);
    assert.equal(res.totalChars, 1500);
    assert.equal(res.tokCount, 375);
  }

  const codeFallback = getStepDisplayStream(
    { stage: 'code', isCode: true, text: '', code: '' },
    { isActive: true, liveCodeFallback: 'function build(){ return true; }' },
  );
  assert.equal(codeFallback.hasStream, true);
  assert.equal(codeFallback.text, 'function build(){ return true; }');

  const doneNoFallback = getStepDisplayStream(
    { stage: 'code', isCode: true, text: '', code: '' },
    { isActive: false, liveCodeFallback: 'should not leak when idle' },
  );
  assert.equal(doneNoFallback.hasStream, false);

  const empty = getStepDisplayStream({ stage: 'voice', isCode: false, text: '   ', code: '' });
  assert.deepEqual(empty, { hasStream: false, text: '', totalChars: 0, tokCount: 0 });
}

// 10. layoutTimelineTitleCues: dense 20-VO / 60s timeline without horizontal overlaps
{
  const denseCues = Array.from({ length: 20 }, (_, idx) => ({
    utteranceId: `u-${idx}`,
    t: idx * 2.9 + 0.3,
    d: 2.3,
    say: `Câu thoại số ${idx + 1} rất hay trên timeline`,
  }));
  const pills = layoutTimelineTitleCues(denseCues, 60);
  assert.equal(pills.length > 5 && pills.length <= 12, true);
  for (let i = 0; i < pills.length - 1; i++) {
    assert.equal(
      pills[i].left + pills[i].width + 0.6 <= pills[i + 1].left + 1e-3,
      true,
      `Overlap between pill ${i} and ${i + 1}`,
    );
  }
  assert.equal(pills[pills.length - 1].left > 50, true, 'Should span past the 50% midpoint');
  assert.deepEqual(layoutTimelineTitleCues([], 60), []);
}

// 11. shouldRenderLiveCodeCanvas: low-end mode skips live build canvas without blocking completed videos
{
  assert.equal(shouldRenderLiveCodeCanvas({ hasCode: true, busy: true, liveCodeEnabled: false }), false);
  assert.equal(shouldRenderLiveCodeCanvas({ hasCode: true, busy: true, liveCodeEnabled: true }), true);
  assert.equal(shouldRenderLiveCodeCanvas({ hasCode: true, busy: false, liveCodeEnabled: false }), true);
  assert.equal(shouldRenderLiveCodeCanvas({ hasCode: false, busy: false, liveCodeEnabled: true }), false);
}

// 12. buildCompletionNotice: clear notice on build/edit completion & silent on guards
{
  const fullBuild = buildCompletionNotice({
    projectId: 'p-1',
    hasCode: true,
    sceneCount: 6,
    durationSec: 60.2,
    streamSteps: [
      { stage: 'storyboard', status: 'done' },
      { stage: 'code', status: 'done' },
      { stage: 'render_ready', status: 'done' },
    ],
  });
  assert.equal(fullBuild?.kind, 'build_done');
  assert.equal(fullBuild?.title, 'Đã dựng xong toàn bộ cảnh');
  assert.equal(fullBuild?.summary, '6 cảnh · 60s');
  assert.equal(fullBuild?.hasWarn, false);

  const editBuild = buildCompletionNotice({
    projectId: 'p-1',
    hasCode: true,
    sceneCount: 6,
    durationSec: 60,
    streamSteps: [{ stage: 'edit', status: 'done' }],
  });
  assert.equal(editBuild?.kind, 'edit_done');
  assert.equal(editBuild?.title, 'Đã cập nhật cảnh xong');

  const warnBuild = buildCompletionNotice({
    projectId: 'p-1',
    hasCode: true,
    lawLeft: 2,
    sceneCount: 4,
    durationSec: 30,
    streamSteps: [{ stage: 'code', status: 'done' }],
  });
  assert.equal(warnBuild?.hasWarn, true);
  assert.equal(warnBuild?.title, 'Đã dựng xong (còn lưu ý nhỏ)');
  assert.equal(warnBuild?.detail.includes('2 lưu ý bố cục'), true);

  assert.equal(buildCompletionNotice({ projectId: 'p-1', hasCode: true, awaiting: true, streamSteps: [{ stage: 'code', status: 'done' }] }), null);
  assert.equal(buildCompletionNotice({ projectId: 'p-1', hasCode: false, streamSteps: [{ stage: 'code', status: 'done' }] }), null);
  assert.equal(buildCompletionNotice({ projectId: 'p-1', hasCode: true, pendingReason: 'edit_failed', streamSteps: [{ stage: 'edit', status: 'done' }] }), null);
  assert.equal(buildCompletionNotice({ projectId: 'p-1', hasCode: true, status: 'error', streamSteps: [{ stage: 'code', status: 'done' }] }), null);
  assert.equal(buildCompletionNotice({ projectId: 'p-1', hasCode: true, streamSteps: [{ stage: 'storyboard', status: 'done' }] }), null);
}

console.log('selftest-token-stream: OK');
