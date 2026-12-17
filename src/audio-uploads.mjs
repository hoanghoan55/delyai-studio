import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { parseWav, encodeWav } from './wav.mjs';
import { syllables, fillGaps, alignSyllables, sttOn, transcribeFullAudio } from './deepgram.mjs';
import { spokenUnits } from './timeline.mjs';
import { BEAT_ROLES } from './narrative.mjs';
import { analyzeAudioRhythm, rhythmSummaryOf } from './audio-rhythm.mjs';

export const MAX_AUDIO_UPLOAD_BYTES = 50 * 1024 * 1024;
export const MAX_CUSTOM_VO_SECONDS = 120;
export const MAX_USER_BGM_SECONDS = 600;
export const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.webm']);
const SAFE_ID_RE = /^[a-z0-9-]+$/;
const SAFE_WAV_RE = /^[a-z0-9-]+\.wav$/;
const SAFE_BUILTIN_BGM_RE = /^[a-z0-9-]+\.(?:wav|mp3|ogg|m4a)$/;

export function audioLibraryRoot(cfg) {
  const projectsDir = cfg?.projectsDir || path.resolve(cfg?.root || process.cwd(), 'projects');
  return path.join(projectsDir, '_audio-library');
}

export function userBgmDir(cfg) {
  return path.join(audioLibraryRoot(cfg), 'bgm');
}

export function userVoStagingDir(cfg) {
  return path.join(audioLibraryRoot(cfg), 'vo-staging');
}

function slugifyName(raw = '') {
  const clean = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return clean || 'audio';
}

function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, filePath);
}

function assertValidAudioUpload({ buffer, originalName, mime }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw Object.assign(new Error('Tệp âm thanh trống.'), { status: 400 });
  }
  if (buffer.length > MAX_AUDIO_UPLOAD_BYTES) {
    throw Object.assign(new Error('Tệp âm thanh vượt quá giới hạn 50 MB.'), { status: 413 });
  }
  const ext = path.extname(String(originalName || '')).toLowerCase();
  const cleanMime = String(mime || '').toLowerCase();
  const extOk = ext && ALLOWED_AUDIO_EXTS.has(ext);
  const mimeOk = cleanMime.startsWith('audio/') || cleanMime === 'video/webm';
  if (!extOk && !mimeOk) {
    throw Object.assign(
      new Error('Định dạng âm thanh không được hỗ trợ (chấp nhận MP3, WAV, M4A, AAC, OGG, FLAC, WEBM).'),
      { status: 400 }
    );
  }
  return extOk ? ext : '.audio';
}

function runFfmpegTranscode(ffmpegBin, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegBin || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let err = '';
    p.stderr.on('data', d => { err += d; });
    p.on('error', e => reject(new Error(`Không chạy được ffmpeg (${e.message})`)));
    p.on('close', code => {
      if (code === 0) resolve();
      else reject(Object.assign(new Error(`Không giải mã được tệp âm thanh (${err.trim().slice(0, 140) || 'mã ' + code})`), { status: 400 }));
    });
  });
}

function readBuiltinBgmCatalog() {
  try {
    const doc = JSON.parse(fs.readFileSync(new URL('../assets/bgm/manifest.json', import.meta.url), 'utf8'));
    return (Array.isArray(doc?.loops) ? doc.loops : [])
      .filter(e => e && SAFE_ID_RE.test(e.id) && SAFE_BUILTIN_BGM_RE.test(e.file))
      .map(e => ({ ...e, source: 'builtin', url: `/assets/bgm/${e.file}` }));
  } catch {
    return [];
  }
}

function rhythmSidecarPath(dir, id) {
  return path.join(dir, `${id}.rhythm.json`);
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function ensureUserBgmTrackRhythm(dir, track) {
  if (!track || (track.rhythm && fs.existsSync(rhythmSidecarPath(dir, track.id)))) return { track, updated: false };
  const sidecar = rhythmSidecarPath(dir, track.id);
  let full = readJsonSafe(sidecar);
  if (!full) {
    const wavPath = path.join(dir, track.file);
    if (!fs.existsSync(wavPath)) return { track, updated: false };
    try {
      const parsed = parseWav(fs.readFileSync(wavPath));
      if (!parsed || !parsed.sr || !parsed.samples.length) return { track, updated: false };
      full = analyzeAudioRhythm(parsed.samples, parsed.sr, { isVoiceUpload: false });
      if (full) atomicWriteJson(sidecar, full);
    } catch {
      return { track, updated: false };
    }
  }
  const rhythm = full ? rhythmSummaryOf({ ...full, source: 'user-bgm', label: track.name || track.id }) : null;
  if (!rhythm) return { track, updated: false };
  return { track: { ...track, rhythm }, updated: true };
}

function readUserBgmManifest(cfg) {
  const dir = userBgmDir(cfg);
  const manPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manPath)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(manPath, 'utf8'));
    const list = Array.isArray(raw?.tracks) ? raw.tracks : [];
    const valid = list.filter(t => t && SAFE_ID_RE.test(t.id) && SAFE_WAV_RE.test(t.file) && fs.existsSync(path.join(dir, t.file)));
    let dirty = false;
    const enriched = valid.map(t => {
      const res = ensureUserBgmTrackRhythm(dir, t);
      if (res.updated) dirty = true;
      return res.track;
    });
    if (dirty) {
      try { atomicWriteJson(manPath, { version: 1, tracks: enriched }); } catch {}
    }
    return enriched;
  } catch {
    return [];
  }
}

