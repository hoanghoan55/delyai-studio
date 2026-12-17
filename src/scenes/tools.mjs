import { tool, jsonSchema } from 'ai';

export function sceneTools(service,id) {
  const wrap=(description,properties,required,execute)=>tool({description,inputSchema:jsonSchema({type:'object',properties,required,additionalProperties:false}),execute});
  return {
    get_scene_state:wrap('Đọc nội dung, revision và capability của video.',{},[],async()=>service.snapshot(id)),
    propose_scene_commands:wrap('Đề xuất lệnh dữ liệu. Người dùng phải xem và áp dụng riêng; không mở khoá.',{expectedRevision:{type:'integer'},commands:{type:'array',minItems:1,maxItems:16,items:{type:'object'}}},['expectedRevision','commands'],args=>service.propose(id,args)),
    build_scene_preview:wrap('Dựng cảnh bằng audio đã có. Không tự tạo giọng đọc trả phí.',{expectedRevision:{type:'integer'}},['expectedRevision'],args=>service.build(id,{...args,consentTts:false})),
    render_scene_video:wrap('Xuất build hiện hành đã qua kiểm tra, không tự sửa nội dung.',{expectedRevision:{type:'integer'},buildId:{type:'string'}},['expectedRevision','buildId'],args=>service.render(id,args)),
  };
}
