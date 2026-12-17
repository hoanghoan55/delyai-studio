import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';

const requests=[];let replies=[];
const server=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;requests.push(JSON.parse(raw));const next=replies.shift()||{text:'ok'};
  if(next.hang){res.writeHead(200,{'content-type':'text/event-stream'});return;}
  if(next.status&&next.status!==200){res.writeHead(next.status,{'content-type':'application/json'});res.end('{"error":{"message":"mock unavailable"}}');return;}
  const base={id:`mock-${requests.length}`,object:'chat.completion.chunk',created:0,model:'mock-model'},packet=v=>`data: ${JSON.stringify({...base,...v})}\n\n`;
  res.writeHead(200,{'content-type':'text/event-stream'});res.end(packet({choices:[{index:0,delta:{role:'assistant',content:next.text},finish_reason:null}]})+packet({choices:[{index:0,delta:{},finish_reason:'stop'}]})+packet({choices:[],usage:next.usage||{prompt_tokens:11,completion_tokens:2,total_tokens:13}})+'data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'repair-request-options-')),cfg=loadConfig({projectsDir:path.join(root,'projects')});
cfg.router={...cfg.router,url:`http://127.0.0.1:${server.address().port}`,key:'mock-key',model:'mock-model'};
const agent=new Agent(cfg),id=agent.create('request options fixture'),messages=[{role:'user',content:'Return one word.'}];
try{
  replies=[{text:'patch'}];
  await agent._llm(id,'repair',messages,undefined,undefined,{maxTokens:4000,maxStreamBytes:16000,retries:0,contextMode:'scene-v1',sceneIndexes:[2]});
  assert.equal(requests.length,1);assert.equal(requests[0].max_tokens,4000);assert.equal(agent.meta(id).models.repair,'mock-model');
  requests.length=0;replies=[{hang:true}];
  await assert.rejects(agent._llm(id,'repair',messages,undefined,undefined,{callTimeoutMs:25,retries:0}),e=>e.code==='LLM_CALL_TIMEOUT');
  assert.equal(requests.length,1,'repair timeout must be forwarded into chat()');
  requests.length=0;replies=[{status:503}];
  await assert.rejects(agent._llm(id,'repair',messages,undefined,undefined,{maxTokens:4000,maxStreamBytes:16000,retries:0}),/503/);
  assert.equal(requests.length,1,'retries=0 must reach chat()');
  requests.length=0;replies=[{status:503},{text:'retry worked'}];
  await agent._llm(id,'narrative',messages,undefined,undefined,{retries:1});assert.equal(requests.length,2);
  requests.length=0;replies=[{text:'response longer than eight bytes',usage:{prompt_tokens:9,completion_tokens:7,total_tokens:16}}];
  const before=fs.readFileSync(path.join(agent.dir(id),'meta.json'),'utf8');
  await assert.rejects(agent._llm(id,'repair',messages,undefined,undefined,{maxTokens:4000,maxStreamBytes:8,retries:0}),e=>e.code==='EDIT_STREAM_LIMIT');
  assert.equal(requests.length,1);assert.equal(fs.readFileSync(path.join(agent.dir(id),'meta.json'),'utf8'),before);
  requests.length=0;replies=[{text:'review'}];const cost=agent.meta(id).cost||{};
  agent.saveMeta(id,{reviewLoop:{status:'in_progress',initialCost:(cost.into||0)+(cost.out||0),limits:{tokens:30},deadlineMs:Date.now()+60000}});
  await agent._llm(id,'critic',messages,undefined,undefined,{maxTokens:8000,retries:3});
  assert.equal(requests[0].max_tokens,30);assert.equal(requests.length,1);
  console.log('LLM request option forwarding, repair timeout, retry/stream caps, and review-budget precedence OK');
}finally{
  const closed=new Promise(resolve=>server.close(resolve));server.closeAllConnections();await closed;
  if(!path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep))throw new Error('Unsafe test cleanup path');fs.rmSync(root,{recursive:true,force:true});
}
process.exit(0);
