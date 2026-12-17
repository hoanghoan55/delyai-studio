import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { startServer } from '../src/server.mjs';
import { encodeWav } from '../src/wav.mjs';
import { launchBrowser } from '../src/browser.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'scene-automatic-'));
const shots=path.resolve('.cache/automatic-director');fs.mkdirSync(shots,{recursive:true});
let provider,server,browser,plannerCalls=0,ttsCalls=0;
const wav=encodeWav(Float32Array.from({length:24000},(_,i)=>Math.sin(i*.08)*.1),24000);
const commands=(id1='intro',id2='closing')=>[
  {type:'set_props',sceneId:id1,values:{headline:'AI tự dựng video',subhead:'Từ một brief đến bản xuất hoàn chỉnh.'}},
  {type:'set_narration',sceneId:id1,utterances:[{id:'say-open',text:'AI chọn cảnh và dựng video từ yêu cầu của bạn.'}]},
  {type:'set_variant',sceneId:id1,variant:'spotlight'},
  {type:'set_theme',themeId:'paper',version:1},
  {type:'set_props',sceneId:id2,values:{headline:'Xem và chỉnh kết quả'}},
  {type:'set_narration',sceneId:id2,utterances:[{id:'say-close',text:'Bạn có thể chỉnh từng cảnh sau khi video hoàn tất.'}]},
];
try {
  provider=http.createServer(async(req,res)=>{
    if(req.method==='GET'&&req.url==='/v1/voices'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({voices:[{voice_id:'Hải Đăng',name:'Hải Đăng'}]}));return;}
    if(req.url.startsWith('/v1/text-to-speech/')){assert.equal(decodeURIComponent(req.url.split('/').at(-1)),'Hải Đăng');ttsCalls++;res.writeHead(200,{'content-type':'audio/wav'});res.end(wav);return;}
    let raw='';for await(const chunk of req)raw+=chunk;
    const b=JSON.parse(raw);plannerCalls++;const context=JSON.parse(b.messages[1].content).context;
    assert.ok(!JSON.stringify(b.messages).includes('function drawScene'));
    const invalid=context.brief.text.includes('INVALID');
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({commands:invalid?[{type:'write_code'}]:commands()})},finish_reason:'stop'}],usage:{prompt_tokens:300,completion_tokens:200}}));
  });await new Promise(r=>provider.listen(0,'127.0.0.1',r));
  const cfg=loadConfig({projectsDir:root,projectMode:'scenes',host:'127.0.0.1',port:0,chromePath:process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',userEditTokenBudget:100000});
  const providerUrl='http://127.0.0.1:'+provider.address().port;
  cfg.router={...cfg.router,url:providerUrl,model:'fixture',narrativeModel:'fixture'};
  cfg.tts={...cfg.tts,url:providerUrl,voiceId:'',voiceName:'Hải Đăng'};cfg.ttsProvider=null;cfg.ttsProviders={};
  server=await startServer(cfg);const base='http://127.0.0.1:'+server.address().port;
  const post=async(route,body)=>{const r=await fetch(base+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
  const read=id=>fetch(base+'/api/projects/'+id).then(r=>r.json());
  const wait=async id=>{for(let i=0;i<600;i++){const state=await read(id);if(!state.running)return state;await new Promise(r=>setTimeout(r,250));}throw new Error('Automatic timeout');};
  const key=randomUUID();
  let r=await post('/api/chat',{message:'Giới thiệu cách AI tự chọn cảnh cho video',duration:10,autoGenerate:true,consentTts:true,idempotencyKey:key});assert.equal(r.status,201);assert.equal(r.body.action,'automatic');const id=r.body.id;
  let state=await wait(id);assert.equal(state.meta.automatic.state,'complete',JSON.stringify(state.meta.sceneError));
  assert.equal(state.sceneState.spec.settings.voice.voiceId,'Hải Đăng');assert.equal(state.sceneState.spec.revision,2);assert.equal(state.sceneState.spec.scenes[0].variant,'spotlight');assert.equal(state.sceneState.spec.theme.id,'paper');
  assert.equal(plannerCalls,1);assert.equal(ttsCalls,2);assert.ok(state.sceneState.output.url);assert.equal(state.sceneState.output.stale,false);
  assert.equal(state.sceneState.output.width,1920);assert.equal(state.sceneState.output.height,1080);
  assert.equal((await fetch(base+state.sceneState.output.url)).status,200);
  fs.copyFileSync(path.join(root,id,'exports',state.sceneState.output.exportId,'out.mp4'),path.join(shots,'automatic-fixture.mp4'));
  r=await post('/api/projects/'+id+'/automatic',{expectedRevision:1,idempotencyKey:key,consentTts:true});assert.equal(r.body.status,'complete');assert.equal(plannerCalls,1);assert.equal(ttsCalls,2);

  browser=await launchBrowser(cfg);const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/?p='+id);await page.getByRole('heading',{name:'Video đã sẵn sàng',exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('iframe')?.contentWindow?.__ready);await page.waitForFunction(()=>document.querySelector('iframe')?.contentWindow?.__p?.t>=.7);
  assert.equal(await page.getByLabel('Tiêu đề',{exact:true}).isVisible(),false);await page.screenshot({path:path.join(shots,'result-desktop.png'),fullPage:true});
  await page.getByRole('button',{name:'Chỉnh sửa cảnh',exact:true}).click();assert.equal(await page.getByLabel('Tiêu đề',{exact:true}).isVisible(),true);
  await page.getByRole('button',{name:'Xem video',exact:true}).click();await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(shots,'result-mobile.png'),fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.reload();await page.getByRole('heading',{name:'Video đã sẵn sàng',exact:true}).waitFor();assert.equal(plannerCalls,1);assert.equal(ttsCalls,2);
  await page.goto(base);await page.getByLabel('Nội dung tin nhắn',{exact:true}).waitFor();assert.ok(await page.locator('.studio-create-panel').getByRole('button',{name:'Tạo video',exact:true}).isVisible());assert.deepEqual(errors,[]);await browser.close();browser=null;

  r=await post('/api/projects',{brief:'INVALID test',duration:10,autoGenerate:true,consentTts:true});state=await wait(r.body.id);
  assert.equal(state.meta.automatic.state,'failed');assert.equal(state.meta.sceneError.code,'PLANNER_INVALID');assert.equal(state.sceneState.spec.revision,1);assert.equal(plannerCalls,3);assert.equal(ttsCalls,2);
  const agent=new Agent(cfg),low=agent.create('Không đủ token',{duration:10});agent.saveMeta(low,{editBudget:{limitTokens:0,spentTokens:0,reservedTokens:0}});
  await post('/api/projects/'+low+'/automatic',{expectedRevision:1,consentTts:true});state=await wait(low);assert.equal(state.meta.automatic.state,'blocked');assert.equal(plannerCalls,3);assert.equal(ttsCalls,2);

  // A failed build can resume the already-published plan without another planner call.
  const service=agent.videos,resumeId=agent.create('Tiếp tục bản đã lập',{duration:10});let plans=0,builds=0,exports=0;
  service._buildCurrent=async()=>{builds++;if(builds===1)throw Object.assign(new Error('Fixture build failed'),{code:'BUILD_FAILED'});return {buildId:'fixture'};};
  service._renderCurrent=async()=>{exports++;return {exportId:'fixture-export',qa:{errors:[]}};};
  const deps={planner:{chatFn:async()=>{plans++;return {text:JSON.stringify({commands:commands()}),usage:{prompt_tokens:200,completion_tokens:100},finish:'stop'};}}};
  await assert.rejects(service.automatic(resumeId,{expectedRevision:1,idempotencyKey:randomUUID(),consentTts:true},deps),/Fixture build failed/);
  assert.equal(service.store.read(resumeId).revision,2);assert.equal(agent.meta(resumeId).automatic.plannedRevision,2);
  await service.automatic(resumeId,{expectedRevision:2,idempotencyKey:randomUUID(),consentTts:true,resume:true},deps);assert.equal(plans,1);assert.equal(builds,2);assert.equal(exports,1);
  const cancelId=agent.create('Hủy tạo tự động',{duration:10});
  await assert.rejects(service.automatic(cancelId,{expectedRevision:1,idempotencyKey:randomUUID(),consentTts:true},{planner:{chatFn:async()=>{service.store.cancel(cancelId);return {text:JSON.stringify({commands:commands()}),usage:{prompt_tokens:10,completion_tokens:10}};}}}),e=>e.code==='JOB_CANCELLED');
  assert.equal(service.store.read(cancelId).revision,1);assert.equal(agent.meta(cancelId).automatic.state,'cancelled');
  agent.saveMeta(cancelId,{automatic:{state:'running',phase:'planning'},status:'auto_planning'});agent.reconcileInterrupted();assert.equal(agent.meta(cancelId).automatic.state,'interrupted');
  console.log('automatic scene video: PASS (real HTTP → planner → TTS → Chromium → 1080p MP4, default result UI, replay, bounded errors, budget, resume, cancel, restart)');
  fs.writeFileSync(path.join(shots,'report.json'),JSON.stringify({realProviderCalls:0,mockPlannerCalls:plannerCalls,mockTtsCalls:ttsCalls,output:'automatic-fixture.mp4',status:'PASS'},null,2));
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));if(provider)await new Promise(r=>provider.close(r));fs.rmSync(root,{recursive:true,force:true});}
