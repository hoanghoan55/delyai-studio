/**
 * Client-Side Offline Frame-Accurate Hardware Video Exporter
 * Primary: WebCodecs (VideoEncoder + AudioEncoder) + Built-in Faststart ISO BMFF MP4 Muxer.
 * Fallback: canvas.captureStream(0) + manual requestFrame() MediaRecorder (when WebCodecs unavailable).
 *
 * Guarantees exact Constant Frame Rate (CFR) synthetic timestamps so slow frames never drop
 * or desync audio, regardless of CPU/GPU speed on the user's machine.
 */

import {
  base64ToArrayBuffer,
  probeBestVideoEncoderConfig,
  encodeOfflineAudioMp4a,
  buildMp4,
} from './mp4-muxer.mjs';

function pickSupportedMediaRecorderMime() {
  const candidates = [
    'video/mp4;codecs=avc1.64002A,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  if (typeof MediaRecorder === 'undefined') return { mimeType: '', ext: 'mp4' };
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return {
        mimeType: mime,
        ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm',
      };
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function getSafeFileName(title, projectId, width, height, ext) {
  const safeName = String(title || projectId || 'motion-video')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return `${safeName}-${width}x${height}.${ext}`;
}

// ---------------- Primary WebCodecs Offline Pipeline ----------------

async function renderWithWebCodecs({
  player,
  canvas,
  fps,
  size,
  watermark,
  duration,
  totalFrames,
  chosen,
  onProgress,
  signal,
}) {
  const videoTimescale = Math.round(fps * 1000);
  const sampleDelta = 1000;
  const videoSamples = [];
  let decoderDescription = null;
  let encoderErr = null;

  const videoEncoder = new window.VideoEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig?.description && !decoderDescription) {
        decoderDescription = new Uint8Array(meta.decoderConfig.description);
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const dtsIndex = videoSamples.length;
      const dtsTicks = dtsIndex * sampleDelta;
      // Snap synthetic timestamp back to nearest frame grid so rounding 1e6/fps never creates spurious ctts
      const ptsGridFrame = Math.round((chunk.timestamp * fps) / 1_000_000);
      const ptsTicks = ptsGridFrame * sampleDelta;
      videoSamples.push({
        data,
        isKey: chunk.type === 'key',
        ctsOffset: ptsTicks - dtsTicks,
      });
    },
    error(err) {
      encoderErr = err;
    },
  });

  videoEncoder.configure(chosen.config);

  const waitForDequeue = () =>
    new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      videoEncoder.addEventListener('dequeue', finish, { once: true });
      const timer = setTimeout(finish, 12);
    });

  // Render & encode offline audio mix cleanly before stepping frames
  onProgress({ pct: 0.04, text: 'Đang hòa âm & mã hóa âm thanh offline…' });
  let audioTrack = null;
  try {
    const mixData = await player.renderAudio('mix');
    if (mixData?.wav) {
      audioTrack = await encodeOfflineAudioMp4a(mixData.wav, duration);
    }
  } catch (err) {
    console.warn('[client-render] Không thể mã hóa âm thanh offline, tiếp tục xuất hình:', err);
  }

  try {
    const progressStep = Math.max(1, Math.floor(fps / 4));
    for (let f = 0; f < totalFrames; f++) {
      if (signal?.aborted) {
        throw new Error('Đã hủy xuất video trên máy.');
      }
      if (encoderErr) throw encoderErr;

      const tSec = f / fps;
      await player.drawFrame(tSec, true);
      if (watermark && typeof player._drawWatermark === 'function') {
        player._drawWatermark(player._c(), canvas.width, canvas.height);
      }

      while (videoEncoder.encodeQueueSize > 8) {
        if (signal?.aborted) throw new Error('Đã hủy xuất video trên máy.');
        if (encoderErr) throw encoderErr;
        await waitForDequeue();
      }

      const timestampUs = Math.round((f * 1_000_000) / fps);
      const nextTimestampUs = Math.round(((f + 1) * 1_000_000) / fps);
      const durationUs = Math.max(1, nextTimestampUs - timestampUs);

      const frame = new window.VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: durationUs,
      });
      videoEncoder.encode(frame, { keyFrame: f % (fps * 2) === 0 });
      frame.close();

      if (f % 4 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }

      if (f % progressStep === 0 || f === totalFrames - 1) {
        const ratio = (f + 1) / totalFrames;
        const pct = Math.min(0.95, 0.06 + ratio * 0.89);
        const remSec = Math.max(0, Math.ceil(duration - tSec));
        onProgress({
          pct,
          frame: f + 1,
          total: totalFrames,
          text: `Đang kết xuất chuẩn từng khung hình (${chosen.shortLabel} · ${fps}fps): ${Math.round(pct * 100)}% (còn ~${remSec}s)…`,
        });
      }
    }

    onProgress({ pct: 0.96, text: 'Đang hoàn tất bộ mã hóa & đóng gói MP4…' });
    await videoEncoder.flush();
    if (encoderErr) throw encoderErr;
  } finally {
    try { videoEncoder.close(); } catch { /* ignore */ }
  }

  const blob = buildMp4({
    fps,
    durationSec: duration,
    videoTrack: {
      width: chosen.config.width,
      height: chosen.config.height,
      timescale: videoTimescale,
      sampleDelta,
      muxCodec: chosen.muxCodec,
      vp9Level: chosen.vp9Level,
      decoderDescription,
      samples: videoSamples,
    },
    audioTrack,
  });

  return {
    blob,
    ext: 'mp4',
    codec: chosen.codecLabel,
  };
}

