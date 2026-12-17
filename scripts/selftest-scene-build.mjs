import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { pinRuntime, contentHash } from '../src/scenes/compiler.mjs';
import { buildSceneVideo, resolveBuild } from '../src/scenes/build.mjs';
import { COMPONENTS, THEMES, ref, scene } from '../src/scenes/registry.mjs';
import { encodeWav } from '../src/wav.mjs';
import { fixture } from './selftest-scene-contract.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'scene-build-'));
const cfg=loadConfig({projectsDir:root,chromePath:process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'});
try {
  const spec=fixture();spec.runtime=pinRuntime(cfg);fs.mkdirSync(path.join(root,spec.videoId),{recursive:true});
  const first=await buildSceneVideo(cfg,spec);assert.equal(first.validation.ok,true);assert.equal(resolveBuild(cfg,spec.videoId,first.buildId).manifest.originRevision,1);
  const next=await buildSceneVideo(cfg,{...spec,revision:2});assert.equal(first.buildId,next.buildId);assert.equal(next.manifest.originRevision,1);
  assert.equal(contentHash(spec),contentHash({...spec,revision:99}));
  let calls=0;const synthesizeFn=async()=>{calls++;return {wav:encodeWav(Float32Array.from({length:24000},(_,i)=>Math.sin(i*.1)*.1),24000)};};
  spec.settings.voice={provider:'default',voiceId:'test-voice',speed:1};spec.scenes[0].narration=[{id:'u1',text:'Một câu đọc thử.'}];
  const options={consentTts:true,synthesizeFn,validateFn:async()=>({ok:true,errors:[]})};await buildSceneVideo(cfg,spec,options);assert.equal(calls,1);
  spec.scenes[0].props.headline='Sửa chữ';await buildSceneVideo(cfg,spec,options);assert.equal(calls,1);
  spec.scenes.reverse();await buildSceneVideo(cfg,spec,options);assert.equal(calls,1);
  spec.scenes[1].narration[0].text='Câu mới';await buildSceneVideo(cfg,spec,options);assert.equal(calls,2);
  const verbose=structuredClone(spec);verbose.scenes[1].narration[0].text='dài '.repeat(80).trim();
  await assert.rejects(()=>buildSceneVideo(cfg,verbose,options),e=>e.code==='TIMING_REVIEW_REQUIRED');assert.equal(calls,2);
  const over=fixture('measured-stop');over.runtime=spec.runtime;over.settings.voice=spec.settings.voice;
  over.scenes[0].narration=[{id:'long',text:'Câu thứ nhất'},{id:'later',text:'Câu thứ hai'}];let measuredCalls=0;
  await assert.rejects(()=>buildSceneVideo(cfg,over,{...options,synthesizeFn:async()=>{measuredCalls++;return {wav:encodeWav(Float32Array.from({length:24000*20},(_,i)=>Math.sin(i*.1)*.1),24000)};}}),e=>e.code==='TIMING_REVIEW_REQUIRED');assert.equal(measuredCalls,1);
  for(const format of ['youtube','tiktok','square'])for(const variant of ['editorial','spotlight']) {
    const v=fixture('catalog-'+format+'-'+variant);v.runtime=spec.runtime;v.settings.format=format;v.settings.targetSeconds=40;v.theme=ref(THEMES.paper);
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA1cAAAAASUVORK5CYII=','base64');
    const {hash}=await import('../src/scenes/registry.mjs');v.assets=[{id:'photo',file:'assets/photo.png',kind:'image',hash:hash(png)}];v.sources=[{id:'source',title:'Nguồn tổng hợp cho kiểm thử',url:'https://example.com',excerpt:'42 là số liệu tổng hợp của fixture.'}];
    const props={title:{headline:'Chữ rõ ràng',subhead:'Nội dung ngắn gọn'},product:{headline:'Sản phẩm',benefits:['Giúp bạn bắt đầu'],assetId:'photo'},'problem-solution':{headline:'Một cách làm mới',problem:'Mất thời gian',solution:'Dùng cảnh có sẵn'},comparison:{headline:'Hai lựa chọn',leftLabel:'Cách A',rightLabel:'Cách B',rows:[{label:'Quy trình',left:'Tạo mới từ đầu',right:'Dựng từ dữ liệu'}]},statistic:{headline:'Con số minh hoạ',value:'42',label:'Dữ liệu tổng hợp dùng cho kiểm thử',sourceId:'source'},steps:{headline:'Ba bước',items:['Viết nội dung','Chọn cảnh','Xuất video']},'media-caption':{headline:'Ảnh minh hoạ kiểm thử',assetId:'photo',caption:'Ảnh fixture cục bộ'},closing:{headline:'Bắt đầu',cta:'Tạo video của bạn'}};
    v.scenes=Object.keys(COMPONENTS).map((k,i)=>({...scene('s'+i,k,props[k],5),variant}));fs.mkdirSync(path.join(root,v.videoId,'assets'),{recursive:true});fs.writeFileSync(path.join(root,v.videoId,'assets/photo.png'),png);
    const built=await buildSceneVideo(cfg,v);assert.equal(built.validation.ok,true,JSON.stringify(built.validation.errors));console.log(format,variant,'PASS');
  }
  const overflow=fixture('overflow-field');overflow.runtime=spec.runtime;overflow.scenes[0].props.headline='W'.repeat(90);
  await assert.rejects(()=>buildSceneVideo(cfg,overflow),e=>e.code==='BUILD_REVIEW_FAILED'&&JSON.stringify(e.details).includes('intro.props.headline'));
  assert.equal(fs.existsSync(path.join(root,overflow.videoId,'scene-state','build.json')),false);
  const cancelled=fixture('cancel-before-publish');cancelled.runtime=spec.runtime;let stop=false;
  await assert.rejects(()=>buildSceneVideo(cfg,cancelled,{validateFn:async()=>{stop=true;return {ok:true,errors:[]};},checkCancelled:()=>{if(stop)throw Object.assign(new Error('Stopped'),{code:'JOB_CANCELLED'});}}),e=>e.code==='JOB_CANCELLED');
  assert.equal(fs.existsSync(path.join(root,cancelled.videoId,'scene-state','build.json')),false);
  console.log('scene build: PASS (pinned runtime, reuse, measured TTS/early stop, formats/variants, overflow field)');
} finally {fs.rmSync(root,{recursive:true,force:true});}
