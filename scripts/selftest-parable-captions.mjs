#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CAPTION_STYLES,
  CAPTION_STYLE_IDS,
  normalizeCaptionStyle,
  resolveDefaultCaptionStyle,
} from '../src/caption-styles.mjs';
import { makeHeader } from '../src/timeline.mjs';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { staticCheck } from '../src/validate.mjs';
import { audioIdentity, selectAutoBuiltinBgm } from '../src/theme-audio.mjs';

const hash = buf => crypto.createHash('sha256').update(buf).digest('hex');
const brainDir = path.resolve('C:/Users/ADMIN/.gemini/antigravity/brain/e9055c1f-e910-4664-bd20-3e1b393dcf9d');
fs.mkdirSync(brainDir, { recursive: true });

let passed = 0;
const pass = msg => { passed++; console.log('✔ ' + msg); };

// 1. Shared caption-styles catalog & resolver rules
assert.equal(CAPTION_STYLES.length, 6);
for (const id of ['classic', 'shorts_pop', 'hormozi', 'cinema', 'minimal_tag', 'off']) {
  assert.ok(CAPTION_STYLE_IDS.includes(id), `Missing caption style: ${id}`);
}
assert.equal(normalizeCaptionStyle('HORMOZI'), 'hormozi');
assert.equal(normalizeCaptionStyle(false), 'off');
assert.equal(normalizeCaptionStyle('auto'), 'classic');
assert.equal(resolveDefaultCaptionStyle({ scriptGenre: 'parable_twist', format: 'tiktok' }), 'shorts_pop');
assert.equal(resolveDefaultCaptionStyle({ scriptGenre: 'creator_short', format: 'tiktok' }), 'hormozi');
assert.equal(resolveDefaultCaptionStyle({ scriptGenre: 'explainer', format: 'youtube' }), 'classic');
assert.equal(resolveDefaultCaptionStyle({ captionStyle: 'cinema', scriptGenre: 'parable_twist' }), 'cinema');
assert.equal(resolveDefaultCaptionStyle({ captions: false, captionStyle: 'shorts_pop' }), 'off');

const baseTl = { scenes: [{ start: 0, dur: 4, bars: 2 }], vo: [{ t: 0.2, d: 2.0, x: 'Thế kẹt khó tin', scene: 0 }], duration: 4, fps: 30, bpm: 110, bar: 2, timing: 'editorial' };
const hdrClassic = makeHeader({ title: 'p', hud: 'p', font: 'Be Vietnam Pro', tl: baseTl, format: 'tiktok', creative: { planningVersion: 4 } });
assert.ok(hdrClassic.includes('"captions":{"y":'), 'classic header keeps plain {y}');
assert.ok(!hdrClassic.includes('"style"'), 'classic header omits style field for byte backward compatibility');
const hdrPop = makeHeader({ title: 'p', hud: 'p', font: 'Be Vietnam Pro', tl: baseTl, format: 'tiktok', creative: { planningVersion: 4 }, captionStyle: 'shorts_pop' });
assert.ok(hdrPop.includes('"style":"shorts_pop"'), 'shorts_pop header writes captions.style');
const hdrOff = makeHeader({ title: 'p', hud: 'p', font: 'Be Vietnam Pro', tl: baseTl, format: 'tiktok', creative: { planningVersion: 4 }, captionStyle: 'off' });
assert.ok(hdrOff.includes('"captions":false'), 'off captionStyle sets captions:false');
pass('Caption styles catalog, resolvers & makeHeader contracts pass');

// 2. Audio identity routes parable_twist appropriately
const audKing = audioIdentity('Ngọn giáo đâm thủng mọi thứ đối đầu chiếc khiên của hai vị vua', {}, { scriptGenre: 'parable_twist', styleGuides: ['story_chronicle'] });
assert.equal(audKing.bgmFamily, 'epic-history');
const bgmKing = selectAutoBuiltinBgm(audKing, 45, { noVo: false });
assert.ok(bgmKing?.id, 'epic parable_twist must resolve a builtin BGM');
const audPuzzle = audioIdentity('Nghịch lý chiếc đồng hồ khiến cả thị trấn bối rối', {}, { scriptGenre: 'parable_twist', styleGuides: ['story_chronicle'] });
assert.equal(audPuzzle.bgmFamily, 'quirky-comedy');
pass('parable_twist audio routing distinguishes royal/martial parables from quirky puzzles');

