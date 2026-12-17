/* Client TTS Studio (ElevenLabs-compatible & VieNeu-TTS adapters)
   Xác thực: header x-api-key. Giọng: GET /v1/voices; đọc: POST /v1/text-to-speech/{voice_id}; tạo giọng mới: POST /v1/voice-design (save_as).
   Ba provider đi sau cùng một khung nhưng lệch ba chỗ (tên header, output_format, tập field voice_settings) —
   xem BẢNG ở providerOf/synthRequest, đó là nơi duy nhất khai sự lệch đó. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { parseWav, encodeWav, processVoice } from './wav.mjs';
import { canReuseSpeech, readSpeechManifest, speechReuseKey, speechWavHash, writeSpeechManifest } from './speech-reuse.mjs';
import { elevenDirectedText } from './emphasis.mjs';

export class TTSError extends Error { constructor(m, status) { super(m); this.status = status; } }
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* BẢNG PROVIDER — OmniVoice / VieNeu (adapter tự dựng, cũng nói kiểu ElevenLabs) / ElevenLabs thật lệch
   nhau đúng ba chỗ: TÊN HEADER, output_format, và tập field voice_settings. Hai tín hiệu cùng quyết định
   "đường dây", cái nào cũng được:
     · cfg.tts.header — hàng registry từ .env (cb5a218): 'xi-api-key' nghĩa là ElevenLabs; 'bearer' KHÔNG
       phải tên header thật, chỉ là nhãn "không phải ElevenLabs" (giữ nguyên vì check của loop UI khoá
       shape của ttsProviders);
     · host của TTS_URL — đường không có registry, chỉ đặt TTS_URL=https://api.elevenlabs.io.
   Lý do phải có bảng (đo trên code của chính loop UI trước khi hợp): ElevenLabs đòi `xi-api-key` chứ không
   nhận `x-api-key`; KHÔNG có output_format 'wav' (chỉ mp3 và pcm — pcm là raw không header nên parseWav
   chịu, đi đường mp3 để ffmpegToWav sẵn có ở dưới xử lý); không nhận field `language`; và voice_settings
   là model nghiêm khắc — gửi thừa `speed`/`style` là 422. Trung thực: phần header/model đã đo bằng server
   giả trong selftest, còn wav-vs-mp3 và field language là suy từ hợp đồng API của họ, CHƯA đo với key thật. */
export const providerOf = url => (String(url || '').toLowerCase().includes('elevenlabs.io') ? 'elevenlabs' : 'studio');
export const wireOf = cfg => (cfg.tts.header === 'xi-api-key' || providerOf(cfg.tts.url) === 'elevenlabs' ? 'elevenlabs' : 'studio');
const HDR = { elevenlabs: 'xi-api-key', studio: 'x-api-key' };
const FMT = { elevenlabs: 'mp3_44100_128', studio: 'wav' };
export const authHeaders = cfg => {
  const key = String(cfg?.tts?.key || '').trim();
  return key ? { [HDR[wireOf(cfg)]]: key } : {};
};

const EL_VOICE_SETTINGS = Object.freeze({ stability: .55, similarity_boost: .88, clone_strength: .9 });

/** Thân request + đường đọc cho MỘT câu, tách ra để selftest khoá bảng provider mà không gọi mạng. */
export function synthRequest(cfg, voiceId, say, opts = {}) {
  const p = wireOf(cfg);
  const modelId = String(cfg?.tts?.model || '').trim();
  const minimal = Boolean(opts?.minimal);
  const useCloneStrength = p === 'elevenlabs' && !minimal && /^eleven_v4/i.test(modelId);
  const body = {
    text: say,
    output_format: FMT[p],
    voice_settings: p === 'elevenlabs'
      ? {
          stability: minimal ? .65 : EL_VOICE_SETTINGS.stability,
          similarity_boost: minimal ? .8 : EL_VOICE_SETTINGS.similarity_boost,
          ...(useCloneStrength ? { clone_strength: EL_VOICE_SETTINGS.clone_strength } : {}),
        }
      : { stability: .5, similarity_boost: .75, style: 0, speed: cfg.tts.speed },
  };
  if (p !== 'elevenlabs') { body.language = cfg.tts.language; body.normalize_text = false; }
  if (modelId) body.model_id = modelId;   // ElevenLabs chọn model qua field này
  if (p === 'elevenlabs' && cfg?.tts?.language && /^eleven_(?:v4|v3|flash_v2_5|turbo_v2_5)/i.test(modelId)) {
    body.language_code = String(cfg.tts.language).trim().toLowerCase().slice(0, 2);
  }
  if (p === 'elevenlabs' && !minimal) {
    const prevIds = Array.isArray(opts?.previousRequestIds)
      ? opts.previousRequestIds.map(id => String(id || '').trim()).filter(Boolean).slice(-3)
      : [];
    if (prevIds.length) body.previous_request_ids = prevIds;
    else if (opts?.previousText) body.previous_text = String(opts.previousText);
    if (opts?.nextText) body.next_text = String(opts.nextText);
    if (Number.isInteger(opts?.seed) && opts.seed > 0) body.seed = opts.seed;
  }
  const pathUrl = `/v1/text-to-speech/${encodeURIComponent(voiceId)}${p === 'elevenlabs' ? `?output_format=${FMT[p]}` : ''}`;
  return { path: pathUrl, body };
}

