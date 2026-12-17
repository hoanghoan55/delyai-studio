import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { hash } from './registry.mjs';
import { SceneError, assertVideoSpec } from './schema.mjs';
import { atomicJson } from './store.mjs';
import { resolveRuntime, compileVideoSpec, contentHash } from './compiler.mjs';
import { synthesize } from '../tts.mjs';
import { parseWav, processVoice, encodeWav } from '../wav.mjs';
import { validateProject } from '../validate.mjs';

export function voiceConfig(cfg,spec) {
  const voice=spec.settings.voice;if(!voice)throw new SceneError('Chọn giọng đọc trước khi dựng',422,'VOICE_REQUIRED');
  const provider=cfg.ttsProviders?.[voice.provider];
  if(!provider && voice.provider!=='default')throw new SceneError('Nhà cung cấp giọng đọc không tồn tại');
  const tts={...cfg.tts,...(provider||{}),voiceId:voice.voiceId,language:spec.settings.language,speed:voice.speed};
  return {...cfg,tts};
}
export function voiceKey(cfg,spec,u) {const t=voiceConfig(cfg,spec).tts;return hash({text:u.text,provider:spec.settings.voice.provider,url:t.url,model:t.model||null,namespace:t.cacheNamespace||'v1',voice:t.voiceId,language:t.language,speed:t.speed});}
export function missingVoices(cfg,spec) { const dir=path.join(cfg.projectsDir,spec.videoId,'scene-state','voice-cache');return spec.scenes.flatMap(s=>s.narration).filter(u=> {const key=voiceKey(cfg,spec,u);return !fs.existsSync(path.join(dir,key+'.json'));}); }
export async function buildSceneVideo(cfg,spec,{consentTts=false,synthesizeFn=synthesize,validateFn=validateProject,base,checkCancelled=()=>{}}={}) {
  const runtime=resolveRuntime(cfg,spec.runtime),root=path.join(cfg.projectsDir,spec.videoId),cache=path.join(root,'scene-state','voice-cache');fs.mkdirSync(cache,{recursive:true});
  assertVideoSpec(spec,runtime.registry);
  const audio={},files={},all=spec.scenes.flatMap(s=>s.narration);
  const units=all.reduce((n,u)=>n+u.text.trim().split(/\s+/).length,0),ceiling=spec.settings.targetSeconds*(spec.settings.language==='vi'?6.5:4);
  if(units>ceiling)throw new SceneError('Lời đọc quá dài so với thời lượng; rút lời hoặc tăng mục tiêu trước khi tạo giọng.',422,'TIMING_REVIEW_REQUIRED',{estimated:true,units,ceiling});
  const missing=missingVoices(cfg,spec);
  if(missing.length&&!consentTts)throw new SceneError('Cần xác nhận tạo '+missing.length+' câu giọng đọc mới',409,'TTS_CONSENT_REQUIRED',{utterances:missing.map(u=>u.id)});
  for(const u of all) {
    checkCancelled();
    const key=voiceKey(cfg,spec,u),metaFile=path.join(cache,key+'.json'),wavFile=path.join(cache,key+'.wav'),receipt=path.join(cache,key+'.request.json');let meta;
    if(fs.existsSync(metaFile)) {meta=JSON.parse(fs.readFileSync(metaFile,'utf8'));if(hash(fs.readFileSync(wavFile))!==meta.hash)throw new SceneError('Audio cache bị thay đổi',409);}
    else {
      if(fs.existsSync(receipt))throw new SceneError('Lượt tạo giọng trước chưa rõ kết quả; cần kiểm tra trước khi tạo lại',409,'TTS_RESULT_UNKNOWN');
      atomicJson(receipt,{state:'started',utteranceId:u.id,key});
      const result=await synthesizeFn(voiceConfig(cfg,spec),spec.settings.voice.voiceId,u.text,{retries:0});
      const parsed=parseWav(result.wav);if(!parsed||!parsed.samples.length||!parsed.sr)throw new SceneError('TTS trả WAV không hợp lệ');
      const processed=processVoice(parsed.samples,parsed.sr),wav=encodeWav(processed.samples,parsed.sr);
      meta={hash:hash(wav),duration:processed.samples.length/parsed.sr};fs.writeFileSync(wavFile,wav);atomicJson(metaFile,meta);atomicJson(receipt,{state:'complete',utteranceId:u.id,key});
    }
    const file='audio/'+key+'.wav';audio[u.id]={file,duration:meta.duration,hash:meta.hash};files[file]=wavFile;
    if(Object.values(audio).reduce((n,a)=>n+a.duration,0)>spec.settings.targetSeconds*1.15)throw new SceneError('Audio đã đo vượt thời lượng. Đã dừng trước các câu TTS tiếp theo; các câu đã tạo được giữ trong cache.',422,'TIMING_REVIEW_REQUIRED');
  }
  for(const a of spec.assets){const source=path.join(root,a.file);if(hash(fs.readFileSync(source))!==a.hash)throw new SceneError('Ảnh đã thay đổi: '+a.id,409,'ASSET_MISMATCH');files[a.file]=source;}
  const pinnedCompiler=await import(pathToFileURL(path.join(runtime.dir,'engine/src/scenes/compiler.mjs')).href);
  // Old frozen compilers used the filesystem-ID rule for external voice IDs.
  // Voice IDs never drive visual compilation: adapt only that validation input;
  // canonical revisions, TTS requests, WAV keys and content hashes keep the real ID.
  const compileSpec=!pinnedCompiler.VOICE_ID_FORMAT&&spec.settings.voice?{...spec,settings:{...spec.settings,voice:{...spec.settings.voice,voiceId:'voice-'+hash(spec.settings.voice.voiceId)}}}:spec;
  const compiled=pinnedCompiler.compileVideoSpec(compileSpec,audio,fs.readFileSync(path.join(runtime.dir,'draw.js'),'utf8'),runtime.registry);
  const fingerprint=hash({content:contentHash(spec),audio,assets:spec.assets,runtime:spec.runtime,project:hash(compiled.project),timeline:hash(compiled.timeline)}),dir=path.join(root,'builds',fingerprint);
  let manifest;
  if(fs.existsSync(path.join(dir,'manifest.json'))) manifest=resolveBuild(cfg,spec.videoId,fingerprint).manifest;
  else {
    const temp=path.join(root,'builds','.preparing-'+randomUUID());fs.mkdirSync(temp,{recursive:true});
    const write=(name,value)=>{fs.mkdirSync(path.dirname(path.join(temp,name)),{recursive:true});fs.writeFileSync(path.join(temp,name),typeof value==='string'?value:JSON.stringify(value,null,2));};
    write('header.js',compiled.header);write('body.js',compiled.body);write('project.js',compiled.project);write('timeline.json',compiled.timeline);write('storyboard.json',compiled.storyboard);write('meta.json',{engine:'scenes-v1',format:spec.settings.format});
    write('energy.json',{step:.02,v:[]});
    for(const [dest,source] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(temp,dest)),{recursive:true});fs.copyFileSync(source,path.join(temp,dest));}
    for(const file of Object.keys(runtime.manifest.files)){const dest=file==='render.html'?'render.html':'runtime/'+file;fs.mkdirSync(path.dirname(path.join(temp,dest)),{recursive:true});fs.copyFileSync(path.join(runtime.dir,file),path.join(temp,dest));}
    const dependencies={};function scan(d,rel=''){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.posix.join(rel,e.name);if(e.isDirectory())scan(path.join(d,e.name),p);else dependencies[p]=hash(fs.readFileSync(path.join(d,e.name)));}}scan(temp);
    manifest={buildId:fingerprint,originRevision:spec.revision,contentHash:contentHash(spec),runtime:spec.runtime,dependencies};write('manifest.json',manifest);fs.renameSync(temp,dir);
  }
  const artifactId=spec.videoId+'/builds/'+fingerprint;
  checkCancelled();
  const validation=await validateFn(cfg,artifactId,{base});
  atomicJson(path.join(root,'scene-state','build-reviews',fingerprint+'.json'),validation);
  if(!validation.ok)throw new SceneError('Bản dựng chưa qua kiểm tra hình ảnh/bố cục',422,'BUILD_REVIEW_FAILED',validation);
  checkCancelled();
  const pointer={revision:spec.revision,contentHash:contentHash(spec),buildId:fingerprint};atomicJson(path.join(root,'scene-state','build.json'),pointer);
  return {...pointer,manifest,validation,previewUrl:'/projects/'+artifactId+'/render.html?'+new URLSearchParams({base:'/projects/'+artifactId,w:compiled.format.w,h:compiled.format.h})};
}
export function resolveBuild(cfg,id,buildId) {
  if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id)||!/^[a-f0-9]{64}$/.test(buildId||''))throw new SceneError('Build ID không hợp lệ');
  const dir=path.join(cfg.projectsDir,id,'builds',buildId),manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
  if(manifest.buildId!==buildId)throw new SceneError('Build không khớp',409);
  for(const [p,h] of Object.entries(manifest.dependencies)){if(p.includes('..')||path.isAbsolute(p)||hash(fs.readFileSync(path.join(dir,p)))!==h)throw new SceneError('Bản dựng bị thay đổi: '+p,409,'BUILD_CORRUPT');}
  return {dir,manifest,artifactId:id+'/builds/'+buildId};
}