// 3. Agent.applyCaptions switches style & rebuilds built project header immediately
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'parable-cap-'));
const cfg = loadConfig({ projectsDir: tmpRoot });
const agent = new Agent(cfg);
const pid = agent.create('Ngọn giáo và chiếc khiên', { duration: 15, format: 'tiktok', scriptGenre: 'parable_twist', captionStyle: 'shorts_pop' });
assert.equal(agent.meta(pid).captionStyle, 'shorts_pop');
assert.equal(agent.meta(pid).captions, true);

const pDir = agent.dir(pid);
const sbMin = {
  title: 'Spear vs Shield',
  hud: 'Spear vs Shield',
  font: 'Be Vietnam Pro',
  motion: { version: 2, transitions: [] },
  creative: { planningVersion: 4, scriptGenre: 'parable_twist', direction: '2.5D Story' },
  scenes: [{ name: 'Standoff', dur: 4, intensity: 0.7, lines: [{ id: 'u1', text: 'Vạn quân đứng chờ.', d: 2.2 }], render_plan: { engines: ['canvas2d'] } }],
};
const tlMin = {
  duration: 4,
  fps: 30,
  bpm: 112,
  bar: 2,
  timing: 'editorial',
  scenes: [{ start: 0, dur: 4, bars: 2, intensity: 0.7 }],
  vo: [{ t: 0.15, d: 2.2, x: 'Hai vạn quân đứng chờ ngoài thành.', scene: 0 }],
};
fs.writeFileSync(path.join(pDir, 'storyboard.json'), JSON.stringify(sbMin));
fs.writeFileSync(path.join(pDir, 'timeline.json'), JSON.stringify(tlMin));
fs.writeFileSync(path.join(pDir, 'body.js'), 'function s1(t){bg("#111");}\nconst SCENES=[{dur:4,draw:s1}];');

const resHormozi = agent.applyCaptions(pid, { captions: true, captionStyle: 'hormozi' });
assert.equal(resHormozi.rebuiltHeader, true);
assert.equal(agent.meta(pid).captionStyle, 'hormozi');
assert.ok(fs.readFileSync(path.join(pDir, 'project.js'), 'utf8').includes('"style":"hormozi"'));

const resOff = agent.applyCaptions(pid, { captions: true, captionStyle: 'off' });
assert.equal(resOff.captions, false);
assert.equal(agent.meta(pid).captions, false);
assert.ok(fs.readFileSync(path.join(pDir, 'project.js'), 'utf8').includes('"captions":false'));
pass('Agent.applyCaptions rebuilds header & project.js across styles and off state cleanly');

