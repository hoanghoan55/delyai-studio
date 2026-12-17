import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { loadConfig, ROOT } from '../src/config.mjs';
import { normalizeStoryboard, Agent } from '../src/agent.mjs';
import { buildTimeline } from '../src/timeline.mjs';
import { storyboardPrompt, codegenPrompt } from '../src/prompts.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { staticCheck, validateProject } from '../src/validate.mjs';
import { renderProject } from '../src/render.mjs';
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
let count = 0; const pass = s => { count++; console.log('✔ ' + s); };
const localTimeline = `const PROJECT={audioPlan:{}};
function s1(t){const m={alpha:0};const tl=V.timeline('hidden',()=>{
 const anim=V.gsap.timeline({paused:true});anim.to(m,{alpha:1,duration:1});return anim;
});tl.seek(t);ctx.globalAlpha=m.alpha;ctx.fillRect(20,20,80,60);}
const SCENES=[{dur:2,draw:s1}];`;
assert.ok(staticCheck(localTimeline).some(e => /target m.*tạo lại/.test(e)));
pass('Chặn state tạo lại mỗi frame khi dùng V.timeline, trước khi xuất cảnh bị ẩn');
const brief = { title: 'Thơ về mưa', font: 'Geist', style_id: 'watercolor-poetry-custom', style_name: 'Mưa mực',
  creative: { genre: 'thơ thị giác', narrative: 'nhìn mưa rồi hòa tan chữ', narration: 'none', ending: 'loop' },
  motion: { captions: false }, scenes: [{ name: 'Mưa', dur: 15, lines: [], render_plan: { engines: ['shader', 'svg'], animation: 'GSAP seek' } }] };
const sb = normalizeStoryboard(brief, { fonts: ['Geist'], language: 'vi' });
assert.equal(sb.style_id, brief.style_id); assert.equal(sb.creative.genre, 'thơ thị giác'); assert.equal(sb.motion.version, 3);
assert.deepEqual(sb.scenes[0].render_plan.engines, ['shader', 'svg']); assert.equal(sb.scenes[0].lines.length, 0);
pass('Concept tự do, 1 cảnh không thoại, genre và engine được giữ qua normalize');
const prompt = storyboardPrompt({ brief: 'thơ mưa', duration: 15 });
assert.ok(prompt.includes('Three.js') && prompt.includes('narration') && !prompt.includes('chọn MỘT `style_id` thật'));
pass('Prompt không đóng style hoặc ép hook/CTA');
const voiceScenes = [{ name: 'a', dur: 4, lead: .1, tail: .2, lines: [{ text: 'a', say: 'a', d: 3.2, file: 'a.wav' }] },
  { name: 'silent', dur: 3, lines: [] }, { name: 'b', dur: 8, lead: .1, tail: .2, lines: [{ text: 'b', say: 'b', d: 5.2, file: 'b.wav' }] }];
