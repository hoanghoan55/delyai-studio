import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { launchBrowser, startStaticServer, pageUrl } from './browser.mjs';
import { AUDIO } from './presets.mjs';
import { reviewAudioStems } from './audio-review.mjs';
import { collectMediaAudioCues, mixProjectVideoAudio } from './media-audio-mix.mjs';

function toAlignedFloat32(wavBuf) {
  const dataLen = wavBuf.length - 44;
  if (dataLen <= 0 || dataLen % 4 !== 0) return null;
  if ((wavBuf.byteOffset & 3) === 0) {
    return new Float32Array(wavBuf.buffer, wavBuf.byteOffset + 44, dataLen / 4);
  }
  const copy = Buffer.allocUnsafe(dataLen);
  wavBuf.copy(copy, 0, 44);
  return new Float32Array(copy.buffer, copy.byteOffset, dataLen / 4);
}

/** Synthesize the additive linear pre-export mix stem directly from rendered vo + music + sfx WAVs. */
export function synthesizeAdditiveMix(voEntry, musicEntry, sfxEntry) {
  const entries = [voEntry, musicEntry, sfxEntry];
  if (entries.some(e => !e?.audio?.metrics || e.audio.metrics.master !== 'linear; additive pre-export stems' || !Buffer.isBuffer(e.wavBuf) || e.wavBuf.length <= 44)) {
    return null;
  }
  const hdr = entries[0].wavBuf.subarray(0, 44);
  if (hdr.readUInt16LE(20) !== 3 || hdr.readUInt16LE(34) !== 32) return null;
  const ch = hdr.readUInt16LE(22);
  const sr = hdr.readUInt32LE(24);
  if (!ch || !sr) return null;
  const len = entries[0].wavBuf.length;
  if (entries.some(e => e.wavBuf.length !== len || Buffer.compare(e.wavBuf.subarray(0, 44), hdr) !== 0)) {
    return null;
  }
  const arrays = entries.map(e => toAlignedFloat32(e.wavBuf));
  if (arrays.some(a => !a)) return null;
  const [aVo, aMus, aSfx] = arrays;
  const nFloats = aVo.length;
  const outBuf = Buffer.allocUnsafe(44 + nFloats * 4);
  hdr.copy(outBuf, 0, 0, 44);
  const outFloats = new Float32Array(outBuf.buffer, outBuf.byteOffset + 44, nFloats);
  const totalFrames = Math.floor(nFloats / ch);
  const stepFrames = Math.max(1, Math.floor(sr / 10));
  const windows = [];
  let peak = 0, sum = 0, clipped = 0;
  for (let startFrame = 0; startFrame < totalFrames; startFrame += stepFrames) {
    const endFrame = Math.min(totalFrames, startFrame + stepFrames);
    let energy = 0, count = 0;
    for (let f = startFrame; f < endFrame; f++) {
      const baseIdx = f * ch;
      for (let c = 0; c < ch; c++) {
        const idx = baseIdx + c;
        const x = aVo[idx] + aMus[idx] + aSfx[idx];
        outFloats[idx] = x;
        energy += x * x;
        count++;
        const ax = Math.abs(x);
        if (ax > peak) peak = ax;
        if (ax > 1) clipped++;
      }
    }
    sum += energy;
    windows.push({ t: startFrame / sr, rms: count ? Math.sqrt(energy / count) : 0 });
  }
  const issues = [...new Set(entries.flatMap(e => e.audio.issues || []))];
  const cues = (musicEntry.audio.cues?.length ? musicEntry.audio.cues : sfxEntry.audio.cues) || voEntry.audio.cues || [];
  return {
    wavBuf: outBuf,
    audio: {
      issues,
      events: Math.max(...entries.map(e => Number(e.audio.events) || 0)),
      cues,
      stem: 'mix',
      metrics: {
        peak,
        rms: nFloats ? Math.sqrt(sum / nFloats) : 0,
        clipped,
        windows,
        master: 'linear; additive pre-export stems',
      },
    },
  };
}

