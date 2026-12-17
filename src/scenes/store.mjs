import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { assertVideoSpec, safeId, SceneError } from './schema.mjs';
import { hash, pinnedRegistry } from './registry.mjs';

export function atomicJson(file,value) { fs.mkdirSync(path.dirname(file),{recursive:true}); const temp=file+'.'+randomUUID()+'.tmp'; fs.writeFileSync(temp,JSON.stringify(value,null,2)); fs.renameSync(temp,file); }
export class SceneStore {
  constructor(root) { this.root=path.resolve(root); this.busy=new Set(); this.cancellations=new Set(); }
  cancel(id){this.dir(id);if(this.busy.has(id))this.cancellations.add(id);}
  checkCancelled(id){if(this.cancellations.has(id))throw new SceneError('Đã dừng tác vụ; nội dung đã lưu được giữ nguyên',409,'JOB_CANCELLED');}
  dir(id) { if(!safeId(id)) throw new SceneError('Video ID không hợp lệ'); return path.join(this.root,id,'scene-state'); }
  read(id,revision=null) { const d=this.dir(id), pointer=JSON.parse(fs.readFileSync(path.join(d,'current.json'),'utf8')); const n=revision??pointer.revision; if(!Number.isSafeInteger(n)||n<1||!(pointer.history||[pointer.revision]).includes(n)) throw new SceneError('Revision chưa được công bố hoặc không tồn tại'); const v=JSON.parse(fs.readFileSync(path.join(d,'revisions',String(n),'video.json'),'utf8')); if(hash(v)!==(pointer.hashes?.[n]||(n===pointer.revision?pointer.hash:null))) throw new SceneError('Revision bị thay đổi trên đĩa',409,'REVISION_CORRUPT'); return assertVideoSpec(v,fs.existsSync(path.join(this.root,'.scene-runtimes',v.runtime.hash,'registry.json'))?pinnedRegistry(this.root,v.runtime):undefined); }
  pointer(id) { return JSON.parse(fs.readFileSync(path.join(this.dir(id),'current.json'),'utf8')); }
  recover(id){const d=this.dir(id),published=new Set(this.pointer(id).history||[]);return fs.readdirSync(path.join(d,'revisions'),{withFileTypes:true}).filter(e=>e.isDirectory()&&/^\d+$/.test(e.name)&&!published.has(Number(e.name))).map(e=>({revision:Number(e.name),state:fs.existsSync(path.join(d,'revisions',e.name,'video.json'))?'orphan':'incomplete'}));}
  create(spec) { assertVideoSpec(spec); const d=this.dir(spec.videoId); if(fs.existsSync(path.join(d,'current.json'))) throw new SceneError('Video đã tồn tại',409); return this.publish(spec,0); }
  publish(spec,expectedRevision) {
    const d=this.dir(spec.videoId), current=fs.existsSync(path.join(d,'current.json'))?this.pointer(spec.videoId).revision:0;
    if(current!==expectedRevision) throw new SceneError('Video đã thay đổi; tải lại trước khi lưu',409,'STALE_REVISION');
    // Never overwrite a prepared orphan left behind by a crash.
    let n=Math.max(current+1,spec.revision); while(fs.existsSync(path.join(d,'revisions',String(n)))) n++;
    const value=assertVideoSpec({...structuredClone(spec),revision:n},fs.existsSync(path.join(this.root,'.scene-runtimes',spec.runtime.hash,'registry.json'))?pinnedRegistry(this.root,spec.runtime):undefined);
    fs.mkdirSync(path.join(d,'revisions',String(n)),{recursive:true});
    fs.writeFileSync(path.join(d,'revisions',String(n),'video.json'),JSON.stringify(value,null,2),{flag:'wx'});
    const oldPointer=current?this.pointer(spec.videoId):null,history=oldPointer?(oldPointer.history||[current]):[];const hashes={...(oldPointer?.hashes||{}),[n]:hash(value)};
    atomicJson(path.join(d,'current.json'),{revision:n,previousRevision:current||null,history:[...history,n],hashes,hash:hash(value)}); return value;
  }
  async lock(id,fn) { this.dir(id); if(this.busy.has(id)) throw new SceneError('Video đang xử lý',409,'VIDEO_BUSY'); this.cancellations.delete(id); this.busy.add(id); try {return await fn();} finally {this.busy.delete(id);this.cancellations.delete(id);} }
  async update(id,expectedRevision,fn) { return this.lock(id,async()=> { const old=this.read(id); if(old.revision!==expectedRevision) throw new SceneError('Video đã thay đổi; tải lại trước khi lưu',409,'STALE_REVISION'); const next=await fn(old); return this.publish(next,expectedRevision); }); }
  async undo(id,expectedRevision,revision) { return this.update(id,expectedRevision,()=>this.read(id,revision)); }
}

// A process owns the data directory. Crash recovery only removes a lock whose PID is gone.
export function acquireStoreLease(root) {
  fs.mkdirSync(root,{recursive:true}); const file=path.join(root,'.scene-server.lock'), owner={pid:process.pid,token:randomUUID()};
  for(let attempt=0;attempt<2;attempt++) {
    try {fs.writeFileSync(file,JSON.stringify(owner),{flag:'wx'}); return ()=> {try {if(JSON.parse(fs.readFileSync(file,'utf8')).token===owner.token) fs.unlinkSync(file);} catch {}};}
    catch(e) {if(e.code!=='EEXIST') throw e; let old; try {old=JSON.parse(fs.readFileSync(file,'utf8'));} catch {throw new SceneError('Store lock hỏng; cần operator kiểm tra',409);}
      if(!Number.isInteger(old.pid)||old.pid<1) throw new SceneError('Store lock không hợp lệ',409);
      try {process.kill(old.pid,0);} catch(err) {if(err.code==='ESRCH') {fs.unlinkSync(file);continue;} throw err;}
      throw new SceneError('Đã có server giữ kho dữ liệu này',409,'STORE_BUSY');
    }
  }
  throw new SceneError('Không thể khoá kho dữ liệu',409);
}
