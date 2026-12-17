import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { runtimeApi, storyboardPrompt } from '../src/prompts.mjs';
import { compileAudioPlan } from '../src/audio-plan.mjs';
import { staticCheck } from '../src/validate.mjs';

const hash = buf => crypto.createHash('sha256').update(buf).digest('hex');
const reviewDir = path.resolve('C:/Users/ADMIN/.gemini/antigravity/brain/9f68b9e3-58f8-499c-bd02-df73d691624f/scratch/dossier-kit-review');
fs.mkdirSync(reviewDir, { recursive: true });

let count = 0;
const pass = s => { count++; console.log('✔ ' + s); };

// 1. Offline Foley SFX + manifest verification (24 existing + 6 new = 30)
const sfxDir = path.resolve('assets/sfx');
const manifest = JSON.parse(fs.readFileSync(path.join(sfxDir, 'manifest.json'), 'utf8'));
const expectedNewSfx = ['paper-slide', 'paper-flip', 'marker-highlight', 'stamp-slam', 'teletype-tick', 'cash-drop'];
assert.ok(manifest.samples.length >= 30, `Expected >=30 SFX samples, got ${manifest.samples.length}`);
for (const id of expectedNewSfx) {
  const entry = manifest.samples.find(s => s.id === id);
  assert.ok(entry, `Missing SFX in manifest: ${id}`);
  assert.ok(fs.existsSync(path.join(sfxDir, entry.file)), `Missing WAV file: ${entry.file}`);
}
pass('All 6 offline Dossier Foley SFX exist in manifest & WAV disk files');

// 2. Audio compilation with new actionTypes + cash-drop sample
const timeline = {
  duration: 8,
  bpm: 96,
  scenes: [
    { start: 0, dur: 2 },
    { start: 2, dur: 2 },
    { start: 4, dur: 2 },
    { start: 6, dur: 2 },
  ],
  events: [
    { id: 'ev-earth', t: 0.3, scene: 0, action: 'định vị bản đồ' },
    { id: 'ev-paper', t: 2.2, scene: 1, action: 'lật hồ sơ' },
    { id: 'ev-hl', t: 2.8, scene: 1, action: 'bôi vàng chi tiết' },
    { id: 'ev-stamp', t: 3.3, scene: 1, action: 'đóng mộc hồ sơ' },
    { id: 'ev-cash', t: 4.3, scene: 2, action: 'cọc tiền rơi kho' },
  ],
};
const compiledAudio = compileAudioPlan({
  intent: 'Phóng sự điều tra hồ sơ tài chính',
  ending: 'Cắt gọn sau câu hỏi mở',
  bpm: 96,
  space: 0.15,
  musicGain: 0.45,
  sfxGain: 0.85,
  duck: 0.35,
  sections: [
    {
      id: 'sec1',
      start: 0,
      end: 8,
      intent: 'điều tra hồ sơ',
      harmony: 'Am',
      timbre: 'marimba pulse',
      arrangement: { style: 'tension', energy: 0.55 },
    },
  ],
  cues: [
    { id: 'c1', eventId: 'ev-earth', offset: 0, priority: '7', kind: 'action', actionType: 'teletype', count: 6, span: 0.8 },
    { id: 'c2', eventId: 'ev-paper', offset: 0, priority: '8', kind: 'action', actionType: 'paper', count: 3, span: 0.6 },
    { id: 'c3', eventId: 'ev-hl', offset: 0, priority: '8', kind: 'action', actionType: 'highlight', span: 0.4 },
    { id: 'c4', eventId: 'ev-stamp', offset: 0, priority: '9', kind: 'action', actionType: 'stamp', duckOverride: 1 },
    { id: 'c5', eventId: 'ev-cash', offset: 0, priority: '8', kind: 'sample', sampleId: 'cash-drop', gain: 0.72 },
  ],
}, timeline);
assert.ok(compiledAudio.events.some(e => e.sampleId === 'teletype-tick'));
assert.ok(compiledAudio.events.some(e => e.sampleId === 'paper-slide'));
assert.ok(compiledAudio.events.some(e => e.sampleId === 'marker-highlight'));
assert.ok(compiledAudio.events.some(e => e.sampleId === 'stamp-slam'));
assert.ok(compiledAudio.events.some(e => e.sampleId === 'cash-drop'));
pass('compileAudioPlan handles paper, highlight, stamp, teletype actions & cash-drop cleanly');

