#!/usr/bin/env node
/** Local review before export: every beat, boundary triplets, reverse-order seek hashes.
 * No model/API calls. Outputs are evidence, not a subjective quality score. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig } from '../src/config.mjs';
import { startStaticServer, launchBrowser, pageUrl } from '../src/browser.mjs';
import { canvasFor } from '../src/validate.mjs';

const cfg = loadConfig(), id = process.argv[2];
if (!id || id.includes('/') || id.includes('\\') || id.includes('..')) throw new Error('Chạy npm run design:inspect -- <project-id>');
const dir = path.join(cfg.projectsDir, id);
const { CW, CH } = canvasFor(dir), srv = await startStaticServer(cfg), browser = await launchBrowser(cfg);
try {
  const page = await browser.newPage({viewport:{width:CW,height:CH}});
  await page.goto(pageUrl(srv.base,id,{w:CW,h:CH,notl:fs.existsSync(path.join(dir,'timeline.json'))?0:1},cfg));
  await page.waitForFunction(()=>window.__ready || window.__error);
  const err = await page.evaluate(()=>window.__error); if(err)throw new Error(err);
  const info = await page.evaluate(()=>window.__info());
  const review = await page.evaluate(async ()=> {
    const p=window.__p, R=MotionRuntime.R, step=60/p.bpm, items=[];
    // Limit very long projects to <= 120 beat samples; every boundary still inspected.
    const stride=Math.max(1,Math.ceil(p.total/step/120));
    for(let t=0;t<p.total;t+=step*stride)items.push({t,label:'BEAT '+Math.round(t/step)});
    for(const b of p.starts.slice(1))for(const delta of [-1/p.fps,0,1/p.fps])items.push({t:b+delta,label:'JOIN '+b.toFixed(2)+' '+(delta<0?'before':delta>0?'after':'at')});
    items.sort((a,b)=>a.t-b.t);
    const cols=5,w=240,h=Math.round(w*R.H/R.W), labelH=22;
    const sheet=document.createElement('canvas');sheet.width=cols*w;sheet.height=Math.ceil(items.length/cols)*(h+labelH);
    const c=sheet.getContext('2d');c.fillStyle='#ecebe5';c.fillRect(0,0,sheet.width,sheet.height);
    for(let i=0;i<items.length;i++){
      const x=i%cols*w,y=Math.floor(i/cols)*(h+labelH);await p.drawFrame(items[i].t,true);
      c.drawImage(p.canvas,x,y,w,h);c.fillStyle='#16161a';c.font='11px monospace';c.fillText(items[i].label+' / '+items[i].t.toFixed(3)+'s',x+7,y+h+15);
    }
    return {sheet:sheet.toDataURL('image/jpeg',.92).slice(23),samples:items,version:p.proj.PROJECT.motion?.version||1};
  });
  const times=[0,info.dur*.23,info.dur*.51,info.dur*.82,info.dur-1/info.fps].map(t=>Math.round(t*info.fps));
  const hash=async frame=>crypto.createHash('sha256').update(await page.evaluate(i=>window.__frame(i,true),frame)).digest('hex');
  const forward=[];for(const frame of times)forward.push(await hash(frame));
  const reverse={};for(const frame of [...times].reverse())reverse[frame]=await hash(frame);
  const deterministic=times.every((frame,i)=>reverse[frame]===forward[i]);
  fs.writeFileSync(path.join(dir,'design-review.jpg'),Buffer.from(review.sheet,'base64'));
  const report={...info,version:review.version,deterministic,checkedFrames:times,samples:review.samples,
    note:'Review sheet samples timing and joins. A human must judge aesthetics; seek hashes only prove sampled frame repeatability.'};
  fs.writeFileSync(path.join(dir,'design-report.json'),JSON.stringify(report,null,2));
  console.log(`Review: ${path.join(dir,'design-review.jpg')}\nSeek repeatability: ${deterministic?'PASS':'FAIL'} (${times.length} frames)`);
  if(!deterministic)process.exitCode=1;
} finally {await browser.close();await srv.close();}
