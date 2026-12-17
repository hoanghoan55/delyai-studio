import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { loadConfig, ROOT } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { startServer } from '../src/server.mjs';
import { readVisualAssets, chooseRepresentation } from '../src/representation.mjs';
import { bindFactSources, collectResearch, extractBriefUrls, researchDigest, runProjectResearch } from '../src/research.mjs';
import { captureURL } from '../src/browser-capture.mjs';
import { narrativePrompt, normalizeNarrative, reviewNarrative } from '../src/narrative.mjs';
import { storyboardPrompt } from '../src/prompts.mjs';

let searchRequests=0,clickRequests=0,tabRequests=0,exaFail=false;const exaRequests=[];
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/repos/acme/widget'){
    res.setHeader('content-type','application/json');return res.end(JSON.stringify({full_name:'acme/widget',description:'A small reactive state library for web interfaces.',language:'TypeScript',homepage:'https://example.com/product',stargazers_count:42}));
  }
  if(url.pathname==='/repos/acme/widget/readme')return res.end('# Widget\n\nThe library coordinates UI state with predictable updates.\n\nIt works in browsers and keeps integration code small.');
  if(url.pathname==='/search'){
    searchRequests++;res.setHeader('content-type','application/json');return res.end(JSON.stringify({web:{results:[{url:'https://example.com/story',title:'Source story',description:'A search snippet is only a lead.'}]}}));
  }
  if(url.pathname==='/track-click'){clickRequests++;return res.end('clicked');}
  if(url.pathname==='/exa'){
    exaRequests.push({key:req.headers['x-api-key'],method:req.method});
    let body='';req.on('data',d=>body+=d);
    return req.on('end',()=>{
      const sent=JSON.parse(body||'{}');exaRequests[exaRequests.length-1].query=sent.query;
      res.setHeader('content-type','application/json');
      if(exaFail){res.writeHead(402);return res.end('{"error":"no credits"}');}
      res.end(JSON.stringify({results:[
        {url:'https://example.com/report',title:'Industry report',highlights:['Adoption grew 42 percent year over year across 1,200 surveyed teams.','tiny']},
        {url:'http://127.0.0.1:9/private',title:'Private hit',highlights:['A private address must never become a source.']},
        {url:'https://example.com/guide',title:'Field guide',highlights:['The guide explains three concrete examples of the technique in production.']},
      ]}));
    });
  }
  if(url.pathname==='/track-tab'){tabRequests++;return res.end('tab');}
  if(url.pathname==='/site'){
    res.setHeader('content-type','text/html; charset=utf-8');
    return res.end(`<!doctype html><html><head><title>Product demo</title><meta name="description" content="A real product page with visible browser capture.">
      <style>body{margin:0;font-family:sans-serif}.hero{margin:50px;width:900px;height:400px;background:rgb(20,180,90);color:white;padding:40px;box-sizing:border-box}section{height:1200px;padding:50px}</style></head>
      <body><div class="hero"><h1>Product demo interface</h1><p>Capture this real page before creating a scene.</p>
      <div role="tablist"><button role="tab" aria-controls="overview">Overview</button><button role="tab" aria-controls="details" onclick="fetch('/track-tab')">Details</button></div>
      <div id="overview">Overview panel</div><div id="details">Details panel</div><button onclick="fetch('/track-click')">Do not click</button></div>
      <section><h2>Detailed product section</h2><p>Scrolling reveals a second part of the website for the recording.</p></section></body></html>`);
  }
  res.writeHead(404);res.end('missing');
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base=`http://127.0.0.1:${server.address().port}`;
const cache=path.join(ROOT,'.cache');fs.mkdirSync(cache,{recursive:true});
const tmp=fs.mkdtempSync(path.join(cache,'research-test-'));
let passed=0;const pass=s=>{passed++;console.log('✔ '+s);};
try {
  assert.deepEqual(extractBriefUrls('Xem [repo](https://github.com/acme/widget), rồi https://example.org/page.'),
    ['https://github.com/acme/widget','https://example.org/page']);
  assert.throws(()=>captureURL('http://127.0.0.1:3000/site'),/private\/local/);
  assert.ok(captureURL(base+'/site',{allowPrivate:true}).startsWith(base));
  pass('URL parser limits targets and keeps discovered private URLs out');

  const github=await collectResearch('Giới thiệu https://github.com/acme/widget',{githubBase:base});
  assert.ok(github.sources.some(s=>s.kind==='github_repo'&&s.url==='https://github.com/acme/widget'));
  assert.ok(github.sources.some(s=>s.kind==='github_readme'));
  assert.ok(github.facts.some(f=>f.sourceQuote==='A small reactive state library for web interfaces.'));
  assert.ok(github.facts.some(f=>f.sourceQuote.includes('predictable updates')));
  assert.ok(github.facts.every(f=>f.url.startsWith('https://github.com/acme/widget')));
  assert.equal(github.targets[1].url,'https://example.com/product');
  pass('GitHub REST metadata and README become exact quotes with source URLs');

  await collectResearch('Reactive state library',{braveEnabled:false,braveKey:'test',braveBase:base+'/search'});
  assert.equal(searchRequests,0);
  const brave=await collectResearch('Reactive state library',{braveEnabled:true,braveKey:'test',braveBase:base+'/search'});
  assert.equal(searchRequests,1);assert.equal(brave.targets[0].url,'https://example.com/story');
  assert.equal(brave.facts.length,0,'search snippets are discovery hints, not verified facts');
  pass('Brave search needs explicit opt-in and does not certify snippets');

  const exaOpts={exaKey:'exa-test-key',exaBase:base+'/exa'};
  await collectResearch('Reactive state library',{...exaOpts,exaEnabled:false});
  await collectResearch('Reactive state library',{exaEnabled:true,exaKey:'',exaBase:base+'/exa'});
  assert.equal(exaRequests.length,0,'Exa needs both a key and explicit opt-in');
  const exa=await collectResearch('Reactive state library https://ignored.example/skip',{...exaOpts,exaEnabled:true,braveEnabled:true,braveKey:'test',braveBase:base+'/search'});
  assert.equal(exaRequests.length,2,'topic query plus a numbers/examples query');
  assert.ok(exaRequests.every(r=>r.key==='exa-test-key'&&r.method==='POST'));
  assert.ok(!exaRequests[0].query.includes('ignored.example'),'brief URLs are not sent as search text');
  assert.ok(exaRequests[1].query.includes('statistics'));
  assert.equal(searchRequests,1,'Exa takes precedence over Brave');
  assert.deepEqual(exa.sources.filter(s=>s.kind==='exa_hit').map(s=>s.url),['https://example.com/report','https://example.com/guide']);
  assert.ok(exa.facts.some(f=>f.sourceQuote.startsWith('Adoption grew 42 percent')&&f.url==='https://example.com/report'));
  assert.ok(!exa.facts.some(f=>f.sourceQuote==='tiny'||/private address/.test(f.sourceQuote)));
  assert.equal(exa.provider,'exa');assert.equal(exa.searchUsed,true);
  assert.deepEqual(exa.targets.map(t=>t.url),['https://ignored.example/skip'],'explicit brief URLs stay the capture targets');
  const exaOnly=await collectResearch('Reactive state library',{...exaOpts,exaEnabled:true});
  assert.deepEqual(exaOnly.targets.map(t=>t.url),['https://example.com/report','https://example.com/guide']);
  assert.ok(bindFactSources({facts:[{id:'f1',text:'x',kind:'provided',sourceQuote:exa.facts[0].sourceQuote}]},exa).facts[0].sourceUrl.startsWith('https://example.com/'));
  assert.ok(researchDigest(exa).includes('example.com/report'));
  exaFail=true;
  const exaDown=await collectResearch('Reactive state library',{...exaOpts,exaEnabled:true});
  assert.ok(exaDown.warnings.some(w=>/Exa search: HTTP 402/.test(w)));assert.equal(exaDown.sources.length,0);
  exaFail=false;
  pass('Exa search is opt-in, returns sourced highlight facts, drops private hits and degrades to a warning on failure');

  const quote=github.facts[0].sourceQuote;
  const narrative=normalizeNarrative({audience:'developers',viewerQuestion:'What does it do?',takeaway:'It manages state',narration:'none',
    facts:[{id:'f1',text:quote,kind:'provided',sourceQuote:quote}],utterances:[],
    beats:[{id:'b1',claim:'State',evidence:'README',contribution:'A distinct claim',factIds:['f1'],utteranceIds:[]}],
    ending:{form:'hold',reason:'show the repo'},reviewIssues:[]});
  assert.equal(reviewNarrative(narrative,{researchFacts:github.facts}).blocking,false);
  assert.equal(reviewNarrative(narrative,{researchFacts:[]}).blocking,true);
  const bound=bindFactSources({...narrative,facts:[{...narrative.facts[0],sourceUrl:'https://wrong.example'}]},github);
  assert.equal(bound.facts[0].sourceUrl,'https://github.com/acme/widget');
  assert.equal(normalizeNarrative(bound).facts[0].sourceUrl,'https://github.com/acme/widget');
  assert.ok(narrativePrompt({brief:'repo',research:github}).includes(quote));
  assert.ok(storyboardPrompt({brief:'repo',research:github}).includes('https://github.com/acme/widget'));
  assert.ok(researchDigest(github).includes('sourceQuote'));
  const bounded=researchDigest({sources:github.sources,facts:Array.from({length:48},(_,i)=>({...github.facts[0],id:'f'+i,sourceQuote:'Evidence '.repeat(70)}))});
  assert.ok(bounded.length<6500);JSON.parse(bounded.slice(bounded.indexOf('{')));
  pass('Narrative accepts only an exact cited research quote; prompts carry evidence');

  const cfg=loadConfig({projectsDir:tmp});
  const dir=path.join(tmp,'capture-probe');fs.mkdirSync(dir,{recursive:true});
  const brief='Giới thiệu trang '+base+'/site';
  const result=await runProjectResearch(cfg,dir,brief,{braveEnabled:false});
  assert.equal(result.status,'complete',JSON.stringify(result.warnings));
  assert.ok(result.sources.some(s=>s.kind==='page'&&s.title==='Product demo'));
  assert.ok(result.facts.some(f=>f.sourceQuote==='A real product page with visible browser capture.'));
  const image=result.assets.find(a=>a.kind==='image'),video=result.assets.find(a=>a.kind==='video');
  assert.ok(image&&video,JSON.stringify(result.assets));
  const imageFile=path.join(dir,image.file),videoFile=path.join(dir,video.file);
  assert.ok(fs.statSync(imageFile).size>1000&&fs.statSync(videoFile).size>1000);
  const ffprobe=cfg.ffmpeg&&path.isAbsolute(cfg.ffmpeg)?path.join(path.dirname(cfg.ffmpeg),process.platform==='win32'?'ffprobe.exe':'ffprobe'):'ffprobe';
  assert.deepEqual([image.width,image.height],[2560,1440]);
  const decoded=spawnSync(cfg.ffmpeg||'ffmpeg',['-v','error','-i',imageFile,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{maxBuffer:16*1024*1024});
  assert.equal(decoded.status,0,String(decoded.stderr));
  const pixel=(320*2560+300)*3,rgb=[...decoded.stdout.subarray(pixel,pixel+3)];
  assert.ok(rgb[1]>140&&rgb[0]<70&&rgb[2]<130,'captured page must contain the real green hero: '+rgb);
  const probed=spawnSync(ffprobe,['-v','error','-select_streams','v:0','-count_frames','-show_entries','stream=width,height,r_frame_rate,nb_read_frames:format=duration','-of','json',videoFile]);
  assert.equal(probed.status,0,String(probed.stderr));
  const probe=JSON.parse(probed.stdout.toString()),stream=probe.streams[0];assert.deepEqual([stream.width,stream.height],[1920,1080]);
  assert.equal(stream.r_frame_rate,'30/1');assert.equal(Number(stream.nb_read_frames),180);
  assert.ok(Math.abs(Number(probe.format.duration)-6)<.04);
  const motion=spawnSync(cfg.ffmpeg||'ffmpeg',['-v','error','-i',videoFile,'-vf','scale=320:180','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{maxBuffer:40*1024*1024});
  assert.equal(motion.status,0,String(motion.stderr));
  const edges=[];for(let i=0;i<180;i++){
    let bottom=0;for(let y=0;y<180;y++){
      const at=(i*320*180+y*320+16)*3,[r,g,b]=motion.stdout.subarray(at,at+3);
      if(g>90&&r<80&&b<160)bottom=y;
    }edges.push(bottom);
  }
  assert.ok(edges[0]>100,'first encoded frame already contains the page, not navigation/loading');
  const down=edges.slice(31,85),steps=down.slice(1).map((y,i)=>down[i]-y);
  assert.ok(steps.every(step=>step>=0&&step<=4),'scroll is monotonic without wheel-sized jumps: '+steps);
  assert.ok(new Set(down).size>=35,'scroll must advance on individual output frames, not repeat a few states');
  assert.ok(edges.at(-1)<edges[0]-20,'capture ends at the detail instead of scrolling back');
  assert.ok(new Set(edges.slice(100)).size<=2,'final hold gives viewers time to read');
  const frames=spawnSync(cfg.ffmpeg||'ffmpeg',['-v','error','-i',videoFile,'-vf','fps=3,scale=160:90','-f','rawvideo','-pix_fmt','gray','pipe:1'],{maxBuffer:2*1024*1024});
  assert.equal(frames.status,0,String(frames.stderr));
  const size=160*90,checks=[];for(let i=0;i+size<=frames.stdout.length;i+=size){const f=frames.stdout.subarray(i,i+size);
    let shade=0,hash=0;for(const v of f){if(v<220)shade++;hash=(hash*31+v)>>>0;}if(shade>80)checks.push(hash);}
  assert.ok(new Set(checks).size>=2,'recording must contain distinct nonblank page states');
  assert.equal(tabRequests,0);assert.equal(clickRequests,0);
  assert.ok(result.sources.find(s=>s.kind==='page').actions.some(a=>a.kind==='scroll'&&a.at===1));
  assert.ok(!result.sources.find(s=>s.kind==='page').actions.some(a=>a.kind==='tab'),'no tab navigation without an explicit target');
  const review=path.join(cache,'research-capture-review');fs.mkdirSync(review,{recursive:true});
  fs.copyFileSync(imageFile,path.join(review,'site.png'));
  fs.copyFileSync(videoFile,path.join(review,'site.webm'));
  pass('2× screenshot and 1080p/30fps capture: 180 frames, smooth pixel motion, no loading frames, safe tab only');

  const inventory=readVisualAssets(dir);assert.equal(inventory.assets.length,2);assert.deepEqual(inventory.warnings,[]);
  assert.equal(inventory.assets.find(a=>a.kind==='image').width,2560);
  assert.equal(inventory.assets.find(a=>a.kind==='video').duration,6);
  const still=chooseRepresentation({contentType:'ui'},{text:brief,assets:inventory.assets});
  const moving=chooseRepresentation({contentType:'ui'},{text:'quay màn hình thao tác cuộn trang '+base+'/site',assets:inventory.assets});
  assert.equal(still.kind,'image');assert.equal(still.file,image.file);
  assert.equal(moving.kind,'video');assert.equal(moving.file,video.file);
  assert.equal(chooseRepresentation({contentType:'ui',engines:['html']},{text:brief,assets:inventory.assets}).kind,'html');
  assert.equal(chooseRepresentation({contentType:'ui',representation:{kind:'html'},engines:['html']},{text:brief,assets:inventory.assets}).kind,'html');
  const cached=await runProjectResearch(cfg,dir,brief,{browserFactory:async()=>{throw new Error('cache miss')}});
  assert.equal(cached.reused,true);assert.equal(tabRequests,0);assert.equal(clickRequests,0);
  pass('Visual inventory advertises captures, unchanged brief reuses files and source evidence');
  fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify({id:'capture-probe',brief,duration:30,language:'vi',status:'created'}));
  const agent=new Agent(cfg);const viaAgent=await agent.stageResearch('capture-probe');
  assert.equal(viaAgent.reused,true);assert.equal(agent.meta('capture-probe').research.captures,2);
  pass('Agent runs the same cached research stage before narrative planning');
  const app=await startServer({...cfg,port:0,host:'127.0.0.1'});
  try{
    const response=await fetch(`http://127.0.0.1:${app.address().port}/api/projects/capture-probe`);
    const detail=await response.json();
    assert.equal(response.status,200);assert.equal(detail.research.sources.find(s=>s.kind==='page').title,'Product demo');
    assert.equal(detail.research.assets.length,2);
    for(const asset of detail.research.assets){const media=await fetch(`http://127.0.0.1:${app.address().port}/projects/capture-probe/${asset.file}`,{method:'HEAD'});
      assert.equal(media.status,200);assert.ok(media.headers.get('content-type').startsWith(asset.kind==='image'?'image/':'video/'));}
  }finally{await new Promise(ok=>app.close(ok));}
  pass('Project API exposes the saved source and capture evidence for the storyboard UI');
  const portrait=await runProjectResearch(cfg,dir,brief,{braveEnabled:false,captureViewport:{width:720,height:1280}});
  const portraitVideo=portrait.assets.find(a=>a.kind==='video');
  const vertical=spawnSync(ffprobe,['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',path.join(dir,portraitVideo.file)]);
  assert.equal(vertical.status,0,String(vertical.stderr));
  assert.deepEqual([JSON.parse(vertical.stdout.toString()).streams[0].width,JSON.parse(vertical.stdout.toString()).streams[0].height],[1080,1920]);
  assert.equal(readVisualAssets(dir).assets[0].id,portrait.assets[0].id);
  pass('Portrait project gets a distinct 1080×1920 capture prioritized over its older landscape asset');
} finally {
  await new Promise(ok=>server.close(ok));
  const resolved=path.resolve(tmp),allowed=path.resolve(cache)+path.sep;
  if(!resolved.startsWith(allowed))throw new Error('Refusing to remove test directory outside cache');
  fs.rmSync(resolved,{recursive:true,force:true});
}
console.log(passed+' research/capture checks passed');
