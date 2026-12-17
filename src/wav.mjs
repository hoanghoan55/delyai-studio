/* Đọc/ghi WAV, cắt lặng đầu-cuối và chuẩn hóa mức giọng đọc — thuần Node, không cần ffmpeg. */

/** @returns {{samples:Float32Array, sr:number}|null} mono float; null nếu không phải WAV PCM/float. */
export function parseWav(buf) {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let o = 12, fmt = null, data = null;
  while (o + 8 <= buf.length) {
    const id = buf.toString('ascii', o, o + 4); let sz = buf.readUInt32LE(o + 4); const st = o + 8;
    if (id === 'fmt ') {
      fmt = { tag: buf.readUInt16LE(st), ch: buf.readUInt16LE(st + 2), sr: buf.readUInt32LE(st + 4), bits: buf.readUInt16LE(st + 14) };
      if (fmt.tag === 0xFFFE && sz >= 26) fmt.tag = buf.readUInt16LE(st + 24); // WAVE_FORMAT_EXTENSIBLE
    }
    if (id === 'data') { if (sz === 0xFFFFFFFF || st + sz > buf.length) sz = buf.length - st; data = buf.subarray(st, st + sz); break; }
    o = st + sz + (sz & 1);
  }
  if (!fmt || !data || !fmt.ch) return null;
  const bps = fmt.bits / 8, frames = Math.floor(data.length / (bps * fmt.ch)), out = new Float32Array(frames);
  const rd = (p) => {
    if (fmt.tag === 3 && fmt.bits === 32) return data.readFloatLE(p);
    if (fmt.tag === 3 && fmt.bits === 64) return data.readDoubleLE(p);
    if (fmt.bits === 16) return data.readInt16LE(p) / 32768;
    if (fmt.bits === 24) return data.readIntLE(p, 3) / 8388608;
    if (fmt.bits === 32) return data.readInt32LE(p) / 2147483648;
    if (fmt.bits === 8) return (data[p] - 128) / 128;
    return NaN;
  };
  if (Number.isNaN(rd(0))) return null;
  for (let i = 0; i < frames; i++) { let s = 0; for (let c = 0; c < fmt.ch; c++) s += rd((i * fmt.ch + c) * bps); out[i] = s / fmt.ch; }
  return { samples: out, sr: fmt.sr };
}

export function encodeWav(samples, sr) {
  const n = samples.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, samples[i])); b.writeInt16LE(Math.round(v < 0 ? v * 32768 : v * 32767), 44 + i * 2); }
  return b;
}

export function encodeStereoWav(left, right, sr = 44100) {
  const n = Math.min(left.length, right.length), b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    const vl = Math.max(-1, Math.min(1, left[i]));
    const vr = Math.max(-1, Math.min(1, right[i]));
    b.writeInt16LE(Math.round(vl < 0 ? vl * 32768 : vl * 32767), 44 + i * 4);
    b.writeInt16LE(Math.round(vr < 0 ? vr * 32768 : vr * 32767), 44 + i * 4 + 2);
  }
  return b;
}

/** Compress overly long internal dead pauses (>maxSilenceMs -> keepSilenceMs) for crisp Shorts pacing. */
export function trimInternalSilences(samples, sr, { maxSilenceMs = 130, keepSilenceMs = 70, thresholdRatio = 0.015 } = {}) {
  if (!samples || samples.length < Math.round(sr * 0.2)) return { samples, trimmedSec: 0 };
  const win = Math.max(1, Math.round(sr * 0.01));
  const nw = Math.floor(samples.length / win);
  if (nw < 6) return { samples, trimmedSec: 0 };
  let peak = 0;
  for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]); if (a > peak) peak = a; }
  const thr = Math.max(peak * thresholdRatio, 1.5e-4);
  const rms = new Float32Array(nw);
  for (let w = 0; w < nw; w++) {
    let s = 0;
    for (let i = 0; i < win; i++) { const v = samples[w * win + i]; s += v * v; }
    rms[w] = Math.sqrt(s / win);
  }
  let first = 0, last = nw - 1;
  while (first < nw && rms[first] < thr) first++;
  while (last > first && rms[last] < thr) last--;
  if (first >= last) return { samples, trimmedSec: 0 };

  const maxSilentWins = Math.max(2, Math.floor(maxSilenceMs / 10));
  const keepHalfSamples = Math.max(Math.round(sr * 0.02), Math.round((keepSilenceMs / 1000) * sr * 0.5));
  const xfadeSamples = Math.min(keepHalfSamples, Math.round(sr * 0.008));

  const chunks = [];
  let cursor = 0;
  let w = first;
  while (w <= last) {
    if (rms[w] < thr) {
      let runEnd = w;
      while (runEnd <= last && rms[runEnd] < thr) runEnd++;
      if (runEnd - w > maxSilentWins && runEnd <= last) {
        const silStart = w * win;
        const silEnd = Math.min(samples.length, runEnd * win);
        const keepAEnd = Math.min(silEnd, silStart + keepHalfSamples);
        const keepBStart = Math.max(keepAEnd, silEnd - keepHalfSamples);
        if (keepBStart > keepAEnd + Math.round(sr * 0.02)) {
          chunks.push(samples.subarray(cursor, keepAEnd));
          cursor = keepBStart;
        }
      }
      w = runEnd;
    } else {
      w++;
    }
  }
  if (!chunks.length) return { samples, trimmedSec: 0 };
  chunks.push(samples.subarray(cursor));

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Float32Array(totalLen);
  let pos = 0;
  for (let idx = 0; idx < chunks.length; idx++) {
    const chunk = chunks[idx];
    out.set(chunk, pos);
    if (idx > 0 && xfadeSamples > 2 && chunk.length >= xfadeSamples && pos >= xfadeSamples) {
      for (let k = 0; k < xfadeSamples; k++) {
        const g = k / xfadeSamples;
        out[pos + k] = out[pos - xfadeSamples + k] * (1 - g) + chunk[k] * g;
      }
    }
    pos += chunk.length;
  }
  return { samples: out, trimmedSec: Math.max(0, (samples.length - out.length) / sr) };
}

