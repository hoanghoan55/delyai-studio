import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { readVisualAssets } from './representation.mjs';

function ffprobeBin(cfg) {
  const ffmpeg = cfg?.ffmpeg || 'ffmpeg';
  if (cfg?.ffprobe) return cfg.ffprobe;
  if (ffmpeg !== 'ffmpeg') {
    return path.join(path.dirname(ffmpeg), path.basename(ffmpeg).replace(/^ffmpeg/i, 'ffprobe'));
  }
  return 'ffprobe';
}

export function hasAudioStream(cfg, filePath) {
  try {
    const res = spawnSync(
      ffprobeBin(cfg),
      ['-v', 'quiet', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', filePath],
      { encoding: 'utf8', timeout: 8000, windowsHide: true }
    );
    return res.status === 0 && /audio/i.test(String(res.stdout || ''));
  } catch {
    return false;
  }
}

export function buildAtempoChain(rate = 1) {
  const r = Math.max(0.5, Math.min(4, Number(rate) || 1));
  if (Math.abs(r - 1) < 0.01) return null;
  if (r <= 2) return `atempo=${r.toFixed(3)}`;
  return `atempo=2.0,atempo=${(r / 2).toFixed(3)}`;
}

function safeResolveMediaFile(projectDir, relFile) {
  if (!relFile || typeof relFile !== 'string') return null;
  const root = path.resolve(projectDir);
  const full = path.resolve(root, relFile);
  if (full !== root && full.startsWith(root + path.sep) && fs.existsSync(full) && fs.statSync(full).isFile()) {
    return full;
  }
  return null;
}

/** Merge explicit runtime cues with declarative clipRange.preserveAudio cues from storyboard/timeline. */
export function collectMediaAudioCues(projectDir, runtimeCues = []) {
  const byKey = new Map();
  const pushCue = raw => {
    if (!raw || !raw.file) return;
    const fullPath = safeResolveMediaFile(projectDir, raw.file);
    if (!fullPath) return;
    const timelineStart = Math.max(0, Number(raw.timelineStart) || 0);
    const clipIn = Math.max(0, Number(raw.clipIn) || 0);
    const rate = Math.max(0.5, Math.min(4, Number(raw.rate) || 1));
    const clipOut = Number.isFinite(raw.clipOut) && raw.clipOut > clipIn ? Number(raw.clipOut) : clipIn + 5;
    const timelineDur = Math.max(0.15, Number(raw.timelineDur) || (clipOut - clipIn) / rate);
    const audioDb = Math.max(-30, Math.min(6, Number.isFinite(raw.audioDb) ? Number(raw.audioDb) : -6));
    const k = `${timelineStart.toFixed(3)}|${raw.file}`;
    if (!byKey.has(k)) {
      byKey.set(k, {
        file: raw.file,
        fullPath,
        timelineStart,
        timelineDur,
        clipIn,
        clipOut,
        rate,
        audioDb,
      });
    }
  };

  for (const cue of Array.isArray(runtimeCues) ? runtimeCues : []) pushCue(cue);

  const { assets } = readVisualAssets(projectDir);
  if (assets.length) {
    const byId = new Map(assets.map(a => [a.id, a]));
    let sb = null, tl = null;
    try { sb = JSON.parse(fs.readFileSync(path.join(projectDir, 'storyboard.json'), 'utf8')); } catch {}
    try { tl = JSON.parse(fs.readFileSync(path.join(projectDir, 'timeline.json'), 'utf8')); } catch {}
    const scenes = Array.isArray(sb?.scenes) ? sb.scenes : [];
    const tlScenes = Array.isArray(tl?.scenes) ? tl.scenes : [];
    let cursor = 0;
    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i] || {};
      const tSc = tlScenes[i];
      const scStart = Number.isFinite(tSc?.start) ? tSc.start : cursor;
      const scDur = Number.isFinite(tSc?.dur) ? tSc.dur : Math.max(0.5, Number(sc.dur) || 3);
      cursor = scStart + scDur;

      const shot = sc.mediaShot || sc.representation?.mediaShot || null;
      const candIds = [shot?.assetId, ...(Array.isArray(sc.mediaIds) ? sc.mediaIds : [])].filter(Boolean);
      const vid = candIds.map(id => byId.get(id)).find(a => a && a.kind === 'video');
      if (!vid) continue;
      const preserve = Boolean(shot?.preserveAudio ?? vid.clipRange?.preserveAudio);
      if (!preserve) continue;

      pushCue({
        file: vid.file,
        timelineStart: scStart,
        timelineDur: scDur,
        clipIn: Number(shot?.in ?? vid.clipRange?.in ?? 0),
        clipOut: Number(shot?.out ?? vid.clipRange?.out ?? vid.duration ?? 5),
        rate: Number(shot?.rate ?? vid.clipRange?.rate ?? 1),
        audioDb: Number(shot?.audioDb ?? vid.clipRange?.audioDb ?? -6),
      });
    }
  }

  return Array.from(byKey.values());
}