// ---------------- Fallback: Manual requestFrame() MediaRecorder ----------------

async function renderWithMediaRecorderFallback({
  player,
  canvas,
  fps,
  size,
  watermark,
  duration,
  totalFrames,
  onProgress,
  signal,
}) {
  onProgress({ pct: 0.04, text: 'Đang hòa âm giọng đọc & nhạc nền trên máy bạn…' });

  let audioCtx = null;
  let audioSource = null;
  let audioDest = null;
  try {
    const mixData = await player.renderAudio('mix');
    if (mixData?.wav) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx({ sampleRate: 48000 });
      const wavBuf = base64ToArrayBuffer(mixData.wav);
      const decoded = await audioCtx.decodeAudioData(wavBuf);
      audioDest = audioCtx.createMediaStreamDestination();
      audioSource = audioCtx.createBufferSource();
      audioSource.buffer = decoded;
      audioSource.connect(audioDest);
    }
  } catch (err) {
    console.warn('[client-render] Không thể tạo luồng âm thanh, tiếp tục xuất hình:', err);
  }

  // captureStream(0) + explicit requestFrame() prevents microtask frame overwrites
  const canvasStream = canvas.captureStream(0);
  const videoTrack = canvasStream.getVideoTracks()[0];
  const tracks = [videoTrack];
  if (audioDest) {
    tracks.push(...audioDest.stream.getAudioTracks());
  }
  const combinedStream = new MediaStream(tracks);
  const { mimeType, ext } = pickSupportedMediaRecorderMime();

  const recorder = new MediaRecorder(combinedStream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: size === '720p' ? 8_000_000 : 14_000_000,
    audioBitsPerSecond: 192_000,
  });

  const chunks = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stoppedPromise = new Promise((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = (ev) => reject(ev.error || new Error('Lỗi ghi hình trên trình duyệt'));
  });

  await player.drawFrame(0, true);
  if (watermark && typeof player._drawWatermark === 'function') {
    player._drawWatermark(player._c(), canvas.width, canvas.height);
  }
  videoTrack?.requestFrame?.();

  recorder.start(250);
  if (audioCtx && audioSource) {
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    audioSource.start(0);
  }

  const startWall = performance.now();
  try {
    for (let f = 0; f < totalFrames; f++) {
      if (signal?.aborted) {
        throw new Error('Đã hủy xuất video trên máy.');
      }
      const tSec = f / fps;
      await player.drawFrame(tSec, true);
      if (watermark && typeof player._drawWatermark === 'function') {
        player._drawWatermark(player._c(), canvas.width, canvas.height);
      }
      videoTrack?.requestFrame?.();

      const targetElapsedMs = ((f + 1) / fps) * 1000;
      const actualElapsedMs = performance.now() - startWall;
      const waitMs = Math.max(4, targetElapsedMs - actualElapsedMs);
      await new Promise((r) => setTimeout(r, waitMs));

      if (f % 10 === 0 || f === totalFrames - 1) {
        const pct = Math.min(0.95, 0.06 + ((f + 1) / totalFrames) * 0.89);
        const remSec = Math.max(0, Math.ceil(duration - tSec));
        onProgress({
          pct,
          frame: f + 1,
          total: totalFrames,
          text: `Đang xuất video (${fps}fps): ${Math.round(pct * 100)}% (còn ~${remSec}s)…`,
        });
      }
    }
  } finally {
    try { audioSource?.stop(); } catch { /* ignore */ }
    try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* ignore */ }
    try { await audioCtx?.close(); } catch { /* ignore */ }
  }

  await stoppedPromise;
  const blob = new Blob(chunks, { type: mimeType || 'video/mp4' });
  return {
    blob,
    ext,
    codec: ext === 'webm' ? 'VP9 / WebM' : 'H.264',
  };
}

