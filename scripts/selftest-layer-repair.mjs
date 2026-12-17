import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Agent, looksLikeCode } from '../src/agent.mjs';
import { applyPatches, hasPatchBlock } from '../src/patch.mjs';
import { REPAIR_LIMITS } from '../src/repair-context.mjs';
import { chooseRepresentation } from '../src/representation.mjs';
import { staticCheck } from '../src/validate.mjs';
import { loadConfig, ROOT } from '../src/config.mjs';

const body = "function s1(t){bg('#111111');} const SCENES=[{dur:1,draw:s1}]; function score(K){}";
const patch = JSON.stringify({patches:[{find:"'#111111'",replace:"'#222222'"}]});
const inline = '`' + patch + '`';
assert.equal(hasPatchBlock(inline), true);
assert.equal(applyPatches(body, inline), body.replace('#111111','#222222'));
assert.equal(looksLikeCode(inline), false);
assert.equal(looksLikeCode('/* const SCENES=[] */ `' + patch + '`'), false);
assert.ok(staticCheck('const PROJECT={audioPlan:{}}; /* SCENES */ `' + patch + '`; /*' + 'test '.repeat(50) + '*/').includes('Thiếu mảng SCENES'));
console.log('✔ Inline JSON patch is applied as data; strings/comments cannot masquerade as scene code');

const describedHeader = "const PROJECT={title:'Probe',audioPlan:{},renderPlans:[{animation:'GSAP; requestAnimationFrame cho packet'}]};\n";
const prose = "// requestAnimationFrame is forbidden\nconst note=`setTimeout; ${'plain text'}`; const pattern=/requestAnimationFrame/;\n";
assert.deepEqual(staticCheck(describedHeader + prose + body), []);
for (const unsafe of [
  'requestAnimationFrame(()=>{});', 'setTimeout(()=>{},1);', 'setInterval(()=>{},1);',
  'const a=`text ${requestAnimationFrame(()=>{})}`;',
  'const a=`outer ${`inner ${setTimeout(()=>{},1)}`}`;',
  "globalThis['requestAnimationFrame'](()=>{});",
  "const {'requestAnimationFrame': raf}=globalThis;",
  "const pattern=/'/; requestAnimationFrame(()=>{});",
]) assert.ok(staticCheck(describedHeader + body + unsafe).some(e => /timer\/requestAnimationFrame/.test(e)), unsafe);
assert.ok(staticCheck(describedHeader + body + 'const a=`${Math.random()}`;').some(e => /Math.random/.test(e)));
assert.ok(staticCheck(describedHeader + body + 'const a=`${fetch("https://example.com")}`;').some(e => /truy cập mạng/.test(e)));
console.log('✔ Descriptive metadata/comments/regex are data; real timers, computed API names and nested template expressions remain blocked');

const fake = Object.create(Agent.prototype);
fake.dir = () => path.join(ROOT,'.cache/layer-repair-no-header');
fake.log = () => {};
async function ask(text, opts = {}, source = body) {
  let calls = 0;
  fake._llm = async () => {calls++; return {text};};
  const result = await fake._askRepair('probe',[],source,'repair',2,opts);
  return {result,calls};
}
assert.equal((await ask(inline)).result.patched, body.replace('#111111','#222222'));
for (const text of [
  JSON.stringify({patches:[{find:'const SCENES=[{dur:1,draw:s1}];',replace:''}]}),
  JSON.stringify({patches:[{find:"bg('#111111');",replace:'bg(;'}]}),
  '```js\nfunction helper(){return 1;}\n```',
  '`{"patches":[{"find":"missing","replace":"x"}]}`',
]) {
  const {result,calls} = await ask(text);
  assert.equal(result.patched,null); assert.equal(result.text,null); assert.equal(result.usage,null); assert.equal(calls,2);
}
const full = '```js\n' + body.replace('#111111','#333333') + '\n```';
assert.equal((await ask(full)).result.text, full);
assert.equal((await ask(full,{patchOnly:true})).result.patched,null);
assert.equal(fake._cleanFor('probe',full), body.replace('#111111','#333333'));
console.log('✔ Repair retries invalid patches without accepting broken syntax, lost SCENES or forbidden full rewrites');

const cfg=loadConfig({projectsDir:path.join(ROOT,'.cache/layer-repair-projects')});
const agent=new Agent(cfg), dir=path.join(cfg.projectsDir,'probe');
fs.mkdirSync(dir,{recursive:true});
const header='const PROJECT={audioPlan:{},dur:1}; const SS=[0],VO=[];';
fs.writeFileSync(path.join(dir,'header.js'),header);
fs.writeFileSync(path.join(dir,'body.js'),body);
fs.writeFileSync(path.join(dir,'project.js'),header+'\n'+body);
fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify({id:'probe',versions:1}));
const before=['body.js','project.js','meta.json'].map(f=>fs.readFileSync(path.join(dir,f),'utf8'));
assert.throws(()=>agent._writeProject('probe',inline,'bad reply'),/SCENES|code/i);
assert.deepEqual(['body.js','project.js','meta.json'].map(f=>fs.readFileSync(path.join(dir,f),'utf8')),before);
assert.equal(fs.existsSync(path.join(dir,'history')),false);
console.log('✔ Rejected model output cannot overwrite project, body, metadata or history');

