#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { loadConfig, ROOT } from '../src/config.mjs';
import { normalizeMotion, continuityPlan, designContext } from '../src/design.mjs';
import { normalizeStoryboard } from '../src/agent.mjs';
import { makeHeader } from '../src/timeline.mjs';
import { startStaticServer, launchBrowser, pageUrl } from '../src/browser.mjs';
import { renderProject, runFfmpeg, measureLoudness, loudnormMeasure, loudnormFilter } from '../src/render.mjs';
import { staticCheck } from '../src/validate.mjs';

const box={};vm.createContext(box);vm.runInContext(fs.readFileSync(path.join(ROOT,'web/runtime.js'),'utf8'),box);
const M=box.MotionRuntime.R.M;
let n=0;const pass=s=>{n++;console.log('✔ '+s);};
for(const omega of [12,24,40]){
  let previous=0;for(let i=0;i<=200;i++){const p=M.spring(i/200,0,1,omega);assert.ok(p>=previous && p<=1);previous=p;}
  assert.equal(M.spring(-1,0,1,omega),0);assert.equal(M.spring(1,0,1,omega),1);assert.equal(M.land(3,3,.4,omega),1);
}
pass('spring không overshoot, monotonic, kết chính xác trên beat');
const keys=[{t:0,x:0,color:'#000000'},{t:1,x:100,color:'#FFFFFF'},{t:2,x:20,color:'#3159EB'}];
const track=M.track(.5,keys);M.track(1.8,keys);assert.deepEqual(M.track(.5,keys),track);assert.equal(M.track(1,keys).x,100);
assert.equal(M.track(3,keys).x,20);assert.equal(M.color('#000000','#FFFFFF',.5),'#808080');pass('track và màu độc lập thứ tự seek');
for(const a of ['line','circle','triangle','square','hexagon','roundrect'])for(const b of ['line','circle','hexagon']){
  const aa=M.points(a),bb=M.points(b),p=M.pathMorph(aa,bb,.5);assert.equal(p.length,96);assert.ok(p.flat().every(Number.isFinite));
  assert.deepEqual(M.pathMorph(aa,bb,0),aa);assert.deepEqual(M.pathMorph(aa,bb,1),bb);
}
assert.throws(()=>M.pathMorph([[0,0]],[[0,0],[1,1]],.5));pass('morph path có điểm hữu hạn, endpoint đúng và bắt lệch số đỉnh');
const state=(shape,x)=>({shape,x,y:.4,w:.2,h:.2,color:'#3159EB'});
const raw={title:'Test',motion:{hero:'seed',camera:'locked',captions:false},style_id:'blueprint',font:'Geist',
  scenes:[{name:'a',choreography:'trace',continuity:{entry:state('line',.5),exit:state('circle',.4)},lines:[{text:'Đây là một nét.'}]},
    {name:'b',choreography:'morph',continuity:{entry:state('triangle',.9),exit:state('hexagon',.5)},lines:[{text:'Nét trở thành hình.'}]}]};
const sb=normalizeStoryboard(raw,{fonts:['Geist'],language:'vi'}),tl={bpm:120,fps:30,duration:2,bar:2,vo:[],scenes:[{start:0,dur:1,bars:.5},{start:1,dur:1,bars:.5}]};
assert.equal(sb.motion.version,2);assert.equal(sb.scenes[1].choreography,'morph');
const plan=continuityPlan(sb.motion,tl);assert.deepEqual(plan[1].entry,plan[0].exit);
const head=makeHeader({title:sb.title,font:sb.font,tl,motion:sb.motion}),P=JSON.parse(head.match(/const PROJECT=(.*);/)[1]);
assert.equal(P.captions,false);assert.deepEqual(P.motion.handoffs[1].entry,P.motion.handoffs[0].exit);
assert.ok(designContext(sb,tl).includes('entry'));assert.ok(normalizeMotion({},[]).version===2);pass('schema → normalize → header → mọi cụm code giữ canonical handoff');

