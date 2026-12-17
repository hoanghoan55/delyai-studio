// Render audio comparisons without modifying any project or calling model/TTS services.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { loadConfig, ROOT } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { compileAudioPlan } from '../src/audio-plan.mjs';
import { reviewAudioStems } from '../src/audio-review.mjs';

const cfg = loadConfig(), output = path.join(ROOT, '.cache/audio-upgrade-ab');
fs.mkdirSync(output, { recursive: true });
const ids = process.argv.slice(2);
if (!ids.length) ids.push('20261015-135259-tao-video-15s-gioi-thieu-nvidia', '20261015-133724-gioi-thieu-applio-ung-dung-clone-giong-h');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const report = { subjectiveListening: 'pending user A/B listening', modelCalls: 0, cases: [] };
const snapshot = dir => Object.fromEntries(fs.readdirSync(dir).filter(f => /^(project\.js|header\.js|storyboard\.json|timeline\.json)$|\.wav$/.test(f)).map(f => [f, hash(path.join(dir, f))]));
let server, browser;
try {
  server = await startStaticServer(cfg); browser = await launchBrowser(cfg);
  for (const id of ids) {
    assert.match(id, /^[a-z0-9-]+$/);
    const dir = path.join(cfg.projectsDir, id), originalHashes = snapshot(dir), tl = read(path.join(dir, 'timeline.json'));
    const authored = read(path.join(dir, 'audio-plan.json')).authored, dest = path.join(output, id);
    fs.mkdirSync(dest, { recursive: true });
    for (const stem of ['mix', 'music', 'sfx', 'vo']) fs.copyFileSync(path.join(dir, 'audio-stems', `${stem}.wav`), path.join(dest, `A-${stem}.wav`));
    const before = read(path.join(dir, 'audio-stems/review.json'));
    const mixedRaw = { ...authored, mix: { mode: 'balanced', musicDb: -10, sfxDb: -3, musicDuckDb: -4, sfxDuckDb: -1.5 } };
    const finalRaw = { ...mixedRaw, sections: authored.sections.map((s, i) => ({ ...s, bgmId: undefined, notes: [],
      arrangement: { style: s.bgmId || 'cinematic', energy: s.bgmId === 'chill' ? .45 : .7,
        rootMidi: s.bgmId === 'upbeat' ? 60 : s.bgmId === 'cinematic' ? 62 : 57,
        mode: s.bgmId === 'upbeat' ? 'major' : 'minor',
        layers: s.bgmId === 'chill' ? ['bass', 'pad', 'arp'] : ['bass', 'pad', 'arp', 'drums'] },
      groove: { bpm: tl.bpm, swing: .12, humanizeMs: 6, velocityJitter: .15 },
    })), cues: authored.cues.map(c => ({ id: c.id, eventId: c.eventId, offset: c.offset, priority: c.priority,
      kind: 'action', actionType: ['boom', 'drop', 'punch'].includes(c.sampleId) ? 'impact' : c.sampleId === 'glitch' ? 'glitch' : ['riser', 'whoosh'].includes(c.sampleId) ? 'transition' : 'reveal',
      gain: c.gain ?? .4, pan: c.pan ?? 0, span: c.sampleId === 'glitch' ? .4 : .3 })) };
    const page = await browser.newPage(); await page.goto(pageUrl(server.base, id, { w: 480, h: 270 }, cfg));
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => window.__error || null), null);
    const entry = { id, duration: tl.duration, before: { voice: before.voice, warnings: before.warnings }, variants: {} };
    for (const [name, raw] of [['B-mixer', mixedRaw], ['C-final', finalRaw]]) {
      const plan = compileAudioPlan(raw, tl), stems = {};
      await page.evaluate(plan => { window.__p.proj.PROJECT.audioPlan = plan; }, plan);
      for (const stem of ['mix', 'music', 'sfx', 'vo']) {
        const audio = await page.evaluate(stem => window.__p.renderAudio(stem), stem);
        const file = `${name}-${stem}.wav`; fs.writeFileSync(path.join(dest, file), Buffer.from(audio.wav, 'base64'));
        assert.equal(audio.metrics.clipped, 0, `${id} ${name}/${stem}: clipping`);
        assert.deepEqual(audio.issues, [], `${id} ${name}/${stem}: issues`);
        stems[stem] = { file, metrics: audio.metrics, issues: audio.issues, cues: audio.cues };
      }
      assert.equal(hash(path.join(dest, `${name}-vo.wav`)), hash(path.join(dest, 'A-vo.wav')), 'VO must be byte-identical');
      const measured = reviewAudioStems(stems, { ...tl, audioPlan: plan });
      const margins = measured.voice.map(v => v.musicMarginDb).filter(Number.isFinite).sort((a, b) => a - b);
      entry.variants[name] = { musicMarginDb: margins[Math.floor(margins.length / 2)], sfxEvents: plan.events.filter(e => e.bus === 'sfx').length,
        musicEvents: plan.events.filter(e => e.bus === 'music').length, warnings: measured.warnings,
        peak: stems.mix.metrics.peak, voiceIdentical: true };
      fs.writeFileSync(path.join(dest, `${name}-review.json`), JSON.stringify(measured, null, 2));
      fs.writeFileSync(path.join(dest, `${name}-plan.json`), JSON.stringify(plan, null, 2));
      assert.ok(entry.variants[name].musicMarginDb >= 6 && entry.variants[name].musicMarginDb < 24, `${id}/${name}: music balance ${entry.variants[name].musicMarginDb}`);
    }
    assert.deepEqual(snapshot(dir), originalHashes, 'Project source/VO must remain unchanged');
    entry.projectUnchanged = true; report.cases.push(entry); await page.close();
    console.log(JSON.stringify({ id, variants: entry.variants }));
  }
} finally {
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  await browser?.close(); await server?.close();
}
console.log('A/B audio:', output);
