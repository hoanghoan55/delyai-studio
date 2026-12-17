import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { critiquePrompt } from '../src/critique.mjs';
import { loadConfig } from '../src/config.mjs';
const projectsDir=fs.mkdtempSync(path.join(os.tmpdir(),'fast-review-'));
try{
  const agent=new Agent(loadConfig({projectsDir})),id=agent.create('review is not ready');let calls=0;agent.stageCritique=async()=>{calls++;return null;};
  assert.equal(await agent.stageReview(id),null);assert.equal(calls,0,'review must return before image capture when technical validation has not passed');
  const ready=agent.create('reopen preview-only review for bounded export repair'),dir=agent.dir(ready);
  const body="function s1(t){bg('#111111');}const SCENES=[{dur:1,draw:s1}];function score(K){}";
  fs.writeFileSync(path.join(dir,'header.js'),"const PROJECT={title:'Review',dur:1,fps:30,captions:false,motion:{version:3}};const SS=[0],VO=[];");
  fs.writeFileSync(path.join(dir,'body.js'),body);fs.writeFileSync(path.join(dir,'project.js'),fs.readFileSync(path.join(dir,'header.js'),'utf8')+body);
  fs.writeFileSync(path.join(dir,'storyboard.json'),JSON.stringify({creative:{planningVersion:4},scenes:[{name:'Scene 1',render_plan:{}}]}));
  fs.writeFileSync(path.join(dir,'timeline.json'),JSON.stringify({duration:1,fps:30,scenes:[{start:0,dur:1}],events:[],shots:[],vo:[]}));
  agent.saveMeta(ready,{versions:1,validation:{ok:true},critique:{problems:[{scene:1,severity:'med',owner:'visual',problem:'low contrast'}],files:[]}});
  const first=await agent.stageReview(ready,{autoPatch:false});assert.equal(first.stop,'automatic_patch_deferred');
  let patchCalls=0, validateOpts=null, critiqueOpts=null;
  agent._llm=async()=>{patchCalls++;return{text:JSON.stringify({patches:[{find:"'#111111'",replace:"'#222222'"}]})};};
  agent.stageValidate=async(_id,opts)=>{validateOpts=opts;return{ok:true,motionAudit:{ok:true}};};
  agent.stageCritique=async(_id,opts)=>{critiqueOpts=opts;return{problems:[]};};
  const reopened=await agent.stageReview(ready,{autoPatch:true});
  assert.equal(patchCalls,1,'a preview-only result must reopen exactly one bounded, scoped repair pass');
  assert.equal(validateOpts?.fast,true,'stageReview must pass fast:true to stageValidate after a single-scene visual patch');
  assert.deepEqual(critiqueOpts?.onlyScenes,[1],'stageReview must re-critique only the patched scene');
  assert.equal(reopened.autoPatch,true);assert.equal(reopened.accepted,1);assert.equal(reopened.status,'reviewed_clear');
  assert.match(fs.readFileSync(path.join(dir,'body.js'),'utf8'),/#222222/);

  // Verify critiquePrompt single-scene scoping keeps original 1-based scene number and skips untouched scenes.
  const scopedPrompt=critiquePrompt({
    title:'Scoped Critic',
    scenes:[{name:'Intro',visual:'A',lines:[]},{name:'Climax',visual:'B',lines:[]}],
    onlyScenes:[2],
  });
  assert.ok(!scopedPrompt.includes('CẢNH 1'),'scoped critic prompt must omit untouched scenes');
  assert.ok(scopedPrompt.includes('CẢNH 2'),'scoped critic prompt must keep original scene index');

  // Verify non-blocking background critic hands back immediately after validate PASS, resolves critique in background, closes browser, and respects cancelBackgroundReview.
  let resolveCritique;
  const bgPromise = new Promise(r => { resolveCritique = r; });
  let bgBrowserClosed = false;
  const fakeBgBrowser = {
    newPage: async () => ({
      goto: async () => {},
      waitForFunction: async () => {},
      evaluate: async () => null,
      close: async () => {},
    }),
    close: async () => { bgBrowserClosed = true; },
  };
  agent.stageValidate = async () => {
    const v = { ok: true, motionAudit: { ok: true }, warns: [] };
    agent.saveMeta(ready, { validation: v });
    return v;
  };
  agent.stageAudioReview = async () => null;
  agent.saveMeta(ready, { critique: null, reviewLoop: null, reviewBackground: null, versions: 2 });
  agent.stageReview = async (id, opts) => {
    assert.equal(opts.background, true);
    assert.equal(opts.autoPatch, false);
    assert.equal(opts.skipAudioReview, true);
    const out = await bgPromise;
    if (opts.signal?.aborted) return null;
    agent.saveMeta(id, { critique: out, reviewLoop: { policyVersion: 5, version: opts.expectedVersion, status: 'reviewed_clear' } });
    return agent.meta(id).reviewLoop;
  };
  agent._startBackgroundReview(ready, { browser: fakeBgBrowser, expectedVersion: 2 });
  assert.equal(agent.meta(ready).reviewBackground?.status, 'running', 'background review must mark running immediately');
  resolveCritique({ problems: [], files: [], frames: 1 });
  await agent.waitBackgroundReviews(2000);
  assert.equal(agent.meta(ready).reviewBackground?.status, 'done', 'background review must finish with done status');
  assert.equal(bgBrowserClosed, true, 'background review must close handed-off browser');

  // Version bump / cancelBackgroundReview must abort without writing stale critique
  let abortedObserved = false;
  agent.stageReview = async (_id, opts) => {
    opts.signal?.addEventListener('abort', () => { abortedObserved = true; });
    await new Promise(r => setTimeout(r, 40));
    return null;
  };
  agent.saveMeta(ready, { versions: 3 });
  agent._startBackgroundReview(ready, { browser: { close: async () => {} }, expectedVersion: 3 });
  agent.cancelBackgroundReview(ready);
  await agent.waitBackgroundReviews(1000);
  assert.equal(abortedObserved, true, 'cancelBackgroundReview must abort in-flight signal');
  assert.equal(agent.meta(ready).reviewBackground?.status, 'cancelled');
  console.log('Fast review skips before technical PASS, reuses fast validation & single-scene re-critique, and reopens deferred preview cleanly');
}finally{fs.rmSync(projectsDir,{recursive:true,force:true});}
