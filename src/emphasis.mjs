/* NHẤN NHÁ LỜI ĐỌC (emphasis) — một nguồn sự thật cho ba lớp cùng bám một khoảnh khắc:
     1. Giọng: ElevenLabs Eleven v3/v4 nhận audio tag [emotion] cho sắc thái tự nhiên; chỉ nhấn mạnh thật
        ở cao trào (level 3) mới in hoa / ngắt nhịp nhẹ trước cụm không dính liền ngữ pháp.
     2. Âm thanh: một SFX cue nhẹ neo đúng âm tiết đầu của từ nhấn (đồng hồ Deepgram của chính WAV đó).
     3. Hình: runtime đẩy zoom nhẹ mượt + tô màu từ nhấn trong phụ đề (chỉ level 3 mới phát ring).
   `text` (phụ đề, căn vần, ngân sách lời) KHÔNG bao giờ bị sửa: chỉ chuỗi gửi lên ElevenLabs mang chỉ dẫn. */
import { syllables } from './deepgram.mjs';

export const EMPHASIS_EMOTIONS = Object.freeze([
  'excited', 'surprised', 'serious', 'dramatic', 'confident', 'curious', 'warm', 'sad', 'whispers',
]);
/* Cảm xúc "khẽ": giọng hạ xuống thì hình cũng không được đập — chỉ đẩy máy chậm, SFX nhẹ. */
export const SOFT_EMOTIONS = Object.freeze(new Set(['whispers', 'sad', 'warm']));
const TAGS = {
  excited: 'excited', surprised: 'surprised', serious: 'serious', dramatic: 'dramatic', confident: 'confident',
  curious: 'curious', warm: 'warm', sad: 'sad', whispers: 'whispers',
};
const MAX_WORD_UNITS = 3;
const INSEPARABLE_BEFORE_RE = /(?:^|\s)(?:đã|đang|sẽ|rất|quá|cực|hơn|tới|đến|vào|ra|là|bằng|với|của|cho|tăng|giảm|chỉ|cũng|lại|vẫn|đều|từng|only|just|over|under|nearly|almost|about|of|to|in|for|by|with|at|from|into|than|the|a|an|is|are|was|were|has|have|had)\s*$/i;

const nfc = s => String(s ?? '').normalize('NFC');
const base = s => nfc(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Tìm vị trí (theo đơn vị âm tiết của deepgram.syllables) của cụm từ nhấn trong câu. */
export function locateEmphasisUnits(text, word) {
  const A = syllables(text).map(base), B = syllables(word).map(base).filter(Boolean);
  if (!B.length || B.length > MAX_WORD_UNITS) return null;
  for (let i = 0; i + B.length <= A.length; i++) {
    if (B.every((b, k) => A[i + k] === b)) return { unit: i, units: B.length };
  }
  return null;
}

/** Chuẩn hoá emphasis model trả về; từ nhấn không nằm nguyên văn trong câu thì bỏ (không đoán). */
export function normalizeEmphasis(raw, text) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const word = nfc(raw.word).replace(/\s+/g, ' ').trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').slice(0, 80);
  if (!word) return undefined;
  const at = locateEmphasisUnits(text, word);
  if (!at) return undefined;
  const emotionRaw = String(raw.emotion || '').trim().toLowerCase();
  const emotion = EMPHASIS_EMOTIONS.includes(emotionRaw) ? emotionRaw : undefined;
  const level = Math.max(1, Math.min(3, Math.round(Number(raw.level) || 2)));
  return { word, unit: at.unit, units: at.units, level, ...(emotion ? { emotion } : {}) };
}

/** Giới hạn mật độ tự nhiên: tối đa ~30% câu, không nhấn hai câu liền kề (≥4 câu), tối đa 1–2 cú level 3. */
export function capEmphasisDensity(utterances = []) {
  const totalInput = utterances.filter(u => u.emphasis).length;
  if (!totalInput) return 0;
  const maxTotal = Math.max(1, Math.floor(utterances.length * 0.3));
  const maxStrong = utterances.length > 12 ? 2 : 1;
  const enforceGap = utterances.length >= 4;
  let kept = 0;
  let lastIdx = -2;
  for (let i = 0; i < utterances.length; i++) {
    const u = utterances[i];
    if (!u.emphasis) continue;
    if (enforceGap && i === lastIdx + 1) {
      const prevLv = utterances[lastIdx].emphasis?.level || 2;
      const curLv = u.emphasis.level || 2;
      if (curLv > prevLv) {
        delete utterances[lastIdx].emphasis;
        lastIdx = i;
        continue;
      }
      delete u.emphasis;
      continue;
    }
    if (kept >= maxTotal) {
      delete u.emphasis;
      continue;
    }
    kept++;
    lastIdx = i;
  }
  let strong = 0;
  for (const u of utterances) {
    if (!u.emphasis) continue;
    if (u.emphasis.level === 3 && ++strong > maxStrong) {
      u.emphasis = { ...u.emphasis, level: 2 };
    }
  }
  return totalInput;
}

/** ElevenLabs model nào hiểu audio tag (v3/v4). Model cũ đọc tag thành tiếng nên chỉ được in hoa. */
export const supportsAudioTags = model => /^eleven_(?:v3|v4)/i.test(String(model || '').trim());