const d3Dir=path.join(cfg.projectsDir,'d3-runtime-probe');fs.mkdirSync(d3Dir,{recursive:true});
const d3Header="const PROJECT={title:'D3 runtime',font:'Geist',dur:1,fps:30,captions:false,motion:{version:3}};const SS=[0],VO=[];";
const d3Body="function s1(t){bg('#152030');const x=d3.scaleLinear().domain([0,1]).range([W*.1,W*.9]);ctx.fillStyle='#ffffff';ctx.fillRect(x(t),H*.3,W*.08,H*.1);}const SCENES=[{dur:1,engines:['canvas2d'],draw:s1}];function score(K){}";
fs.writeFileSync(path.join(d3Dir,'header.js'),d3Header);fs.writeFileSync(path.join(d3Dir,'body.js'),d3Body);
fs.writeFileSync(path.join(d3Dir,'project.js'),d3Header+d3Body);fs.writeFileSync(path.join(d3Dir,'meta.json'),JSON.stringify({id:'d3-runtime-probe',versions:1}));
const d3Report=await agent.stageValidate('d3-runtime-probe',{repairs:0});
assert.ok(!d3Report.errors.some(e=>/ReferenceError: d3 is not defined/.test(e)),JSON.stringify(d3Report.errors));
console.log('✔ Legacy D3 scale helper is available to offline scene validation');

const asset={id:'repo',kind:'image',file:'media/repo.png',tags:['github'],description:'GitHub repo'};
assert.equal(chooseRepresentation({engines:['html','svg','canvas2d']},{text:'GitHub repo UI',assets:[asset]}).kind,'html');
assert.equal(chooseRepresentation({engines:['html','svg'],representation:{kind:'image',assetId:'repo'}},{text:'GitHub repo',assets:[asset]}).kind,'image');
console.log('✔ A matching screenshot does not silently replace an explicitly planned HTML scene');

const engineDir=path.join(cfg.projectsDir,'engine-probe');fs.mkdirSync(engineDir,{recursive:true});
const canvasBody="function s1(t){bg('#152030');ctx.fillStyle='#ffffff';ctx.fillRect(W*.1,H*.2,W*.8,H*.5);}"+
  " const SCENES=[{dur:1,draw:s1}]; function score(K){}";
const fixedBody="function setup(V){V.html('browser',{html:'<main>Browser UI</main>',css:'main{background:#fff;color:#152030;font-size:28px;padding:12px}',width:280,height:90});"+
  "V.svg('cursor','<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"20\" height=\"20\"><path d=\"M2 2V17L7 12L13 12Z\" fill=\"#ff6030\"/></svg>');}"+
  "function s1(t){bg('#152030');V.drawHTML('browser',{x:W*.1,y:H*.2,w:W*.8,h:H*.5});V.drawSVG('cursor',{x:W*.6,y:H*.5,w:30,h:30});}"+
  " const SCENES=[{dur:1,draw:s1}]; function score(K){}";
const engineHeader="const PROJECT={title:'Engine repair',font:'Geist',dur:1,fps:30,captions:false,motion:{version:3},renderPlans:[{engines:['html','svg']}]};const SS=[0],VO=[];";
fs.writeFileSync(path.join(engineDir,'header.js'),engineHeader);
fs.writeFileSync(path.join(engineDir,'body.js'),canvasBody);
fs.writeFileSync(path.join(engineDir,'project.js'),engineHeader+canvasBody);
fs.writeFileSync(path.join(engineDir,'meta.json'),JSON.stringify({id:'engine-probe',versions:1}));
fs.writeFileSync(path.join(engineDir,'storyboard.json'),JSON.stringify({scenes:[{render_plan:{engines:['html','svg']}}]}));
const beforeReport=await agent.stageValidate('engine-probe',{repairs:0});
assert.equal(beforeReport.ok,false);assert.equal(beforeReport.studio.errors.length,2);
let repairCalls=0;
agent._llm=async(id,label,messages,onTok,kind,options)=>{
  repairCalls++;
  assert.equal(options.maxTokens,REPAIR_LIMITS.maxTokens);assert.equal(options.maxStreamBytes,REPAIR_LIMITS.maxStreamBytes);assert.equal(options.retries,0);
  const context=messages.map(m=>m.content).join('\n');
  assert.ok(context.includes('V.drawHTML')&&context.includes('V.drawSVG'));
  assert.ok(context.includes('render_plan')&&context.includes('PROJECT.renderPlans'));
  return {text:'`'+JSON.stringify({patches:[{find:canvasBody,replace:fixedBody}]})+'`'};
};
const afterReport=await agent.stageValidate('engine-probe',{repairs:1});
assert.equal(afterReport.ok,true,JSON.stringify(afterReport.errors));assert.equal(repairCalls,1);
assert.equal(agent.meta('engine-probe').repairAudit.callsUsed,1);
assert.equal(agent.meta('engine-probe').repairAudit.attempts[0].outcome,'accepted');
assert.ok(afterReport.studio.scenes[0].actual.includes('html'));
assert.ok(afterReport.studio.scenes[0].actual.includes('svg'));
assert.equal(fs.readFileSync(path.join(engineDir,'header.js'),'utf8'),engineHeader);
console.log('✔ Real Chromium repair: two missing layers become visible HTML/SVG in one inline patch, preserving managed plans');

