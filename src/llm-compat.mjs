/* Tương thích đa nhà cung cấp LLM (OpenAI, Anthropic, Gemini, DeepSeek, Qwen, Kimi, GLM, Groq, OpenRouter, Ollama, vLLM, LiteLLM, New-API)
   qua cổng 9router. Chuẩn hoá request, tự điều chỉnh tham số khi 400/422, chuẩn hoá SSE stream & JSON trả về, và tách JSON/code bền bỉ. */

const THINK_OPEN_RE = /^<(think|thought|reasoning)(?:\s+[^>]*)?>/i;
const THINK_CLOSE_RE_SOURCE = '</(think|thought|reasoning)\\s*>';

const modelQuirks = new Map();

export function buildQuirkKey(baseUrl, model) {
  const url = String(baseUrl || '').trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
  const id = String(model || '').trim();
  return `${url}|${id}`;
}

export function getModelQuirks(key) {
  return key && modelQuirks.has(key) ? { ...modelQuirks.get(key) } : {};
}

export function recordModelQuirk(key, patch) {
  if (!key || !patch || typeof patch !== 'object') return;
  const prev = modelQuirks.get(key) || {};
  modelQuirks.set(key, { ...prev, ...patch });
}

export function clearModelQuirks() {
  modelQuirks.clear();
}

export function splitThinkingTags(rawText) {
  const s = String(rawText ?? '').replace(/^\uFEFF/, '');
  if (!s) return { text: '', thinking: '' };
  const thinkingParts = [];
  let visible = '';
  let i = 0;
  while (i < s.length) {
    const openRel = s.slice(i).search(/<(?:think|thought|reasoning)(?:\s+[^>]*)?>/i);
    if (openRel < 0) {
      visible += s.slice(i);
      break;
    }
    const openAt = i + openRel;
    visible += s.slice(i, openAt);
    const openMatch = THINK_OPEN_RE.exec(s.slice(openAt));
    if (!openMatch) {
      visible += s[openAt];
      i = openAt + 1;
      continue;
    }
    const tagName = openMatch[1].toLowerCase();
    const bodyStart = openAt + openMatch[0].length;
    const closeRe = new RegExp(`</${tagName}\\s*>`, 'i');
    const closeMatch = closeRe.exec(s.slice(bodyStart));
    if (closeMatch) {
      thinkingParts.push(s.slice(bodyStart, bodyStart + closeMatch.index));
      i = bodyStart + closeMatch.index + closeMatch[0].length;
    } else {
      // Thẻ mở chưa đóng (ví dụ output bị cắt): đẩy phần suy luận vào thinking để không làm hỏng JSON/code bên ngoài
      thinkingParts.push(s.slice(bodyStart));
      break;
    }
  }
  return {
    text: visible.replace(/^\s*\n/, (m) => (visible.trimStart() ? '' : m)),
    thinking: thinkingParts.join('\n').trim(),
  };
}

export function stripThinkingTags(rawText) {
  return splitThinkingTags(rawText).text.trim();
}

function appendUniqueString(list, val) {
  if (typeof val !== 'string' || !val) return;
  if (!list.includes(val)) list.push(val);
}

export function extractTextAndReasoningFromContent(content) {
  if (content == null) return { text: '', reasoning: '' };
  if (typeof content === 'string') return { text: content, reasoning: '' };
  if (!Array.isArray(content)) {
    if (typeof content === 'object' && typeof content.text === 'string') {
      return { text: content.text, reasoning: '' };
    }
    return { text: '', reasoning: '' };
  }
  let text = '';
  const reasoningParts = [];
  for (const part of content) {
    if (typeof part === 'string') {
      text += part;
      continue;
    }
    if (!part || typeof part !== 'object') continue;
    const ptype = String(part.type || '').toLowerCase();
    if (ptype === 'thinking' || ptype === 'reasoning' || ptype === 'redacted_thinking') {
      const rt = part.thinking ?? part.reasoning ?? part.text ?? (Array.isArray(part.summary) ? part.summary.map((s) => s?.text || '').join('') : '');
      appendUniqueString(reasoningParts, typeof rt === 'string' ? rt : '');
    } else if (typeof part.text === 'string') {
      text += part.text;
    } else if (typeof part.content === 'string') {
      text += part.content;
    }
  }
  return { text, reasoning: reasoningParts.join('') };
}

export function extractReasoningFromObject(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const parts = [];
  for (const key of ['reasoning_content', 'reasoning', 'thinking', 'reasoning_text']) {
    if (typeof obj[key] === 'string' && obj[key]) {
      appendUniqueString(parts, obj[key]);
    }
  }
  if (Array.isArray(obj.reasoning_details)) {
    const joined = obj.reasoning_details
      .map((x) => (typeof x === 'string' ? x : (x?.text ?? x?.thinking ?? x?.summary ?? '')))
      .filter((v) => typeof v === 'string' && v)
      .join('');
    appendUniqueString(parts, joined);
  }
  if (Array.isArray(obj.content)) {
    const fromParts = extractTextAndReasoningFromContent(obj.content).reasoning;
    appendUniqueString(parts, fromParts);
  }
  return parts.join('');
}

function normalizeImageContentPart(part) {
  if (!part || typeof part !== 'object' || part.type !== 'image_url') return part;
  if (typeof part.image_url === 'string') {
    return { type: 'image_url', image_url: { url: part.image_url } };
  }
  if (part.image_url && typeof part.image_url === 'object') {
    const clean = { url: String(part.image_url.url || '') };
    if (part.image_url.detail) clean.detail = part.image_url.detail;
    return { type: 'image_url', image_url: clean };
  }
  return part;
}

export function normalizeMessagesForCompat(messages, { noSystemRole = false } = {}) {
  if (!Array.isArray(messages)) return [];
  const normalized = [];
  for (const raw of messages) {
    if (!raw || typeof raw !== 'object') continue;
    let role = String(raw.role || 'user').toLowerCase();
    if (role === 'developer') role = 'system';

    let content = raw.content;
    if (Array.isArray(content)) {
      const hasRichPart = content.some((p) => p && typeof p === 'object' && (
        p.type !== 'text' || p.prompt_cache_breakpoint != null
      ));
      if (!hasRichPart) {
        content = content
          .map((p) => (typeof p === 'string' ? p : (typeof p?.text === 'string' ? p.text : '')))
          .join('');
      } else {
        content = content.map((p) => normalizeImageContentPart(p));
      }
    }

    const msg = { ...raw, role };
    if (role === 'assistant') {
      if (Array.isArray(raw.tool_calls) && raw.tool_calls.length > 0) {
        msg.tool_calls = raw.tool_calls.map((tc, idx) => ({
          id: String(tc?.id || `call_${idx}`),
          type: 'function',
          function: {
            name: String(tc?.function?.name || ''),
            arguments: typeof tc?.function?.arguments === 'string'
              ? tc.function.arguments
              : JSON.stringify(tc?.function?.arguments ?? {}),
          },
        }));
      } else {
        delete msg.tool_calls;
      }
      msg.content = content == null ? '' : content;
    } else if (role === 'tool') {
      const textVal = typeof content === 'string' ? content : extractTextAndReasoningFromContent(content).text;
      msg.content = textVal && textVal.length > 0 ? textVal : 'OK';
    } else {
      msg.content = content == null ? '' : content;
    }
    normalized.push(msg);
  }

  // Gộp các tin nhắn system đầu chuỗi (Anthropic/Gemini/Groq/Qwen không chịu nhiều message system rời nhau)
  const merged = [];
  let sysBuf = [];
  let seenNonSystem = false;
  for (const msg of normalized) {
    if (msg.role === 'system' && !seenNonSystem) {
      const t = typeof msg.content === 'string' ? msg.content : extractTextAndReasoningFromContent(msg.content).text;
      if (t) sysBuf.push(t);
      continue;
    }
    if (!seenNonSystem) {
      seenNonSystem = true;
      const sysText = sysBuf.join('\n\n').trim();
      sysBuf = [];
      if (sysText) {
        if (noSystemRole) {
          if (msg.role === 'user' && typeof msg.content === 'string') {
            merged.push({ ...msg, content: `${sysText}\n\n${msg.content}` });
            continue;
          }
          merged.push({ role: 'user', content: sysText });
        } else {
          merged.push({ role: 'system', content: sysText });
        }
      }
    }
    if (msg.role === 'system') {
      merged.push({ ...msg, role: 'user' });
    } else {
      merged.push(msg);
    }
  }
  if (!seenNonSystem && sysBuf.length) {
    merged.push({ role: noSystemRole ? 'user' : 'system', content: sysBuf.join('\n\n') });
  }
  return merged;
}

