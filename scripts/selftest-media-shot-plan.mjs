import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from '../src/config.mjs';
import {readVisualAssets,chooseRepresentation,planRepresentations} from '../src/representation.mjs';
import {planMediaShot} from '../src/media-shot-plan.mjs';
const dir=fs.mkdtempSync(path.join(ROOT,'.cache/media-manifest-'));
fs.writeFileSync(path.join(dir,'photo.png'),'fixture path only');
fs.writeFileSync(path.join(dir,'visual-assets.json'),JSON.stringify({assets:[{id:'portrait',kind:'image',file:'photo.png',width:1080,height:1920,role:'photo',description:'atlas product',tags:['atlas'],sourceURL:'https://example.com/photo?token=secret',credit:'Provided by author',focalRect:{x:.1,y:.1,w:.8,h:.8},focalPoint:{x:NaN,y:.5}},
  {id:'escape',kind:'image',file:'../outside.png'}]}));
const inventory=readVisualAssets(dir);assert.equal(inventory.assets.length,1);assert.ok(inventory.warnings.length>=2);
const a=inventory.assets[0];assert.equal(a.credit,'Provided by author');assert.ok(a.sourceURL.includes('redacted'));assert.equal(a.focalPoint,undefined);assert.equal(a.focalRect.w,.8);
const assets=[{...a,id:'wide',width:1920,height:1080},{...a,id:'portrait'},{...a,id:'unrelated',tags:['holiday'],description:'travel photo',width:1080,height:1920}];
assert.equal(chooseRepresentation({representation:{kind:'image'}},{text:'atlas product',assets,aspect:9/16}).assetId,'portrait');
assert.equal(chooseRepresentation({representation:{kind:'image',assetId:'wide'}},{text:'atlas product',assets,aspect:9/16}).assetId,'wide');
const planned=planRepresentations({scenes:[{dur:1,render_plan:{representation:{kind:'video',assetId:'clip'}}}]},{assets:[{id:'clip',kind:'video',file:'clip.webm',duration:3}],durations:[8]});
assert.ok(planned.scenes[0].render_plan.representation.mediaShot.warnings.some(w=>w.code==='media-too-short'));assert.equal(planned.scenes[0].dur,1,'measured timing must not rewrite authored duration');
const imageAsset={
  id:'demo-screen',kind:'image',file:'demo.png',width:1080,height:1920,role:'screenshot',
  anchors:[
    {id:'h1',kind:'heading',label:'Browse 418 Opus 5.5 videos',rect:{x:.08,y:.14,w:.84,h:.12}},
    {id:'card1',kind:'panel',label:'3D Remake card',rect:{x:.12,y:.38,w:.36,h:.24}},
  ]
};
const iShot=planMediaShot({},{asset:imageAsset,shotDuration:8,aspect:9/16,text:'Browse 418 Opus 5.5 videos'});
assert.ok(iShot.interaction,'image shot should plan anchor interaction');
assert.ok(iShot.interaction.zoom<=1.12,'wide heading anchor must clamp horizontal zoom <= 1.12');
assert.ok(Array.isArray(iShot.interaction.steps)&&iShot.interaction.steps.length===2);

const videoAsset={
  id:'demo-scroll',kind:'video',file:'demo.mp4',duration:12,width:1080,height:1920,role:'screen-recording',
  description:'Màn hình duyệt thư viện video 3D Remake',
  segments:[{id:'s1',from:1.0,to:5.0,label:'Browse 418 Opus 5.5 videos'}],
  anchors:[
    {id:'h1',kind:'heading',label:'Browse 418 Opus 5.5 videos',at:1.2,rect:{x:.08,y:.14,w:.84,h:.12}},
    {id:'card1',kind:'panel',label:'3D Remake card',at:4.5,rect:{x:.12,y:.38,w:.36,h:.24}},
  ]
};
const vShot=planMediaShot({},{asset:videoAsset,shotDuration:8,aspect:9/16,text:'Browse 418 Opus 5.5 videos'});
assert.equal(vShot.interaction,undefined,'video shot must play cleanly with zero overlays (interaction omitted)');
assert.ok(typeof vShot.videoInfo==='string'&&vShot.videoInfo.includes('Browse 418 Opus 5.5 videos'),'video shot must surface videoInfo for narration/labels');
console.log('Media manifest round trip, optional-invalid fields, source redaction, semantic ranking and measured shot length passed');