/**
 * Cắt khoảng lặng đầu/cuối (chừa 30 ms trước, 80 ms sau), fade ngắn, chuẩn hóa RMS ≈ -19 dBFS nhưng đỉnh ≤ -1 dBFS.
 * Với `shortsPacing` (khi không có `dramaticPause`), chừa 18 ms/45 ms và nén khoảng lặng chết nội tại >130 ms.
 */
export function processVoice(samples, sr, { targetRmsDb = -19, peakLimit = 0.891, shortsPacing = false, maxInternalSilenceMs = 130, dramaticPause = false, gentle = false } = {}) {
  const win = Math.max(1, Math.round(sr * .01)), nw = Math.floor(samples.length / win), rms = new Float32Array(nw);
  let peak = 0; for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]); if (a > peak) peak = a; }
  if (peak < 1e-4) throw new Error('Audio TTS gần như im lặng');
  for (let w = 0; w < nw; w++) { let s = 0; for (let i = 0; i < win; i++) { const v = samples[w * win + i]; s += v * v; } rms[w] = Math.sqrt(s / win); }
  const thr = Math.max(peak * .008, 1e-4); let a = 0, b = nw - 1;
  while (a < nw && rms[a] < thr) a++; while (b > a && rms[b] < thr) b--;
  if (a >= nw) throw new Error('Không tìm thấy tiếng nói trong audio TTS');
  const tightPacing = Boolean(shortsPacing && !dramaticPause);
  const headPad = Math.round(sr * (gentle ? (tightPacing ? .032 : .045) : (tightPacing ? .018 : .03)));
  const tailPad = Math.round(sr * (gentle ? (tightPacing ? .085 : .11) : (tightPacing ? .045 : .08)));
  const s0 = Math.max(0, a * win - headPad), s1 = Math.min(samples.length, (b + 1) * win + tailPad);
  let out = Float32Array.from(samples.subarray(s0, s1));
  let trimmedInternalSec = 0;
  if (tightPacing) {
    const trimmed = trimInternalSilences(out, sr, {
      maxSilenceMs: gentle ? Math.max(maxInternalSilenceMs, 300) : maxInternalSilenceMs,
      keepSilenceMs: gentle ? 140 : 70,
    });
    out = trimmed.samples;
    trimmedInternalSec = trimmed.trimmedSec;
  }
  const fi = Math.round(sr * .006), fo = Math.round(sr * (gentle ? (tightPacing ? .035 : .045) : (tightPacing ? .025 : .04)));
  for (let i = 0; i < fi && i < out.length; i++) out[i] *= i / fi;
  for (let i = 0; i < fo && i < out.length; i++) out[out.length - 1 - i] *= i / fo;
  let e = 0, cnt = 0, pk = 0; for (let w = a; w <= b; w++) if (rms[w] >= thr) { e += rms[w] * rms[w]; cnt++; }
  for (let i = 0; i < out.length; i++) { const v = Math.abs(out[i]); if (v > pk) pk = v; }
  const rmsDb = 20 * Math.log10(Math.sqrt(e / Math.max(1, cnt)) + 1e-9);
  const g = Math.min(Math.pow(10, (targetRmsDb - rmsDb) / 20), peakLimit / Math.max(pk, 1e-6));
  for (let i = 0; i < out.length; i++) out[i] *= g;
  return { samples: out, sr, duration: out.length / sr, gainDb: 20 * Math.log10(g), rmsDb, trimmedInternalSec };
}
