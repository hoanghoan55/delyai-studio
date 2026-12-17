#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { listVoices, synthesize, ELEVEN_BASE_PACE, ELEVEN_EN_BASE_PACE } from '../src/tts.mjs';
import {
  DEFAULT_EN_PREVIEW_TEXT,
  DEFAULT_PREVIEW_TEXT,
  ELEVENLABS_PRESET_VOICES,
  nfc,
  resolveElevenLabsTarget,
  resolveVieNeuTarget,
  VIENEU_PRESET_VOICES,
} from '../src/vieneu-voices.mjs';

const ALIAS_IDS = new Set(['motion_agent_voice', 'default']);
const REMOVED_VOICES = new Set(['mạnh dũng', 'minh quân', 'đăng khôi', 'anh khôi', 'hoàng hoan', 'hoang hoan']);

function slugifyVi(value) {
  return nfc(value)
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function ffprobeBin(cfg) {
  const ffmpeg = cfg?.ffmpeg || 'ffmpeg';
  if (cfg?.ffprobe) return cfg.ffprobe;
  if (ffmpeg !== 'ffmpeg') {
    return path.join(path.dirname(ffmpeg), path.basename(ffmpeg).replace(/^ffmpeg/i, 'ffprobe'));
  }
  return 'ffprobe';
}

function probeDuration(cfg, filePath) {
  const raw = execFileSync(
    ffprobeBin(cfg),
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', filePath],
    { encoding: 'utf8', windowsHide: true },
  );
  const dur = Number.parseFloat(String(raw || '').trim());
  if (!Number.isFinite(dur) || dur <= 0.5) {
    throw new Error(`Invalid audio duration (${raw?.trim() || 'NaN'}) for ${filePath}`);
  }
  return Number(dur.toFixed(3));
}

function transcodeWavToMp3(cfg, wavBuf, outMp3Path) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-preview-'));
  const tmpWav = path.join(tmpDir, 'sample.wav');
  const tmpMp3 = outMp3Path + '.tmp.mp3';
  try {
    fs.writeFileSync(tmpWav, wavBuf);
    execFileSync(
      cfg?.ffmpeg || 'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', tmpWav, '-vn', '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '128k', tmpMp3],
      { stdio: 'pipe', windowsHide: true },
    );
    fs.renameSync(tmpMp3, outMp3Path);
  } finally {
    try { fs.rmSync(tmpMp3, { force: true }); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

/* Mẫu nghe thử phải đúng nhịp video thật: tiếng Việt tăng tốc atempo ELEVEN_BASE_PACE, tiếng Anh giữ ELEVEN_EN_BASE_PACE. */
function applyTempoMp3(cfg, inPath, outPath, tempo = 1) {
  const tmp = outPath + '.tempo.mp3';
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', inPath];
  if (Math.abs(tempo - 1) > 0.005) args.push('-filter:a', `atempo=${tempo}`);
  args.push('-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '128k', tmp);
  execFileSync(
    cfg?.ffmpeg || 'ffmpeg',
    args,
    { stdio: 'pipe', windowsHide: true },
  );
  fs.renameSync(tmp, outPath);
}

async function fetchElevenLabsMp3(target, voiceId, text, languageCode = 'vi') {
  const baseUrl = String(target.tts.url || 'https://api.elevenlabs.io').replace(/\/+$/, '');
  const modelId = target.tts.model || 'eleven_v4_turbo';
  const url = `${baseUrl}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': target.tts.key,
      'content-type': 'application/json',
      accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: modelId,
      language_code: languageCode,
    }),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`ElevenLabs HTTP ${res.status} for voice ${voiceId}: ${body.slice(0, 240)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length <= 4096) {
    throw new Error(`ElevenLabs returned unexpectedly small audio (${buf.length} bytes) for voice ${voiceId}`);
  }
  return buf;
}

async function collectVieNeuTargets(vieneuTarget) {
  const seen = new Map();
  const add = (id, preset) => {
    const clean = nfc(id);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (ALIAS_IDS.has(key) || REMOVED_VOICES.has(key)) return;
    if (!seen.has(key)) {
      seen.set(key, { voiceId: clean, preset: Boolean(preset) });
    }
  };
  for (const v of VIENEU_PRESET_VOICES) add(v.id, true);
  /* Giữ các giọng live đã có mẫu từ lần trước: server VieNeu tắt thì không được làm rơi mẫu đã tạo. */
  try {
    const prev = JSON.parse(fs.readFileSync(path.join(loadConfig().root, 'assets', 'voice-previews', 'manifest.json'), 'utf8'));
    for (const p of prev?.previews || []) if (p?.provider === 'vieneu') add(p.voiceId, false);
  } catch {}
  if (vieneuTarget?.tts?.url) {
    try {
      const live = await listVoices(vieneuTarget);
      for (const item of Array.isArray(live) ? live : []) {
        add(item?.voice_id || item?.id || item?.name, false);
      }
    } catch (err) {
      console.warn(`⚠ Could not fetch live VieNeu voices (${err.message}); generating 21 presets only.`);
    }
  }
  return [...seen.values()];
}

const force = process.argv.includes('--force');
const cfg = loadConfig();
const outDir = path.join(cfg.root, 'assets', 'voice-previews');
fs.mkdirSync(outDir, { recursive: true });

const elevenTarget = resolveElevenLabsTarget(cfg);
const vieneuTarget = resolveVieNeuTarget(cfg);
const vieneuVoices = await collectVieNeuTargets(vieneuTarget);

const manifestEntries = [];
const usedFiles = new Set();
let generatedCount = 0;
let skippedCount = 0;

console.log(`Generating voice previews into ${outDir} (force=${force})...`);

// 1. Curated ElevenLabs voices (all preset voices must succeed: vi + en)
for (const v of ELEVENLABS_PRESET_VOICES) {
  const file = `elevenlabs-${v.id}.mp3`;
  if (usedFiles.has(file)) throw new Error(`Duplicate preview filename: ${file}`);
  usedFiles.add(file);
  const lang = v.language === 'en' ? 'en' : 'vi';
  const sampleText = lang === 'en' ? DEFAULT_EN_PREVIEW_TEXT : DEFAULT_PREVIEW_TEXT;
  const pace = lang === 'en' ? ELEVEN_EN_BASE_PACE : ELEVEN_BASE_PACE;
  const outPath = path.join(outDir, file);
  const existsOk = !force && fs.existsSync(outPath) && fs.statSync(outPath).size > 4096;
  if (existsOk) {
    skippedCount++;
  } else {
    if (!elevenTarget?.tts?.key) {
      throw new Error(`Missing TTS_ELEVEN_KEY to generate ElevenLabs preview for ${v.id}`);
    }
    const mp3 = await fetchElevenLabsMp3(elevenTarget, v.id, sampleText, lang);
    const tmpPath = outPath + '.raw.mp3';
    fs.writeFileSync(tmpPath, mp3);
    applyTempoMp3(cfg, tmpPath, outPath, pace);
    fs.rmSync(tmpPath, { force: true });
    generatedCount++;
    console.log(`✔ [elevenlabs:${lang}] ${v.id} -> ${file} (${mp3.length} bytes)`);
  }
  const duration = probeDuration(cfg, outPath);
  const bytes = fs.statSync(outPath).size;
  manifestEntries.push({
    provider: 'elevenlabs',
    voiceId: v.id,
    language: lang,
    ...(lang === 'en' ? { text: sampleText } : {}),
    file,
    url: `/assets/voice-previews/${file}`,
    bytes,
    duration,
  });
}

// 2. VieNeu voices (all 21 presets must succeed; extra live voices warn on failure)
for (const item of vieneuVoices) {
  const slug = slugifyVi(item.voiceId);
  if (!slug) throw new Error(`Empty slug for VieNeu voice: ${item.voiceId}`);
  const file = `vieneu-${slug}.mp3`;
  if (usedFiles.has(file)) throw new Error(`Slug collision (${file}) for VieNeu voice: ${item.voiceId}`);
  usedFiles.add(file);
  const outPath = path.join(outDir, file);
  const existsOk = !force && fs.existsSync(outPath) && fs.statSync(outPath).size > 4096;
  try {
    if (existsOk) {
      skippedCount++;
    } else {
      if (!vieneuTarget?.tts?.url) {
        throw new Error(`Missing VieNeu target URL to generate preview for ${item.voiceId}`);
      }
      const res = await synthesize(vieneuTarget, item.voiceId, DEFAULT_PREVIEW_TEXT);
      transcodeWavToMp3(cfg, res.wav, outPath);
      generatedCount++;
      console.log(`✔ [vieneu] ${item.voiceId} -> ${file} (${fs.statSync(outPath).size} bytes)`);
    }
    const duration = probeDuration(cfg, outPath);
    const bytes = fs.statSync(outPath).size;
    manifestEntries.push({
      provider: 'vieneu',
      voiceId: item.voiceId,
      language: 'vi',
      file,
      url: `/assets/voice-previews/${file}`,
      bytes,
      duration,
    });
  } catch (err) {
    try { fs.rmSync(outPath, { force: true }); } catch {}
    if (item.preset) {
      throw new Error(`Preset VieNeu voice "${item.voiceId}" failed: ${err.message}`);
    }
    console.warn(`⚠ Extra live VieNeu voice "${item.voiceId}" failed (${err.message}); skipping.`);
  }
}

const manifest = {
  version: 1,
  text: DEFAULT_PREVIEW_TEXT,
  format: 'mp3',
  generatedAt: new Date().toISOString(),
  previews: manifestEntries,
};
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

const totalBytes = manifestEntries.reduce((sum, item) => sum + item.bytes, 0);
console.log(`Done: ${manifestEntries.length} total previews (${generatedCount} generated, ${skippedCount} skipped), ${(totalBytes / 1024).toFixed(1)} KB total.`);
