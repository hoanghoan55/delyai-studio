import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer } from '../src/browser.mjs';
import { sceneSetupDiagnostics, normalizeSceneSetupCode } from '../src/scene-setup-diagnostics.mjs';
import { assembleChunks, buildProgressiveBody } from '../src/codegen.mjs';
import { CODEGEN_SYSTEM, codegenPrompt } from '../src/prompts.mjs';
import { staticCheck, validateProject } from '../src/validate.mjs';

const good = `function setup1(V){V.kit.ui('intro-card',{type:'app',title:'Intro'});}
function s1(t){V.kit.drawUI('intro-card',{progress:t});}
function setup8(V){V.kit.ui('close-card',{type:'code',title:'Close'});}
function s8(t){V.kit.drawUI('close-card',{progress:t});}`;
assert.deepEqual(sceneSetupDiagnostics(good), []);

const wrongUnitApi = `const PROJECT={scenes:[]}; const SCENES=[]; function score(K){return 0;}
function setup(V){} function s1(t){R.line(0,0,R.U(3),1);} // ${'.'.repeat(220)}`;
assert.ok(staticCheck(wrongUnitApi).some(error => error.includes('R.U là số đơn vị') && error.includes('không phải hàm')),
  'static preflight catches the exact runtime failure without opening Chromium');
const validUnitApi = wrongUnitApi.replace('R.U(3)', 'R.U * 3');
assert.ok(!staticCheck(validUnitApi).some(error => error.includes('R.U là số đơn vị')),
  'numeric frame-unit scaling remains valid');
const commentOnly = wrongUnitApi.replace('R.U(3)', 'R.U * 3 // R.U(3) was a bad call');
assert.ok(!staticCheck(commentOnly).some(error => error.includes('R.U là số đơn vị')),
  'comments do not trigger the runtime API diagnostic');

const bad = `function setup1(V){V.kit.ui('intro-card',{});}
function s1(t){V.kit.ui('intro-card',{type:'app'});V.kit.drawUI('intro-card',{});}
function setup8(V){V.kit.ui('close-card',{});V.kit.ui('close-card',{});}
function s8(t){V.kit.drawUI('missing-card',{});V.kit.drawUI('intro-card',{});}`;
const issues = sceneSetupDiagnostics(bad);
assert.ok(issues.some(issue => /không gọi V\.kit\.ui trong draw/.test(issue)));
assert.ok(issues.some(issue => /trùng UI key/.test(issue)));
assert.ok(issues.some(issue => /chưa được đăng ký/.test(issue)));
assert.ok(issues.some(issue => /không thuộc setup chung hoặc setup8/.test(issue)));
const project = `/* ${'contract '.repeat(30)} */\nconst PROJECT={audioPlan:{events:[]}};const SS=[0];\nfunction setup1(V){}\nfunction s1(t){V.kit.ui('bad-key',{});V.kit.drawUI('bad-key',{});}\nconst SCENES=[{dur:1,draw:s1}];`;
assert.ok(staticCheck(project).some(issue => /không gọi V\.kit\.ui trong draw/.test(issue)), 'staticCheck blocks before Chromium');

const prompt = codegenPrompt({ sb: { title:'UI contract', scenes: [] }, tl: { scenes: [], vo: [], duration:1, bpm:120, bar:.5 } });
assert.match(prompt, /V\.kit\.ui\(key,spec\) exactly once from setup/);
assert.match(prompt, /Only declare engines the scene really renders/);
assert.match(CODEGEN_SYSTEM, /R\.U là số đơn vị.*không phải hàm/s);

// Async SVG / image / logo setup diagnostics (prevents "Asset not prepared" runtime failures)
assert.deepEqual(sceneSetupDiagnostics(`
  function setup7(V){V.svg('s7-glass-ball','<svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="80"/></svg>');}
  function s7(t){V.drawSVG('s7-glass-ball',{x:0,y:0,w:100,h:100});}
`), []);

assert.deepEqual(sceneSetupDiagnostics(`
  function setup(V){for(let i=0;i<4;i++)V.svg(\`p-\${i}\`,'<svg/>');}
  function s1(t){const idx=0;V.drawSVG(\`p-\${idx}\`,{x:0,y:0,w:50,h:50});}
`), []);