/** Chuỗi GỬI LÊN ElevenLabs: [tag] tự nhiên cho level 1–2; chỉ level 3 (hoặc model không tag) mới in hoa / ngắt " — " tự nhiên. */
export function elevenDirectedText(line, model, language = 'vi') {
  const text = nfc(line?.say ?? line?.text ?? '');
  const emph = line?.emphasis;
  if (!text || !emph?.word) return text;
  const soft = SOFT_EMOTIONS.has(emph.emotion);
  const tagCapable = supportsAudioTags(model);
  const locale = /^en\b/i.test(String(language || '').trim()) ? 'en-US' : 'vi';
  let out = text;
  const tokens = text.split(/(\s+)/);
  /* Đếm lại đơn vị bằng đúng bộ tách của deepgram để vị trí in hoa trùng vị trí âm tiết đã neo. */
  let unitCursor = 0, startTok = -1, endTok = -1;
  for (let k = 0; k < tokens.length; k++) {
    if (/^\s+$/.test(tokens[k]) || !tokens[k]) continue;
    const n = syllables(tokens[k]).length || 1;
    if (startTok < 0 && unitCursor + n > emph.unit) startTok = k;
    if (startTok >= 0 && unitCursor + n >= emph.unit + emph.units) { endTok = k; break; }
    unitCursor += n;
  }
  if (startTok >= 0 && endTok >= startTok) {
    const seg = tokens.slice(startTok, endTok + 1).join('');
    const shouldUpper = !soft && (emph.level >= 3 || (!tagCapable && emph.level >= 2));
    const focal = shouldUpper ? seg.toLocaleUpperCase(locale) : seg;
    const before = tokens.slice(0, startTok).join('');
    const after = tokens.slice(endTok + 1).join('');
    const trimmedBefore = before.replace(/\s+$/, '');
    const beforeWords = trimmedBefore ? trimmedBefore.split(/\s+/).length : 0;
    const needLead = !soft
      && emph.level >= 3
      && beforeWords >= 2
      && !/[.,!?;:…—–-]\s*$/.test(before)
      && !INSEPARABLE_BEFORE_RE.test(trimmedBefore);
    out = (needLead ? `${trimmedBefore} — ` : before) + focal + after;
  }
  if (emph.emotion && tagCapable) out = `[${TAGS[emph.emotion]}] ${out}`;
  return out;
}

/** Loại SFX cho cú nhấn — cảm xúc khẽ thì không đập. */
export function emphasisActionType(emph = {}) {
  if (SOFT_EMOTIONS.has(emph.emotion)) return emph.level >= 3 ? 'reveal' : 'highlight';
  if (emph.level >= 3) return 'impact';
  if (emph.level === 2) return ['excited', 'surprised', 'curious'].includes(emph.emotion) ? 'whip' : 'highlight';
  return 'highlight';
}

/** Chính sách chèn SFX nhấn từ: chỉ bắn khi timestamp đo thật (Deepgram), bỏ level 1, lệch pre-roll nhẹ & lọc tần số để không che phụ âm đầu. */
export function emphasisSfxPolicy(emph = {}, timingSource = '') {
  if (timingSource !== 'aligned-unit') return { allow: false, reason: 'unaligned' };
  const level = Math.max(1, Math.min(3, Number(emph.level) || 2));
  if (level <= 1) return { allow: false, reason: 'visual-only' };
  const soft = SOFT_EMOTIONS.has(emph.emotion);
  if (level === 2) {
    return {
      allow: true,
      level,
      offset: -0.035,
      gain: soft ? 0.11 : 0.14,
      filterHz: 2800,
      span: 0.22,
      subtle: true,
    };
  }
  return {
    allow: true,
    level,
    offset: -0.05,
    gain: soft ? 0.16 : 0.22,
    filterHz: 3400,
    span: 0.30,
    subtle: true,
  };
}

/** Event cú nhấn từ đồng hồ âm tiết THẬT của WAV (tl.vo[].syl), giãn cách tối thiểu 4.5s. */
export function emphasisEventsFromTimeline(tl, taken = new Set()) {
  const out = [];
  const isEn = /^en\b/i.test(String(tl?.language || '').trim());
  for (const v of tl?.vo || []) {
    const e = v.emphasis;
    if (!e || !v.utteranceId || !Array.isArray(v.syl) || !Number.isInteger(v.scene)) continue;
    const first = v.syl[e.unit], last = v.syl[e.unit + e.units - 1] || first;
    if (!first || !Number.isFinite(first.t0)) continue;
    const sc = tl.scenes?.[v.scene];
    if (!sc) continue;
    const t = v.t + first.t0, sceneEnd = sc.start + sc.dur;
    if (!(t >= sc.start - .001 && t < sceneEnd - .08)) continue;
    const id = `s${v.scene + 1}-emph-${v.utteranceId}`;
    if (taken.has(id)) continue;
    const prev = out[out.length - 1];
    if (prev && t - prev.t < 4.5) {
      if ((e.level || 2) === 3 && (prev.emphasis?.level || 2) < 3) {
        taken.delete(prev.id);
        out.pop();
      } else {
        continue;
      }
    }
    taken.add(id);
    out.push({
      id, scene: v.scene, action: isEn ? `Voice emphasis "${e.word}"` : `Nhấn giọng "${e.word}"`,
      t: +t.toFixed(4), local: +(t - sc.start).toFixed(4), remaining: +Math.max(0, sceneEnd - t).toFixed(4),
      timingSource: first.approx || v.sylSrc !== 'deepgram' ? 'interpolated-unit' : 'aligned-unit',
      anchor: { utteranceId: v.utteranceId, unit: e.unit, edge: 'start' },
      emphasis: { word: e.word, level: e.level, units: e.units, ...(e.emotion ? { emotion: e.emotion } : {}),
        d: +Math.max(.08, (Number.isFinite(last?.t1) ? last.t1 : first.t0 + .3) - first.t0).toFixed(3) },
    });
  }
  return out;
}