// ---------------- Public Entrypoint ----------------

export async function renderVideoOnClient({
  projectId,
  format = 'youtube',
  size = '1080p',
  fps = 30,
  watermark = false,
  title = 'motion-video',
  onProgress = () => {},
  signal = null,
}) {
  if (!window.MotionRuntime?.Player) {
    throw new Error('Trình phát video chưa sẵn sàng. Vui lòng đợi giây lát.');
  }

  // Pause active Stage preview playback so it does not contend for GPU/CPU or MotionRuntime.R
  window.dispatchEvent(new CustomEvent('motion:pause-preview'));

  const isVertical = ['tiktok', 'reels', 'shorts'].includes(format);
  const isSquare = format === 'instagram';
  const baseW = isSquare ? 1080 : isVertical ? 1080 : 1920;
  const baseH = isSquare ? 1080 : isVertical ? 1920 : 1080;
  const scale = size === '720p' ? 720 / Math.min(baseW, baseH) : 1;
  const width = Math.round((baseW * scale) / 2) * 2;
  const height = Math.round((baseH * scale) / 2) * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  onProgress({ pct: 0.02, text: 'Đang chuẩn bị khung hình video…' });

  const player = new window.MotionRuntime.Player({
    canvas,
    codeUrl: `/projects/${projectId}/project.js`,
    timelineUrl: `/projects/${projectId}/timeline.json`,
    assetBase: `/projects/${projectId}`,
    fontsBase: '/assets/fonts',
    width,
    height,
  });

  let rendered;
  try {
    await player.init();
    player.fps = fps;
    window.MotionRuntime.R.fps = fps;
    if (watermark) player.watermark = true;

    const duration = Math.max(0.5, Number(player.total || player.dur) || 10);
    const totalFrames = Math.ceil(duration * fps);
    const targetBitrate = size === '720p' ? 10_000_000 : 16_000_000;

    const chosen = await probeBestVideoEncoderConfig(width, height, fps, targetBitrate);
    if (chosen) {
      rendered = await renderWithWebCodecs({
        player,
        canvas,
        fps,
        size,
        watermark,
        duration,
        totalFrames,
        chosen,
        onProgress,
        signal,
      });
    } else {
      rendered = await renderWithMediaRecorderFallback({
        player,
        canvas,
        fps,
        size,
        watermark,
        duration,
        totalFrames,
        onProgress,
        signal,
      });
    }
  } finally {
    try { player.unloadPlayer?.(); } catch { /* ignore */ }
  }

  const { blob, ext, codec } = rendered;
  const fileName = getSafeFileName(title, projectId, width, height, ext);
  const url = URL.createObjectURL(blob);
  setTimeout(() => URL.revokeObjectURL(url), 300_000);

  if (window.motionDesktop?.saveVideoBuffer) {
    onProgress({ pct: 0.99, text: 'Đang lưu video vào thư mục Videos\\Delyai Studio…' });
    const arrBuf = await blob.arrayBuffer();
    const saved = await window.motionDesktop.saveVideoBuffer({
      defaultName: fileName,
      buffer: arrBuf,
      directToExports: true,
    });
    if (saved?.saved) {
      onProgress({ pct: 1, text: `Đã lưu tại: ${saved.filePath} (${(blob.size / (1024 * 1024)).toFixed(1)} MB)` });
      return { fileName: saved.filePath, size: blob.size, width, height, ext, codec, blobUrl: url };
    }
  }

  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();

  onProgress({ pct: 1, text: `Đã tải xuống ${fileName} (${(blob.size / (1024 * 1024)).toFixed(1)} MB)` });
  return { fileName, size: blob.size, width, height, ext, codec, blobUrl: url };
}
