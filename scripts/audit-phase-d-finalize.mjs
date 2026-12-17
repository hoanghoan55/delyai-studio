import fs from 'node:fs';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig, ROOT } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { runFfmpeg } from '../src/render.mjs';
import { transcribeWav, alignSyllables } from '../src/deepgram.mjs';

const cfg = loadConfig(); cfg.qa.python = process.env.PHASE_D_PYTHON || cfg.qa.python;
const prior = JSON.parse(fs.readFileSync(path.join(ROOT, 'bench/phase-d-real.json')));
const thirty = JSON.parse(fs.readFileSync(path.join(ROOT, 'bench/phase-d-30-real.json')));
const ids = [prior.cases[0].id, thirty.id, prior.cases[1].id];
const file = path.join(ROOT, 'bench/phase-d-final-summary.json');
const report = { started: prior.started, finalized: null, realServices: true, listening: 'unreviewed: no subjective audio listening channel', monetaryCost: 'unknown: no verified private router/provider billing rates', cases: [] };
const save = () => fs.writeFileSync(file, JSON.stringify(report, null, 2));
for (const id of ids) {
  const a = new Agent(cfg, { log: console.log }), dir = a.dir(id), entry = { id, started: new Date().toISOString() };
  report.cases.push(entry); save(); const start = Date.now();
  try {
    a._writeProject(id, a.currentBody(id), 'Phase D final caption cues and safe placement verification');
    const valid = await a.stageValidate(id, { repairs: 0 }); entry.validation = valid;
    if (!valid.ok) throw new Error(valid.errors.join('; '));
    entry.critique = await a.stageCritique(id); entry.audio = await a.stageAudioReview(id);
    entry.render = await a.render(id, { width: 1280, height: 720, fps: 30, samples: 1 });
    const sb = JSON.parse(fs.readFileSync(path.join(dir, 'storyboard.json'))), tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json')));
    const wav = path.join(dir, 'final-decoded-16k.wav');
    await runFfmpeg(cfg, ['-i', path.join(dir, 'out.mp4'), '-vn', '-ac', '1', '-ar', '16000', wav]);
    const recognized = await transcribeWav(cfg, wav), expected = sb.scenes.flatMap(s => s.lines.map(l => l.say)).join(' ');
    const aligned = alignSyllables(expected, recognized.words, tl.duration);
    entry.asr = { scope: 'recognition of final MP4 audio; not a subjective listening review', expected, transcript: recognized.words.map(w => w.w).join(' '), matched: aligned.matched, total: aligned.length, ratio: aligned.matched / aligned.length, seconds: tl.duration };
    const server = await startStaticServer(cfg); let browser;
    try {
      browser = await launchBrowser(cfg); const page = await browser.newPage(); await page.goto(pageUrl(server.base, id, { w: 960, h: 540 }, cfg));
      await page.waitForFunction(() => window.__ready || window.__error);
      entry.frames = [];
      const points = [...new Set(tl.scenes.flatMap(s => [s.start + s.dur * .2, s.start + s.dur * .65, s.start + s.dur * .93]))];
      fs.mkdirSync(path.join(dir, 'phase-d-frames'), { recursive: true });
      for (let i = 0; i < points.length; i++) {
        const at = points[i], name = `phase-d-frames/${String(i).padStart(2, '0')}-${at.toFixed(2)}.png`;
        fs.writeFileSync(path.join(dir, name), Buffer.from(await page.evaluate(t => window.__frame(Math.round(t * 30), true), at), 'base64')); entry.frames.push({ at, file: name });
      }
      entry.captionCues = await page.evaluate(() => { window.__p.drawAt(1); return window.__p._captionCues?.length || 0; });
    } finally { await browser?.close(); await server.close(); }
    entry.state = 'rendered';
  } catch (e) { entry.state = 'failed'; entry.error = e.message; }
  const m = a.meta(id); Object.assign(entry, { cost: m.cost, qa: m.qa, production: a.productionState(id), secondsFinalization: (Date.now() - start) / 1000 });
  save(); console.log(JSON.stringify({ id, state: entry.state, error: entry.error, cost: entry.cost, asr: entry.asr?.ratio }));
}
report.finalized = new Date().toISOString(); report.totalTokens = report.cases.reduce((s, c) => s + (c.cost?.into || 0) + (c.cost?.out || 0), 0); save();