export function listBgmLibrary(cfg, { ownerId = null, isAdmin = false } = {}) {
  const builtin = readBuiltinBgmCatalog();
  const user = readUserBgmManifest(cfg)
    .filter(t => !ownerId || isAdmin || t.ownerId === ownerId)
    .map(t => ({
      ...t,
      source: 'user',
      url: `/user-bgm/${t.file}`,
    }));
  return { builtin, user };
}

export function getUserBgmTrack(cfg, id, { ownerId = null, isAdmin = false } = {}) {
  const cleanId = String(id || '').trim();
  if (!SAFE_ID_RE.test(cleanId)) return null;
  return listBgmLibrary(cfg, { ownerId, isAdmin }).user.find(t => t.id === cleanId) || null;
}

export async function ingestUserBgm(cfg, { buffer, originalName = 'bgm.mp3', name = '', mime = '', ownerId = null } = {}) {
  const ext = assertValidAudioUpload({ buffer, originalName, mime });
  const baseLabel = String(name || path.basename(String(originalName || ''), path.extname(String(originalName || ''))) || 'Nhạc nền tải lên')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const id = `u-bgm-${slugifyName(baseLabel)}-${crypto.randomBytes(3).toString('hex')}`;
  const file = `${id}.wav`;
  const dir = userBgmDir(cfg);
  fs.mkdirSync(dir, { recursive: true });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'delyai-bgm-'));
  const tmpIn = path.join(tmpDir, `input${ext}`);
  const destWav = path.join(dir, file);
  const sidecarPath = rhythmSidecarPath(dir, id);
  try {
    fs.writeFileSync(tmpIn, buffer);
    await runFfmpegTranscode(cfg?.ffmpeg, [
      '-i', tmpIn,
      '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_s16le', '-t', String(MAX_USER_BGM_SECONDS),
      destWav,
    ]);
    const parsed = parseWav(fs.readFileSync(destWav));
    if (!parsed || !parsed.samples.length) {
      throw Object.assign(new Error('Tệp nhạc nền không có dữ liệu âm thanh hợp lệ.'), { status: 400 });
    }
    const dur = +(parsed.samples.length / parsed.sr).toFixed(3);
    if (dur < 0.5) {
      throw Object.assign(new Error('Nhạc nền quá ngắn (tối thiểu 0.5 giây).'), { status: 400 });
    }
    const rhythmFull = analyzeAudioRhythm(parsed.samples, parsed.sr, { isVoiceUpload: false });
    if (rhythmFull) {
      atomicWriteJson(sidecarPath, rhythmFull);
    }
    const rhythm = rhythmFull
      ? rhythmSummaryOf({ ...rhythmFull, source: 'user-bgm', label: baseLabel || id })
      : null;
    const tracks = readUserBgmManifest(cfg);
    const entry = {
      id,
      file,
      name: baseLabel || id,
      originalName: String(originalName || file).slice(0, 120),
      dur,
      sr: parsed.sr,
      ...(ownerId ? { ownerId } : {}),
      ...(rhythm ? { rhythm } : {}),
      addedAt: new Date().toISOString(),
    };
    tracks.unshift(entry);
    atomicWriteJson(path.join(dir, 'manifest.json'), { version: 1, tracks });
    const lib = listBgmLibrary(cfg, { ownerId, isAdmin: !ownerId });
    return { track: { ...entry, source: 'user', url: `/user-bgm/${file}` }, ...lib };
  } catch (err) {
    try { if (fs.existsSync(destWav)) fs.unlinkSync(destWav); } catch {}
    try { if (fs.existsSync(sidecarPath)) fs.unlinkSync(sidecarPath); } catch {}
    throw err;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

export function deleteUserBgm(cfg, id, { ownerId = null, isAdmin = false } = {}) {
  const cleanId = String(id || '').trim();
  if (!SAFE_ID_RE.test(cleanId)) {
    throw Object.assign(new Error('Mã nhạc nền không hợp lệ.'), { status: 400 });
  }
  const dir = userBgmDir(cfg);
  const existing = readUserBgmManifest(cfg);
  const target = existing.find(t => t.id === cleanId);
  const wavPath = path.join(dir, `${cleanId}.wav`);
  const sidecarPath = rhythmSidecarPath(dir, cleanId);
  if (!target && !fs.existsSync(wavPath)) {
    throw Object.assign(new Error('Không tìm thấy nhạc nền cần xóa.'), { status: 404 });
  }
  if (ownerId && !isAdmin && target?.ownerId !== ownerId) {
    throw Object.assign(new Error('Bạn không có quyền xóa nhạc nền này.'), { status: 403 });
  }
  const next = existing.filter(t => t.id !== cleanId);
  if (fs.existsSync(wavPath)) {
    try { fs.unlinkSync(wavPath); } catch {}
  }
  if (fs.existsSync(sidecarPath)) {
    try { fs.unlinkSync(sidecarPath); } catch {}
  }
  atomicWriteJson(path.join(dir, 'manifest.json'), { version: 1, tracks: next });
  return { removed: cleanId, ...listBgmLibrary(cfg, { ownerId, isAdmin }) };
}

/** Split mono samples into natural spoken segments [start, end] using energy + pause gaps. */
export function detectSpeechSegments(
  samples,
  sr,
  { minSilenceMs = 350, thresholdRatio = 0.018, minSegDur = 1.1, maxSegDur = 7.2 } = {}
) {
  const totalDur = samples && sr ? +(samples.length / sr).toFixed(3) : 0;
  if (!samples || !samples.length || !(sr > 0) || totalDur <= 0.1) return [];

  const winMs = 20;
  const win = Math.max(1, Math.round((sr * winMs) / 1000));
  const nw = Math.floor(samples.length / win);
  if (nw < 3) {
    return [{ index: 0, id: 'u1', start: 0, end: totalDur, d: totalDur, text: '[Đoạn thoại 1]' }];
  }

  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  const thr = Math.max(peak * thresholdRatio, 1.8e-4);
  const rms = new Float32Array(nw);
  for (let w = 0; w < nw; w++) {
    let s = 0;
    const baseOff = w * win;
    for (let k = 0; k < win; k++) {
      const v = samples[baseOff + k];
      s += v * v;
    }
    rms[w] = Math.sqrt(s / win);
  }

  const minSilWins = Math.max(2, Math.round(minSilenceMs / winMs));
  const rawSpans = [];
  let inSpeech = false;
  let segStartW = 0;
  let silentRun = 0;

  for (let w = 0; w < nw; w++) {
    if (rms[w] >= thr) {
      if (!inSpeech) {
        inSpeech = true;
        segStartW = w;
      }
      silentRun = 0;
    } else if (inSpeech) {
      silentRun++;
      if (silentRun >= minSilWins) {
        const endW = w - silentRun + 1;
        rawSpans.push([(segStartW * win) / sr, (endW * win) / sr]);
        inSpeech = false;
        silentRun = 0;
      }
    }
  }
  if (inSpeech) {
    let endW = nw;
    while (endW > segStartW && rms[endW - 1] < thr) endW--;
    rawSpans.push([(segStartW * win) / sr, Math.min(totalDur, (endW * win) / sr)]);
  }

  if (!rawSpans.length) {
    return [{ index: 0, id: 'u1', start: 0, end: totalDur, d: totalDur, text: '[Đoạn thoại 1]' }];
  }

  // Gently merge tiny stray bursts (<0.5s) or adjacent segments when combined <= maxSegDur and close
  const merged = [];
  for (const span of rawSpans) {
    const [s, e] = span;
    if (e - s < 0.08) continue;
    const prev = merged[merged.length - 1];
    if (prev && ((e - s < 0.48 && s - prev[1] < 0.9) || (prev[1] - prev[0] < minSegDur && e - prev[0] <= maxSegDur && s - prev[1] < 0.8))) {
      prev[1] = e;
    } else {
      merged.push([s, e]);
    }
  }
  if (!merged.length) merged.push(rawSpans[0]);

  // Split segments longer than maxSegDur at lowest RMS valley near midpoint
  const finalSpans = [];
  const queue = [...merged];
  while (queue.length) {
    const [s, e] = queue.shift();
    if (e - s <= maxSegDur) {
      finalSpans.push([s, e]);
      continue;
    }
    const targetSec = (s + e) * 0.5;
    const loW = Math.max(0, Math.floor(((s + (e - s) * 0.3) * sr) / win));
    const hiW = Math.min(nw - 1, Math.ceil(((s + (e - s) * 0.7) * sr) / win));
    let bestW = Math.floor((targetSec * sr) / win);
    let minVal = Infinity;
    for (let w = loW; w <= hiW; w++) {
      if (rms[w] < minVal) { minVal = rms[w]; bestW = w; }
    }
    const mid = +((bestW * win) / sr).toFixed(3);
    if (mid > s + 0.5 && e - mid > 0.5) {
      queue.unshift([mid, e]);
      queue.unshift([s, mid]);
    } else {
      finalSpans.push([s, e]);
    }
  }

  // Pad 35ms head/tail cleanly without overlapping neighbors
  const out = [];
  for (let i = 0; i < finalSpans.length; i++) {
    const prevEnd = i > 0 ? out[i - 1].end : 0;
    const nextStart = i + 1 < finalSpans.length ? finalSpans[i + 1][0] : totalDur;
    const start = +Math.max(prevEnd, finalSpans[i][0] - 0.035).toFixed(3);
    const end = +Math.min(totalDur, nextStart - (i + 1 < finalSpans.length ? 0.01 : 0), finalSpans[i][1] + 0.045).toFixed(3);
    const dur = +Math.max(0.15, end - start).toFixed(3);
    out.push({
      index: out.length,
      id: `u${out.length + 1}`,
      start,
      end: +(start + dur).toFixed(3),
      d: dur,
      text: `[Đoạn thoại ${out.length + 1}]`,
    });
  }
  return out;
}

/** Group word-level STT timestamps into clean, readable segments (1.2-7s) with relative syllables. */
export function groupWordsIntoSegments(words = [], utterances = [], totalDur = 0, { maxSegDur = 6.8, maxWords = 18 } = {}) {
  const cleanWords = (Array.isArray(words) ? words : []).filter(w => w && w.t1 > w.t0);
  if (!cleanWords.length) return [];
  const durCap = Math.max(totalDur || 0, cleanWords[cleanWords.length - 1].t1);

  // Use STT utterance breaks when present, then refine long utterances by punctuation / pause / duration
  const candidateGroups = [];
  const srcGroups = (Array.isArray(utterances) && utterances.length && utterances.every(u => Array.isArray(u.words) && u.words.length))
    ? utterances.map(u => u.words)
    : [cleanWords];

  for (const grp of srcGroups) {
    let cur = [];
    for (let i = 0; i < grp.length; i++) {
      const w = grp[i];
      cur.push(w);
      const next = grp[i + 1];
      const segDur = w.t1 - cur[0].t0;
      const pauseToNext = next ? next.t0 - w.t1 : 0;
      const endsSentence = /[.!?…]$/.test(w.punctuated || w.w || '');
      const endsClause = /[,;:]$/.test(w.punctuated || w.w || '');
      const shouldSplit = !next
        || pauseToNext >= 0.42
        || (endsSentence && cur.length >= 4 && segDur >= 1.1)
        || (endsClause && segDur >= 4.2 && cur.length >= 8)
        || segDur >= maxSegDur
        || cur.length >= maxWords;
      if (shouldSplit) {
        candidateGroups.push(cur);
        cur = [];
      }
    }
    if (cur.length) candidateGroups.push(cur);
  }

  // Merge ultra-short (<0.9s) orphan tail segments cleanly
  const merged = [];
  for (const g of candidateGroups) {
    const dur = g[g.length - 1].t1 - g[0].t0;
    const prev = merged[merged.length - 1];
    if (prev && dur < 0.9 && (g[g.length - 1].t1 - prev[0].t0) <= maxSegDur && prev.length + g.length <= maxWords + 4) {
      prev.push(...g);
    } else {
      merged.push([...g]);
    }
  }

  const out = [];
  for (let i = 0; i < merged.length; i++) {
    const grp = merged[i];
    const prevEnd = i > 0 ? out[i - 1].end : 0;
    const nextStart = i + 1 < merged.length ? merged[i + 1][0].t0 : durCap;
    const rawStart = Math.max(prevEnd, grp[0].t0 - 0.03);
    const rawEnd = Math.min(durCap, i + 1 < merged.length ? nextStart - 0.01 : Math.min(durCap, grp[grp.length - 1].t1 + 0.05));
    const start = +rawStart.toFixed(3);
    const end = +Math.max(start + 0.15, rawEnd).toFixed(3);
    const d = +(end - start).toFixed(3);
    const text = grp.map(w => w.punctuated || w.w).join(' ').replace(/\s+([,.!?;:])/g, '$1').trim();
    const syl = grp.map(w => {
      const t0 = +Math.max(0, Math.min(d - 0.02, w.t0 - start)).toFixed(3);
      const t1 = +Math.max(t0 + 0.02, Math.min(d, w.t1 - start)).toFixed(3);
      return { c: w.punctuated || w.w, t0, t1 };
    });
    const relWords = grp.map(w => ({
      w: w.w,
      t0: +Math.max(0, w.t0 - start).toFixed(3),
      t1: +Math.max(0.02, w.t1 - start).toFixed(3),
    }));
    out.push({
      index: i,
      id: `u${i + 1}`,
      start,
      end,
      d,
      text,
      syl,
      sylSrc: 'deepgram',
      _relWords: relWords,
    });
  }
  return out;
}

/** Map manual or edited transcript text across fixed audio segments and re-align syllable clocks. */
export function applyManualTranscriptToSegments(segments = [], transcript = '', totalDur = 0) {
  const segs = Array.isArray(segments) ? segments : [];
  if (!segs.length) return [];
  const raw = String(transcript || '').replace(/\r\n/g, '\n').trim();
  if (!raw) return segs.map(s => ({ ...s }));

  const lines = raw.split(/\n+/).map(x => x.trim()).filter(Boolean);
  let assignedTexts = [];
  if (lines.length === segs.length) {
    assignedTexts = lines;
  } else {
    const sentences = raw.split(/(?<=[.!?…])\s+|\n+/).map(x => x.trim()).filter(Boolean);
    if (sentences.length === segs.length) {
      assignedTexts = sentences;
    } else {
      // Distribute words proportionally to segment duration
      const tokens = raw.split(/\s+/).filter(Boolean);
      const totalSegDur = segs.reduce((acc, s) => acc + Math.max(0.2, +s.d || 1), 0);
      let cursor = 0;
      for (let i = 0; i < segs.length; i++) {
        if (i === segs.length - 1) {
          assignedTexts.push(tokens.slice(cursor).join(' '));
          break;
        }
        const remSegs = segs.length - i;
        const share = Math.round((Math.max(0.2, +segs[i].d || 1) / totalSegDur) * tokens.length);
        const take = Math.max(tokens.length - cursor >= remSegs ? 1 : 0, Math.min(tokens.length - cursor - (remSegs - 1), share));
        assignedTexts.push(tokens.slice(cursor, cursor + take).join(' '));
        cursor += take;
      }
    }
  }

  return segs.map((seg, i) => {
    const nextText = (assignedTexts[i] || seg.text || `[Đoạn thoại ${i + 1}]`).trim();
    const d = Math.max(0.15, +(seg.d ?? (seg.end - seg.start)) || 1);
    let syl;
    let sylSrc = seg.sylSrc || 'off';
    if (Array.isArray(seg._relWords) && seg._relWords.length) {
      const aligned = alignSyllables(nextText, seg._relWords, d);
      if (aligned.length) {
        syl = aligned.map(({ c, t0, t1, m }) => ({ c, t0, t1, ...(!m ? { approx: true } : {}) }));
        sylSrc = 'deepgram';
      }
    }
    if (!syl) {
      const toks = syllables(nextText);
      syl = fillGaps(toks.map(c => ({ c, t0: null, t1: null })), d).map(s => ({ ...s, approx: true }));
      sylSrc = 'interpolated';
    }
    return {
      ...seg,
      end: Math.min(totalDur || Infinity, seg.end),
      d,
      text: nextText,
      say: nextText,
      syl,
      sylSrc,
    };
  });
}

/** Slice uploaded-vo.wav into vo-01.wav..vo-NN.wav in outDir with 4ms edge fades to avoid clicks. */
export function sliceVoSegmentsToDir(sourceWavPath, segments = [], outDir) {
  const buf = fs.readFileSync(sourceWavPath);
  const parsed = parseWav(buf);
  if (!parsed || !parsed.samples.length) {
    throw Object.assign(new Error('Không đọc được dữ liệu WAV giọng đọc.'), { status: 400 });
  }
  fs.mkdirSync(outDir, { recursive: true });
  const { samples, sr } = parsed;
  const fadeSamples = Math.max(1, Math.round(sr * 0.004));
  const out = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const s0 = Math.max(0, Math.min(samples.length - 1, Math.round(seg.start * sr)));
    const s1 = Math.max(s0 + Math.round(sr * 0.05), Math.min(samples.length, Math.round(seg.end * sr)));
    const slice = Float32Array.from(samples.subarray(s0, s1));
    const fi = Math.min(fadeSamples, Math.floor(slice.length / 4));
    for (let k = 0; k < fi; k++) {
      const gain = k / fi;
      slice[k] *= gain;
      slice[slice.length - 1 - k] *= gain;
    }
    const fileName = `vo-${String(i + 1).padStart(2, '0')}.wav`;
    fs.writeFileSync(path.join(outDir, fileName), encodeWav(slice, sr));
    const exactDur = +(slice.length / sr).toFixed(3);
    const { _relWords, ...cleanSeg } = seg;
    const fallbackToks = syllables(cleanSeg.text || '');
    const syl = Array.isArray(cleanSeg.syl) && cleanSeg.syl.length
      ? cleanSeg.syl
      : fillGaps(fallbackToks.map(c => ({ c, t0: null, t1: null })), exactDur).map(s => ({ ...s, approx: true }));
    out.push({
      ...cleanSeg,
      index: i,
      id: `u${i + 1}`,
      file: `vo/${fileName}`,
      d: exactDur,
      end: +(seg.start + exactDur).toFixed(3),
      say: cleanSeg.text,
      syl,
      sylSrc: cleanSeg.sylSrc || 'interpolated',
      ...(Array.isArray(_relWords) ? { relWords: _relWords } : {}),
    });
  }
  return out;
}

