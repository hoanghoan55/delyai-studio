/**
 * Client-side Desktop GPU offscreen web capture + WebCodecs MP4 encoder.
 * Receives raw BGRA frames streamed over Electron IPC from a hidden sandboxed BrowserWindow,
 * hardware-encodes them with WebCodecs VideoEncoder, muxes into faststart MP4 via `mp4-muxer.mjs`,
 * and returns base64 payloads for upload to `/api/projects/:id/research-capture`.
 */
import { probeBestVideoEncoderConfig, buildMp4 } from './mp4-muxer.mjs';

function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < u8.length; i += chunkSize) {
    parts.push(String.fromCharCode(...u8.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
}

export function isDesktopCaptureSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.motionDesktop?.captureWebTargetStart === 'function' &&
    typeof window.motionDesktop?.onCaptureWebFrame === 'function' &&
    typeof window.motionDesktop?.ackCaptureWebFrame === 'function' &&
    typeof VideoEncoder === 'function' &&
    typeof VideoFrame === 'function'
  );
}

export async function captureWebTargetOnClient({
  target,
  viewport = { width: 1280, height: 720 },
  fps = 30,
  duration = 6,
  onProgress = () => {},
} = {}) {
  if (!isDesktopCaptureSupported()) {
    throw Object.assign(new Error('Trình ghi hình trên máy chưa sẵn sàng'), { fallbackToServer: true });
  }
  if (!target?.url) {
    throw new Error('Missing capture target URL');
  }

  const vpWidth = Math.max(320, Math.floor((Number(viewport?.width) || 1280) / 2) * 2);
  const vpHeight = Math.max(240, Math.floor((Number(viewport?.height) || 720) / 2) * 2);
  const safeFps = Math.max(5, Math.min(60, Math.round(Number(fps) || 30)));
  const safeDuration = Math.max(1, Math.min(12, Number(duration) || 6));
  const sessionId = `cap-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

  const bitrate = vpWidth * vpHeight > 1280 * 720 ? 8_000_000 : 5_500_000;
  const chosen = await probeBestVideoEncoderConfig(vpWidth, vpHeight, safeFps, bitrate);
  if (!chosen) {
    throw Object.assign(new Error('Trình mã hóa video trên máy không khả dụng'), { fallbackToServer: true });
  }

  const videoTimescale = Math.round(safeFps * 1000);
  const sampleDelta = 1000;
  const videoSamples = [];
  let decoderDescription = null;
  let encoderErr = null;

  const videoEncoder = new VideoEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig?.description && !decoderDescription) {
        decoderDescription = new Uint8Array(meta.decoderConfig.description);
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const dtsIndex = videoSamples.length;
      const dtsTicks = dtsIndex * sampleDelta;
      const ptsGridFrame = Math.round((chunk.timestamp * safeFps) / 1_000_000);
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

  let encodeChain = Promise.resolve();
  let frameError = null;

  const unsubscribe = window.motionDesktop.onCaptureWebFrame((ev) => {
    if (!ev || ev.sessionId !== sessionId) return;
    encodeChain = encodeChain
      .then(async () => {
        if (encoderErr) throw encoderErr;
        while (videoEncoder.encodeQueueSize > 6) {
          if (encoderErr) throw encoderErr;
          await waitForDequeue();
        }
        const raw = ev.bgra instanceof Uint8Array ? ev.bgra : new Uint8Array(ev.bgra);
        const timestampUs = Math.round((ev.frameIndex * 1_000_000) / safeFps);
        const nextTimestampUs = Math.round(((ev.frameIndex + 1) * 1_000_000) / safeFps);
        const durationUs = Math.max(1, nextTimestampUs - timestampUs);
        const vf = new VideoFrame(raw, {
          format: 'BGRA',
          codedWidth: ev.width,
          codedHeight: ev.height,
          timestamp: timestampUs,
          duration: durationUs,
        });
        try {
          videoEncoder.encode(vf, { keyFrame: ev.frameIndex % (safeFps * 2) === 0 });
        } finally {
          vf.close();
        }
        if (ev.frameIndex % 10 === 0 || ev.frameIndex + 1 === ev.totalFrames) {
          onProgress({ frameIndex: ev.frameIndex + 1, totalFrames: ev.totalFrames });
        }
      })
      .catch((err) => {
        if (!frameError) frameError = err;
      })
      .finally(() => {
        try {
          window.motionDesktop.ackCaptureWebFrame(sessionId, ev.frameIndex);
        } catch { /* ignore */ }
      });
  });

  let meta;
  try {
    meta = await window.motionDesktop.captureWebTargetStart({
      sessionId,
      url: target.url,
      origin: target.origin || 'search',
      capturePlan: target.capturePlan || null,
      viewport: { width: vpWidth, height: vpHeight },
      fps: safeFps,
      duration: safeDuration,
    });
    await encodeChain;
    if (frameError) throw frameError;
    await videoEncoder.flush();
    if (encoderErr) throw encoderErr;
  } finally {
    unsubscribe();
    try { videoEncoder.close(); } catch { /* ignore */ }
  }

  if (!meta?.screenshotPng || !videoSamples.length) {
    throw Object.assign(new Error('Desktop offscreen capture produced empty output'), { fallbackToServer: true });
  }

  const mp4Blob = buildMp4({
    fps: safeFps,
    durationSec: Number(meta.duration) || safeDuration,
    videoTrack: {
      width: vpWidth,
      height: vpHeight,
      timescale: videoTimescale,
      sampleDelta,
      muxCodec: chosen.muxCodec,
      vp9Level: chosen.vp9Level,
      decoderDescription,
      samples: videoSamples,
    },
    audioTrack: null,
  });

  const mp4Bytes = new Uint8Array(await mp4Blob.arrayBuffer());
  const shotBytes = meta.screenshotPng instanceof Uint8Array ? meta.screenshotPng : new Uint8Array(meta.screenshotPng);

  return {
    originalUrl: target.url,
    origin: target.origin || 'search',
    finalUrl: meta.finalUrl || target.url,
    title: meta.title || '',
    quotes: Array.isArray(meta.quotes) ? meta.quotes : [],
    anchors: Array.isArray(meta.anchors) ? meta.anchors : [],
    actions: Array.isArray(meta.actions) ? meta.actions : [],
    viewport: meta.viewport || { width: vpWidth, height: vpHeight },
    width: Number(meta.width) || vpWidth,
    height: Number(meta.height) || vpHeight,
    fps: safeFps,
    duration: Number(meta.duration) || safeDuration,
    screenshotBase64: bytesToBase64(shotBytes),
    videoBase64: bytesToBase64(mp4Bytes),
    videoExt: 'mp4',
    warnings: Array.isArray(meta.warnings) ? meta.warnings : [],
  };
}

export async function captureTargetsInDesktop({
  targets = [],
  viewport = { width: 1280, height: 720 },
  fps = 30,
  duration = 6,
  onProgress = () => {},
} = {}) {
  const captures = [];
  const warnings = [];
  if (!isDesktopCaptureSupported()) {
    return { captures, warnings: ['Trình ghi hình trên máy chưa sẵn sàng'], fallbackToServer: true };
  }

  for (const [idx, target] of targets.slice(0, 2).entries()) {
    try {
      const cap = await captureWebTargetOnClient({
        target,
        viewport,
        fps,
        duration,
        onProgress: (p) => onProgress({ targetIndex: idx, totalTargets: Math.min(2, targets.length), ...p }),
      });
      if (Array.isArray(cap.warnings)) warnings.push(...cap.warnings);
      captures.push(cap);
    } catch (err) {
      if (err?.fallbackToServer) {
        return { captures: [], warnings: [err.message || 'Desktop GPU capture lỗi'], fallbackToServer: true };
      }
      let label = target?.url || 'unknown';
      try {
        const u = new URL(label);
        label = u.origin + u.pathname;
      } catch { /* ignore */ }
      warnings.push(`Capture ${label}: ${err?.message || String(err)}`);
    }
  }

  return { captures, warnings, fallbackToServer: false };
}