const badSvgCode = `
  function setup1(V){V.svg('dup-svg','<svg/>');}
  function setup2(V){V.svg('dup-svg','<svg/>');}
  function s7(t){
    V.svg('late-svg','<svg/>');
    V.image('late-img','a.png');
    V.logo('late-logo','google');
    V.drawSVG('s7-glass-ball',{x:0,y:0,w:100,h:100});
    V.drawImage('missing-img',{x:0,y:0,w:100,h:100});
  }
`;
const svgIssues = sceneSetupDiagnostics(badSvgCode);
assert.ok(svgIssues.some(i => /không gọi V\.svg trong draw/.test(i)), 'must catch V.svg inside draw(t)');
assert.ok(svgIssues.some(i => /không gọi V\.image trong draw/.test(i)), 'must catch V.image inside draw(t)');
assert.ok(svgIssues.some(i => /không gọi V\.logo trong draw/.test(i)), 'must catch V.logo inside draw(t)');
assert.ok(svgIssues.some(i => /V\.drawSVG\("s7-glass-ball"\).*chưa được đăng ký bằng V\.svg/.test(i)), 'must catch unregistered V.drawSVG');
assert.ok(svgIssues.some(i => /V\.drawImage\("missing-img"\).*chưa được đăng ký/.test(i)), 'must catch unregistered V.drawImage');
assert.ok(svgIssues.some(i => /trùng SVG key "dup-svg"/.test(i)), 'must catch duplicate literal SVG key across setups');

const gpuFixture = fs.readFileSync(new URL('./fixtures/gpu-state.project.js', import.meta.url), 'utf8');
assert.ok(!staticCheck(gpuFixture).some(e => /V\.svg|V\.drawSVG|V\.image|V\.logo/.test(e)),
  'gpu-state fixture with dynamic setup SVG registration must not false-positive');

// Alias recognition in sceneSetupDiagnostics (`const K = V.kit` / `const V2 = R.V`)
const aliasedUi = `
  function setup2(V) {
    const K = V.kit;
    K.ui('s2-browser', { type: 'browser', title: 'Delyai', url: 'https://delyai.site' });
  }
  function s2(t) {
    const K = V.kit;
    K.drawUI('s2-browser', { x: 0, y: 0, w: 400, h: 300, progress: t });
    V.kit.drawUI('s2-browser', { x: 0, y: 0, w: 400, h: 300, progress: t });
  }
`;
assert.deepEqual(sceneSetupDiagnostics(aliasedUi), [], 'must recognize aliased K.ui/K.drawUI');

// Auto-healing: hoist K.ui / V.svg / V.image / V.logo out of s2(t) into setup2(V), even with pure const deps
const hoistedInput = `
  function s2(t) {
    const P = { accent: '#3fb8a6' };
    const K = V.kit;
    K.ui('s2-browser', { type: 'website', title: 'Delyai', theme: { accent: P.accent } });
    V.svg('s2-icon', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="10"/></svg>');
    V.image('s2-shot', 'media/shot.png');
    V.logo('s2-logo', 'openai');
    V.kit.drawUI('s2-browser', { x: 10, y: 10, w: 300, h: 200 });
    V.drawSVG('s2-icon', { x: 10, y: 10, w: 40, h: 40 });
  }
  const SCENES = [{ dur: 1, draw: s2 }];
`;
const hoistedOut = normalizeSceneSetupCode(hoistedInput);
assert.ok(hoistedOut.fixes.length >= 4, 'must report hoisted setup calls');
assert.match(hoistedOut.code, /function setup2\(V\)/, 'must synthesize setup2(V)');
assert.deepEqual(sceneSetupDiagnostics(hoistedOut.code), [], 'hoisted code must pass sceneSetupDiagnostics');

