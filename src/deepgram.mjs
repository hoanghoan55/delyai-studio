import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

/* Đọc LẠI chính giọng đọc ta vừa tổng hợp để lấy ĐỒNG HỒ từng vần.
   Text không phải thứ ta cần (ta đã sở hữu kịch bản) — đo trên file thật cho thấy nova-2 trả
   đồng hồ theo vần tiếng Việt rất sạch ("vật|thể", "vị|trí") nhưng RƠI VẦN ĐẦU của câu
   ("Thế giới…" → "giới…"), nên không được tin transcript: phải căn với lời gốc rồi nội suy chỗ lệch. */

export const sttOn = cfg => !!(cfg.deepgram && cfg.deepgram.key);
const norm = s => String(s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const base = s => norm(s).normalize('NFD').replace(/\p{M}/gu, '');
/** Một token viết thường = một vần tiếng Việt; số/viết tắt tách tiếp theo dấu nối. */
export const syllables = text => String(text || '').normalize('NFC').split(/[\s\-–—/]+/).map(s => s.trim()).filter(Boolean);

/** Căn vần của lời gốc với token có đồng hồ của STT → [{c,t0,t1}] (giây TƯƠNG ĐỐI trong câu).
    DP alignment giống Levenshtein: khớp tuyệt đối > khớp không dấu > thay; khoảng trống nội suy. */
export function alignSyllables(text, words, dur) {
  const A = syllables(text).map(c => ({ c, n: norm(c), b: base(c) })), B = (words || []).map(w => ({ n: norm(w.w), b: base(w.w), t0: w.t0, t1: w.t1 }));
  if (!A.length) return [];
  const eq = (x, y) => x.n && y.n ? (x.n === y.n ? 2 : x.b === y.b ? 1 : 0) : 0;
  const m = A.length, n = B.length, INF = 1e9;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(INF)), op = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  dp[0][0] = 0;
  for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) {
    if (i < m) { const c = dp[i][j] + 1; if (c < dp[i + 1][j]) { dp[i + 1][j] = c; op[i + 1][j] = 1; } }
    if (j < n) { const c = dp[i][j] + 1.2; if (c < dp[i][j + 1]) { dp[i][j + 1] = c; op[i][j + 1] = 2; } }
    if (i < m && j < n) { const s = eq(A[i], B[j]); if (s) { const c = dp[i][j] + (s === 2 ? 0 : .25); if (c < dp[i + 1][j + 1]) { dp[i + 1][j + 1] = c; op[i + 1][j + 1] = 3; } } }
  }
  const out = A.map(o => ({ c: o.c, t0: null, t1: null }));
  let i = m, j = n, matched = 0;
  while (i > 0 || j > 0) {
    const o = op[i][j];
    if (o === 3) { out[i - 1].t0 = B[j - 1].t0; out[i - 1].t1 = B[j - 1].t1; out[i - 1].m = 1; matched++; i--; j--; }
    else if (o === 1) i--;
    else if (o === 2) j--;
    else { i--; j--; }
  }
  const syl = fillGaps(out, dur);
  syl.matched = matched;
  return syl;
}

/** Điền chỗ STT bỏ sót: nội tuyến giữa hai mốc đã khớp, ngoại suy theo bước trung bình ở hai đầu. */
export function fillGaps(syl, dur) {
  const D = +dur > 0 ? +dur : 0, known = syl.map((s, i) => (s.t0 == null ? -1 : i)).filter(i => i >= 0);
  const step = known.length > 1 ? (syl[known[known.length - 1]].t0 - syl[known[0]].t0) / (known[known.length - 1] - known[0]) : D / Math.max(1, syl.length);
  for (let i = 0; i < syl.length; i++) {
    const s = syl[i]; if (s.t0 != null) continue;
    const prev = [...syl.slice(0, i)].map((x, k) => ({ x, k })).filter(o => o.x.t0 != null).pop();
    const next = syl.slice(i + 1).find(x => x.t0 != null);
    if (prev && next) { const gap = (next.t0 - prev.x.t0) / (i + 1 - prev.k); s.t0 = prev.x.t0 + gap * (i - prev.k + 1); s.t1 = s.t0 + Math.min(gap, (next.t0 - prev.x.t0) / 2); }
    else if (prev) { s.t0 = prev.x.t0 + step * (i - prev.k); s.t1 = s.t0 + step * .8; }
    else if (next) { s.t0 = Math.max(0, next.t0 - step * (i + 1)); s.t1 = Math.max(s.t0 + .02, next.t0 - step * i); }
    else { s.t0 = i * step; s.t1 = s.t0 + step * .8; }
  }
  let last = 0;
  for (const s of syl) {
    s.t0 = +Math.min(D, Math.max(last, s.t0)).toFixed(3);
    s.t1 = +Math.min(D, Math.max(s.t0 + .02, s.t1)).toFixed(3);
    last = s.t0;
  }
  const end = syl[syl.length - 1]; if (end && end.t1 > D - .05) end.t1 = +D.toFixed(3);
  return syl;
}

