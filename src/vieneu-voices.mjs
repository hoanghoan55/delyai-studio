import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';
import { cleanForSpeech, listVoices, providerOf, synthesize } from './tts.mjs';
import { ELEVENLABS_DEFAULT_EN_VOICE_ID } from './language.mjs';

export const VIENEU_DEFAULT_VOICE = 'Hải Đăng';
export const ELEVENLABS_DEFAULT_MODEL = 'eleven_v4';
export { ELEVENLABS_DEFAULT_EN_VOICE_ID };
export const DEFAULT_PREVIEW_TEXT = 'Xin chào, đây là giọng đọc thử cho video trên Delyai Studio.';
export const DEFAULT_EN_PREVIEW_TEXT = 'Hello, welcome to Delyai Studio — turning your ideas into captivating motion videos.';

export const VIENEU_PRESET_VOICES = [
  { id: 'Hải Đăng', name: 'Hải Đăng', description: 'Nam · Bắc · Phong cách tin tức', gender: 'male', region: 'Bắc', style: 'tin_tuc', language: 'vi', provider: 'vieneu' },
  { id: 'Trúc Ly', name: 'Trúc Ly', description: 'Nữ · Bắc · Phong cách tự nhiên', gender: 'female', region: 'Bắc', style: 'tu_nhien', language: 'vi', provider: 'vieneu' },
  { id: 'Minh Đức', name: 'Minh Đức', description: 'Nam · Bắc · Phong cách tin tức', gender: 'male', region: 'Bắc', style: 'tin_tuc', language: 'vi', provider: 'vieneu' },
  { id: 'Phạm Tuyên', name: 'Phạm Tuyên', description: 'Nam · Bắc · Phong cách tự nhiên', gender: 'male', region: 'Bắc', style: 'tu_nhien', language: 'vi', provider: 'vieneu' },
  { id: 'Thái Sơn', name: 'Thái Sơn', description: 'Nam · Nam · Phong cách kể chuyện', gender: 'male', region: 'Nam', style: 'doc_truyen', language: 'vi', provider: 'vieneu' },
  { id: 'Xuân Vĩnh', name: 'Xuân Vĩnh', description: 'Nam · Bắc · Phong cách tự nhiên', gender: 'male', region: 'Bắc', style: 'tu_nhien', language: 'vi', provider: 'vieneu' },
  { id: 'Thanh Bình', name: 'Thanh Bình', description: 'Nam · Bắc · Phong cách kể chuyện', gender: 'male', region: 'Bắc', style: 'doc_truyen', language: 'vi', provider: 'vieneu' },
  { id: 'Ngọc Linh', name: 'Ngọc Linh', description: 'Nữ · Bắc · Phong cách kể chuyện', gender: 'female', region: 'Bắc', style: 'doc_truyen', language: 'vi', provider: 'vieneu' },
  { id: 'Đoan Trang', name: 'Đoan Trang', description: 'Nữ · Bắc · Phong cách tự nhiên', gender: 'female', region: 'Bắc', style: 'tu_nhien', language: 'vi', provider: 'vieneu' },
  { id: 'Mai Anh', name: 'Mai Anh', description: 'Nữ · Bắc · Phong cách tin tức', gender: 'female', region: 'Bắc', style: 'tin_tuc', language: 'vi', provider: 'vieneu' },
  { id: 'Thục Đoan', name: 'Thục Đoan', description: 'Nữ · Nam · Phong cách kể chuyện', gender: 'female', region: 'Nam', style: 'doc_truyen', language: 'vi', provider: 'vieneu' },
  { id: 'Minh Triết', name: 'Minh Triết', description: 'Nam · Nam · Phong cách tin tức', gender: 'male', region: 'Nam', style: 'tin_tuc', language: 'vi', provider: 'vieneu' },
  { id: 'Thùy Dung', name: 'Thùy Dung', description: 'Nữ · Nam · Phong cách tin tức', gender: 'female', region: 'Nam', style: 'tin_tuc', language: 'vi', provider: 'vieneu' },
  { id: 'Quang Sơn', name: 'Quang Sơn', description: 'Nam · Trung · Phong cách tự nhiên', gender: 'male', region: 'Trung', style: 'tu_nhien', language: 'vi', provider: 'vieneu' },
  { id: 'Ngọc Trân', name: 'Ngọc Trân', description: 'Nữ · Trung · Phong cách tự nhiên', gender: 'female', region: 'Trung', style: 'tu_nhien', language: 'vi', provider: 'vieneu' },
  { id: 'Mỹ Duyên', name: 'Mỹ Duyên', description: 'Nữ · Nam · Phong cách đọc truyện', gender: 'female', region: 'Nam', style: 'doc_truyen', language: 'vi', provider: 'vieneu' },
  { id: 'Quỳnh Anh', name: 'Quỳnh Anh', description: 'Nữ · Bắc · Phong cách đọc truyện', gender: 'female', region: 'Bắc', style: 'doc_truyen', language: 'vi', provider: 'vieneu' },
  { id: 'Đức Trí', name: 'Đức Trí', description: 'Nam · Nam · Phong cách đọc truyện', gender: 'male', region: 'Nam', style: 'doc_truyen', language: 'vi', provider: 'vieneu' },
  { id: 'Kim Thanh', name: 'Kim Thanh', description: 'Nữ · Nam · Phong cách đọc truyện', gender: 'female', region: 'Nam', style: 'doc_truyen', language: 'vi', provider: 'vieneu' },
  { id: 'Ngọc Huyền', name: 'Ngọc Huyền', description: 'Nữ · Bắc · Giọng đọc tự nhiên', gender: 'female', region: 'Bắc', style: 'tu_nhien', language: 'vi', provider: 'vieneu' },
  { id: 'Adam', name: 'Adam', description: 'Nam · Nam · Giọng đọc tự nhiên', gender: 'male', region: 'Nam', style: 'tu_nhien', language: 'vi', provider: 'vieneu' },
];

