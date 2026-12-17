import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { codegenPrompt, editPrompt, runtimeApi, storyboardPrompt } from '../src/prompts.mjs';
import { audioIdentity } from '../src/theme-audio.mjs';
import { staticCheck } from '../src/validate.mjs';

const hash = buf => crypto.createHash('sha256').update(buf).digest('hex');
const reviewDir = path.resolve('C:/Users/ADMIN/.gemini/antigravity/brain/9f68b9e3-58f8-499c-bd02-df73d691624f/scratch/launch-kit-review');
fs.mkdirSync(reviewDir, { recursive: true });

let count = 0;
const pass = s => { count++; console.log('✔ ' + s); };

const LAUNCH_METHODS = [
  'launchBackdrop', 'launchMesh', 'voiceOrb', 'transcriptReveal', 'chatThread',
  'benchmarkBars', 'metricCounter', 'wordTriad', 'wireGlobe', 'brandLockup',
  'cardCarousel', 'particleField', 'codeType', 'morphRect',
];

// 1. Prompts & runtimeApi include all 14 launch kit helpers
const apiDoc = runtimeApi(true);
for (const sym of LAUNCH_METHODS) {
  assert.ok(apiDoc.includes(sym), `runtimeApi missing launch helper: ${sym}`);
}
const sbPlanPrompt = storyboardPrompt({ brief: 'Ra mắt API kiểu ElevenLabs' });
for (const sym of ['transcriptReveal', 'voiceOrb', 'benchmarkBars', 'launchMesh']) {
  assert.ok(sbPlanPrompt.includes(sym), `storyboardPrompt missing ${sym}`);
}
const launchSb = {
  title: 'Launch API Probe',
  style_id: 'launch_minimal',
  style_guides: ['launch_minimal'],
  creative: { planningVersion: 4, narration: 'none', direction: 'Tối giản nền trắng ngà' },
  scenes: [{ name: 'Hook', dur: 2, lines: [], utteranceIds: [], render_plan: { engines: ['canvas2d'] } }],
};
const launchTl = { duration: 2, bpm: 112, bar: 2.14, scenes: [{ start: 0, dur: 2 }], vo: [], audioPlan: { version: 1 } };
const cg = codegenPrompt({ sb: launchSb, tl: launchTl, header: '' });
assert.ok(cg.includes('ƯU TIÊN BỘ KIT RA MẮT SẢN PHẨM (LAUNCH MINIMAL)'), 'codegenPrompt must include launch_minimal priority block');
const ed = editPrompt({ instruction: 'Sửa màu', sb: launchSb, code: 'function s1(t){}', header: '', tl: launchTl });
assert.ok(ed.includes('ƯU TIÊN BỘ KIT RA MẮT SẢN PHẨM (LAUNCH MINIMAL)'), 'editPrompt must include launch_minimal priority block');
pass('runtimeApi, storyboardPrompt, codegenPrompt, and editPrompt expose all 14 launch kit helpers');

// 2. Music identity maps launch_minimal / product_launch cleanly to minimal-tech major
const aud = audioIdentity('Ra mắt API AI mới', {}, { scriptGenre: 'product_launch', styleGuides: ['launch_minimal'] });
assert.equal(aud.substyle, 'minimal-tech');
assert.equal(aud.mode, 'major');
pass('audioIdentity routes product_launch / launch_minimal to steady minimal-tech major');

