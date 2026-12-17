import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { encodeWav } from '../src/wav.mjs';
import { validateProject } from '../src/validate.mjs';
import { resolveBuild } from '../src/scenes/build.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'scene-cutover-')),out=path.resolve('.cache/ai-director-smoke');fs.mkdirSync(out,{recursive:true});
const cfg=loadConfig({projectsDir:root,projectMode:'scenes',chromePath:process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'});cfg.router.url='http://127.0.0.1:1';cfg.tts.url='http://127.0.0.1:1';
const agent=new Agent(cfg),service=agent.videos;let ttsCalls=0;
try {
  const id=agent.create('Dựng cảnh từ dữ liệu',{duration:10,title:'Đạo diễn bằng dữ liệu'});
  await service.commands(id,{expectedRevision:1,commands:[{type:'set_props',sceneId:'intro',values:{headline:'Một ý tưởng. Một video.',subhead:'Nội dung rõ ràng, dựng từ thư viện cảnh.'}},{type:'set_narration',sceneId:'intro',utterances:[{id:'u1',text:'Một ý tưởng, một video.'}]},{type:'set_settings',values:{voice:{provider:'default',voiceId:'fixture',speed:1}}}]});
  const synthesizeFn=async()=>{ttsCalls++;return {wav:encodeWav(Float32Array.from({length:48000},(_,i)=>Math.sin(i*.047)*.09),24000)};};
  let built=await service.build(id,{expectedRevision:2,consentTts:true,idempotencyKey:randomUUID()},{synthesizeFn});assert.equal(ttsCalls,1);
  await service.commands(id,{expectedRevision:2,commands:[{type:'set_props',sceneId:'intro',values:{headline:'Sửa cảnh bằng dữ liệu'}}]});built=await service.build(id,{expectedRevision:3,consentTts:false},{synthesizeFn});assert.equal(ttsCalls,1);
  await service.commands(id,{expectedRevision:3,commands:[{type:'set_narration',sceneId:'intro',utterances:[{id:'u1',text:'Một câu lời đọc đã đổi.'}]}]});built=await service.build(id,{expectedRevision:4,consentTts:true,idempotencyKey:randomUUID()},{synthesizeFn});assert.equal(ttsCalls,2);
  await service.undo(id,{expectedRevision:4,revision:2});const reused=await service.build(id,{expectedRevision:5,consentTts:false},{synthesizeFn});assert.equal(ttsCalls,2);assert.equal(reused.manifest.originRevision,2);
  assert.equal(fs.existsSync(path.join(agent.dir(id),'project.js')),false,'new video never uses a root JS source');
  const render=await service.render(id,{expectedRevision:5,buildId:reused.buildId,quality:'draft'});assert.equal(render.frames,300);assert.equal(render.width,1920);assert.equal(render.height,1080);assert.equal(render.errors.length,0);assert.equal(service.snapshot(id).output.stale,false);
  const probe=spawnSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height,nb_frames,pix_fmt','-of','json',render.out],{encoding:'utf8',windowsHide:true});assert.equal(probe.status,0,probe.stderr);const stream=JSON.parse(probe.stdout).streams[0];assert.equal(Number(stream.nb_frames),300);assert.equal(stream.pix_fmt,'yuv420p');
  fs.copyFileSync(render.out,path.join(out,'scene-fixture.mp4'));fs.copyFileSync(path.join(resolveBuild(cfg,id,reused.buildId).dir,'preview.jpg'),path.join(out,'scene-contact-sheet.jpg'));
  await service.commands(id,{expectedRevision:5,commands:[{type:'set_props',sceneId:'intro',values:{headline:'Bản lưu tiếp theo'}}]});assert.equal(service.snapshot(id).output.stale,true);await assert.rejects(service.render(id,{expectedRevision:6}),e=>e.code==='BUILD_REQUIRED');
  const corrupted=resolveBuild(cfg,id,reused.buildId);fs.appendFileSync(path.join(corrupted.dir,'body.js'),'\n// changed');assert.throws(()=>resolveBuild(cfg,id,reused.buildId),e=>e.code==='BUILD_CORRUPT');
  const legacyAgent=new Agent({...cfg,projectMode:'legacy'}),legacy=legacyAgent.create('Legacy fixture',{duration:10}),dir=legacyAgent.dir(legacy);
  const code=`const PROJECT={title:'Legacy fixture',font:'Be Vietnam Pro',weights:[500,700],dur:2,fps:30,bpm:100,motion:{version:2,hud:false,captions:false}};const SS=[0];const VO=[];const SCENES=[{dur:2,draw(t){R.bg('#101820');R.txt('Video cũ',R.W/2,R.H/2,Math.min(R.W,R.H)*.06,'#f7f4ec',1,700);}}];function score(K){}`;
  fs.writeFileSync(path.join(dir,'project.js'),code);fs.writeFileSync(path.join(dir,'body.js'),code);fs.writeFileSync(path.join(dir,'energy.json'),'{"v":[],"step":0.02}');const validation=await validateProject(cfg,legacy);assert.equal(validation.ok,true,JSON.stringify(validation.errors));legacyAgent.saveMeta(legacy,{standalone:true,versions:1,validation});
  const oldRender=await agent.render(legacy,{width:640,height:360,fps:30});assert.equal(oldRender.frames,60);assert.equal(fs.readFileSync(path.join(dir,'project.js'),'utf8'),code);fs.copyFileSync(oldRender.out,path.join(out,'legacy-fixture.mp4'));
  const report={scene:{width:render.width,height:render.height,fps:render.fps,frames:render.frames,seconds:render.seconds,qa:render.qa},legacy:{width:oldRender.width,height:oldRender.height,frames:oldRender.frames},ttsCalls,realProviderCalls:0,codegenCalls:0,artReview:'manual frames only; mock tone is not a speech-quality evaluation'};fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log('scene cutover: PASS (1080p MP4, FFprobe, WAV reuse, undo build reuse, stale export, tamper, legacy export)');console.log('Artifacts: '+out);
} finally {fs.rmSync(root,{recursive:true,force:true});}