function cleanJsonSchemaNode(schema, { fillEmptyObjectProperties = false, stripAdditionalProperties = false } = {}, isRoot = false) {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) {
    return schema.map((item) => cleanJsonSchemaNode(item, { fillEmptyObjectProperties, stripAdditionalProperties }, false));
  }
  const out = { ...schema };
  delete out.$schema;
  if (stripAdditionalProperties) delete out.additionalProperties;
  if (out.properties && typeof out.properties === 'object' && !Array.isArray(out.properties)) {
    const cleanProps = {};
    for (const [k, v] of Object.entries(out.properties)) {
      cleanProps[k] = cleanJsonSchemaNode(v, { fillEmptyObjectProperties, stripAdditionalProperties }, false);
    }
    out.properties = cleanProps;
  }
  if (out.items != null) {
    out.items = cleanJsonSchemaNode(out.items, { fillEmptyObjectProperties, stripAdditionalProperties }, false);
  }
  for (const kw of ['anyOf', 'oneOf', 'allOf']) {
    if (Array.isArray(out[kw])) {
      out[kw] = out[kw].map((x) => cleanJsonSchemaNode(x, { fillEmptyObjectProperties, stripAdditionalProperties }, false));
    }
  }
  if ((out.type === 'object' || isRoot) && (!out.properties || Object.keys(out.properties).length === 0)) {
    out.type = out.type || 'object';
    out.properties = fillEmptyObjectProperties
      ? { _unused: { type: 'string', description: 'Optional unused parameter' } }
      : (out.properties || {});
  }
  return out;
}

export function normalizeToolsForCompat(tools, { fillEmptyObjectProperties = false, stripAdditionalProperties = false } = {}) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  return tools.map((tool) => {
    if (!tool || typeof tool !== 'object' || tool.type !== 'function' || !tool.function) return tool;
    const fn = { ...tool.function };
    delete fn.strict;
    const rawParams = fn.parameters && typeof fn.parameters === 'object'
      ? fn.parameters
      : { type: 'object', properties: {} };
    fn.parameters = cleanJsonSchemaNode(rawParams, { fillEmptyObjectProperties, stripAdditionalProperties }, true);
    return {
      type: 'function',
      function: fn,
    };
  });
}

export function normalizeChatRequestBody(rawBody, quirks = {}) {
  const body = { ...(rawBody || {}) };
  if (Array.isArray(body.messages)) {
    body.messages = normalizeMessagesForCompat(body.messages, { noSystemRole: Boolean(quirks.noSystemRole) });
  }
  if ('tools' in body) {
    const cleanTools = normalizeToolsForCompat(body.tools, {
      fillEmptyObjectProperties: Boolean(quirks.fillEmptyObjectProperties),
      stripAdditionalProperties: Boolean(quirks.stripAdditionalProperties),
    });
    if (cleanTools) {
      body.tools = cleanTools;
    } else {
      delete body.tools;
      delete body.tool_choice;
    }
  }
  if (quirks.noStream) {
    body.stream = false;
    delete body.stream_options;
  }
  if (quirks.noStreamOptions || !body.stream) {
    delete body.stream_options;
  }
  if (quirks.noReasoningEffort) delete body.reasoning_effort;
  if (quirks.noTemperature) delete body.temperature;
  if (quirks.noParallelToolCalls) delete body.parallel_tool_calls;

  if (quirks.useMaxCompletionTokens && 'max_tokens' in body && body.max_completion_tokens == null) {
    body.max_completion_tokens = body.max_tokens;
    delete body.max_tokens;
  }
  if (quirks.noMaxCompletionTokens && 'max_completion_tokens' in body && body.max_tokens == null) {
    body.max_tokens = body.max_completion_tokens;
    delete body.max_completion_tokens;
  }
  if (Number.isFinite(quirks.maxTokensCap) && quirks.maxTokensCap >= 512) {
    if (Number.isFinite(body.max_tokens) && body.max_tokens > quirks.maxTokensCap) {
      body.max_tokens = quirks.maxTokensCap;
    }
    if (Number.isFinite(body.max_completion_tokens) && body.max_completion_tokens > quirks.maxTokensCap) {
      body.max_completion_tokens = quirks.maxTokensCap;
    }
  }
  return body;
}

function extractNumericTokenUpperBound(txt, currentVal) {
  const patterns = [
    /<=\s*(\d{3,6})/i,
    /(?:at most|maximum|max(?:imum)?(?: allowed)?(?: tokens)?|must be less than or equal to|exceeds?(?: the)?(?: maximum)?(?: of)?|limit(?:ed)?(?: to)?|up to|range[^0-9]{0,20}\[\s*\d+\s*,\s*)(\d{3,6})/i,
    /between\s+\d+\s+and\s+(\d{3,6})/i,
  ];
  for (const re of patterns) {
    const m = re.exec(txt);
    if (m) {
      const cap = Number(m[1]);
      if (Number.isFinite(cap) && cap >= 512 && cap < currentVal) {
        return cap;
      }
    }
  }
  return null;
}

export function adaptRequestBodyOnError(body, status, errorText, quirkKey = null) {
  if (!body || typeof body !== 'object') return { adapted: false };
  const txt = String(errorText || '');
  const isParam500 = status === 500 && /(?:stream_options|reasoning_effort|max_completion_tokens|max_tokens|temperature|parallel_tool_calls|developer|additionalProperties|properties.*non-empty)/i.test(txt);
  if (status !== 400 && status !== 422 && !isParam500) {
    return { adapted: false };
  }

  // 1. stream_options không được hỗ trợ (OpenRouter/GLM/Groq/Ollama/vLLM một số backend)
  if ('stream_options' in body && (/stream_options|include_usage/i.test(txt) || /(?:unknown|unrecognized|unsupported|extra_forbidden|invalid)\s*(?:field|parameter|key|property)/i.test(txt))) {
    delete body.stream_options;
    recordModelQuirk(quirkKey, { noStreamOptions: true });
    return { adapted: true, reason: 'stream_options' };
  }

  // 2. reasoning_effort không được hỗ trợ
  if ('reasoning_effort' in body && /reasoning_effort|reasoning/i.test(txt)) {
    delete body.reasoning_effort;
    recordModelQuirk(quirkKey, { noReasoningEffort: true });
    return { adapted: true, reason: 'reasoning_effort' };
  }

  // 3. parallel_tool_calls không được hỗ trợ (Gemini/Groq/Ollama một số backend)
  if ('parallel_tool_calls' in body && /parallel_tool_calls/i.test(txt)) {
    delete body.parallel_tool_calls;
    recordModelQuirk(quirkKey, { noParallelToolCalls: true });
    return { adapted: true, reason: 'parallel_tool_calls' };
  }

  // 4. Tool schema (properties rỗng hoặc additionalProperties — đặc trưng Gemini/Vertex)
  if (Array.isArray(body.tools) && body.tools.length && /(?:properties|OBJECT|non-empty|additionalProperties|\$schema|strict)/i.test(txt)) {
    const before = JSON.stringify(body.tools);
    body.tools = normalizeToolsForCompat(body.tools, { fillEmptyObjectProperties: true, stripAdditionalProperties: true });
    if (JSON.stringify(body.tools) !== before) {
      recordModelQuirk(quirkKey, { fillEmptyObjectProperties: true, stripAdditionalProperties: true });
      return { adapted: true, reason: 'tools_schema' };
    }
  }

  // 5. temperature bị từ chối hoặc ép mặc định 1
  if ('temperature' in body && /temperature/i.test(txt)) {
    delete body.temperature;
    recordModelQuirk(quirkKey, { noTemperature: true });
    return { adapted: true, reason: 'temperature' };
  }

  // 6. Các tuỳ chọn phụ OpenAI ít provider hỗ trợ
  let removedMinor = false;
  for (const [field, re] of [
    ['top_p', /top_p/i],
    ['frequency_penalty', /frequency_penalty/i],
    ['presence_penalty', /presence_penalty/i],
    ['seed', /\bseed\b/i],
    ['logit_bias', /logit_bias/i],
    ['store', /\bstore\b/i],
    ['service_tier', /service_tier/i],
    ['verbosity', /verbosity/i],
  ]) {
    if (field in body && re.test(txt)) {
      delete body[field];
      removedMinor = true;
    }
  }
  if (removedMinor) return { adapted: true, reason: 'minor_params' };

  // 7. Chuyển đổi max_tokens <-> max_completion_tokens hai chiều
  if ('max_tokens' in body && /max_completion_tokens/i.test(txt) && !/max_completion_tokens[^.\n]{0,40}(?:unsupported|unknown|unrecognized|not allowed|forbidden|unexpected)/i.test(txt)) {
    body.max_completion_tokens = body.max_tokens;
    delete body.max_tokens;
    recordModelQuirk(quirkKey, { useMaxCompletionTokens: true });
    return { adapted: true, reason: 'use_max_completion_tokens' };
  }
  if ('max_completion_tokens' in body && /max_completion_tokens/i.test(txt)) {
    body.max_tokens = body.max_completion_tokens;
    delete body.max_completion_tokens;
    recordModelQuirk(quirkKey, { noMaxCompletionTokens: true, useMaxCompletionTokens: false });
    return { adapted: true, reason: 'no_max_completion_tokens' };
  }

  // 8. Trần max_tokens / max_completion_tokens quá lớn (kể cả trần <= 8192 hoặc 4096)
  const tokenKey = 'max_completion_tokens' in body ? 'max_completion_tokens' : ('max_tokens' in body ? 'max_tokens' : null);
  if (tokenKey && Number.isFinite(body[tokenKey]) && /(?:max_tokens|max_completion_tokens)/i.test(txt)
    && /(?:too large|exceed|greater|maximum|at most|limit|range|<=|between|must be less|invalid|must be <=)/i.test(txt)) {
    const cur = body[tokenKey];
    const parsedCap = extractNumericTokenUpperBound(txt, cur);
    const nextCap = parsedCap ?? (cur > 2048 ? Math.max(2048, Math.floor(cur / 2)) : null);
    if (nextCap && nextCap < cur) {
      body[tokenKey] = nextCap;
      recordModelQuirk(quirkKey, { maxTokensCap: nextCap });
      return { adapted: true, reason: 'max_tokens_cap' };
    }
  }

  // 9. Không hỗ trợ stream: true
  if (body.stream === true && /\bstream(?:ing)?\b/i.test(txt) && /(?:unsupported|not supported|must be false|only supports? false|cannot stream|disabled)/i.test(txt)) {
    body.stream = false;
    delete body.stream_options;
    recordModelQuirk(quirkKey, { noStream: true, noStreamOptions: true });
    return { adapted: true, reason: 'no_stream' };
  }

  // 10. Không hỗ trợ role system/developer
  if (Array.isArray(body.messages) && /(?:system\s*(?:role|message)|developer\s*(?:role|message)|role.*system|role.*developer)/i.test(txt)) {
    const before = JSON.stringify(body.messages);
    body.messages = normalizeMessagesForCompat(body.messages, { noSystemRole: true });
    if (JSON.stringify(body.messages) !== before) {
      recordModelQuirk(quirkKey, { noSystemRole: true });
      return { adapted: true, reason: 'no_system_role' };
    }
  }

  return { adapted: false };
}

export function normalizeFinishReason(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  if (s === 'end_turn' || s === 'stop_sequence' || s === 'complete' || s === 'completed') return 'stop';
  if (s === 'max_tokens' || s === 'max_output_tokens') return 'length';
  if (s === 'tool_use' || s === 'function_call' || s === 'requires_action' || s === 'tool-calls') return 'tool_calls';
  if (s === 'safety' || s === 'recitation' || s === 'blocklist' || s === 'prohibited_content') return 'content_filter';
  return s;
}

export function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const num = (v) => (v != null && Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : undefined);
  const prompt = num(raw.prompt_tokens ?? raw.input_tokens ?? raw.promptTokenCount ?? raw.inputTokens ?? raw.prompt_eval_count);
  const completion = num(raw.completion_tokens ?? raw.output_tokens ?? raw.candidatesTokenCount ?? raw.outputTokens ?? raw.eval_count);
  const total = num(raw.total_tokens ?? raw.totalTokenCount) ?? (prompt != null && completion != null ? prompt + completion : undefined);
  if (prompt === undefined && completion === undefined && total === undefined) return null;

  const out = {};
  if (prompt !== undefined) out.prompt_tokens = prompt;
  if (completion !== undefined) out.completion_tokens = completion;
  if (total !== undefined) out.total_tokens = total;

  const cached = num(raw.prompt_tokens_details?.cached_tokens ?? raw.cache_read_input_tokens ?? raw.cachedContentTokenCount);
  const cacheWrite = num(raw.prompt_tokens_details?.cache_write_tokens ?? raw.cache_creation_input_tokens);
  if (cached !== undefined || cacheWrite !== undefined) {
    out.prompt_tokens_details = {
      ...(cached !== undefined ? { cached_tokens: cached } : {}),
      ...(cacheWrite !== undefined ? { cache_write_tokens: cacheWrite } : {}),
    };
  }
  const reasoningTok = num(raw.completion_tokens_details?.reasoning_tokens ?? raw.reasoning_tokens ?? raw.thinking_tokens ?? raw.thoughtsTokenCount);
  if (reasoningTok !== undefined) {
    out.completion_tokens_details = { reasoning_tokens: reasoningTok };
  }
  return out;
}