// 3. Probe project.js exercising all 14 launch kit helpers + reverse-scrub determinism across 16:9 and 1:1
const projectCode = `const PROJECT={title:'Launch Minimal Probe',font:'Be Vietnam Pro',dur:8,fps:30,bpm:112,captions:false,palette:{paper:'#f3f4f1',ink:'#0f1012',accent1:'#3fb8a6',accent2:'#e0794f',accent3:'#6d8fd6'},motion:{hud:'none',captions:false}};
const SS=[0,2,4,6],VO=[];
function sCode(t){
  const K=V.kit;
  if(t<1){
    K.launchBackdrop({tone:'dark'});
    K.codeType({
      x:W*0.1,y:H*0.28,w:W*0.8,h:H*0.44,
      lines:['import { Scribe } from "@delyai/sdk";','const conn = Scribe.connect({ model: "v2_realtime" });','conn.on("transcript", render);'],
      tone:'dark',numbers:true,cursor:true,t,progress:clamp(t/0.85,0,1)
    });
  }else{
    const q=E.out(seg(t,1.0,0.85));
    K.launchBackdrop({tone:'light'});
    const r=K.morphRect({x:W*0.2,y:H*0.22,w:W*0.6,h:H*0.56},{x:W*0.16,y:H*0.18,w:W*0.68,h:H*0.64},q);
    K.launchMesh({...r,t,radius:Math.min(W,H)*0.04,progress:1});
    K.brandLockup({name:'Delyai Scribe v2',sub:'Realtime Speech API',cx:W*0.5,cy:H*0.5,size:Math.min(W,H)*0.065,progress:q});
  }
}
function sDemo(t){
  const K=V.kit;
  K.launchBackdrop({tone:'light'});
  K.chatThread({
    x:W*0.14,y:H*0.09,w:W*0.72,h:H*0.38,label:'Live Support Call',
    messages:[{side:'left',text:'My flight FR250 was cancelled.'},{side:'right',text:'Booked you on the next flight at 9:30.'}],
    progress:E.out(seg(t,0,0.95))
  });
  K.transcriptReveal({
    x:W*0.09,y:H*0.58,w:W*0.54,text:'Real-time accuracy with <150ms median latency across accents.',
    progress:clamp(t/1.25,0,1),size:Math.min(W,H)*0.033,latency:'<147ms',latencyLabel:'Median Latency'
  });
  K.metricCounter({
    x:W*0.81,y:H*0.63,from:0,to:147,prefix:'<',suffix:'ms',label:'P50 Latency',
    size:Math.min(W,H)*0.08,maxW:W*0.25,progress:E.out(seg(t,0.15,1.1))
  });
}
function sProof(t){
  const K=V.kit;
  K.launchBackdrop({tone:'light'});
  if(t<1){
    K.benchmarkBars({
      x:W*0.08,y:H*0.2,w:W*0.48,h:H*0.58,title:'Transcription Error Rate (%)',caption:'Lower is better',
      data:[{label:'Delyai v2',value:3.2,highlight:true},{label:'Model A',value:5.4},{label:'Model B',value:6.1},{label:'Model C',value:7.0}],
      unit:'%',showValues:true,progress:E.out(seg(t,0,0.85))
    });
    K.voiceOrb({cx:W*0.76,cy:H*0.48,r:Math.min(W,H)*0.15,t,level:0.62,progress:E.out(seg(t,0,0.65))});
  }else{
    K.cardCarousel({
      cy:H*0.5,cardW:Math.min(W,H)*0.38,t,focus:clamp((t-1)/0.85,0,1)*2,
      cards:[
        {title:'Accents',body:'Handles regional speech naturally'},
        {title:'Noise Ready',body:'Accurate in real-world streets'},
        {title:'Realtime API',body:'Streaming tokens under 150ms'}
      ]
    });
  }
}
function sClose(t){
  const K=V.kit;
  if(t<0.65){
    K.particleField({t,cols:16,progress:E.out(seg(t,0,0.6))});
  }else if(t<1.35){
    K.launchBackdrop({tone:'light'});
    K.wireGlobe({cx:W*0.5,cy:H*0.64,r:Math.min(W,H)*0.28,labels:['English','Vietnamese','Japanese','French','German'],t,progress:E.out(seg(t,0.65,0.6))});
    K.metricCounter({x:W*0.5,y:H*0.2,from:14,to:90,suffix:'+ Languages',size:Math.min(W,H)*0.068,progress:E.out(seg(t,0.7,0.5))});
  }else{
    K.launchBackdrop({tone:'light',glow:0.55});
    K.wordTriad({words:['Understand','Respond','Act'],cx:W*0.5,cy:H*0.44,size:Math.min(W,H)*0.062,progress:clamp((t-1.35)/0.38,0,1)});
    K.brandLockup({name:'Delyai',partner:'WhatsApp',sub:'Ship Voice Workflows Today',cx:W*0.5,cy:H*0.76,size:Math.min(W,H)*0.052,progress:E.out(seg(t,1.55,0.4))});
  }
}
const SCENES=[{dur:2,draw:sCode},{dur:2,draw:sDemo},{dur:2,draw:sProof},{dur:2,draw:sClose}];function score(K){}`;

const lintIssues = staticCheck(projectCode);
assert.deepEqual(lintIssues, [], `Unexpected staticCheck issues: ${JSON.stringify(lintIssues)}`);
pass('Generated Launch Minimal probe code passes staticCheck cleanly');

