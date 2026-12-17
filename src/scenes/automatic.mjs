import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { paidRequest, proposeCommands, replayPaidRequest } from './planner.mjs';
import { applySceneCommands } from './commands.mjs';
import { pinnedRegistry } from './registry.mjs';
import { SceneError } from './schema.mjs';
import { atomicJson } from './store.mjs';
import { voiceConfig } from './build.mjs';
import { listVoices } from '../tts.mjs';

export const AUTOMATIC_INSTRUCTION = 'Tạo video hoàn chỉnh từ brief đã cung cấp. Tự chọn các loại cảnh, bố cục, nhịp kể, phong cách và chuyển động phù hợp trong catalog. Thay nội dung placeholder của bản nháp bằng nội dung cụ thể. Ưu tiên 3–5 cảnh với mở đầu, diễn giải và kết thúc; đủ thông tin cho video ngắn thì dùng 2 cảnh. Viết lời đọc tự nhiên theo ngôn ngữ và thời lượng mục tiêu, khoảng 3–4 đơn vị tách bằng khoảng trắng mỗi giây với tiếng Việt, 1.5–2 với tiếng Anh; dành chỗ cho nhịp nghỉ. Nếu settings.voice=null thì không thêm narration. Giữ nguyên voice, format, language và targetSeconds đã cấu hình. Không cần người dùng chọn loại cảnh hay duyệt đề xuất. Không bịa nguồn/số liệu, không yêu cầu ảnh chưa có: dùng chữ, các bước hoặc so sánh khi thiếu tư liệu. Không dùng thống kê nếu chưa có source được kiểm chứng. Không gọi lại pipeline sinh code.';

export async function resolveAutomaticVoice(service,id,request,spec,{listVoicesFn=listVoices}={}) {
  if(request.narration===false)return null;
  if(spec.settings.voice)return spec.settings.voice;
  const cfg=service.cfg,chosen=service.agent.meta(id).tts;
  const provider=chosen?.provider||cfg.ttsProvider||'default';
  const profile=provider==='default'?cfg.tts:cfg.ttsProviders?.[provider];
  let voice=chosen?.voiceId||profile?.voiceId;
  if(!voice){
    const name=chosen?.voiceName||profile?.voiceName;
    if(!name)throw new SceneError('Chưa có tên hoặc mã giọng mặc định trong cấu hình TTS.',422,'VOICE_REQUIRED');
    const selected={...spec,settings:{...spec.settings,voice:{provider,voiceId:'',speed:chosen?.speed||1}}};
    // Read-only discovery: never create a voice or silently select the first voice.
    const rawVoices=await listVoicesFn(voiceConfig(cfg,selected));
    const voices=Array.isArray(rawVoices)?rawVoices:[];
    const normalized=s=>String(s||'').normalize('NFC').trim();
    voice=voices.find(v=>normalized(v.voice_id||v.id)===normalized(name)||normalized(v.name)===normalized(name))?.voice_id
      || voices.find(v=>normalized(v.voice_id||v.id)===normalized(name)||normalized(v.name)===normalized(name))?.id;
    if(!voice)throw new SceneError('Không tìm thấy giọng “'+name+'” trong dịch vụ TTS đã cấu hình.',422,'VOICE_NOT_FOUND');
  }
  return {provider,voiceId:voice,speed:chosen?.speed||1};
}

