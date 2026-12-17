import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { COMPONENTS, THEMES, ref, scene, hash } from '../src/scenes/registry.mjs';
import { validateVideoSpec } from '../src/scenes/schema.mjs';
import { applySceneCommands } from '../src/scenes/commands.mjs';
import { SceneStore, acquireStoreLease } from '../src/scenes/store.mjs';

export function fixture(id='fixture') { return {schemaVersion:1,videoId:id,revision:1,brief:{text:'Giới thiệu sản phẩm',audience:'',goal:''},settings:{format:'youtube',targetSeconds:10,language:'vi',captions:true,voice:null},theme:ref(THEMES.midnight),runtime:{abi:'scene-runtime-v1',hash:hash('fixture')},recipe:null,sources:[],assets:[],scenes:[scene('intro','title',{headline:'Ý tưởng rõ ràng',subhead:'Tạo video từ dữ liệu'},5),scene('end','closing',{headline:'Bắt đầu hôm nay',cta:'Khám phá'},5)]}; }
if(process.argv[1]===new URL(import.meta.url).pathname.slice(1).replaceAll('/','\\') || process.argv[1]?.endsWith('selftest-scene-contract.mjs')) {
  const original=fixture(), copy=JSON.stringify(original); assert.equal(validateVideoSpec(original).ok,true); assert.equal(Object.keys(COMPONENTS).length,8);
  for(const mutate of [v=>v.extra=1,v=>v.scenes[0].props.code='eval()',v=>v.settings.targetSeconds=9,v=>v.scenes[1].id='intro',v=>v.scenes[0].component.hash='0'.repeat(64),v=>v.scenes[0].narration=[{id:'u1',text:''}]]) {const v=fixture();mutate(v);assert.equal(validateVideoSpec(v).ok,false);}
  const edited=applySceneCommands(original,[{type:'set_props',sceneId:'intro',values:{headline:'Đã sửa'}}]); assert.equal(edited.revision,2); assert.equal(edited.scenes[0].props.headline,'Đã sửa');assert.equal(JSON.stringify(original),copy);
  assert.throws(()=>applySceneCommands(original,[{type:'set_props',sceneId:'intro',values:{headline:'changed'}},{type:'remove_scene',sceneId:'missing'}])); assert.equal(JSON.stringify(original),copy);
  const locked=applySceneCommands(original,[{type:'set_locks',sceneId:'intro',fields:['props']}],undefined,{source:'user'});
  assert.throws(()=>applySceneCommands(locked,[{type:'set_props',sceneId:'intro',values:{headline:'X'}}]),e=>e.status===409);
  assert.throws(()=>applySceneCommands(locked,[{type:'set_locks',sceneId:'intro',fields:[]}]),/người dùng/);
  assert.throws(()=>applySceneCommands(original,[{type:'reorder_scenes',sceneIds:['intro','intro']}]),/hoán vị/);
  const fieldLock=applySceneCommands(original,[{type:'set_locks',sceneId:'intro',fields:['props.headline']}],undefined,{source:'user'});
  assert.throws(()=>applySceneCommands(fieldLock,[{type:'set_props',sceneId:'intro',values:{headline:'Không được'}}]),e=>e.code==='FIELD_LOCKED');
  const unlocked=applySceneCommands(fieldLock,[{type:'set_locks',sceneId:'intro',fields:[]},{type:'set_props',sceneId:'intro',values:{headline:'Đã mở khoá'}}],undefined,{source:'user'});assert.equal(unlocked.scenes[0].props.headline,'Đã mở khoá');
  assert.equal(Object.hasOwn(applySceneCommands(original,[{type:'set_props',sceneId:'intro',values:{subhead:null}}]).scenes[0].props,'subhead'),false);
  for(const mutate of [v=>v.scenes[0].props.headline='x'.repeat(91),v=>v.scenes[0].timing.targetSeconds=NaN,v=>v.scenes[0].motion.intensity='extreme',v=>v.sources={},v=>v.scenes=Array(25).fill(v.scenes[0])]){const v=fixture();mutate(v);assert.equal(validateVideoSpec(v).ok,false);}
  assert.throws(()=>applySceneCommands(original,Array(17).fill({type:'set_variant',sceneId:'intro',variant:'editorial'})));
  assert.throws(()=>applySceneCommands(original,[{type:'remove_scene',sceneId:'intro'},{type:'remove_scene',sceneId:'end'}]));
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'scene-contract-')); const store=new SceneStore(root);
  try {
    const release=acquireStoreLease(root);assert.throws(()=>acquireStoreLease(root),e=>e.code==='STORE_BUSY');release();
    store.create(original); const both=await Promise.allSettled([store.update('fixture',1,v=>applySceneCommands(v,[{type:'set_props',sceneId:'intro',values:{headline:'Một'}}])),store.update('fixture',1,v=>v)]);
    assert.equal(both.filter(r=>r.status==='fulfilled').length,1); assert.equal(store.read('fixture').revision,2);
    await assert.rejects(store.update('fixture',1,v=>v),e=>e.code==='STALE_REVISION');
    const undo=await store.undo('fixture',2,1);assert.equal(undo.revision,3);assert.equal(undo.scenes[0].props.headline,original.scenes[0].props.headline);
    fs.mkdirSync(path.join(root,'fixture','scene-state','revisions','4')); const next=await store.update('fixture',3,v=>v);assert.equal(next.revision,5);
    assert.deepEqual(store.recover('fixture'),[{revision:4,state:'incomplete'}]);assert.throws(()=>store.read('fixture',4));
    // Simulate a crash after a revision is prepared but before its pointer publishes.
    const rename=fs.renameSync;fs.renameSync=(from,to)=>{if(to===path.join(store.dir('fixture'),'current.json'))throw new Error('CRASH_INJECTED');return rename(from,to);};
    try {await assert.rejects(store.update('fixture',5,v=>v),/CRASH_INJECTED/);} finally {fs.renameSync=rename;}
    const restarted=new SceneStore(root);assert.equal(restarted.read('fixture').revision,5);assert.throws(()=>restarted.read('fixture',6));
    assert.ok(restarted.recover('fixture').some(r=>r.revision===6&&r.state==='orphan'));
    assert.equal((await restarted.update('fixture',5,v=>v)).revision,7);
    await assert.rejects(restarted.lock('fixture',async()=>{restarted.cancel('fixture');restarted.checkCancelled('fixture');}),e=>e.code==='JOB_CANCELLED');
    assert.equal(restarted.read('fixture').revision,7);assert.equal(restarted.busy.size,0);
    fs.writeFileSync(path.join(root,'fixture','scene-state','revisions','1','video.json'),JSON.stringify({...original,brief:{...original.brief,text:'tampered'}}));assert.throws(()=>store.read('fixture',1),e=>e.code==='REVISION_CORRUPT');
  } finally {fs.rmSync(root,{recursive:true,force:true});}
  console.log('scene contract/store: PASS (schema, atomic commands, locks, CAS, undo, orphan, lease)');
}