// 4. Chromium 9:16 Parable 2.5D render + all 5 active caption styles validation
const sceneBody = `
const SS=[0,3];
const VO=[
  {t:0.15,d:2.6,x:'Cây giáo xuyên mọi thứ đối đầu chiếc khiên bất bại!',s:0,syl:[{c:'Cây',t0:0.0,t1:0.25},{c:'giáo',t0:0.26,t1:0.55},{c:'xuyên',t0:0.56,t1:0.85},{c:'mọi',t0:0.86,t1:1.1},{c:'thứ',t0:1.11,t1:1.4},{c:'đối',t0:1.41,t1:1.7},{c:'đầu',t0:1.71,t1:1.95},{c:'chiếc',t0:1.96,t1:2.18},{c:'khiên',t0:2.19,t1:2.42},{c:'bất',t0:2.43,t1:2.5},{c:'bại!',t0:2.51,t1:2.6}]},
  {t:3.15,d:2.5,x:'Bản thiết kế ghi rõ cả hai đều bất khả thi.',s:1,syl:[{c:'Bản',t0:0.0,t1:0.25},{c:'thiết',t0:0.26,t1:0.52},{c:'kế',t0:0.53,t1:0.75},{c:'ghi',t0:0.76,t1:0.98},{c:'rõ',t0:0.99,t1:1.22},{c:'cả',t0:1.23,t1:1.48},{c:'hai',t0:1.49,t1:1.74},{c:'đều',t0:1.75,t1:1.98},{c:'bất',t0:1.99,t1:2.22},{c:'khả',t0:2.23,t1:2.38},{c:'thi.',t0:2.39,t1:2.5}]}
];
function sStandoff(t){
  const K=V.kit;
  K.storyCamera(t,{dur:3,fromZoom:1,toZoom:1.05,focusY:0.58},()=>{
    const {groundY,horizonY,vanishX}=K.storyBackdrop({preset:'standoffRoad',t});
    K.armyFormation({mode:'perspective',rows:4,cols:5,horizonY,groundY,vanishX,leftColor:'#C84B31',rightColor:'#2C8C99',t,progress:E.out(seg(t,0,0.5))});
    K.storyActor({style:'stick',view:'full',x:W*0.24,y:H*0.72,h:H*0.33,outfit:'king',hair:'crownGold',coatColor:'#C84B31',prop:'spear',longShadow:true,emotion:'angry',t,absT:R.now,progress:E.out(seg(t,0.05,0.4))});
    K.storyActor({style:'stick',view:'full',x:W*0.76,y:H*0.72,h:H*0.33,outfit:'king',hair:'crownSilver',coatColor:'#2C8C99',shieldColor:'#2C8C99',flip:true,sweat:true,emotion:'nervous',prop:'shield',longShadow:true,t,absT:R.now,progress:E.out(seg(t,0.1,0.4))});
    K.storyGlow({kind:'flare',x:W*0.69,y:H*0.56,radius:W*0.18,color:'#7FE7FF',t,progress:clamp(t/0.4,0,1)});
  });
}
function sForge(t){
  const K=V.kit;
  K.storyBackdrop({preset:'forgeNight',t});
  K.storyGlow({kind:'candle',x:W*0.72,y:H*0.5,radius:W*0.44,t});
  K.symbolicStill({kind:'anvil',x:W*0.76,y:H*0.66,size:W*0.34,progress:E.out(seg(t,0,0.4))});
  K.symbolicStill({kind:'blueprint',stamp:'IMPOSSIBLE',x:W*0.42,y:H*0.45,size:W*0.56,progress:E.out(seg(t,0.15,0.5))});
  K.storyActor({style:'stick',view:'full',x:W*0.22,y:H*0.72,h:H*0.31,outfit:'blacksmith',hair:'short',prop:'hammer',sweat:true,emotion:'nervous',t,absT:R.now,progress:E.out(seg(t,0.1,0.4))});
}
const SCENES=[{dur:3,draw:sStandoff},{dur:3,draw:sForge}];
function score(K){}`;

const probeCodeFor = capStyle => `const PROJECT={title:'Spear vs Shield',font:'Be Vietnam Pro',dur:6,fps:30,bpm:115,creative:{planningVersion:4,scriptGenre:'parable_twist'},safe:{top:0.12,bottom:0.20,side:0.06},ui:{top:0.12,bottom:0.20,left:0,right:0.14},captions:{y:0.78,style:'${capStyle}'},palette:{paper:'#F5ECD8',ink:'#231C18',accent1:'#C84B31',accent2:'#D99B26',accent3:'#2C8C99'},motion:{version:2,hud:'none'}};\n` + sceneBody;

assert.deepEqual(staticCheck(probeCodeFor('shorts_pop')), []);

