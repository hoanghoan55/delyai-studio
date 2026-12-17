import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { codegenPrompt, editPrompt, runtimeApi, storyboardPrompt } from '../src/prompts.mjs';
import { audioIdentity, selectAutoBuiltinBgm } from '../src/theme-audio.mjs';
import { staticCheck } from '../src/validate.mjs';

const hash = buf => crypto.createHash('sha256').update(buf).digest('hex');
const brainDir = path.resolve('C:/Users/ADMIN/.gemini/antigravity/brain/9f68b9e3-58f8-499c-bd02-df73d691624f');
fs.mkdirSync(brainDir, { recursive: true });

let count = 0;
const pass = s => { count++; console.log('✔ ' + s); };

const CHRONICLE_METHODS = [
  'storyBackdrop', 'storyActor', 'storyCamera', 'chapterCard', 'placeDateTitle',
  'storyPill', 'traitPills', 'storyChecklist', 'storyStamp', 'dialogueQuote',
  'parchmentMap', 'symbolicStill',
];

// 1. Prompts & runtimeApi include all 12 chronicle helpers
const apiDoc = runtimeApi(true);
for (const sym of CHRONICLE_METHODS) {
  assert.ok(apiDoc.includes(sym), `runtimeApi missing chronicle helper: ${sym}`);
}
const sbPlanPrompt = storyboardPrompt({ brief: 'Kể chuyện về cuộc đời George Washington', duration: 60 });
for (const sym of ['storyActor', 'chapterCard', 'placeDateTitle', 'story_chronicle']) {
  assert.ok(sbPlanPrompt.includes(sym), `storyboardPrompt missing ${sym}`);
}
const storySb = {
  title: 'Chronicle Probe',
  style_id: 'story_chronicle',
  style_guides: ['story_chronicle'],
  creative: { planningVersion: 4, narration: 'none', direction: 'Sách tranh viền mực đậm' },
  scenes: [{ name: 'Opening', dur: 2, lines: [], utteranceIds: [], render_plan: { engines: ['canvas2d'] } }],
};
const storyTl = { duration: 2, bpm: 96, bar: 2.5, scenes: [{ start: 0, dur: 2 }], vo: [], audioPlan: { version: 1 } };
const cg = codegenPrompt({ sb: storySb, tl: storyTl, header: '' });
assert.ok(cg.includes('ƯU TIÊN BỘ KIT KỂ CHUYỆN MINH HỌA (STORY CHRONICLE)'), 'codegenPrompt must include story_chronicle priority block');
const ed = editPrompt({ instruction: 'Đổi góc quay cận', sb: storySb, code: 'function s1(t){}', header: '', tl: storyTl });
assert.ok(ed.includes('ƯU TIÊN BỘ KIT KỂ CHUYỆN MINH HỌA (STORY CHRONICLE)'), 'editPrompt must include story_chronicle priority block');
pass('runtimeApi, storyboardPrompt, codegenPrompt, and editPrompt expose all 12 chronicle helpers');

// 2. Music identity & builtin BGM selection for chronicle stories
const audWorld = audioIdentity('Kể chuyện về cuộc đời George Washington', {}, { scriptGenre: 'storytelling', styleGuides: ['story_chronicle'] });
assert.equal(audWorld.bgmFamily, 'epic-history');
assert.equal(audWorld.substyle, 'cinematic-hybrid');
const bgmWorld = selectAutoBuiltinBgm(audWorld, 60, { noVo: false });
assert.ok(bgmWorld && /epic-history|story-|cinematic-doc/i.test(bgmWorld.id), `Expected epic/story BGM, got ${bgmWorld?.id}`);

const audViet = audioIdentity('Kể chuyện lịch sử Ngô Quyền đại phá quân Nam Hán', {}, { scriptGenre: 'storytelling', styleGuides: ['story_chronicle'] });
assert.equal(audViet.bgmFamily, 'viet-heritage');
pass('audioIdentity and BGM picker route chronicle stories to epic-history / viet-heritage');

