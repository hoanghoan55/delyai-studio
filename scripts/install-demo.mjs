#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, ROOT } from '../src/config.mjs';
const cfg=loadConfig(),id='motion-design-demo',dir=path.join(cfg.projectsDir,id);
fs.mkdirSync(dir,{recursive:true});
const dest=path.join(dir,'project.js');
// A demo command is repeatable and never overwrites a user's edited demo.
if(!fs.existsSync(dest))fs.copyFileSync(path.join(ROOT,'examples','motion_design_v2.js'),dest);
if(!fs.existsSync(path.join(dir,'meta.json')))fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify({id,title:'Motion Design v2 — demo',brief:'Demo không cần API',format:'youtube',standalone:true,status:'imported',duration:16,created:new Date().toISOString(),versions:1},null,2));
console.log(`Đã tạo ${id}.\nXem trong giao diện: npm start\nKiểm tra: node bin/motion-agent.mjs check ${id}\nXuất: node bin/motion-agent.mjs render ${id} --fps 60 --samples 4`);