// Called under the same per-video lock used by manual editing, build and export.
// One click authorizes this bounded chain; viewing/reloading never starts it.
export async function automaticVideo(service,id,request,deps={}) {
  const {agent,store,cfg}=service;
  if(!['draft','smooth','studio'].includes(request.quality||'draft'))throw new SceneError('Chất lượng không hợp lệ');
  return paidRequest(agent,id,'automatic',request,async()=>{
    let spec=service.current(id,request.expectedRevision),previous=agent.meta(id).automatic;
    const now=()=>new Date().toISOString();
    let progress={state:'running',phase:'planning',runId:request.idempotencyKey,baseRevision:spec.revision,startedAt:now()};
    const step=(phase,extra={})=>{
      progress={...progress,...extra,phase,updatedAt:now()};
      agent.saveMeta(id,{automatic:progress,sceneError:null,status:'auto_'+phase});
      agent._emit({id,type:'stage',stage:'automatic',status:'progress',phase,message:({planning:'AI đang lên nội dung và chọn cảnh',building:'Đang tạo giọng đọc và dựng cảnh',rendering:'Đang xuất video',complete:'Video đã sẵn sàng'})[phase]});
    };
    try {
      if(request.consentTts!==true&&request.narration!==false)throw new SceneError('Bấm tạo video đồng nghĩa cho phép AI và giọng đọc; yêu cầu cần consentTts=true.',409,'TTS_CONSENT_REQUIRED');
      if(request.resume===true){
        if(previous?.plannedRevision!==spec.revision)throw new SceneError('Nội dung đã thay đổi hoặc chưa lập cảnh xong; cần yêu cầu AI tạo mới.',409,'AUTOMATIC_RESUME_UNAVAILABLE');
        progress.plannedRevision=spec.revision;
      }else{
        const voice=await resolveAutomaticVoice(service,id,request,spec,deps.voice);
        const seed={...spec,settings:{...spec.settings,voice}};
        if(voice)voiceConfig(cfg,seed);
        step('planning');store.checkCancelled(id);
        const proposal=await proposeCommands(agent,seed,{instruction:AUTOMATIC_INSTRUCTION},{...deps.planner,checkCancelled:()=>store.checkCancelled(id)});
        if(proposal.status!=='proposal'){
          progress={...progress,state:'blocked',phase:'planning',budget:proposal.budget,updatedAt:now()};
          agent.saveMeta(id,{automatic:progress,status:'needs_budget_choice',sceneError:{code:'PLANNER_BUDGET_LIMIT',message:'Ngân sách chưa đủ để AI lập video. Nội dung hiện tại được giữ nguyên.'}});
          return proposal;
        }
        const candidate=applySceneCommands(seed,proposal.commands,pinnedRegistry(cfg.projectsDir,spec.runtime),{source:'model'});
        if(JSON.stringify(candidate.settings)!==JSON.stringify(seed.settings))throw new SceneError('AI đã thay thiết lập đầu vào; đã dừng trước TTS để tránh chi phí ngoài dự kiến.',422,'AUTOMATIC_SETTINGS_CHANGED');
        if(voice&&!candidate.scenes.some(s=>s.narration.length))throw new SceneError('AI chưa viết lời đọc. Đã giữ bản nháp và chưa gọi TTS.',422,'AUTOMATIC_NARRATION_REQUIRED');
        store.checkCancelled(id);
        atomicJson(path.join(store.dir(id),'automatic-proposal.json'),proposal);
        spec=store.publish(candidate,spec.revision);service.changed(id,spec);
        progress.plannedRevision=spec.revision;
      }
      step('building');store.checkCancelled(id);
      const build=await service._buildCurrent(id,{expectedRevision:spec.revision,consentTts:request.consentTts===true},deps.build);
      step('rendering',{buildId:build.buildId});store.checkCancelled(id);
      const output=await service._renderCurrent(id,{expectedRevision:spec.revision,buildId:build.buildId,quality:request.quality||'draft'},deps.render);
      if(output.qa?.errors?.length)throw new SceneError('Video đã xuất nhưng QA cần xử lý; chưa đánh dấu hoàn tất.',422,'AUTOMATIC_QA_FAILED',output.qa);
      step('complete',{state:'complete',exportId:output.exportId});
      agent.saveMeta(id,{status:'rendered'});
      return {status:'complete',revision:spec.revision,buildId:build.buildId,output};
    }catch(e){
      progress={...progress,state:e.code==='JOB_CANCELLED'?'cancelled':'failed',error:{code:e.code||null,message:e.message},updatedAt:now()};
      agent.saveMeta(id,{automatic:progress,status:progress.state==='cancelled'?'draft':'needs_attention',sceneError:{code:e.code||null,message:e.message,details:e.details||null}});
      throw e;
    }
  });
}

export function startAutomaticJob({agent,job},id,body={}) {
  agent.videos.requireScenes(id);
  const request={expectedRevision:body.expectedRevision??agent.videos.store.read(id).revision,idempotencyKey:body.idempotencyKey||randomUUID(),consentTts:body.consentTts===true,narration:body.narration!==false,resume:body.resume===true,quality:body.quality||'draft'};
  if(!['draft','smooth','studio'].includes(request.quality))throw new SceneError('Chất lượng không hợp lệ');
  const replay=replayPaidRequest(agent,id,'automatic',request);if(replay.found)return replay.result;
  // Validate the cheap inputs before queueing, without any provider request.
  agent.videos.current(id,request.expectedRevision);
  if(request.consentTts!==true&&request.narration)throw new SceneError('Cần cho phép tạo giọng đọc khi bấm tạo video.',409,'TTS_CONSENT_REQUIRED');
  job(id,'automatic',async()=>{const result=await agent.videos.automatic(id,request);agent._emit({id,type:'scene-result',action:'automatic',result});});
  return {id,status:'started',action:'automatic'};
}
