import fs from 'node:fs';
import path from 'node:path';
import { hash, registry, registryFrom, COMPONENTS, THEMES, RUNTIME_ABI } from './registry.mjs';
import { assertVideoSpec, SceneError } from './schema.mjs';
import { atomicJson } from './store.mjs';
import { makeHeader, buildTimeline } from '../timeline.mjs';
import { getFormat } from '../presets.mjs';
export const VOICE_ID_FORMAT = 'opaque-v1';

const json = value => JSON.stringify(value).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');
function tree(root,relative='') { if(!fs.existsSync(path.join(root,relative)))return [];return fs.readdirSync(path.join(root,relative),{withFileTypes:true}).flatMap(e=> {const p=path.posix.join(relative,e.name);return e.isDirectory()?tree(root,p):[p];}); }
export function pinRuntime(cfg) {
  const ledgerFile=path.join(cfg.projectsDir,'.scene-runtimes','versions.json'),ledger=fs.existsSync(ledgerFile)?JSON.parse(fs.readFileSync(ledgerFile,'utf8')):{};
  for(const [kind,values] of [['component',COMPONENTS],['theme',THEMES]])for(const c of Object.values(values)){const key=kind+':'+c.id+'@'+c.version;if(ledger[key]&&ledger[key]!==c.hash)throw new SceneError('Renderer/schema đã thay đổi mà chưa tăng version: '+key,409,'VERSION_REUSE');ledger[key]=c.hash;}
  if(Object.values(COMPONENTS).some(c=>c.dependencies.rendererHash!==hash(fs.readFileSync(path.join(cfg.root,'src/scenes/draw.js')))))throw new SceneError('Renderer trên đĩa đã thay đổi; cần restart và tăng version',409,'VERSION_REUSE');
  atomicJson(ledgerFile,ledger);
  const files={ 'studio-libs.js':'assets/vendor/studio-libs.js','studio.js':'web/studio.js','runtime.js':'web/runtime.js','render.html':'web/render.html','draw.js':'src/scenes/draw.js' };
  // Preserve the compiler and its complete local import closure, not just the browser runtime.
  for(const file of ['scenes/compiler.mjs','scenes/registry.mjs','scenes/schema.mjs','scenes/store.mjs','scenes/draw.js','timeline.mjs','presets.mjs','design.mjs','shared-design.mjs','creative.mjs'])files['engine/src/'+file]='src/'+file;
  for(const p of tree(path.join(cfg.root,'assets/fonts'))) files['fonts/'+p]='assets/fonts/'+p;
  for(const p of tree(path.join(cfg.root,'assets/fonts'))) files['engine/assets/fonts/'+p]='assets/fonts/'+p;
  const buffers=Object.fromEntries(Object.entries(files).map(([dest,source])=>[dest,fs.readFileSync(path.join(cfg.root,source))]));
  buffers['registry.json']=Buffer.from(JSON.stringify({components:Object.values(COMPONENTS),themes:Object.values(THEMES)}));
  // The browser page is itself a pinned asset and only uses this package's scripts/fonts.
  buffers['render.html']=Buffer.from(buffers['render.html'].toString().replace('src="/assets/vendor/studio-libs.js"','src="runtime/studio-libs.js"').replace('src="/web/studio.js"','src="runtime/studio.js"').replace('src="/web/runtime.js"','src="runtime/runtime.js"').replace("fontsBase: '/assets/fonts'","fontsBase: base + '/runtime/fonts'"));
  const faces=[['Regular',400],['Medium',500],['SemiBold',600],['Bold',700]].map(([file,weight])=>`@font-face{font-family:'Be Vietnam Pro';src:url('runtime/fonts/BeVietnamPro-${file}.ttf') format('truetype');font-weight:${weight};font-display:block}`).join('');
  buffers['render.html']=Buffer.from(buffers['render.html'].toString().replace('<style>','<style>'+faces).replace('await p.init();',"await p.init(); if (!p.fontOk) throw new Error('PINNED_FONT_MISSING: Không nạp được font đã pin');"));
  const manifest=Object.fromEntries(Object.entries(buffers).map(([p,b])=>[p,hash(b)])),digest=hash(manifest),dir=path.join(cfg.projectsDir,'.scene-runtimes',digest);
  if(!fs.existsSync(path.join(dir,'manifest.json'))) {fs.mkdirSync(dir,{recursive:true});for(const [p,b] of Object.entries(buffers)){fs.mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});fs.writeFileSync(path.join(dir,p),b);}atomicJson(path.join(dir,'manifest.json'),{abi:RUNTIME_ABI,hash:digest,files:manifest});}
  return {abi:RUNTIME_ABI,hash:digest};
}
export function resolveRuntime(cfg,pin) {
  const dir=path.join(cfg.projectsDir,'.scene-runtimes',pin.hash),m=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
  if(m.abi!==pin.abi||m.hash!==pin.hash||hash(m.files)!==pin.hash)throw new SceneError('Runtime pin không khớp',409,'RUNTIME_MISMATCH');
  for(const [p,h] of Object.entries(m.files))if(hash(fs.readFileSync(path.join(dir,p)))!==h)throw new SceneError('Runtime bị thay đổi: '+p,409,'RUNTIME_MISMATCH');
  return {dir,manifest:m,registry:registryFrom(JSON.parse(fs.readFileSync(path.join(dir,'registry.json'),'utf8')))};
}
export function compileVideoSpec(spec,utterances,drawSource,registryOverride=registry) {
  assertVideoSpec(spec,registryOverride); const theme=registryOverride.theme(spec.theme);
  const input=spec.scenes.map(s=>({name:s.props.headline,dur:s.timing.targetSeconds,lead:s.timing.leadSeconds,tail:s.timing.tailSeconds,intensity:({low:.25,normal:.5,high:.8})[s.motion.intensity],lines:s.narration.map(u=> {const audio=utterances[u.id];if(!audio)throw new SceneError('Chưa có giọng đọc: '+u.id,409,'VOICE_MISSING');return {id:u.id,text:u.text,say:u.text,d:audio.duration,file:audio.file};})}));
  const timeline=buildTimeline({scenes:input,timing:'free',target:spec.settings.targetSeconds,bpm:100,fps:30});
  if(timeline.duration>spec.settings.targetSeconds*1.15+.1) throw new SceneError('Lời đọc vượt thời lượng. Rút ngắn lời hoặc tăng thời lượng trước khi dựng.',422,'TIMING_REVIEW_REQUIRED',{actual:timeline.duration,target:spec.settings.targetSeconds});
  const header=makeHeader({headline:'Scene video',font:theme.font,format:spec.settings.format,tl:timeline,motion:{version:2,captions:spec.settings.captions,transitions:[],hud:false}});
  const body=`const SCENE_DATA=${json(spec.scenes)};\nconst THEME=${json(theme)};\n${drawSource}\nfunction setup(V){${spec.assets.map(a=>`V.image(${json(a.id)},${json(a.file)});`).join('')}}\nconst SCENES=[${timeline.scenes.map((s,i)=>`{dur:${s.dur},draw(t){drawScene(SCENE_DATA[${i}],THEME,t);}}`).join(',')}];\nfunction score(K){}\n`;
  const storyboard={title:spec.brief.text.slice(0,100),format:spec.settings.format,scenes:spec.scenes.map(s=>({id:s.id,name:s.props.headline,visual:s.component.id,templateType:s.component.id,templateProps:s.props,lines:s.narration.map(u=>({id:u.id,text:u.text})),renderPlan:{engine:'canvas2d'}}))};
  return {header,body,project:header+body,timeline,storyboard,format:getFormat(spec.settings.format)};
}
export function contentHash(spec) { const {revision,videoId,...content}=spec;return hash(content); }
