import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { startServer } from '../src/server.mjs';
import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { hash } from '../src/scenes/registry.mjs';
import { atomicJson } from '../src/scenes/store.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'scene-http-'));let server,router,calls=0,payload;
try {
  router=http.createServer(async(req,res)=>{calls++;let body='';for await(const b of req)body+=b;payload=JSON.parse(body);res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({commands:[{type:'set_props',sceneId:'intro',values:{headline:'Bản đề xuất'}}]})},finish_reason:'stop'}],usage:{prompt_tokens:120,completion_tokens:55}}));});await new Promise(r=>router.listen(0,'127.0.0.1',r));
  const cfg=loadConfig({projectsDir:root,port:0,host:'127.0.0.1',projectMode:'scenes'});cfg.router={...cfg.router,model:'fixture',narrativeModel:'fixture',url:'http://127.0.0.1:'+router.address().port};
  const legacyAgent=new Agent({...cfg,projectMode:'legacy'}),legacy=legacyAgent.create('Video cũ'),before=fs.readFileSync(legacyAgent.metaPath(legacy));
  server=await startServer(cfg);const base='http://127.0.0.1:'+server.address().port;
  const post=async(route,b)=>{const r=await fetch(base+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});return {status:r.status,body:await r.json()};};
  const get=route=>fetch(base+route).then(r=>r.json());
  assert.equal((await get('/api/config')).projectMode,'scenes');assert.equal((await get('/api/scenes/catalog')).components.length,8);
  const created=await post('/api/projects',{brief:'Một ý tưởng rõ ràng',duration:10});assert.equal(created.status,201);assert.equal(calls,0);const id=created.body.id;
  let data=await get('/api/projects/'+id);assert.equal(data.sceneState.spec.revision,1);assert.equal(data.meta.engine,'scenes-v1');
  let r=await post('/api/projects/'+id+'/scene-commands',{expectedRevision:1,commands:[{type:'set_props',sceneId:'intro',values:{headline:'Chỉnh trực tiếp'}}]});assert.equal(r.status,200);assert.equal(calls,0);
  r=await post('/api/projects/'+id+'/scene-commands',{expectedRevision:1,commands:[{type:'remove_scene',sceneId:'closing'}]});assert.equal(r.status,409);
  r=await post('/api/projects/'+id+'/scene-commands',{expectedRevision:2,commands:[{type:'set_props',sceneId:'intro',values:{script:'eval()'}}]});assert.equal(r.status,422);
  const req={expectedRevision:2,idempotencyKey:randomUUID(),instruction:'Đổi tiêu đề'};const planned=await post('/api/projects/'+id+'/plan',req);assert.equal(planned.status,200);assert.equal(planned.body.status,'proposal');assert.equal(calls,1);assert.ok(!JSON.stringify(payload).includes('function drawScene'));
  const replay=await post('/api/projects/'+id+'/plan',req);assert.equal(replay.body.proposalId,planned.body.proposalId);assert.equal(calls,1);
  r=await post('/api/projects/'+id+'/proposals/'+planned.body.proposalId+'/apply',{expectedRevision:2});assert.equal(r.status,200);assert.equal(r.body.spec.revision,3);
  const buildRequest={expectedRevision:2,idempotencyKey:randomUUID()},buildResult={buildId:'fixture-complete'};
  atomicJson(path.join(root,id,'scene-state','requests',buildRequest.idempotencyKey+'.json'),{state:'complete',fingerprint:hash({id,action:'build',request:buildRequest}),result:buildResult});
  r=await post('/api/projects/'+id+'/build',buildRequest);assert.equal(r.status,200);assert.deepEqual(r.body,buildResult);
  for(const route of ['edit','rebuild','resume']){r=await post('/api/projects/'+legacy+'/'+route,{instruction:'Sửa'});assert.equal(r.status,409);assert.equal(r.body.code,'LEGACY_READ_ONLY');}
  r=await post('/api/chat',{id:legacy,message:'Sửa',language:'en',ttsProvider:'default'});assert.equal(r.status,409);assert.deepEqual(fs.readFileSync(legacyAgent.metaPath(legacy)),before);
  assert.equal((await post('/api/projects/'+id+'/render',{expectedRevision:1})).status,409);
  assert.equal(calls,1);console.log('scene HTTP: PASS (draft, commands, CAS, proposal, idempotency, legacy guard, no code prompt)');
} finally {if(server)await new Promise(r=>server.close(r));if(router)await new Promise(r=>router.close(r));fs.rmSync(root,{recursive:true,force:true});}
