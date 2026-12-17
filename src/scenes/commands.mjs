import { assertVideoSpec, SceneError } from './schema.mjs';
import { registry as defaultRegistry, THEMES, ref } from './registry.mjs';

const shapes={ set_props:['sceneId','values'], set_variant:['sceneId','variant'], set_motion:['sceneId','preset','intensity'], set_narration:['sceneId','utterances'], replace_asset:['sceneId','field','assetId'], insert_scene:['beforeSceneId','scene'], remove_scene:['sceneId'], reorder_scenes:['sceneIds'], set_theme:['themeId','version'], set_settings:['values'], set_locks:['sceneId','fields'] };
const fail=(m,code='INVALID_COMMAND')=> {throw new SceneError(m,code==='FIELD_LOCKED'?409:422,code);};
export function applySceneCommands(spec, commands, registry=defaultRegistry,{source='model'}={}) {
  if(!Array.isArray(commands)||!commands.length||commands.length>16) fail('Cần 1–16 lệnh');
  const next=structuredClone(spec);
  for(const c of commands) {
    const allowed=shapes[c?.type]; if(!allowed || Object.keys(c).some(k=>k!=='type'&&!allowed.includes(k)) || allowed.some(k=>!Object.hasOwn(c,k))) fail('Lệnh không được hỗ trợ hoặc thiếu trường');
    const s=c.sceneId ? next.scenes.find(s=>s.id===c.sceneId) : null;
    if(c.sceneId&&!s) fail('Không tìm thấy cảnh');
    const lock={set_props:'props',set_variant:'variant',set_motion:'motion',set_narration:'narration',replace_asset:'asset',remove_scene:'remove'}[c.type];
    if(lock&&s.locks.includes(lock)) fail('Trường đã khoá: '+lock,'FIELD_LOCKED');
    if(c.type==='set_props'&&Object.keys(c.values||{}).some(k=>s.locks.includes('props.'+k)||(s.locks.includes('asset')&&registry.component(s.component).props[k]?.startsWith('asset'))))fail('Trường nội dung đã khoá','FIELD_LOCKED');
    if(c.type==='replace_asset'&&s.locks.includes('props.'+c.field))fail('Ảnh đã khoá','FIELD_LOCKED');
    if(c.type==='remove_scene'&&s.locks.length)fail('Mở khoá cảnh trước khi xoá','FIELD_LOCKED');
    if(c.type==='insert_scene'&&source!=='user'&&c.scene?.locks?.length)fail('Model không được thêm khoá');
    switch(c.type) {
      case 'set_props': if(!c.values||typeof c.values!=='object'||Array.isArray(c.values)||Object.keys(c.values).some(k=>['__proto__','constructor','prototype'].includes(k))) fail('Props không hợp lệ'); for(const [k,value] of Object.entries(c.values)){if(value===null&&registry.component(s.component).props[k]?.endsWith('?'))delete s.props[k];else s.props[k]=value;} break;
      case 'set_variant': s.variant=c.variant; break;
      case 'set_motion': s.motion={preset:c.preset,intensity:c.intensity}; break;
      case 'set_narration': s.narration=c.utterances; break;
      case 'replace_asset': if(!registry.component(s.component).props[c.field]?.startsWith('asset')) fail('Không phải trường asset'); if(s.locks.includes('props')) fail('Props đã khoá','FIELD_LOCKED'); s.props[c.field]=c.assetId; break;
      case 'insert_scene': {const i=c.beforeSceneId===null?next.scenes.length:next.scenes.findIndex(s=>s.id===c.beforeSceneId); if(i<0) fail('Không tìm thấy cảnh chèn trước'); next.scenes.splice(i,0,c.scene); break;}
      case 'remove_scene': next.scenes=next.scenes.filter(s=>s.id!==c.sceneId); break;
      case 'reorder_scenes': if(next.scenes.some(s=>s.locks.includes('order'))) fail('Thứ tự đã khoá','FIELD_LOCKED'); if(!Array.isArray(c.sceneIds)||c.sceneIds.length!==next.scenes.length||new Set(c.sceneIds).size!==next.scenes.length||c.sceneIds.some(id=>!next.scenes.some(s=>s.id===id))) fail('Cần hoán vị đầy đủ'); next.scenes=c.sceneIds.map(id=>next.scenes.find(s=>s.id===id)); break;
      case 'set_theme': {const t=registry.snapshot?.themes.find(t=>t.id===c.themeId&&t.version===c.version)||THEMES[c.themeId]; if(!t||t.version!==c.version) fail('Theme không tồn tại'); next.theme=ref(t); break;}
      case 'set_settings': if(!c.values||typeof c.values!=='object'||Array.isArray(c.values)||Object.keys(c.values).some(k=>!['format','targetSeconds','language','captions','voice'].includes(k))) fail('Settings không hợp lệ'); Object.assign(next.settings,c.values); break;
      case 'set_locks': if(source!=='user') fail('Chỉ người dùng được đổi khoá'); s.locks=c.fields; break;
    }
  }
  next.revision=spec.revision+1;
  return assertVideoSpec(next,registry);
}
export function validateSceneCommands(commands,spec,registry,options) { try { applySceneCommands(spec,commands,registry,options); return {ok:true,errors:[]}; } catch(e) {return {ok:false,errors:e.details||[{path:'commands',code:e.code,message:e.message}]};} }