export const ELEVENLABS_PRESET_VOICES = [
  { id: 'wTJvwlFAK7sKSnLggHpF', name: 'Bin - Playful, Friendly & Expressive', description: 'Nam · Nam · Vui vẻ, biểu cảm · ElevenLabs', gender: 'male', region: 'Nam', style: 'tu_nhien', language: 'vi', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'SdmGnkViMeeyj8437zXa', name: 'Nam - Deep, Calm & Versatile Vietnamese', description: 'Nam · Bắc · Trầm ấm, kể chuyện · ElevenLabs', gender: 'male', region: 'Bắc', style: 'doc_truyen', language: 'vi', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'XolLxOOJgILOYLdPPksM', name: 'Nguyen Vu - Calm Inspirational Narrator', description: 'Nam · Bắc · Trầm sâu, truyền cảm hứng · ElevenLabs', gender: 'male', region: 'Bắc', style: 'doc_truyen', language: 'vi', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'mqUFuKPOFCIdUubk2RVb', name: 'Bao Yen - Southern Vietnamese', description: 'Nữ · Nam · Ấm áp, chuyên nghiệp · ElevenLabs', gender: 'female', region: 'Nam', style: 'doc_truyen', language: 'vi', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'UsgbMVmY3U59ijwK5mdh', name: 'Trieu Duong - Deep, Calm and Resonant', description: 'Nam · Nam · Trầm nhẹ, kể chuyện · ElevenLabs', gender: 'male', region: 'Nam', style: 'doc_truyen', language: 'vi', provider: 'elevenlabs', minPlan: 'pro' },
  { id: '3VnrjnYrskPMDsapTr8X', name: 'Tung Dang - Deep, Warm and Resonant', description: 'Nam · Bắc · Trầm ấm, rõ ràng · ElevenLabs', gender: 'male', region: 'Bắc', style: 'tin_tuc', language: 'vi', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'IGtlBHdBES5Eg7GWNRLm', name: 'Minh Trung - Narration, Storytelling & Educational', description: 'Nam · Nam · Kể chuyện, giáo dục · ElevenLabs', gender: 'male', region: 'Nam', style: 'doc_truyen', language: 'vi', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'DvG3I1kDzdBY3u4EzYh6', name: 'Ngân Nguyễn - Inspirational Narrator', description: 'Nữ · Truyền cảm hứng, thuyết minh · ElevenLabs', gender: 'female', region: '', style: 'doc_truyen', language: 'vi', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'jpmnSYDOADVEpZksbLmc', name: 'Nhung - Clear, Formal and Professional', description: 'Nữ · Bắc · Trang trọng, phát thanh · ElevenLabs', gender: 'female', region: 'Bắc', style: 'tin_tuc', language: 'vi', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'nPczCjzI2devNBz1zQrb', name: 'Brian - Deep, Resonant and Comforting', description: 'Nam · Mỹ (US) · Trầm ấm, thuyết minh uy tín · ElevenLabs', gender: 'male', region: 'US', style: 'doc_truyen', language: 'en', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George - Warm, Captivating Storyteller', description: 'Nam · Anh (UK) · Ấm áp, kể chuyện cuốn hút · ElevenLabs', gender: 'male', region: 'UK', style: 'doc_truyen', language: 'en', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'onwK4e9ZLuTAKqWW03F9', name: 'Daniel - Steady Broadcaster', description: 'Nam · Anh (UK) · Phát thanh, bản tin, điều tra · ElevenLabs', gender: 'male', region: 'UK', style: 'tin_tuc', language: 'en', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'TX3LPaxmHKxFdv7VOQHJ', name: 'Liam - Energetic, Social Media Creator', description: 'Nam · Mỹ (US) · Năng lượng, Shorts & Reels · ElevenLabs', gender: 'male', region: 'US', style: 'tu_nhien', language: 'en', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'cjVigY5qzO86Huf0OWal', name: 'Eric - Smooth, Trustworthy', description: 'Nam · Mỹ (US) · Mượt mà, SaaS & công nghệ · ElevenLabs', gender: 'male', region: 'US', style: 'tin_tuc', language: 'en', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah - Mature, Reassuring, Confident', description: 'Nữ · Mỹ (US) · Tự tin, chuyên nghiệp · ElevenLabs', gender: 'female', region: 'US', style: 'tin_tuc', language: 'en', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'Xb7hH8MSUJpSbSDYk0k2', name: 'Alice - Clear, Engaging Educator', description: 'Nữ · Anh (UK) · Sáng rõ, giải thích & giáo dục · ElevenLabs', gender: 'female', region: 'UK', style: 'doc_truyen', language: 'en', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'pFZP5JQG7iQjIQuC4Bku', name: 'Lily - Velvety Actress', description: 'Nữ · Anh (UK) · Mượt sang, thương hiệu & tản văn · ElevenLabs', gender: 'female', region: 'UK', style: 'doc_truyen', language: 'en', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'cgSgspJ2msm6clMCkdW9', name: 'Jessica - Playful, Bright, Warm', description: 'Nữ · Mỹ (US) · Tươi sáng, review & lifestyle · ElevenLabs', gender: 'female', region: 'US', style: 'tu_nhien', language: 'en', provider: 'elevenlabs', minPlan: 'pro' },
  { id: 'XrExE9yKIg1WjnnlVkGX', name: 'Matilda - Knowledgeable, Professional', description: 'Nữ · Mỹ (US) · Điềm đạm, tài liệu & phân tích · ElevenLabs', gender: 'female', region: 'US', style: 'tin_tuc', language: 'en', provider: 'elevenlabs', minPlan: 'pro' },
];

