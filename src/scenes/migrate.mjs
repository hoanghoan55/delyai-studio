import { scene } from './registry.mjs';

/** Read only structured template data. Arbitrary JavaScript is never executed or inferred. */
export function inspectLegacyConversion(meta,storyboard) {
  const map={hook:'title',problem:'problem-solution',proof:'statistic',use:'steps',compare:'comparison',close:'closing'};
  if(!storyboard?.scenes?.length||storyboard.scenes.some(s=>!s.templateProps||!map[s.templateType]))return {supported:false,mappings:[],losses:[],missingFields:['Không có dữ liệu template có cấu trúc.'],scenes:[]};
  const losses=['Hiệu ứng và nhạc tùy chỉnh của code cũ không được chuyển. Giọng đọc cần được chọn lại.'],missingFields=[],mappings=[],scenes=[];
  for(const [i,s] of storyboard.scenes.entries()) {
    const p=s.templateProps;let type=map[s.templateType],props={headline:p.headline||s.name};
    const fallback=reason=>{type='title';props={headline:p.headline||s.name,...(p.subhead||s.visual?{subhead:p.subhead||s.visual}:{})};missingFields.push(`Cảnh ${i+1}: ${reason}`);};
    if(type==='title'&&(p.subhead||s.visual))props.subhead=p.subhead||s.visual;
    if(type==='problem-solution'){if(!p.solution)fallback('thiếu giải pháp; giữ nội dung gốc dưới dạng tiêu đề.');else Object.assign(props,{problem:p.subhead||s.visual,solution:p.solution});}
    if(type==='statistic')fallback('số liệu chưa có mapping nguồn đã kiểm chứng; cần nhập lại cảnh số liệu và nguồn.');
    if(type==='steps'){if(!Array.isArray(p.steps)||p.steps.length<2||p.steps.length>4)fallback('cần 2–4 bước; giữ cảnh tiêu đề để biên tập.');else props.items=p.steps;}
    if(type==='comparison'){
      if(!p.leftPoints?.length||!p.rightPoints?.length||p.leftPoints.length!==p.rightPoints.length||p.leftPoints.length>4)fallback('chưa đủ cặp tiêu chí so sánh.');
      else Object.assign(props,{leftLabel:p.leftLabel||'A',rightLabel:p.rightLabel||'B',rows:p.leftPoints.map((left,j)=>({label:String(j+1),left,right:p.rightPoints[j]}))});
    }
    if(type==='closing'&&p.cta)props.cta=p.cta;
    const value=scene('scene-'+(i+1),type,props,(meta.duration||30)/storyboard.scenes.length);
    value.narration=(s.lines||[]).map((u,j)=>({id:'u-'+i+'-'+j,text:typeof u==='string'?u:u.text}));
    scenes.push(value);mappings.push({index:i,from:s.templateType,to:type});
  }
  return {supported:true,mappings,losses,missingFields,scenes};
}
