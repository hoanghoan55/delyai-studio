import { registry as defaultRegistry } from './registry.mjs';

export class SceneError extends Error {
  constructor(message, status = 422, code = 'INVALID_SCENE_SPEC', details = null) { super(message); Object.assign(this, { status, code, details }); }
}
export const safeId = v => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(v);
const plain = v => v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
export function validateVideoSpec(v, registry = defaultRegistry) {
  const errors = [], add = (path, message, code = 'invalid') => errors.push({ path, code, message });
  function keys(obj, allowed, p) { if (!plain(obj)) { add(p, 'Cần object'); return false; } for (const k of Object.keys(obj)) if (!allowed.includes(k) || ['__proto__', 'prototype', 'constructor'].includes(k)) add(p + '.' + k, 'Trường không được hỗ trợ'); return true; }
  const text = (s, p, max = 500) => { if (typeof s !== 'string' || !s.trim() || s.length > max) add(p, `Cần chuỗi 1–${max} ký tự`); };
  const num = (n, lo, hi, p) => { if (!Number.isFinite(n) || n < lo || n > hi) add(p, `Cần số ${lo}–${hi}`); };
  const id = (s, p) => { if (!safeId(s)) add(p, 'ID không hợp lệ'); };
  const pin = (r, p) => { if (keys(r, ['id','version','hash'], p)) { id(r.id,p+'.id'); if (!Number.isInteger(r.version) || r.version < 1) add(p,'Version không hợp lệ'); if (!/^[a-f0-9]{64}$/.test(r.hash || '')) add(p,'Hash không hợp lệ'); } };
  try { if (Buffer.byteLength(JSON.stringify(v)) > 262144) add('$', 'Payload vượt 256 KiB'); } catch { add('$','Không thể serialize'); }
  if (!keys(v, ['schemaVersion','videoId','revision','brief','settings','theme','runtime','recipe','sources','assets','scenes'], '$')) return {ok:false,errors};
  if (v.schemaVersion !== 1) add('schemaVersion','Chỉ hỗ trợ schema 1'); id(v.videoId,'videoId');
  if (!Number.isInteger(v.revision) || v.revision < 1) add('revision','Revision phải là số nguyên dương');
  if (keys(v.brief,['text','audience','goal'],'brief')) { text(v.brief.text,'brief.text',12000); for (const k of ['audience','goal']) if (typeof v.brief[k] !== 'string' || v.brief[k].length > 1000) add('brief.'+k,'Chuỗi tối đa 1000 ký tự'); }
  if (keys(v.settings,['format','targetSeconds','language','captions','voice'],'settings')) {
    if (!['youtube','tiktok','square'].includes(v.settings.format)) add('settings.format','Tỉ lệ không hỗ trợ'); num(v.settings.targetSeconds,10,120,'settings.targetSeconds');
    if (!['vi','en'].includes(v.settings.language)) add('settings.language','Ngôn ngữ không hỗ trợ'); if (typeof v.settings.captions !== 'boolean') add('settings.captions','Cần boolean');
    const voice=v.settings.voice; if (voice !== null && keys(voice,['provider','voiceId','speed'],'settings.voice')) { id(voice.provider,'voice.provider'); text(voice.voiceId,'voice.voiceId',160); if(/[\u0000-\u001f\u007f]/.test(voice.voiceId||'')) add('voice.voiceId','Mã giọng không được chứa ký tự điều khiển'); num(voice.speed,.5,2,'voice.speed'); }
  }
  pin(v.theme,'theme'); if (!registry.theme(v.theme)) add('theme','Không tìm thấy theme đã pin');
  if (keys(v.runtime,['abi','hash'],'runtime')) { if (v.runtime.abi !== 'scene-runtime-v1' || !/^[a-f0-9]{64}$/.test(v.runtime.hash || '')) add('runtime','Runtime không hỗ trợ'); }
  if (v.recipe !== null && keys(v.recipe,['id','version','hash'],'recipe')) pin(v.recipe,'recipe');
  const assets=new Set(), ids=new Set(), utterances=new Set(), sources=new Set(Array.isArray(v.sources)?v.sources.map(s=>s?.id):[]);
  if (!Array.isArray(v.assets) || v.assets.length > 48) add('assets','Tối đa 48 asset'); else for (const [i,a] of v.assets.entries()) {
    const p='assets.'+i; if (!keys(a,['id','file','hash','kind'],p)) continue; id(a.id,p+'.id'); if (assets.has(a.id)) add(p,'Asset ID trùng'); assets.add(a.id);
    if (a.kind !== 'image' || !/^assets\/[a-zA-Z0-9_-]+\.(png|jpe?g|webp)$/.test(a.file || '') || !/^[a-f0-9]{64}$/.test(a.hash || '')) add(p,'Chỉ chấp nhận ảnh cục bộ đã duyệt và có hash');
  }
  if (!Array.isArray(v.sources) || v.sources.length > 32) add('sources','Tối đa 32 nguồn'); else for (const [i,s] of v.sources.entries()) if (keys(s,['id','url','title','excerpt','claims'],'sources.'+i)) { id(s.id,'source.id'); text(s.title,'source.title');if(s.excerpt!==undefined)text(s.excerpt,'source.excerpt',2000);if(s.claims!==undefined){if(!Array.isArray(s.claims)||s.claims.length>48)add('source.claims','Mapping nguồn không hợp lệ');else s.claims.forEach(c=>{if(keys(c,['sceneId','field'],'source.claim')){id(c.sceneId,'claim.sceneId');text(c.field,'claim.field',80);}});} try { if (!['https:','http:'].includes(new URL(s.url).protocol)) throw 0; } catch { add('source.url','URL không hợp lệ'); } }
  if (!Array.isArray(v.scenes) || !v.scenes.length || v.scenes.length > 24) add('scenes','Cần 1–24 cảnh'); else for (const [i,s] of v.scenes.entries()) {
    const p='scenes.'+i; if (!keys(s,['id','component','variant','props','narration','timing','motion','locks'],p)) continue;
    id(s.id,p+'.id'); if (ids.has(s.id)) add(p,'Scene ID trùng'); ids.add(s.id); pin(s.component,p+'.component'); const c=registry.component(s.component);
    if (!c) { add(p+'.component','Component đã pin không tồn tại'); continue; }
    if (!c.variants.includes(s.variant)) add(p+'.variant','Variant không hỗ trợ');
    if (keys(s.props,Object.keys(c.props),p+'.props')) for (const [k,type] of Object.entries(c.props)) {
      const val=s.props[k], at=p+'.props.'+k; if (val===undefined && type.endsWith('?')) continue;
      if (type.startsWith('asset')) { if (!assets.has(val)) add(at,'Asset không được duyệt trong video'); }
      else if (type==='steps'||type==='benefits') { const min=type==='steps'?2:1,max=type==='steps'?4:3;if (!Array.isArray(val) || val.length<min || val.length>max) add(at,`Cần ${min}–${max} mục`); else val.forEach((t,j)=>text(t,at+'.'+j,90)); }
      else if(type==='source'){if(!sources.has(val))add(at,'Số liệu cần sourceId đã đăng ký');}
      else if(type==='comparisonRows'){if(!Array.isArray(val)||!val.length||val.length>4)add(at,'Cần 1–4 hàng');else val.forEach((row,j)=>{const rp=at+'.'+j;if(keys(row,['label','left','right'],rp)){text(row.label,rp+'.label',40);text(row.left,rp+'.left',80);text(row.right,rp+'.right',80);}});}
      else text(val,at,Number(type.match(/:(\d+)/)?.[1])||500);
    }
    if (!Array.isArray(s.narration) || s.narration.length>8) add(p+'.narration','Tối đa 8 câu'); else s.narration.forEach((u,j)=> { const at=p+'.narration.'+j; if(keys(u,['id','text'],at)) { id(u.id,at+'.id'); if(utterances.has(u.id)) add(at,'Utterance ID trùng'); utterances.add(u.id); text(u.text,at+'.text'); } });
    if(keys(s.timing,['targetSeconds','leadSeconds','tailSeconds'],p+'.timing')) { num(s.timing.targetSeconds,.5,120,p+'.timing.targetSeconds'); num(s.timing.leadSeconds,0,3,p+'.timing.leadSeconds'); num(s.timing.tailSeconds,0,3,p+'.timing.tailSeconds'); }
    if(keys(s.motion,['preset','intensity'],p+'.motion')) { if(!c.motion.includes(s.motion.preset)) add(p+'.motion','Motion không hỗ trợ'); if(!['low','normal','high'].includes(s.motion.intensity))add(p+'.motion.intensity','Chọn low/normal/high'); }
    if(!Array.isArray(s.locks) || new Set(s.locks).size!==s.locks.length || s.locks.some(k=>!['props','variant','motion','narration','asset','remove','order',...Object.keys(c.props).map(k=>'props.'+k)].includes(k))) add(p+'.locks','Khoá không hợp lệ');
  }
  return {ok:!errors.length,errors};
}
export function assertVideoSpec(value,registry) { const result=validateVideoSpec(value,registry); if(!result.ok) throw new SceneError('Dữ liệu video không hợp lệ',422,'INVALID_SCENE_SPEC',result.errors); return value; }