const REMOVED_PROVIDERS = new Set(['omnivoice']);
const ALIAS_IDS = new Set(['motion_agent_voice', 'default']);
const REMOVED_VOICES = new Set(['mạnh dũng', 'minh quân', 'đăng khôi', 'anh khôi', 'hoàng hoan', 'hoang hoan']);
const CACHE_TTL_MS = 5 * 60 * 1000;
const PRESET_BY_KEY = new Map(VIENEU_PRESET_VOICES.map(v => [v.id.normalize('NFC').toLowerCase(), v]));
const ELEVENLABS_BY_ID = new Map(ELEVENLABS_PRESET_VOICES.map(v => [v.id, v]));
const PREVIEW_FILE_RE = /^[a-zA-Z0-9_-]+\.(?:mp3|wav|ogg|m4a)$/;
const PREVIEW_MIME = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
};
const liveVoiceCache = new Map();
const staticManifestCache = new Map();
const previewInFlight = new Map();

export const nfc = value => String(value || '').normalize('NFC').trim();
export const isRemovedTtsProvider = id => REMOVED_PROVIDERS.has(String(id || '').trim().toLowerCase());
export const findElevenLabsVoice = id => ELEVENLABS_BY_ID.get(nfc(id)) || null;
export const isElevenLabsVoiceId = id => ELEVENLABS_BY_ID.has(nfc(id));