export async function ingestCustomVo(
  cfg,
  { buffer, originalName = 'voiceover.mp3', mime = '', transcript = '' } = {},
  targetDir,
  { id = null, transcribeFn = null, maxDurationSec = MAX_CUSTOM_VO_SECONDS, ownerId = null, language = '' } = {}
) {
  const ext = assertValidAudioUpload({ buffer, originalName, mime });
  const effectiveMax = Number.isFinite(Number(maxDurationSec)) && Number(maxDurationSec) > 0
    ? Math.min(MAX_CUSTOM_VO_SECONDS, Number(maxDurationSec))
    : MAX_CUSTOM_VO_SECONDS;
  fs.mkdirSync(targetDir, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'delyai-vo-'));
  const tmpIn = path.join(tmpDir, `input${ext}`);
  const destWav = path.join(targetDir, 'uploaded-vo.wav');
  const rhythmPath = path.join(targetDir, 'vo-rhythm.json');

  try {
    fs.writeFileSync(tmpIn, buffer);
    await runFfmpegTranscode(cfg?.ffmpeg, [
      '-i', tmpIn,
      '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_s16le', '-t', String(Math.ceil(effectiveMax + 2)),
      destWav,
    ]);
    const parsed = parseWav(fs.readFileSync(destWav));
    if (!parsed || !parsed.samples.length) {
      throw Object.assign(new Error('Tệp giọng đọc không có âm thanh hợp lệ.'), { status: 400 });
    }
    const totalDur = +(parsed.samples.length / parsed.sr).toFixed(3);
    if (totalDur < 0.5) {
      throw Object.assign(new Error('Giọng đọc quá ngắn (tối thiểu 0.5 giây).'), { status: 400 });
    }
    if (totalDur > effectiveMax + 0.5) {
      const isPlanCap = effectiveMax < MAX_CUSTOM_VO_SECONDS;
      throw Object.assign(
        new Error(
          isPlanCap
            ? `Giọng đọc tải lên dài ${Math.round(totalDur)}s, vượt giới hạn ${effectiveMax}s của gói Free. Vui lòng cắt ngắn ≤ ${effectiveMax}s hoặc nâng cấp từ Creator Pass (tối đa ${MAX_CUSTOM_VO_SECONDS}s).`
            : `Giọng đọc tải lên vượt quá giới hạn tối đa ${effectiveMax}s. Vui lòng cắt ngắn ≤ ${effectiveMax}s trước khi tải lên.`
        ),
        {
          status: isPlanCap ? 403 : 400,
          code: isPlanCap ? 'DURATION_LOCKED_FREE' : 'VO_TOO_LONG',
          maxDurationSec: effectiveMax,
          duration: totalDur,
        }
      );
    }

    let segments = [];
    let sttSrc = 'silence';
    let warning = '';

    const canStt = typeof transcribeFn === 'function' || sttOn(cfg);
    const sttLanguage = /^(?:en|vi)\b/i.test(String(language || '').trim())
      ? String(language).trim().toLowerCase().slice(0, 2)
      : '';
    const sttCfg = sttLanguage && sttLanguage !== cfg?.deepgram?.language
      ? { ...cfg, deepgram: { ...cfg.deepgram, language: sttLanguage } }
      : cfg;
    if (canStt) {
      try {
        const stt = typeof transcribeFn === 'function'
          ? await transcribeFn(destWav)
          : await transcribeFullAudio(sttCfg, destWav);
        if (stt && Array.isArray(stt.words) && stt.words.length) {
          segments = groupWordsIntoSegments(stt.words, stt.utterances || [], totalDur);
          if (segments.length) sttSrc = 'deepgram';
        }
      } catch (err) {
        warning = `Không nhận dạng được lời tự động (${err.message}); đã tách đoạn theo khoảng lặng.`;
      }
    } else {
      warning = 'Chưa cấu hình DEEPGRAM_KEY nên đã tự tách đoạn theo khoảng lặng; bạn có thể dán hoặc sửa lời phụ đề.';
    }

    if (!segments.length) {
      segments = detectSpeechSegments(parsed.samples, parsed.sr);
      sttSrc = 'silence';
    }

    if (String(transcript || '').trim()) {
      segments = applyManualTranscriptToSegments(segments, transcript, totalDur);
    }

    const sliced = sliceVoSegmentsToDir(destWav, segments, targetDir);
    const fullTranscript = String(transcript || '').trim() || sliced.map(s => s.text).join(' ').trim();
    const label = String(originalName || 'voiceover').slice(0, 120);
    const rhythmFull = analyzeAudioRhythm(parsed.samples, parsed.sr, { segments: sliced, isVoiceUpload: true });
    if (rhythmFull) {
      atomicWriteJson(rhythmPath, rhythmFull);
    }
    const rhythm = rhythmFull
      ? rhythmSummaryOf({ ...rhythmFull, source: 'custom-vo-bgm', label })
      : null;
    const record = {
      id: id || `vo-${crypto.randomBytes(4).toString('hex')}`,
      ...(ownerId ? { ownerId } : {}),
      originalName: label,
      file: 'vo/uploaded-vo.wav',
      duration: totalDur,
      sr: parsed.sr,
      sttSrc,
      ...(warning ? { warning } : {}),
      transcript: fullTranscript,
      segments: sliced,
      ...(rhythm ? { rhythm } : {}),
      createdAt: new Date().toISOString(),
    };
    atomicWriteJson(path.join(targetDir, 'custom-vo.json'), record);
    return record;
  } catch (err) {
    try { fs.rmSync(destWav, { force: true }); } catch {}
    try { fs.rmSync(rhythmPath, { force: true }); } catch {}
    throw err;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

/** Backfill rhythm analysis on an already-uploaded project Custom VO when missing on disk. */
export function ensureCustomVoRhythm(projectDir, customVo = null) {
  if (!projectDir) return customVo;
  const voDir = path.join(projectDir, 'vo');
  const wavPath = path.join(voDir, 'uploaded-vo.wav');
  const metaPath = path.join(voDir, 'custom-vo.json');
  const rhythmPath = path.join(voDir, 'vo-rhythm.json');
  const baseVo = customVo || readJsonSafe(metaPath);
  if (!baseVo || !fs.existsSync(wavPath)) return baseVo;
  if (baseVo.rhythm && fs.existsSync(rhythmPath)) return baseVo;

  let full = readJsonSafe(rhythmPath);
  if (!full) {
    try {
      const parsed = parseWav(fs.readFileSync(wavPath));
      if (!parsed || !parsed.sr || !parsed.samples.length) return baseVo;
      full = analyzeAudioRhythm(parsed.samples, parsed.sr, {
        segments: Array.isArray(baseVo.segments) ? baseVo.segments : null,
        isVoiceUpload: true,
      });
      if (full) atomicWriteJson(rhythmPath, full);
    } catch {
      return baseVo;
    }
  }
  const rhythm = full
    ? rhythmSummaryOf({ ...full, source: 'custom-vo-bgm', label: baseVo.originalName || 'Giọng đọc tải lên' })
    : null;
  if (!rhythm) return baseVo;
  const next = { ...baseVo, rhythm };
  if (fs.existsSync(metaPath)) {
    try {
      const diskMeta = readJsonSafe(metaPath);
      if (diskMeta) atomicWriteJson(metaPath, { ...diskMeta, rhythm });
    } catch {}
  }
  return next;
}

export function updateCustomVoTranscript(targetDir, transcript = '') {
  const metaFile = path.join(targetDir, 'custom-vo.json');
  if (!fs.existsSync(metaFile)) {
    throw Object.assign(new Error('Không tìm thấy dữ liệu giọng đọc đã tải lên.'), { status: 404 });
  }
  const cur = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  const hydrated = (cur.segments || []).map(s => ({
    ...s,
    ...(Array.isArray(s.relWords) ? { _relWords: s.relWords } : {}),
  }));
  const nextSegs = applyManualTranscriptToSegments(hydrated, transcript, cur.duration).map(({ _relWords, ...rest }) => rest);
  const next = {
    ...cur,
    transcript: String(transcript || '').trim() || nextSegs.map(s => s.text).join(' ').trim(),
    segments: nextSegs,
    updatedAt: new Date().toISOString(),
  };
  atomicWriteJson(metaFile, next);
  return next;
}

export function readStagedVoOwner(cfg, stagedId) {
  const cleanId = String(stagedId || '').trim();
  if (!SAFE_ID_RE.test(cleanId)) return null;
  const metaFile = path.join(userVoStagingDir(cfg), cleanId, 'custom-vo.json');
  const parsed = readJsonSafe(metaFile);
  return parsed?.ownerId || null;
}

export function pruneStaleVoStaging(cfg, maxAgeMs = 24 * 3600_000, nowMs = Date.now()) {
  const root = userVoStagingDir(cfg);
  if (!fs.existsSync(root)) return 0;
  let removed = 0;
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const ent of entries) {
    if (!ent.isDirectory() || !SAFE_ID_RE.test(ent.name)) continue;
    const sub = path.join(root, ent.name);
    const metaFile = path.join(sub, 'custom-vo.json');
    let mtimeMs = 0;
    try {
      const target = fs.existsSync(metaFile) ? metaFile : sub;
      mtimeMs = fs.statSync(target).mtimeMs || 0;
    } catch {
      continue;
    }
    if (mtimeMs > 0 && nowMs - mtimeMs >= maxAgeMs) {
      try {
        fs.rmSync(sub, { recursive: true, force: true });
        removed++;
      } catch {
        // ignore cleanup error
      }
    }
  }
  return removed;
}

