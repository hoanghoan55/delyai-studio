import { parse } from 'acorn';
import { getFormat } from './presets.mjs';

const has = x => x !== undefined && x !== null && x !== '';
const pick = (obj, keys) => Object.fromEntries(keys.filter(key=>has(obj?.[key])).map(key=>[key,obj[key]]));
const sceneFields=['id','name','beat','visual','style','metaphor','number','transition','camera','intensity','sfx','bgm','lines','narration','claims','facts','sources','render_plan','shots','templateType','templateProps','choreography','continuity','treatment','representation','assets'];

function shape(node, depth=0) {
  if(!node)return null;
  if(depth>=2)return {type:node.type==='ObjectExpression'?'object':node.type==='ArrayExpression'?'array':node.type};
  if(node.type==='ObjectExpression'){
    const props=node.properties.filter(p=>p.type==='Property'&&!p.computed), out=Object.fromEntries(props.slice(0,40).map(p=>[p.key.name||p.key.value,shape(p.value,depth+1)]).filter(([k])=>typeof k==='string'));
    if(props.length>40)out.$additionalKeys=props.length-40;return out;
  }
  if(node.type==='ArrayExpression')return {type:'array',length:node.elements.length};
  if(node.type==='Literal')return {type:typeof node.value};
  if(['ArrowFunctionExpression','FunctionExpression','FunctionDeclaration'].includes(node.type))return {type:'function'};
  return {type:node.type};
}

export function buildHeaderContract({header=''}={}){
  try{
    const ast=parse(header,{ecmaVersion:'latest',sourceType:'script'}),bindings=[];
    for(const node of ast.body){
      if(node.type==='VariableDeclaration')for(const d of node.declarations){if(d.id.type!=='Identifier')return {available:false,reason:'unsupported_binding_pattern'};bindings.push({name:d.id.name,shape:shape(d.init)});}
      else if(node.type==='FunctionDeclaration')bindings.push({name:node.id?.name,shape:{type:'function'}});
      else return {available:false,reason:'unsupported_header_statement'};
    }
    return bindings.length?{available:true,bindings}:{available:false,reason:'empty_header'};
  }catch{return {available:false,reason:'header_parse_failed'};}
}
export function assertHeaderContractCoverage({contract,context}={}){
  if(!contract?.available||!Array.isArray(contract.bindings)||!context)throw new Error('header_contract_unavailable');
  const names=new Set(contract.bindings.map(b=>b.name));for(const n of ['PROJECT','SS','VO'])if(!names.has(n))throw new Error(`header_contract_missing:${n}`);return true;
}

export function buildVideoContext({sb={},tl={},format='youtube',sceneIndexes=[]}={}){
  const fmt=getFormat(format),all=sb.scenes||[],timeline=tl.scenes||[],indexes=[...new Set(sceneIndexes)].filter(i=>Number.isInteger(i)&&i>=0&&i<all.length);
  const global={title:sb.title||'',language:sb.language||'',format:{id:format,label:fmt.label,width:fmt.w,height:fmt.h,aspect:fmt.aspect,safe:fmt.safe,ui:fmt.ui},
    font:sb.font||'',palette:sb.palette||{},creative:sb.creative||{},visual:sb.visual||'',sharedDesign:sb.sharedDesign||{},
    thesis:sb.thesis||sb.narrative?.thesis||'',arc:sb.arc||sb.narrative?.arc||'',motif:sb.motif||'',productionKit:sb.productionKit||null,helperSignatures:sb.helperSignatures||[]};
  const scenes=indexes.map(index=>({index,...pick(all[index],sceneFields),start:timeline[index]?.start??null,dur:timeline[index]?.dur??null}));
  const events=(tl.events||[]).filter(e=>indexes.includes(e.scene)).map(e=>pick(e,['id','scene','t','time','globalTime','localTime','utteranceId','shotId','action','type','params','groupId']));
  const shots=(tl.shots||[]).filter(s=>indexes.includes(s.scene)).map(s=>pick(s,['id','scene','start','dur','visual','intent','representation','asset','assetId','treatment']));
  const audioBindings=(tl.audioBindings||tl.audioPlan?.bindings||tl.events||[]).filter(x=>x.scene==null||indexes.includes(x.scene)).map(x=>pick(x,['id','groupId','eventId','scene','start','t','localTime','globalTime','utteranceId','shotId','action']));
  return {version:1,global,format:global.format,sceneDurations:timeline.map(s=>s.dur),scenes,scenePlans:scenes.map(s=>({intensity:s.intensity??null})),events,shots,audioBindings};
}
export function assertContextCoverage({sb={},tl={},format='youtube',sceneIndexes=[],context}={}){
  if(!context||context.version!==1||context.global?.title!==(sb.title||'')||context.format?.id!==format)throw new Error('context_global_coverage_failed');
  if(JSON.stringify(context.sceneDurations)!==JSON.stringify((tl.scenes||[]).map(s=>s.dur)))throw new Error('context_duration_coverage_failed');
  for(const i of sceneIndexes){const p=context.scenes?.find(s=>s.index===i),s=sb.scenes?.[i];if(!p||!s||p.visual!==s.visual||JSON.stringify(p.lines)!==JSON.stringify(s.lines)||JSON.stringify(p.sources)!==JSON.stringify(s.sources)||JSON.stringify(p.render_plan)!==JSON.stringify(s.render_plan))throw new Error(`context_scene_coverage_failed:${i}`);}
  return true;
}