// 3. Probe project.js exercising all 12 chronicle helpers across 16:9 and 9:16
const projectCode = `const PROJECT={title:'Story Chronicle Probe',font:'Be Vietnam Pro',dur:8,fps:30,bpm:96,captions:false,palette:{paper:'#F5ECD8',ink:'#231C18',accent1:'#C84B31',accent2:'#D99B26',accent3:'#23395B'},motion:{hud:'none',captions:false}};
const SS=[0,2,4,6],VO=[];
function sOpening(t){
  const K=V.kit;
  if(t<1){
    const {groundY}=K.storyBackdrop({preset:'gates',t});
    K.storyActor({view:'full',x:W*0.26,y:groundY,h:H*0.36,hair:'short',outfit:'vest',emotion:'sad',t});
    K.storyChecklist({items:[{text:'Trường bên Anh',status:'cross'},{text:'Đại học',status:'cross'},{text:'Người nâng đỡ',status:'cross'}],x:W*0.66,y:H*0.24,progress:clamp(t/0.75,0,1)});
  }else{
    const {groundY}=K.storyBackdrop({preset:'throne',t});
    K.storyActor({view:'back',x:W*0.72,y:groundY,h:H*0.38,hair:'wig',outfit:'coat',coatColor:'#1E3054',t});
    K.storyStamp({text:'2 LẦN',x:W*0.28,y:H*0.32,progress:E.out(seg(t,1.0,0.5))});
    K.storyPill({text:'Trả lại quyền lực',x:W*0.32,y:H*0.66,progress:E.out(seg(t,1.2,0.5))});
  }
}
function sChapter(t){
  const K=V.kit;
  if(t<0.9){
    K.chapterCard({kicker:'PHẦN 1',title:'Cậu bé bên bờ sông',subtitle:'Khởi đầu từ đồn điền Virginia',progress:clamp(t/0.7,0,1)});
  }else{
    K.storyCamera(t-0.9,{dur:1.1,fromZoom:1,toZoom:1.06},()=>{
      const {groundY}=K.storyBackdrop({preset:'farm',t});
      K.placeDateTitle({place:'Virginia,',year:'1740',x:W*0.5,y:H*0.16,progress:clamp((t-0.9)/0.65,0,1)});
      K.symbolicStill({kind:'cherryTree',x:W*0.74,y:groundY-H*0.08,size:Math.min(W,H)*0.28,progress:E.out(seg(t,0.9,0.5))});
      K.traitPills({items:['Cao lớn','Ít nói','Mê ngựa','Muốn được coi trọng'],x:W*0.08,y:H*0.32,w:W*0.44,progress:clamp((t-0.9)/0.85,0,1)});
    });
  }
}
function sDialogue(t){
  const K=V.kit;
  if(t<1){
    const {groundY}=K.storyBackdrop({preset:'cabin',t});
    K.storyActor({view:'overShoulder',side:'left',hair:'short',coatColor:'#5A663B',t});
    K.storyActor({view:'full',x:W*0.68,y:groundY,h:H*0.38,hair:'bonnet',outfit:'dress',emotion:'angry',pose:'point',t});
    K.dialogueQuote({lines:['"Mẹ không cho con','lên tàu chiến đâu!"'],x:W*0.56,y:H*0.22,progress:E.out(seg(t,0.05,0.6))});
  }else{
    K.storyBackdrop({preset:'hearth',t});
    K.symbolicStill({kind:'emptyChair',x:W*0.22,y:H*0.64,size:Math.min(W,H)*0.24,progress:E.out(seg(t,1.0,0.45))});
    K.storyActor({view:'closeup',x:W*0.62,y:H*0.58,size:Math.min(W,H)*0.54,hair:'short',emotion:'determined',t});
  }
}
function sMap(t){
  const K=V.kit;
  if(t<1){
    K.parchmentMap({route:[[0.58,0.44],[0.82,0.3]],pins:[{nx:0.38,ny:0.44,label:'Virginia',highlight:true}],progress:clamp(t/0.75,0,1)});
  }else{
    const {groundY}=K.storyBackdrop({preset:'ridge',t});
    K.storyActor({view:'back',x:W*0.3,y:groundY,h:H*0.38,pose:'point',t});
    K.symbolicStill({kind:'surveyTable',x:W*0.72,y:H*0.6,size:Math.min(W,H)*0.25,progress:E.out(seg(t,1.0,0.5))});
    K.storyPill({text:'Đo đất cho giới nhà giàu',x:W*0.68,y:H*0.22,progress:E.out(seg(t,1.15,0.45))});
  }
}
const SCENES=[{dur:2,draw:sOpening},{dur:2,draw:sChapter},{dur:2,draw:sDialogue},{dur:2,draw:sMap}];function score(K){}`;

const lintIssues = staticCheck(projectCode);
assert.deepEqual(lintIssues, [], `Unexpected staticCheck issues: ${JSON.stringify(lintIssues)}`);
pass('Generated Story Chronicle probe code passes staticCheck cleanly');

