/* Current integration contract, using local mock endpoints. v2's obsolete closed-menu assertions
   are retained in selftest-v2.mjs for historical comparison, not enforced on the v3 product. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent, resumeFrom, renderBlock } from '../src/agent.mjs';
import { loadConfig, ROOT } from '../src/config.mjs';
import { buildTools, styleOptions } from '../src/ai-tools.mjs';
import { planChunks, assembleChunks } from '../src/codegen.mjs';
import { repeatReport } from '../src/story.mjs';
import { applyPatches } from '../src/patch.mjs';
import { llm, tts, stt } from './mock-servers.mjs';
const listen = s => new Promise(r => s.listen(0,'127.0.0.1',()=>r(s.address().port)));
const [lp,tp,sp] = [await listen(llm),await listen(tts),await listen(stt)];
const cfg = loadConfig({ projectsDir:fs.mkdtempSync(path.join(os.tmpdir(),'creative-pipeline-')) });
cfg.cacheDir=path.join(cfg.projectsDir,'.cache');
cfg.router={...cfg.router,url:`http://127.0.0.1:${lp}`,key:'sk-mock',model:'mock/claude-sonnet',chatModel:'',codeModel:'',criticModel:''};
cfg.tts={...cfg.tts,url:`http://127.0.0.1:${tp}`,key:'tts-mock',voiceId:''};
cfg.deepgram={url:`http://127.0.0.1:${sp}`,key:'stt-mock',model:'nova-2',language:'vi'};
let count=0;const pass=s=>{count++;console.log('✔ '+s);};
try {
  const a=new Agent(cfg),id=a.create('Giới thiệu Claude cho lập trình viên, giúp hiểu công cụ', {duration:30,language:'vi',planningVersion:3});
  await a.generatePipeline(id);
  const dir=a.dir(id),sb=JSON.parse(fs.readFileSync(path.join(dir,'storyboard.json'))),tl=JSON.parse(fs.readFileSync(path.join(dir,'timeline.json')));
  assert.equal(sb.scenes.length,6);assert.equal(tl.vo.length,15);assert.equal(a.meta(id).validation.ok,true,JSON.stringify(a.meta(id).validation.errors));
  assert.ok(tl.vo.every(v=>v.d>0 && v.file && fs.existsSync(path.join(dir,v.file))));
  assert.ok(tl.vo.every(v=>v.syl?.length));assert.ok(fs.statSync(path.join(dir,'preview.jpg')).size>1000);
  pass('Legacy JSON vẫn qua storyboard → TTS/STT → timeline → code → browser validator/preview');
  assert.deepEqual(styleOptions(a,id),[]); // no automatic keyword pin
  const original=a.currentBody(id);await a.edit(id,'Đổi dòng by Anthropic thành bản đã chỉnh sửa');
  assert.notEqual(a.currentBody(id),original);assert.equal(a.meta(id).validation.ok,true);
  pass('Sửa project cũ vẫn giữ header/timeline và validate được');
  assert.equal(resumeFrom({status:'created'},()=>false),'storyboard');
  assert.ok(renderBlock({validation:{ok:false,errors:['x']}}));
  const parts=['function setup2(V){V.svg("x","svg");}\nfunction s2(t){}\nconst SCENES=[{dur:1,draw:s1},{dur:1,draw:s2}];function s1(t){}',
    'function setup2(V){V.svg("s2","svg");}\nfunction s2(t){bg("#000000");}'];
  const joined=assembleChunks(parts,[{names:['s1']},{names:['s2']}]);
  assert.equal((joined.match(/function s2\(/g)||[]).length,1);assert.equal((joined.match(/function setup2\(/g)||[]).length,1);assert.ok(joined.includes('V.svg("s2"'));
  const chunks=planChunks({scenes:Array.from({length:18},()=>({dur:10}))},null);
  assert.equal(chunks.flatMap(c=>c.scenes).length,18);
  pass('Code theo cụm giữ setupN đúng cảnh, không nhân bản hàm và không mất cảnh');
  const patched=applyPatches('const a=1;', '```json\n{"patches":[{"find":"const a=1;","replace":"const a=2;"}]}\n```');
  assert.equal(patched,'const a=2;');assert.equal(applyPatches('const a=1;', '```json\n{"patches":[{"find":"missing","replace":"x"}]}\n```'),null);
  assert.equal(repeatReport({scenes:[{lines:[{text:'một chuỗi nội dung lặp lại nguyên văn'}]},{lines:[{text:'một chuỗi nội dung lặp lại nguyên văn'}]}]}).ok,false);
  pass('Patch không khớp không phá code; kiểm tra lặp nội dung vẫn hoạt động');
  process.env.MOCK_CREATIVE='1';
  const id3=a.create('Video motion 10 giây cho người yêu thiết kế, cảm nhận chuyển động có chiều sâu', {duration:10,language:'vi',planningVersion:3});
  /* 17/10: lượt build_video ĐẦU TIÊN hỏi người dùng chọn kỹ thuật dựng rồi DỪNG — không đốt TTS +
     codegen trước khi họ trả lời. Test đi đúng hai lượt: hỏi → chốt engine → dựng thật end-to-end. */
  const asked=await buildTools(a,id3,{}).build_video.execute({brief:'Không gian và chuyển động',style:'organic-spatial-custom',duration:10},{});
  assert.match(asked,/CHƯA DỰNG/);
  assert.ok(!fs.existsSync(path.join(a.dir(id3),'storyboard.json')),'dừng ở câu hỏi kỹ thuật mà đã viết storyboard là dựng chui');
  assert.equal(a.meta(id3).awaiting.reason,'technique');assert.equal(a.meta(id3).awaiting.options.length,3);
  a.saveMeta(id3,{engines:['three','canvas2d'],awaiting:null,status:'created'});   // lượt kế tiếp thật do turn() xoá awaiting
  const result=await buildTools(a,id3,{}).build_video.execute({brief:'Không gian và chuyển động',style:'organic-spatial-custom',duration:10},{});
  const sb3=JSON.parse(fs.readFileSync(path.join(a.dir(id3),'storyboard.json'))),tl3=JSON.parse(fs.readFileSync(path.join(a.dir(id3),'timeline.json')));
  assert.equal(sb3.style_id,'organic-spatial-custom');assert.equal(sb3.creative.genre,'spatial study');
  assert.equal(tl3.duration,10);assert.equal(tl3.timing,'free');assert.equal(tl3.vo.length,2);
  assert.equal(a.meta(id3).validation.ok,true,JSON.stringify(a.meta(id3).validation.errors));
  assert.ok(a.meta(id3).validation.studio.webgl);assert.ok(a.meta(id3).validation.studio.engines.includes('gsap'));
  assert.ok(!a.meta(id3).styleLaw);assert.match(result,/validate PASS/);
  pass('V3 end-to-end: style ngoài menu → creative brief → TTS/STT → timeline đúng 10s → Three.js/GSAP/SVG');
  delete process.env.MOCK_CREATIVE;
  // The screenshot/render path is exercised with real audio (not just a standalone silent scene).
  const output=await a.render(id3,{width:320,height:180});
  assert.equal(output.seconds,10);assert.equal(output.frames,300);assert.equal(output.errors.length,0);
  assert.ok(fs.statSync(output.out).size>10000);pass('Pipeline v3 có giọng đọc xuất MP4 đủ 300 frame trong 10s');
} finally {
  delete process.env.MOCK_CREATIVE;
  await Promise.all([llm,tts,stt].map(s=>new Promise(r=>s.close(r))));
  fs.rmSync(cfg.projectsDir,{recursive:true,force:true});
}
console.log(`\n${count} kiểm thử tích hợp đạt.`);