const probeId = 'parable-probe';
const probeDir = path.join(tmpRoot, probeId);
fs.mkdirSync(probeDir, { recursive: true });
fs.writeFileSync(path.join(probeDir, 'timeline.json'), JSON.stringify({
  duration: 6,
  fps: 30,
  bpm: 115,
  scenes: [{ start: 0, dur: 3 }, { start: 3, dur: 3 }],
  vo: [
    { t: 0.15, d: 2.6, x: 'Cây giáo xuyên mọi thứ đối đầu chiếc khiên bất bại!', scene: 0, syl: [{ c: 'Cây', t0: 0.0, t1: 0.25 }, { c: 'giáo', t0: 0.26, t1: 0.55 }, { c: 'xuyên', t0: 0.56, t1: 0.85 }, { c: 'mọi', t0: 0.86, t1: 1.1 }, { c: 'thứ', t0: 1.11, t1: 1.4 }, { c: 'đối', t0: 1.41, t1: 1.7 }, { c: 'đầu', t0: 1.71, t1: 1.95 }, { c: 'chiếc', t0: 1.96, t1: 2.18 }, { c: 'khiên', t0: 2.19, t1: 2.42 }, { c: 'bất', t0: 2.43, t1: 2.5 }, { c: 'bại!', t0: 2.51, t1: 2.6 }] },
    { t: 3.15, d: 2.5, x: 'Bản thiết kế ghi rõ cả hai đều bất khả thi.', scene: 1, syl: [{ c: 'Bản', t0: 0.0, t1: 0.25 }, { c: 'thiết', t0: 0.26, t1: 0.52 }, { c: 'kế', t0: 0.53, t1: 0.75 }, { c: 'ghi', t0: 0.76, t1: 0.98 }, { c: 'rõ', t0: 0.99, t1: 1.22 }, { c: 'cả', t0: 1.23, t1: 1.48 }, { c: 'hai', t0: 1.49, t1: 1.74 }, { c: 'đều', t0: 1.75, t1: 1.98 }, { c: 'bất', t0: 1.99, t1: 2.22 }, { c: 'khả', t0: 2.23, t1: 2.38 }, { c: 'thi.', t0: 2.39, t1: 2.5 }] },
  ],
}));

const srv = await startStaticServer(cfg);
let browser;
try {
  browser = await launchBrowser(cfg);
  const hashesByStyle = new Map();
  for (const styleId of ['shorts_pop', 'hormozi', 'classic', 'cinema', 'minimal_tag']) {
    fs.writeFileSync(path.join(probeDir, 'project.js'), probeCodeFor(styleId));
    const page = await browser.newPage({ viewport: { width: 720, height: 1280 } });
    await page.goto(pageUrl(srv.base, probeId, { w: 720, h: 1280 }));
    await page.waitForFunction(() => window.__ready || window.__error, { timeout: 25000 });
    assert.equal(await page.evaluate(() => window.__error || null), null, `${styleId}: init error`);

    const f1 = await page.evaluate(() => window.__frame(68, true)); // t=2.27s ("chiếc khiên")
    const f2 = await page.evaluate(() => window.__frame(125, true)); // t=4.17s (forgeNight + blueprint)
    const f1Back = await page.evaluate(() => window.__frame(68, true));
    assert.equal(hash(f1), hash(f1Back), `${styleId}: deterministic reverse seek failed`);
    hashesByStyle.set(styleId, hash(f1));

    const val = await page.evaluate(() => window.__validate());
    assert.deepEqual(await page.evaluate(() => window.__p.errors), [], `${styleId}: runtime errors`);
    const layoutWarns = (val.warns || []).filter(w => /CHỮ ĐÈ NHAU|CẮT CỤT|CHỮ BỊ UI CHE|KHUNG TRỐNG/.test(w));
    assert.deepEqual(layoutWarns, [], `${styleId}: unexpected warnings: ${JSON.stringify(layoutWarns)}`);

    if (styleId === 'shorts_pop') {
      fs.writeFileSync(path.join(brainDir, 'parable-shorts-showcase.png'), Buffer.from(f1, 'base64'));
      assert.ok(Buffer.from(f2, 'base64').length > 10000);
    }
    await page.close();
  }
  // Confirm all 5 caption styles render visually distinct pixels
  assert.equal(new Set(hashesByStyle.values()).size, 5, 'Every caption style must produce visually distinct pixels');
  pass('All 5 caption styles & 2.5D Parable Standoff scenes render cleanly and pass Chromium validate()');
} finally {
  if (browser) await browser.close();
  await srv.close();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

console.log(`\nselftest-parable-captions: ${passed} checks passed.`);
