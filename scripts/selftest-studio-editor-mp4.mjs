import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { makeHeader } from '../src/timeline.mjs';
import { compileSceneManifest } from '../src/scene-compiler.mjs';
import { ManifestEditorStore } from '../src/editor/manifest-store.mjs';
import { renderProject } from '../src/render.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-editor-mp4-'));
const cfg = loadConfig({ projectsDir: root });
const sizes = [[1280,720],[720,1280],[960,960],[1280,720],[720,1280]];
const gains = [0, .5, 1, 1.5, 2];
const makeVoice = file => {
  const rate = 44100, count = rate, bytes = Buffer.alloc(44 + count * 2), write = (offset, text) => bytes.write(text, offset, 'ascii');
  write(0,'RIFF'); bytes.writeUInt32LE(36 + count * 2,4); write(8,'WAVE'); write(12,'fmt '); bytes.writeUInt32LE(16,16); bytes.writeUInt16LE(1,20); bytes.writeUInt16LE(1,22);
  bytes.writeUInt32LE(rate,24); bytes.writeUInt32LE(rate*2,28); bytes.writeUInt16LE(2,32); bytes.writeUInt16LE(16,34); write(36,'data'); bytes.writeUInt32LE(count*2,40);
  for(let i=0;i<count;i++) bytes.writeInt16LE(Math.round(Math.sin(2*Math.PI*440*i/rate)*5000),44+i*2);
  fs.writeFileSync(file,bytes);
};
const resultSummary = [];
let fakeProviderCalls=0;

try {
  for (let n=0;n<5;n++) {
    const id=`video-${n+1}`, dir=path.join(root,id); fs.mkdirSync(dir);
    const timeline={ bpm:120,bar:2,fps:30,duration:18,vo:[{t:0,d:.8,x:'Lời đọc fixture',s:0,file:'voice.wav'}],scenes:[{start:0,dur:18,bars:9,name:'intro'}],events:[],shots:[] };
    const storyboard={title:`Fixture ${n+1}`,scenes:[{utteranceIds:[]}]};
    const manifest={version:1,scenes:[{id:'scene-1',start:0,duration:18,intent:'Read a short title',utteranceIds:[],representation:{kind:'canvas2d',engine:'canvas2d'},
      elements:[{id:'title',type:'text',engine:'canvas2d',props:{text:'Mẫu ban đầu',color:'#ffffff',size:.06,bounds:{x:.1,y:.35,w:.8,h:.15}}}],events:[],motion:[]}]};
    const header=makeHeader({title:`Fixture ${n+1}`,font:'Arial',tl:timeline});
    const compiled=compileSceneManifest(manifest,{runtimeCapabilities:['canvas2d']});
    for(const [name,value] of Object.entries({'scene-manifest.json':manifest,'storyboard.json':storyboard,'timeline.json':timeline,'header.js':header,'project.js':header+'\n'+compiled.projectSource,'body.js':compiled.projectSource}))
      fs.writeFileSync(path.join(dir,name),typeof value==='string'?value:JSON.stringify(value));
    makeVoice(path.join(dir,'voice.wav'));
    let meta={sceneManifestV1:true,engine:'manifest-v1',format:n%3===1?'tiktok':n%3===2?'square':'youtube',versions:0,render:null};
    const agent={cfg,dir:()=>dir,meta:()=>meta,saveMeta:(_id,patch)=>{meta={...meta,...patch};fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify(meta));},
      _writeProject:(_id,body)=>{fs.writeFileSync(path.join(dir,'body.js'),body);fs.writeFileSync(path.join(dir,'project.js'),header+'\n'+body);meta={...meta,versions:meta.versions+1};},
      _llm:async()=>{fakeProviderCalls++;return {text:JSON.stringify({commands:[{type:'set_element',sceneId:'scene-1',elementId:'title',values:{text:`AI duyệt ${n+1}`}}]})};}};
    const store=new ManifestEditorStore(agent,['Arial']); let snap=store.snapshot(id);
    for(const values of [{text:`Tiêu đề ${n+1}`},{color:'#e1b65f'},{size:.065}])
      snap=await store.mutate(id,{expectedRevision:snap.revision,mutationId:crypto.randomUUID(),commands:[{type:'set_element',sceneId:'scene-1',elementId:'title',values}]});
    snap=await store.history(id,{expectedRevision:snap.revision,mutationId:crypto.randomUUID(),direction:'undo'});
    snap=await store.history(id,{expectedRevision:snap.revision,mutationId:crypto.randomUUID(),direction:'redo'});
    snap=await store.mutate(id,{expectedRevision:snap.revision,mutationId:crypto.randomUUID(),commands:[{type:'set_audio_gain',bus:'vo',gain:gains[n]}]});
    const quote=await store.createProposal(id,{instruction:'Use a shorter clear title',expectedRevision:snap.revision,scope:{sceneId:'scene-1'}});
    assert.equal(quote.status,'ready');
    const proposal=await store.createProposal(id,{instruction:'Use a shorter clear title',expectedRevision:snap.revision,scope:{sceneId:'scene-1'},confirmBudget:true});
    snap=await store.applyProposal(id,proposal.proposalId,{expectedRevision:snap.revision,mutationId:crypto.randomUUID(),overrideManualFields:['scene-1/title/text']});
    const [width,height]=sizes[n];
    const rendered=await renderProject(cfg,id,{width,height,fps:30,crf:25,loudnorm:false,threads:1,log:()=>{}});
    assert.equal(rendered.frames,540); assert.equal(rendered.seconds,18); assert.equal(rendered.width,width); assert.equal(rendered.height,height);
    assert.ok(fs.statSync(rendered.out).size>1500,`video ${n+1} MP4 missing/too small`);
    assert.equal(store.snapshot(id).audioSettings.vo,gains[n]);
    resultSummary.push({id,width,height,frames:rendered.frames,bytes:rendered.size,voiceGain:gains[n],mixLoudness:rendered.mixLoudness,finalLoudness:rendered.finalLoudness,aiProposalApproved:true});
  }
  console.log(JSON.stringify({videos:resultSummary,liveProviderCalls:0,fakeProviderCalls},null,2));
} finally {
  const resolved=path.resolve(root),temp=path.resolve(os.tmpdir());
  if(!resolved.startsWith(temp+path.sep)) throw new Error('Refusing unsafe fixture cleanup');
  fs.rmSync(resolved,{recursive:true,force:true});
}
