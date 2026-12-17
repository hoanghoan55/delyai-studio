import { STAGE_SPEC } from './agentCursorsEngine.mjs';

export function resolveAgentIdForStep(step = {}) {
  const rawKey = (step?.stage === 'agent' && step?.tool)
    ? step.tool
    : (step?.stage || step?.tool || '');
  return STAGE_SPEC[rawKey]?.primary || 'sunny';
}

export function estimateTokenCount(text = '') {
  const clean = String(text || '').trim();
  return clean ? Math.max(1, Math.round(clean.length / 4)) : 0;
}

// Ordered single-pass alternation guarantees lossless tokenization without overlapping captures
const TOKEN_REGEX = new RegExp([
  // 1. Code spans, filenames, JSON keys, and technical runtime identifiers
  '`[^`\\n]+`',
  '"[a-zA-Z0-9_.-]+"(?=\\s*:)',
  '(?<![\\p{L}\\p{N}_])(?:[a-zA-Z0-9_-]+\\.(?:m4a|mp3|wav|mp4|webm|mov|json|jsx?|tsx?|css|html|svg|png|jpg|pth))(?!\\.[\\p{L}])',
  '(?<![\\p{L}\\p{N}_])(?:Safe Zone|Deepgram STT|VieNeu-TTS|MotionRuntime|timeline\\.json|\\d+fps)(?![\\p{L}\\p{N}_])',
  // 2. Keywords & Dely* agent names
  '(?<![\\p{L}\\p{N}_])(?:Project hợp lệ|Đạt chuẩn|PASS|DelyDir|DelyArt|DelyCode|DelySound|DelyQA|LIVE|Xuất MP4)(?![\\p{L}\\p{N}_])',
  // 3. Numbers with studio/audio units or resolution/ratios
  '~?-?\\d+(?:[.,]\\d+)?\\s*(?:%|ms|s(?![\\p{L}\\p{N}_])|BPM|LUFS|px|MB|KB|cảnh|đoạn|câu|phần nhạc|hiệu ứng(?:\\s+âm thanh)?|bước|nguồn|trích dẫn|tư liệu|tokens?)',
  '(?<![\\p{L}\\p{N}])\\d+\\s*[×x/]\\s*\\d+(?![\\p{L}\\p{N}])',
].join('|'), 'gu');

function classifyMatch(val) {
  if (
    val.startsWith('`')
    || val.startsWith('"')
    || /\.(?:m4a|mp3|wav|mp4|webm|mov|json|jsx?|tsx?|css|html|svg|png|jpg|pth)$/i.test(val)
    || /^(?:Safe Zone|Deepgram STT|VieNeu-TTS|MotionRuntime|\d+fps)$/i.test(val)
  ) {
    return 'code';
  }
  if (/^(?:Project hợp lệ|Đạt chuẩn|PASS|DelyDir|DelyArt|DelyCode|DelySound|DelyQA|LIVE|Xuất MP4)$/.test(val)) {
    return 'kw';
  }
  return 'num';
}

export function tokenizeStreamSegment(text = '') {
  const input = String(text ?? '');
  if (!input) return [];
  const tokens = [];
  let lastIndex = 0;
  TOKEN_REGEX.lastIndex = 0;
  let match;
  while ((match = TOKEN_REGEX.exec(input)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'plain', value: input.slice(lastIndex, match.index) });
    }
    const val = match[0];
    tokens.push({ type: classifyMatch(val), value: val });
    lastIndex = match.index + val.length;
  }
  if (lastIndex < input.length) {
    tokens.push({ type: 'plain', value: input.slice(lastIndex) });
  }
  return tokens;
}

export function computePipelineProgress(steps = [], isStreaming = false) {
  const list = Array.isArray(steps) ? steps : [];
  const totalCount = list.length;
  let doneCount = 0;
  let errCount = 0;
  let totalSecRaw = 0;

  for (const st of list) {
    if (!st) continue;
    if (st.status === 'done') doneCount += 1;
    else if (st.status === 'error') errCount += 1;
    if (Number.isFinite(Number(st.durationSec)) && Number(st.durationSec) > 0) {
      totalSecRaw += Number(st.durationSec);
    }
  }

  const totalSec = Number(totalSecRaw.toFixed(1));
  let pct = 0;
  if (totalCount > 0) {
    if (!isStreaming && doneCount > 0 && errCount === 0) {
      pct = 100;
    } else if (!isStreaming) {
      pct = Math.round(((doneCount + errCount) / totalCount) * 100);
    } else {
      pct = Math.max(8, Math.min(96, Math.round(((doneCount + errCount + 0.35) / totalCount) * 100)));
    }
  }

  return { doneCount, totalCount, errCount, totalSec, pct };
}

const SUMMARY_PRIORITY = ['storyboard', 'voice', 'audio_plan', 'code', 'validate', 'render', 'timeline', 'narrative'];
const SKIP_IDLE_STAGES = new Set(['agent', 'orchestrator', 'build_video', 'render_ready', 'finish']);