/** Mix original demo clip audio into mix.wav when clips have preserveAudio enabled and contain an audio stream. */
export async function mixProjectVideoAudio(cfg, projectDir, baseWavPath, cues, { sampleRate = 48000, log = () => {} } = {}) {
  const active = (Array.isArray(cues) ? cues : [])
    .filter(c => c.fullPath && fs.existsSync(c.fullPath) && hasAudioStream(cfg, c.fullPath))
    .slice(0, 12);
  if (!active.length) return baseWavPath;

  const outWav = path.join(projectDir, 'mix-with-clips.wav');
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', baseWavPath];
  for (const cue of active) args.push('-i', cue.fullPath);

  const chains = [`[0:a]aformat=sample_rates=${sampleRate}:channel_layouts=stereo[base]`];
  const mixInputs = ['[base]'];
  for (let i = 0; i < active.length; i++) {
    const c = active[i];
    const inIdx = i + 1;
    const clipIn = Math.max(0, c.clipIn);
    const maxSpan = Math.max(0.15, c.timelineDur * c.rate);
    const clipEnd = Math.min(c.clipOut > clipIn ? c.clipOut : clipIn + maxSpan, clipIn + maxSpan);
    const playedDur = Math.max(0.15, (clipEnd - clipIn) / c.rate);
    const fadeOutSt = Math.max(0.05, playedDur - 0.08).toFixed(3);
    const atempo = buildAtempoChain(c.rate);
    const delayMs = Math.max(0, Math.round(c.timelineStart * 1000));
    const parts = [
      `atrim=start=${clipIn.toFixed(3)}:end=${clipEnd.toFixed(3)}`,
      'asetpts=PTS-STARTPTS',
      atempo,
      'afade=t=in:d=0.05',
      `afade=t=out:st=${fadeOutSt}:d=0.08`,
      `volume=${c.audioDb.toFixed(1)}dB`,
      `adelay=${delayMs}|${delayMs}`,
      `aformat=sample_rates=${sampleRate}:channel_layouts=stereo`,
    ].filter(Boolean);
    chains.push(`[${inIdx}:a]${parts.join(',')}[clip${inIdx}]`);
    mixInputs.push(`[clip${inIdx}]`);
  }
  chains.push(`${mixInputs.join('')}amix=inputs=${active.length + 1}:duration=first:dropout_transition=0:normalize=0[outa]`);

  args.push('-filter_complex', chains.join(';'), '-map', '[outa]', '-c:a', 'pcm_s16le', '-ar', String(sampleRate), '-ac', '2', outWav);

  await new Promise((resolve, reject) => {
    const p = spawn(cfg?.ffmpeg || 'ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = '';
    p.stderr.on('data', d => { err = (err + d).slice(-2000); });
    p.on('error', reject);
    p.on('close', code => code === 0 ? resolve() : reject(new Error(`mix clip audio ffmpeg exit ${code}: ${err.trim()}`)));
  });

  log(`Đã trộn ${active.length} luồng âm thanh gốc từ clip demo vào bản thu cuối.`);
  return outWav;
}