export function attachStagedCustomVoToProject(cfg, stagedId, projectDir, { transcript = undefined } = {}) {
  const cleanId = String(stagedId || '').trim();
  if (!SAFE_ID_RE.test(cleanId)) {
    throw Object.assign(new Error('Mã giọng đọc tạm không hợp lệ.'), { status: 400 });
  }
  const srcDir = path.join(userVoStagingDir(cfg), cleanId);
  const srcMeta = path.join(srcDir, 'custom-vo.json');
  if (!fs.existsSync(srcMeta)) {
    throw Object.assign(new Error('Không tìm thấy tệp giọng đọc đã tải lên (có thể đã hết hạn).'), { status: 404 });
  }
  const dstDir = path.join(projectDir, 'vo');
  fs.mkdirSync(dstDir, { recursive: true });
  for (const name of fs.readdirSync(srcDir)) {
    fs.copyFileSync(path.join(srcDir, name), path.join(dstDir, name));
  }
  let record = JSON.parse(fs.readFileSync(path.join(dstDir, 'custom-vo.json'), 'utf8'));
  if (transcript !== undefined && String(transcript).trim() !== String(record.transcript || '').trim()) {
    record = updateCustomVoTranscript(dstDir, String(transcript));
  }
  try { fs.rmSync(srcDir, { recursive: true, force: true }); } catch {}
  return record;
}