// Auto-healing: promote cross-scene UI key to setup(V) & synthesize missing setup2(V) for orphan drawUI
const crossAndOrphan = `
  function setup1(V) { V.kit.ui('shared-card', { type: 'app', title: 'Shared' }); }
  function s1(t) { V.kit.drawUI('shared-card', { x: 0, y: 0, w: 200, h: 150 }); }
  function s2(t) {
    V.kit.drawUI('shared-card', { x: 0, y: 0, w: 200, h: 150 });
    V.kit.drawUI('s2-browser', { x: 20, y: 20, w: 320, h: 180 });
  }
  const SCENES = [{ dur: 1, draw: s1 }, { dur: 1, draw: s2 }];
`;
const crossOut = normalizeSceneSetupCode(crossAndOrphan, {
  sb: { title: 'Delyai Launch', scenes: [{ name: 'Hook' }, { name: 'Browser Demo', lines: [{ text: 'Xem ngay' }] }] },
});
assert.match(crossOut.code, /function setup\(V\)/, 'cross-scene key must promote to setup(V)');
assert.match(crossOut.code, /function setup2\(V\)/, 'orphan drawUI must synthesize setup2(V)');
assert.deepEqual(sceneSetupDiagnostics(crossOut.code), [], 'promoted + synthesized code must pass sceneSetupDiagnostics');

// assembleChunks & buildProgressiveBody preserve and merge function setup(V) without collisions
const mergedChunks = assembleChunks(
  [
    'function setup(V) { const K = V.kit; K.ui("s1-card", { type: "app", title: "S1" }); }\nfunction s1(t) {}\nconst SCENES=[{dur:1,draw:s1},{dur:1,draw:s2}];',
    'function setup(V) { const K = V.kit; K.ui("s2-browser", { type: "browser", title: "S2" }); }\nfunction s2(t) { V.kit.drawUI("s2-browser", { x:0, y:0, w:200, h:120 }); }',
  ],
  [{ index: 0, scenes: [0], names: ['s1'] }, { index: 1, scenes: [1], names: ['s2'] }],
  { sharedKit: 'function setup(V) { const K = V.kit; K.svgRig("hero", "<svg/>"); }' },
);
assert.equal((mergedChunks.match(/\bfunction\s+setup\s*\(/g) || []).length, 1, 'must merge into one setup(V)');
assert.ok(mergedChunks.includes('svgRig("hero"') && mergedChunks.includes('"s1-card"') && mergedChunks.includes('"s2-browser"'),
  'must keep setup registrations from sharedKit, chunk 0, and chunk 1');
assert.deepEqual(sceneSetupDiagnostics(mergedChunks), [], 'merged parallel chunks must pass sceneSetupDiagnostics');

const progMerged = buildProgressiveBody({
  chunkBuffers: [
    'function setup(V) { const K = V.kit; K.ui("s1-card", { type: "app", title: "S1" }); }\nfunction s1(t) {}',
    'function setup(V) { const K = V.kit; K.ui("s2-browser", { type: "browser", title: "S2" }); }\nfunction s2(t) {}',
  ],
  chunks: [{ index: 0, scenes: [0], names: ['s1'] }, { index: 1, scenes: [1], names: ['s2'] }],
  tl: { scenes: [{ dur: 1 }, { dur: 1 }] },
  sb: { title: 'Prog', scenes: [{ name: 'A' }, { name: 'B' }] },
});
assert.ok(progMerged?.body.includes('"s1-card"') && progMerged?.body.includes('"s2-browser"'), 'buildProgressiveBody must retain setup(V) from all chunks');

// Real Chromium validateProject check: story_chronicle ('svg') & launch_minimal ('html', 'd3') & UI type synonym + arrow setup2
const vCfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'scene-setup-val-')) });
const vSrv = await startStaticServer(vCfg);
const vBrowser = await launchBrowser(vCfg);
try {
  const dir1 = path.join(vCfg.projectsDir, 'kit-engines-ok');
  fs.mkdirSync(dir1, { recursive: true });
  const okProj = `const PROJECT={title:'Kit Engines',font:'Be Vietnam Pro',dur:3,fps:30,captions:false,palette:{paper:'#f3f4f1',ink:'#0f1012',accent1:'#3fb8a6'},motion:{version:3,hud:'none'},renderPlans:[{engines:['svg']},{engines:['html']},{engines:['d3']}],audioPlan:{events:[]}};
const SS=[0,1,2],VO=[];
const setup2 = (V) => { const K = V.kit; K.ui('s2-site', { type: 'website', title: 'Delyai', url: 'https://delyai.site', body: 'Auto video studio' }); };
function s1(t){ V.kit.storyBackdrop({tone:'sky',t}); V.kit.placeDateTitle({place:'Hà Nội',year:'2026',x:W*.1,y:H*.2,progress:1}); }
function s2(t){ V.kit.launchBackdrop({tone:'light'}); V.kit.drawUI('s2-site',{x:W*.1,y:H*.2,w:W*.8,h:H*.6,progress:1}); }
function s3(t){ V.kit.launchBackdrop({tone:'light'}); V.kit.benchmarkBars({x:W*.15,y:H*.2,w:W*.7,h:H*.55,data:[{label:'Delyai',value:98,highlight:true},{label:'Old',value:40}],progress:1}); }
const SCENES=[{dur:1,engines:['svg'],draw:s1},{dur:1,engines:['html'],draw:s2},{dur:1,engines:['d3'],draw:s3}];`;
  fs.writeFileSync(path.join(dir1, 'project.js'), okProj);
  const vRep = await validateProject(vCfg, 'kit-engines-ok', { base: vSrv.base, browser: vBrowser, fast: true });
  assert.equal(vRep.ok, true, `Kit engine satisfaction failed: ${JSON.stringify(vRep.errors)}`);
} finally {
  await vBrowser.close().catch(() => {});
  await vSrv.close().catch(() => {});
  fs.rmSync(vCfg.projectsDir, { recursive: true, force: true });
}

