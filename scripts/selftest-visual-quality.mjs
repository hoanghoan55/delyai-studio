import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {spawnSync} from 'node:child_process';
import {loadConfig,ROOT} from '../src/config.mjs';
import {launchBrowser,startStaticServer,pageUrl} from '../src/browser.mjs';
import {capturePages} from '../src/browser-capture.mjs';
import {runFfmpeg,renderProject} from '../src/render.mjs';
import {validateProject} from '../src/validate.mjs';
import {getFormat} from '../src/presets.mjs';
const arg=(name,fallback)=>process.argv.find(s=>s.startsWith('--'+name+'='))?.split('=').slice(1).join('=')||fallback;
const selected=arg('family','ui,chart,image,video').split(','),formats=arg('formats','16:9,9:16,1:1').split(',');
const family=t=>['browser','app','code','terminal'].includes(t)?'ui':['bar','line','area','donut'].includes(t)?'chart':['photo','screenshot'].includes(t)?'image':'video';
const all=['browser','app','code','terminal','bar','line','area','donut','photo','screenshot','footage','capture'],types=all.filter(t=>selected.includes(family(t)));
assert.ok(types.length,'No selected scene family');
const out=path.resolve(ROOT,arg('out','bench/visual-quality-complete'));fs.mkdirSync(out,{recursive:true});
const cfg=loadConfig({projectsDir:out}),browser=await launchBrowser(cfg),staticServer=await startStaticServer(cfg);
const source=path.join(out,'source');fs.mkdirSync(path.join(source,'media'),{recursive:true});
const site=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f3efe6;color:#182c35;font:28px Arial}main{padding:60px;max-width:1000px}h1{font-size:64px}h2{font-size:44px}.tabs{display:flex;gap:20px}[role=tab]{border:1px solid #257c73;padding:16px 30px;border-radius:12px;background:#fff;font:24px Arial}.hero{background:#257c73;color:white;padding:48px;border-radius:20px;height:240px}.space{height:800px}</style><main><h1>Atlas workspace</h1><p>A local visual-quality fixture, with no account or external requests.</p><div class="tabs"><button role="tab" aria-controls="panel" onclick="document.getElementById('panel').textContent='Overview ready'">Overview</button><button role="tab" aria-controls="panel" onclick="document.getElementById('panel').textContent='Activity ready'">Activity</button></div><p id="panel" class="hero">Keep the whole team in sync.</p><div class="space"></div><h2>Quick start</h2><p>One action. One clear result.</p></main>`);});
await new Promise(r=>site.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+site.address().port;
const report={started:new Date().toISOString(),formats:[],bundleBytes:fs.statSync(path.join(ROOT,'assets/vendor/studio-libs.js')).size,paidModelSmoke:'Not run by the local fixture suite; no model/TTS API calls.'};
try {
  const assetPage=await browser.newPage({viewport:{width:1280,height:720}});
  const image=await assetPage.evaluate(()=>{
    const c=document.createElement('canvas');c.width=1600;c.height=1000;const x=c.getContext('2d');
    const g=x.createLinearGradient(0,0,1600,1000);g.addColorStop(0,'#cedbd2');g.addColorStop(1,'#f7ede1');x.fillStyle=g;x.fillRect(0,0,1600,1000);
    x.shadowColor='#182c3555';x.shadowBlur=70;x.shadowOffsetY=40;x.fillStyle='#e8dfc9';x.beginPath();x.ellipse(800,780,450,90,0,0,Math.PI*2);x.fill();
    x.fillStyle='#257c73';x.beginPath();x.roundRect(530,180,540,580,60);x.fill();x.shadowBlur=0;x.shadowOffsetY=0;
    x.strokeStyle='#b7d6c8';x.lineWidth=16;for(let i=0;i<5;i++){x.beginPath();x.arc(800,470,80+i*30,Math.PI*.2,Math.PI*1.8);x.stroke();}
    x.fillStyle='#db744d';x.beginPath();x.arc(800,470,64,0,Math.PI*2);x.fill();return c.toDataURL().split(',')[1];
  });
  fs.writeFileSync(path.join(source,'media/photo.png'),Buffer.from(image,'base64'));
  await assetPage.goto(url);await assetPage.screenshot({path:path.join(source,'media/screenshot.png')});await assetPage.close();
  await runFfmpeg(cfg,['-f','lavfi','-i','testsrc2=size=960x540:rate=30:duration=3','-an','-c:v','libvpx-vp9','-threads','2','-crf','24','-b:v','0',path.join(source,'media/footage.webm')]);
  // A real local browser capture exercises exact-role tab navigation and source timestamps.
  const capturePlan={version:1,duration:6,steps:[{at:0,kind:'hold',duration:1},{at:1,kind:'tab',target:{role:'tab',name:'Activity'}},{at:3,kind:'scrollTo',duration:1,target:{role:'heading',name:'Quick start'}},{at:4,kind:'hold',duration:2}]};
  const capture=await capturePages(cfg,source,[{url,origin:'brief',capturePlan}],{browserFactory:async()=>({newContext:o=>browser.newContext(o),close:async()=>{}})});
  assert.deepEqual(capture.warnings,[]);const video=capture.assets.find(a=>a.kind==='video');assert.ok(video);
  assert.ok(video.capture.actions.some(a=>a.kind==='tab'&&Math.abs(a.at-1)<1/30&&a.rect));
  const again=await capturePages(cfg,source,[{url,origin:'brief',capturePlan}],{browserFactory:async()=>({newContext:o=>browser.newContext(o),close:async()=>{}})});
  assert.deepEqual(again.assets.find(a=>a.kind==='video').capture,video.capture,'cache hit must preserve recorded actions');
  fs.copyFileSync(path.join(source,video.file),path.join(source,'media/capture.webm'));
  for(const format of formats){
    const id=({'16:9':'youtube','9:16':'tiktok','1:1':'square'})[format];assert.ok(id,'Invalid format');const f=getFormat(id),scale=540/Math.min(f.w,f.h);
    const dir=path.join(out,id);fs.mkdirSync(path.join(dir,'media'),{recursive:true});
    for(const name of ['photo.png','screenshot.png','footage.webm','capture.webm'])fs.copyFileSync(path.join(source,'media',name),path.join(dir,'media',name));
    let code=fs.readFileSync(path.join(ROOT,'examples/visual-quality-project.js'),'utf8');
    code=code.replace(/const VQ_TYPES=\[[^;]+;/,'const VQ_TYPES='+JSON.stringify(types)+';');
    code=code.replace('const VQ_CAPTURE_ACTIONS=[];','const VQ_CAPTURE_ACTIONS='+JSON.stringify(video.capture.actions)+';');
    fs.writeFileSync(path.join(dir,'project.js'),code);fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify({id,format:id,duration:types.length*3}));
    const page=await browser.newPage({viewport:{width:Math.round(f.w*scale),height:Math.round(f.h*scale)}});
    const begin=performance.now();
    await page.goto(pageUrl(staticServer.base,id,{w:Math.round(f.w*scale),h:Math.round(f.h*scale),notl:1}));
    await page.waitForFunction(()=>window.__ready||window.__error);assert.equal(await page.evaluate(()=>window.__error||null),null);
    const findings=[];
    for(const [index,type] of types.entries()) {
      for(const [sample,t] of [.1,.8,2.2].entries()) {
        const frame=await page.evaluate(async({t})=>{const p=window.__p;await p.drawFrame(t,true);const c=p.canvas.getContext('2d'),d=c.getImageData(0,0,p.canvas.width,p.canvas.height).data;let varied=0;for(let i=0;i<d.length;i+=16)if(Math.abs(d[i]-243)>15||Math.abs(d[i+1]-239)>15||Math.abs(d[i+2]-230)>15)varied++;
          return {png:p.canvas.toDataURL().split(',')[1],varied,usage:[...p.studio.frameUsage],diagnostics:p.studio.frameVisualDiagnostics};},{t:index*3+t});
        assert.ok(frame.varied>150,'Scene must paint real content: '+type);
        assert.ok(frame.usage.includes(family(type)==='ui'?'html':family(type)==='chart'?'d3':family(type)==='image'?'image':'video'));
        fs.writeFileSync(path.join(dir,`${type}-${sample}.png`),Buffer.from(frame.png,'base64'));
        if(sample===2){fs.writeFileSync(path.join(dir,`still-${String(index).padStart(2,'0')}.png`),Buffer.from(frame.png,'base64'));findings.push(...frame.diagnostics);}
      }
    }
    const seek=await page.evaluate(async()=>{const p=window.__p,t=.7;await p.drawFrame(t,true);const a=p.canvas.toDataURL();await p.drawFrame(2.5,true);await p.drawFrame(t,true);return a===p.canvas.toDataURL();});assert.ok(seek,'Backward seek must restore identical pixels');
    await page.close();
    const validation=await validateProject(cfg,id,{base:staticServer.base,browser});assert.equal(validation.ok,true,JSON.stringify(validation.errors));
    await runFfmpeg(cfg,['-framerate','1','-i',path.join(dir,'still-%02d.png'),'-vf',`scale=320:-1,tile=4x${Math.ceil(types.length/4)}`,'-frames:v','1',path.join(dir,'sheet.png')]);
    const result={format,scenes:types.length,previewMs:Math.round(performance.now()-begin),diagnostics:findings,validation:{ok:validation.ok,motionAudit:validation.motionAudit?.ok},maxRSSKiB:process.resourceUsage().maxRSS};
    if(process.argv.includes('--export')){
      const start=performance.now();const output=await renderProject(cfg,id,{width:f.w,height:f.h,base:staticServer.base,noTimeline:true,loudnorm:false});
      result.exportMs=Math.round(performance.now()-start);result.bytes=output.size;result.mp4=output.out;
      for(const [i,type] of types.entries()){
        const decoded=spawnSync(cfg.ffmpeg,['-v','error','-ss',String(i*3+2.2),'-i',output.out,'-frames:v','1','-vf','scale=160:90','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{windowsHide:true,maxBuffer:200000});
        assert.equal(decoded.status,0,String(decoded.stderr));assert.ok(new Set(decoded.stdout).size>32,'Encoded scene must retain content: '+type);
      }
    }
    report.formats.push(result);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(format+': '+types.length+' scenes, real engines, seek audit and '+(result.mp4?'1080-short-edge MP4':'preview')+' passed');
  }
  report.finished=new Date().toISOString();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  fs.writeFileSync(path.join(out,'report.md'),`# Visual quality verification\n\n${report.formats.map(f=>`- ${f.format}: ${f.scenes} scenes, technical + seek PASS; ${f.mp4?'MP4 encoded and every scene decoded':'preview only'}. [Contact sheet](./${({'16:9':'youtube','9:16':'tiktok','1:1':'square'})[f.format]}/sheet.png)`).join('\n')}\n\nModel/TTS smoke: ${report.paidModelSmoke}\n\nHuman aesthetic review and phone-size readability are separate from automated checks. See report.json for warnings, timing and bundle size.\n`);
}finally{await browser.close();await staticServer.close();await new Promise(r=>site.close(r));}
