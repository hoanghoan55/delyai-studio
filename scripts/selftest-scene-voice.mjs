import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { resolveAutomaticVoice } from '../src/scenes/automatic.mjs';
import { validateVideoSpec } from '../src/scenes/schema.mjs';
import { pinRuntime } from '../src/scenes/compiler.mjs';
import { buildSceneVideo } from '../src/scenes/build.mjs';
import { hash } from '../src/scenes/registry.mjs';
import { encodeWav } from '../src/wav.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'scene-voice-'));
try {
  const cfg=loadConfig({projectsDir:root,projectMode:'scenes'});cfg.tts={...cfg.tts,voiceId:'',voiceName:'Hải Đăng'};cfg.ttsProvider='';cfg.ttsProviders={vieneu:{url:'http://127.0.0.1:1',voiceId:'',voiceName:'Hải Đăng'}};
  const agent=new Agent(cfg),id=agent.create('Giọng đọc đã cấu hình',{duration:10}),spec=agent.videos.store.read(id);let lists=0;
  const listVoicesFn=async c=>{lists++;assert.equal(c.tts.voiceId,'');return [{voice_id:'first',name:'Giọng đầu tiên'},{voice_id:'Hải Đăng',name:'Hải Đăng'}];};
  const voice=await resolveAutomaticVoice(agent.videos,id,{},spec,{listVoicesFn});assert.deepEqual(voice,{provider:'default',voiceId:'Hải Đăng',speed:1});assert.equal(lists,1);
  assert.equal(validateVideoSpec({...spec,settings:{...spec.settings,voice}}).ok,true);
  assert.equal(validateVideoSpec({...spec,settings:{...spec.settings,voice:{...voice,voiceId:'bad\nvoice'}}}).ok,false);
  const selected=await resolveAutomaticVoice(agent.videos,id,{}, {...spec,settings:{...spec.settings,voice}},{listVoicesFn});assert.deepEqual(selected,voice);assert.equal(lists,1);
  assert.equal(await resolveAutomaticVoice(agent.videos,id,{narration:false},spec,{listVoicesFn}),null);assert.equal(lists,1);
  await assert.rejects(resolveAutomaticVoice(agent.videos,id,{},spec,{listVoicesFn:async()=>[{voice_id:'wrong',name:'Khác'}]}),e=>e.code==='VOICE_NOT_FOUND');
  agent.saveMeta(id,{tts:{provider:'vieneu',voiceName:'Hải Đăng'}});assert.equal((await resolveAutomaticVoice(agent.videos,id,{},spec,{listVoicesFn})).provider,'vieneu');

  // A runtime frozen before opaque voice IDs must still compile the existing draft.
  const runtime=pinRuntime(cfg),dir=path.join(root,'.scene-runtimes',runtime.hash),manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
  const compiler='engine/src/scenes/compiler.mjs',schema='engine/src/scenes/schema.mjs';
  fs.writeFileSync(path.join(dir,compiler),fs.readFileSync(path.join(dir,compiler),'utf8').replace("export const VOICE_ID_FORMAT = 'opaque-v1';",''));
  fs.writeFileSync(path.join(dir,schema),fs.readFileSync(path.join(dir,schema),'utf8').replace("text(voice.voiceId,'voice.voiceId',160); if(/[\\u0000-\\u001f\\u007f]/.test(voice.voiceId||'')) add('voice.voiceId','Mã giọng không được chứa ký tự điều khiển');","id(voice.voiceId,'voice.voiceId');"));
  for(const file of [compiler,schema])manifest.files[file]=hash(fs.readFileSync(path.join(dir,file)));manifest.hash=hash(manifest.files);fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest));fs.renameSync(dir,path.join(root,'.scene-runtimes',manifest.hash));
  const old={...spec,runtime:{abi:runtime.abi,hash:manifest.hash},settings:{...spec.settings,voice},scenes:structuredClone(spec.scenes)};old.scenes[0].narration=[{id:'line',text:'Kiểm tra giọng Hải Đăng.'}];
  let tts=0;const built=await buildSceneVideo(cfg,old,{consentTts:true,synthesizeFn:async(c,voiceId)=>{tts++;assert.equal(voiceId,'Hải Đăng');return {wav:encodeWav(Float32Array.from({length:24000},(_,i)=>Math.sin(i*.1)*.1),24000)};},validateFn:async()=>({ok:true,errors:[]})});
  assert.ok(built.buildId);assert.equal(tts,1);
  console.log('scene voice: PASS (configured name, exact match, provider, Unicode ID, no paid discovery, old pinned compiler)');
}finally{fs.rmSync(root,{recursive:true,force:true});}
