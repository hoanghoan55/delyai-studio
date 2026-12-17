// Reproducible audio/MP4 audition without model or TTS calls. Optional: --voice-dir <existing vo directory>.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { loadConfig, ROOT } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { parseWav, encodeWav } from '../src/wav.mjs';
import { renderProject } from '../src/render.mjs';

const args = process.argv.slice(2), voiceArg = args.indexOf('--voice-dir');
const voiceDir = voiceArg >= 0 ? args[voiceArg + 1] : null;
const output = path.join(ROOT, '.cache', 'theme-audio-audit');
const cfg = loadConfig(); cfg.projectsDir = path.join(output, 'projects');
fs.mkdirSync(cfg.projectsDir, { recursive: true });
const agent = new Agent(cfg);
const cases = [
  { name: 'technology', brief: 'Giới thiệu GitHub API và code cho lập trình viên' },
  { name: 'nature', brief: 'Khám phá thiên nhiên, rừng và biển' },
  { name: 'playful', brief: 'Trò chơi vui nhộn dành cho trẻ em' },
];
const report = [];
for (const item of cases) {
  const id = agent.create(item.brief, { title: `Theme audio ${item.name}`, duration: 12 });
  const dir = agent.dir(id), voDir = path.join(dir, 'vo'); fs.mkdirSync(voDir, { recursive: true });
  const starts = [.7, 3.1, 5.7, 8.3];
  const vo = starts.map((t, i) => {
    const file = `vo/vo-0${i + 1}.wav`, dest = path.join(dir, file);
    if (voiceDir) fs.copyFileSync(path.join(voiceDir, `vo-0${i + 1}.wav`), dest);
    else fs.writeFileSync(dest, encodeWav(Float32Array.from({ length: 66150 }, (_, n) => Math.sin(n * .041) * .12), 44100));
    const wav = parseWav(fs.readFileSync(dest));
    return { t, d: wav.samples.length / wav.sr, file, x: `Câu ${i + 1}`, scene: 0 };
  });
  const tl = { duration: 12, fps: 30, bpm: 100, bar: 2.4, scenes: [{ start: 0, dur: 12, bars: 5 }], vo,
    events: [{ id: 's1-type', scene: 0, t: 1.5, action: 'Gõ chữ trong terminal' },
      { id: 's1-connect', scene: 0, t: 5.2, action: 'Kết nối các nút' },
      { id: 's1-result', scene: 0, t: 10, action: 'Kết quả hoàn thành' }], shots: [] };
  const sb = { title: item.brief, font: 'Geist', creative: { planningVersion: 4, intent: item.brief },
    scenes: [{ name: 'Một cảnh', visual: item.brief, render_plan: {}, lines: [] }] };
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(tl));
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(sb));
  const plan = await agent.stageAudioPlan(id);
  const body = "function s1(t){bg('#101a2b');ctx.fillStyle='#41c5f1';ctx.fillRect(80+t*5,60,45,45);}\nconst SCENES=[{dur:12,draw:s1}];";
  agent._writeProject(id, body, 'theme audio audit');
  agent.saveMeta(id, { validation: { ok: true, motionAudit: { ok: true } } });
  const review = await agent.stageAudioReview(id);
  assert.equal(review?.status, 'measured', `stem review ${item.name}`);
  const render = await renderProject(cfg, id, { width: 320, height: 180, loudnorm: true });
  const margins = review.voice.map(v => v.musicMarginDb).filter(Number.isFinite).sort((a, b) => a - b);
  const row = { name: item.name, id, identity: JSON.parse(fs.readFileSync(path.join(dir, 'audio-plan.json'))).authored.generator.identity,
    musicEvents: plan.events.filter(e => e.bus === 'music').length, sfxEvents: plan.events.filter(e => e.bus === 'sfx').length,
    musicMarginDb: margins[Math.floor(margins.length / 2)], warnings: review.warnings,
    calibration: JSON.parse(fs.readFileSync(path.join(dir, 'audio-plan.json'))).mixCalibration || null,
    finalLoudness: render.finalLoudness, mp4: render.out, musicWav: path.join(dir, 'audio-stems', 'music.wav') };
  report.push(row); console.log(JSON.stringify(row));
}
fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
console.log(`Theme audio audit: ${path.join(output, 'report.json')}`);
