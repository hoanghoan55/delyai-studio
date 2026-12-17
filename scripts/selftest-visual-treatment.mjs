import assert from 'node:assert/strict';
import { chooseVisualTreatment } from '../src/visual-treatment.mjs';
import { planMediaShot, captureActionTime } from '../src/media-shot-plan.mjs';
import { normalizeVisualAssetMetadata } from '../src/visual-asset-metadata.mjs';
import { chooseRepresentation } from '../src/representation.mjs';
import {visualQualityApi, codegenPrompt} from '../src/prompts.mjs';
assert.deepEqual(chooseVisualTreatment({contentType:'code',visibleEvent:'highlight import'},{kind:'html',aspect:9/16}),
  {version:1,family:'ui',variant:'code',layout:'stack',focus:'highlight import'});
assert.equal(chooseVisualTreatment({}, {kind:'three'}),null);
assert.equal(chooseVisualTreatment({chartType:'line'}, {kind:'d3'}).variant,'line');
assert.equal(chooseVisualTreatment({treatment:{variant:'donut',family:'chart'}},{kind:'html'}).variant,'browser');
assert.equal(chooseRepresentation({contentType:'ui'},{aspect:9/16}).treatment.layout,'stack');
const asset={id:'web',kind:'image',width:2560,height:1440,role:'screenshot'};
assert.equal(planMediaShot({}, {asset,shotDuration:5,aspect:9/16}).fit,'contain');
const shot=planMediaShot({}, {asset:{id:'v',kind:'video',duration:3},shotDuration:8});
assert.equal(shot.loop,false);assert.ok(shot.warnings.some(w=>w.code==='media-too-short'));
assert.equal(captureActionTime({at:2},{in:1,out:3,rate:1.25}),.8);
assert.equal(captureActionTime({at:4},{in:1,out:3}),null);
const meta=normalizeVisualAssetMetadata({sourceURL:'https://example.com/?token=secret',focalPoint:{x:Infinity,y:.5},focalRect:{x:0,y:0,w:2,h:1}});
assert.ok(!meta.metadata.sourceURL.includes('secret'));assert.equal(meta.warnings.length,2);
const api=visualQualityApi({scenes:[{render_plan:{engines:['html']}}]});assert.ok(api.includes('V.kit.drawUI'));assert.ok(!api.includes('V.drawChart'));
assert.ok(api.includes('build the base panel with V.kit.ui'));assert.ok(api.includes('relative to W/H'));
assert.equal(visualQualityApi({scenes:[{render_plan:{engines:['three']}}]}),'');
const treatmentPrompt = codegenPrompt({
  sb:{title:'probe',creative:{},scenes:[{
    name:'UI',visual:'app',lines:[{x:'một'}],
    render_plan:{engines:['html'],representation:{treatment:{family:'ui',variant:'browser',layout:'stack',focus:'giá mới'}}}
  }]},
  tl:{scenes:[{start:0,dur:5}],vo:[{t:.2,d:2,x:'một'}],duration:5,fps:30},header:'',format:'youtube'
});
assert.ok(treatmentPrompt.includes('Mẫu trình bày: ui/browser'));
assert.ok(treatmentPrompt.includes('nhấn: giá mới'));
assert.ok(treatmentPrompt.includes('V.kit.drawUI'));
console.log('Visual treatment, metadata and shot timing checks passed');
