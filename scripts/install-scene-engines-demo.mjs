import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig, ROOT } from '../src/config.mjs';
const cfg=loadConfig(),id='scene-engines-showcase',dir=path.join(cfg.projectsDir,id);
fs.mkdirSync(path.join(dir,'media'),{recursive:true});
// Never replace an edited example; install a fresh copy only in an empty destination.
if (!fs.existsSync(path.join(dir,'project.js'))) fs.copyFileSync(path.join(ROOT,'examples','scene-engines-project.js'),path.join(dir,'project.js'));
const clip=path.join(dir,'media','demo.mp4');
if(!fs.existsSync(clip)){
  // Synthetic local footage: two colour bands that swap once, so trims and seeks are visible.
  const made=spawnSync(cfg.ffmpeg||'ffmpeg',['-hide_banner','-loglevel','error','-y','-filter_threads','1','-filter_complex_threads','1',
    '-f','lavfi','-i','color=c=0x1c7f8a:s=320x180:r=30:d=1','-f','lavfi','-i','color=c=0xd9764a:s=320x180:r=30:d=1',
    '-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',clip]);
  if(made.status!==0){console.error(String(made.error||made.stderr));process.exit(1);}
}
if(!fs.existsSync(path.join(dir,'visual-assets.json')))
  fs.writeFileSync(path.join(dir,'visual-assets.json'),JSON.stringify({assets:[{id:'demo-clip',kind:'video',file:'media/demo.mp4',tags:['cảnh quay','sản phẩm'],description:'Cảnh quay minh họa hai dải màu'}]},null,2));
if (!fs.existsSync(path.join(dir,'meta.json'))) fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify({id,title:'Scene Engines — HTML, footage, dữ liệu và vector',duration:8,format:'youtube',status:'imported',standalone:true,versions:1,createdAt:new Date().toISOString()},null,2));
console.log('Demo installed: '+id+' (8 seconds, 4 engines, silent, no model/TTS calls).');