const cfg=loadConfig();cfg.projectsDir=fs.mkdtempSync(path.join(os.tmpdir(),'motion-v2-test-'));
const id='probe',dir=path.join(cfg.projectsDir,id);fs.mkdirSync(dir);
const project=`const PROJECT={title:'Probe',font:'Geist',bpm:120,dur:2,fps:30,captions:false,motion:{version:2,hud:'none'}};
const SS=[0,1],VO=[];
function s1(t){bg('#F2F0E8');ctx.fillStyle='#3159EB';ctx.fillRect(50+t*100,100,40,40);}
function s2(t){s1(t+1);}
const SCENES=[{dur:1,draw:s1},{dur:1,draw:s2}];function score(K){K.space(.1);K.pluck(0,220,.5,.03);}`;
assert.deepEqual(staticCheck(project),[]);fs.writeFileSync(path.join(dir,'project.js'),project);
const srv=await startStaticServer(cfg),browser=await launchBrowser(cfg);
try {
  const page=await browser.newPage({viewport:{width:640,height:360}});
  await page.goto(pageUrl(srv.base,id,{w:640,h:360,notl:1,fps:60},cfg));
  await page.waitForFunction(()=>window.__ready||window.__error);assert.equal(await page.evaluate(()=>window.__error||null),null);
  assert.equal((await page.evaluate(()=>window.__info())).fps,60);
  const frame60=await page.evaluate(()=>window.__frame(60,true));
  const direct=await page.evaluate(()=>{const p=window.__p;p.drawAt(1,true);return p.canvas.toDataURL('image/png').slice(22);});
  assert.equal(frame60,direct);pass('override 30 → 60 fps lấy frame 60 đúng t=1s, không chạy gấp đôi');
  const pixels=await page.evaluate(()=>{const p=window.__p;p.drawAt(1,true);return [...p.canvas.getContext('2d').getImageData(20,5,1,1).data];});
  assert.deepEqual(pixels,[242,240,232,255]);
  const rep=await page.evaluate(()=>window.__validate());assert.ok(!rep.warns.some(w=>/Camera điện ảnh|KHÔNG gọi R.energy/.test(w)));
  pass('v2 không chèn HUD/wipe hoặc ép camera/energy');
  const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
  const a=hash(await page.evaluate(()=>window.__frame(42,true,4,.5)));
  await page.evaluate(()=>window.__frame(100,true,4,.5));
  const b=hash(await page.evaluate(()=>window.__frame(42,true,4,.5)));assert.equal(a,b);pass('temporal sampling lặp lại cùng byte sau seek ngược');
  await page.close();
  const r=await renderProject(cfg,id,{width:640,height:360,fps:60,samples:2,base:srv.base,noTimeline:true,loudnorm:false});
  assert.equal(r.frames,120);assert.equal(r.seconds,2);assert.equal(r.errors.length,0);
  const probe=spawnSync(cfg.ffmpeg.replace(/ffmpeg(?:\.exe)?$/,'ffprobe'),['-v','error','-show_entries','stream=codec_type,r_frame_rate,nb_frames,pix_fmt','-of','json',r.out],{encoding:'utf8'});
  assert.equal(probe.status,0,probe.stderr);const video=JSON.parse(probe.stdout).streams.find(s=>s.codec_type==='video');
  assert.equal(video.r_frame_rate,'60/1');assert.equal(+video.nb_frames,120);assert.equal(video.pix_fmt,'yuv420p');
  pass('MP4 thực: 2s / 120 frame / 60fps / H.264-compatible yuv420p');
  const tone=path.join(dir,'tone.wav'),normalized=path.join(dir,'tone-normalized.wav');
  await runFfmpeg(cfg,['-f','lavfi','-i','sine=frequency=440:duration=8','-af','volume=0.3',tone]);
  const measurement=await loudnormMeasure(cfg,tone);
  assert.ok(measurement);assert.ok(loudnormFilter(measurement).includes('offset='+measurement.target_offset));
  await runFfmpeg(cfg,['-i',tone,'-af',loudnormFilter(measurement),normalized]);
  const level=await measureLoudness(cfg,normalized);assert.ok(Math.abs(level.lufs+14)<1,JSON.stringify(level));
  pass('loudnorm hai pass dùng target_offset và đo đầu ra gần -14 LUFS');
} finally {await browser.close();await srv.close();fs.rmSync(cfg.projectsDir,{recursive:true,force:true});}
console.log(`\n${n} kiểm thử Motion Design v2 đạt.`);
