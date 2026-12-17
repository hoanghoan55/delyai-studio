import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { catalog } from './registry.mjs';
import { SceneError } from './schema.mjs';

export async function handleSceneCli({cmd,rest,f,agent}) {
  if(cmd==='scene-catalog'){console.log(JSON.stringify(catalog(),null,2));return true;}
  const id=rest[0],create=cmd==='make'&&agent.videos.mode!=='legacy',isScene=!create&&typeof id==='string'&&/^[a-zA-Z0-9][\w-]*$/.test(id)&&fs.existsSync(agent.metaPath(id))&&agent.videos.engine(id)==='scenes-v1';
  if(!create&&!isScene)return false;
  if(!create&&!['scene-save','scene-plan','scene-apply','build','rebuild','resume','render','scene-undo','chat','edit','check','audio'].includes(cmd))return false;
  // The public CLI owns the store lease before reaching any mutation or ingest path.
  try {
    if(create){const created=agent.videos.create(rest.join(' '),{duration:+f.duration||30,format:f.format||'youtube',language:f.lang||'vi',title:f.title});console.log(JSON.stringify({id:created,status:'draft',next:'Mở Studio để sửa cảnh hoặc dùng scene-plan <id> "yêu cầu" --revision 1.'},null,2));return true;}
    const expectedRevision=Number(f.revision);if(!Number.isInteger(expectedRevision)||expectedRevision<1)throw new SceneError('Cần --revision <bản lưu hiện tại>. Xem bằng API GET /api/projects/<id>.');
    let result;
    switch(cmd){
      case 'scene-plan':case 'chat':case 'edit':{const idempotencyKey=f.key||randomUUID();console.log('Idempotency key: '+idempotencyKey);result=await agent.videos.plan(id,{expectedRevision,idempotencyKey,instruction:rest.slice(1).join(' '),sceneId:f.scene||null});break;}
      case 'scene-save':{const commands=JSON.parse(fs.readFileSync(rest[1],'utf8'));result=await agent.videos.commands(id,{expectedRevision,commands});break;}
      case 'scene-apply':result=await agent.videos.applyProposal(id,{expectedRevision,proposalId:f.proposal});break;
      case 'scene-undo':result=await agent.videos.undo(id,{expectedRevision,revision:Number(f.to)});break;
      case 'build':case 'resume':case 'rebuild':{const idempotencyKey=f.key||randomUUID();console.log('Idempotency key: '+idempotencyKey);result=await agent.videos.build(id,{expectedRevision,idempotencyKey,consentTts:f['consent-tts']===true});break;}
      case 'render':result=await agent.videos.render(id,{expectedRevision,buildId:f.build,quality:f.quality||'draft'});break;
      case 'check':result=await agent.videos.build(id,{expectedRevision,consentTts:false});break;
      case 'audio':throw new SceneError('Giọng đọc được quản lý trong bản dựng cảnh. Dùng build để đồng bộ âm thanh.');
    }
    console.log(JSON.stringify(result,null,2));return true;
  } finally { /* lease released by the public CLI on process exit */ }
}