// 3. Prompt & runtime API docs include all new primitives
const apiDoc = runtimeApi(true);
for (const sym of [
  'deskBackdrop', 'dossierCard', 'markerHighlight', 'stampSlam', 'scatterSlips',
  'docTitleCard', 'telemetryHud', 'scaleVault3D', 'geoEarth3D', 'geoCity3D',
]) {
  assert.ok(apiDoc.includes(sym), `studio-api prompt missing symbol: ${sym}`);
}
assert.ok(storyboardPrompt({ brief: 'Điều tra rửa tiền' }).includes('geoEarth3D'));
pass('Prompt API docs & storyboard prompt surface all 10 new Dossier/Geo helpers');

// 4. Headless Chromium real Canvas2D + WebGL render test across 16:9 and 9:16
const projectCode = `const PROJECT={title:'Dossier & Geo Probe',font:'Be Vietnam Pro',dur:8,fps:30,bpm:96,captions:false,palette:{paper:'#efeae0',ink:'#15181e',accent1:'#38bdf8',accent2:'#ef4444'},motion:{hud:'none',captions:false}};
const SS=[0,2,4,6],VO=[];
function sGeo(t){
  const K=V.kit;
  bg('#060a12');
  if(t<1){
    const p=E.out(seg(t,0,0.95));
    const earth=K.geoEarth3D('earth',{lat:10.77,lon:106.7,toLat:35.68,toLon:139.69,zoom:p,t});
    earth.render({progress:p,t});
    const pt=V.project(earth.targetWorld,earth.camera,{scene:earth.scene});
    if(pt&&pt.visible){
      R.ctx.save();
      R.ctx.strokeStyle='#ef4444';R.ctx.lineWidth=2;
      R.ctx.beginPath();R.ctx.moveTo(pt.x,pt.y);R.ctx.lineTo(pt.x+90,pt.y-55);R.ctx.lineTo(pt.x+250,pt.y-55);R.ctx.stroke();
      R.txt('HO CHI MINH · 10.77°N',pt.x+98,pt.y-72,clamp(Math.min(W,H)*0.02,13,20),'#f8fafc',1,700,'left');
      R.ctx.restore();
    }
    K.telemetryHud({tone:'dark',coords:'10.776°N · 106.701°E',timestamp:'ARCHIVE // 2024',caseId:'CASE #204-VN',label:'VECTOR GEOPOSITIONING',ticker:'TERMINATOR LOCK',t,progress:E.out(seg(t,0,0.35))});
  } else {
    const p=E.out(seg(t,1.0,0.92));
    const city=K.geoCity3D('city',{seed:101,river:true,heroColor:'#ef4444',t});
    city.render({progress:p,t});
    const pt=V.project(city.focusWorld,city.camera,{scene:city.scene});
    if(pt&&pt.visible){
      R.ctx.save();
      R.ctx.strokeStyle='#facc15';R.ctx.lineWidth=2.5;
      R.ctx.beginPath();R.ctx.moveTo(pt.x,pt.y);R.ctx.lineTo(pt.x+75,pt.y-64);R.ctx.lineTo(pt.x+260,pt.y-64);R.ctx.stroke();
      R.txt('TRỤ SỞ TRUNG TÂM · QUẬN 1',pt.x+82,pt.y-82,clamp(Math.min(W,H)*0.022,14,22),'#facc15',1,800,'left');
      R.ctx.restore();
    }
    K.telemetryHud({tone:'dark',coords:'QUẬN 1 · TP.HCM',timestamp:'TÒA NHÀ MỤC TIÊU',caseId:'CASE #204-VN',label:'URBAN MASSING 3D',t,progress:1});
  }
}
function sDesk(t){
  const K=V.kit, land=W>H;
  K.deskBackdrop({tone:'desk',grid:true,t,progress:1});
  const cardX=W*0.06;
  const cardY=land?H*0.14:H*0.10;
  const cardW=land?W*0.56:W*0.88;
  const cardH=land?H*0.72:H*0.54;
  K.dossierCard({
    x:cardX,y:cardY,w:cardW,h:cardH,progress:E.out(seg(t,0,0.45)),angle:-0.018,tab:'DOSSIER 409-B',
    pin:'tack',photo:{label:'NO FREE PHOTO'},code:'HỒ SƠ MẬT · SỞ KHĐT',badge:'KHẨN CẤP',
    title:'MẠNG LƯỚI CÔNG TY VỎ BỌC XUYÊN BIÊN GIỚI',
    subtitle:'Đối chiếu hồ sơ đăng ký & dòng tiền chuyển khoản kỳ 2019–2023',
    rows:[
      {label:'Chủ thể liên kết',value:'1,042 pháp nhân vệ tinh',highlight:false},
      {label:'Dòng chuyển nội bộ',value:'$28.4B USD (2019–2023)',highlight:true,highlightProgress:E.out(seg(t,0.45,0.55))},
      {label:'Trạng thái kiểm toán',value:'MẤT CÂN ĐỐI TÀI SẢN',color:'#b91c1c'},
    ],
    redactedLines:3,unredact:E.out(seg(t,0.7,0.7)),
  });
  // Dedicated yellow marker pullquote bar cleanly placed below evidence card or top-right note without colliding with photo/stamp
  const hlX=land?W*0.64:cardX+cardW*0.08;
  const hlY=land?H*0.85:H*0.89;
  const hlW=land?W*0.30:cardW*0.84;
  K.markerHighlight({x:hlX,y:hlY-12,w:hlW,h:28,progress:E.out(seg(t,0.5,0.5)),color:'#facc15',alpha:0.46});
  R.txt('KEY FINDING: $28.4B TRANSFERRED',hlX+hlW*0.5,hlY+2,clamp(Math.min(W,H)*0.02,13,18),'#fef08a',E.out(seg(t,0.55,0.45)),800,'center');
  K.scatterSlips({
    x:land?W*0.64:W*0.08,y:land?H*0.16:H*0.66,w:land?W*0.30:W*0.84,h:land?H*0.64:H*0.19,
    layout:'scatter',pinLinks:true,highlightIndex:1,seed:7,progress:E.out(seg(t,0.2,0.9)),
    items:[
      {code:'SHELL #01',title:'BVI Holdings',value:'$4.2M',pinned:true},
      {code:'SHELL #02',title:'Sài Gòn Crest',value:'$18.9M',pinned:true,highlight:true},
      {code:'SHELL #03',title:'Meridian Trade',value:'$5.3M',pinned:true},
    ]
  });
  K.stampSlam({
    x:cardX+cardW*(land?0.44:0.46),y:cardY+cardH*(land?0.64:0.80),w:cardW*(land?0.44:0.48),h:cardH*0.18,
    text:'CONFIDENTIAL',subtext:'VERIFIED EXHIBIT',color:'#dc2626',angle:-0.12,progress:E.out(seg(t,1.05,0.55))
  });
  K.telemetryHud({coords:'DESK // ARCHIVE B',timestamp:'EXHIBIT #12',caseId:'CASE #204-VN',label:'EVIDENCE CORRELATION',t,progress:1});
}
function sVault(t){
  const K=V.kit;
  K.deskBackdrop({tone:'noir',vignette:0.8,t,progress:1});
  const p=E.out(seg(t,0,1.45));
  K.scaleVault3D('vault',{cols:4,rows:4,layers:4,currency:'$'}).render({progress:p,t});
  const val=Math.round(R.lerp(0,28.4,E.out(seg(t,0.1,1.25)))*10)/10;
  R.txt('$'+val.toFixed(1)+' BILLION USD',W*0.5,H*0.16,clamp(Math.min(W,H)*0.075,34,74),'#facc15',E.out(seg(t,0.05,0.4)),800,'center');
  R.txt('TỔNG QUY MÔ DÒNG TIỀN RÚT QUA CÁC ĐẦU MỐI',W*0.5,H*0.235,clamp(Math.min(W,H)*0.024,14,24),'#cbd5e1',E.out(seg(t,0.1,0.4)),600,'center');
  K.telemetryHud({tone:'dark',coords:'VAULT // SCALE METRIC',timestamp:'1:1 PALLET MODEL',caseId:'CASE #204-VN',t,progress:1});
}
function sTitle(t){
  V.kit.docTitleCard({
    kicker:'CHƯƠNG CUỐI · CÂU HỎI MỞ',
    title:'Đằng sau bức màn hồ sơ tài chính đó thực sự là ai?',
    question:'Liệu hệ thống kiểm toán mới có kịp ngăn chặn dòng tiền ẩn danh tiếp theo?',
    source:'DELYAI STUDIO · INVESTIGATIVE ARCHIVE',
    variant:'noir',
    progress:E.out(seg(t,0,1.25)),
  });
}
const SCENES=[{dur:2,draw:sGeo},{dur:2,draw:sDesk},{dur:2,draw:sVault},{dur:2,draw:sTitle}];function score(K){}`;