export function buildCompletedStreamLines({
  streamSteps = [],
  meta = null,
  timeline = null,
  bpm = 120,
} = {}) {
  const steps = Array.isArray(streamSteps) ? streamSteps : [];
  const cleanBpm = Math.max(60, Math.min(220, Math.round(Number(bpm || timeline?.audioPlan?.bpm || meta?.customVo?.rhythm?.bpm || 120) || 120)));
  const byStage = new Map();

  for (const step of steps) {
    if (!step || (step.status !== 'done' && step.status !== 'error')) continue;
    const key = (step.stage === 'agent' && step.tool) ? step.tool : (step.stage || step.tool || '');
    if (SKIP_IDLE_STAGES.has(key)) continue;
    const detail = String(step.detail || '').trim();
    if (!detail) continue;
    const label = String(step.title || key).trim();
    byStage.set(key, `${label}: ${detail}`);
  }

  const lines = [];
  for (const key of SUMMARY_PRIORITY) {
    if (lines.length >= 4) break;
    if (byStage.has(key)) {
      let line = byStage.get(key);
      if (key === 'audio_plan' && !/BPM/i.test(line)) {
        line = `${line} · ${cleanBpm} BPM`;
      }
      if (key === 'voice' && meta?.customVo?.originalName && !line.includes(meta.customVo.originalName)) {
        line = `${line} · ${meta.customVo.originalName}`;
      }
      lines.push(line);
      byStage.delete(key);
    }
  }

  if (lines.length < 4) {
    for (const val of byStage.values()) {
      if (lines.length >= 4) break;
      lines.push(val);
    }
  }

  if (!lines.length && timeline?.scenes?.length) {
    const scCount = timeline.scenes.length;
    const voCount = timeline.vo?.length || 0;
    const sfxCount = (timeline.audioPlan?.events || []).filter(e => e?.bus === 'sfx').length;
    lines.push(`Phân cảnh: ${scCount} cảnh · ${voCount} đoạn thoại`);
    if (sfxCount > 0 || cleanBpm !== 120) {
      lines.push(`Âm thanh: ${cleanBpm} BPM · ${sfxCount} SFX`);
    }
    if (meta?.validation?.ok) {
      lines.push('Kiểm chuẩn: Project hợp lệ');
    }
  }

  return lines.slice(0, 4);
}

const MAX_BATCHED_STEP_CHARS = 24000;

export function mergePendingStepEvent(stepEvs, ev) {
  if (!(stepEvs instanceof Map) || !ev || !ev.type) return stepEvs;
  const stage = ev.stage || '';
  if (ev.type === 'tokens') {
    const key = `tokens:${stage}`;
    const nextDelta = ev.delta || ev.text || '';
    const prev = stepEvs.get(key);
    if (prev) {
      const merged = `${prev.delta || prev.text || ''}${nextDelta}`.slice(-MAX_BATCHED_STEP_CHARS);
      stepEvs.set(key, { ...prev, ...ev, delta: merged, text: merged });
    } else {
      stepEvs.set(key, { ...ev, delta: nextDelta, text: nextDelta });
    }
  } else if (ev.type === 'thinking') {
    const key = `thinking:${stage}`;
    const nextText = ev.text || '';
    const prev = stepEvs.get(key);
    if (prev) {
      const merged = `${prev.text || ''}${nextText}`.slice(-MAX_BATCHED_STEP_CHARS);
      stepEvs.set(key, { ...prev, ...ev, text: merged });
    } else {
      stepEvs.set(key, { ...ev, text: nextText });
    }
  }
  return stepEvs;
}

export function selectLiveStreamSource({ think = '', codeLive = '', steps = [] } = {}) {
  const list = Array.isArray(steps) ? steps : [];
  const activeStep = list.find(st => st?.status === 'active') || null;
  if (activeStep?.stage === 'code') {
    return String(activeStep.code || codeLive || activeStep.text || think || '').trim();
  }
  if (activeStep && (activeStep.text || activeStep.code)) {
    return String(activeStep.text || activeStep.code || '').trim();
  }
  if (codeLive && !think) return String(codeLive).trim();
  return String(think || codeLive || '').trim();
}

export function computeLiveStreamMetrics({ streamChars = 0, think = '', codeLive = '', steps = [] } = {}) {
  const list = Array.isArray(steps) ? steps : [];
  const stepChars = list.reduce(
    (sum, st) => sum + Math.max(String(st?.text || '').length, String(st?.code || '').length),
    0,
  );
  const fallbackChars = String(think || '').length + String(codeLive || '').length;
  const totalChars = Math.max(Math.max(0, Number(streamChars) || 0), stepChars, fallbackChars);
  const tokCount = totalChars > 0 ? Math.max(1, Math.round(totalChars / 4)) : 0;
  return { totalChars, tokCount };
}

