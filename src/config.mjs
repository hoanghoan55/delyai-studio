import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseEnv(txt) {
  const out = {};
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[line.slice(0, i).trim()] = v;
  }
  return out;
}

/** Thứ tự ưu tiên: biến môi trường > file .env (hoặc MOTION_ENV) > mặc định. */
export function loadConfig(overrides = {}) {
  const file = process.env.MOTION_ENV || path.join(ROOT, '.env');
  const env = fs.existsSync(file) ? parseEnv(fs.readFileSync(file, 'utf8')) : {};
  for (const [k, v] of Object.entries(env)) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
  const g = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : env[k] !== undefined && env[k] !== '' ? env[k] : d);
  const bool = (k, fallback) => {
    const value = String(g(k, fallback ? 'true' : 'false')).trim().toLowerCase();
    if (['1', 'true'].includes(value)) return true;
    if (['0', 'false'].includes(value)) return false;
    throw new Error(`${k} phải là true/false hoặc 1/0`);
  };
  const contextMode = g('PIPELINE_CONTEXT_MODE', 'compact-v1');
  const reviewContextMode = g('PIPELINE_REVIEW_CONTEXT_MODE', 'scene-v1');
  if (!['legacy', 'compact-v1'].includes(contextMode)) throw new Error('PIPELINE_CONTEXT_MODE không hợp lệ');
  if (!['legacy', 'scene-v1'].includes(reviewContextMode)) throw new Error('PIPELINE_REVIEW_CONTEXT_MODE không hợp lệ');
  const strip = u => String(u).trim().replace(/\/+$/, '').replace(/\/v1$/, '');
  let design = { gender: 'female', age: 'young adult', pitch: 'moderate pitch' };
  try { if (g('TTS_VOICE_DESIGN')) design = JSON.parse(g('TTS_VOICE_DESIGN')); } catch { /* giữ mặc định */ }
  /* Giữ VieNeu là provider chính mặc định cho mọi gói; ElevenLabs (Pro+) được đăng ký thêm qua TTS_ELEVEN_*.
     Dùng TTS_VIENEU_* nếu có, hoặc tự ánh xạ từ TTS_URL/TTS_KEY (chẳng hạn URL Modal VieNeu-TTS). */
  const trimVal = v => String(v || '').trim();
  const isDeadLegacyTtsUrl = u => /delyai\.site/i.test(String(u || ''));
  const isLoopbackTtsUrl = u => /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0)(?::\d+)?(?:\/|$)/i.test(trimVal(u));
  const isDefaultLocalTtsUrl = u => /^https?:\/\/(?:127\.0\.0\.1|localhost):8123\/?$/i.test(trimVal(u));
  const explicitTtsUrlRaw = strip(g('TTS_URL', ''));
  const explicitTtsUrl = isDeadLegacyTtsUrl(explicitTtsUrlRaw) ? '' : explicitTtsUrlRaw;
  const explicitTtsKey = trimVal(g('TTS_KEY', ''));
  const explicitVoiceName = g('TTS_VOICE_NAME', '');
  const ttsProviders = {};
  const addProvider = (id, label, url, key, voiceId, voiceName, model, header) => { if (url) ttsProviders[id] = { id, label, url, key, voiceId, voiceName, model, header }; };
  const rawVieneuUrl = strip(g('TTS_VIENEU_URL', ''));
  const liveVieneuUrl = rawVieneuUrl && !isDeadLegacyTtsUrl(rawVieneuUrl) && !/elevenlabs\.io/i.test(rawVieneuUrl) ? rawVieneuUrl : '';
  const vieneuUrl = (liveVieneuUrl && !(isDefaultLocalTtsUrl(liveVieneuUrl) && explicitTtsUrl && !isLoopbackTtsUrl(explicitTtsUrl) && !/elevenlabs\.io/i.test(explicitTtsUrl)))
    ? liveVieneuUrl
    : (explicitTtsUrl && !/elevenlabs\.io/i.test(explicitTtsUrl) ? explicitTtsUrl : '');
  const vieneuKey = trimVal(g('TTS_VIENEU_KEY', '')) || explicitTtsKey;
  const useVieneuAsDefault = Boolean(
    vieneuUrl && (!explicitTtsUrl || (isLoopbackTtsUrl(explicitTtsUrl) && !isLoopbackTtsUrl(vieneuUrl)))
  );
  const defaultTtsUrl = useVieneuAsDefault ? vieneuUrl : (explicitTtsUrl || 'http://127.0.0.1:8123');
  const defaultTtsKey = useVieneuAsDefault ? (vieneuKey || explicitTtsKey) : (explicitTtsKey || trimVal(g('TTS_VIENEU_KEY', '')));
  const vieneuVoiceName = g('TTS_VIENEU_VOICE_NAME', '') || explicitVoiceName || 'Hải Đăng';
  if (vieneuUrl && !/elevenlabs\.io/i.test(vieneuUrl)) {
    addProvider(
      'vieneu',
      'VieNeu',
      vieneuUrl,
      vieneuKey,
      g('TTS_VIENEU_VOICE_ID', '') || g('TTS_VOICE_ID', ''),
      vieneuVoiceName,
      '',
      'bearer',
    );
  }
  const rawElevenUrl = strip(g('TTS_ELEVEN_URL', ''));
  const elevenKey = trimVal(g('TTS_ELEVEN_KEY', ''));
  const elevenUrl = rawElevenUrl || (elevenKey ? 'https://api.elevenlabs.io' : '');
  const elevenModel = trimVal(g('TTS_ELEVEN_MODEL', '')) || 'eleven_v4';
  if (elevenUrl && (elevenKey || isLoopbackTtsUrl(elevenUrl))) {
    addProvider(
      'elevenlabs',
      'ElevenLabs',
      elevenUrl,
      elevenKey,
      trimVal(g('TTS_ELEVEN_VOICE_ID', '')) || 'wTJvwlFAK7sKSnLggHpF',
      trimVal(g('TTS_ELEVEN_VOICE_NAME', '')) || 'Bin - Playful, Friendly & Expressive',
      elevenModel,
      'xi-api-key',
    );
  }
  const rawProvider = g('TTS_PROVIDER', '').trim().toLowerCase();
  const routerUrl = strip(
    g('LLM_BASE_URL', '')
    || g('OPENAI_BASE_URL', '')
    || g('NINEROUTER_URL', 'http://localhost:20128')
  );
  const routerKey = g('LLM_API_KEY', '')
    || g('OPENAI_API_KEY', '')
    || g('NINEROUTER_KEY', '');
  const routerFallbackKey = g('LLM_FALLBACK_API_KEY', '')
    || g('NINEROUTER_FALLBACK_KEY', '');
  return {
    root: ROOT,
    envFile: fs.existsSync(file) ? file : null,
    router: {
      url: routerUrl,
      key: routerKey,
      // Optional second credential; used once only after an explicit quota/credit error.
      fallbackKey: routerFallbackKey,
      model: g('LLM_MODEL', ''),
      chatModel: g('LLM_CHAT_MODEL', ''),
      codeModel: g('LLM_CODE_MODEL', ''),
      narrativeModel: g('LLM_NARRATIVE_MODEL', ''),
      storyboardModel: g('LLM_STORYBOARD_MODEL', ''),
      audioModel: g('LLM_AUDIO_MODEL', ''),
      /* Vision-capable model for visual critic pass. Leave empty to reuse LLM_MODEL. */
      criticModel: g('LLM_CRITIC_MODEL', ''),
      repairModel: g('LLM_REPAIR_MODEL', ''),
      criticReasoningEffort: g('LLM_CRITIC_REASONING_EFFORT', 'low'),
      storyboardReasoningEffort: g('LLM_STORYBOARD_REASONING_EFFORT', 'low'),
      codeReasoningEffort: g('LLM_CODE_REASONING_EFFORT', 'low'),
      repairReasoningEffort: g('LLM_REPAIR_REASONING_EFFORT', 'low'),
      codeChunkChars: +g('CODE_CHUNK_CHARS', 0),   // 0 = default 24000 chars per codegen batch in codegen.mjs
      maxTokens: +g('LLM_MAX_TOKENS', 64000),
      temperature: +g('LLM_TEMPERATURE', 0.7),
      idleTimeoutMs: +g('LLM_IDLE_TIMEOUT_MS', 150000),
      /* Hard total timeout per LLM call (ms). Guards against stalled streaming connections. */
      callTimeoutMs: +g('LLM_CALL_TIMEOUT_MS', 300000),
      /* Token cap for self-repair / edit loops. 0 = default REPAIR_TOKEN_BUDGET in agent.mjs. */
      repairTokenBudget: +g('MAX_REPAIR_TOKENS', !/selftest/i.test(process.argv[1] || '') ? 999999999 : 0),
    },
    tts: {
      url: defaultTtsUrl,
      key: defaultTtsKey,
      voiceId: g('TTS_VOICE_ID', '') || g('TTS_VIENEU_VOICE_ID', ''),
      voiceName: explicitVoiceName || g('TTS_VIENEU_VOICE_NAME', '') || 'Hải Đăng',
      language: g('TTS_LANGUAGE', 'vi'),
      speed: +g('TTS_SPEED', 1.0),
      concurrency: Math.min(4, Math.max(1, +g('TTS_CONCURRENCY', 2) || 2)),
      design,
    },
    ttsProviders,
    ttsProvider: rawProvider === 'vieneu' && ttsProviders.vieneu ? 'vieneu' : '',
    mix: { music: g('MUSIC_GAIN', ''), vo: g('VO_GAIN', ''), duck: g('DUCK', '') }, // để trống = dùng mặc định của runtime
    /* Nhận dạng lại giọng đọc để lấy đồng hồ từng vần (src/deepgram.mjs). Thiếu key = bỏ qua,
       timeline vẫn có đồng hồ nội suy nên pipeline chạy nguyên như cũ. */
    deepgram: {
      key: g('DEEPGRAM_KEY', ''),
      url: g('DEEPGRAM_URL', 'https://api.deepgram.com'),
      model: g('DEEPGRAM_MODEL', 'nova-2'),
      language: g('DEEPGRAM_LANGUAGE', g('TTS_LANGUAGE', 'vi')),
    },
    research: {
      githubToken: g('GITHUB_TOKEN', ''),
      braveKey: g('BRAVE_SEARCH_API_KEY', ''),
      // A key alone never starts a billed search; the user opts in explicitly.
      braveEnabled: g('RESEARCH_BRAVE_ENABLED', '0') === '1',
      captureEnabled: g('RESEARCH_CAPTURE_ENABLED', '1') !== '0',
      githubBase: g('GITHUB_API_BASE', 'https://api.github.com'),
      braveBase: g('BRAVE_API_BASE', 'https://api.search.brave.com/res/v1/web/search'),
      exaKey: g('EXA_API_KEY', ''),
      // A key alone never starts a billed search; the user opts in explicitly. Selftests never spend
      // search credits or touch the network through the developer's .env: they pass Exa options explicitly.
      exaEnabled: !/selftest/i.test(process.argv[1] || '') && g('RESEARCH_EXA_ENABLED', '0') === '1',
      exaBase: g('EXA_API_BASE', 'https://api.exa.ai/search'),
      exaResults: Math.min(10, Math.max(1, +g('EXA_NUM_RESULTS', 4) || 4)),
      // One extra model call that picks archetype/motif/hook/arc before the script; CREATIVE_BRIEF=0 turns it off.
      creativeBrief: g('CREATIVE_BRIEF', '1') !== '0',
      // Autonomous briefing & story dashboard: agent infers missing pieces and pauses at story dashboard for approval.
      autonomousBrief: g('AUTONOMOUS_BRIEF', '1') !== '0',
    },
    mode: g('MOTION_MODE', 'agent') === 'pipeline' ? 'pipeline' : 'agent',
    userEditTokenBudget: Math.max(0, +g('USER_EDIT_TOKEN_BUDGET', !/selftest/i.test(process.argv[1] || '') ? 999999999 : 150000)),
    userEditReasoningEffort: g('USER_EDIT_REASONING_EFFORT', ''),
    sceneEditScopedEnabled: g('SCENE_EDIT_SCOPED_ENABLED', '1') !== '0',
    studioEditorUI: g('STUDIO_EDITOR_UI', '1') === '1',
    studioManualEdit: g('STUDIO_MANUAL_EDIT', '0') === '1',
    sceneEditVisionReview: g('SCENE_EDIT_VISION_REVIEW', '0') === '1',
    pipelineParallelStoryboard: g('PIPELINE_PARALLEL_STORYBOARD', '1') !== '0',
    pipelineStoryboardBatchScenes: Math.max(2, Math.min(8, +g('PIPELINE_STORYBOARD_BATCH_SCENES', 4) || 4)),
    pipelineParallelCodegen: g('PIPELINE_PARALLEL_CODEGEN', '1') !== '0',
    pipelineParallelScenes: +g('PIPELINE_PARALLEL_SCENES', 2),
    pipelineParallelCodegenConcurrency: Math.min(10, Math.max(1, +g('PIPELINE_PARALLEL_CODEGEN_CONCURRENCY', 8) || 8)),
    pipelineParallelRepairConcurrency: Math.min(6, Math.max(1, +g('PIPELINE_PARALLEL_REPAIR_CONCURRENCY', 5) || 5)),
    pipelineBackgroundReview: g('PIPELINE_BACKGROUND_REVIEW', !/selftest/i.test(process.argv[1] || '') ? '1' : '0') !== '0',
    liveCodePreviewIntervalMs: (() => {
      const raw = g('LIVE_CODE_PREVIEW_MS', '3000');
      const n = Number(raw);
      if (!Number.isFinite(n)) return 3000;
      if (n <= 0) return 0;
      return Math.min(15000, Math.max(500, Math.round(n)));
    })(),
    pipelineOptimization: {
      contextMode,
      scopedRepair: bool('PIPELINE_SCOPED_REPAIR', true),
      reviewContextMode,
      speechReuse: bool('PIPELINE_SPEECH_REUSE', false),
      sceneManifestV1: bool('PIPELINE_SCENE_MANIFEST_V1', false),
    },
    qa: { preset: g('QA_PRESET', 'web'), python: g('PYTHON_PATH', 'python') }, // preset rỗng = tắt QA sau render
    chromePath: g('CHROME_PATH', ''),
    ffmpeg: g('FFMPEG_PATH', 'ffmpeg'),
    ffmpegThreads: +g('FFMPEG_THREADS', 4),
    projectsDir: path.resolve(ROOT, g('PROJECTS_DIR', 'projects')),
    exportsDir: g('EXPORTS_DIR', '') ? path.resolve(ROOT, g('EXPORTS_DIR', '')) : path.join(os.homedir(), 'Videos', 'Delyai Studio'),
    cacheDir: path.resolve(ROOT, g('CACHE_DIR', '.cache')), // wav TTS + đồng hồ vần STT, khoá theo nội dung
    host: g('HOST', '127.0.0.1'),
    port: +g('PORT', 3210),
    allowedHosts: String(g('ALLOWED_HOSTS', '')).split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
    ...overrides,
  };
}

export function resolveOpenAIBaseUrl(rawUrl) {
  const clean = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (/\/v\d+(?:alpha|beta)?(?:\/openai)?$/i.test(clean)) return clean;
  return `${clean}/v1`;
}

export function requireKeys(cfg, what = ['router', 'tts']) {
  const miss = [];
  if (what.includes('router') && !cfg.router.url) miss.push('LLM_BASE_URL (or NINEROUTER_URL)');
  if (what.includes('tts') && !cfg.tts.url) miss.push('TTS_URL');
  if (miss.length) throw new Error('Thiếu cấu hình trong .env: ' + miss.join(', '));
}
