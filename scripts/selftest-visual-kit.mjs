import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig, ROOT } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { storyboardPrompt, runtimeApi } from '../src/prompts.mjs';
import { staticCheck } from '../src/validate.mjs';
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const artifacts = path.join(ROOT, '.cache', 'visual-kit-review'); fs.mkdirSync(artifacts, { recursive: true });
let count = 0; const pass = s => { count++; console.log('✔ '+s); };

const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'visual-kit-')) });
const dir = path.join(cfg.projectsDir, 'probe'); fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'project.js'), `const PROJECT={title:'Kit probe',font:'Geist',dur:2,fps:30,bpm:100,captions:false,palette:{paper:'#ecf1f6',ink:'#172638',accent1:'#207c72',accent2:'#df8353'},motion:{hud:'none',captions:false}};
const SS=[0],VO=[];
function s1(t){bg('#ecf1f6');const k=V.kit;if(!k)throw new Error('Visual kit missing');
const s=k.studio('s',{span:6});s.scene.add(k.ground('g',{size:30}),k.chip('c'));
k.chip('c').rotation.y=t*.3;k.render(s);}
const SCENES=[{dur:2,draw:s1}];function score(K){}`);
const srv = await startStaticServer(cfg); let browser;
try {
  browser = await launchBrowser(cfg);
  const page = await browser.newPage();
  await page.goto(pageUrl(srv.base, 'probe', { w: 640, h: 360, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error);
  assert.equal(await page.evaluate(() => window.__error || null), null);
  assert.equal(await page.evaluate(() => typeof window.__p.studio.kit?.studio), 'function');
  const frame = await page.evaluate(() => window.__frame(20, true));
  assert.ok(frame.length > 1000);
  pass('Visual kit exposed and draws through the real player');
  const state = await page.evaluate(() => {
    const V = window.__p.studio, s = V.kit.studio('s');
    return { shadow: !!s.keyLight.shadow.map, shadows: V.gl.shadowMap.enabled, aces: V.gl.toneMapping === V.THREE.ACESFilmicToneMapping,
      color: V.kit.chip('c').userData.parts.board.material.color.getHexString() };
  });
  assert.deepEqual(state, { shadow: true, shadows: true, aces: true, color: '207c72' });
  await page.evaluate(() => { window.__p.studio.kit.studio('s').renderOptions.shadows = false; });
  const noShadow = await page.evaluate(() => window.__frame(20, true));
  if (hash(frame) === hash(noShadow)) {
    console.log('Shadow diagnostic', await page.evaluate(() => ({errors:window.__p.errors,info:window.__p.studio.gl.info.render})));
    fs.writeFileSync(path.join(artifacts,'shadow-diagnostic.png'),Buffer.from(frame,'base64'));
  }
  assert.notEqual(hash(frame), hash(noShadow), 'Real shadows must change rendered pixels');
  await page.evaluate(() => { window.__p.studio.kit.studio('s').renderOptions.shadows = true; });
  assert.equal(hash(frame), hash(await page.evaluate(() => window.__frame(20, true))));
  pass('Directional shadows affect real pixels; palette and ACES apply');
  const baseline = await page.evaluate(() => ({ ...window.__p.studio.gl.info.memory }));
  for (const i of [45, 3, 31, 59, 20]) await page.evaluate(i => window.__frame(i, true), i);
  assert.equal(hash(frame), hash(await page.evaluate(() => window.__frame(20, true))));
  assert.deepEqual(await page.evaluate(() => ({ ...window.__p.studio.gl.info.memory })), baseline);
  const isolation = await page.evaluate(() => {
    const V = window.__p.studio, s = V.kit.studio('s'); V.render3D(s.scene, s.camera);
    const legacy = !V.gl.shadowMap.enabled && V.gl.toneMapping === V.THREE.NoToneMapping && V.gl.toneMappingExposure === 1;
    V.kit.render(s); return legacy && V.gl.shadowMap.enabled && V.gl.toneMapping === V.THREE.ACESFilmicToneMapping;
  });
  assert.equal(isolation, true);
  pass('Backward seeks reproduce bytes; resources stay stable; legacy renderer settings reset');
  const variant = await page.evaluate(() => {
    const V=window.__p.studio,k=V.kit,s=k.studio('s'),original=k.chip('c');
    const blue=k.chip('blue',{theme:{accent:'#385aed',metal:'#b5caff'}}); blue.rotation.copy(original.rotation);
    s.scene.add(blue); original.visible=false; window.__frame(20,true);
    const image=window.__p.canvas.toDataURL(); original.visible=true; blue.visible=false;
    return image.slice(22);
  });
  assert.notEqual(hash(variant),hash(frame));
  const caster = await page.evaluate(() => { const k=window.__p.studio.kit; const box=new window.__p.studio.THREE.Box3().setFromObject(k.chip('c'));return box.min.y; });
  assert.ok(Math.abs(caster)<.001); pass('Alternate material theme changes real pixels; model rests on ground');
  const handles = await page.evaluate(() => {
    const k = window.__p.studio.kit, p = k.phone('p'), gpu = k.chip('gpu', { variant: 'gpu', theme: { accent: '#f08822' } }), servers = k.servers('rack');
    return { phone: !!p.userData.parts.screen, fans: !!gpu.userData.parts.fanLeft && !!gpu.userData.parts.fanRight,
      led: !!servers.userData.parts['led0-0'], color: gpu.userData.parts.board.material.color.getHexString(), cached: p === k.phone('p') };
  });
  assert.deepEqual(handles, { phone: true, fans: true, led: true, color: 'f08822', cached: true });
  /* B: khối mới + transform đầy đủ + vật liệu dùng chung + rig đèn cho scene tự dựng. */
  const kitB = await page.evaluate(() => {
    const k = window.__p.studio.kit;
    const lap = k.laptop('lap'), tile = k.tile('tile', { w: 2, h: 1.2 }), row = k.statRow ? 'fn' : null;
    lap.userData.parts.lid.rotation.x = -.5;
    const a = k.chip('shared-a', { position: [-2, 0, 0] }), b = k.chip('shared-b', { position: [2, 0, 0] });
    const shared = a.userData.parts.board.material === b.userData.parts.board.material;
    const scaled = k.chip('scaled', { scale: [1, 2, .5] }), rotated = k.phone('rot', { rotation: [0, 1, 0] });
    const scene = new window.__p.studio.THREE.Scene(), rig = k.lights('rig', scene, { shadowSize: 512 });
    const errs = [];
    for (const f of [() => k.laptop('bad', { scale: [1, 0, 1] }), () => k.phone('bad2', { rotation: [0, 1] }), () => k.tile('bad3', { w: -1 })])
      try { f(); } catch (e) { errs.push(e.message); }
    return { lid: !!lap.userData.parts.lid && !!lap.userData.parts.screen, face: !!tile.userData.parts.face,
      row, shared, scale: scaled.scale.toArray(), rot: +rotated.rotation.y.toFixed(3),
      lights: !!rig.keyLight && rig.keyLight.castShadow, errs: errs.length };
  });
  assert.deepEqual(kitB, { lid: true, face: true, row: 'fn', shared: true, scale: [1, 2, .5], rot: 1, lights: true, errs: 3 });
  pass('New laptop/tile/statRow blocks, full transforms, shared materials and a reusable lighting rig');
  const validation = await page.evaluate(() => {
    const k = window.__p.studio.kit, errors = [];
    for (const f of [() => k.bars({data:[{value:NaN}]}), () => k.lineChart({data:[]}), () => k.flow({nodes:[{id:'a',x:.5,y:.5}],edges:[{from:'a',to:'b'}]}), () => k.connector({from:[0,0],to:[1,Infinity]}), () => k.studio('invalid',{shadowSize:8192})]) {
      try { f(); } catch(e) { errors.push(e.message); }
    } return errors;
  });
  assert.equal(validation.length, 5); pass('Detailed object handles, keyed caching, theme overrides and invalid input checks');
  const chart = await page.evaluate(() => {
    const V = window.__p.studio, R = V.R, original = R.txt, calls=[];
    R.txt = (...args) => { calls.push(args.slice(0,4)); return original(...args); };
    try { R.bg('#ffffff'); V.kit.bars({x:0,y:0,w:640,h:360,data:[{label:'Âm',value:-10},{label:'Dương',value:20}]}); }
    finally { R.txt=original; }
    return { calls, positive: [...R.ctx.getImageData(480,170,1,1).data], negative: [...R.ctx.getImageData(250,280,1,1).data] };
  });
  assert.ok(chart.calls.some(a => a[0] === '-10') && chart.calls.some(a => a[0] === '20'));
  assert.ok(chart.calls.some(a => a[0] === 'Âm'));
  assert.notDeepEqual(chart.positive, [255,255,255,255]); assert.notDeepEqual(chart.negative, [255,255,255,255]);
  pass('Signed charts render both sides of zero and expose Vietnamese labels through R.txt');
  // Free resources, including light-owned shadow render targets, with real WebGL allocations.
  const disposal = await page.evaluate(() => {
    const V = window.__p.studio; let shadows=0, geometries=0;
    V.kit.studio('s').keyLight.shadow.map.addEventListener('dispose', () => shadows++);
    const geo = V.kit.chip('c').userData.parts.board.geometry; geo.addEventListener('dispose', () => geometries++);
    V.dispose(); return { shadows, geometries, cache: V.cache.size };
  });
  assert.deepEqual(disposal, { shadows:1, geometries:1, cache:0 }); pass('Shared scene/model resources and shadow maps dispose exactly once');
  await page.close();
  const example=fs.readFileSync(path.join(ROOT,'examples','visual-kit-project.js'),'utf8');
  assert.deepEqual(staticCheck(example),[]);
  fs.writeFileSync(path.join(dir,'project.js'),example);
  const demo = await browser.newPage(), consoleErrors = []; demo.on('pageerror', e => consoleErrors.push(e.message));
  await demo.goto(pageUrl(srv.base, 'probe', { w:960,h:540,notl:1 }));
  await demo.waitForFunction(() => window.__ready || window.__error); assert.equal(await demo.evaluate(() => window.__error || null),null);
  for (const [i, name] of [[45,'hardware'],[135,'devices'],[225,'charts'],[315,'interfaces']]) {
    const f = await demo.evaluate(i => window.__frame(i,true),i); await demo.evaluate(() => window.__frame(8,true));
    assert.equal(hash(f),hash(await demo.evaluate(i => window.__frame(i,true),i)));
    fs.writeFileSync(path.join(artifacts,name+'.png'),Buffer.from(f,'base64'));
  }
  const usage=await demo.evaluate(() => window.__p.studio.info());
  assert.ok(usage.engines.includes('three') && usage.engines.includes('canvas2d'));
  assert.deepEqual(await demo.evaluate(() => window.__p.errors),[]); assert.deepEqual(consoleErrors,[]);
  pass('All components render in a four-scene showcase with deterministic scene changes');
  await demo.close();
  const portrait = await browser.newPage(); await portrait.goto(pageUrl(srv.base,'probe',{w:360,h:640,notl:1}));
  await portrait.waitForFunction(() => window.__ready || window.__error); assert.equal(await portrait.evaluate(() => window.__error||null),null);
  await portrait.evaluate(() => window.__frame(135,true));
  const aspect = await portrait.evaluate(() => { const V=window.__p.studio,s=V.kit.studio('devices'); return (s.camera.right-s.camera.left)/(s.camera.top-s.camera.bottom); });
  assert.ok(Math.abs(aspect-.8*360/(.63*640))<1e-8);
  assert.deepEqual(await portrait.evaluate(() => window.__p.errors),[]); await portrait.close();
  pass('Portrait rendering updates orthographic aspect without stretching');
  assert.ok(storyboardPrompt({brief:'test'}).includes('V.kit'));
  assert.ok(runtimeApi().includes('kit.servers') && runtimeApi().includes('kit.lineChart'));
  /* Tài liệu kit nằm trong studio-api.md, và đường có audio plan (mọi project thật) phải thấy đủ. */
  for (const name of ['kit.laptop', 'kit.tile', 'kit.lights', 'kit.statRow', 'kit.progress'])
    assert.ok(runtimeApi(true).includes(name), `managed prompt thiếu ${name}`);
  assert.match(storyboardPrompt({ brief: 'test' }), /16 thành phần/);
  pass('Planner and code generator receive exact component API names');
  console.log(`${count} visual-kit checks passed. Review PNGs: ${artifacts}`);
} finally { await browser?.close(); await srv.close(); fs.rmSync(cfg.projectsDir, { recursive: true, force: true }); }