async function captureAudioStems(page, cfg, dir, tl, mix = null, { signal = null, stemTimeoutMs = null } = {}) {
  const target = path.join(dir, 'audio-stems'); fs.mkdirSync(target, { recursive: true });
  const canTryAdditive = !mix && Boolean(tl?.audioPlan);
  const subNames = ['vo', 'music', 'sfx'];
  const perStemMs = Number(stemTimeoutMs) > 0
    ? Number(stemTimeoutMs)
    : Math.max(45000, Math.min(90000, Math.ceil(((Number(tl?.duration) || 60) + 10) * 750)));
  const evalAudioStem = (stemName) => {
    if (signal?.aborted) {
      const err = new Error('Đã dừng kiểm tra âm thanh theo yêu cầu');
      err.name = 'AbortError';
      err.code = 'JOB_CANCELLED';
      return Promise.reject(err);
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        fn(val);
      };
      const onAbort = () => {
        page.close().catch(() => {});
        const err = new Error('Đã dừng kiểm tra âm thanh theo yêu cầu');
        err.name = 'AbortError';
        err.code = 'JOB_CANCELLED';
        done(reject, err);
      };
      const timer = setTimeout(() => {
        page.close().catch(() => {});
        done(reject, new Error(`Audio stem render timed out (${stemName} after ${Math.round(perStemMs / 1000)}s)`));
      }, perStemMs);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      page.evaluate(s => window.__audio(s), stemName).then(
        val => done(resolve, val),
        err => done(reject, err),
      );
    });
  };
  const byStem = {};
  for (const stem of subNames) {
    const audio = await evalAudioStem(stem);
    const wavBuf = Buffer.from(audio.wav, 'base64');
    const file = path.join(target, `${stem}.wav`);
    fs.writeFileSync(file, wavBuf);
    byStem[stem] = { stem, audio, file, wavBuf };
  }
  const synth = canTryAdditive ? synthesizeAdditiveMix(byStem.vo, byStem.music, byStem.sfx) : null;
  if (synth) {
    const file = path.join(target, 'mix.wav');
    fs.writeFileSync(file, synth.wavBuf);
    byStem.mix = { stem: 'mix', audio: synth.audio, file };
  } else {
    const mixAudio = mix || await evalAudioStem('mix');
    const wavBuf = Buffer.from(mixAudio.wav, 'base64');
    const file = path.join(target, 'mix.wav');
    fs.writeFileSync(file, wavBuf);
    byStem.mix = { stem: 'mix', audio: mixAudio, file };
  }
  const stemNames = ['mix', 'vo', 'music', 'sfx'];
  const rendered = stemNames.map(stem => byStem[stem]);
  const loudnesses = await Promise.all(rendered.map(({ file }) => measureLoudness(cfg, file)));
  const stems = {};
  rendered.forEach(({ stem, audio }, idx) => {
    stems[stem] = { file: `audio-stems/${stem}.wav`, metrics: audio.metrics, issues: audio.issues, cues: audio.cues, loudness: loudnesses[idx] };
  });
  const report = reviewAudioStems(stems, tl);
  fs.writeFileSync(path.join(target, 'review.json'), JSON.stringify(report, null, 2)); return report;
}