/** Deepgram nova-2/vi kén input hơn TTS của ta tưởng — hai lỗi ĐO được trên file thật:
    · WAV 24 kHz → 200 OK nhưng 0 token; 16 kHz mono thì nhận dạng đúng;
    · processVoice cắt sạch im lặng đầu/đuôi → VAD không bắt được tiếng (0 token); thêm 150 ms đầu +
      300 ms đuôi thì 8/8 vần đúng trên chính clip hỏng.
    Vì vậy đổi định dạng VÀ cộng thêm khoảng lặng; đồng hồ trả về bị dịch đúng PAD_LEAD nên trừ lại. */
const PAD_LEAD = .15, PAD_TAIL = .3;
async function to16kMono(cfg, wavPath) {
  const out = path.join(os.tmpdir(), 'motion-agent-stt-' + crypto.randomBytes(6).toString('hex') + '.wav');
  try {
    await new Promise((res, rej) => {
      const p = spawn(cfg.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', wavPath,
        '-af', `adelay=${Math.round(PAD_LEAD * 1000)}|${Math.round(PAD_LEAD * 1000)},apad=pad_dur=${PAD_TAIL}`,
        '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', out], { windowsHide: true });
      let err = ''; p.stderr.on('data', d => { err += d; });
      p.on('error', e => rej(new Error('ffmpeg không chạy được (' + e.message + ') — pin FFMPEG_PATH trong .env')));
      p.on('close', c => c ? rej(new Error('ffmpeg ' + c + ': ' + err.slice(0, 120))) : res());
    });
    return out;
  } catch (e) { try { fs.unlinkSync(out); } catch { /* chưa tạo file */ } throw e; }
}

export async function transcribeWav(cfg, wavPath, { keepTmp = false } = {}) {
  const d = cfg.deepgram, key = d.key;
  const tmp = await to16kMono(cfg, wavPath);
  const u = new URL(d.url.replace(/\/+$/, '') + '/v1/listen');
  u.searchParams.set('model', d.model); u.searchParams.set('language', d.language);
  u.searchParams.set('smart_format', 'false'); u.searchParams.set('punctuate', 'false');
  u.searchParams.set('utterances', 'false');
  try {
    const r = await fetch(u, { method: 'POST', headers: { Authorization: 'Token ' + key, 'Content-Type': 'audio/wav' }, body: fs.readFileSync(tmp) });
    if (!r.ok) throw new Error('Deepgram ' + r.status + ': ' + (await r.text().catch(() => '')).slice(0, 160));
    const j = await r.json();
    const alt = j?.results?.channels?.[0]?.alternatives?.[0];
    if (!alt) throw new Error('Deepgram không trả alternatives');
    const words = alt.words.map(w => ({ w: w.word, t0: +Math.max(0, w.start - PAD_LEAD).toFixed(3), t1: +Math.max(.02, w.end - PAD_LEAD).toFixed(3) }));
    if (!words.length) throw new Error('Deepgram trả 0 token (audio không nhận dạng được)');
    return { dur: +(j?.metadata?.duration || 0).toFixed(3), words };
  } finally { if (!keepTmp) try { fs.unlinkSync(tmp); } catch { /* đã xoá */ } }
}

