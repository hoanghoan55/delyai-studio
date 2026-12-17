import { SceneError } from './scenes/schema.mjs';

export class LegacyProjectAdapter {
  constructor(agent){this.agent=agent;}
  capabilities(mode){return {engine:'legacy-code',editable:mode==='legacy',plan:false,commands:false,build:mode==='legacy',render:true,convert:true,codeEdit:mode==='legacy'};}
  assertWritable(mode){if(mode!=='legacy')throw new SceneError('Video cũ ở chế độ chỉ đọc. Chuyển thành bản mới để sửa.',409,'LEGACY_READ_ONLY');}
  async render(id,options){try{return await this.agent.render(id,options);}catch(e){if(/ReferenceError|SyntaxError|is not defined|Project phải định nghĩa|Studio runtime missing/.test(e.message)){e.status=422;e.code='LEGACY_RUNTIME_UNSUPPORTED';}throw e;}}
}