export function getStepDisplayStream(
  step,
  { isActive = false, liveCodeFallback = '', maxActiveChars = 1200, maxDoneChars = 1800 } = {},
) {
  const raw = step?.stage === 'code'
    ? String(step?.code || step?.text || (isActive ? liveCodeFallback : '') || '')
    : String(step?.text || step?.code || '');
  const trimmed = raw.trim();
  if (!trimmed) {
    return { hasStream: false, text: '', totalChars: 0, tokCount: 0 };
  }
  const limit = isActive ? maxActiveChars : maxDoneChars;
  const text = trimmed.length > limit ? `…${trimmed.slice(-limit)}` : trimmed;
  return {
    hasStream: true,
    text,
    totalChars: raw.length,
    tokCount: estimateTokenCount(raw),
  };
}

export function layoutTimelineTitleCues(
  cues = [],
  totalSec = 60,
  { minWidthPct = 7.5, gapPct = 0.6, maxItems = 12 } = {},
) {
  const list = Array.isArray(cues) ? cues : [];
  if (!list.length) return [];
  const durTotal = Math.max(1, Number(totalSec) || 1);
  const valid = [];

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || !Number.isFinite(+item.t) || !(+item.d > 0)) continue;
    const text = String(item.say || item.x || '').trim();
    if (!text) continue;
    valid.push({ item, idx: i, t: +item.t, d: +item.d, text });
  }
  valid.sort((a, b) => a.t - b.t);

  const placed = [];
  let cursorPct = 0;
  for (let i = 0; i < valid.length; i++) {
    const cur = valid[i];
    const left = Math.max(0, (cur.t / durTotal) * 100);
    if (left < cursorPct) continue;
    const rawEnd = Math.min(99.6, ((cur.t + cur.d) / durTotal) * 100);
    const desiredWidth = Math.max(minWidthPct, rawEnd - left - gapPct);
    const width = Math.min(99.6 - left, desiredWidth);
    if (width < 3.5) break;

    placed.push({
      item: cur.item,
      key: cur.item.utteranceId || cur.item.id || cur.idx,
      left: Number(left.toFixed(3)),
      width: Number(width.toFixed(3)),
      text: cur.text,
    });
    cursorPct = left + width + gapPct;
    if (placed.length >= maxItems) break;
  }
  return placed;
}

export function shouldRenderLiveCodeCanvas({ hasCode = false, busy = false, liveCodeEnabled = true } = {}) {
  return Boolean(hasCode && !(busy && liveCodeEnabled === false));
}

export function buildCompletionNotice({
  projectId = '',
  streamSteps = [],
  hasCode = false,
  hasVideo = false,
  awaiting = false,
  status = '',
  pendingReason = '',
  sceneCount = 0,
  durationSec = 0,
  lawLeft = 0,
} = {}) {
  if (!projectId || !hasCode || awaiting || status === 'error') return null;
  if (pendingReason === 'edit_failed' || pendingReason === 'no_change') return null;

  const steps = Array.isArray(streamSteps) ? streamSteps : [];
  const hadCodeWork = steps.some(
    st => ['code', 'render_ready', 'edit', 'repair', 'timing_edit'].includes(st?.stage) && st?.status === 'done',
  );
  if (!hadCodeWork) return null;

  const isEditRun = steps.some(
    st => ['edit', 'timing_edit'].includes(st?.stage) && st?.status === 'done',
  ) && !steps.some(st => st?.stage === 'storyboard');

  const failedSteps = steps.filter(st => st?.status === 'error').length;
  const safeLawLeft = Math.max(0, Number(lawLeft) || 0);
  const hasWarn = safeLawLeft > 0 || failedSteps > 0;
  const safeScenes = Math.max(0, Number(sceneCount) || 0);
  const safeDur = Math.max(0, Math.round(Number(durationSec) || 0));
  const summaryParts = [
    safeScenes ? `${safeScenes} cảnh` : '',
    safeDur ? `${safeDur}s` : '',
  ].filter(Boolean);
  const summary = summaryParts.join(' · ');

  const title = isEditRun
    ? 'Đã cập nhật cảnh xong'
    : (hasWarn ? 'Đã dựng xong (còn lưu ý nhỏ)' : 'Đã dựng xong toàn bộ cảnh');

  const detail = safeLawLeft > 0
    ? `Còn ${safeLawLeft} lưu ý bố cục — chọn cảnh bên dưới để AI chỉnh hoặc bấm Xuất MP4 ngay.`
    : isEditRun
      ? 'Xem lại trên khung Preview hoặc chọn cảnh khác để tiếp tục chỉnh sửa.'
      : 'Sẵn sàng xem trước, chọn từng cảnh bên dưới để chat AI sửa, hoặc bấm Xuất MP4.';

  return {
    id: Date.now(),
    projectId,
    kind: isEditRun ? 'edit_done' : 'build_done',
    title,
    summary,
    detail,
    sceneCount: safeScenes,
    durationSec: safeDur,
    lawLeft: safeLawLeft,
    hasWarn,
    hasVideo: Boolean(hasVideo),
  };
}