export function normalizeErrorPayload(raw, fallbackStatus = 500) {
  if (raw && typeof raw === 'object') {
    if (typeof raw.error === 'string' && raw.error) {
      return { error: { message: raw.error } };
    }
    if (raw.error && typeof raw.error === 'object') {
      return {
        error: {
          message: String(raw.error.message || raw.error.msg || raw.error.detail || JSON.stringify(raw.error)),
          ...(typeof raw.error.type === 'string' ? { type: raw.error.type } : {}),
          ...(raw.error.code != null && (typeof raw.error.code === 'string' || typeof raw.error.code === 'number') ? { code: raw.error.code } : {}),
        },
      };
    }
    if (typeof raw.message === 'string' && raw.message) {
      return { error: { message: raw.message } };
    }
    if (typeof raw.detail === 'string' && raw.detail) {
      return { error: { message: raw.detail } };
    }
  }
  const str = typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 500) : `HTTP ${fallbackStatus}`;
  return { error: { message: str } };
}

function normalizeToolCallEntry(tc, idx = 0) {
  if (!tc || typeof tc !== 'object') return null;
  const fnObj = tc.function && typeof tc.function === 'object' ? tc.function : tc;
  const name = typeof fnObj.name === 'string' ? fnObj.name : '';
  const rawArgs = fnObj.arguments !== undefined ? fnObj.arguments : fnObj.input;
  const argsStr = rawArgs == null ? '{}' : (typeof rawArgs === 'string' ? rawArgs : JSON.stringify(rawArgs));
  return {
    id: String(tc.id || `call_${idx}`),
    type: 'function',
    function: {
      name,
      arguments: argsStr,
    },
  };
}

