import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadConfig, resolveOpenAIBaseUrl } from './config.mjs';
import { clearVieNeuVoiceCache } from './vieneu-voices.mjs';

export const PROVIDER_PRESETS = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresKey: true,
    models: ['google/gemini-2.5-flash', 'deepseek/deepseek-chat-v3-0324', 'anthropic/claude-sonnet-4'],
    keyPlaceholder: 'sk-or-v1-...',
    docsUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    requiresKey: true,
    models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini'],
    keyPlaceholder: 'sk-proj-...',
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    requiresKey: true,
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    keyPlaceholder: 'AIza...',
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    requiresKey: true,
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyPlaceholder: 'sk-...',
    docsUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    requiresKey: false,
    models: ['qwen2.5-coder:14b', 'qwen2.5:14b', 'llama3.3'],
    keyPlaceholder: 'Không bắt buộc cho local',
    docsUrl: 'https://ollama.com',
  },
  {
    id: 'custom',
    label: 'Custom / 9Router',
    baseUrl: 'http://127.0.0.1:20128/v1',
    requiresKey: false,
    models: [],
    keyPlaceholder: 'sk-...',
    docsUrl: '',
  },
];

function cleanSingleLine(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

function validateHttpUrl(value, fieldLabel) {
  const clean = cleanSingleLine(value);
  if (!clean) return '';
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    const err = new Error(`${fieldLabel} không đúng định dạng URL (cần bắt đầu bằng http:// hoặc https://).`);
    err.status = 400;
    throw err;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    const err = new Error(`${fieldLabel} chỉ chấp nhận giao thức http:// hoặc https://.`);
    err.status = 400;
    throw err;
  }
  return clean.replace(/\/+$/, '');
}