const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'launch-kit-')) });
const probeDir = path.join(cfg.projectsDir, 'launch-probe');
fs.mkdirSync(probeDir);
fs.writeFileSync(path.join(probeDir, 'project.js'), projectCode);

const srv = await startStaticServer(cfg);
let browser;
try {
  browser = await launchBrowser(cfg);

  // 16:9 desktop pass
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(pageUrl(srv.base, 'launch-probe', { w: 1280, h: 720, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error, { timeout: 25000 });
  assert.equal(await page.evaluate(() => window.__error || null), null);

  const exposed = await page.evaluate((methods) => {
    const k = window.__p.studio.kit;
    return methods.every(name => typeof k[name] === 'function');
  }, LAUNCH_METHODS);
  assert.equal(exposed, true, 'All 14 launch kit methods must be functions on studio.kit');
  pass('All 14 Launch Minimal methods are attached to V.kit');

  const fCode = await page.evaluate(() => window.__frame(24, true));     // t=0.8s (codeType)
  const fMesh = await page.evaluate(() => window.__frame(54, true));     // t=1.8s (launchMesh + brandLockup)
  const fDemo = await page.evaluate(() => window.__frame(105, true));    // t=3.5s (chatThread + transcriptReveal + metricCounter)
  const fBench = await page.evaluate(() => window.__frame(144, true));   // t=4.8s (benchmarkBars + voiceOrb)
  const fCarousel = await page.evaluate(() => window.__frame(174, true));// t=5.8s (cardCarousel)
  const fParticles = await page.evaluate(() => window.__frame(192, true));// t=6.4s (particleField)
  const fGlobe = await page.evaluate(() => window.__frame(214, true));   // t=7.13s (wireGlobe)
  const fClose = await page.evaluate(() => window.__frame(238, true));   // t=7.93s (wordTriad + brandLockup)

  // Reverse-scrub determinism check
  const fDemoBack = await page.evaluate(() => window.__frame(105, true));
  const fBenchBack = await page.evaluate(() => window.__frame(144, true));
  assert.equal(hash(fDemo), hash(fDemoBack), 'Launch demo frame must be 100% deterministic on reverse scrub');
  assert.equal(hash(fBench), hash(fBenchBack), 'Launch proof frame must be 100% deterministic on reverse scrub');
  pass('Backward-scrub determinism holds identically across Launch Minimal scenes');

  assert.deepEqual(await page.evaluate(() => window.__p.errors), []);
  fs.writeFileSync(path.join(reviewDir, '1-code-hook-16x9.png'), Buffer.from(fCode, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '2-mesh-lockup-16x9.png'), Buffer.from(fMesh, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '3-demo-ui-16x9.png'), Buffer.from(fDemo, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '4-benchmark-orb-16x9.png'), Buffer.from(fBench, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '5-carousel-16x9.png'), Buffer.from(fCarousel, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '6-particles-16x9.png'), Buffer.from(fParticles, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '7-wireglobe-16x9.png'), Buffer.from(fGlobe, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '8-triad-close-16x9.png'), Buffer.from(fClose, 'base64'));
  await page.close();
  pass('Rendered all 16:9 Launch Minimal PNGs cleanly');

  // 1:1 square pass (matching ElevenLabs promo square aspect)
  const sqPage = await browser.newPage({ viewport: { width: 720, height: 720 } });
  await sqPage.goto(pageUrl(srv.base, 'launch-probe', { w: 720, h: 720, notl: 1 }));
  await sqPage.waitForFunction(() => window.__ready || window.__error, { timeout: 25000 });
  assert.equal(await sqPage.evaluate(() => window.__error || null), null);
  const fSqBench = await sqPage.evaluate(() => window.__frame(144, true));
  const fSqClose = await sqPage.evaluate(() => window.__frame(238, true));
  fs.writeFileSync(path.join(reviewDir, '9-benchmark-orb-1x1.png'), Buffer.from(fSqBench, 'base64'));
  fs.writeFileSync(path.join(reviewDir, '10-triad-close-1x1.png'), Buffer.from(fSqClose, 'base64'));
  assert.deepEqual(await sqPage.evaluate(() => window.__p.errors), []);
  await sqPage.close();
  pass('Square 1:1 Launch Minimal rendering passes with zero runtime errors');

  console.log(`\n✔ ${count} launch kit checks passed! PNGs saved to: ${reviewDir}`);
} finally {
  await browser?.close();
  await srv.close();
  fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}