const lintIssues = staticCheck(projectCode);
assert.deepEqual(lintIssues, [], `Unexpected staticCheck issues: ${JSON.stringify(lintIssues)}`);
pass('Generated Dossier/Geo probe code passes staticCheck cleanly');

const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'dossier-kit-')) });
const probeDir = path.join(cfg.projectsDir, 'dossier-probe');
fs.mkdirSync(probeDir);
fs.writeFileSync(path.join(probeDir, 'project.js'), projectCode);

const srv = await startStaticServer(cfg);
let browser;
try {
  browser = await launchBrowser(cfg);

  // 16:9 desktop pass
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(pageUrl(srv.base, 'dossier-probe', { w: 1280, h: 720, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error, { timeout: 25000 });
  assert.equal(await page.evaluate(() => window.__error || null), null);

  // Verify all 10 kit methods are exposed
  const exposed = await page.evaluate(() => {
    const k = window.__p.studio.kit;
    return [
      'deskBackdrop', 'dossierCard', 'markerHighlight', 'stampSlam', 'scatterSlips',
      'docTitleCard', 'telemetryHud', 'scaleVault3D', 'geoEarth3D', 'geoCity3D',
    ].every(name => typeof k[name] === 'function');
  });
  assert.equal(exposed, true, 'All 10 kit methods must be functions on studio.kit');
  pass('All 10 Dossier 2.5D & Geo/Vault 3D methods are attached to V.kit');

  const fGeoEarth = await page.evaluate(() => window.__frame(24, true)); // t=0.8s (Geo Earth)
  const fGeoCity = await page.evaluate(() => window.__frame(54, true));  // t=1.8s (Geo City)
  const fDesk = await page.evaluate(() => window.__frame(108, true));    // t=3.6s (Dossier Desk + Stamp + Slips)
  const fVault = await page.evaluate(() => window.__frame(165, true));   // t=5.5s (3D Scale Vault)
  const fTitle = await page.evaluate(() => window.__frame(228, true));   // t=7.6s (Noir Title Card)

  // Reverse-seek determinism check: scrub backward to frame 108 & 24 and verify identical bytes
  const fDeskBack = await page.evaluate(() => window.__frame(108, true));
  const fEarthBack = await page.evaluate(() => window.__frame(24, true));
  assert.equal(hash(fDesk), hash(fDeskBack), 'Dossier desk frame must be 100% deterministic on reverse scrub');
  assert.equal(hash(fGeoEarth), hash(fEarthBack), 'Geo Earth 3D frame must be 100% deterministic on reverse scrub');
  pass('Backward-scrub determinism holds identically for Canvas2D dossier & WebGL 3D frames');

  assert.deepEqual(await page.evaluate(() => window.__p.errors), []);
  fs.writeFileSync(path.join(reviewDir, '1-geo-earth-16x9.png'), Buffer.from(fGeoEarth, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '2-geo-city-16x9.png'), Buffer.from(fGeoCity, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '3-dossier-desk-16x9.png'), Buffer.from(fDesk, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '4-scale-vault-16x9.png'), Buffer.from(fVault, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '5-noir-title-16x9.png'), Buffer.from(fTitle, 'base64'));
  await page.close();
  pass('Rendered 16:9 Geo Earth, Geo City, Dossier Desk, Scale Vault 3D, and Noir Title PNGs');

  // 9:16 portrait pass + disposal check
  const pPage = await browser.newPage({ viewport: { width: 540, height: 960 } });
  await pPage.goto(pageUrl(srv.base, 'dossier-probe', { w: 540, h: 960, notl: 1 }));
  await pPage.waitForFunction(() => window.__ready || window.__error, { timeout: 25000 });
  assert.equal(await pPage.evaluate(() => window.__error || null), null);
  const fPortraitDesk = await pPage.evaluate(() => window.__frame(108, true));
  fs.writeFileSync(path.join(reviewDir, '6-dossier-portrait-9x16.png'), Buffer.from(fPortraitDesk, 'base64'));
  assert.deepEqual(await pPage.evaluate(() => window.__p.errors), []);

  // Test clean dispose lifecycle
  const disposedCacheSize = await pPage.evaluate(() => {
    window.__p.studio.dispose();
    return window.__p.studio.cache.size;
  });
  assert.equal(disposedCacheSize, 0, 'studio.dispose() must clear cached 3D/grain entries cleanly');
  await pPage.close();
  pass('Portrait 9:16 Dossier rendering and studio.dispose() WebGL resource cleanup pass cleanly');

  console.log(`\n✔ ${count} dossier & geo kit checks passed! PNGs saved to: ${reviewDir}`);
} finally {
  await browser?.close();
  await srv.close();
  fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}