function inferTraits(description, fallback) {
  const desc = nfc(description);
  const gender = fallback?.gender
    || (/\bnữ\b|female/i.test(desc) ? 'female' : /\bnam\b|male/i.test(desc) ? 'male' : '');
  const pairMatch = desc.match(/\b(?:nữ|nam)\s*[·,-]\s*(bắc|trung|nam)\b/i)
    || desc.match(/miền\s*(bắc|trung|nam)\b/i)
    || desc.match(/\b(bắc|trung)\b/i);
  const regionRaw = fallback?.region || (pairMatch ? pairMatch[1] : '');
  const region = regionRaw ? regionRaw.charAt(0).toUpperCase() + regionRaw.slice(1).toLowerCase() : '';
  const style = fallback?.style || (
    /tin\s*tức/i.test(desc) ? 'tin_tuc'
      : /kể\s*chuyện|đọc\s*truyện/i.test(desc) ? 'doc_truyen'
        : /tự\s*nhiên/i.test(desc) ? 'tu_nhien'
          : ''
  );
  return { gender, region, style };
}

function isLoopbackUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}

export function resolveVieNeuTarget(cfg) {
  const pv = cfg?.ttsProviders?.vieneu;
  if (pv?.url && providerOf(pv.url) !== 'elevenlabs' && !/delyai\.site/i.test(pv.url)) {
    return { ...cfg, tts: { ...cfg.tts, ...pv, header: pv.header || 'bearer' } };
  }
  if (cfg?.tts?.url && providerOf(cfg.tts.url) !== 'elevenlabs' && !/delyai\.site/i.test(cfg.tts.url)) {
    return cfg;
  }
  return null;
}

export function resolveElevenLabsTarget(cfg) {
  const pv = cfg?.ttsProviders?.elevenlabs;
  if (pv?.url && (pv.key || isLoopbackUrl(pv.url))) {
    return {
      ...cfg,
      tts: {
        ...cfg.tts,
        ...pv,
        model: pv.model || ELEVENLABS_DEFAULT_MODEL,
        header: 'xi-api-key',
      },
    };
  }
  return null;
}

export const hasElevenLabsConfigured = cfg => Boolean(resolveElevenLabsTarget(cfg));