function explain(status, body) {
  /* body lỗi của CDN là cả một trang HTML — đưa nguyên văn vào thread hội thoại thì không đọc được gì */
  const raw = String(body || '').trim();
  const b = /^</.test(raw) ? '(máy chủ trả về trang lỗi HTML — dịch vụ đang gián đoạn)' : raw.replace(/\s+/g, ' ').slice(0, 250);
  if (status === 401 || status === 403) return `TTS từ chối khoá API (${status}) — kiểm tra TTS_KEY. ${b}`;
  if (status === 402) return `TTS yêu cầu nâng cấp gói hoặc hết hạn mức credit (402): ${b}`;
  if (status === 404) return `TTS không tìm thấy giọng (404) — chạy "motion-agent voices" để xem danh sách. ${b}`;
  if (status === 422) return `TTS từ chối tham số (422): ${b}`;
  return `TTS lỗi HTTP ${status}: ${b}`;
}

async function req(cfg, method, p, { json, timeout = 120000, retries = 3, as = 'response' } = {}) {
  let last;
  for (let a = 0; a <= retries; a++) {
    try {
      const r = await fetch(cfg.tts.url + p, {
        method,
        headers: {
          ...authHeaders(cfg),
          ...(wireOf(cfg) === 'elevenlabs' && (as === 'buffer' || as === 'buffer-meta') ? { accept: 'audio/mpeg' } : {}),
          ...(json ? { 'content-type': 'application/json' } : {}),
        },
        body: json ? JSON.stringify(json) : undefined,
        signal: AbortSignal.timeout(timeout),
      });
      if (!r.ok) { const t = await r.text().catch(() => ''); const e = new TTSError(explain(r.status, t), r.status); if ([500, 502, 503, 504].includes(r.status) && a < retries) { last = e; await sleep(1500 * 2 ** a); continue; } throw e; }
      if (as === 'buffer') return Buffer.from(await r.arrayBuffer());
      if (as === 'buffer-meta') return { buffer: Buffer.from(await r.arrayBuffer()), requestId: r.headers?.get?.('request-id') || null };
      if (as === 'json') return await r.json();
      return r;
    } catch (e) {
      if (e instanceof TTSError) throw e; last = new TTSError(`Không kết nối được TTS (${cfg.tts.url}): ${e.cause?.message || e.message}`);
      if (a < retries) await sleep(1500 * 2 ** a);
    }
  }
  throw last;
}

export async function health(cfg, { timeout = 45000 } = {}) {
  try {
    let r = await fetch(cfg.tts.url + '/health', { headers: authHeaders(cfg), signal: AbortSignal.timeout(timeout) });
    if ([502, 503, 504].includes(r.status)) {
      await sleep(2000);
      r = await fetch(cfg.tts.url + '/health', { headers: authHeaders(cfg), signal: AbortSignal.timeout(timeout) });
    }
    return r.ok ? r.json().catch(() => ({ ok: true })) : null;
  } catch {
    return null;
  }
}

export async function listVoices(cfg) {
  const j = await req(cfg, 'GET', '/v1/voices', { as: 'json' });
  const raw = Array.isArray(j) ? j : Array.isArray(j?.voices) ? j.voices : Array.isArray(j?.data) ? j.data : [];
  return raw.map(v => ({ ...v, voice_id: v.voice_id || v.id, name: v.name || v.id }));
}