for (const target of [10, 15, 21]) {
  const tl = buildTimeline({ scenes: voiceScenes, target, timing: 'free', fps: 30 });
  assert.equal(tl.duration, target); assert.equal(Math.round(tl.scenes.reduce((n, s) => n + s.dur, 0) * 30), target * 30);
  for (const vo of tl.vo) assert.ok(vo.t + vo.d <= tl.scenes[vo.scene].start + tl.scenes[vo.scene].dur + .0001);
}
const over = buildTimeline({ scenes: voiceScenes, target: 5, timing: 'free' });
assert.ok(over.duration > 5); assert.equal(over.vo[1].d, 5.2); pass('Timeline khớp giây yêu cầu, chứa cảnh im; lời dài được báo vượt thay vì cắt');
const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-')) });
const id = 'probe', dir = path.join(cfg.projectsDir, id); fs.mkdirSync(dir);
const code = `const PROJECT={title:'Probe',font:'Geist',dur:2,fps:30,bpm:100,captions:false,motion:{version:3,hud:'none'},renderPlans:[{engines:['three','svg','shader','image'],animation:'GSAP'}]};
const SS=[0],VO=[];
function setup1(V){V.svg('mark','<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#00ff00"/></svg>');V.image('photo','asset.png');}
function s1(t){
 const rig=V.object('rig',T=>{const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,1,.1,20);camera.position.z=3;
 const mesh=new T.Mesh(new T.BoxGeometry(.8,.8,.8),new T.MeshBasicMaterial({color:0xff6600}));scene.add(mesh);return {scene,camera,mesh,state:{x:-.45}};});
 V.seek('move',t,tl=>tl.fromTo(rig.state,{x:-.45},{x:.45,duration:2,ease:'none'},0));
 rig.mesh.position.x=rig.state.x;rig.mesh.rotation.y=t*.7;
 const field=V.shader('field','uniform float uTime; varying vec2 vUv; void main(){gl_FragColor=vec4(.05,.08,.12,1.);}');
 V.renderShader(field,t);V.render3D(rig.scene,rig.camera);V.drawSVG('mark',{x:12,y:12,w:40,h:40});V.drawSVG('mark',{x:12,y:12,w:40,h:t===0?0:40});V.drawImage('photo',{x:60,y:12,w:20,h:20});
 const card=V.animate('card',t,()=>({opacity:0}),(tl,m)=>tl.fromTo(m,{opacity:0},{opacity:1,duration:.2,ease:'none'},0));
 ctx.save();ctx.globalAlpha=card.opacity;ctx.fillStyle='#22ccff';ctx.fillRect(260,130,40,30);ctx.restore();
}const SCENES=[{dur:2,draw:s1}];function score(K){K.pluck(0,220,.5,.04);}`;
assert.deepEqual(staticCheck(code), []); fs.writeFileSync(path.join(dir, 'project.js'), code);
fs.writeFileSync(path.join(dir, 'asset.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=', 'base64'));
const srv = await startStaticServer(cfg), browser = await launchBrowser(cfg);
try {
  const page = await browser.newPage(); await page.goto(pageUrl(srv.base, id, { w: 320, h: 180, notl: 1 }));
  await page.waitForFunction(() => window.__ready || window.__error);
  assert.equal(await page.evaluate(() => window.__error || null), null);
  const first = await page.evaluate(() => window.__frame(21, true));
  const green = await page.evaluate(() => [...window.__p.canvas.getContext('2d').getImageData(20,20,1,1).data]);
  assert.deepEqual(green, [0,255,0,255]);
  const meshPixel = await page.evaluate(() => [...window.__p.canvas.getContext('2d').getImageData(160,90,1,1).data]);
  assert.ok(meshPixel[0] > 220 && meshPixel[1] > 50 && meshPixel[2] < 30, 'The orange WebGL mesh must be visible: ' + meshPixel);
  const info = await page.evaluate(() => window.__info().studio);
  assert.equal(info.webgl, true); assert.ok(info.threeRevision && info.gsapVersion && info.svgAssets === 1);
  const factoryCheck = await page.evaluate(() => {
    const V=window.__p.studio, state={alpha:0}; let returned, error='';
    try { V.timeline('wrong-factory',()=>{
      returned=V.gsap.timeline({paused:true}).to(state,{alpha:1,duration:1});return returned;
    }); } catch(e) { error=e.message; }
    const rejected=!V.timelines.has('wrong-factory') && !returned.parent;
    // A failed construction must allow retry; returning the supplied timeline is valid.
    const recovered=V.timeline('wrong-factory',tl=>tl.fromTo(state,{alpha:0},{alpha:1,duration:1,ease:'none'}));
    recovered.totalTime(.5,true);
    const animate=t=>V.animate('visible-card',t,()=>({alpha:0}),
      (tl,m)=>tl.fromTo(m,{alpha:0},{alpha:1,duration:1,ease:'none'}));
    const p=window.__p, ctx=p.canvas.getContext('2d');
    const pixel=t=>{ctx.clearRect(0,0,320,180);ctx.fillStyle='#ffffff';ctx.globalAlpha=animate(t).alpha;ctx.fillRect(20,20,80,60);ctx.globalAlpha=1;return [...ctx.getImageData(40,40,1,1).data];};
    const direct=pixel(.8);for(let f=0;f<=24;f++)pixel(f/30);const sequential=pixel(.8);
    const earlier=pixel(.2), reverse=pixel(.8);
    return {error,rejected,recoveredAlpha:state.alpha,direct,sequential,earlier,reverse};
  });
  assert.match(factoryCheck.error,/V\.timeline.*supplied timeline.*V\.animate/);
  assert.equal(factoryCheck.rejected,true);assert.equal(factoryCheck.recoveredAlpha,.5);
  assert.deepEqual(factoryCheck.direct,factoryCheck.sequential);assert.deepEqual(factoryCheck.direct,factoryCheck.reverse);
  assert.ok(factoryCheck.direct[0]>190 && factoryCheck.earlier[0]<60,JSON.stringify(factoryCheck));
  pass('Timeline sai factory báo lỗi và dọn sạch; V.animate giữ hình qua render tuần tự và seek ngược');
  const x = await page.evaluate(() => window.__p.studio.cache.get('rig').state.x);
  assert.ok(Math.abs(x - (-.45 + .9 * .35)) < .00001);
  await page.evaluate(() => window.__frame(55, true));
  assert.equal(hash(first), hash(await page.evaluate(() => window.__frame(21, true))));
  assert.notEqual(hash(first), hash(await page.evaluate(() => window.__frame(40, true))));
  const a = hash(await page.evaluate(() => window.__frame(32, true, 3, .5)));
  await page.evaluate(() => window.__frame(5, true));
  assert.equal(a, hash(await page.evaluate(() => window.__frame(32, true, 3, .5))));
  pass('WebGL/GSAP thật, SVG có pixel, ảnh local; seek ngược và temporal sampling lặp lại đúng byte');
  const bad = await page.evaluate(() => { try { window.__p.studio.svg('bad','<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'); return false; } catch { return true; } });
  assert.equal(bad, true);
  const quoted = await page.evaluate(async () => { const V = window.__p.studio;
    V.svg('quoted', `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><defs><linearGradient id="paint"><stop stop-color="#ff0000"/></linearGradient></defs><rect width="10" height="10" fill="url('#paint')"/></svg>`);
    await V.prepare(); return V.vectors.get('quoted').naturalWidth;
  }); assert.equal(quoted,10); pass('SVG không chạy script hoặc tải nội dung bên ngoài');
  const normalizedSvg = await page.evaluate(async () => { const V = window.__p.studio;
    V.svg('vb-only', '<svg viewBox="0 0 320 200"><circle cx="160" cy="100" r="80" fill="#ff00aa"/></svg>');
    V.svg('pct-dims', '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 240 160"><rect width="240" height="160" fill="#00ffaa"/></svg>');
    await V.prepare();
    V.drawSVG('vb-only', { x: 0, y: 0, w: 80, h: 50 });
    return {
      vb: { w: V.vectors.get('vb-only').naturalWidth, h: V.vectors.get('vb-only').naturalHeight },
      pct: { w: V.vectors.get('pct-dims').naturalWidth, h: V.vectors.get('pct-dims').naturalHeight },
    };
  });
  assert.deepEqual(normalizedSvg, { vb: { w: 320, h: 200 }, pct: { w: 240, h: 160 } });
  pass('SVG thiếu xmlns/width/height hoặc dùng 100% được chuẩn hóa tự động từ viewBox');
  const badShader = await page.evaluate(() => {
    try { const rig = window.__p.studio.shader('broken', 'void main(){ INVALID_SHADER_CODE }'); window.__p.studio.renderShader(rig,0); return ''; }
    catch (e) { return e.message; }
  });
  assert.match(badShader, /GLSL compile failed/); pass('GLSL sai cú pháp bị báo compile error, không âm thầm xuất layer trống');
  await page.close();
  const validation = await validateProject(cfg, id, { base: srv.base, browser });
  assert.equal(validation.ok, true, JSON.stringify(validation.errors)); assert.ok(validation.studio.scenes[0].actual.includes('three'));
  pass('Validator đo engine đang render, ghi revision/timeline theo cảnh');
  const wrongFactory=code.replace("V.seek('move',t,tl=>tl.fromTo(rig.state,{x:-.45},{x:.45,duration:2,ease:'none'},0));",
    "V.timeline('move',()=>V.gsap.timeline({paused:true}).fromTo(rig.state,{x:-.45},{x:.45,duration:2,ease:'none'},0)).seek(t);");
  fs.writeFileSync(path.join(dir,'project.js'),wrongFactory);
  const hidden=await validateProject(cfg,id,{base:srv.base,browser});
  assert.equal(hidden.ok,false);assert.ok(hidden.errors.some(e=>/supplied timeline/.test(e)),JSON.stringify(hidden.errors));
  pass('Validator từ chối factory trả timeline riêng ngay cả khi target đã cache');
  const fake = code.replace('V.render3D(rig.scene,rig.camera);', '').replace('V.renderShader(field,t);', "bg('#000000');");
  fs.writeFileSync(path.join(dir, 'project.js'), fake);
  const rejected = await validateProject(cfg, id, { base: srv.base, browser });
  assert.equal(rejected.ok, false); assert.ok(rejected.errors.some(e => /khai three/.test(e)));
  fs.writeFileSync(path.join(dir, 'project.js'), code); pass('Khai Three.js nhưng chỉ vẽ 2D bị validator từ chối');
  const r = await renderProject(cfg, id, { width: 320, height: 180, base: srv.base, noTimeline: true, loudnorm: false });
  assert.equal(r.frames,60); assert.equal(r.errors.length,0);
  const probe = spawnSync('ffprobe',['-v','error','-show_entries','stream=codec_name,nb_frames,pix_fmt','-of','json',r.out],{encoding:'utf8'});
  assert.equal(probe.status,0);const streams=JSON.parse(probe.stdout).streams;const video=streams.find(s=>s.codec_name==='h264');
  assert.equal(video.nb_frames,'60');assert.equal(video.pix_fmt,'yuv420p');assert.ok(streams.some(s=>s.codec_name==='aac'));
  pass('Xuất MP4 thật: WebGL + GSAP + SVG + ảnh, H.264/AAC, đủ 60 frame');
  const decoded=spawnSync(cfg.ffmpeg||'ffmpeg',['-v','error','-ss','1','-i',r.out,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
  assert.equal(decoded.status,0,String(decoded.stderr));
  const at=(145*320+280)*3, color=[...decoded.stdout.subarray(at,at+3)];
  assert.ok(color[0]<65 && color[1]>175 && color[2]>225,'Animated card must survive MP4 encoding: '+color);
  pass('Giải mã MP4: đối tượng dùng V.animate còn hiện rõ ở frame sau, không chỉ trong preview');
  // A silent brief must not contact TTS at all.
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(sb));
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ id, duration: 15, language: 'vi', status: 'storyboard' }));
  const agent = new Agent({ ...cfg, tts: { ...cfg.tts, url: 'http://127.0.0.1:1' } });
  await agent.stageVoice(id); assert.equal(agent.meta(id).status,'voice');
  agent.stageTimeline(id);assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'timeline.json'))).duration,15);
  pass('Pipeline không thoại bỏ TTS và build timeline 15s khi TTS offline');
} finally { await browser.close(); await srv.close(); fs.rmSync(cfg.projectsDir,{recursive:true,force:true}); }
console.log(`\n${count} kiểm thử Creative Studio đạt.`);