function loadVoicePreviewManifest(rootDir = ROOT) {
  const dirRoot = rootDir || ROOT;
  const manifestPath = path.join(dirRoot, 'assets', 'voice-previews', 'manifest.json');
  let st;
  try {
    st = fs.statSync(manifestPath);
  } catch {
    return { text: DEFAULT_PREVIEW_TEXT, byProviderKey: new Map(), byIdKey: new Map() };
  }
  const cacheKey = `${manifestPath}\u0001${st.mtimeMs}`;
  const cached = staticManifestCache.get(cacheKey);
  if (cached) return cached;

  const byProviderKey = new Map();
  const byIdKey = new Map();
  let text = DEFAULT_PREVIEW_TEXT;
  try {
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (typeof raw?.text === 'string' && raw.text.trim()) text = nfc(raw.text);
    const previewDir = path.dirname(manifestPath);
    for (const item of Array.isArray(raw?.previews) ? raw.previews : []) {
      const file = String(item?.file || '').trim();
      const id = nfc(item?.voiceId);
      const prov = String(item?.provider || 'vieneu').trim().toLowerCase();
      if (!id || !PREVIEW_FILE_RE.test(file)) continue;
      const filePath = path.join(previewDir, file);
      if (!fs.existsSync(filePath)) continue;
      const ext = path.extname(file).toLowerCase();
      const contentType = PREVIEW_MIME[ext] || 'audio/mpeg';
      const url = typeof item?.url === 'string' && item.url.startsWith('/assets/voice-previews/')
        ? item.url
        : `/assets/voice-previews/${file}`;
      const itemText = typeof item?.text === 'string' && item.text.trim() ? nfc(item.text) : text;
      const itemLang = typeof item?.language === 'string' && item.language.trim() ? item.language.trim().toLowerCase() : undefined;
      const record = {
        provider: prov,
        voiceId: id,
        file,
        url,
        filePath,
        contentType,
        text: itemText,
        ...(itemLang ? { language: itemLang } : {}),
      };
      const idKey = id.toLowerCase();
      byProviderKey.set(`${prov}:${idKey}`, record);
      if (!byIdKey.has(idKey)) byIdKey.set(idKey, record);
    }
  } catch {
    // Manifest malformed -> empty index
  }
  const parsed = { text, byProviderKey, byIdKey };
  for (const existingKey of [...staticManifestCache.keys()]) {
    if (existingKey.startsWith(`${manifestPath}\u0001`)) staticManifestCache.delete(existingKey);
  }
  staticManifestCache.set(cacheKey, parsed);
  return parsed;
}

export function findStaticVoicePreview(rootDir = ROOT, { provider = '', voiceId = '' } = {}) {
  const cleanId = nfc(voiceId).toLowerCase();
  if (!cleanId) return null;
  const cleanProv = String(provider || '').trim().toLowerCase();
  const index = loadVoicePreviewManifest(rootDir);
  if (cleanProv) {
    return index.byProviderKey.get(`${cleanProv}:${cleanId}`) || null;
  }
  return index.byIdKey.get(cleanId) || null;
}

function attachStaticPreviewUrl(voice, cfg) {
  if (!voice || cfg?.disableStaticVoicePreviews) return voice;
  const hit = findStaticVoicePreview(cfg?.root || ROOT, {
    provider: voice.provider || 'vieneu',
    voiceId: voice.id,
  });
  return hit ? { ...voice, previewUrl: hit.url } : voice;
}

export function getElevenLabsVoices(cfg) {
  return hasElevenLabsConfigured(cfg)
    ? ELEVENLABS_PRESET_VOICES.map(v => attachStaticPreviewUrl({ ...v }, cfg))
    : [];
}

function extractDescription(raw, fallback) {
  if (fallback?.description) return fallback.description;
  const label = nfc(raw?.description || raw?.label || '');
  const id = nfc(raw?.voice_id || raw?.id || raw?.name || '');
  if (!label || label.toLowerCase() === id.toLowerCase()) return '';
  const paren = label.match(/\(([^)]+)\)\s*$/);
  return paren ? paren[1].trim() : label;
}