const railDir=path.join(cfg.projectsDir,'rail-probe');fs.mkdirSync(railDir,{recursive:true});
const railHeader="const PROJECT={title:'Rail',font:'Geist',dur:1,fps:30,captions:false,motion:{version:3}};const SS=[0],VO=[];";
fs.writeFileSync(path.join(railDir,'header.js'),railHeader);
fs.writeFileSync(path.join(railDir,'body.js'),body+' requestAnimationFrame(()=>{});');
fs.writeFileSync(path.join(railDir,'project.js'),railHeader+body+' requestAnimationFrame(()=>{});');
fs.writeFileSync(path.join(railDir,'meta.json'),JSON.stringify({id:'rail-probe',versions:1}));
let staleCalls=0;
agent._llm=async()=>{
  const current=agent.currentBody('rail-probe');
  return {text:JSON.stringify({patches:[{find:current,replace:current+`\n// unrelated edit ${++staleCalls}`} ]})};
};
assert.equal((await agent.stageValidate('rail-probe',{repairs:3})).ok,false);
assert.equal(staleCalls,1,'A changed body without any resolved diagnostics must stop repair before another paid call');
assert.equal(agent.meta('rail-probe').repairRail.reason,'loi-khong-tien-bo');
assert.equal(agent.currentBody('rail-probe'),body+' requestAnimationFrame(()=>{});','a candidate that does not reduce validator errors must roll back');
assert.equal(agent.meta('rail-probe').repairAudit.callsUsed,1);
assert.equal(agent.meta('rail-probe').repairAudit.attempts[0].outcome,'rolled_back');
await agent.stageValidate('rail-probe',{repairs:3});
assert.equal(staleCalls,1,'Checking the identical stopped body again must not spend more model tokens');
agent._writeProject('rail-probe',body+' // actual timer removed','fix root cause');
assert.equal((await agent.stageValidate('rail-probe',{repairs:0})).ok,true);
console.log('✔ Stagnant errors stop after one non-progressing repair and stay stopped for unchanged code; a real fix can pass');

const aliasPad=' /* '+'scene '.repeat(20)+'*/';
const badAliasCode="const PROJECT={audioPlan:{}}; function s1(t){bg('#152030');c.fillStyle='#fff';c.fillRect(0,0,10,10);} const SCENES=[{dur:1,draw:s1}];"+aliasPad;
const goodAliasCode="const PROJECT={audioPlan:{}}; function s1(t){const c=ctx;bg('#152030');c.fillStyle='#fff';c.fillRect(0,0,10,10);} const SCENES=[{dur:1,draw:s1}];"+aliasPad;
const goodStringAliasCode="const PROJECT={audioPlan:{}}; function s1(t){const c='#ffffff';bg('#152030');ctx.fillStyle=c.toLowerCase();ctx.fillRect(0,0,10,10);} const SCENES=[{dur:1,draw:s1}];"+aliasPad;
const badUnitStringCode="const PROJECT={audioPlan:{}}; function s1(t){bg('#152030');R.U(2);ctx.fillRect(0,0,10,10);} const SCENES=[{dur:1,draw:s1}];"+aliasPad;
assert.ok(staticCheck(badAliasCode).some(e=>/dùng biến `c` chưa khai báo/.test(e)),'undeclared c.fillStyle/c.fillRect must be flagged');
assert.deepEqual(staticCheck(goodAliasCode),[]);
assert.deepEqual(staticCheck(goodStringAliasCode),[]);
assert.ok(staticCheck(badUnitStringCode).some(e=>/R\.U\(\.\.\.\)/.test(e)),'R.U(2) must still be flagged when code has string literals');
console.log('✔ Undeclared c.<prop> is flagged statically while declared c bindings pass cleanly');