/** Lock narrative utterances to uploaded custom VO segments while keeping LLM visual beats & roles. */
export function lockCustomVoNarrative(rawParsed = {}, customVo) {
  const segs = Array.isArray(customVo?.segments) ? customVo.segments : [];
  if (!segs.length) throw new Error('customVo không có phân đoạn lời đọc.');

  const rawUtts = Array.isArray(rawParsed?.utterances) ? rawParsed.utterances : [];
  const byId = new Map();
  for (const u of rawUtts) {
    if (u && typeof u.id === 'string' && !byId.has(u.id)) byId.set(u.id, u);
  }

  let hasPause = false;
  const lockedUtterances = segs.map((seg, i) => {
    const id = seg.id || `u${i + 1}`;
    const llmHint = byId.get(id) || rawUtts[i] || {};
    const role = BEAT_ROLES.includes(String(llmHint.beatRole || '').trim()) ? String(llmHint.beatRole).trim() : undefined;
    const pause = llmHint.dramaticPause === true && !hasPause ? (hasPause = true, true) : undefined;
    return {
      id,
      sourceId: id,
      text: seg.text,
      say: seg.text,
      deliveryNote: `${seg.start.toFixed(2)}s–${seg.end.toFixed(2)}s (giọng tải lên)`,
      ...(role ? { beatRole: role } : {}),
      ...(pause ? { dramaticPause: true } : {}),
      beatIds: [],
    };
  });

  // Preserve visual beats from LLM or build balanced fallback beats
  let rawBeats = Array.isArray(rawParsed?.beats) ? rawParsed.beats.filter(b => b && (b.claim || b.evidence)) : [];
  if (!rawBeats.length) {
    const beatCount = Math.max(1, Math.min(8, Math.ceil(segs.length / 2)));
    rawBeats = Array.from({ length: beatCount }, (_, idx) => ({
      id: `b${idx + 1}`,
      role: idx === 0 ? 'hook' : idx === beatCount - 1 ? 'resolve' : 'development',
      claim: `Nhịp ${idx + 1}`,
      evidence: 'Hình họa đồng bộ theo lời thu âm thực tế',
      relation: idx === 0 ? 'Mở đầu' : 'Chuyển tiếp theo mạch lời',
      contribution: 'Minh họa đúng trọng tâm lời nói',
      factIds: [],
      utteranceIds: [],
    }));
  }

  // Distribute locked utterance IDs sequentially across beats cleanly without skips/duplicates
  const nU = lockedUtterances.length;
  const nB = rawBeats.length;
  const beats = rawBeats.map((b, bi) => ({
    id: String(b.id || `b${bi + 1}`),
    role: String(b.role || (bi === 0 ? 'hook' : 'development')),
    claim: String(b.claim || '').trim() || `Nhịp ${bi + 1}`,
    evidence: String(b.evidence || '').trim() || 'Minh họa trực quan theo nội dung đoạn thoại',
    relation: String(b.relation || '').trim(),
    contribution: String(b.contribution || '').trim(),
    factIds: Array.isArray(b.factIds) ? b.factIds : [],
    utteranceIds: [],
  }));

  // Map LLM beat preferences while forcing strictly monotonic partitioning
  const uttToBeat = new Array(nU).fill(-1);
  const beatIndexById = new Map(beats.map((b, idx) => [b.id, idx]));
  for (let bIdx = 0; bIdx < rawBeats.length; bIdx++) {
    for (const uid of (rawBeats[bIdx].utteranceIds || [])) {
      const ui = lockedUtterances.findIndex(u => u.id === uid);
      if (ui >= 0 && uttToBeat[ui] === -1) uttToBeat[ui] = bIdx;
    }
  }
  // Ensure every beat gets at least one utterance if nU >= nB, and monotonically fill unassigned
  let lastAssigned = 0;
  for (let ui = 0; ui < nU; ui++) {
    const pref = uttToBeat[ui];
    let target;
    if (pref >= lastAssigned && pref < nB) target = pref;
    else target = Math.min(nB - 1, Math.floor((ui * nB) / nU));
    target = Math.max(lastAssigned, Math.min(nB - 1, target));
    uttToBeat[ui] = target;
    lastAssigned = target;
    const beatObj = beats[target];
    beatObj.utteranceIds.push(lockedUtterances[ui].id);
    lockedUtterances[ui].beatIds = [beatObj.id];
  }
  const nonEmptyBeats = beats.filter(b => b.utteranceIds.length > 0);
  // Guarantee final beatIds match existing beat IDs
  const validBeatIds = new Set(nonEmptyBeats.map(b => b.id));
  for (const u of lockedUtterances) {
    if (!u.beatIds.length || !validBeatIds.has(u.beatIds[0])) {
      u.beatIds = [nonEmptyBeats[0].id];
    }
  }
  // Remove unknown beat IDs gracefully
  for (const u of lockedUtterances) {
    u.beatIds = u.beatIds.filter(bid => validBeatIds.has(bid));
  }

  return {
    version: 4,
    audience: String(rawParsed?.audience || 'Người xem quan tâm nội dung').trim(),
    viewerQuestion: String(rawParsed?.viewerQuestion || '').trim(),
    takeaway: String(rawParsed?.takeaway || '').trim() || lockedUtterances[0].text,
    narration: 'voiceover',
    voiceFraction: 0.9,
    facts: Array.isArray(rawParsed?.facts) ? rawParsed.facts : [],
    unknowns: Array.isArray(rawParsed?.unknowns) ? rawParsed.unknowns : [],
    script: lockedUtterances.map(u => u.text).join(' '),
    utterances: lockedUtterances,
    beats: nonEmptyBeats,
    ending: rawParsed?.ending && typeof rawParsed.ending === 'object'
      ? rawParsed.ending
      : { form: 'callback', reason: 'Kết thúc cùng câu chốt của bản thu âm.' },
    reviewIssues: [],
  };
}