function normalizeVoiceEntry(raw) {
  const id = nfc(raw?.voice_id || raw?.id || raw?.name);
  if (!id || ALIAS_IDS.has(id.toLowerCase()) || REMOVED_VOICES.has(id.toLowerCase())) return null;
  const fallback = PRESET_BY_KEY.get(id.toLowerCase());
  const name = nfc(raw?.name) || fallback?.name || id;
  const description = extractDescription(raw, fallback);
  const { gender, region, style } = inferTraits(description, fallback);
  return {
    id,
    name: ALIAS_IDS.has(name.toLowerCase()) ? id : name,
    description,
    language: fallback?.language || 'vi',
    provider: 'vieneu',
    ...(gender ? { gender } : {}),
    ...(region ? { region } : {}),
    ...(style ? { style } : {}),
  };
}

export function resolveDefaultVieNeuVoice(cfg, voices = VIENEU_PRESET_VOICES) {
  const pv = cfg?.ttsProviders?.vieneu;
  const explicitId = nfc(pv?.voiceId || cfg?.tts?.voiceId);
  if (explicitId && !ALIAS_IDS.has(explicitId.toLowerCase()) && !REMOVED_VOICES.has(explicitId.toLowerCase())) {
    const hit = voices.find(v => nfc(v.id).toLowerCase() === explicitId.toLowerCase());
    return hit ? hit.id : explicitId;
  }
  const candidateName = nfc(pv?.voiceName || cfg?.tts?.voiceName);
  if (candidateName && !ALIAS_IDS.has(candidateName.toLowerCase()) && !REMOVED_VOICES.has(candidateName.toLowerCase())) {
    const hit = voices.find(v => nfc(v.id).toLowerCase() === candidateName.toLowerCase() || nfc(v.name).toLowerCase() === candidateName.toLowerCase());
    if (hit) return hit.id;
  }
  const preferred = voices.find(v => nfc(v.id).toLowerCase() === VIENEU_DEFAULT_VOICE.toLowerCase());
  return preferred ? preferred.id : (voices[0]?.id || VIENEU_DEFAULT_VOICE);
}

function orderVoices(list, defaultVoice) {
  const seen = new Set();
  const deduped = [];
  for (const item of list) {
    const v = normalizeVoiceEntry(item);
    if (!v) continue;
    const key = v.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(v);
  }
  const defKey = nfc(defaultVoice).toLowerCase();
  const idx = deduped.findIndex(v => v.id.toLowerCase() === defKey);
  if (idx > 0) {
    const [picked] = deduped.splice(idx, 1);
    deduped.unshift(picked);
  } else if (idx < 0 && defaultVoice && !ALIAS_IDS.has(defKey) && !REMOVED_VOICES.has(defKey)) {
    deduped.unshift({ id: defaultVoice, name: defaultVoice, description: '', language: 'vi', provider: 'vieneu' });
  }
  return deduped;
}

export function listVisibleTtsProviders(cfg) {
  return Object.values(cfg?.ttsProviders || {})
    .filter(p => p && !isRemovedTtsProvider(p.id))
    .map(p => ({
      id: p.id,
      label: p.label,
      voice: p.voiceName || p.voiceId || null,
      ...(p.id === 'elevenlabs' ? { minPlan: 'pro', model: p.model || ELEVENLABS_DEFAULT_MODEL } : {}),
    }));
}

export async function getVoiceCatalog(cfg, opts = {}) {
  const vieneu = await getVieNeuVoices(cfg, opts);
  const elevenVoices = getElevenLabsVoices(cfg);
  return {
    ...vieneu,
    voices: [...vieneu.voices, ...elevenVoices],
    elevenLabsAvailable: elevenVoices.length > 0,
  };
}

