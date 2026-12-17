import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { acquireStoreLease } from '../src/scenes/store.mjs';
import { COMPONENTS } from '../src/scenes/registry.mjs';
import { pinRuntime } from '../src/scenes/compiler.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'scene-cli-'));
const cli=(...args)=>spawnSync(process.execPath,['bin/motion-agent.mjs',...args],{encoding:'utf8',windowsHide:true,env:{...process.env,PROJECTS_DIR:root,PROJECT_MODE:'scenes',NINEROUTER_URL:'http://127.0.0.1:1',TTS_URL:'http://127.0.0.1:1'}});
try {
  const made=cli('make','Một video từ CLI','--duration','10');assert.equal(made.status,0,made.stderr);const id=JSON.parse(made.stdout).id;const agent=new Agent(loadConfig({projectsDir:root,projectMode:'scenes'}));assert.equal(agent.videos.engine(id),'scenes-v1');
  const payload=path.join(root,'commands.json');fs.writeFileSync(payload,JSON.stringify([{type:'set_props',sceneId:'intro',values:{headline:'Lưu từ CLI'}}]));const save=cli('scene-save',id,payload,'--revision','1');assert.equal(save.status,0,save.stderr);assert.equal(agent.videos.snapshot(id).spec.scenes[0].props.headline,'Lưu từ CLI');
  const stale=cli('scene-save',id,payload,'--revision','1');assert.notEqual(stale.status,0);assert.match(stale.stderr,/đã thay đổi/);
  assert.throws(()=>agent.videos.execute(id,'write_code',{}),e=>e.code==='ENGINE_ACTION_UNSUPPORTED');
  const release=acquireStoreLease(root);const blocked=cli('rm',id);assert.notEqual(blocked.status,0);assert.match(blocked.stderr,/server giữ kho/);release();assert.equal(fs.existsSync(agent.metaPath(id)),true);
  const title=COMPONENTS.title;delete COMPONENTS.title;assert.equal(agent.videos.store.read(id).scenes[0].component.id,'title');assert.ok(agent.videos.catalog(id).components.some(c=>c.id==='title'));COMPONENTS.title=title;
  const file=path.join(root,'.scene-runtimes','versions.json'),bytes=fs.readFileSync(file),ledger=JSON.parse(bytes);ledger['component:title@1']='0'.repeat(64);fs.writeFileSync(file,JSON.stringify(ledger));assert.throws(()=>pinRuntime(agent.cfg),e=>e.code==='VERSION_REUSE');fs.writeFileSync(file,bytes);
  console.log('scene capabilities/CLI: PASS (create/save/CAS, lease, no code tools, retained pins, version reuse guard)');
} finally {fs.rmSync(root,{recursive:true,force:true});}
