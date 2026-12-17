import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { assertRuntimeTimeline } from '../src/render-input-check.mjs';
import { validateProject } from '../src/validate.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-render-input-')), dir = path.join(root, 'sample');
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'project.js'), `const PROJECT={title:'test',font:'Arial',fps:30,dur:2,bpm:100,captions:{y:.8},creative:{planningVersion:4}};const SS=[0],VO=[];function s1(t){bg('#112233');}const SCENES=[{dur:2,draw:s1}];function score(K){}`);
fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify({ vo: [{ t: 0, d: 2, x: 'phụ đề rõ ràng', file: 'missing.wav' }], scenes: [{ start: 0, dur: 2 }] }));
const cfg = loadConfig({ projectsDir: root }), server = await startStaticServer(cfg), browser = await launchBrowser(cfg);
try {
  const digests = [];
  for (let i = 0; i < 3; i++) {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.goto(pageUrl(server.base, 'sample', { w: 640, h: 360 }, cfg));
    await page.waitForFunction(() => window.__ready || window.__error);
    await assertRuntimeTimeline(page, dir);
    const data = await page.evaluate(async () => ({ frame: await window.__frame(30, false), captions: window.__p._captionCues }));
    assert.ok(data.captions.some(cue => cue.x.includes('phụ đề')));
    digests.push(createHash('sha256').update(Buffer.from(data.frame, 'base64')).digest('hex')); await page.close();
  }
  assert.equal(new Set(digests).size, 1, 'identical frame and captions should be repeatable');
  const page = await browser.newPage();
  await page.route('**/timeline.json?*', route => route.abort());
  await page.goto(pageUrl(server.base, 'sample', { w: 640, h: 360 }, cfg));
  await page.waitForFunction(() => window.__ready || window.__error);
  await assert.rejects(assertRuntimeTimeline(page, dir), /Không nạp đúng timeline/);
  await page.close();
  fs.writeFileSync(path.join(dir, 'project.js'), `const PROJECT={title:'test',font:'Arial',fps:30,dur:2,bpm:100,captions:false};const SS=[0],VO=[];function s1(t){bg('#112233');ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.font='900 '+(H*.22)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff';ctx.fillText('DE NHAU A',W*.5,H*.5);ctx.fillStyle='#7ecfff';ctx.fillText('DE NHAU B',W*.5,H*.59);ctx.restore();}const SCENES=[{dur:2,draw:s1}];function score(K){}`);
  const result = await validateProject(cfg, 'sample');
  assert.ok(result.warns.some(w => /ĐÈ NHAU \(đo điểm ảnh\)/.test(w) && /DE NHAU A/.test(w) && /DE NHAU B/.test(w)), 'genuine overlapping text must still be detected');
  console.log('timeline, caption repeatability and overlapping-text checks passed');
} finally { await browser.close(); await server.close(); fs.rmSync(root, { recursive: true, force: true }); }
