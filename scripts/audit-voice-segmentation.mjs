#!/usr/bin/env node
// Explicit real-TTS probe. Never part of npm test; no project artifacts are changed.
import fs from 'node:fs';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { normalizeNarrative, segmentNarrative } from '../src/narrative.mjs';
import { ensureVoice, synthesizeAll } from '../src/tts.mjs';

const projectId = process.argv[2];
if (!projectId) throw new Error('Usage: node scripts/audit-voice-segmentation.mjs <existing-project-id>');
const cfg = loadConfig(), agent = new Agent(cfg), dir = agent.dir(projectId);
const original = normalizeNarrative(JSON.parse(fs.readFileSync(path.join(dir, 'narrative.json'), 'utf8')));
const split = segmentNarrative(original), voiceCfg = agent.cfgFor(projectId);
const outputDir = path.join(cfg.root, '.cache', 'voice-segment-smoke', projectId);
fs.mkdirSync(outputDir, { recursive: true });
const voiceId = await ensureVoice(voiceCfg);
const items = await synthesizeAll(voiceCfg, voiceId, split.utterances.map(u => ({ say: u.text })), path.join(outputDir, 'vo'), {
  cacheDir: path.join(voiceCfg.cacheDir, 'tts'), onProgress: p => console.log(`${p.done}/${p.total}: ${p.d}s${p.cached ? ' cache' : ''}`),
});
const report = { projectId, originalClips: original.utterances.length, splitClips: split.utterances.length,
  unchangedScript: original.script === split.script,
  totalSpeechSeconds: +items.reduce((n, x) => n + x.d, 0).toFixed(3),
  clips: items.map((item, i) => ({ id: split.utterances[i].id, d: item.d, cached: item.cached, file: item.file })) };
fs.writeFileSync(path.join(outputDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
