import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig, ROOT } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { validateProject } from '../src/validate.mjs';
import { renderProject } from '../src/render.mjs';
import os from 'node:os';
import { chooseRepresentation, planRepresentations, readVisualAssets } from '../src/representation.mjs';
import { normalizeScenePlan, ENGINES } from '../src/creative.mjs';
import { ENGINE_MENU, engineShortlist } from '../src/engines.mjs';
const cfg=loadConfig({projectsDir:path.join(ROOT,'.cache/scene-engine-tests')});
const dir=path.join(cfg.projectsDir,'probe');fs.mkdirSync(dir,{recursive:true});
const fixture=path.join(dir,'clip.mp4');
const encoded=spawnSync(cfg.ffmpeg||'ffmpeg',['-hide_banner','-loglevel','error','-y','-filter_threads','1','-filter_complex_threads','1',
 '-f','lavfi','-i','color=c=red:s=320x180:r=30:d=1','-f','lavfi','-i','color=c=blue:s=320x180:r=30:d=1',
 '-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',fixture]);
assert.equal(encoded.status,0,String(encoded.error || encoded.stderr));
const code=`const PROJECT={title:'Scene engines',font:'Geist',dur:2,fps:30,captions:false,motion:{version:3}};const SS=[0],VO=[];
function setup(V){V.html('grid',{width:320,height:180,html:'<main><section>Xin chào</section><section>GitHub</section></main>',css:'main{display:grid;grid-template-columns:1fr 1fr;width:320px;height:180px;color:white;font-size:24px}section:first-child{background:#dd2211}section:last-child{background:#11aa55}'});}
function s1(t){bg('#000000');V.drawHTML('grid',{x:0,y:0,w:W,h:H});}
const SCENES=[{dur:2,draw:s1}];function score(K){}`;
fs.writeFileSync(path.join(dir,'project.js'),code);
const server=await startStaticServer(cfg),browser=await launchBrowser(cfg);
let count=0;const pass=s=>{count++;console.log('✔ '+s);};
{ // Representation selector unit tests: no browser, no model, no TTS.
  assert.equal(chooseRepresentation({contentType:'ui'},{text:'giới thiệu repo GitHub'}).kind,'html');
  assert.ok(chooseRepresentation({contentType:'ui'},{text:'giới thiệu repo GitHub'}).engines.includes('html'));
  assert.equal(chooseRepresentation({contentType:'data'},{text:'biểu đồ thị phần theo quý'}).kind,'d3');
  const demoAsset={id:'demo',kind:'video',file:'media/demo.mp4',tags:['sản phẩm'],description:''};
  const withAsset=chooseRepresentation({contentType:'real-world'},{text:'cảnh quay sản phẩm du lịch',assets:[demoAsset]});
  assert.equal(withAsset.kind,'video');assert.equal(withAsset.assetId,'demo');
  const missing=chooseRepresentation({contentType:'real-world'},{text:'cảnh quay du lịch',assets:[]});
  assert.equal(missing.kind,'canvas2d');assert.equal(missing.fallback.requested,'video');
  assert.equal(chooseRepresentation({engines:['three','canvas2d']},{text:'không gian 3d'}).kind,'three');
  const legacy=normalizeScenePlan({engines:['motion-canvas'],representation:{kind:'motion-canvas'}});
  assert.deepEqual(legacy.engines,['canvas2d']);
  assert.equal(chooseRepresentation(legacy).kind,'canvas2d');
  assert.ok(!ENGINES.includes('motion-canvas')&&!ENGINE_MENU.some(e=>e.id==='motion-canvas'));
  assert.equal(engineShortlist('sơ đồ vector')[0].id,'svg');
  const planned=planRepresentations({scenes:[{name:'s1',visual:'giới thiệu repo GitHub',render_plan:{}}]},{brief:'',assets:[]});
  assert.ok(planned.scenes[0].render_plan.engines.includes('html'));assert.deepEqual(planned.visualAssets,[]);
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rep-'));
  fs.writeFileSync(path.join(tmp,'visual-assets.json'),JSON.stringify([{id:'evil',kind:'video',file:'../evil.mp4'}]));
  const scanned=readVisualAssets(tmp);assert.equal(scanned.assets.length,0);assert.equal(scanned.warnings.length,1);
  fs.rmSync(tmp,{recursive:true,force:true});
  pass('Representation selector: UI/data/footage/vector/3D, explicit choice, missing and escaped assets');
}
try {
  const page=await browser.newPage();await page.goto(pageUrl(server.base,'probe',{w:320,h:180,notl:1}));
  await page.waitForFunction(()=>window.__ready||window.__error);assert.equal(await page.evaluate(()=>window.__error||null),null);
  const html=await page.evaluate(()=>{window.__frame(30,true);const p=window.__p,c=p.canvas.getContext('2d');return {left:[...c.getImageData(40,100,1,1).data],right:[...c.getImageData(240,100,1,1).data],exportable:p.canvas.toDataURL().length};});
  assert.deepEqual(html.left,[221,34,17,255]);assert.deepEqual(html.right,[17,170,85,255]);assert.ok(html.exportable>1000);
  pass('HTML/CSS grid renders real pixels and remains exportable');
  const retired=await page.evaluate(()=>{try{window.__p.studio.motionCanvas('old',()=>{});}catch(e){return e.message;}return '';});
  assert.match(retired,/Motion Canvas đã ngừng hỗ trợ/);
  const bad=await page.evaluate(()=>{const V=window.__p.studio,checks=[];for(const spec of [{html:'<script>alert(1)</script>'},{html:'<p onclick="x()">x</p>'},{html:'<p>x</p>',css:'p{background:url(https://example.com/x)}'},{html:'<p>x</p>',css:'p{animation: spin 1s}'}]){try{V.html('bad'+checks.length,spec);checks.push(false);}catch{checks.push(true);}}return checks;});
  assert.ok(bad.every(Boolean));pass('HTML rejects scripts, events, network CSS and autonomous animation');
  fs.mkdirSync(path.join(ROOT,'.cache/scene-engine-review'),{recursive:true});
  fs.writeFileSync(path.join(ROOT,'.cache/scene-engine-review/html.png'),Buffer.from(await page.evaluate(()=>window.__frame(30,true)),'base64'));
  const raster=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=240;c.height=120;const ctx=c.getContext('2d');
    ctx.fillStyle='#ff00ff';ctx.fillRect(0,0,240,120);ctx.fillStyle='#ffffff';ctx.beginPath();ctx.arc(120,60,30,0,2*Math.PI);ctx.fill();
    return c.toDataURL().split(',')[1];
  });
  fs.writeFileSync(path.join(dir,'geometry.png'),Buffer.from(raster,'base64'));
  const fit=await page.evaluate(async()=>{
    const p=window.__p,V=p.studio,c=p.canvas.getContext('2d');V.image('geometry','geometry.png');await V.prepare();
    const bounds=()=>{const data=c.getImageData(0,0,320,180).data;let x0=320,y0=180,x1=-1,y1=-1;
      for(let y=0;y<180;y++)for(let x=0;x<320;x++){const i=(y*320+x)*4;if(data[i]>240&&data[i+1]>240&&data[i+2]>240){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}}
      return [x1-x0+1,y1-y0+1];};
    const pixel=(x,y)=>[...c.getImageData(x,y,1,1).data];
    const draw=o=>{c.fillStyle='#000000';c.fillRect(0,0,320,180);V.drawImage('geometry',o);return bounds();};
    const contain=draw({w:180,h:180}),letterbox=pixel(90,5);
    const cover=draw({w:180,h:180,fit:'cover'}),edge=pixel(5,5);
    const stretch=draw({w:180,h:180,fit:'stretch'});
    const widthOnly=draw({w:180}),widthOutside=pixel(50,100);
    const heightOnly=draw({h:90});
    draw({w:180,h:180,fit:'cover',positionX:0});const leftCrop=bounds();
    draw({w:180,h:180,fit:'cover',positionX:1});const rightCrop=bounds();
    c.imageSmoothingEnabled=false;draw({w:180,h:180});const smoothingRestored=!c.imageSmoothingEnabled;c.imageSmoothingEnabled=true;
    return {contain,cover,stretch,widthOnly,heightOnly,letterbox,edge,widthOutside,leftCrop,rightCrop,smoothingRestored};
  });
  assert.ok(Math.abs(fit.contain[0]-fit.contain[1])<=1);
  assert.deepEqual(fit.letterbox,[0,0,0,255]);assert.deepEqual(fit.edge,[255,0,255,255]);
  assert.ok(Math.abs(fit.cover[0]-fit.cover[1])<=1);
  assert.ok(fit.stretch[1]>fit.stretch[0]*1.9,'explicit decorative stretch remains supported');
  assert.deepEqual(fit.widthOnly,fit.heightOnly);assert.deepEqual(fit.widthOutside,[0,0,0,255]);
  assert.ok(fit.smoothingRestored);assert.deepEqual(fit.leftCrop,fit.rightCrop);
  pass('Raster contain/cover preserve circular geometry, single-axis sizing, explicit stretch and canvas state');
  const videoCode=`const PROJECT={title:'Footage',font:'Geist',dur:2,fps:30,captions:false,motion:{version:3},renderPlans:[{engines:['video']}]};const SS=[0],VO=[];
function setup(V){V.video('clip','clip.mp4');}function s1(t){bg('#000000');V.drawVideo('clip',{t,x:0,y:0,w:W,h:H});}
const SCENES=[{dur:2,draw:s1}];function score(K){}`;
  fs.writeFileSync(path.join(dir,'project.js'),videoCode);
  await page.reload();await page.waitForFunction(()=>window.__ready||window.__error);assert.equal(await page.evaluate(()=>window.__error||null),null);
  const colors=await page.evaluate(async()=>{
    const pixel=async frame=>{await window.__frame(frame,true);return [...window.__p.canvas.getContext('2d').getImageData(160,90,1,1).data];};
    const red=await pixel(7),blue=await pixel(37),reverse=await pixel(7);
    await window.__frame(30,true,3,1);const blend=[...window.__p.canvas.getContext('2d').getImageData(160,90,1,1).data];
    const p=window.__p;for(let i=0;i<20;i++)await p.drawFrame(i*.09,true);
    return {red,blue,reverse,blend,cache:p.studio.media.video.layers.get('clip').cache.size};
  });
  assert.ok(colors.red[0]>240 && colors.red[2]<10);assert.ok(colors.blue[2]>240 && colors.blue[0]<10);assert.deepEqual(colors.red,colors.reverse);assert.ok(colors.cache<=16);
  pass('Footage waits for decoded source frames, seeks backwards and bounds cache to sixteen frames');
  const missingFallback=await page.evaluate(async()=>{
    const p=window.__p,V=p.studio,c=p.canvas.getContext('2d');
    V.image('missing-research','media/research-c587d0aa8af4.png');
    V.video('missing-video','media/research-c587d0aa8af4.webm');
    await V.prepare();
    c.clearRect(0,0,320,180);
    V.drawImage('missing-research',{x:0,y:0,w:320,h:180});
    const imgPx=[...c.getImageData(160,90,1,1).data];
    V.drawVideo('missing-video',{t:0.5,x:0,y:0,w:320,h:180});
    const vidPx=[...c.getImageData(160,90,1,1).data];
    return {imgW:V.images.get('missing-research')?.naturalWidth,imgPx,vidPx};
  });
  assert.equal(missingFallback.imgW,1920);
  assert.equal(missingFallback.imgPx[3],255);
  assert.equal(missingFallback.vidPx[3],255);
  pass('Missing project image/video falls back to placeholder surface without crashing Player.init');
  const retimed=await page.evaluate(async()=>{
    const p=window.__p,draw=p.proj.SCENES[0].draw;
    p.proj.SCENES[0].draw=t=>{MotionRuntime.R.bg('#000000');p.studio.drawVideo('clip',{t,in:1,out:2,loop:true,rate:2,fit:'contain',x:0,y:0,w:180,h:180});};
    await p.drawFrame(1.2,true);const c=p.canvas.getContext('2d'),middle=[...c.getImageData(90,90,1,1).data],letterbox=[...c.getImageData(90,5,1,1).data];
    p.proj.SCENES[0].draw=draw;return {middle,letterbox};
  });
  assert.ok(retimed.middle[2]>240);assert.deepEqual(retimed.letterbox,[0,0,0,255]);pass('Footage trim, loop, speed and contain preserve source aspect');
  const rep=await validateProject(cfg,'probe',{base:server.base,browser});assert.equal(rep.ok,true,JSON.stringify(rep.errors));
  assert.ok(rep.studio.scenes[0].actual.includes('video'));pass('Footage passes real validator, shuffled seeks and fresh sequential frame audit');
  const lottieCode=`const PROJECT={title:'Lottie and D3',font:'Geist',dur:2,fps:30,captions:false,motion:{version:3},renderPlans:[{engines:['lottie']},{engines:['d3']}]};const SS=[0,1],VO=[];
function setup(V){V.lottie('spin',{v:'5.9.0',fr:30,ip:0,op:60,w:120,h:120,layers:[{ddd:0,ind:1,ty:4,nm:'box',sr:1,ks:{o:{a:0,k:100},r:{a:1,k:[{t:0,s:[0],e:[90],i:{x:[0.667],y:[1]},o:{x:[0.333],y:[0]}},{t:60,s:[90]}]},p:{a:0,k:[60,60,0]},a:{a:0,k:[0,0,0]},s:{a:0,k:[100,100,100]}},ao:0,shapes:[{ty:'gr',it:[{ty:'rc',d:1,s:{a:0,k:[56,24]},p:{a:0,k:[0,0]},r:{a:0,k:0}},{ty:'fl',c:{a:0,k:[1,.35,.15,1]},o:{a:0,k:100}},{ty:'tr',p:{a:0,k:[0,0]},a:{a:0,k:[0,0]},s:{a:0,k:[100,100]},r:{a:0,k:0},o:{a:0,k:100}}]}],ip:0,op:60,st:0,bm:0}]});
 V.chart('sales',{type:'bar',data:[{label:'Q1',value:36},{label:'Q2',value:-12},{label:'Q3',value:58},{label:'Q4',value:24}],colors:['#882211']});}
function s1(t){bg('#ffffff');V.drawLottie('spin',{t,x:0,y:0,w:W,h:H});}
function s2(t){bg('#ffffff');V.drawChart('sales',{x:0,y:0,w:W,h:H,progress:1,fontSize:12,textColor:'#111111'});}
const SCENES=[{dur:1,draw:s1},{dur:1,draw:s2}];function score(K){}`;
  fs.writeFileSync(path.join(dir,'project.js'),lottieCode);
  await page.reload();await page.waitForFunction(()=>window.__ready||window.__error);assert.equal(await page.evaluate(()=>window.__error||null),null);
  const anim=await page.evaluate(async()=>{
    const p=window.__p,shot=async t=>{await p.drawFrame(t,true);const c=p.canvas.getContext('2d');
      const img=c.getImageData(0,0,p.canvas.width,p.canvas.height).data;let minX=1e9,maxX=-1,minY=1e9,maxY=-1,max=0;
      for(let y=0;y<p.canvas.height;y++)for(let x=0;x<p.canvas.width;x++){const i=(y*p.canvas.width+x)*4;if(img[i]>max)max=img[i];
        if(img[i]>150&&img[i+1]<200&&img[i+2]<200){if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;}}
      let sum=0;for(let i=0;i<img.length;i+=4)sum=(sum*31+img[i]+img[i+3])>>>0;
      return {box:[minX,minY,maxX,maxY],max,sum};};
    const first=await shot(.2);await shot(.9);const back=await shot(.2),mid=await shot(.5);
    return {first,back,mid};
  });
  assert.deepEqual(anim.first.box,anim.back.box);assert.notDeepEqual(anim.first.box,anim.mid.box);assert.ok(anim.first.max>150);
  const extent=b=>(b[2]-b[0])+(b[3]-b[1]);
  assert.ok(extent(anim.mid.box)>extent(anim.first.box)+20,'mid-rotation frame must be a different silhouette');
  pass('Lottie seeks deterministically from absolute scene time, including backwards');
  const chart=await page.evaluate(async()=>{
    const p=window.__p;await p.drawFrame(1.5,true);const c=p.canvas.getContext('2d');
    const img=c.getImageData(0,0,p.canvas.width,p.canvas.height).data;let above=0,below=0,minY=1e9,maxY=-1;
    for(let y=0;y<p.canvas.height;y++)for(let x=0;x<p.canvas.width;x++){const i=(y*p.canvas.width+x)*4,r=img[i],g=img[i+1],b=img[i+2];
      if(Math.abs(r-136)<70&&g<110&&b<110){if(y<100)above++;if(y>120)below++;if(y<minY)minY=y;if(y>maxY)maxY=y;}}
    return {above,below,minY,maxY};});
  assert.ok(chart.above>200&&chart.below>200,'bars must paint on both sides of the zero line, got '+JSON.stringify(chart));
  assert.ok(chart.maxY-chart.minY>50);
  pass('D3 chart draws signed bars on both sides of zero with supplied values only');
  const chartBad=await page.evaluate(()=>{const V=window.__p.studio;const out=[];for(const spec of [{type:'donut',data:[{value:-5}]},{type:'bar',data:[{value:'x'}]},{type:'pie',data:[{value:1}]},{type:'bar',data:[{value:NaN}]}]){try{V.chart('bad'+out.length,spec);out.push(false);}catch{out.push(true);}}return out;});
  assert.ok(chartBad.every(Boolean));pass('Charts reject non-finite values, negative donuts and unknown types');
  const lottieBad=await page.evaluate(()=>{const V=window.__p.studio;const out=[];const cases=[{v:'5',fr:30,ip:0,op:60,w:10,h:10,layers:[],assets:[{p:'x.png'}]},{v:'5',fr:30,ip:0,op:60,w:10,h:10,layers:[{x:'$bm_rt = 1'}]},{v:'5',fr:0,ip:0,op:60,w:10,h:10,layers:[]}];for(let i=0;i<cases.length;i++){try{V.lottie('bad'+i,cases[i]);out.push('no-throw');}catch(e){out.push(String(e.message||e));}}return out;});
  assert.ok(lottieBad[0].includes('external')&&lottieBad[1].includes('expressions')&&lottieBad[2].includes('timing'),'invalid Lottie specs must fail for their own reason: '+JSON.stringify(lottieBad));
  pass('Lottie rejects external assets, expressions and invalid timing');
  const animRep=await validateProject(cfg,'probe',{base:server.base,browser});assert.equal(animRep.ok,true,JSON.stringify(animRep.errors));
  assert.ok(animRep.studio.scenes[0].actual.includes('lottie') && animRep.studio.scenes[1].actual.includes('d3'));
  pass('Lottie/D3 pass the real validator engine measurement');
  const encoded2=await renderProject(cfg,'probe',{width:320,height:180,base:server.base,noTimeline:true,loudnorm:false});
  const late=spawnSync(cfg.ffmpeg||'ffmpeg',['-v','error','-ss','0.9','-i',encoded2.out,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
  assert.equal(late.status,0,String(late.stderr));
  let orange=0;const px=late.stdout;for(let i=0;i<px.length;i+=3){if(px[i]>200&&px[i+1]>60&&px[i+1]<160&&px[i+2]<80)orange++;}
  assert.ok(orange>300,'late Lottie frame must survive MP4 encoding with the animated rectangle visible, got '+orange);
  pass('Encoded MP4: the Lottie scene keeps its animated rectangle at a late frame');
  await page.close();
} finally {await browser.close();await server.close();}
console.log(count+' scene engine checks passed');