export async function getVieNeuVoices(cfg, { refresh = false, listFn = listVoices } = {}) {
  const target = resolveVieNeuTarget(cfg);
  const cacheKey = target?.tts?.url || 'preset';
  const cached = liveVoiceCache.get(cacheKey);
  const shouldFetchLive = Boolean(
    target?.tts?.url
    && (refresh || (isLoopbackUrl(target.tts.url) && (!cached || Date.now() - cached.fetchedAt > CACHE_TTL_MS)))
  );

  if (shouldFetchLive) {
    try {
      const raw = !refresh && isLoopbackUrl(target.tts.url)
        ? await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('VieNeu local voice probe timeout')), 1200);
            timer.unref?.();
            Promise.resolve(listFn(target)).then(
              (val) => { clearTimeout(timer); resolve(val); },
              (err) => { clearTimeout(timer); reject(err); }
            );
          })
        : await listFn(target);
      const normalized = orderVoices(Array.isArray(raw) ? raw : [], resolveDefaultVieNeuVoice(cfg, raw?.length ? raw.map(r => normalizeVoiceEntry(r)).filter(Boolean) : VIENEU_PRESET_VOICES));
      if (normalized.length) {
        const entry = { voices: normalized, fetchedAt: Date.now(), source: 'live' };
        liveVoiceCache.set(cacheKey, entry);
        return {
          provider: 'vieneu',
          defaultVoice: resolveDefaultVieNeuVoice(cfg, normalized),
          voices: normalized.map(v => attachStaticPreviewUrl(v, cfg)),
          source: 'live',
        };
      }
    } catch (err) {
      if (!cached?.voices?.length) {
        liveVoiceCache.set(cacheKey, { voices: null, fetchedAt: Date.now(), source: 'preset' });
      }
      const base = cached?.voices?.length ? cached.voices : VIENEU_PRESET_VOICES;
      const defaultVoice = resolveDefaultVieNeuVoice(cfg, base);
      return {
        provider: 'vieneu',
        defaultVoice,
        voices: orderVoices(base, defaultVoice).map(v => attachStaticPreviewUrl(v, cfg)),
        source: cached?.voices?.length ? 'cache' : 'preset',
        warning: err?.message || 'Không lấy được danh sách giọng trực tiếp từ VieNeu; đang dùng danh sách VieNeu có sẵn.',
      };
    }
  }

  const base = cached?.voices?.length ? cached.voices : VIENEU_PRESET_VOICES;
  const defaultVoice = resolveDefaultVieNeuVoice(cfg, base);
  return {
    provider: 'vieneu',
    defaultVoice,
    voices: orderVoices(base, defaultVoice).map(v => attachStaticPreviewUrl(v, cfg)),
    source: cached?.voices?.length ? 'cache' : 'preset',
  };
}

export function clearVieNeuVoiceCache() {
  liveVoiceCache.clear();
  staticManifestCache.clear();
  previewInFlight.clear();
}