/** Chọn giọng: TTS_VOICE_ID → giọng tên TTS_VOICE_NAME → giọng đầu tiên → tạo mới bằng voice-design (lưu lại để mọi câu cùng một giọng). */
export async function ensureVoice(cfg, log = () => {}) {
  if (cfg.tts.voiceId) return cfg.tts.voiceId;
  const rawVoices = await listVoices(cfg).catch(e => { if (e.status === 404) return []; throw e; });
  const voices = Array.isArray(rawVoices) ? rawVoices : [];
  const hit = voices.find(v => (v.voice_id && v.voice_id === cfg.tts.voiceName) || (v.name && v.name === cfg.tts.voiceName) || (v.id && v.id === cfg.tts.voiceName)) || voices[0];
  if (hit) {
    /* Rơi vào voices[0] là lỗi IM LẶNG: đo thật với .env có TTS_VIENEU_VOICE_NAME="Hoàng Hoan" (không có
       trong 25 preset) — ensureVoice trả "Adam bựa", video sản phẩm đọc bằng giọng nhại mà không ai báo.
       Tên có thật cách nhau một dấu cách, nên phải in danh sách ra, không chỉ nói "không thấy". */
    if (cfg.tts.voiceName && hit.voice_id !== cfg.tts.voiceName && hit.name !== cfg.tts.voiceName)
      log(`⚠ "${cfg.tts.voiceName}" KHÔNG có trong thư viện — đang dùng "${hit.name || hit.voice_id || hit.id}". Có thật: ${voices.slice(0, 8).map(v => v.name || v.voice_id || v.id).join(', ')}${voices.length > 8 ? `… (${voices.length})` : ''}`);
    else log(`Giọng đọc: ${hit.name || hit.voice_id || hit.id}`);
    return hit.voice_id || hit.id;
  }
  /* voice-design là của TTS Studio (OmniVoice/VieNeu alias) — ElevenLabs không có endpoint này, để nó chạy
     tiếp thì người dùng nhận 404 mù; nói thẳng chỗ phải sửa là .env. */
  if (wireOf(cfg) === 'elevenlabs') throw new TTSError('Không tìm thấy giọng nào trên ElevenLabs — đặt TTS_VOICE_ID (lấy từ GET /v1/voices) vì harness không tạo giọng ở provider này.', 404);
  log(`Thư viện giọng trống — tạo giọng mới "${cfg.tts.voiceName}" bằng voice-design…`);
  const body = { text: 'Xin chào, đây là giọng đọc của tôi.', language: cfg.tts.language, output_format: 'mp3', save_as: cfg.tts.voiceName, whisper: false, ...cfg.tts.design };
  const j = await (await req(cfg, 'POST', '/v1/voice-design', { json: body, timeout: 180000 })).json().catch(() => ({}));
  return j.voice_id || j.id || j.voice?.voice_id || cfg.tts.voiceName;
}

