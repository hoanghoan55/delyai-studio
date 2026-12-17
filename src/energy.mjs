import fs from 'node:fs';
import path from 'node:path';
import { parseWav } from './wav.mjs';

/**
 * Envelope RMS của GIỌNG ĐỌC (không phải của mix) — thứ mà hình nên thở theo.
 * Đọc từng WAV trong `vo[]` bằng parseWav thuần Node (không ffmpeg: giữ pipeline một runtime),
 * đặt lên lưới `step` giây theo đúng `t` của câu, chuẩn hoá theo phân vị 95 (đỉnh ngẫu nhiên
 * của một câu không được kéo cả video xuống thấp), rồi làm mượt 3 điểm để dùng làm hệ số scale.
 * Trả null khi không đọc được file nào — pipeline vẫn chạy tới MP4, chỉ mất lớp "đập theo giọng".
 */
export function energyEnvelope(vo, dir, { step = .05, dur = 0 } = {}) {
  const list = (vo || []).filter(v => v && v.file && Number.isFinite(+v.t));
  if (!list.length) return null;
  const end = Math.max(+dur || 0, ...list.map(v => +v.t + (+v.d || 0))) + .2;
  const n = Math.max(8, Math.ceil(end / step));
  const rms = new Float32Array(n);
  let files = 0;
  for (const v of list) {
    let buf = null;
    try { buf = fs.readFileSync(path.join(dir, v.file)); } catch { continue; }
    const w = parseWav(buf);
    if (!w || !w.sr || !w.samples.length) continue;
    files++;
    const win = Math.max(1, Math.round(w.sr * step)), base = Math.round((+v.t) / step);
    for (let s = 0; s < w.samples.length; s += win) {
      let acc = 0, cnt = 0;
      for (let i = s; i < Math.min(s + win, w.samples.length); i++) { acc += w.samples[i] * w.samples[i]; cnt++; }
      if (!cnt) continue;
      const k = base + Math.floor(s / win);
      if (k >= 0 && k < n) rms[k] = Math.max(rms[k], Math.sqrt(acc / cnt));
    }
  }
  if (!files) return null;
  const sorted = Float32Array.from(rms).sort();
  const ref = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * .95))] || sorted[sorted.length - 1];
  if (!(ref > 1e-6)) return null;
  const v = new Array(n);
  for (let i = 0; i < n; i++) v[i] = Math.min(1, rms[i] / ref);
  for (let pass = 0; pass < 2; pass++) {
    const p = v.slice();
    for (let i = 0; i < n; i++) v[i] = (p[Math.max(0, i - 1)] + p[i] * 2 + p[Math.min(n - 1, i + 1)]) / 4;
  }
  return { step, n, v: v.map(x => +x.toFixed(4)), at: new Date().toISOString(), files, dur: +(n * step).toFixed(2) };
}