export function extractUniversalCompletion(rawJson, fallbackModel = 'model') {
  if (!rawJson || typeof rawJson !== 'object') {
    return { id: null, created: null, model: fallbackModel, text: '', reasoning: '', toolCalls: [], finishReason: null, usage: null, error: null };
  }
  if (rawJson.error || rawJson.type === 'error') {
    const err = normalizeErrorPayload(rawJson).error;
    return { id: rawJson.id || null, created: null, model: rawJson.model || fallbackModel, text: '', reasoning: '', toolCalls: [], finishReason: 'error', usage: null, error: err };
  }

  let model = typeof rawJson.model === 'string' && rawJson.model ? rawJson.model : fallbackModel;
  let usage = normalizeUsage(rawJson.usage || rawJson.usageMetadata);
  let finishReason = null;
  let rawText = '';
  const reasoningParts = [];
  const toolCalls = [];

  if (Array.isArray(rawJson.choices) && rawJson.choices.length > 0) {
    const ch = rawJson.choices[0] || {};
    const msg = ch.message && typeof ch.message === 'object' ? ch.message : (ch.delta && typeof ch.delta === 'object' ? ch.delta : {});
    if (typeof msg.content === 'string' || Array.isArray(msg.content)) {
      const ex = extractTextAndReasoningFromContent(msg.content);
      rawText = ex.text;
      appendUniqueString(reasoningParts, ex.reasoning);
    } else if (typeof ch.text === 'string') {
      rawText = ch.text;
    } else if (typeof msg.audio?.transcript === 'string') {
      rawText = msg.audio.transcript;
    }
    appendUniqueString(reasoningParts, extractReasoningFromObject(msg));
    appendUniqueString(reasoningParts, extractReasoningFromObject(ch));

    if (Array.isArray(msg.tool_calls)) {
      msg.tool_calls.forEach((tc, idx) => {
        const clean = normalizeToolCallEntry(tc, idx);
        if (clean && clean.function.name) toolCalls.push(clean);
      });
    } else if (msg.function_call && typeof msg.function_call === 'object') {
      const clean = normalizeToolCallEntry({ id: 'call_0', function: msg.function_call }, 0);
      if (clean && clean.function.name) toolCalls.push(clean);
    }
    finishReason = normalizeFinishReason(ch.finish_reason);
  } else if (rawJson.type === 'message' || (Array.isArray(rawJson.content) && rawJson.role === 'assistant')) {
    // Anthropic Messages API native JSON
    const textPieces = [];
    for (let i = 0; i < (rawJson.content || []).length; i++) {
      const block = rawJson.content[i];
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'text' && typeof block.text === 'string') {
        textPieces.push(block.text);
      } else if ((block.type === 'thinking' || block.type === 'redacted_thinking') && typeof (block.thinking || block.text) === 'string') {
        appendUniqueString(reasoningParts, block.thinking || block.text);
      } else if (block.type === 'tool_use') {
        const clean = normalizeToolCallEntry({ id: block.id, name: block.name, arguments: block.input ?? {} }, i);
        if (clean && clean.function.name) toolCalls.push(clean);
      }
    }
    rawText = textPieces.join('');
    finishReason = normalizeFinishReason(rawJson.stop_reason);
  } else if (Array.isArray(rawJson.output) || typeof rawJson.output_text === 'string') {
    // OpenAI Responses API JSON
    if (typeof rawJson.output_text === 'string') rawText = rawJson.output_text;
    const textPieces = [];
    for (let i = 0; i < (rawJson.output || []).length; i++) {
      const item = rawJson.output[i];
      if (!item || typeof item !== 'object') continue;
      if (item.type === 'message') {
        const ex = extractTextAndReasoningFromContent(item.content);
        if (ex.text) textPieces.push(ex.text);
        appendUniqueString(reasoningParts, ex.reasoning);
      } else if (item.type === 'reasoning') {
        appendUniqueString(reasoningParts, extractReasoningFromObject(item));
      } else if (item.type === 'function_call') {
        const clean = normalizeToolCallEntry({ id: item.call_id || item.id, name: item.name, arguments: item.arguments ?? '{}' }, i);
        if (clean && clean.function.name) toolCalls.push(clean);
      }
    }
    if (!rawText && textPieces.length) rawText = textPieces.join('');
    finishReason = normalizeFinishReason(rawJson.incomplete_details?.reason || (toolCalls.length ? 'tool_calls' : 'stop'));
  } else if (Array.isArray(rawJson.candidates) && rawJson.candidates.length > 0) {
    // Gemini generateContent native JSON
    const cand = rawJson.candidates[0] || {};
    const parts = Array.isArray(cand.content?.parts) ? cand.content.parts : [];
    const textPieces = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p || typeof p !== 'object') continue;
      if (p.thought === true && typeof p.text === 'string') {
        appendUniqueString(reasoningParts, p.text);
      } else if (typeof p.text === 'string') {
        textPieces.push(p.text);
      } else if (p.functionCall && typeof p.functionCall === 'object') {
        const clean = normalizeToolCallEntry({ id: `call_${i}`, name: p.functionCall.name, arguments: p.functionCall.args ?? {} }, i);
        if (clean && clean.function.name) toolCalls.push(clean);
      }
    }
    rawText = textPieces.join('');
    finishReason = normalizeFinishReason(toolCalls.length ? 'tool_calls' : cand.finishReason);
  } else if (rawJson.message && typeof rawJson.message === 'object') {
    // Ollama /api/chat native JSON
    const ex = extractTextAndReasoningFromContent(rawJson.message.content);
    rawText = ex.text;
    appendUniqueString(reasoningParts, ex.reasoning);
    appendUniqueString(reasoningParts, extractReasoningFromObject(rawJson.message));
    if (Array.isArray(rawJson.message.tool_calls)) {
      rawJson.message.tool_calls.forEach((tc, idx) => {
        const clean = normalizeToolCallEntry(tc, idx);
        if (clean && clean.function.name) toolCalls.push(clean);
      });
    }
    if (!usage && (rawJson.prompt_eval_count != null || rawJson.eval_count != null)) {
      usage = normalizeUsage(rawJson);
    }
    finishReason = normalizeFinishReason(toolCalls.length ? 'tool_calls' : (rawJson.done_reason || (rawJson.done ? 'stop' : null)));
  }

  const split = splitThinkingTags(rawText);
  appendUniqueString(reasoningParts, split.thinking);

  if (toolCalls.length > 0 && (!finishReason || finishReason === 'stop')) {
    finishReason = 'tool_calls';
  }

  const created = rawJson.created != null && Number.isFinite(Number(rawJson.created)) ? Number(rawJson.created) : null;
  return {
    id: typeof rawJson.id === 'string' ? rawJson.id : null,
    created,
    model,
    text: split.text,
    reasoning: reasoningParts.join('\n').trim(),
    toolCalls,
    finishReason: finishReason || 'stop',
    usage,
    error: null,
  };
}

export function toOpenAIChatResponse(parsed) {
  return {
    id: parsed.id || `chatcmpl_${Date.now()}`,
    object: 'chat.completion',
    created: parsed.created ?? Math.floor(Date.now() / 1000),
    model: parsed.model || 'model',
    choices: [{
      index: 0,
      message: {
        role: 'assistant',
        content: parsed.text || (parsed.toolCalls?.length ? null : ''),
        ...(parsed.reasoning ? { reasoning_content: parsed.reasoning } : {}),
        ...(parsed.toolCalls?.length ? { tool_calls: parsed.toolCalls } : {}),
      },
      finish_reason: parsed.finishReason || (parsed.toolCalls?.length ? 'tool_calls' : 'stop'),
    }],
    ...(parsed.usage ? { usage: parsed.usage } : {}),
  };
}