/** Bỏ ký tự markdown/emoji mà TTS đọc sai. */
export function cleanForSpeech(s) {
  return String(s).replace(/[*_`#>~|]/g, '').replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim();
}

function ffmpegToWav(cfg, buf) {
  return new Promise((resolve, reject) => {
    const p = spawn(cfg.ffmpeg || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-f', 'wav', '-ac', '1', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const out = []; let err = ''; p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => { err += d; }); p.stdin.on('error', () => {});
    p.on('error', e => reject(new TTSError(e.code === 'ENOENT' ? 'Cần ffmpeg để đọc audio TTS không phải WAV' : e.message)));
    p.on('close', c => (c === 0 ? resolve(Buffer.concat(out)) : reject(new TTSError('ffmpeg không đọc được audio TTS: ' + err.trim().slice(-200)))));
    p.stdin.end(buf);
  });
}

/** Bù thời lượng bằng TỐC ĐỘ ĐỌC, làm bằng ffmpeg `atempo` trên WAV đã xử lý — KHÔNG phải trường
    `speed` của server TTS. Số đo 18/10 trên chính máy này (voice Hải Đăng, câu 9,28s):
    speed 1 → 9.28s · 1.1 → 10.00s · 1.2 → 9.36s · 0.9 → 9.04s ⇒ server nhận field nhưng **không đổi
    độ dài theo tốc độ** (không đơn điệu, chỉ là dao động sinh mẫu). Trong khi atempo=1.06 → 8.76s,
    hệ số đo lại 1.059 ⇒ đây mới là cái vặn được giây. atempo giữ nguyên cao độ (WSOLA), chạy trên
    WAV đã có nên KHÔNG gọi lại TTS và không phá cache. */
export const TEMPO_LIMIT = .18;
export const SHORTS_BASE_PACE = 1.12;
/* ElevenLabs tiếng Việt đọc CHẬM so với nhịp video: đo 06/12 (eleven_v4_turbo, giọng Bin) chỉ ~4.1 âm
   tiết/giây, và `voice_settings.speed` 1.1/1.2 KHÔNG đổi độ dài trên v4 (byte-for-byte cùng thời lượng).
   Nên nhịp mặc định làm bằng atempo (WSOLA, giữ cao độ) như VieNeu: 1.12× thường, 1.18× Shorts. */
export const ELEVEN_BASE_PACE = 1.12;
export const ELEVEN_SHORTS_PACE = 1.18;
export const ELEVEN_EN_BASE_PACE = 1.0;
export const ELEVEN_EN_SHORTS_PACE = 1.08;
export function tempoOf(cfg) {
  const t = +cfg?.tts?.tempo;
  if (!(t > 0) || t === 1) return 1;
  return Math.min(1 + TEMPO_LIMIT, Math.max(1 - TEMPO_LIMIT, +t.toFixed(3)));
}
export function effectivePaceOf(cfg, { shortsPacing = false, userSpeed = 0 } = {}) {
  const isEleven = wireOf(cfg) === 'elevenlabs';
  const isEn = /^en\b/i.test(String(cfg?.tts?.language || '').trim());
  const rawDrift = tempoOf(cfg);
  const driftFactor = isEleven ? Math.min(1.08, Math.max(0.94, rawDrift)) : rawDrift;
  const explicitPace = Number(userSpeed || cfg?.tts?.pace || 0);
  if (isEleven) {
    const defBase = isEn
      ? (shortsPacing ? ELEVEN_EN_SHORTS_PACE : ELEVEN_EN_BASE_PACE)
      : (shortsPacing ? ELEVEN_SHORTS_PACE : ELEVEN_BASE_PACE);
    const basePace = explicitPace > 0
      ? Math.min(1.3, Math.max(0.9, +explicitPace.toFixed(3)))
      : defBase;
    return Math.min(1.32, Math.max(0.9, +(basePace * driftFactor).toFixed(3)));
  }
  const basePace = explicitPace > 0
    ? Math.min(1.35, Math.max(0.85, +explicitPace.toFixed(3)))
    : (shortsPacing ? SHORTS_BASE_PACE : 1);
  return Math.min(1.32, Math.max(0.88, +(basePace * driftFactor).toFixed(3)));
}

function ffmpegTempo(cfg, buf, tempo) {
  return new Promise((resolve, reject) => {
    const p = spawn(cfg.ffmpeg || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-filter:a', `atempo=${tempo}`, '-f', 'wav', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const out = []; let err = ''; p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => { err += d; });
    p.stdin.on('error', () => {});
    p.on('error', e => reject(new TTSError(e.code === 'ENOENT' ? 'Cần ffmpeg để chỉnh tốc độ đọc' : e.message)));
    p.on('close', c => (c === 0 ? resolve(Buffer.concat(out)) : reject(new TTSError(`ffmpeg atempo=${tempo} thất bại: ` + err.trim().slice(-200)))));
    p.stdin.end(buf);
  });
}

/** Đọc một câu → WAV thô (có cache theo nội dung + giọng + tốc độ + ngữ cảnh nối câu cho ElevenLabs). */
export function ttsCacheKey(cfg, voiceId, text, opts = {}) {
  const say = cleanForSpeech(text);
  if (wireOf(cfg) === 'elevenlabs') {
    return crypto.createHash('sha1').update([
      'utterance-v3', cfg.tts.url, voiceId, cfg.tts.model || '', cfg.tts.language || '',
      EL_VOICE_SETTINGS.stability, EL_VOICE_SETTINGS.similarity_boost, EL_VOICE_SETTINGS.clone_strength,
      opts.seed || '', opts.previousText || '', opts.nextText || '', say,
    ].join('\u0001')).digest('hex').slice(0, 20);
  }
  return crypto.createHash('sha1').update(['utterance-v2', cfg.tts.url, voiceId, cfg.tts.model || '', cfg.tts.language, cfg.tts.speed, say].join('\u0001')).digest('hex').slice(0, 20);
}
export async function synthesize(cfg, voiceId, text, { cacheDir, previousRequestIds, previousText, nextText, seed } = {}) {
  const say = cleanForSpeech(text); if (!say) throw new TTSError('Câu thoại rỗng');
  const stitchOpts = { previousRequestIds, previousText, nextText, seed };
  const key = ttsCacheKey(cfg, voiceId, say, stitchOpts);
  const cf = cacheDir ? path.join(cacheDir, key + '.wav') : null;
  if (cf && fs.existsSync(cf)) return { wav: fs.readFileSync(cf), cached: true, requestId: null };
  const rq = synthRequest(cfg, voiceId, say, stitchOpts);
  let buf, requestId = null;
  try {
    ({ buffer: buf, requestId } = await req(cfg, 'POST', rq.path, { json: rq.body, timeout: 180000, as: 'buffer-meta' }));
  } catch (e) {
    const hadOptional = wireOf(cfg) === 'elevenlabs' && (
      rq.body.voice_settings?.clone_strength !== undefined
      || rq.body.previous_request_ids !== undefined
      || rq.body.previous_text !== undefined
      || rq.body.next_text !== undefined
      || rq.body.seed !== undefined
    );
    if (e.status === 422 && hadOptional) {
      const minRq = synthRequest(cfg, voiceId, say, { minimal: true });
      ({ buffer: buf, requestId } = await req(cfg, 'POST', minRq.path, { json: minRq.body, timeout: 180000, as: 'buffer-meta' }));
    } else if (e.status === 404 && rq.path.startsWith('/v1/text-to-speech/')) {
      // Fallback cho endpoint /v1/audio/speech chuẩn OpenAI (VieNeu local, Kokoro, v.v.)
      const openAiBody = {
        model: cfg.tts.model || 'tts-1',
        input: say,
        voice: voiceId,
        response_format: 'wav',
        speed: cfg.tts.speed || 1.0,
      };
      buf = await req(cfg, 'POST', '/v1/audio/speech', { json: openAiBody, timeout: 180000, as: 'buffer' });
    } else {
      throw e;
    }
  }
  if (!parseWav(buf)) buf = await ffmpegToWav(cfg, buf); // server trả mp3/ogg dù yêu cầu wav
  if (cf) { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(cf, buf); }
  return { wav: buf, cached: false, requestId };
}

/**
 * Đọc toàn bộ câu thoại → cắt lặng + chuẩn hóa → ghi vo/vo-XX.wav. Trả về độ dài thật (giây) của từng câu.
 * Với ElevenLabs: chạy tuần tự theo thứ tự kịch bản + truyền previous_request_ids / next_text / seed để đồng nhất chất giọng & vùng miền.
 * @param lines [{say}]  @param outDir thư mục vo/ của project
 */
export async function synthesizeAll(cfg, voiceId, lines, outDir, { cacheDir, onProgress = () => {}, concurrency = cfg?.tts?.concurrency || 2, shortsPacing = false, userSpeed = 0 } = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  const isEleven = wireOf(cfg) === 'elevenlabs';
  const reuseEnabled = cfg.pipelineOptimization?.speechReuse === true;
  const manifestPath = path.join(outDir, '..', 'speech-reuse.json');
  const manifest = reuseEnabled ? readSpeechManifest(manifestPath) : null;
  const voiceIdentity = { endpoint: cfg.tts.url, voiceId, model: cfg.tts.model || '', language: cfg.tts.language || '', speed: cfg.tts.speed || 1 };
  const effectiveTempo = effectivePaceOf(cfg, { shortsPacing, userSpeed });
  const scriptSeed = isEleven && lines.length
    ? (crypto.createHash('sha1').update([voiceId, ...lines.map(l => cleanForSpeech(l.say))].join('\u0001')).digest().readUInt32BE(0) % 2147483646) + 1
    : undefined;
  const requestIds = [];
  const res = new Array(lines.length); let next = 0, done = 0, failure = null;
  async function worker() {
    try {
    for (;;) {
      if (failure) return;
      const i = next++; if (i >= lines.length) return;
      const file = `vo/vo-${String(i + 1).padStart(2, '0')}.wav`, dest = path.join(outDir, path.basename(file));
      const dramaticPause = Boolean(lines[i]?.dramaticPause);
      const baseVer = shortsPacing ? (dramaticPause ? 3 : 2) : 1;
      const processingVersion = isEleven ? baseVer + 100 : baseVer;
      const prevText = isEleven && i > 0 ? cleanForSpeech(lines[i - 1].say) : undefined;
      const nextText = isEleven && i + 1 < lines.length ? cleanForSpeech(lines[i + 1].say) : undefined;
      /* Nhấn nhá: chỉ chuỗi gửi ElevenLabs mang [tag] + TỪ IN HOA (khi nhấn mạnh); lời chuẩn (phụ đề/căn vần) giữ nguyên. */
      const speakText = isEleven && lines[i]?.emphasis ? elevenDirectedText(lines[i], cfg.tts.model, cfg.tts.language) : lines[i].say;
      const rawKey = ttsCacheKey(cfg, voiceId, speakText, isEleven ? { seed: scriptSeed, previousText: prevText, nextText } : {});
      const tempo = effectiveTempo;
      const reuseKey = reuseEnabled ? speechReuseKey({ rawKey, text: speakText, voiceIdentity, tempo, processingVersion }) : null;
      const previous = reuseEnabled ? manifest.records[reuseKey] : null;
      if (previous && fs.existsSync(dest)) {
        const wav = fs.readFileSync(dest);
        if (canReuseSpeech({ record: previous, expectedKey: reuseKey, wavBytes: wav })) {
          if (isEleven) requestIds.length = 0;
          res[i] = { file, d: previous.duration, gainDb: previous.gainDb, cached: true, tempo };
          onProgress({ done: ++done, total: lines.length, i, d: res[i].d, text: lines[i].say, cached: true });
          continue;
        }
      }
      const { wav, cached, requestId } = await synthesize(cfg, voiceId, speakText, {
        cacheDir,
        ...(isEleven ? {
          previousRequestIds: requestIds.length ? requestIds.slice(-3) : undefined,
          previousText: prevText,
          nextText,
          seed: scriptSeed,
        } : {}),
      });
      if (isEleven) {
        if (requestId && !cached) {
          requestIds.push(requestId);
          if (requestIds.length > 3) requestIds.shift();
        } else {
          requestIds.length = 0;
        }
      }
      const w = parseWav(wav); if (!w) throw new TTSError(`Audio TTS câu ${i + 1} không đọc được (không phải WAV PCM)`);
      const p = processVoice(w.samples, w.sr, { shortsPacing, dramaticPause, gentle: isEleven });
      /* Bù tốc độ đọc SAU khi cắt lặng + chuẩn hoá biên: tempo đổi GIÂY của chính WAV này, nên không
         gọi lại TTS và không ăn vào cache key (cache là bản thu gốc). */
      let samples = p.samples, sr = p.sr, duration = p.duration;
      if (tempo !== 1) {
        const t = parseWav(await ffmpegTempo(cfg, encodeWav(samples, sr), tempo));
        if (!t) throw new TTSError(`atempo=${tempo} trả audio không đọc được (câu ${i + 1})`);
        samples = t.samples; sr = t.sr; duration = samples.length / sr;
      }
      const finalWav = encodeWav(samples, sr);
      fs.writeFileSync(dest, finalWav);
      res[i] = { file, d: +duration.toFixed(3), gainDb: +p.gainDb.toFixed(1), cached, tempo };
      if (reuseEnabled) manifest.records[reuseKey] = { key: reuseKey, wavHash: speechWavHash(finalWav), duration: res[i].d, gainDb: res[i].gainDb };
      if (reuseEnabled) writeSpeechManifest(manifestPath, manifest);
      onProgress({ done: ++done, total: lines.length, i, d: res[i].d, text: lines[i].say, cached });
    }
    } catch (e) { failure ||= e; throw e; }
  }
  const workerCount = isEleven ? 1 : Math.min(concurrency, lines.length);
  await Promise.allSettled(Array.from({ length: workerCount }, worker));
  if (failure) throw failure;
  return res;
}