export async function renderAudioStems(cfg, id, { base, tl, browser: sharedBrowser = null, signal = null, stemTimeoutMs = null } = {}) {
  if (signal?.aborted) {
    const err = new Error('Đã dừng kiểm tra âm thanh theo yêu cầu');
    err.name = 'AbortError';
    err.code = 'JOB_CANCELLED';
    throw err;
  }
  const dir = path.join(cfg.projectsDir, id), srv = base ? null : await startStaticServer(cfg);
  const ownBrowser = !sharedBrowser;
  let browser = sharedBrowser, page = null;
  const onAbort = () => { page?.close?.().catch(() => {}); };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try {
    browser ||= await launchBrowser(cfg); page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.goto(pageUrl(base || srv.base, id, { w: 640, h: 360 }, cfg));
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    const error = await page.evaluate(() => window.__error); if (error) throw new Error(error);
    return await captureAudioStems(page, cfg, dir, tl || JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8')), null, { signal, stemTimeoutMs });
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
    if (page) await page.close().catch(() => {});
    if (ownBrowser && browser) await browser.close().catch(() => {});
    await srv?.close?.().catch(() => {});
  }
}

export function runFfmpeg(cfg, args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cfg.ffmpeg || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let err = '', out = ''; p.stderr.on('data', d => { err += d; }); p.stdout.on('data', d => { out += d; });
    p.on('error', e => reject(new Error(e.code === 'ENOENT' ? 'Không tìm thấy ffmpeg — hãy cài ffmpeg (hoặc đặt FFMPEG_PATH)' : e.message)));
    p.on('close', code => (code === 0 ? resolve(out) : reject(new Error('ffmpeg lỗi: ' + err.trim().split('\n').slice(-4).join(' | ')))));
    p.stdin.on('error', () => {}); if (input) p.stdin.end(input); else if (!p.stdin.destroyed && !args.includes('pipe:0')) p.stdin.end();
  });
}

