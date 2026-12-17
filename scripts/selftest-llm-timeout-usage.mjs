import assert from 'node:assert/strict';
import http from 'node:http';
import { chat } from '../src/llm.mjs';
const server=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;const request=JSON.parse(raw);res.writeHead(200,{'content-type':'text/event-stream'});
  if(request.messages?.[0]?.content==='timeout'){setTimeout(()=>{if(!res.destroyed)res.end('data: [DONE]\n\n');},150);return;}
  const base={id:'normal',object:'chat.completion.chunk',created:0,model:'mock'},packet=v=>`data: ${JSON.stringify({...base,...v})}\n\n`;
  res.end(packet({choices:[{index:0,delta:{content:'ok'},finish_reason:null}]})+packet({choices:[{index:0,delta:{},finish_reason:'stop'}]})+packet({choices:[],usage:{prompt_tokens:7,completion_tokens:2,total_tokens:9}})+'data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const cfg={router:{url:`http://127.0.0.1:${server.address().port}`,key:'mock',model:'mock',maxTokens:100,temperature:.2,idleTimeoutMs:1000,callTimeoutMs:1000}};
try{
  await assert.rejects(chat(cfg,{messages:[{role:'user',content:'timeout'}],model:'mock',retries:0,callTimeoutMs:25}),e=>e.code==='LLM_CALL_TIMEOUT');
  cfg.router.callTimeoutMs=0;
  const normal=await chat(cfg,{messages:[{role:'user',content:'usage'}],model:'mock',retries:0});
  assert.equal(normal.usage.prompt_tokens,7);assert.equal(normal.usage.total_tokens,9);
  console.log('LLM total-call timeout and provider usage propagation OK');
}finally{const closed=new Promise(resolve=>server.close(resolve));server.closeAllConnections();await closed;}
process.exit(0);
