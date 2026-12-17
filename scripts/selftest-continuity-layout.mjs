import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { compileAudioPlan } from '../src/audio-plan.mjs';
import { MotionVisualKit } from '../web/visual-kit.js';
const tl={duration:18,bpm:100,scenes:[{start:0,dur:18}],events:[{id:'done',scene:0,t:13,action:'complete'}]};
const section=(id,start,end,style,rootMidi)=>({id,start,end,intent:id,harmony:'authored',timbre:'synthetic',arrangement:{style,rootMidi,energy:.4,layers:['pad','arp']}});
const raw={intent:'one steady bed',ending:'fade out',musicGain:.3,sfxGain:.7,duck:.65,space:.1,
  sections:[section('a',0,6,'ambient',57),section('b',6,12,'tension',50),section('c',12,18,'chill',60)],
  cues:[{id:'finish',eventId:'done',kind:'action',actionType:'success',gain:.3,priority:1}]};
const before=JSON.stringify(raw),plan=compileAudioPlan(raw,tl);
assert.equal(plan.sections.length,1,'Default music must use one continuous bed');
assert.equal(plan.sections[0].start,0);assert.equal(plan.sections[0].end,18);assert.equal(plan.sections[0].arrangement.rootMidi,57);
assert.equal(JSON.stringify(raw),before);
assert.ok(plan.events.filter(e=>e.bus==='music').every(e=>e.sectionId==='a'));
assert.equal(plan.events.find(e=>e.groupId==='finish').t,13);
assert.equal(plan.events.find(e=>e.groupId==='finish').midi,69,'SFX follows the actual bed key');
assert.deepEqual(plan,compileAudioPlan(raw,tl));
const sections=compileAudioPlan({...raw,musicContinuity:'sectioned'},tl);
assert.equal(sections.sections.length,3);assert.notDeepEqual(plan.events,sections.events);
assert.throws(()=>compileAudioPlan({...raw,musicContinuity:'random'},tl));
const explicit={...raw,sections:[{id:'notes',start:0,end:18,intent:'authored notes',harmony:'C',timbre:'sine',notes:[{id:'note',offset:8,kind:'tone',wave:'sine',midi:60,dur:1,attack:.1,release:.2,decay:.1,sustain:.8,gain:.1,pan:0,filterHz:2000}]}]};
assert.equal(compileAudioPlan(explicit,tl).events.find(e=>e.id==='note').t,8);
const loops=compileAudioPlan({...raw,sections:raw.sections.map((s,i)=>({...s,arrangement:undefined,bgmId:['tech-pulse-60s','tech-groove-30s','tech-showreel-30s'][i],bgmGain:.35}))},tl);
assert.equal(loops.events.filter(e=>e.kind==='bgm').length,1);
assert.equal(loops.events.find(e=>e.kind==='bgm').dur,18);
assert.throws(()=>compileAudioPlan({...raw,sections:[raw.sections[0],{...raw.sections[1],arrangement:{style:'invented'}}]},tl));
assert.doesNotThrow(()=>compileAudioPlan({...raw,sections:raw.sections.map(s=>({...s,arrangement:{...s.arrangement,layers:[]}}))},tl));
console.log('✔ Continuous default preserves one key/arrangement, cues, authored data and explicit opt-out');
for(const [w,h] of [[1920,1080],[1080,1920],[1080,1080]]){
  const k=new MotionVisualKit({R:{W:w,H:h},projectData:{safe:{top:.12,bottom:.2}}});
  for(const side of ['left','right']){
    const b=k.layout({side});
    const overlap=Math.max(0,Math.min(b.visual.x+b.visual.w,b.text.x+b.text.w)-Math.max(b.visual.x,b.text.x))*Math.max(0,Math.min(b.visual.y+b.visual.h,b.text.y+b.text.h)-Math.max(b.visual.y,b.text.y));
    assert.equal(overlap,0);for(const r of [b.visual,b.text]){assert.ok(r.x>=0&&r.y>=h*.12&&r.x+r.w<=w+.01&&r.y+r.h<=h*.8+.01);assert.ok(r.w>0&&r.h>0);}
  }
}
console.log('✔ Reserved text/visual regions never overlap across landscape, portrait and square');
const box={};vm.createContext(box);vm.runInContext(fs.readFileSync(new URL('../web/runtime.js',import.meta.url),'utf8'),box);
const calls=[];
function param(){return {value:0,setValueAtTime:(v,t)=>calls.push(['set',v,t]),setTargetAtTime:(v,t,tau)=>calls.push(['target',v,t,tau])};}
function node(){return {gain:param(),frequency:param(),Q:param(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param(),delayTime:param(),pan:param(),connect(){}};}
const ac={sampleRate:100,destination:{},createGain:node,createDynamicsCompressor:node,createBiquadFilter:node,createConvolver:node,createDelay:node,createBuffer:(ch,n)=>({getChannelData:()=>new Float32Array(n)})};
const K=box.MotionRuntime.makeK(ac,{dry:true,balanced:true,dur:8});
K.addVoice([{t:3,d:1},{t:1,d:1}],[]);
assert.equal(K.stats.voiceDucking.ranges.length,1,'A brief pause should not trigger a full swell');
assert.ok(calls.some(c=>c[0]==='target'&&c[1]===1&&c[3]>=.6));
const gains=[];const seekAc={...ac,createGain:()=>{const n=node();const local=[];n.gain.setValueAtTime=(v,t)=>local.push([v,t]);gains.push(local);return n;}};
const seek=box.MotionRuntime.makeK(seekAc,{dry:true,balanced:true,duck:.65,dur:8,from:2.55,base:1});seek.addVoice([{t:1,d:1}],[]);
assert.ok(gains[2][0][0]>.7&&gains[2][0][0]<.95,'Seeking into release must keep a partial duck, rather than jump to full volume');
console.log('✔ Short speech gaps stay ducked and the music returns gradually');