/** Transcribe full uploaded voiceover audio with punctuation and utterance boundaries for chunking. */
export async function transcribeFullAudio(cfg, wavPath, { keepTmp = false } = {}) {
  const d = cfg.deepgram, key = d?.key;
  if (!key) throw new Error('Chưa cấu hình DEEPGRAM_KEY');
  const tmp = await to16kMono(cfg, wavPath);
  const u = new URL(d.url.replace(/\/+$/, '') + '/v1/listen');
  u.searchParams.set('model', d.model || 'nova-2');
  u.searchParams.set('language', d.language || 'vi');
  u.searchParams.set('smart_format', 'true');
  u.searchParams.set('punctuate', 'true');
  u.searchParams.set('utterances', 'true');
  u.searchParams.set('utt_split', '0.55');
  try {
    const r = await fetch(u, { method: 'POST', headers: { Authorization: 'Token ' + key, 'Content-Type': 'audio/wav' }, body: fs.readFileSync(tmp) });
    if (!r.ok) throw new Error('Deepgram ' + r.status + ': ' + (await r.text().catch(() => '')).slice(0, 160));
    const j = await r.json();
    const alt = j?.results?.channels?.[0]?.alternatives?.[0];
    if (!alt) throw new Error('Deepgram không trả alternatives');
    const mapWord = w => ({
      w: w.word,
      punctuated: w.punctuated_word || w.word,
      t0: +Math.max(0, w.start - PAD_LEAD).toFixed(3),
      t1: +Math.max(.02, w.end - PAD_LEAD).toFixed(3),
    });
    const words = Array.isArray(alt.words) ? alt.words.map(mapWord) : [];
    const rawUtts = Array.isArray(j?.results?.utterances) ? j.results.utterances : [];
    const utterances = rawUtts.map(utt => ({
      start: +Math.max(0, (utt.start ?? 0) - PAD_LEAD).toFixed(3),
      end: +Math.max(.02, (utt.end ?? 0) - PAD_LEAD).toFixed(3),
      text: String(utt.transcript || '').trim(),
      words: Array.isArray(utt.words) ? utt.words.map(mapWord) : [],
    })).filter(utt => utt.end > utt.start);
    const transcript = String(alt.transcript || utterances.map(x => x.text).join(' ')).trim();
    const dur = +Math.max(0, (j?.metadata?.duration || 0) - PAD_LEAD - PAD_TAIL).toFixed(3);
    if (!words.length) throw new Error('Deepgram trả 0 token (audio không nhận dạng được)');
    return { dur, transcript, utterances, words };
  } finally { if (!keepTmp) try { fs.unlinkSync(tmp); } catch { /* đã xoá */ } }
}

/** Đồng hồ vần cho MỌI câu của project. Không có key / lỗi mạng / kết quả vô lý = nội suy đều,
    pipeline không bao giờ chết vì STT — `approx:true` để log và code cảnh biết mà bớt dựa vào nó. */
export async function analyzeLines(cfg, lines, projectDir, { cacheDir, onProgress = () => {}, concurrency = 3 } = {}) {
  const res = new Array(lines.length); let next = 0, done = 0;
  if (cacheDir) fs.mkdirSync(cacheDir, { recursive: true });
  const worker = async () => {
    for (;;) {
      const i = next++; if (i >= lines.length) return;
      const ln = lines[i], want = syllables(ln.say || ln.text), d = +ln.d || 0;
      const even = () => fillGaps(want.map(c => ({ c, t0: null, t1: null })), d).map(s => ({ ...s, approx: true }));
      if (!sttOn(cfg) || !ln.file) { res[i] = { syl: even(), src: 'off' }; onProgress({ done: ++done, total: lines.length, i, approx: true }); continue; }
      const wav = path.join(projectDir, ln.file);
      if (!fs.existsSync(wav)) { res[i] = { syl: even(), src: 'no-wav' }; onProgress({ done: ++done, total: lines.length, i, approx: true }); continue; }
      const ck = crypto.createHash('sha1').update(fs.readFileSync(wav)).update(JSON.stringify([cfg.deepgram.model, cfg.deepgram.language, ln.say || ln.text])).digest('hex');
      const cf = cacheDir ? path.join(cacheDir, ck + '.json') : null;
      if (cf && fs.existsSync(cf)) { try { res[i] = JSON.parse(fs.readFileSync(cf, 'utf8')); onProgress({ done: ++done, total: lines.length, i, cached: true }); continue; } catch { /* đọc cache hỏng → làm lại */ } }
      try {
        const { words } = await transcribeWav(cfg, wav);
        const all = alignSyllables(ln.say || ln.text, words, d);
        const matched = all.matched || 0;
        /* Đồng hồ CHỈ đáng tin khi phần lớn vần khớp được token của STT; khớp vẹt vài từ rồi nội suy
           cả câu thì thà dùng nội suy đều còn đúng hơn (đo thật: nhập sai câu cho 0 vần khớp). */
        if (!all.length || matched / all.length < .5) throw new Error('chỉ căn được ' + matched + '/' + all.length + ' vần với STT');
        const syl = all.map(({ c, t0, t1, m }) => ({ c, t0, t1, ...(!m ? { approx: true } : {}) }));
        res[i] = { syl, src: 'deepgram', stt: words.length, matched };
        if (cf) fs.writeFileSync(cf, JSON.stringify(res[i]));
      } catch (e) {
        res[i] = { syl: even(), src: 'error', note: String(e.message).slice(0, 160) };
      }
      onProgress({ done: ++done, total: lines.length, i, approx: res[i].syl.some(s => s.approx), note: res[i].note });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, lines.length)) }, worker));
  return res;
}
