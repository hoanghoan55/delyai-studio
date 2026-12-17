/* Client 9router — OpenAI-compatible: POST {url}/v1/chat/completions (SSE stream), GET {url}/v1/models.
   Tham khảo: https://raw.githubusercontent.com/decolua/9router/refs/heads/master/skills/9router-chat/SKILL.md */
import { resolveOpenAIBaseUrl } from './config.mjs';
import {
  adaptRequestBodyOnError,
  buildQuirkKey,
  createOpenAISseNormalizerStream,
  extractCode,
  extractJson,
  extractReasoningFromObject,
  extractTextAndReasoningFromContent,
  extractUniversalCompletion,
  getModelQuirks,
  isLikelySseText,
  looksLikeTruncatedJson,
  normalizeChatRequestBody,
  peekReadableStream,
  readStreamText,
  stitchCodeContinuation,
  stitchJsonContinuation,
} from './llm-compat.mjs';

export { extractCode, extractJson, looksLikeTruncatedJson, stitchCodeContinuation, stitchJsonContinuation };

export class LLMError extends Error {
  constructor(msg, status, body) { super(msg); this.status = status; this.body = body; }
}

const headers = (cfg, key = cfg.router.key) => ({ 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isQuotaError = (status, body) => [402, 403, 429, 503].includes(status)
  && /insufficient[_ -]quota|quota.{0,40}(?:exceed|exhaust|limit)|(?:exhaust|deplet).{0,30}(?:credit|balance)|(?:credit|balance).{0,30}(?:exhaust|insufficient|zero)|out of credits|billing limit/i.test(String(body || ''));

export async function listModels(cfg) {
  const base = resolveOpenAIBaseUrl(cfg.router.url);
  const r = await fetch(`${base}/models`, { headers: headers(cfg), signal: AbortSignal.timeout(30000) });
  const txt = await r.text();
  if (!r.ok) throw new LLMError(explain(r.status, txt), r.status, txt);
  let j; try { j = JSON.parse(txt); } catch { throw new LLMError('Dịch vụ AI trả về dữ liệu không hợp lệ.'); }
  const rawList = Array.isArray(j) ? j : (Array.isArray(j?.data) ? j.data : (Array.isArray(j?.models) ? j.models : []));
  return rawList
    .map(m => typeof m === 'string' ? ({ id: m, owned_by: undefined }) : ({ id: m?.id || m?.name || m?.model, owned_by: m?.owned_by }))
    .filter(m => m.id);
}

/** Ưu tiên model mạnh về code; có thể ghi đè bằng LLM_MODEL trong .env. */
export function pickModel(models) {
  const ids = models.map(m => m.id);
  const prefs = [/claude.*opus/i, /claude.*sonnet/i, /gpt-5/i, /gemini.*pro/i, /claude/i, /gpt-4/i, /deepseek|qwen|glm|kimi/i];
  for (const re of prefs) { const hit = ids.find(i => re.test(i)); if (hit) return hit; }
  return ids[0];
}

export async function resolveModel(cfg) {
  if (cfg.router.model) return cfg.router.model;
  const models = await listModels(cfg);
  if (!models.length) throw new LLMError('Dịch vụ AI hiện chưa sẵn sàng để xử lý yêu cầu.');
  return pickModel(models);
}

/** kind 'chat' (điều phối + hội thoại) dùng model nhẹ nếu có; 'code' (viết/sửa project.js) dùng
    LLM_CODE_MODEL nếu có — chủ project cần tách hai thứ HÊN-XUII nhau: build 203844 trúng
    muse-spark ở cả kịch bản lẫn code, kết quả code tốt mà lời thoại cụt (7.3 từ/câu, phủ 72%).
    'heavy' luôn dùng LLM_MODEL/pickModel. */
export async function resolveModelFor(cfg, kind = 'heavy') {
  if (kind === 'chat' && cfg.router.chatModel) return cfg.router.chatModel;
  if (kind === 'code' && cfg.router.codeModel) return cfg.router.codeModel;
  if (kind === 'repair') return cfg.router.repairModel || cfg.router.codeModel || resolveModel(cfg);
  if (kind === 'audio_plan' && cfg.router.audioModel) return cfg.router.audioModel;
  if (kind === 'storyboard' && (cfg.router.storyboardModel || cfg.router.narrativeModel)) {
    return cfg.router.storyboardModel || cfg.router.narrativeModel;
  }
  if (['creative_brief', 'narrative', 'timing_edit'].includes(kind) && cfg.router.narrativeModel) return cfg.router.narrativeModel;
  /* 'critic' = model nhìn ảnh (P1). Không có fallback riêng: thiếu LLM_CRITIC_MODEL thì dùng LLM_MODEL,
     và DELYAI/ChatLLM đều ĐÃ đo là nhận ảnh (12/10: 215 KB = 3,198 prompt token, trả lời đúng nội dung). */
  if (kind === 'critic' && cfg.router.criticModel) return cfg.router.criticModel;
  return resolveModel(cfg);
}

function explain(status, body) {
  const b = String(body || '').slice(0, 300);
  if (status === 401) return 'Xác thực dịch vụ AI không thành công (401).';
  if (status === 400 && /model/i.test(b)) return 'Dịch vụ AI tạm không hỗ trợ cấu hình xử lý hiện tại.';
  if (status === 503) return 'Hệ thống AI đang quá tải, vui lòng thử lại sau ít phút.';
  return `Dịch vụ AI gặp lỗi tạm thời (mã ${status}).`;
}

function isTransientStreamError(msg) {
  return /upstream|connection\s*lost|reset|closed|timeout|timed?\s*out|overloaded|temporar|unavailable|rate.?limit|50[0234]|bad\s*gateway|econn|socket|terminated|eof/i.test(String(msg || ''));
}

function buildStreamLlmError(rawError) {
  const errMsg = rawError?.message || JSON.stringify(rawError);
  const err = new LLMError('Dịch vụ AI gặp sự cố: ' + errMsg);
  if (isTransientStreamError(errMsg)) err.retryable = true;
  return err;
}

/**
 * Gọi chat completions. Mặc định stream để không bị cổng proxy cắt kết nối khi sinh code dài.
 * @returns {Promise<{text:string, model:string, usage:any, reasoning:{chars:number,text:string}, finish:(string|null)}>}
 */
export async function chat(cfg, { messages, model, maxTokens, maxStreamBytes, callTimeoutMs, reasoningEffort, temperature, onToken, onReasoning, stream = true, retries = 3, signal = null }) {
  model = model || await resolveModel(cfg);
  const rawBody = { model, messages, stream, max_tokens: maxTokens || cfg.router.maxTokens, temperature: temperature ?? cfg.router.temperature };
  if (reasoningEffort) rawBody.reasoning_effort = reasoningEffort;
  const quirkKey = buildQuirkKey(cfg.router.url, model);
  const body = normalizeChatRequestBody(rawBody, getModelQuirks(quirkKey));
  let lastErr, activeKey = cfg.router.key, fallbackUsed = false, paramAdaptations = 0;
  const configuredCap = +cfg.router.callTimeoutMs || 0;
  const requestedCap = +callTimeoutMs || 0;
  const cap = requestedCap ? (configuredCap ? Math.min(requestedCap, configuredCap) : requestedCap) : configuredCap;
  const deadlineMs = cap ? Date.now() + cap : 0;
  const idleMs = Math.max(1, Number(cfg.router.idleTimeoutMs) || 90000);
  const formatTimeoutError = (capMs, errUsage) => {
    const durLabel = capMs >= 60000 ? `${Math.round(capMs / 60000)} phút` : `${Math.max(1, Math.round(capMs / 1000))} giây`;
    const error = new LLMError(`Quá thời gian xử lý (${durLabel}, LLM_CALL_TIMEOUT); dữ liệu hiện tại vẫn được giữ nguyên.`);
    error.code = 'LLM_CALL_TIMEOUT';
    if (errUsage) error.usage = errUsage;
    return error;
  };
  let idleRetries = 0;
  let lastUsage = null;
  // A fallback credential adds exactly one possible attempt, and only the explicit quota branch below can use it.
  let maxAttempts = retries + (cfg.router.fallbackKey ? 1 : 0);
  for (let attempt = 0; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) {
      const err = new Error('Đã dừng theo yêu cầu');
      err.name = 'AbortError';
      err.code = 'JOB_CANCELLED';
      throw err;
    }
    if (deadlineMs && Date.now() >= deadlineMs) {
      throw formatTimeoutError(cap, lastUsage);
    }
    let attemptUsage = null;
    const ctl = new AbortController();
    const onExternalAbort = () => ctl.abort(signal.reason || new Error('JOB_CANCELLED'));
    if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });
    let idleTimedOut = false;
    let timer;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        idleTimedOut = true;
        ctl.abort(new Error(`Không nhận được dữ liệu phản hồi trong ${idleMs / 1000}s`));
      }, idleMs);
    };
    /* Trần TỔNG THỜI GIAN cho toàn bộ lời gọi (kể cả các lượt retry). */
    const remainingCap = deadlineMs ? Math.max(1, deadlineMs - Date.now()) : 0;
    let capped = false;
    const t2 = remainingCap ? setTimeout(() => { capped = true; ctl.abort(new Error('LLM_CALL_TIMEOUT')); }, remainingCap) : null;
    try {
      arm();
      const base = resolveOpenAIBaseUrl(cfg.router.url);
      const res = await fetch(`${base}/chat/completions`, { method: 'POST', headers: headers(cfg, activeKey), body: JSON.stringify(body), signal: ctl.signal });
      if (!res.ok) {
        const txt = await res.text(); const err = new LLMError(explain(res.status, txt), res.status, txt);
        if (!fallbackUsed && cfg.router.fallbackKey && isQuotaError(res.status, txt)) {
          activeKey = cfg.router.fallbackKey;
          cfg.router.key = activeKey; cfg.router.fallbackKey = '';
          fallbackUsed = true; lastErr = err;
          continue;
        }
        /* Tự thích ứng tham số cho mọi provider khác nhau qua 9router (400 / 422 / param-500) */
        if (paramAdaptations < 6) {
          const adapted = adaptRequestBodyOnError(body, res.status, txt, quirkKey);
          if (adapted.adapted) {
            paramAdaptations++;
            if (attempt >= maxAttempts) maxAttempts++;
            lastErr = err;
            continue;
          }
        }
        if ([408, 429, 500, 502, 503, 504].includes(res.status) && attempt < retries) {
          lastErr = err;
          const ra = +res.headers.get('retry-after') || 0;
          const delayMs = Math.min(30000, ra ? ra * 1000 : 1500 * 2 ** attempt);
          if (deadlineMs && Date.now() + delayMs >= deadlineMs - 500) {
            throw formatTimeoutError(cap, lastUsage);
          }
          await sleep(delayMs);
          continue;
        }
        throw err;
      }
      const ct = String(res.headers.get('content-type') || '').toLowerCase();
      let text = '', usage = null, used = model, reasoning = { chars: 0, text: '' }, finish = null, streamedBytes = 0;
      let activeReader = null;
      // This limits only content actually returned by the provider; hidden reasoning and provider billing can be larger.
      const checkOutput = (content, thinking) => {
        streamedBytes += Buffer.byteLength(content || '', 'utf8') + Buffer.byteLength(thinking || '', 'utf8');
        if (Number.isFinite(maxStreamBytes) && maxStreamBytes > 0 && streamedBytes > maxStreamBytes) {
          try { activeReader?.cancel?.().catch(() => {}); } catch {}
          ctl.abort();
          const error = new LLMError('Nội dung xử lý vượt quá giới hạn tối đa (bao gồm phần suy luận ẩn); bản hiện tại vẫn được giữ nguyên.');
          error.code = 'EDIT_STREAM_LIMIT'; error.usage = usage; throw error;
        }
      };

      const applyJsonCompletion = (rawJsonText) => {
        let j;
        try { j = JSON.parse(rawJsonText); } catch {
          throw new LLMError('Dịch vụ AI trả về dữ liệu không hợp lệ.');
        }
        const parsed = extractUniversalCompletion(j, model);
        if (parsed.error) throw buildStreamLlmError(parsed.error);
        text = parsed.text;
        usage = parsed.usage || null;
        attemptUsage = usage;
        if (usage) lastUsage = usage;
        used = parsed.model || model;
        const rtxt = parsed.reasoning || '';
        checkOutput(text, rtxt);
        if (text) onToken?.(text, text.length);
        reasoning = { chars: rtxt.length, text: rtxt.slice(0, 4000) };
        finish = parsed.finishReason || null;
        if (rtxt) onReasoning?.(rtxt);
      };

      const consumeNormalizedSseStream = async (readable) => {
        const normalized = readable.pipeThrough(createOpenAISseNormalizerStream({ model, onActivity: () => arm() }));
        const reader = normalized.getReader(), dec = new TextDecoder();
        activeReader = reader;
        let buf = '';
        const handleData = (lineRaw) => {
          const line = lineRaw.trim();
          if (!line.startsWith('data:')) return;
          const d = line.slice(5).trim();
          if (!d || d === '[DONE]') return;
          let j; try { j = JSON.parse(d); } catch { return; }
          if (j.error) throw buildStreamLlmError(j.error);
          if (j.usage) { usage = j.usage; attemptUsage = usage; lastUsage = usage; }
          if (j.model) used = j.model;
          const ch = j.choices?.[0];
          const dl = ch?.delta || {};
          const c = extractTextAndReasoningFromContent(dl.content).text;
          const rt = extractReasoningFromObject(dl);
          checkOutput(c, rt);
          if (c) { text += c; onToken?.(c, text.length); }
          if (rt) {
            reasoning.chars += rt.length;
            if (reasoning.text.length < 4000) reasoning.text += rt;
            onReasoning?.(rt);
          }
          if (ch?.finish_reason) finish = ch.finish_reason;
        };
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            arm();
            buf += dec.decode(value, { stream: true });
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, i);
              buf = buf.slice(i + 1);
              handleData(line);
            }
          }
          buf += dec.decode();
          if (buf.trim()) handleData(buf);
        } finally {
          activeReader = null;
        }
      };

      if (!body.stream || ct.includes('application/json') || !res.body) {
        const rawTxt = await res.text();
        if (isLikelySseText(rawTxt)) {
          await consumeNormalizedSseStream(new ReadableStream({
            start(c) { c.enqueue(new TextEncoder().encode(rawTxt)); c.close(); },
          }));
        } else {
          applyJsonCompletion(rawTxt);
        }
      } else {
        const peek = await peekReadableStream(res.body, { onChunk: () => arm() });
        if (peek.firstByte === 0x7b /* { */ || peek.firstByte === 0x5b /* [ */) {
          const rawTxt = await readStreamText(peek.stream);
          applyJsonCompletion(rawTxt);
        } else {
          await consumeNormalizedSseStream(peek.stream);
        }
      }

      if (!text.trim()) {
        const emptyAfterReasoning = reasoning.chars > 0;
        const error = new LLMError(
          emptyAfterReasoning
            ? 'Trợ lý AI suy luận quá dài và chạm giới hạn trước khi trả nội dung; vui lòng thử lại hoặc thu gọn phạm vi sửa.'
            : 'Trợ lý AI chưa trả về nội dung; vui lòng thử lại sau ít phút.',
        );
        if (emptyAfterReasoning) {
          error.code = 'EMPTY_AFTER_REASONING';
          if (!body.reasoning_effort && !getModelQuirks(quirkKey).noReasoningEffort) {
            body.reasoning_effort = 'low';
          }
        }
        error.retryable = true;
        error.usage = usage;
        throw error;
      }
      return { text, model: used, usage, reasoning, finish, credentialSwitched: fallbackUsed };
    } catch (e) {
      if (attemptUsage) lastUsage = attemptUsage;
      if (signal?.aborted) {
        const err = new Error('Đã dừng theo yêu cầu');
        err.name = 'AbortError';
        err.code = 'JOB_CANCELLED';
        throw err;
      }
      /* Treo thì báo thẳng và KHÔNG thử lại: code hiện tại vẫn còn nguyên trên đĩa. */
      if (capped || (deadlineMs && Date.now() >= deadlineMs)) {
        throw formatTimeoutError(cap, attemptUsage || lastUsage);
      }
      const net = idleTimedOut || e.name === 'AbortError' || e.name === 'TypeError' || /terminated|ECONN|fetch failed|idle|trong \d+(?:\.\d+)?s/i.test(e.message || '') || e.cause;
      const canRetryIdle = !idleTimedOut || idleRetries < 1;
      const isRetryableLlmError = e instanceof LLMError && e.retryable === true;
      if ((isRetryableLlmError || (net && !(e instanceof LLMError))) && attempt < retries && canRetryIdle) {
        const delayMs = 1500 * 2 ** attempt;
        if (deadlineMs && Date.now() + delayMs >= deadlineMs - 500) {
          throw formatTimeoutError(cap, attemptUsage || lastUsage);
        }
        if (idleTimedOut) {
          idleRetries++;
          if (!body.reasoning_effort && !getModelQuirks(quirkKey).noReasoningEffort) {
            body.reasoning_effort = 'low';
          }
        }
        lastErr = e;
        await sleep(delayMs);
        continue;
      }
      if (e instanceof LLMError) { if (!e.usage && (attemptUsage || lastUsage)) e.usage = attemptUsage || lastUsage; throw e; }
      if (idleTimedOut) {
        const idleLabel = idleMs >= 1000 ? `${Math.round(idleMs / 1000)}s` : `${idleMs}ms`;
        throw new LLMError(`Dịch vụ AI không phản hồi sau ${idleRetries + 1} lần thử (idle ${idleLabel}).`);
      }
      throw new LLMError('Không thể kết nối tới dịch vụ AI: ' + (e.cause?.message || e.message));
    } finally {
      clearTimeout(timer); if (t2) clearTimeout(t2);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
  }
  throw lastErr || new LLMError('Không thể kết nối tới dịch vụ AI.');
}

// Export helpers moved to ./llm-compat.mjs and re-exported above.
