import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, ROOT } from '../src/config.mjs';
const cfg=loadConfig(),id='visual-kit-showcase',dir=path.join(cfg.projectsDir,id);
fs.mkdirSync(dir,{recursive:true});
// Never replace an edited example; install a fresh copy only in an empty destination.
if (!fs.existsSync(path.join(dir,'project.js'))) fs.copyFileSync(path.join(ROOT,'examples','visual-kit-project.js'),path.join(dir,'project.js'));
if (!fs.existsSync(path.join(dir,'meta.json'))) fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify({id,title:'Visual Kit — ánh sáng, vật thể và dữ liệu',duration:12,format:'youtube',status:'imported',standalone:true,versions:1,createdAt:new Date().toISOString()},null,2));
console.log('Demo installed: '+id+' (12 seconds, silent, no model/TTS calls).');
