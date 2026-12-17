import { json, readBody } from '../http.mjs';
import { catalog } from './registry.mjs';
import { SceneError } from './schema.mjs';
import { replayPaidRequest } from './planner.mjs';
import { startAutomaticJob } from './automatic.mjs';

export async function sceneRoutes({agent,running,job,collections},req,res,seg) {
  const service=agent.videos;
  if(seg[0]==='scenes'&&seg[1]==='catalog'&&req.method==='GET'){const id=new URL(req.url,'http://localhost').searchParams.get('videoId');json(res,200,id?service.catalog(id):catalog());return true;}
  if(seg[0]==='chat'&&req.method==='POST') {
    const b=await readBody(req,262144);
    if(!b.id&&service.mode!=='legacy') {const id=b.collectionId?collections.createVideo(b.collectionId,{brief:b.message,duration:b.duration||30,language:b.language||'vi',format:b.format||'youtube',templateRef:b.templateRef,templateInputs:b.templateInputs}):service.create(b.message,{duration:b.duration||30,language:b.language||'vi',format:b.format||'youtube'});json(res,201,b.autoGenerate===true?startAutomaticJob({agent,job},id,b):{id,status:'draft'});return true;}
    if(b.id&&service.engine(b.id)==='scenes-v1'){json(res,200,await service.plan(b.id,{...b,instruction:b.message}));return true;}
    if(b.id)service.assertLegacyWrite(b.id);
    req.sceneParsedBody=b;return false;
  }
  if(seg[0]!=='projects')return false;
  if(seg.length===1&&req.method==='POST'&&service.mode!=='legacy'){const b=await readBody(req,262144),id=service.create(b.brief,{duration:b.duration||30,language:b.language||'vi',format:b.format||'youtube',title:b.title});json(res,201,b.autoGenerate===true?startAutomaticJob({agent,job},id,b):{id,status:'draft'});return true;}
  const id=seg[1];if(!id||!['POST','DELETE'].includes(req.method))return false;
  const engine=service.engine(id);
  if(req.method==='DELETE'){if(service.store.busy.has(id))throw new SceneError('Video đang xử lý',409,'VIDEO_BUSY');return false;}
  if(seg[2]==='convert'){if(running.has(id))throw new SceneError('Video đang xử lý',409);const b=await readBody(req,262144);json(res,201,await service.convert(id,b));return true;}
  if(engine==='legacy-code'){if(!['render','cancel'].includes(seg[2]))service.assertLegacyWrite(id);return false;}
  const action=seg[2],b=await readBody(req,action==='assets'?1500000:262144);
  if(action==='cancel'){service.store.cancel(id);json(res,200,{cancelling:true});return true;}
  if(running.has(id)||service.store.busy.has(id))throw new SceneError('Video đang xử lý',409,'VIDEO_BUSY');
  if(action==='dismiss-error'){agent.saveMeta(id,{sceneError:null});json(res,200,{ok:true});return true;}
  if(action==='automatic'){json(res,202,startAutomaticJob({agent,job},id,b));return true;}
  if(action==='assets'){json(res,200,await service.addAsset(id,b));return true;}
  if(action==='sources'){json(res,200,await service.addSource(id,b));return true;}
  if(action==='scene-commands'){json(res,200,await service.commands(id,b));return true;}
  if(action==='undo'){json(res,200,await service.undo(id,b));return true;}
  if(action==='plan'||action==='edit'||action==='chat') {
    if(seg[3]==='preflight'){json(res,200,service.preflightPlan(id,b));return true;}
    json(res,200,await service.plan(id,b));return true;
  }
  if(action==='proposals'&&(seg[3]==='apply'||seg[4]==='apply')){json(res,200,await service.applyProposal(id,{...b,...(seg[4]==='apply'?{proposalId:seg[3]}:{})}));return true;}
  if(['build','render','resume','rebuild'].includes(action)){
    if(action!=='render'&&b.idempotencyKey){const replay=replayPaidRequest(agent,id,'build',b);if(replay.found){json(res,200,replay.result);return true;}}
    service.current(id,b.expectedRevision);
    job(id,action,async()=> {try {const result=action==='render'?await service.render(id,b):await service.build(id,b);agent._emit({id,type:'scene-result',action,result});}catch(e){agent.saveMeta(id,{sceneError:{code:e.code||null,message:e.message,details:e.details||null}});throw e;}});
    json(res,202,{id,status:'started',action});return true;
  }
  throw new SceneError('Thao tác không hỗ trợ cho video cảnh',422,'UNSUPPORTED_SCENE_ACTION');
}