export function toOpenAISseText(parsed) {
  if (parsed.error) {
    return `data: ${JSON.stringify({ error: parsed.error })}\n\ndata: [DONE]\n\n`;
  }
  const base = {
    id: parsed.id || `chatcmpl_${Date.now()}`,
    object: 'chat.completion.chunk',
    created: parsed.created ?? Math.floor(Date.now() / 1000),
    model: parsed.model || 'model',
  };
  const lines = [];
  if (parsed.reasoning) {
    lines.push(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', reasoning_content: parsed.reasoning }, finish_reason: null }] })}\n\n`);
  }
  if (parsed.text) {
    lines.push(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: parsed.text }, finish_reason: null }] })}\n\n`);
  }
  if (parsed.toolCalls?.length) {
    lines.push(`data: ${JSON.stringify({
      ...base,
      choices: [{
        index: 0,
        delta: {
          role: 'assistant',
          tool_calls: parsed.toolCalls.map((tc, index) => ({ ...tc, index })),
        },
        finish_reason: null,
      }],
    })}\n\n`);
  }
  lines.push(`data: ${JSON.stringify({
    ...base,
    choices: [{ index: 0, delta: {}, finish_reason: parsed.finishReason || (parsed.toolCalls?.length ? 'tool_calls' : 'stop') }],
    ...(parsed.usage ? { usage: parsed.usage } : {}),
  })}\n\n`);
  lines.push('data: [DONE]\n\n');
  return lines.join('');
}

function sanitizeAnnotations(list) {
  if (!Array.isArray(list)) return undefined;
  const clean = [];
  for (const a of list) {
    if (a?.type === 'url_citation' && a.url_citation && typeof a.url_citation.url === 'string') {
      clean.push({
        type: 'url_citation',
        url_citation: {
          start_index: Number(a.url_citation.start_index) || 0,
          end_index: Number(a.url_citation.end_index) || 0,
          url: a.url_citation.url,
          title: String(a.url_citation.title || ''),
        },
      });
    }
  }
  return clean.length ? clean : undefined;
}

function sanitizeLogprobs(lp) {
  if (!lp || typeof lp !== 'object' || !Array.isArray(lp.content)) return undefined;
  const content = [];
  for (const item of lp.content) {
    if (!item || typeof item.token !== 'string' || typeof item.logprob !== 'number') continue;
    const tops = Array.isArray(item.top_logprobs)
      ? item.top_logprobs.filter((t) => t && typeof t.token === 'string' && typeof t.logprob === 'number')
      : [];
    content.push({ token: item.token, logprob: item.logprob, top_logprobs: tops });
  }
  return content.length ? { content } : undefined;
}

function createStreamingThinkSplitter() {
  const openTags = ['<think>', '<thought>', '<reasoning>'];
  const maxOpenPrefixLen = '<reasoning'.length;
  let inTag = null;
  let carry = '';

  const isPartialOpenPrefix = (tail) => {
    const low = tail.toLowerCase();
    return openTags.some((tag) => tag.startsWith(low))
      || (/^<(think|thought|reasoning)(?:\s+[^>]*)?$/i.test(tail) && tail.length < 64);
  };

  const push = (chunk) => {
    if (!chunk) return { text: '', reasoning: '' };
    let buf = carry + chunk;
    carry = '';
    let textOut = '';
    let reasoningOut = '';

    while (buf.length > 0) {
      if (inTag) {
        const closeRe = new RegExp(`</${inTag}\\s*>`, 'i');
        const m = closeRe.exec(buf);
        if (m) {
          reasoningOut += buf.slice(0, m.index);
          buf = buf.slice(m.index + m[0].length);
          inTag = null;
          continue;
        }
        const lastLt = buf.lastIndexOf('<');
        const closeTag = `</${inTag}>`;
        if (lastLt >= 0 && closeTag.startsWith(buf.slice(lastLt).toLowerCase())) {
          reasoningOut += buf.slice(0, lastLt);
          carry = buf.slice(lastLt);
        } else {
          reasoningOut += buf;
        }
        buf = '';
      } else {
        const lt = buf.indexOf('<');
        if (lt < 0) {
          textOut += buf;
          buf = '';
          break;
        }
        textOut += buf.slice(0, lt);
        const tail = buf.slice(lt);
        const openMatch = THINK_OPEN_RE.exec(tail);
        if (openMatch) {
          inTag = openMatch[1].toLowerCase();
          buf = tail.slice(openMatch[0].length);
          continue;
        }
        if (tail.length <= maxOpenPrefixLen && isPartialOpenPrefix(tail)) {
          carry = tail;
          buf = '';
          break;
        }
        textOut += '<';
        buf = tail.slice(1);
      }
    }
    return { text: textOut, reasoning: reasoningOut };
  };

  const flush = () => {
    if (!carry) return { text: '', reasoning: '' };
    const rem = carry;
    carry = '';
    return inTag ? { text: '', reasoning: rem } : { text: rem, reasoning: '' };
  };

  return { push, flush };
}

export function isLikelySseText(text) {
  const t = String(text || '').trimStart();
  return t.startsWith('data:') || t.startsWith('event:') || t.startsWith(':');
}

export function createOpenAISseNormalizerStream({ model = 'model', stripThinking = true, onActivity = null } = {}) {
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const thinkSplitter = stripThinking ? createStreamingThinkSplitter() : null;
  let buf = '';
  let lastEvent = '';
  let doneSent = false;
  let seqId = `chatcmpl_${Date.now()}`;
  let curModel = model;
  let createdTs = Math.floor(Date.now() / 1000);
  let nextMissingTcIdx = 0;
  const anthBlockMap = new Map();
  const respItemIndexMap = new Map();

  const emitChunk = (controller, payload) => {
    controller.enqueue(enc.encode(`data: ${JSON.stringify(payload)}\n\n`));
  };

  const emitContentDelta = (controller, { id, created, modelName, rawText, reasoningText, toolCalls, finishReason, usage, annotations, logprobs }) => {
    let visible = rawText || '';
    let splitReason = '';
    if (visible && thinkSplitter) {
      const s = thinkSplitter.push(visible);
      visible = s.text;
      splitReason = s.reasoning;
    }
    const totalReason = [reasoningText, splitReason].filter(Boolean).join('');
    const delta = {};
    if (visible || totalReason || toolCalls?.length) delta.role = 'assistant';
    if (visible) delta.content = visible;
    if (totalReason) delta.reasoning_content = totalReason;
    if (toolCalls?.length) delta.tool_calls = toolCalls;
    if (annotations?.length) delta.annotations = annotations;

    const hasDeltaContent = Object.keys(delta).length > 0;
    const normFinish = normalizeFinishReason(finishReason);
    if (!hasDeltaContent && !normFinish && !usage && !logprobs) return;

    emitChunk(controller, {
      id: id || seqId,
      object: 'chat.completion.chunk',
      created: created ?? createdTs,
      model: modelName || curModel,
      choices: (hasDeltaContent || normFinish || logprobs)
        ? [{
            index: 0,
            delta,
            ...(logprobs ? { logprobs } : {}),
            finish_reason: normFinish,
          }]
        : [],
      ...(usage ? { usage } : {}),
    });
  };

  const processDataLine = (d, controller) => {
    if (!d) return;
    if (d === '[DONE]') {
      if (thinkSplitter) {
        const tail = thinkSplitter.flush();
        if (tail.text || tail.reasoning) {
          emitChunk(controller, {
            id: seqId,
            object: 'chat.completion.chunk',
            created: createdTs,
            model: curModel,
            choices: [{ index: 0, delta: { role: 'assistant', ...(tail.text ? { content: tail.text } : {}), ...(tail.reasoning ? { reasoning_content: tail.reasoning } : {}) }, finish_reason: null }],
          });
        }
      }
      if (!doneSent) {
        doneSent = true;
        controller.enqueue(enc.encode('data: [DONE]\n\n'));
      }
      return;
    }

    let j;
    try { j = JSON.parse(d); } catch { return; }
    if (!j || typeof j !== 'object') return;
    if (typeof j.id === 'string' && j.id) seqId = j.id;
    if (typeof j.model === 'string' && j.model) curModel = j.model;
    if (j.created != null && Number.isFinite(Number(j.created))) createdTs = Number(j.created);

    // 1. Lỗi stream ở bất kỳ shape nào -> openaiErrorDataSchema
    if (j.error || j.type === 'error' || lastEvent === 'error') {
      emitChunk(controller, normalizeErrorPayload(j));
      return;
    }

    const usage = normalizeUsage(j.usage || j.usageMetadata || j.message?.usage || j.response?.usage);

    // 2. Anthropic native SSE events
    const evType = j.type || lastEvent;
    if (evType === 'message_start') {
      if (j.message?.id) seqId = j.message.id;
      if (j.message?.model) curModel = j.message.model;
      const u = normalizeUsage(j.message?.usage);
      if (u) emitContentDelta(controller, { usage: u });
      return;
    }
    if (evType === 'content_block_start') {
      const idx = Number.isInteger(j.index) ? j.index : 0;
      const cb = j.content_block || {};
      if (cb.type === 'tool_use') {
        const tcIdx = nextMissingTcIdx++;
        anthBlockMap.set(idx, { kind: 'tool', tcIdx, id: String(cb.id || `call_${tcIdx}`), name: String(cb.name || '') });
        const initArgs = cb.input && typeof cb.input === 'object' && Object.keys(cb.input).length > 0 ? JSON.stringify(cb.input) : '';
        emitContentDelta(controller, {
          toolCalls: [{
            index: tcIdx,
            id: String(cb.id || `call_${tcIdx}`),
            type: 'function',
            function: { name: String(cb.name || ''), ...(initArgs ? { arguments: initArgs } : {}) },
          }],
        });
      } else {
        anthBlockMap.set(idx, { kind: cb.type || 'text' });
      }
      return;
    }
    if (evType === 'content_block_delta') {
      const idx = Number.isInteger(j.index) ? j.index : 0;
      const dl = j.delta || {};
      const dt = String(dl.type || '');
      if (dt === 'text_delta' || typeof dl.text === 'string') {
        emitContentDelta(controller, { rawText: dl.text || '' });
      } else if (dt === 'thinking_delta' || typeof dl.thinking === 'string') {
        emitContentDelta(controller, { reasoningText: dl.thinking || '' });
      } else if (dt === 'input_json_delta' || typeof dl.partial_json === 'string') {
        const mapped = anthBlockMap.get(idx);
        const tcIdx = mapped?.tcIdx ?? 0;
        emitContentDelta(controller, {
          toolCalls: [{ index: tcIdx, function: { arguments: String(dl.partial_json || '') } }],
        });
      }
      return;
    }
    if (evType === 'message_delta') {
      emitContentDelta(controller, { finishReason: j.delta?.stop_reason || 'stop', usage });
      return;
    }
    if (evType === 'message_stop' || evType === 'content_block_stop' || evType === 'ping') {
      return;
    }

    // 3. OpenAI Responses API SSE events
    if (typeof evType === 'string' && evType.startsWith('response.')) {
      if (evType === 'response.output_text.delta' && typeof j.delta === 'string') {
        emitContentDelta(controller, { rawText: j.delta });
      } else if (evType === 'response.reasoning_text.delta' && typeof j.delta === 'string') {
        emitContentDelta(controller, { reasoningText: j.delta });
      } else if (evType === 'response.output_item.added' && j.item?.type === 'function_call') {
        const tcIdx = nextMissingTcIdx++;
        const key = String(j.item.id || j.output_index || tcIdx);
        respItemIndexMap.set(key, tcIdx);
        emitContentDelta(controller, {
          toolCalls: [{
            index: tcIdx,
            id: String(j.item.call_id || j.item.id || `call_${tcIdx}`),
            type: 'function',
            function: { name: String(j.item.name || ''), ...(j.item.arguments ? { arguments: String(j.item.arguments) } : {}) },
          }],
        });
      } else if (evType === 'response.function_call_arguments.delta' && typeof j.delta === 'string') {
        const key = String(j.item_id || j.output_index || 0);
        const tcIdx = respItemIndexMap.get(key) ?? 0;
        emitContentDelta(controller, { toolCalls: [{ index: tcIdx, function: { arguments: j.delta } }] });
      } else if (evType === 'response.completed' || evType === 'response.incomplete') {
        const parsedFinal = j.response ? extractUniversalCompletion(j.response, curModel) : null;
        emitContentDelta(controller, {
          finishReason: parsedFinal?.finishReason || (respItemIndexMap.size > 0 ? 'tool_calls' : 'stop'),
          usage: normalizeUsage(j.response?.usage) || usage,
        });
      } else if (evType === 'response.failed') {
        emitChunk(controller, normalizeErrorPayload(j.response?.error || j));
      }
      return;
    }

    // 4. Gemini SSE events (`candidates`)
    if (Array.isArray(j.candidates)) {
      const parsed = extractUniversalCompletion(j, curModel);
      emitContentDelta(controller, {
        rawText: parsed.text,
        reasoningText: parsed.reasoning,
        toolCalls: parsed.toolCalls.map((tc, i) => ({ ...tc, index: i })),
        finishReason: j.candidates[0]?.finishReason ? parsed.finishReason : null,
        usage,
      });
      return;
    }

    // 5. OpenAI-compatible (kể cả bẩn/lệch chuẩn) & Ollama stream
    if (Array.isArray(j.choices) && j.choices.length > 0) {
      const ch = j.choices[0] || {};
      const src = ch.delta && typeof ch.delta === 'object' ? ch.delta : (ch.message && typeof ch.message === 'object' ? ch.message : {});
      const contentEx = extractTextAndReasoningFromContent(src.content);
      let rawText = contentEx.text;
      if (!rawText && typeof ch.text === 'string') rawText = ch.text;
      const reasonText = [contentEx.reasoning, extractReasoningFromObject(src), extractReasoningFromObject(ch)].filter(Boolean).join('');

      let cleanTools;
      if (Array.isArray(src.tool_calls) && src.tool_calls.length > 0) {
        cleanTools = src.tool_calls.map((tc) => {
          const idx = tc?.index != null && Number.isFinite(Number(tc.index))
            ? Number(tc.index)
            : nextMissingTcIdx++;
          if (idx >= nextMissingTcIdx) nextMissingTcIdx = idx + 1;
          const fnSrc = tc?.function && typeof tc.function === 'object' ? tc.function : (tc || {});
          const rawName = typeof fnSrc.name === 'string' && fnSrc.name.trim() ? fnSrc.name : undefined;
          const hasArgs = fnSrc.arguments !== undefined || fnSrc.input !== undefined;
          const rawArgs = fnSrc.arguments !== undefined ? fnSrc.arguments : fnSrc.input;
          const argsStr = rawArgs == null ? undefined : (typeof rawArgs === 'string' ? rawArgs : JSON.stringify(rawArgs));
          const cleanId = typeof tc?.id === 'string' && tc.id.trim() ? tc.id : undefined;
          const fnOut = {
            ...(rawName ? { name: rawName } : {}),
            ...(hasArgs && argsStr !== undefined ? { arguments: argsStr } : {}),
          };
          return {
            index: idx,
            ...(cleanId ? { id: cleanId } : {}),
            type: 'function',
            ...(Object.keys(fnOut).length > 0 ? { function: fnOut } : {}),
          };
        });
      } else if (src.function_call && typeof src.function_call === 'object') {
        const fc = src.function_call;
        cleanTools = [{
          index: 0,
          type: 'function',
          function: {
            ...(typeof fc.name === 'string' && fc.name ? { name: fc.name } : {}),
            ...(fc.arguments !== undefined ? { arguments: typeof fc.arguments === 'string' ? fc.arguments : JSON.stringify(fc.arguments) } : {}),
          },
        }];
      }

      emitContentDelta(controller, {
        id: seqId,
        created: createdTs,
        modelName: curModel,
        rawText,
        reasoningText: reasonText,
        toolCalls: cleanTools,
        finishReason: ch.finish_reason,
        usage,
        annotations: sanitizeAnnotations(src.annotations),
        logprobs: sanitizeLogprobs(ch.logprobs),
      });
      return;
    }

    if (j.message && typeof j.message === 'object') {
      const parsed = extractUniversalCompletion(j, curModel);
      emitContentDelta(controller, {
        rawText: parsed.text,
        reasoningText: parsed.reasoning,
        toolCalls: parsed.toolCalls.map((tc, i) => ({ ...tc, index: i })),
        finishReason: j.done ? parsed.finishReason : null,
        usage,
      });
      return;
    }

    if (usage) {
      emitContentDelta(controller, { usage });
    }
  };

  const consumeLine = (rawLine, controller) => {
    const line = rawLine.replace(/\r$/, '').trim();
    if (!line) {
      lastEvent = '';
      return;
    }
    if (line.startsWith(':')) return;
    if (line.startsWith('event:')) {
      lastEvent = line.slice(6).trim();
      return;
    }
    if (line.startsWith('data:')) {
      processDataLine(line.slice(5).trim(), controller);
    }
  };

  return new TransformStream({
    transform(chunk, controller) {
      if (chunk && chunk.length > 0) onActivity?.();
      buf += dec.decode(chunk, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        consumeLine(line, controller);
      }
    },
    flush(controller) {
      buf += dec.decode();
      if (buf.trim()) consumeLine(buf, controller);
      buf = '';
      if (thinkSplitter) {
        const tail = thinkSplitter.flush();
        if (tail.text || tail.reasoning) {
          emitChunk(controller, {
            id: seqId,
            object: 'chat.completion.chunk',
            created: createdTs,
            model: curModel,
            choices: [{ index: 0, delta: { role: 'assistant', ...(tail.text ? { content: tail.text } : {}), ...(tail.reasoning ? { reasoning_content: tail.reasoning } : {}) }, finish_reason: null }],
          });
        }
      }
      if (!doneSent) {
        doneSent = true;
        controller.enqueue(enc.encode('data: [DONE]\n\n'));
      }
    },
  });
}

function isQuotaResponse(status, body) {
  return [402, 403, 429, 503].includes(status)
    && /insufficient[_ -]quota|quota.{0,40}(?:exceed|exhaust|limit)|(?:exhaust|deplet).{0,30}(?:credit|balance)|(?:credit|balance).{0,30}(?:exhaust|insufficient|zero)|out of credits|billing limit/i.test(String(body || ''));
}

export async function peekReadableStream(bodyStream, { onChunk = null, onDone = null, onCancel = null } = {}) {
  const reader = bodyStream.getReader();
  const initialChunks = [];
  let firstMeaningfulByte = null;

  while (initialChunks.length < 4) {
    const { done, value } = await reader.read();
    if (done) {
      onDone?.();
      break;
    }
    if (value && value.length > 0) {
      onChunk?.(value);
      initialChunks.push(value);
      for (const b of value) {
        if (b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0xef && b !== 0xbb && b !== 0xbf) {
          firstMeaningfulByte = b;
          break;
        }
      }
      if (firstMeaningfulByte != null) break;
    }
  }

  const replayStream = new ReadableStream({
    start(controller) {
      for (const c of initialChunks) controller.enqueue(c);
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          onDone?.();
          controller.close();
        } else {
          if (value && value.length > 0) onChunk?.(value);
          controller.enqueue(value);
        }
      } catch (err) {
        onDone?.();
        controller.error(err);
      }
    },
    cancel(reason) {
      try { onCancel?.(); } catch { /* ignore */ }
      return reader.cancel(reason);
    },
  });

  return { firstByte: firstMeaningfulByte, stream: replayStream };
}

export async function readStreamText(stream) {
  const reader = stream.getReader();
  const dec = new TextDecoder();
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += dec.decode(value, { stream: true });
  }
  out += dec.decode();
  return out;
}

export function createCompatibleFetch(cfg) {
  return async function compatFetch(input, init = {}) {
    const baseFetch = globalThis.fetch;
    const urlStr = typeof input === 'string' ? input : (input?.url || String(input));
    const method = String(init?.method || input?.method || 'GET').toUpperCase();
    const hdrs = new Headers(init?.headers || {});
    if (!cfg?.router?.key) {
      const auth = hdrs.get('authorization') || '';
      if (/^Bearer\s+(?:no-key)?$/i.test(auth.trim())) {
        hdrs.delete('authorization');
      }
    }

    const isChatCompletions = method === 'POST' && /\/chat\/completions(?:$|\?)/i.test(urlStr);
    if (!isChatCompletions || typeof init?.body !== 'string') {
      return baseFetch(input, { ...init, headers: hdrs });
    }

    let originalBody;
    try {
      originalBody = JSON.parse(init.body);
    } catch {
      return baseFetch(input, { ...init, headers: hdrs });
    }

    const callerWantsStream = Boolean(originalBody.stream);
    const quirkKey = buildQuirkKey(cfg?.router?.url || urlStr, originalBody.model);
    const currentBody = normalizeChatRequestBody(originalBody, getModelQuirks(quirkKey));

    const idleTimeoutMs = Number(cfg?.router?.idleTimeoutMs) > 0 ? Number(cfg.router.idleTimeoutMs) : 90000;
    const rawCallCap = Number(cfg?.router?.orchestratorCallTimeoutMs || cfg?.router?.callTimeoutMs);
    const callTimeoutMs = cfg?.router?.callTimeoutMs === 0 && !cfg?.router?.orchestratorCallTimeoutMs
      ? 0
      : (rawCallCap > 0 ? Math.min(rawCallCap, 300000) : 240000);

    const ctl = new AbortController();
    const externalSignal = init?.signal || null;
    const onExternalAbort = () => ctl.abort(externalSignal?.reason || new Error('JOB_CANCELLED'));
    if (externalSignal) {
      if (externalSignal.aborted) {
        ctl.abort(externalSignal.reason || new Error('JOB_CANCELLED'));
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    let idleTimer = null;
    let callTimer = null;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
      if (callTimer) { clearTimeout(callTimer); callTimer = null; }
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
    };
    const armIdle = () => {
      if (cleaned || !idleTimeoutMs) return;
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        ctl.abort(new Error(`Không nhận được dữ liệu phản hồi trong ${Math.round(idleTimeoutMs / 1000)}s`));
      }, idleTimeoutMs);
      idleTimer.unref?.();
    };
    if (callTimeoutMs > 0) {
      callTimer = setTimeout(() => {
        ctl.abort(new Error('LLM_CALL_TIMEOUT'));
      }, callTimeoutMs);
      callTimer.unref?.();
    }
    ctl.signal.addEventListener('abort', cleanup, { once: true });

    let fallbackUsed = false;
    let lastRes = null;
    try {
      for (let attempt = 0; attempt <= 6; attempt++) {
        armIdle();
        const res = await baseFetch(input, {
          ...init,
          headers: hdrs,
          body: JSON.stringify(currentBody),
          signal: ctl.signal,
        });
        lastRes = res;

        if (!res.ok) {
          const errTxt = await res.text();
          if (!fallbackUsed && cfg?.router?.fallbackKey && isQuotaResponse(res.status, errTxt)) {
            const nextKey = cfg.router.fallbackKey;
            cfg.router.key = nextKey;
            cfg.router.fallbackKey = '';
            hdrs.set('authorization', `Bearer ${nextKey}`);
            fallbackUsed = true;
            continue;
          }
          const { adapted } = adaptRequestBodyOnError(currentBody, res.status, errTxt, quirkKey);
          if (adapted && attempt < 6) {
            continue;
          }
          let errJson;
          try { errJson = JSON.parse(errTxt); } catch { errJson = errTxt; }
          const cleanHeaders = new Headers(res.headers);
          cleanHeaders.set('content-type', 'application/json; charset=utf-8');
          cleanHeaders.delete('content-length');
          cleanHeaders.delete('content-encoding');
          cleanup();
          return new Response(JSON.stringify(normalizeErrorPayload(errJson, res.status)), {
            status: res.status,
            statusText: res.statusText,
            headers: cleanHeaders,
          });
        }

        const ct = String(res.headers.get('content-type') || '').toLowerCase();
        const outHeaders = new Headers(res.headers);
        outHeaders.delete('content-length');
        outHeaders.delete('content-encoding');

        if (!res.body) {
          cleanup();
          const emptySse = toOpenAISseText({ model: currentBody.model, text: '', finishReason: 'stop' });
          if (callerWantsStream) {
            outHeaders.set('content-type', 'text/event-stream; charset=utf-8');
            return new Response(emptySse, { status: 200, headers: outHeaders });
          }
          outHeaders.set('content-type', 'application/json; charset=utf-8');
          return new Response(JSON.stringify(toOpenAIChatResponse({ model: currentBody.model, text: '', finishReason: 'stop' })), { status: 200, headers: outHeaders });
        }

        if (callerWantsStream) {
          if (!currentBody.stream || ct.includes('application/json')) {
            const rawText = await res.text();
            cleanup();
            if (isLikelySseText(rawText)) {
              const normalizer = createOpenAISseNormalizerStream({ model: currentBody.model });
              const sseStream = new ReadableStream({
                start(c) { c.enqueue(new TextEncoder().encode(rawText)); c.close(); },
              }).pipeThrough(normalizer);
              outHeaders.set('content-type', 'text/event-stream; charset=utf-8');
              return new Response(sseStream, { status: 200, headers: outHeaders });
            }
            let parsedJson = null;
            try { parsedJson = JSON.parse(rawText); } catch { /* fallback */ }
            const parsed = parsedJson ? extractUniversalCompletion(parsedJson, currentBody.model) : { model: currentBody.model, text: rawText, finishReason: 'stop' };
            outHeaders.set('content-type', 'text/event-stream; charset=utf-8');
            return new Response(toOpenAISseText(parsed), { status: 200, headers: outHeaders });
          }

          const peek = await peekReadableStream(res.body, {
            onChunk: armIdle,
            onDone: cleanup,
            onCancel: cleanup,
          });
          if (peek.firstByte === 0x7b /* { */ || peek.firstByte === 0x5b /* [ */) {
            const rawText = await readStreamText(peek.stream);
            cleanup();
            let parsedJson = null;
            try { parsedJson = JSON.parse(rawText); } catch { /* ignore */ }
            const parsed = parsedJson ? extractUniversalCompletion(parsedJson, currentBody.model) : { model: currentBody.model, text: rawText, finishReason: 'stop' };
            outHeaders.set('content-type', 'text/event-stream; charset=utf-8');
            return new Response(toOpenAISseText(parsed), { status: 200, headers: outHeaders });
          }

          outHeaders.set('content-type', 'text/event-stream; charset=utf-8');
          return new Response(
            peek.stream.pipeThrough(createOpenAISseNormalizerStream({ model: currentBody.model, onActivity: armIdle })),
            { status: 200, headers: outHeaders }
          );
        }

        // Caller expects non-stream JSON response
        const rawText = await res.text();
        cleanup();
        if (isLikelySseText(rawText)) {
          const normalizer = createOpenAISseNormalizerStream({ model: currentBody.model });
          const normalizedSse = await readStreamText(
            new ReadableStream({
              start(c) { c.enqueue(new TextEncoder().encode(rawText)); c.close(); },
            }).pipeThrough(normalizer)
          );
          const aggregated = aggregateNormalizedSse(normalizedSse, currentBody.model);
          outHeaders.set('content-type', 'application/json; charset=utf-8');
          return new Response(JSON.stringify(toOpenAIChatResponse(aggregated)), { status: 200, headers: outHeaders });
        }
        let parsedJson = null;
        try { parsedJson = JSON.parse(rawText); } catch { /* ignore */ }
        const parsed = parsedJson ? extractUniversalCompletion(parsedJson, currentBody.model) : { model: currentBody.model, text: rawText, finishReason: 'stop' };
        if (parsed.error) {
          outHeaders.set('content-type', 'application/json; charset=utf-8');
          return new Response(JSON.stringify({ error: parsed.error }), { status: 500, headers: outHeaders });
        }
        outHeaders.set('content-type', 'application/json; charset=utf-8');
        return new Response(JSON.stringify(toOpenAIChatResponse(parsed)), { status: 200, headers: outHeaders });
      }
      cleanup();
      return lastRes;
    } catch (err) {
      cleanup();
      throw err;
    }
  };
}

function aggregateNormalizedSse(sseText, fallbackModel) {
  let text = '';
  let reasoning = '';
  let usage = null;
  let model = fallbackModel;
  let finishReason = 'stop';
  const toolMap = new Map();
  for (const rawLine of String(sseText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const d = line.slice(5).trim();
    if (!d || d === '[DONE]') continue;
    let j;
    try { j = JSON.parse(d); } catch { continue; }
    if (j.error) return { model, error: j.error };
    if (j.model) model = j.model;
    if (j.usage) usage = j.usage;
    const ch = j.choices?.[0];
    if (ch?.finish_reason) finishReason = ch.finish_reason;
    const dl = ch?.delta || {};
    if (typeof dl.content === 'string') text += dl.content;
    if (typeof dl.reasoning_content === 'string') reasoning += dl.reasoning_content;
    for (const tc of dl.tool_calls || []) {
      const idx = Number.isInteger(tc.index) ? tc.index : 0;
      const cur = toolMap.get(idx) || { id: tc.id || `call_${idx}`, type: 'function', function: { name: '', arguments: '' } };
      if (tc.id) cur.id = tc.id;
      if (tc.function?.name) cur.function.name += tc.function.name;
      if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
      toolMap.set(idx, cur);
    }
  }
  const toolCalls = [...toolMap.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v).filter((t) => t.function.name);
  return { model, text, reasoning, toolCalls, finishReason, usage, error: null };
}

export function repairCommonJsonGlitches(input) {
  const s = String(input || '');
  let out = '';
  let inString = false;
  let escapeNext = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escapeNext) {
        out += ch;
        escapeNext = false;
      } else if (ch === '\\') {
        out += ch;
        escapeNext = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
      continue;
    }

    if (ch === '"') {
      out += ch;
      inString = true;
      continue;
    }
    // Bỏ comment // một dòng bên ngoài chuỗi
    if (ch === '/' && s[i + 1] === '/') {
      const nl = s.indexOf('\n', i + 2);
      i = nl < 0 ? s.length - 1 : nl - 1;
      continue;
    }
    // Bỏ comment /* ... */ bên ngoài chuỗi
    if (ch === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2);
      i = end < 0 ? s.length - 1 : end + 1;
      continue;
    }
    // Bỏ dấu phẩy thừa trước } hoặc ]
    if (ch === ',') {
      let j = i + 1;
      while (j < s.length && /\s/.test(s[j])) j++;
      if (s[j] === '}' || s[j] === ']') {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

export function scanBalancedJsonObjects(input) {
  const s = String(input || '');
  const results = [];
  let inString = false;
  let escapeNext = false;
  let depth = 0;
  let start = -1;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escapeNext) escapeNext = false;
      else if (ch === '\\') escapeNext = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start >= 0) {
          results.push(s.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  return results;
}

function tryParseJsonCandidate(candidate) {
  const trimmed = String(candidate || '').trim();
  if (!trimmed) return null;
  try { return JSON.parse(trimmed); } catch { /* try repaired */ }
  try {
    return JSON.parse(repairCommonJsonGlitches(trimmed));
  } catch {
    return null;
  }
}

export function looksLikeTruncatedJson(text) {
  const cleaned = stripThinkingTags(text);
  if (!cleaned) return false;
  const openFence = /```(?:jsonc?|json5)?\s*([\s\S]*)$/i.exec(cleaned);
  const src = openFence ? openFence[1] : cleaned;
  const firstBrace = src.indexOf('{');
  if (firstBrace < 0) return false;
  let inString = false;
  let escapeNext = false;
  let depth = 0;
  for (let i = firstBrace; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (escapeNext) escapeNext = false;
      else if (ch === '\\') escapeNext = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      if (depth > 0) depth--;
    }
  }
  return Boolean(inString || depth > 0);
}