export async function synthesizeVoicePreview(cfg, { voiceId = '', provider = '', text = '', synthFn = synthesize, bypassStatic = false } = {}) {
  const cleanVoice = nfc(voiceId).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 160);
  const reqProvider = String(provider || '').trim().toLowerCase();
  if (
    cleanVoice.toLowerCase() === 'none'
    || cleanVoice.toLowerCase() === 'elevenlabs'
    || isRemovedTtsProvider(cleanVoice)
    || isRemovedTtsProvider(reqProvider)
    || REMOVED_VOICES.has(cleanVoice.toLowerCase())
  ) {
    throw Object.assign(new Error('Không thể nghe thử với lựa chọn này.'), { status: 400 });
  }

  const wantsEleven = reqProvider === 'elevenlabs' || isElevenLabsVoiceId(cleanVoice);
  const pickedEleven = wantsEleven ? findElevenLabsVoice(cleanVoice) : null;
  const voiceLang = pickedEleven?.language === 'en' ? 'en' : 'vi';
  const defaultSample = voiceLang === 'en' ? DEFAULT_EN_PREVIEW_TEXT : DEFAULT_PREVIEW_TEXT;
  const cleanedText = cleanForSpeech(text).slice(0, 160).trim();
  const sampleText = cleanedText || defaultSample;
  const isDefaultText = sampleText === DEFAULT_PREVIEW_TEXT || sampleText === DEFAULT_EN_PREVIEW_TEXT;
  const useStatic = !bypassStatic && !cfg?.disableStaticVoicePreviews;
  const cacheDir = isDefaultText && cfg?.cacheDir ? path.join(cfg.cacheDir, 'voice-previews') : null;

  if (wantsEleven) {
    const picked = pickedEleven;
    if (!picked) {
      throw Object.assign(new Error('Giọng ElevenLabs không nằm trong danh sách hỗ trợ.'), { status: 400 });
    }
    if (useStatic) {
      const staticPv = findStaticVoicePreview(cfg?.root || ROOT, { provider: 'elevenlabs', voiceId: picked.id });
      if (staticPv) {
        const buf = fs.readFileSync(staticPv.filePath);
        return {
          wav: buf,
          audio: buf,
          contentType: staticPv.contentType,
          cached: true,
          static: true,
          voiceId: picked.id,
          provider: 'elevenlabs',
          language: voiceLang,
          text: staticPv.text || sampleText,
          previewUrl: staticPv.url,
        };
      }
    }
    const baseTarget = resolveElevenLabsTarget(cfg);
    if (!baseTarget?.tts?.url) {
      throw Object.assign(new Error('Chưa cấu hình khóa API ElevenLabs để nghe thử giọng.'), { status: 503 });
    }
    const target = {
      ...baseTarget,
      tts: {
        ...baseTarget.tts,
        language: voiceLang,
      },
    };
    const inflightKey = `${target.tts.url}\u0001${target.tts.model || ''}\u0001${voiceLang}\u0001${picked.id}\u0001${sampleText}`;
    let pending = previewInFlight.get(inflightKey);
    if (!pending) {
      pending = Promise.resolve().then(() => synthFn(target, picked.id, sampleText, { cacheDir }))
        .finally(() => { previewInFlight.delete(inflightKey); });
      previewInFlight.set(inflightKey, pending);
    }
    const res = await pending;
    return {
      wav: res.wav,
      audio: res.wav,
      contentType: 'audio/wav',
      cached: !!res.cached,
      static: false,
      voiceId: picked.id,
      provider: 'elevenlabs',
      language: voiceLang,
      text: sampleText,
    };
  }

  const resolvedVoiceId = (!cleanVoice || ALIAS_IDS.has(cleanVoice.toLowerCase()))
    ? resolveDefaultVieNeuVoice(cfg)
    : cleanVoice;
  if (useStatic && isDefaultText) {
    const staticPv = findStaticVoicePreview(cfg?.root || ROOT, { provider: 'vieneu', voiceId: resolvedVoiceId });
    if (staticPv) {
      const buf = fs.readFileSync(staticPv.filePath);
      return {
        wav: buf,
        audio: buf,
        contentType: staticPv.contentType,
        cached: true,
        static: true,
        voiceId: resolvedVoiceId,
        provider: 'vieneu',
        text: staticPv.text || sampleText,
        previewUrl: staticPv.url,
      };
    }
  }

  const target = resolveVieNeuTarget(cfg);
  if (!target?.tts?.url) {
    throw Object.assign(new Error('Chưa cấu hình máy chủ VieNeu-TTS để nghe thử giọng.'), { status: 503 });
  }
  const inflightKey = `${target.tts.url}\u0001${resolvedVoiceId}\u0001${sampleText}`;

  let pending = previewInFlight.get(inflightKey);
  if (!pending) {
    pending = Promise.resolve().then(() => synthFn(target, resolvedVoiceId, sampleText, { cacheDir }))
      .finally(() => { previewInFlight.delete(inflightKey); });
    previewInFlight.set(inflightKey, pending);
  }
  const res = await pending;
  return {
    wav: res.wav,
    audio: res.wav,
    contentType: 'audio/wav',
    cached: !!res.cached,
    static: false,
    voiceId: resolvedVoiceId,
    provider: 'vieneu',
    text: sampleText,
  };
}
