import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { ingestProjectMedia } from '../src/research.mjs';
import { normalizeVisualAssetMetadata } from '../src/visual-asset-metadata.mjs';
import { planMediaShot } from '../src/media-shot-plan.mjs';
import { buildAtempoChain, collectMediaAudioCues, hasAudioStream, mixProjectVideoAudio } from '../src/media-audio-mix.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'selftest-media-audio-'));

try {
  const cfg = loadConfig();

  // 1. Metadata & shot-plan preserveAudio + audioDb + speed rate validation
  const metaCheck = normalizeVisualAssetMetadata({
    id: 'vid-demo',
    kind: 'video',
    file: 'media/demo.mp4',
    role: 'screen-recording',
    clipRange: { in: 1.2, out: 6.4, rate: 2.5, preserveAudio: true, audioDb: -8 },
  });
  assert.equal(metaCheck.warnings.length, 0);
  assert.equal(metaCheck.metadata.clipRange.preserveAudio, true);
  assert.equal(metaCheck.metadata.clipRange.audioDb, -8);

  const shot = planMediaShot({ contentType: 'demo flow' }, {
    asset: {
      id: 'vid-demo',
      kind: 'video',
      role: 'screen-recording',
      width: 1920,
      height: 1080,
      duration: 10,
      clipRange: metaCheck.metadata.clipRange,
    },
    shotDuration: 4,
    aspect: 16 / 9,
  });
  assert.equal(shot.rate, 2.5);
  assert.equal(shot.preserveAudio, true);
  assert.equal(shot.audioDb, -8);
  assert.equal(buildAtempoChain(1), null);
  assert.equal(buildAtempoChain(1.5), 'atempo=1.500');
  assert.equal(buildAtempoChain(2.5), 'atempo=2.0,atempo=1.250');

  // 2. Buffer-based ingestProjectMedia (used by POST /api/projects/:id/media/raw)
  const silentMp4 = path.join(tmp, 'silent.mp4');
  const toneMp4 = path.join(tmp, 'tone.mp4');
  const baseWav = path.join(tmp, 'mix.wav');

  execFileSync('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'color=c=#0f172a:s=640x360:r=25:d=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', silentMp4,
  ], { stdio: 'ignore' });

  execFileSync('ffmpeg', [
    '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=3',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', toneMp4,
  ], { stdio: 'ignore' });

  // Quiet base bed (-50 dB noise/hum -> effectively silent bed so mixing 440Hz tone clearly changes WAV samples)
  execFileSync('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=3',
    '-c:a', 'pcm_s16le', baseWav,
  ], { stdio: 'ignore' });

  const projDir = path.join(tmp, 'project');
  fs.mkdirSync(projDir, { recursive: true });
  fs.copyFileSync(baseWav, path.join(projDir, 'mix.wav'));

  const added = ingestProjectMedia(projDir, [
    { name: 'Clip không tiếng.mp4', mime: 'video/mp4', buffer: fs.readFileSync(silentMp4) },
    { name: 'Demo có nhạc 440Hz.mp4', mime: 'video/mp4', buffer: fs.readFileSync(toneMp4) },
  ], { ffmpeg: cfg.ffmpeg });
  assert.equal(added.length, 2, 'Buffer ingestion should save both MP4s');

  const silentAsset = added[0];
  const toneAsset = added[1];
  assert.equal(hasAudioStream(cfg, path.join(projDir, silentAsset.file)), false);
  assert.equal(hasAudioStream(cfg, path.join(projDir, toneAsset.file)), true);

  // 3. Declarative cue discovery from storyboard + timeline + visual-assets.json
  toneAsset.clipRange = { in: 0.2, out: 2.7, rate: 2.5, preserveAudio: true, audioDb: -3 };
  silentAsset.clipRange = { in: 0, out: 2, rate: 1, preserveAudio: true, audioDb: -6 };
  fs.writeFileSync(path.join(projDir, 'visual-assets.json'), JSON.stringify({ assets: added }, null, 2));

  fs.writeFileSync(path.join(projDir, 'storyboard.json'), JSON.stringify({
    scenes: [
      { id: 's1', dur: 1.5, mediaIds: [silentAsset.id] },
      { id: 's2', dur: 1.5, mediaIds: [toneAsset.id] },
    ],
  }));
  fs.writeFileSync(path.join(projDir, 'timeline.json'), JSON.stringify({
    duration: 3,
    scenes: [
      { start: 0, dur: 1.5 },
      { start: 1.5, dur: 1.5 },
    ],
  }));

  const cues = collectMediaAudioCues(projDir, []);
  assert.equal(cues.length, 2, 'Both preserved clips appear as cues');

  const mixedPath = await mixProjectVideoAudio(cfg, projDir, path.join(projDir, 'mix.wav'), cues, { sampleRate: 48000 });
  assert.notEqual(mixedPath, path.join(projDir, 'mix.wav'), 'Should produce mix-with-clips.wav when active audio stream exists');
  assert.ok(fs.existsSync(mixedPath), 'Mixed WAV must exist');

  // Verify mixed WAV has non-zero audio energy inside scene 2 (>= 1.5s) where 440Hz tone plays at 2.5x
  const rawPcm = execFileSync('ffmpeg', [
    '-v', 'error', '-ss', '1.6', '-t', '0.5', '-i', mixedPath, '-f', 's16le', '-ac', '1', '-',
  ]);
  let maxAmp = 0;
  for (let i = 0; i + 1 < rawPcm.length; i += 2) {
    maxAmp = Math.max(maxAmp, Math.abs(rawPcm.readInt16LE(i)));
  }
  assert.ok(maxAmp > 500, `Expected audible mixed waveform in scene 2 (>500), got maxAmp=${maxAmp}`);

  // When only silent video has preserveAudio, mixProjectVideoAudio cleanly returns original mix.wav
  const silentOnly = collectMediaAudioCues(projDir, []).filter(c => c.file === silentAsset.file);
  const unchanged = await mixProjectVideoAudio(cfg, projDir, path.join(projDir, 'mix.wav'), silentOnly, { sampleRate: 48000 });
  assert.equal(unchanged, path.join(projDir, 'mix.wav'), 'Silent video should skip mixing cleanly');

  console.log('selftest-media-audio-upload passed:', { maxAmp, cues: cues.length });
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