// V.model diagnostics, hoist + auto-synthesis (Pass 5), and assembleChunks deduplication
const modelBroken = `function s1(t){ V.model('rocket'); V.kit.model('hero', 'rocket', { size: 2 }); }
function s2(t){ const K = V.kit; K.model('core', 'ai-core', { size: 2 }); }
const SCENES=[{dur:1,draw:s1},{dur:1,draw:s2}];`;
const modelIssues = sceneSetupDiagnostics(modelBroken);
assert.ok(modelIssues.some(m => m.includes('s1: không gọi V.model trong draw(t)')), `Expected V.model in draw issue, got: ${JSON.stringify(modelIssues)}`);
assert.ok(modelIssues.some(m => m.includes('V.kit.model tham chiếu "ai-core"')), `Expected orphan V.kit.model issue, got: ${JSON.stringify(modelIssues)}`);
const modelHealed = normalizeSceneSetupCode(modelBroken);
assert.ok(modelHealed.fixes.includes('hoist:s1:model:rocket'), `Expected hoist fix, got: ${JSON.stringify(modelHealed.fixes)}`);
assert.ok(modelHealed.fixes.includes('synthesize_model:setup2:ai-core'), `Expected synthesize_model fix, got: ${JSON.stringify(modelHealed.fixes)}`);
assert.deepEqual(sceneSetupDiagnostics(modelHealed.code), [], `Healed V.model code still has issues: ${JSON.stringify(sceneSetupDiagnostics(modelHealed.code))}`);

const modelChunks = assembleChunks([
  'function setup(V){ V.model("rocket"); }\nfunction s1(t){ V.kit.model("hero", "rocket", { size: 2 }); }\nconst SCENES=[{dur:1,draw:s1},{dur:1,draw:s2}];',
  'function setup(V){ V.model("rocket"); V.model("trophy"); }\nfunction s2(t){ V.kit.model("cup", "trophy", { size: 1.8 }); }',
], [
  { index: 0, scenes: [0], names: ['s1'] },
  { index: 1, scenes: [1], names: ['s2'] },
], { tl: { scenes: [{ dur: 1 }, { dur: 1 }] } });
assert.equal((modelChunks.match(/V\.model\("rocket"\)/g) || []).length, 1, 'assembleChunks must deduplicate repeated V.model("rocket")');
assert.ok(modelChunks.includes('V.model("trophy")'), 'assembleChunks must preserve V.model("trophy") from chunk 1');

console.log('Scene setup/runtime API contracts catch invalid code before Chromium and codegen documents the safe APIs');