function stitchContinuation(prefix, suffix, fenceRe) {
  const base = splitThinkingTags(String(prefix || '')).text;
  let cont = splitThinkingTags(String(suffix || '')).text;
  if (!cont) return base;
  if (!base) return cont;

  cont = cont.replace(fenceRe, '');
  if (!cont) return base;

  const maxOverlap = Math.min(400, base.length, cont.length);
  let overlap = 0;
  for (let len = maxOverlap; len >= 4; len--) {
    if (base.endsWith(cont.slice(0, len))) {
      overlap = len;
      break;
    }
  }
  return base + cont.slice(overlap);
}

function stripOuterJsonFences(text) {
  return stripThinkingTags(text)
    .replace(/^\s*```(?:jsonc?|json5)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
}

function topOpenJsonContainer(rawText) {
  const src = stripOuterJsonFences(rawText);
  let inString = false;
  let escapeNext = false;
  const stack = [];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (escapeNext) escapeNext = false;
      else if (ch === '\\') escapeNext = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' || ch === ']') {
      stack.pop();
    }
  }
  return { inString, top: stack.at(-1) || null, depth: stack.length };
}

/**
 * Stitch a truncated JSON prefix with a model continuation suffix.
 * Strips thinking tags and redundant opening code fences from suffix, and deduplicates
 * any >=4-char overlap between the tail of prefix and the head of suffix.
 */
export function stitchJsonContinuation(prefix, suffix) {
  const fenceRe = /^\s*```(?:jsonc?|json5)?[ \t]*\r?\n?/i;
  const stitched = stitchContinuation(prefix, suffix, fenceRe);
  if (tryParseJsonCandidate(stripOuterJsonFences(stitched))) return stitched;

  const baseTrimmed = splitThinkingTags(String(prefix || '')).text.trimEnd();
  const contTrimmed = splitThinkingTags(String(suffix || '')).text.replace(fenceRe, '').trimStart();
  const state = topOpenJsonContainer(baseTrimmed);
  // DeepSeek continuations sometimes restart an interrupted object property list with `{"nextKey":...`
  // right after a finished property value (missing `,` and adding a spurious `{`).
  if (
    !state.inString
    && state.top === '{'
    && /(?:[0-9\]\}"]|\btrue|\bfalse|\bnull)$/.test(baseTrimmed)
    && /^\{\s*"/.test(contTrimmed)
  ) {
    const alt = `${baseTrimmed}, ${contTrimmed.slice(1)}`;
    if (tryParseJsonCandidate(stripOuterJsonFences(alt)) || looksLikeTruncatedJson(alt)) {
      return alt;
    }
  }
  return stitched;
}

/**
 * Stitch a truncated JavaScript code chunk with a model continuation suffix.
 * Strips thinking tags and accidental opening code fences from suffix, and deduplicates
 * any >=4-char overlap between the tail of prefix and the head of suffix.
 */
export function stitchCodeContinuation(prefix, suffix) {
  return stitchContinuation(prefix, suffix, /^\s*```(?:javascript|js|mjs|jsx|ts|ecmascript)?[ \t]*\r?\n?/i);
}

export function extractJson(text, options = null) {
  const cleaned = stripThinkingTags(text);
  const candidates = [];

  // 1. Ưu tiên khối ```json / ```jsonc (cho phép không có xuống dòng ngay sau tên fence)
  for (const m of cleaned.matchAll(/```(jsonc?|json5)?\s*([\s\S]*?)```/gi)) {
    const lang = String(m[1] || '').toLowerCase();
    candidates.push({ prio: lang ? 0 : 1, text: m[2] });
  }
  candidates.sort((a, b) => a.prio - b.prio);

  const orderedTexts = candidates.map((c) => c.text);
  const openFence = /```(?:jsonc?|json5)?\s*([\s\S]*)$/i.exec(cleaned);
  if (openFence) orderedTexts.push(openFence[1]);
  orderedTexts.push(cleaned);

  for (const src of orderedTexts) {
    const trimmed = String(src || '').trim();
    if (trimmed.startsWith('{')) {
      const direct = tryParseJsonCandidate(trimmed);
      if (direct && typeof direct === 'object') return direct;
    }
    for (const objStr of scanBalancedJsonObjects(src)) {
      const parsed = tryParseJsonCandidate(objStr);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  }
  const finishReason = String(options?.finishReason || '').toLowerCase();
  const hitLength = finishReason === 'length' || finishReason === 'max_tokens';
  if (hitLength || looksLikeTruncatedJson(cleaned)) {
    const err = new Error(
      hitLength
        ? 'JSON bị cắt cụt do chạm giới hạn độ dài đầu ra (max_tokens)'
        : 'JSON bị cắt cụt giữa chừng (thiếu dấu ngoặc đóng)',
    );
    err.code = 'JSON_TRUNCATED';
    throw err;
  }
  throw new Error('Không tìm thấy JSON trong câu trả lời');
}

function mergeExtractedCodeBlocks(blocks) {
  const analyzed = blocks.map((code) => {
    const fns = [...code.matchAll(/^[ \t]*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map((m) => m[1]);
    const declVars = [...code.matchAll(/^[ \t]*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/gm)].map((m) => m[1]);
    const hasScenes = declVars.includes('SCENES');
    let isPureJson = false;
    if (!fns.length && !declVars.length && /^[\[{][\s\S]*[\]}]$/.test(code)) {
      try {
        JSON.parse(code);
        isPureJson = true;
      } catch {
        isPureJson = false;
      }
    }
    return { code, fns, declVars, hasScenes, isPureJson };
  });

  const hasAnyJsBlock = analyzed.some((b) => !b.isPureJson);
  const pool = hasAnyJsBlock ? analyzed.filter((b) => !b.isPureJson) : analyzed;
  if (pool.length <= 1) return pool[0]?.code || '';

  const kept = [];
  for (let i = 0; i < pool.length; i++) {
    const cur = pool[i];
    const later = pool.slice(i + 1);
    const laterFns = new Set(later.flatMap((b) => b.fns));
    const laterVars = new Set(later.flatMap((b) => b.declVars));
    const superseded =
      (cur.hasScenes && later.some((b) => b.hasScenes))
      || (cur.fns.length > 0 && cur.fns.every((name) => laterFns.has(name)))
      || (cur.fns.length === 0 && cur.declVars.length > 0 && cur.declVars.every((name) => laterVars.has(name)));
    if (!superseded) kept.push(cur.code);
  }
  return (kept.length ? kept : [pool[pool.length - 1].code]).join('\n\n');
}

export function extractCode(text, langs = ['js', 'javascript']) {
  const cleaned = stripThinkingTags(text);
  const accept = new Set((langs || []).map((l) => String(l).toLowerCase()));
  if (accept.has('js') || accept.has('javascript')) {
    for (const alias of ['mjs', 'jsx', 'ts', 'ecmascript']) accept.add(alias);
  }
  const re = /```([a-zA-Z0-9_-]*)\s*([\s\S]*?)```/g;
  const blocks = [];
  let m;
  let lastMatchEnd = 0;
  while ((m = re.exec(cleaned))) {
    lastMatchEnd = m.index + m[0].length;
    const lang = m[1].toLowerCase();
    if (!accept.size || accept.has(lang) || lang === '') {
      const body = m[2].trim();
      if (body) blocks.push(body);
    }
  }
  const tail = cleaned.slice(lastMatchEnd);
  const open = /```([a-zA-Z0-9_-]*)\s*([\s\S]*)$/.exec(tail);
  if (open) {
    const lang = open[1].toLowerCase();
    if (!accept.size || accept.has(lang) || lang === '') {
      const body = open[2].trim();
      if (body) blocks.push(body);
    }
  }
  if (!blocks.length) return (open ? open[2] : cleaned).trim();
  if (blocks.length === 1) return blocks[0];
  return mergeExtractedCodeBlocks(blocks);
}