/** Đo độ to (LUFS tích hợp + true peak) bằng ebur128. */
export async function measureLoudness(cfg, file) {
  return new Promise((resolve) => {
    const p = spawn(cfg.ffmpeg || 'ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = ''; p.stderr.on('data', d => { err += d; });
    p.on('error', () => resolve(null));
    p.on('close', () => {
      const tail = err.slice(err.lastIndexOf('Summary:'));
      const I = /I:\s+(-?[\d.]+)\s+LUFS/.exec(tail), TP = /Peak:\s+(-?[\d.]+)\s+dBFS/.exec(tail);
      resolve(I ? { lufs: +I[1], peak: TP ? +TP[1] : null } : null);
    });
  });
}

/** loudnorm HAI PASS. Pass 1 chỉ ĐO (print_format=json), pass 2 dựng lại với measured_* + linear=true.
    Một pass như cũ là bộ giới hạn thích ứng: nó đổi gain theo từng đoạn nên đỉnh bị bơm/nén thất thường
    (chính là lý do SFX +8.3 dB ở đợt AT1 mà LUFS file ra không nhúc nhích). Trả null khi đo lỗi để
    renderProject rơi về đường một pass — im lặng vẫn phải ra video. */
export async function loudnormMeasure(cfg, file, { lufs = -14, tp = -1.5, lra = 11 } = {}) {
  return new Promise(resolve => {
    const p = spawn(cfg.ffmpeg || 'ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', `loudnorm=I=${lufs}:TP=${tp}:LRA=${lra}:print_format=json`, '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = ''; p.stderr.on('data', d => { err += d; });
    p.on('error', () => resolve(null));
    p.on('close', () => {
      const m = /\{[^{}]*"input_i"[^{}]*\}/s.exec(err);
      if (!m) return resolve(null);
      try {
        const j = JSON.parse(m[0]);
        if (!Number.isFinite(+j.input_i) || +j.input_i < -70) return resolve(null);   // im lặng sạch: linear vô nghĩa
        resolve(j);
      } catch { resolve(null); }
    });
  });
}

export const loudnormFilter = (j, { lufs = -14, tp = -1.5, lra = 11 } = {}) => j
  /* offset is the first pass target_offset correction, not target-I minus measured-I.
     Passing the full gain twice made the demo -10 LUFS for a -14 LUFS target. */
  ? `loudnorm=I=${lufs}:TP=${tp}:LRA=${lra}:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${Number.isFinite(+j.target_offset) ? +j.target_offset : 0}:linear=true:print_format=summary`
  : `loudnorm=I=${lufs}:TP=${tp}:LRA=${lra}`;

/**
 * Xuất MP4: Chromium vẽ từng khung (JPEG) → ffmpeg; âm thanh render offline bằng WebAudio → WAV → mux.
 * @param opts {width,height,fps,crf,png,loudnorm,mute,out,base,onProgress,log}
 */
export async function renderProject(cfg, id, opts = {}) {
  const { width = 1920, height = 1080, crf = 18, png = false, loudnorm = true, mute = {}, signal = null, audioTimeoutMs = 120000, onProgress = () => {}, log = () => {} } = opts;
  const threads = opts.threads ?? cfg.ffmpegThreads ?? 2;
  if (!Number.isInteger(threads) || threads < 1 || threads > 16) throw new Error('FFMPEG_THREADS/threads phải là số nguyên 1–16');
  const isVertical = height > width;
  const adaptiveMotionBlur = opts.adaptiveMotionBlur !== undefined ? Boolean(opts.adaptiveMotionBlur) : (opts.samples == null && isVertical);
  const samples = opts.samples ?? (adaptiveMotionBlur ? 4 : 1), shutter = opts.shutter ?? .5;
  if (!Number.isInteger(samples) || samples < 1 || samples > 8) throw new Error('samples phải là số nguyên 1–8');
  if (!Number.isFinite(shutter) || shutter < 0 || shutter > 1) throw new Error('shutter phải trong 0–1');
  if (opts.fps != null && (!Number.isInteger(opts.fps) || opts.fps < 1 || opts.fps > 120)) throw new Error('fps phải là số nguyên 1–120');
  const makeCancelErr = () => Object.assign(new Error('Đã dừng xuất MP4 theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
  const throwIfCancelled = () => { if (signal?.aborted) throw makeCancelErr(); };
  throwIfCancelled();

  const dir = path.join(cfg.projectsDir, id);
  const out = opts.out || path.join(dir, 'out.mp4');
  let srv = null, browser = null, page = null, encoder = null, completed = false;
  const onAbort = () => {
    try { encoder?.stdin?.destroy(); } catch {}
    try { encoder?.kill('SIGKILL'); } catch {}
    page?.close?.().catch(() => {});
  };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  const errs = [];
  try {
    srv = opts.base ? null : await startStaticServer(cfg);
    throwIfCancelled();
    onProgress({ pct: 0.02, eta: null, message: 'Đang mở trình duyệt & nạp cảnh…' });
    browser = await launchBrowser(cfg);
    throwIfCancelled();
    page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    page.on('pageerror', e => errs.push(e.message)); page.on('console', m => {
      if (m.type() === 'error') {
        const text = m.text();
        if (!/Failed to load resource|favicon|status of 404/i.test(text)) errs.push(text);
      }
    });
    const extra = { w: width, h: height }; if (opts.fps != null) extra.fps = opts.fps; if (mute.music) extra.nomusic = 1; if (mute.sfx) extra.nosfx = 1; if (mute.vo) extra.novo = 1; if (opts.noTimeline) extra.notl = 1; if (opts.watermark) extra.wm = 1;
    await page.goto(pageUrl(opts.base || srv.base, id, extra, cfg));
    throwIfCancelled();
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    throwIfCancelled();
    const initErr = await page.evaluate(() => window.__error || null);
    if (initErr) throw new Error('Không nạp được project: ' + initErr);
    const info = await page.evaluate(() => window.__info());
    const fps = opts.fps || info.fps, total = Math.round(info.dur * fps);
    if (!info.fontOk) log('⚠ Font của project chưa cài (npm run fonts) — dùng font dự phòng, bố cục có thể lệch');

    log(info.vo ? `Render âm thanh (${info.vo} câu thoại + nhạc + SFX)…` : 'Render âm thanh (BGM + SFX · Motion Graphics)…');
    onProgress({ pct: 0.05, eta: null, message: 'Đang tổng hợp & chuẩn hóa âm thanh…' });
    const A = await new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(makeCancelErr());
      let settled = false;
      const done = (fn, v) => {
        if (settled) return;
        settled = true;
        clearTimeout(audTimer);
        if (signal) signal.removeEventListener('abort', onAudAbort);
        fn(v);
      };
      const onAudAbort = () => done(reject, makeCancelErr());
      const audTimer = setTimeout(() => {
        page?.close?.().catch(() => {});
        done(reject, new Error(`Render âm thanh quá thời gian chờ (${Math.round(audioTimeoutMs / 1000)}s)`));
      }, Math.max(5000, Number(audioTimeoutMs) || 120000));
      if (signal) signal.addEventListener('abort', onAudAbort, { once: true });
      page.evaluate(() => window.__audio()).then(val => done(resolve, val), err => done(reject, err));
    });
    throwIfCancelled();
    if (A.issues?.length) log('⚠ Cảnh báo âm thanh: ' + A.issues.slice(0, 3).join('; '));
    const baseWavPath = path.join(dir, 'mix.wav'); fs.writeFileSync(baseWavPath, Buffer.from(A.wav, 'base64'));
    const runtimeClipCues = await page.evaluate(async () => {
      const p = window.__p;
      if (!p || !p.studio?.media?.video?.layers?.size) return [];
      for (let i = 0; i < (p.scenes?.length || 0); i++) {
        const st = p.starts?.[i] ?? 0;
        const dur = Number(p.scenes[i]?.dur) || 1;
        await p.drawFrame(st + Math.min(0.25, dur * 0.25), true);
      }
      return Array.from(p.studio.audioClipCues?.values?.() || []);
    }).catch(() => []);
    throwIfCancelled();
    const clipAudioCues = collectMediaAudioCues(dir, runtimeClipCues);
    const wavPath = clipAudioCues.length
      ? await mixProjectVideoAudio(cfg, dir, baseWavPath, clipAudioCues, { sampleRate: AUDIO.sr, log })
      : baseWavPath;
    throwIfCancelled();
    const loud = await measureLoudness(cfg, wavPath);
    throwIfCancelled();

    log(`Render ${total} khung ${width}×${height} @${fps}fps · H.264 ${threads} luồng${adaptiveMotionBlur ? ` · Adaptive Motion Blur 180° (max ${samples}x)` : ''}…`);
    /* loudnorm hai pass: đo trước rồi mới dựng (xem loudnormMeasure). */
    const nm = loudnorm ? await loudnormMeasure(cfg, wavPath, AUDIO) : null;
    throwIfCancelled();
    if (loudnorm && !nm) log('Không đo được loudnorm pass 1 — rơi về một pass (bộ giới hạn thích ứng)');
    const af = [loudnorm ? loudnormFilter(nm, AUDIO) : null, `afade=t=out:st=${Math.max(0, info.dur - 0.45).toFixed(2)}:d=0.45`].filter(Boolean).join(',');
    /* Khung hình đẩy qua pipe là MJPEG — JPEG ở dải FULL, nên ffmpeg giữ nguyên yuvj420p dù đã truyền
       -pix_fmt yuv420p: kết quả là black bị nâng, một số trình phát/nền tảng lỗi màu, và qa_video.py
       (dòng 100) require đúng 'yuv420p'. Phải CHUYỂN dải bằng scale, không chỉ khai báo. */
    // Avoid automatic CPU-sized decoder/filter/x264 pools exhausting Windows commit alongside Chromium.
    // Thread count changes resource usage, keeping resolution, CRF and preset intact.
    const args = ['-filter_threads', '1', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', png ? 'png' : 'mjpeg', '-threads', '1', '-i', 'pipe:0', '-i', wavPath, '-map', '0:v', '-map', '1:a',
      '-c:v', 'libx264', '-threads:v', String(threads), '-preset', 'medium', '-crf', String(crf),
      ...(png ? [] : ['-vf', 'scale=in_range=jpeg:out_range=tv:out_color_matrix=bt709']),
      '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-r', String(fps), '-af', af, '-ar', String(AUDIO.sr), '-c:a', 'aac', '-b:a', AUDIO.bitrate,
      '-t', String(info.dur), '-movflags', '+faststart', out];
    const ffLog = path.join(dir, 'render-ffmpeg.log');
    fs.writeFileSync(ffLog, JSON.stringify({ executable: cfg.ffmpeg || 'ffmpeg', args }, null, 2) + '\n\n');
    const ff = encoder = spawn(cfg.ffmpeg || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    let ffErr = '', logFailed = false;
    ff.stderr.on('data', d => {
      ffErr = (ffErr + d).slice(0, 128000);
      try { fs.appendFileSync(ffLog, d); }
      catch { logFailed = true; } // A full/unwritable disk must not crash the server inside an event handler.
    });
    ff.stdin.on('error', () => {});
    const encodingError = code => new Error('ffmpeg lỗi: ' + (ffErr.trim().split(/\r?\n/).filter(Boolean).slice(0, 12).join(' | ').slice(0, 1800) || 'exit ' + code) + ' | Log: ' + ffLog + (logFailed ? ' (không ghi đủ log)' : ''));
    /* ffmpeg có thể chết giữa chừng (lỗi tham số, bị hệ thống giết, thiếu disk). Khi đó stdin không bao giờ
       "drain" và page.evaluate có thể treo theo — mọi await dưới đây đều phải race với `closed`. */
    let ffExit = null;
    const closed = new Promise(res => {
      ff.once('error', e => { ffExit = new Error(e.code === 'ENOENT' ? 'Không tìm thấy ffmpeg (đặt FFMPEG_PATH trong .env)' : e.message); res(); });
      ff.once('close', c => { if (ffExit) return; ffExit = c === 0 ? new Error('ffmpeg kết thúc sớm khi chưa đẩy đủ khung hình') : encodingError(c); res(); });
    });
    const done = new Promise((res, rej) => { ff.on('error', e => rej(new Error(e.code === 'ENOENT' ? 'Không tìm thấy ffmpeg' : e.message))); ff.on('close', c => (c === 0 ? res() : rej(encodingError(c)))); });
    let ffFail = null; done.catch(e => { ffFail = e; });
    const FRAME_TIMEOUT_MS = +(process.env.RENDER_FRAME_TIMEOUT_MS || 30000);
    const BATCH_SIZE = (samples === 1 || adaptiveMotionBlur) ? 6 : 2;
    const capBatch = async (startIdx, count) => {
      let timer;
      let onBatchAbort;
      try {
        return await Promise.race([
          page.evaluate(([s, c, isPng, smp, angle, adaptive]) => (
            typeof window.__framesBatch === 'function'
              ? window.__framesBatch(s, c, isPng, smp, angle, adaptive)
              : Promise.all(Array.from({ length: c }, (_, idx) => window.__frame(s + idx, isPng, smp, angle, adaptive)))
          ), [startIdx, count, png, samples, shutter, adaptiveMotionBlur]),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`khung ${startIdx}..${startIdx + count - 1} không vẽ xong sau ${FRAME_TIMEOUT_MS / 1000}s`)), FRAME_TIMEOUT_MS);
            if (signal) {
              if (signal.aborted) return reject(makeCancelErr());
              onBatchAbort = () => reject(makeCancelErr());
              signal.addEventListener('abort', onBatchAbort, { once: true });
            }
          }),
        ]);
      } finally {
        clearTimeout(timer);
        if (signal && onBatchAbort) signal.removeEventListener('abort', onBatchAbort);
      }
    };
    const writeFrame = buf => ff.stdin.write(buf) ? Promise.resolve() : Promise.race([new Promise(r => ff.stdin.once('drain', r)), closed]);
    const t0 = Date.now();
    let lastEmitPct = 0.08, lastEmitAt = 0;
    onProgress({ frame: 0, total, pct: 0.08, eta: null, message: `Bắt đầu render ${total} khung hình…` });
    for (let i = 0; i < total; i += BATCH_SIZE) {
      throwIfCancelled();
      if (ffFail) throw ffFail;
      const count = Math.min(BATCH_SIZE, total - i);
      let batch;
      try { batch = await capBatch(i, count); }
      catch (e) {
        try { ff.kill('SIGKILL'); } catch {}
        if (signal?.aborted || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') throw makeCancelErr();
        throw new Error(`Lỗi khi vẽ khung ${i} (t=${(i / fps).toFixed(2)}s): ${String(e.message).split('\n')[0]}`);
      }
      throwIfCancelled();
      for (let k = 0; k < batch.length; k++) {
        await writeFrame(Buffer.from(batch[k], 'base64'));
        throwIfCancelled();
        if (ffExit) throw ffExit;
      }
      const doneCount = i + count;
      const pct = Math.min(0.98, 0.08 + (doneCount / Math.max(1, total)) * 0.90);
      const nowMs = Date.now();
      if (i === 0 || doneCount >= total || pct - lastEmitPct >= 0.01 || nowMs - lastEmitAt >= 250) {
        lastEmitPct = pct;
        lastEmitAt = nowMs;
        const eta = ((nowMs - t0) / doneCount) * (total - doneCount) / 1000;
        onProgress({ frame: doneCount, total, pct, eta, message: `Khung ${doneCount}/${total}` });
      }
    }
    throwIfCancelled();
    onProgress({ frame: total, total, pct: 0.99, eta: 0, message: 'Đang đóng gói & kiểm tra tệp MP4…' });
    ff.stdin.end(); await done;
    throwIfCancelled();
    const final = await measureLoudness(cfg, out);
    const size = fs.statSync(out).size;
    completed = true;
    return { out, frames: total, fps, samples, adaptiveMotionBlur, shutter, threads, width, height, seconds: info.dur, size, watermark: !!opts.watermark, mixLoudness: loud, finalLoudness: final, loudnorm: nm ? { linear: true, measured_i: +nm.input_i, measured_tp: +nm.input_tp } : { linear: false }, errors: errs };
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
    if (encoder && encoder.exitCode === null && encoder.signalCode === null) {
      try { encoder.stdin.destroy(); } catch {}
      try { encoder.kill('SIGKILL'); } catch {}
      await new Promise(resolve => {
        const t = setTimeout(resolve, 1500);
        encoder.once('close', () => { clearTimeout(t); resolve(); });
      });
    }
    await page?.close?.().catch(() => {}); await browser?.close?.().catch(() => {}); if (srv) await srv.close().catch(() => {});
    if (!completed && signal?.aborted) {
      try { if (fs.existsSync(out)) fs.unlinkSync(out); } catch {}
    }
  }
}

/** Chỉ render âm thanh (để chỉnh nhạc/SFX nhanh): ghi mix.wav và trả về độ to. */
export async function renderAudioOnly(cfg, id, opts = {}) {
  const { mute = {}, out } = opts, dir = path.join(cfg.projectsDir, id);
  const srv = opts.base ? null : await startStaticServer(cfg), browser = await launchBrowser(cfg), page = await browser.newPage();
  try {
    const extra = {}; if (mute.music) extra.nomusic = 1; if (mute.sfx) extra.nosfx = 1; if (mute.vo) extra.novo = 1; if (opts.noTimeline) extra.notl = 1;
    await page.goto(pageUrl(opts.base || srv.base, id, extra, cfg));
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    const e = await page.evaluate(() => window.__error || null); if (e) throw new Error(e);
    const A = await page.evaluate(() => window.__audio()), file = out || path.join(dir, 'mix.wav');
    fs.writeFileSync(file, Buffer.from(A.wav, 'base64'));
    return { file, loudness: await measureLoudness(cfg, file), issues: A.issues, events: A.events };
  } finally { await page.close().catch(() => {}); await browser.close().catch(() => {}); if (srv) await srv.close(); }
}
