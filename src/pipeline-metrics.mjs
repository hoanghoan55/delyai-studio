import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function safeUsage(usage) {
  if (!usage || typeof usage !== 'object') return null;
  const input = Number(usage.inputTokens ?? usage.prompt_tokens), output = Number(usage.outputTokens ?? usage.completion_tokens);
  if (!Number.isFinite(input) || !Number.isFinite(output)) return null;
  const total = Number(usage.totalTokens ?? usage.total_tokens);
  const reasoning = Number(usage.outputTokenDetails?.reasoningTokens ?? usage.completion_tokens_details?.reasoning_tokens);
  return { inputTokens: Math.max(0, input), outputTokens: Math.max(0, output),
    totalTokens: Number.isFinite(total) ? Math.max(0, total) : Math.max(0, input) + Math.max(0, output),
    ...(Number.isFinite(reasoning) ? { reasoningTokens: Math.max(0, reasoning) } : {}) };
}

export function startSpan({ dir, runId = null, phase, attempt = 0, model = null, contextMode = null,
  promptBytes = null, sceneIndexes = [] } = {}) {
  const started = Date.now(), spanId = randomUUID();
  const record = { runId, spanId, phase, attempt, model, contextMode, promptBytes,
    sceneIndexes: Array.isArray(sceneIndexes) ? sceneIndexes : [], startedAt: new Date(started).toISOString() };
  const write = value => {
    if (!dir) return;
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'pipeline-metrics.jsonl'), JSON.stringify(value) + '\n');
  };
  write({ event: 'start', ...record });
  let finished = false;
  return { spanId, finish({ status = 'ok', usage = null, model: finalModel = model, outputBytes = null,
    errorCode = null, requestId = null, cached = null, usageProvenance = null } = {}) {
    if (finished) return null;
    finished = true;
    const normalized = safeUsage(usage);
    const event = { event: 'end', ...record, model: finalModel, status,
      endedAt: new Date().toISOString(), elapsedMs: Math.max(0, Date.now() - started), requestId,
      errorCode, cached, outputBytes, usage: normalized,
      usageProvenance: usageProvenance || (normalized ? 'provider' : 'unknown') };
    write(event); return event;
  } };
}
