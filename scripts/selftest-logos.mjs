import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadConfig, ROOT } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { codegenPrompt, runtimeApi } from '../src/prompts.mjs';

let count = 0; const pass = s => { count++; console.log('✔ ' + s); };
const DIR = path.join(ROOT, 'assets', 'logos'), MAN = path.join(DIR, 'manifest.json');
const manifest = () => JSON.parse(fs.readFileSync(MAN, 'utf8'));

/* ===== Script đăng ký: idempotent, giữ license, chặn SVG không an toàn ===== */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'logos-src-'));
const savedMan = fs.readFileSync(MAN, 'utf8');
const created = [];
try {
  fs.writeFileSync(path.join(tmp, 'acme.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#297c77"/></svg>');
  execFileSync(process.execPath, ['scripts/fetch-logos.mjs', tmp], { cwd: ROOT, stdio: 'pipe' });
  created.push(path.join(DIR, 'acme.svg'));
  let m = manifest();
  assert.equal(m.logos.length, 1); assert.equal(m.logos[0].id, 'acme');
  assert.match(m.logos[0].license, /Nhãn hiệu/);
  assert.equal(m.logos[0].source, 'user-provided');
  /* Lần hai: khai license riêng thì entry MỚI giữ license, chạy lại lần ba không được xoá nó. */
  m.logos[0].license = 'Giấy phép thử A'; fs.writeFileSync(MAN, JSON.stringify(m, null, 2) + '\n');
  execFileSync(process.execPath, ['scripts/fetch-logos.mjs', tmp], { cwd: ROOT, stdio: 'pipe' });
  m = manifest();
  assert.equal(m.logos.length, 1, 'chạy lại không nhân đôi entry');
  assert.equal(m.logos[0].license, 'Giấy phép thử A', 'không xoá license đã khai');
  /* SVG có script / tài nguyên ngoài phải bị từ chối. */
  const bad = fs.mkdtempSync(path.join(os.tmpdir(), 'logos-bad-'));
  fs.writeFileSync(path.join(bad, 'evil.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  let failed = false;
  try { execFileSync(process.execPath, ['scripts/fetch-logos.mjs', bad], { cwd: ROOT, stdio: 'pipe' }); } catch { failed = true; }
  assert.equal(failed, true, 'SVG có script phải bị từ chối');
  assert.equal(fs.existsSync(path.join(DIR, 'evil.svg')), false);
  pass('Logo registration is idempotent, keeps licence text and rejects unsafe SVG');
} finally {
  fs.writeFileSync(MAN, savedMan);
  for (const f of created) fs.rmSync(f, { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
}

/* ===== Prompt: manifest rỗng thì cấm vẽ lại; có logo thì chỉ cho đúng id đó ===== */
const board = { title: 't', scenes: [], creative: null, font: 'Geist' };
const tl = { scenes: [], vo: [], duration: 10, fps: 30, bpm: 100, bar: 2 };
const empty = codegenPrompt({ sb: board, tl, header: '', format: 'youtube' });
assert.match(empty, /Chưa cài logo thương hiệu nào/);
assert.match(empty, /KHÔNG vẽ lại logo/);
assert.match(empty, /icon.*huy hiệu.*ĐƯỢC PHÉP.*V\.svg/s);
assert.match(runtimeApi(true), /V\.logo/, 'runtime API phải tài liệu hoá V.logo');

const backup = fs.readFileSync(MAN, 'utf8');
try {
  fs.writeFileSync(MAN, JSON.stringify({ version: 1, logos: [{ id: 'claude', file: 'claude.svg', name: 'Claude' }] }, null, 2));
  const withLogo = codegenPrompt({ sb: board, tl, header: '', format: 'youtube' });
  assert.match(withLogo, /CÓ SẴN.*claude/);
  assert.ok(!/Chưa cài logo thương hiệu nào/.test(withLogo));
} finally { fs.writeFileSync(MAN, backup); }
pass('Codegen prompt lists registered ids and forbids redrawing when none are installed');

/* ===== Runtime: id lạ ném lỗi, id có thật thì tải và vẽ được ===== */
const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'logos-proj-')) });
const dir = path.join(cfg.projectsDir, 'probe'); fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'project.js'), `
const PROJECT={title:'Logo probe',font:'Geist',dur:2,fps:30,bpm:100,captions:false,
 palette:{ink:'#182635',paper:'#edf1f5',accent1:'#297c77',accent2:'#df8657'},motion:{hud:'none'}};
const SS=[0],VO=[];
function setup(V){V.logo('mark','probe');}
function s1(t){bg('#edf1f5');V.drawLogo('mark',{x:W*.3,y:H*.3,w:W*.4,h:H*.4});}
const SCENES=[{dur:2,draw:s1}];function score(K){}`);
const srv = await startStaticServer(cfg); let browser;
const logoBackup = fs.readFileSync(MAN, 'utf8'), logoFile = path.join(DIR, 'probe.svg');
try {
  fs.writeFileSync(logoFile, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#297c77"/></svg>');
  fs.writeFileSync(MAN, JSON.stringify({ version: 1, logos: [{ id: 'probe', file: 'probe.svg', name: 'Probe' }] }, null, 2));
  browser = await launchBrowser(cfg);
  const page = await browser.newPage();
  await page.goto(pageUrl(srv.base, 'probe', { w: 640, h: 360, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error);
  assert.equal(await page.evaluate(() => window.__error || null), null);
  const px = await page.evaluate(async () => {
    const cv = window.__p.canvas, c = cv.getContext('2d', { willReadFrequently: true });
    await window.__p.drawFrame(.5, true);
    const d = c.getImageData(Math.round(cv.width * .5), Math.round(cv.height * .5), 1, 1).data;
    return [...d];
  });
  assert.notDeepEqual(px.slice(0, 3), [237, 241, 245], 'logo phải vẽ ra điểm ảnh khác nền');
  /* id không đăng ký: ném lỗi nêu rõ, và KHÔNG tạo request ra ngoài kho. */
  const unknown = await page.evaluate(async () => { try { await window.__p.studio.logo('x', 'khong-co'); return 'no-error'; } catch (e) { return e.message; } });
  assert.match(unknown, /chưa được đăng ký/);
  const bad = await page.evaluate(async () => { try { await window.__p.studio.logo('y', '../etc/passwd'); return 'no-error'; } catch (e) { return e.message; } });
  assert.match(bad, /a-z, 0-9 and dashes/);
  await page.close();
  pass('V.logo loads a registered id and rejects unknown or path-like ids');
} finally {
  fs.writeFileSync(MAN, logoBackup);
  fs.rmSync(logoFile, { force: true });
  await browser?.close(); await srv.close(); fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}

/* ===== Manifest rỗng: project gọi V.logo phải báo lỗi rõ, không vẽ ô trống ===== */
const cfg2 = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'logos-empty-')) });
const d2 = path.join(cfg2.projectsDir, 'probe'); fs.mkdirSync(d2);
fs.writeFileSync(path.join(d2, 'project.js'), `
const PROJECT={title:'Empty',font:'Geist',dur:2,fps:30,bpm:100,captions:false,
 palette:{ink:'#182635',paper:'#edf1f5',accent1:'#297c77',accent2:'#df8657'},motion:{hud:'none'}};
const SS=[0],VO=[];
function setup(V){V.logo('mark','claude');}
function s1(t){bg('#edf1f5');}
const SCENES=[{dur:2,draw:s1}];function score(K){}`);
const srv2 = await startStaticServer(cfg2); let b2;
try {
  b2 = await launchBrowser(cfg2);
  const page = await b2.newPage();
  await page.goto(pageUrl(srv2.base, 'probe', { w: 320, h: 180, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error);
  const err = await page.evaluate(() => window.__error || null);
  assert.match(String(err), /chưa được đăng ký/);
  await page.close();
  pass('An unregistered logo fails loudly instead of drawing an empty box');
} finally { await b2?.close(); await srv2.close(); fs.rmSync(cfg2.projectsDir, { recursive: true, force: true }); }

console.log(`\n${count} kiểm thử logo đạt.`);