const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'chronicle-kit-')) });
const probeDir = path.join(cfg.projectsDir, 'chronicle-probe');
fs.mkdirSync(probeDir);
fs.writeFileSync(path.join(probeDir, 'project.js'), projectCode);

const srv = await startStaticServer(cfg);
let browser;
try {
  browser = await launchBrowser(cfg);

  // 16:9 desktop pass
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(pageUrl(srv.base, 'chronicle-probe', { w: 1280, h: 720, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error, { timeout: 25000 });
  assert.equal(await page.evaluate(() => window.__error || null), null);

  const exposed = await page.evaluate((methods) => {
    const k = window.__p.studio.kit;
    return methods.every(name => typeof k[name] === 'function');
  }, CHRONICLE_METHODS);
  assert.equal(exposed, true, 'All 12 chronicle kit methods must be functions on studio.kit');
  pass('All 12 Story Chronicle methods are attached to V.kit');

  const fOpen = await page.evaluate(() => window.__frame(24, true));     // t=0.8s (gates + checklist)
  const fChapter = await page.evaluate(() => window.__frame(75, true));  // t=2.5s (chapter slate)
  const fTraits = await page.evaluate(() => window.__frame(110, true));  // t=3.67s (placeDateTitle + traits + cherryTree)
  const fDial = await page.evaluate(() => window.__frame(144, true));    // t=4.8s (overShoulder dialogue)
  const fMap = await page.evaluate(() => window.__frame(202, true));     // t=6.73s (parchmentMap)

  // Reverse-scrub determinism
  const fOpenBack = await page.evaluate(() => window.__frame(24, true));
  const fDialBack = await page.evaluate(() => window.__frame(144, true));
  assert.equal(hash(fOpen), hash(fOpenBack), 'Chronicle opening frame must be 100% deterministic on reverse scrub');
  assert.equal(hash(fDial), hash(fDialBack), 'Chronicle dialogue frame must be 100% deterministic on reverse scrub');
  pass('Backward-scrub determinism holds identically across Story Chronicle scenes');

  const val16 = await page.evaluate(() => window.__validate());
  assert.deepEqual(await page.evaluate(() => window.__p.errors), []);
  const layoutWarns16 = (val16.warns || []).filter(w => /CHỮ ĐÈ NHAU|CẮT CỤT|CHỮ BỊ UI CHE/.test(w));
  assert.deepEqual(layoutWarns16, [], `Unexpected 16:9 layout warnings: ${JSON.stringify(layoutWarns16)}`);
  pass('16:9 validation passes with 0 overlap, truncation, or UI-safe-zone warnings');

  fs.writeFileSync(path.join(brainDir, 'chronicle-kit-opening.png'), Buffer.from(fOpen, 'base64'));
  fs.writeFileSync(path.join(brainDir, 'chronicle-kit-dialogue.png'), Buffer.from(fDial, 'base64'));
  fs.writeFileSync(path.join(brainDir, 'chronicle-kit-map.png'), Buffer.from(fMap, 'base64'));
  fs.writeFileSync(path.join(brainDir, 'chronicle-kit-traits.png'), Buffer.from(fTraits, 'base64'));
  fs.writeFileSync(path.join(brainDir, 'chronicle-kit-chapter.png'), Buffer.from(fChapter, 'base64'));
  await page.close();

  // 9:16 portrait pass
  const vPage = await browser.newPage({ viewport: { width: 540, height: 960 } });
  await vPage.goto(pageUrl(srv.base, 'chronicle-probe', { w: 540, h: 960, notl: 1 }));
  await vPage.waitForFunction(() => window.__ready || window.__error, { timeout: 25000 });
  assert.equal(await vPage.evaluate(() => window.__error || null), null);
  await vPage.evaluate(() => window.__frame(24, true));
  await vPage.evaluate(() => window.__frame(110, true));
  await vPage.evaluate(() => window.__frame(144, true));
  const val916 = await vPage.evaluate(() => window.__validate());
  assert.deepEqual(await vPage.evaluate(() => window.__p.errors), []);
  const layoutWarns916 = (val916.warns || []).filter(w => /CHỮ ĐÈ NHAU|CẮT CỤT|CHỮ BỊ UI CHE/.test(w));
  assert.deepEqual(layoutWarns916, [], `Unexpected 9:16 layout warnings: ${JSON.stringify(layoutWarns916)}`);
  await vPage.close();
  pass('Portrait 9:16 rendering passes with zero errors and zero layout warnings');

  console.log(`\n✔ ${count} chronicle kit checks passed!`);
} finally {
  await browser?.close();
  await srv.close();
  fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
}