export function maskSecret(secret) {
  const s = String(secret || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function isLoopbackUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isByokConfigured(cfg) {
  const url = String(cfg?.router?.url || '').trim();
  const key = String(cfg?.router?.key || '').trim();
  if (!url) return false;
  if (key) return true;
  // Local servers such as Ollama/vLLM may run without an API key when explicitly pointed at a model
  return isLoopbackUrl(url) && Boolean(String(cfg?.router?.model || '').trim());
}

export function resolveEnvFilePath(cfg) {
  if (cfg?.envFile) return path.resolve(cfg.envFile);
  if (process.env.MOTION_ENV) return path.resolve(process.env.MOTION_ENV);
  return path.join(cfg?.root || ROOT, '.env');
}

function serializeEnvValue(val) {
  const s = cleanSingleLine(val);
  if (!s) return '';
  if (/[\s#"'=`$]/.test(s)) {
    return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return s;
}

export function writeEnvUpdates(envPath, updates) {
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const lines = existing ? existing.split(/\r?\n/) : [];
  const remaining = new Map(Object.entries(updates));
  const nextLines = lines.map((line) => {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (!m) return line;
    const key = m[1];
    if (!remaining.has(key)) return line;
    const val = remaining.get(key);
    remaining.delete(key);
    return `${key}=${serializeEnvValue(val)}`;
  });

  if (remaining.size > 0) {
    if (nextLines.length && nextLines[nextLines.length - 1].trim() !== '') {
      nextLines.push('');
    }
    for (const [key, val] of remaining.entries()) {
      nextLines.push(`${key}=${serializeEnvValue(val)}`);
    }
  }

  fs.mkdirSync(path.dirname(envPath), { recursive: true });
  const content = nextLines.join(eol).replace(/\r?\n$/, '') + eol;
  fs.writeFileSync(envPath, content, 'utf8');
}

export function getPublicSettings(cfg) {
  const eleven = cfg?.ttsProviders?.elevenlabs || null;
  const vieneu = cfg?.ttsProviders?.vieneu || null;
  const routerUrl = String(cfg?.router?.url || '').trim();
  const displayBaseUrl = routerUrl ? resolveOpenAIBaseUrl(routerUrl) : '';
  return {
    configured: isByokConfigured(cfg),
    envFile: path.basename(resolveEnvFilePath(cfg)),
    llmBaseUrl: displayBaseUrl,
    hasLlmApiKey: Boolean(cfg?.router?.key),
    llmApiKeyMasked: maskSecret(cfg?.router?.key),
    llmModel: String(cfg?.router?.model || ''),
    llmChatModel: String(cfg?.router?.chatModel || ''),
    llmCodeModel: String(cfg?.router?.codeModel || ''),
    llmCriticModel: String(cfg?.router?.criticModel || ''),
    hasElevenLabsKey: Boolean(eleven?.key),
    elevenLabsKeyMasked: maskSecret(eleven?.key),
    elevenLabsModel: String(eleven?.model || 'eleven_v4'),
    vieneuUrl: String(vieneu?.url || ''),
    hasVieneuKey: Boolean(vieneu?.key),
    vieneuKeyMasked: maskSecret(vieneu?.key),
    hasDeepgramKey: Boolean(cfg?.deepgram?.key),
    deepgramKeyMasked: maskSecret(cfg?.deepgram?.key),
    hasExaKey: Boolean(cfg?.research?.exaKey),
    exaKeyMasked: maskSecret(cfg?.research?.exaKey),
    exaEnabled: Boolean(cfg?.research?.exaEnabled),
    presets: PROVIDER_PRESETS,
  };
}

export function applyByokSettings(cfg, body = {}) {
  const envPath = resolveEnvFilePath(cfg);
  const envUpdates = {};
  const setEnv = (k, v) => {
    const clean = cleanSingleLine(v);
    envUpdates[k] = clean;
    if (clean) process.env[k] = clean;
    else delete process.env[k];
  };

  if (body.llmBaseUrl !== undefined) {
    const url = validateHttpUrl(body.llmBaseUrl, 'LLM Base URL');
    setEnv('LLM_BASE_URL', url);
  }
  if (body.clearLlmApiKey === true) {
    setEnv('LLM_API_KEY', '');
    setEnv('OPENAI_API_KEY', '');
    setEnv('NINEROUTER_KEY', '');
  } else if (typeof body.llmApiKey === 'string' && body.llmApiKey.trim()) {
    setEnv('LLM_API_KEY', body.llmApiKey.trim());
  }

  if (body.llmModel !== undefined) setEnv('LLM_MODEL', body.llmModel);
  if (body.llmChatModel !== undefined) setEnv('LLM_CHAT_MODEL', body.llmChatModel);
  if (body.llmCodeModel !== undefined) setEnv('LLM_CODE_MODEL', body.llmCodeModel);
  if (body.llmCriticModel !== undefined) setEnv('LLM_CRITIC_MODEL', body.llmCriticModel);

  if (body.clearElevenLabsKey === true) {
    setEnv('TTS_ELEVEN_KEY', '');
  } else if (typeof body.elevenLabsKey === 'string' && body.elevenLabsKey.trim()) {
    setEnv('TTS_ELEVEN_KEY', body.elevenLabsKey.trim());
  }
  if (body.elevenLabsModel !== undefined) {
    setEnv('TTS_ELEVEN_MODEL', cleanSingleLine(body.elevenLabsModel) || 'eleven_v4');
  }

  if (body.vieneuUrl !== undefined) {
    const vUrl = validateHttpUrl(body.vieneuUrl, 'VieNeu-TTS URL');
    setEnv('TTS_VIENEU_URL', vUrl);
  }
  if (body.clearVieneuKey === true) {
    setEnv('TTS_VIENEU_KEY', '');
  } else if (typeof body.vieneuKey === 'string' && body.vieneuKey.trim()) {
    setEnv('TTS_VIENEU_KEY', body.vieneuKey.trim());
  }

  if (body.clearDeepgramKey === true) {
    setEnv('DEEPGRAM_KEY', '');
  } else if (typeof body.deepgramKey === 'string' && body.deepgramKey.trim()) {
    setEnv('DEEPGRAM_KEY', body.deepgramKey.trim());
  }

  if (body.clearExaKey === true) {
    setEnv('EXA_API_KEY', '');
    setEnv('RESEARCH_EXA_ENABLED', '0');
  } else if (typeof body.exaKey === 'string' && body.exaKey.trim()) {
    setEnv('EXA_API_KEY', body.exaKey.trim());
  }
  if (body.exaEnabled !== undefined) {
    setEnv('RESEARCH_EXA_ENABLED', body.exaEnabled ? '1' : '0');
  }

  writeEnvUpdates(envPath, envUpdates);

  // Hot-reload cfg in place while preserving runtime-specific overrides (projectsDir, host, port, etc.)
  const prevMotionEnv = process.env.MOTION_ENV;
  process.env.MOTION_ENV = envPath;
  let reloaded;
  try {
    reloaded = loadConfig({
      root: cfg.root,
      projectsDir: cfg.projectsDir,
      exportsDir: cfg.exportsDir,
      cacheDir: cfg.cacheDir,
      host: cfg.host,
      port: cfg.port,
      allowedHosts: cfg.allowedHosts,
    });
  } finally {
    if (prevMotionEnv === undefined) delete process.env.MOTION_ENV;
    else process.env.MOTION_ENV = prevMotionEnv;
  }

  cfg.envFile = envPath;
  cfg.router = reloaded.router;
  cfg.tts = reloaded.tts;
  cfg.ttsProviders = reloaded.ttsProviders;
  cfg.ttsProvider = reloaded.ttsProvider;
  cfg.deepgram = reloaded.deepgram;
  cfg.research = reloaded.research;
  clearVieNeuVoiceCache();

  return getPublicSettings(cfg);
}

export async function testLlmConnection(cfg, body = {}) {
  const rawBase = body.llmBaseUrl !== undefined && String(body.llmBaseUrl).trim()
    ? validateHttpUrl(body.llmBaseUrl, 'LLM Base URL')
    : String(cfg?.router?.url || '').trim();
  if (!rawBase) {
    return { ok: false, error: 'Chưa nhập LLM Base URL.' };
  }
  const apiKey = (typeof body.llmApiKey === 'string' && body.llmApiKey.trim())
    ? body.llmApiKey.trim()
    : (body.clearLlmApiKey ? '' : String(cfg?.router?.key || '').trim());
  const model = cleanSingleLine(body.llmModel !== undefined ? body.llmModel : (cfg?.router?.model || ''));
  const base = resolveOpenAIBaseUrl(rawBase);
  const reqHeaders = {
    'content-type': 'application/json',
    ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
  };

  const t0 = Date.now();
  try {
    const r = await fetch(`${base}/models`, {
      method: 'GET',
      headers: reqHeaders,
      signal: AbortSignal.timeout(12000),
    });
    const latencyMs = Date.now() - t0;
    const text = await r.text();
    if (r.ok) {
      let parsed = null;
      try { parsed = JSON.parse(text); } catch { /* ignore */ }
      const rawList = Array.isArray(parsed)
        ? parsed
        : (Array.isArray(parsed?.data) ? parsed.data : (Array.isArray(parsed?.models) ? parsed.models : []));
      const ids = rawList
        .map((m) => (typeof m === 'string' ? m : (m?.id || m?.name || m?.model)))
        .filter(Boolean);
      const modelFound = model ? ids.some((id) => id === model || id.endsWith('/' + model)) : null;
      return {
        ok: true,
        status: r.status,
        latencyMs,
        modelsCount: ids.length,
        modelFound,
        sampleModels: ids.slice(0, 8),
        message: ids.length
          ? `Kết nối thành công (${latencyMs}ms · ${ids.length} model khả dụng${model && modelFound === false ? ` · lưu ý: chưa thấy "${model}" trong danh sách /models` : ''}).`
          : `Kết nối thành công (${latencyMs}ms).`,
      };
    }

    if (r.status === 401 || r.status === 403) {
      return {
        ok: false,
        status: r.status,
        latencyMs,
        error: `API Key không hợp lệ hoặc không có quyền truy cập (HTTP ${r.status}).`,
      };
    }

    // Some OpenAI-compatible gateways do not expose GET /models; fallback to tiny chat ping when model is specified.
    if ((r.status === 404 || r.status === 405) && model) {
      const r2 = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
          stream: false,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const latency2 = Date.now() - t0;
      if (r2.ok) {
        return {
          ok: true,
          status: r2.status,
          latencyMs: latency2,
          modelsCount: 0,
          modelFound: true,
          message: `Kết nối thành công với model "${model}" (${latency2}ms).`,
        };
      }
      const txt2 = await r2.text().catch(() => '');
      return {
        ok: false,
        status: r2.status,
        latencyMs: latency2,
        error: `Gateway trả về HTTP ${r2.status}${txt2 ? `: ${txt2.slice(0, 160)}` : ''}`,
      };
    }

    return {
      ok: false,
      status: r.status,
      latencyMs,
      error: `Không kết nối được (HTTP ${r.status})${text ? `: ${text.slice(0, 160)}` : ''}`,
    };
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const msg = err?.name === 'TimeoutError'
      ? 'Hết thời gian chờ (12s) — kiểm tra lại Base URL hoặc kết nối mạng.'
      : (err?.cause?.message || err?.message || 'Lỗi kết nối mạng.');
    return { ok: false, latencyMs, error: msg };
  }
}
