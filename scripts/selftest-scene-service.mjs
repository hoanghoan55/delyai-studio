import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { paidRequest } from '../src/scenes/planner.mjs';
import { buildTools } from '../src/ai-tools.mjs';
import { runChatTurn } from '../src/orchestrator.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'scene-service-'));
const cfg=loadConfig({projectsDir:root,projectMode:'transition',userEditTokenBudget:100000});cfg.router.model='fixture';cfg.router.narrativeModel='fixture';
const agent=new Agent(cfg),service=agent.videos;let calls=0;
try {
  const id=agent.create('Video về tạo cảnh',{duration:10});assert.equal(agent.meta(id).engine,'scenes-v1');let snap=service.snapshot(id);assert.equal(snap.spec.revision,1);
  for(const method of ['generate','generatePipeline','stageStoryboard','stageVoice','stageCode','stageValidate','stageReview','edit','chat','stageResearch'])await assert.rejects(agent[method](id,'test'),e=>e.code==='SCENE_COMMANDS_REQUIRED',method);
  await assert.rejects(runChatTurn(agent,id,'test'),e=>e.code==='SCENE_COMMANDS_REQUIRED');
  const tools=buildTools(agent,id,{});assert.equal(tools.write_code,undefined);assert.equal(tools.revise_project,undefined);assert.ok(tools.propose_scene_commands);assert.equal(fs.existsSync(path.join(agent.dir(id),'project.js')),false);
  const chatFn=async()=>{calls++;return {text:JSON.stringify({commands:[{type:'set_props',sceneId:'intro',values:{headline:'AI đề xuất'}}]}),usage:{prompt_tokens:100,completion_tokens:60},finish:'stop'};};
  const request={expectedRevision:1,idempotencyKey:randomUUID(),instruction:'Đổi tiêu đề'};
  const proposal=await service.plan(id,request,{chatFn});assert.equal(proposal.status,'proposal');assert.equal(calls,1);assert.notEqual(service.snapshot(id).spec.scenes[0].props.headline,'AI đề xuất');
  assert.deepEqual(await service.plan(id,request,{chatFn}),proposal);assert.equal(calls,1);
  await assert.rejects(service.plan(id,{...request,instruction:'khác'},{chatFn}),e=>e.code==='IDEMPOTENCY_CONFLICT');assert.equal(calls,1);
  await service.applyProposal(id,{expectedRevision:1,proposalId:proposal.proposalId});assert.equal(service.snapshot(id).spec.scenes[0].props.headline,'AI đề xuất');
  await assert.rejects(service.applyProposal(id,{expectedRevision:1,proposalId:proposal.proposalId}),e=>e.code==='STALE_REVISION');
  const failed={expectedRevision:2,idempotencyKey:randomUUID(),instruction:'Lỗi mạng'};await assert.rejects(service.plan(id,failed,{chatFn:async()=>{calls++;throw new Error('offline');}}),/offline/);const before=calls;await assert.rejects(service.plan(id,failed,{chatFn}),e=>e.code==='REQUEST_RESULT_UNKNOWN');assert.equal(calls,before);
  const unknown={expectedRevision:2,idempotencyKey:randomUUID(),instruction:'usage thiếu'};await assert.rejects(service.plan(id,unknown,{chatFn:async()=>({text:'{}',usage:null})}),e=>e.code==='PLANNER_USAGE_LIMIT');assert.equal(agent.meta(id).editBudget.lastUsageEstimated,true);assert.ok(agent.meta(id).editBudget.spentTokens>160);
  let repairs=0;const repaired=await service.plan(id,{expectedRevision:2,idempotencyKey:randomUUID(),instruction:'Sửa JSON'},{chatFn:async()=>{repairs++;return repairs===1?{text:'not json',usage:{prompt_tokens:10,completion_tokens:10}}:await chatFn();}});assert.equal(repairs,2);assert.equal(repaired.status,'proposal');
  agent.saveMeta(id,{editBudget:{limitTokens:1,spentTokens:1,reservedTokens:0}});const budget=await service.plan(id,{expectedRevision:2,idempotencyKey:randomUUID(),instruction:'hết tiền'},{chatFn});assert.equal(budget.status,'needs_budget_choice');
  await service.commands(id,{expectedRevision:2,commands:[{type:'set_props',sceneId:'intro',values:{headline:'Sửa tay vẫn được'}}]});
  agent.cfg.projectMode='legacy';const legacy=agent.create('Legacy');agent.cfg.projectMode='transition';assert.equal(service.engine(legacy),'legacy-code');await assert.rejects(agent.edit(legacy,'test'),e=>e.code==='LEGACY_READ_ONLY');
  const source={headline:'Mẫu',scenes:[{name:'Mở đầu',templateType:'hook',templateProps:{headline:'Giới thiệu',subhead:'Nội dung'},lines:[]},{name:'Kết',templateType:'close',templateProps:{headline:'Cảm ơn',cta:'Xem thêm'},lines:[]}]};fs.writeFileSync(path.join(agent.dir(legacy),'storyboard.json'),JSON.stringify(source));const bytes=fs.readFileSync(agent.metaPath(legacy));const conversion=await service.convert(legacy);assert.equal(conversion.status,'needs_conversion_confirmation');const report=await service.convert(legacy,{confirmedLosses:conversion.confirmationHash});assert.ok(report.targetVideoId);assert.equal(service.engine(report.targetVideoId),'scenes-v1');assert.deepEqual(fs.readFileSync(agent.metaPath(legacy)),bytes);
  await assert.rejects(paidRequest(agent,id,'mock',{idempotencyKey:'bad'},()=>null),/UUID/);
  console.log('scene service/planner: PASS (dispatch, budget, proposal, retry bound, idempotency, conversion)');
} finally {fs.rmSync(root,{recursive:true,force:true});}
