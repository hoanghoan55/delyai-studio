import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig, ROOT } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { normalizeStoryboard } from '../src/agent.mjs';
import { makeHeader } from '../src/timeline.mjs';
import { storyboardPrompt } from '../src/prompts.mjs';

const hash = s => crypto.createHash('sha256').update(s).digest('hex');
let count = 0; const pass = s => { count++; console.log('✔ ' + s); };

/* ===== Hợp đồng dữ liệu: chỉ ba số 0..1, thiếu thì null ===== */
const base = { scenes: [{ name: 's', dur: 2, lines: [{ text: 'một' }] }] };
const sb = f => normalizeStoryboard({ ...base, finish: f }, { fonts: ['Geist'], language: 'vi' });
assert.equal(sb(undefined).finish, null, 'không khai thì null');
assert.equal(sb({}).finish, null, 'object rỗng thì null');
assert.equal(sb({ grain: 0, vignette: 0, grade: 0 }).finish, null, 'toàn 0 thì null, không vẽ gì');
assert.deepEqual(sb({ grain: .35, vignette: .25, grade: .2 }).finish, { grain: .35, vignette: .25, grade: .2 });
assert.deepEqual(sb({ grain: 5, vignette: -3, grade: 9 }).finish, { grain: 1, vignette: 0, grade: 1 }, 'clamp 0..1');
assert.equal(sb({ grain: .3, tint: 'red' }).finish.tint, undefined, 'tint không phải #RRGGBB thì bỏ');
assert.equal(sb({ grain: .3, tint: '#297c77' }).finish.tint, '#297c77');
/* Header chỉ mang finish khi có — project cũ không đổi byte. */
const tl = { scenes: [{ start: 0, dur: 2, bars: 1 }], vo: [], duration: 2, fps: 30, bpm: 100, bar: 2, timing: 'editorial' };
assert.equal(makeHeader({ title: 't', font: 'Geist', tl, creative: { planningVersion: 4 } }).includes('finish'), false);
assert.match(makeHeader({ title: 't', font: 'Geist', tl, creative: { planningVersion: 4 }, finish: { grain: .3 } }), /"finish":\{"grain":0\.3\}/);
/* Planner phải được dặn chọn theo chất liệu, và JSON contract phải có trường. */
const plan = storyboardPrompt({ brief: 'x', duration: 30 });
assert.match(plan, /finish.*grain.*vignette.*grade/s);
assert.match(plan, /"finish":\{"grain"/);
pass('finish is clamped to three 0..1 numbers, absent by default, and carried into the header');

/* ===== Hành vi ảnh: tất định, phủ hình nhưng KHÔNG phủ chữ, và không tự báo HỞ NỀN ===== */
const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'finish-')) });
const dir = path.join(cfg.projectsDir, 'probe'); fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'project.js'), `
const PROJECT={title:'Finish probe',font:'Geist',dur:2,fps:30,bpm:100,safe:{top:.06,bottom:.08,side:.06},
 captions:{y:.9},palette:{ink:'#182635',paper:'#edf1f5',accent1:'#297c77',accent2:'#df8657'},motion:{hud:'none'}};
const SS=[0],VO=[];
function s1(t){bg('#d8dde3');R.txt('CHỮ SẮC NÉT',W/2,H*.4,R.U*6,'#111',1,700);}
const SCENES=[{dur:2,draw:s1}];function score(K){}`);
const srv = await startStaticServer(cfg); let browser;
try {
  browser = await launchBrowser(cfg);
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(pageUrl(srv.base, 'probe', { w: 640, h: 360, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error);
  assert.equal(await page.evaluate(() => window.__error || null), null);
  const plain = await page.evaluate(() => window.__frame(20, true));

  const withFinish = await page.evaluate(() => {
    window.__p.proj.PROJECT.finish = { grain: .6, vignette: .9, grade: .8 };
    return window.__frame(20, true);
  });
  assert.notEqual(hash(plain), hash(withFinish), 'finish phải đổi điểm ảnh thật');
  /* Phụ đề/chữ là lớp ĐỌC: _finish chạy trước _captions nên chữ không bị hạt phủ. Đo bằng cách so
     độ lệch chuẩn trong hộp chữ — nếu hạt phủ lên, phương sai tăng rõ rệt. */
  const sharp = await page.evaluate(() => {
    const cv = window.__p.canvas, W = cv.width, H = cv.height, c = cv.getContext('2d', { willReadFrequently: true });
    const d = c.getImageData(Math.round(W * .25), Math.round(H * .34), Math.round(W * .5), Math.round(H * .12)).data;
    let s = 0, s2 = 0, n = 0; for (let i = 0; i < d.length; i += 4) { const v = d[i]; s += v; s2 += v * v; n++; }
    return Math.sqrt(s2 / n - (s / n) ** 2);
  });
  await page.evaluate(() => { delete window.__p.proj.PROJECT.finish; });
  const sharpPlain = await page.evaluate(() => {
    const cv = window.__p.canvas, W = cv.width, H = cv.height, c = cv.getContext('2d', { willReadFrequently: true });
    const d = c.getImageData(Math.round(W * .25), Math.round(H * .34), Math.round(W * .5), Math.round(H * .12)).data;
    let s = 0, s2 = 0, n = 0; for (let i = 0; i < d.length; i += 4) { const v = d[i]; s += v; s2 += v * v; n++; }
    return Math.sqrt(s2 / n - (s / n) ** 2);
  });
  assert.ok(Math.abs(sharp - sharpPlain) < 6, `chữ bị hạt phủ: sd ${sharp.toFixed(1)} vs ${sharpPlain.toFixed(1)}`);
  pass('Finish changes pixels but runs under the text layer');

  /* Tất định: cùng t qua nhiều seek lộn xộn ra cùng byte. */
  const a = await page.evaluate(() => { window.__p.proj.PROJECT.finish = { grain: .6, vignette: .5, grade: .4 }; return window.__frame(20, true); });
  await page.evaluate(() => { for (const i of [55, 9, 33]) window.__frame(i, true); });
  const b = await page.evaluate(() => window.__frame(20, true));
  assert.equal(hash(a), hash(b), 'grain phải tất định theo t');
  pass('Grain is deterministic across backward seeks');

  /* Vignette trần .18 không được biến cổng HỞ NỀN thành dương giả.
     Trước tiên đo rằng cổng thật sự chạy trên project này với finish tối đa. */
  const report = await page.evaluate(async () => {
    window.__p.proj.PROJECT.finish = { grain: 1, vignette: 1, grade: 1 };
    const rep = await window.__validate();
    return { errors: rep.errors || [], gaps: (rep.warns || []).filter(w => /HỞ NỀN/.test(w)) };
  });
  const sig = await page.evaluate(async () => {
    delete window.__p.proj.PROJECT.finish;
    const rep = await window.__validate();
    return { errors: rep.errors || [], gaps: (rep.warns || []).filter(w => /HỞ NỀN/.test(w)) };
  });
  /* Cổng phải IM ở cả hai trường hợp: nền cảnh này là #d8dde3 (sáng), nên vignette .18 vẫn để mép
     trên ngưỡng đen tuyệt đối. Nếu cổng kêu thì trần đã bị nâng quá tay. */
  assert.deepEqual(report.gaps, [], 'finish không được sinh cảnh báo HỞ NỀN: ' + JSON.stringify(report.gaps));
  assert.deepEqual(sig.gaps, [], 'baseline cũng phải im (nếu không thì phép so vô nghĩa)');
  assert.deepEqual(report.errors, [], 'finish không được làm cảnh lỗi');
  pass('Max-strength finish stays above the black-edge threshold the validator measures');

  assert.deepEqual(errors, []);
  await page.close();
  console.log(`\n${count} kiểm thử finish đạt.`);
} finally { await browser?.close(); await srv.close(); fs.rmSync(cfg.projectsDir, { recursive: true, force: true }); }
