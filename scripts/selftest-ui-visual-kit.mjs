import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT,loadConfig} from '../src/config.mjs';
import {launchBrowser,startStaticServer,pageUrl} from '../src/browser.mjs';
import {validateProject} from '../src/validate.mjs';
const cfg=loadConfig({projectsDir:path.join(ROOT,'.cache/ui-quality-tests')}),dir=path.join(cfg.projectsDir,'probe');fs.mkdirSync(dir,{recursive:true});
fs.writeFileSync(path.join(dir,'project.js'),`const PROJECT={font:'Geist',dur:1,fps:30,captions:false,palette:{paper:'#f3efe6',ink:'#182c35',accent1:'#257c73'},motion:{version:3}};const SS=[0],VO=[];
function setup(V){V.kit.ui('safe',{type:'code',title:'Kiểm tra',lines:['<script>window.__unsafe=1</script>','const value = 42;']});}
function s1(t){bg('#f3efe6');V.kit.drawUI('safe',{x:40,y:60,w:880,h:400,progress:Math.min(1,t*4),focus:{line:1,progress:1},callout:{text:'Giải thích bên ngoài mã',side:'bottom'}});}
const SCENES=[{dur:1,engines:['html'],draw:s1}];function score(K){}`);
const browser=await launchBrowser(cfg),server=await startStaticServer(cfg);
try {
 const page=await browser.newPage();await page.goto(pageUrl(server.base,'probe',{w:960,h:540,notl:1}));await page.waitForFunction(()=>window.__ready||window.__error);
 assert.equal(await page.evaluate(()=>window.__error||null),null);
 const result=await page.evaluate(async()=>{const p=window.__p,V=p.studio;await p.drawFrame(.7,true);const first=p.canvas.toDataURL(),kitUsage=[...p.studio.frameUsage];await p.drawFrame(.9,true);await p.drawFrame(.7,true);const stable=first===p.canvas.toDataURL();
  const a=V.kit.drawUI('safe',{x:40,y:60,w:880,h:400,focus:{line:1},callout:{text:'Callout',side:'bottom'}});
  const overlaps=(a,b)=>a&&b&&a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
  V.beginFrame();V.kit.ui('unused',{type:'browser',title:'Unused'});const unused=[...V.frameUsage];
  let invalid=false;try{V.kit.drawUI('safe',{w:200,h:200,focus:{line:99}});}catch{invalid=true;}
  V.kit.ui('alternate',{type:'browser',title:'Alternate',theme:{paper:'#112233',ink:'#eeeeee',accent:'#ff8844'}});await V.prepare();
  V.kit.drawUI('alternate',{x:0,y:0,w:960,h:540});const themePixel=[...p.canvas.getContext('2d').getImageData(10,80,1,1).data];
  return {stable,kitUsage,unsafe:window.__unsafe||0,overlap:overlaps(a.focusRect,a.calloutRect),unused,invalid,themePixel};});
 assert.equal(result.unsafe,0);assert.ok(result.stable);assert.ok(result.kitUsage.includes('kit:ui'));assert.equal(result.overlap,false);assert.deepEqual(result.unused,[]);assert.ok(result.invalid);assert.deepEqual(result.themePixel,[17,34,51,255]);
 const warning=path.join(cfg.projectsDir,'warning');fs.mkdirSync(warning,{recursive:true});
 fs.writeFileSync(path.join(warning,'project.js'),`const PROJECT={font:'Geist',dur:.4,fps:30,captions:false,motion:{version:3}};const SS=[0],VO=[];function setup(V){V.kit.ui('overflow',{type:'code',lines:['${'x'.repeat(160)}']});}function s1(t){bg('#eeeeee');V.kit.drawUI('overflow',{x:20,y:20,w:920,h:480});}const SCENES=[{dur:.4,engines:['html'],draw:s1}];function score(K){}`);
 const rep=await validateProject(cfg,'warning',{base:server.base,browser});assert.equal(rep.ok,true,JSON.stringify(rep.errors));assert.ok(rep.visualDiagnostics.some(d=>d.code==='ui-content-overflow'));assert.ok(rep.warns.some(w=>w.includes('ui-content-overflow')));
 const missed=path.join(cfg.projectsDir,'missed-kit');fs.mkdirSync(missed,{recursive:true});
 fs.writeFileSync(path.join(missed,'project.js'),`const PROJECT={font:'Geist',dur:.4,fps:30,captions:false,motion:{version:3},renderPlans:[{engines:['html'],representation:{treatment:{family:'ui',variant:'browser',layout:'wide',focus:'custom'}}}]};const SS=[0],VO=[];function setup(V){V.html('custom',{html:'<main><h1>Custom</h1></main>',css:'main{width:960px;height:540px;background:#eeeeee}',width:960,height:540});}function s1(t){bg('#eeeeee');V.drawHTML('custom',{x:0,y:0,w:960,h:540});}const SCENES=[{dur:.4,engines:['html'],draw:s1}];function score(K){}`);
 const missedRep=await validateProject(cfg,'missed-kit',{base:server.base,browser});assert.equal(missedRep.ok,true,JSON.stringify(missedRep.errors));assert.ok(missedRep.warns.some(w=>w.includes('UI treatment chưa dùng kit')));
 await page.close();console.log('Real HTML UI: escaping, explicit render usage, deterministic highlight and separate callout passed');
}finally{await browser.close();await server.close();}
