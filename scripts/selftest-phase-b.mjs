import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Agent, normalizeStoryboard } from '../src/agent.mjs';
import { loadConfig, ROOT } from '../src/config.mjs';
import { normalizeNarrative, reviewNarrative, applyNarrative } from '../src/narrative.mjs';
import { buildTimeline } from '../src/timeline.mjs';
import { buildEventPlan } from '../src/event-plan.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import { seekOrderAudit } from '../src/motion-audit.mjs';
import { validateProject } from '../src/validate.mjs';
import { synthesizeAll } from '../src/tts.mjs';
import { encodeWav } from '../src/wav.mjs';
import { tts, llm } from './mock-servers.mjs';

let count = 0; const pass = s => { count++; console.log('✔ ' + s); };
const text = 'Một nhóm điểm nhận việc. Cả nhóm cùng tạo nên hình ảnh.';
// These timing/hold fixtures intentionally contain sparse speech; full voiceover quotas have separate regression coverage.
const narrative = (script = text) => normalizeNarrative({ audience: 'người học', viewerQuestion: 'Nhóm điểm làm gì?', takeaway: 'Các phần cùng hoàn thành hình ảnh',
  narration: 'sparse', voiceFraction: .65, script, utterances: [{ id: 'u1', text: script, beatIds: ['b1'] }], facts: [], unknowns: [],
  beats: [{ id: 'b1', claim: 'cùng hoàn thành', evidence: 'điểm nối thành ảnh', relation: '', contribution: 'từ phần đến toàn thể', utteranceIds: ['u1'] }],
  ending: { form: 'resolve', reason: 'kết ở hình hoàn thành' }, reviewIssues: [] });
const shot = { engines: ['canvas2d'], reason: 'diagram', focalEntity: 'nhóm điểm', meaningBefore: 'rời', meaningAfter: 'thành hình',
  visibleEvent: 'điểm nối thành ảnh', cameraPurpose: 'giữ rõ quan hệ', composition: 'giữa khung', acceptanceFrame: 'hình đã nối',
  focal: 'điểm', construction: 'đường và chấm', animation: 'analytic' };
const raw = () => ({ title: 'Test B', font: 'Geist', creative: { planningVersion: 4, narration: 'sparse', voiceFraction: .65 },
  productionKit: { materials: ['mực'], helperSignatures: ['drawDot(x,y,r)'], cameraConvention: 'static', entities: ['dots'] },
  scenes: [{ name: 'một cảnh nội dung', dur: 5, lead: .1, tail: .3, utteranceIds: ['u1'], render_plan: shot,
    shots: [{ ...shot, id: 'a', from: 0, to: .4 }, { ...shot, id: 'b', from: .4, to: 1 }],
    events: [{ id: 'open', action: 'mở nhóm', anchor: { utteranceId: 'u1', edge: 'start' } },
      { id: 'word', action: 'điểm đầu hiện', anchor: { utteranceId: 'u1', unit: 1, edge: 'start' } },
      { id: 'done', action: 'hình hoàn thành', anchor: { utteranceId: 'u1', edge: 'end' } }], lines: [] }] });
const normalize = input => normalizeStoryboard(input, { fonts: ['Geist'], language: 'vi' });
assert.equal(reviewNarrative(narrative()).blocking, false);
const invented = narrative(); invented.facts = [{ id: 'f1', kind: 'provided', text: 'giảm giá 50%', sourceQuote: 'giảm giá 50%' }];
assert.equal(reviewNarrative(invented, { brief: 'quán mới mở' }).blocking, true);
const inconsistent = narrative(); inconsistent.script += ' thêm một ý khác';
assert.equal(reviewNarrative(inconsistent).blocking, true);
pass('Narrative có đoạn nhiều câu; chặn dữ kiện giả được khai là provided và lời không khớp');

const canonical = applyNarrative(normalize(raw()), narrative());
assert.equal(canonical.scenes[0].lines.length, 1); assert.equal(canonical.scenes[0].lines[0].say, text);
const duplicate = normalize(raw()); duplicate.scenes[0].utteranceIds.push('u1');
assert.throws(() => applyNarrative(duplicate, narrative()), /mỗi utterance/);
const initial = buildTimeline({ scenes: [{ ...canonical.scenes[0], lines: [{ id: 'u1', text, say: text, d: 2, file: 'vo/a.wav',
  syl: [{ c: 'Một', t0: 0, t1: .2 }, { c: 'nhóm', t0: .2, t1: .4 }], sylSrc: 'deepgram' }] }], timing: 'editorial', target: 10 });
assert.ok(initial.duration < 3); assert.ok(initial.unassignedSlack > 7); assert.equal(initial.allocatedSlack, 0);
const plan = buildEventPlan(canonical, initial);
assert.equal(plan.ok, true, JSON.stringify(plan.errors)); assert.equal(plan.shots.length, 2); assert.equal(initial.vo.length, 1);
assert.ok(initial.vo[0].t < plan.shots[1].start && initial.vo[0].t + initial.vo[0].d > plan.shots[1].start);
assert.equal(plan.events.find(e => e.id === 's1-word').timingSource, 'aligned-unit');
assert.ok(Math.abs(plan.events.find(e => e.id === 's1-word').t - .3) < .001);
assert.equal(buildEventPlan({ ...canonical, scenes: [{ ...canonical.scenes[0], events: [{ id: 'bad', action: 'x', anchor: { utteranceId: 'missing' } }] }] }, initial).ok, false);
pass('Không tự kéo slack; một VO xuyên hai shot, event căn theo WAV/STT, id sai bị bắt');

const cfg = loadConfig({ projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'phase-b-')) });
cfg.cacheDir = path.join(cfg.projectsDir, '.cache'); cfg.deepgram = { key: '' }; cfg.qa = { preset: '' };
const port = await new Promise(r => tts.listen(0, '127.0.0.1', () => r(tts.address().port)));
const llmPort = await new Promise(r => llm.listen(0, '127.0.0.1', () => r(llm.address().port)));
cfg.tts = { ...cfg.tts, url: `http://127.0.0.1:${port}`, key: 'tts-mock', voiceId: 'mock_voice' };
let speechCalls = 0; tts.on('request', req => { if (req.url.startsWith('/v1/text-to-speech/')) speechCalls++; });
const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name)));
const write = (dir, name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
try {
  let slowDone=false;
  const wav=encodeWav(Float32Array.from({length:6000},(_,i)=>Math.sin(i*.04)*.2),24000);
  const delayed=http.createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;
    if(JSON.parse(body).text==='FAIL'){res.writeHead(422);res.end('test failure');return;}
    setTimeout(()=>{slowDone=true;res.writeHead(200,{'content-type':'audio/wav'});res.end(wav);},50);
  });
  const delayedPort=await new Promise(r=>delayed.listen(0,'127.0.0.1',()=>r(delayed.address().port)));
  try {
    await assert.rejects(synthesizeAll({...cfg,tts:{...cfg.tts,url:`http://127.0.0.1:${delayedPort}`}},'mock_voice',[{say:'FAIL'},{say:'SLOW'}],path.join(cfg.projectsDir,'settle','vo')));
    assert.equal(slowDone,true);
    assert.ok(fs.existsSync(path.join(cfg.projectsDir,'settle','vo','vo-02.wav')));
  } finally {await new Promise(r=>delayed.close(r));}
  pass('TTS worker lỗi chờ các request đang chạy kết thúc trước rollback, không ghi WAV muộn');
  /* BÙ THỜI LƯỢNG BẰNG TỐC ĐỘ ĐỌC (18/10) — ffmpeg thật, và dùng server TTS RIÊNG để không động vào
     bộ đếm speechCalls mà các check khác đang khoá. Lý do không phải field `speed` của server: đo trên
     chính máy này speed 1.0/1.1/1.2/0.9 → 9.28/10.00/9.36/9.04s (không đơn điệu ⇒ server bỏ qua). */
  const tone = encodeWav(Float32Array.from({ length: 48000 }, (_, i) => Math.sin(i * .04) * .2), 24000);
  let tempoHits = 0;
  const tempoSrv = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; });
    req.on('end', () => { if (req.url.startsWith('/v1/text-to-speech/')) { tempoHits++; res.writeHead(200, { 'content-type': 'audio/wav' }); res.end(tone); } else { res.writeHead(404); res.end('no'); } });
  });
  const tempoPort = await new Promise(r => tempoSrv.listen(0, '127.0.0.1', () => r(tempoSrv.address().port)));
  const tcfg = (tempo) => ({ ...cfg, tts: { ...cfg.tts, url: `http://127.0.0.1:${tempoPort}`, key: 'tts-mock', tempo } });
  try {
    const line = [{ say: 'Một hai ba bốn năm sáu bảy tám chín mười mười một mười hai' }];
    const base = await synthesizeAll(tcfg(1), 'mock_voice', line, path.join(cfg.projectsDir, 'tempo-a', 'vo'), {});
    const fast = await synthesizeAll(tcfg(1.1), 'mock_voice', line, path.join(cfg.projectsDir, 'tempo-b', 'vo'), {});
    const slow = await synthesizeAll(tcfg(.9), 'mock_voice', line, path.join(cfg.projectsDir, 'tempo-c', 'vo'), {});
    assert.ok(base[0].d > 1 && fast[0].d > 0 && slow[0].d > 0, 'ba bản phải có số đo giây: ' + JSON.stringify([base[0].d, fast[0].d, slow[0].d]));
    assert.ok(Math.abs(base[0].d / fast[0].d - 1.1) < .02, `atempo 1.1 phải rút giây đúng 1.1× (đo ${(base[0].d / fast[0].d).toFixed(3)})`);
    assert.ok(Math.abs(slow[0].d / base[0].d - 1.1) < .02, `atempo 0.9 phải giãn giây đúng 1.1× (đo ${(slow[0].d / base[0].d).toFixed(3)})`);
    assert.equal(fast[0].tempo, 1.1, 'phải ghi lại hệ số đã dùng để người dùng thấy bằng chứng trong log');
    assert.ok(fs.existsSync(path.join(cfg.projectsDir, 'tempo-b', 'vo', 'vo-01.wav')), 'WAV đã vặn phải nằm trên đĩa');
    /* Cache TTS là bản thu GỐC (key không có tempo) ⇒ đổi tốc độ đọc không được tốn một request nào. */
    const cacheDir = path.join(cfg.projectsDir, 'tempo-cache');
    await synthesizeAll(tcfg(1), 'mock_voice', line, path.join(cfg.projectsDir, 'tempo-d', 'vo'), { cacheDir });
    const hits1 = tempoHits;
    const again = await synthesizeAll(tcfg(1.12), 'mock_voice', line, path.join(cfg.projectsDir, 'tempo-e', 'vo'), { cacheDir });
    assert.equal(tempoHits, hits1, 'đổi tempo mà gọi lại TTS là sai thiết kế: +' + (tempoHits - hits1) + ' request');
    assert.ok(Math.abs(base[0].d / again[0].d - 1.12) < .03, `tempo 1.12 trên bản cache cũng phải đúng giây (${(base[0].d / again[0].d).toFixed(3)})`);
    pass(`TTS tempo: cùng bản thu ${base[0].d}s → atempo 1.1 = ${fast[0].d}s, 0.9 = ${slow[0].d}s; đổi tempo không gọi lại TTS (${tempoHits} request cho cả cụm)`);
  } finally { await new Promise(r => tempoSrv.close(r)); }
  const routed = new Agent({ ...cfg, router: { ...cfg.router, url: `http://127.0.0.1:${llmPort}`, key: 'sk-mock', model: 'mock/base', narrativeModel: 'mock/narrative' } });
  const routedId = routed.create('test model routing', { duration: 10 });
  await routed._llm(routedId,'narrative',[{role:'system',content:'BIÊN KỊCH NARRATIVE V4'},{role:'user',content:'test'}]);
  await routed._llm(routedId,'timing_edit',[{role:'system',content:'BIÊN KỊCH NARRATIVE V4'},{role:'user',content:'test'}]);
  assert.equal(routed.meta(routedId).models.narrative,'mock/narrative');assert.equal(routed.meta(routedId).models.timing_edit,'mock/narrative');
  pass('LLM_NARRATIVE_MODEL đi qua request/router thật của ứng dụng cho cả narrative và timing_edit (endpoint mock)');
  const agent = new Agent(cfg), id = agent.create('Giải thích các điểm cùng tạo hình cho người học', { duration: 10 }), dir = agent.dir(id);
  let narrativeCalls = 0;
  agent._llm = async (_id, label) => {
    if (label === 'narrative') { narrativeCalls++; return { text: JSON.stringify(narrativeCalls === 1 ? invented : narrative()) }; }
    assert.equal(label, 'storyboard'); assert.ok(fs.existsSync(path.join(dir, 'narrative.json')));
    return { text: JSON.stringify(raw()) };
  };
  await agent.stageStoryboard(id);
  assert.equal(narrativeCalls, 2); assert.equal(agent.meta(id).storyReview.blocking, false);
  assert.equal(read(dir, 'storyboard.json').scenes[0].lines[0].say, text);
  pass('Pipeline review rồi sửa đúng một lượt, lưu narrative trước storyboard và khóa lời chuẩn');
  await agent.stageVoice(id); await agent.stageAnalyze(id);
  assert.equal(speechCalls, 1, 'two sentences must be one TTS utterance');
  const voiced = read(dir, 'storyboard.json');
  const target = Math.ceil((.1 + voiced.scenes[0].lines[0].d + .3) * 30 - 1e-8) / 30;
  agent.saveMeta(id, { duration: target }); agent.stageTimeline(id); await agent.stageTimingReview(id);
  assert.equal(agent.meta(id).timingReview.status, 'pass');
  assert.equal(read(dir, 'event-plan.json').events[1].timingSource, 'interpolated-unit');
  const beforeCache = speechCalls; await agent.stageVoice(id); assert.equal(speechCalls, beforeCache);
  pass('TTS theo đoạn tự nhiên, WAV thật quyết định timeline; cache tránh gọi lại đoạn không đổi');

  agent.saveMeta(id, { duration: 12, timingReview: null }); agent.stageTimeline(id);
  const originalBoard = fs.readFileSync(path.join(dir, 'storyboard.json'));
  const originalWav = fs.readFileSync(path.join(dir, voiced.scenes[0].lines[0].file));
  let edits = 0;
  agent._llm = async (_id, label) => {
    assert.equal(label, 'timing_edit'); edits++;
    // A longer but still under-target candidate must improve, otherwise restore.
    return { text: JSON.stringify({ narrative: narrative('Một.'), scenes: raw().scenes }) };
  };
  await assert.rejects(agent.stageTimingReview(id), /biên tập|Thời lượng|khoảng|lời/);
  assert.equal(edits, 1); assert.deepEqual(fs.readFileSync(path.join(dir, 'storyboard.json')), originalBoard);
  assert.deepEqual(fs.readFileSync(path.join(dir, voiced.scenes[0].lines[0].file)), originalWav);
  await assert.rejects(agent.stageTimingReview(id)); assert.equal(edits, 1);
  pass('Biên tập sau TTS không tiến bộ thì rollback JSON/WAV, lần gọi lại không đốt thêm model');
  agent.saveMeta(id,{timingReview:null});
  const callsBeforeCheat=speechCalls;
  agent._llm=async()=>({text:JSON.stringify({narrative:{...narrative(),narration:'sparse',voiceFraction:.01},scenes:raw().scenes})});
  await assert.rejects(agent.stageTimingReview(id),/không được đổi narration/);
  assert.equal(speechCalls,callsBeforeCheat);
  pass('Timing editor không được hạ voiceFraction hoặc đổi mode để né mục tiêu lời đã chốt');

  const blockedId = agent.create('Quán cà phê mới mở', { duration: 15 });
  const callsBeforeBlock = speechCalls;
  let blockedCalls = 0; agent._llm = async (_id, label) => { assert.equal(label, 'narrative'); blockedCalls++; return { text: JSON.stringify(invented) }; };
  const blocked = await agent.generatePipeline(blockedId);
  assert.equal(blocked.status, 'awaiting_input'); assert.equal(blockedCalls, 2); assert.equal(speechCalls, callsBeforeBlock);
  pass('Dữ kiện chưa xác nhận sau lượt sửa dừng trước TTS, không fallback âm thầm dựng tiếp');

  const successId = agent.create('Câu chuyện không lời về điểm hợp thành hình', { duration: 10 }), successDir = agent.dir(successId);
  const silent = normalizeNarrative({ ...narrative(), narration: 'none', script: '', utterances: [], beats: narrative().beats.map(b => ({ ...b, utteranceIds: [] })) });
  const silentRaw = raw(); silentRaw.creative.narration = 'none'; silentRaw.scenes[0].utteranceIds = []; silentRaw.scenes[0].events = [];
  write(successDir, 'narrative.json', silent); write(successDir, 'storyboard.json', applyNarrative(normalize(silentRaw), silent));
  agent.stageTimeline(successId);
  agent._llm = async () => ({ text: JSON.stringify({ narrative: silent, scenes: [{ utteranceIds: [], holds: [{ start: 0, end: 10, payoff: 9.8,
    pauseIntent: 'quan sát sự hợp hình', visualActivity: 'nhóm điểm nối dần thành ảnh', soundIntent: 'âm ngân kết' }], events: [] }] }) });
  await agent.stageTimingReview(successId);
  assert.equal(agent.meta(successId).timingReview.status, 'pass'); assert.equal(agent.meta(successId).timingReview.accepted, true);
  assert.equal(read(successDir, 'timeline.json').duration, 10); assert.equal(speechCalls, callsBeforeBlock);
  pass('Control không lời: biên tập hold có payoff đạt đúng target mà không gọi TTS');

  const voicedId = agent.create('Ví dụ minh họa nhóm điểm ghép ảnh cho người học', { duration: 10 }), voicedDir = agent.dir(voicedId);
  const two = second => normalizeNarrative({ ...narrative(), script: `Một nhóm điểm nhận việc. ${second}`,
    utterances: [{ id: 'u1', text: 'Một nhóm điểm nhận việc.', beatIds: ['b1'] }, { id: 'u2', text: second, beatIds: ['b1'] }],
    beats: [{ ...narrative().beats[0], utteranceIds: ['u1','u2'] }] });
  const short = two('Cùng nhìn.'), expanded = two('Các điểm xử lý màu riêng. Khi hoàn tất, các phần ghép lại thành ảnh, cho thấy kết quả của cả nhóm.');
  const voicedRaw = raw(); voicedRaw.scenes[0].utteranceIds = ['u1','u2'];
  write(voicedDir, 'narrative.json', short); write(voicedDir, 'storyboard.json', applyNarrative(normalize(voicedRaw), short));
  await agent.stageVoice(voicedId); await agent.stageAnalyze(voicedId); agent.stageTimeline(voicedId);
  const ttsBeforeEdit = speechCalls;
  agent._llm = async () => ({ text: JSON.stringify({ narrative: { ...expanded, script: 'Bản lời cũ từ trước khi sửa timing.' }, scenes: [{ utteranceIds: ['u1','u2'], holds: [{ start: 0, end: 10, payoff: 9.8,
    pauseIntent: 'nhìn kết quả ghép xong', visualActivity: 'các điểm hoàn tất và ghép thành hình cuối', soundIntent: 'resolve ở kết quả' }] }] }) });
  await agent.stageTimingReview(voicedId);
  assert.equal(agent.meta(voicedId).timingReview.status, 'pass'); assert.equal(speechCalls, ttsBeforeEdit + 1);
  assert.equal(read(voicedDir,'storyboard.json').scenes[0].lines[1].text, expanded.utterances[1].text);
  assert.equal(read(voicedDir,'narrative.json').script, expanded.utterances.map(u => u.text).join(' '));
  assert.equal(read(voicedDir,'timeline.json').duration,10);
  pass('Biên tập có lời bổ sung ý, đạt target sau đo WAV; chỉ đoạn thay đổi gọi TTS mới');

  const pipelineId = agent.create('Thơ thị giác không lời: các điểm nối thành hình, cho người yêu hình học', { duration: 10 });
  const phaseCalls = [], silentStory = raw();
  let narrativePromptText = '';
  const silentBrief = { videoType: 'story', archetype: 'visualizer', thesis: 'Sau video này người xem thấy các điểm nối thành một hình.',
    motif: { subject: 'điểm sáng nối thành hình' }, hook: { options: [{ type: 'question', text: 'Ba chấm có thể thành hình không?' }], chosen: 0, reason: 'gợi tò mò' },
    arc: [{ purpose: 'Chấm đầu tiên', emotion: 'tò mò' }, { purpose: 'Các chấm nối', emotion: 'căng' }, { purpose: 'Hình hoàn thành', emotion: 'nhẹ nhõm' }] };
  silentStory.scenes[0].utteranceIds = []; silentStory.scenes[0].events = [];
  silentStory.scenes[0].holds = [{ start: 0, end: 10, payoff: 9.8, pauseIntent: 'thấy hình hoàn thành', visualActivity: 'điểm nối thành hình' }];
  agent._llm = async (_id, label, messages) => {
    phaseCalls.push(label);
    if (label === 'creative_brief') return { text: JSON.stringify(silentBrief) };
    if (label === 'narrative') { narrativePromptText = messages[1].content; return { text: JSON.stringify(silent) }; }
    if (label === 'storyboard') return { text: JSON.stringify(silentStory) };
    if (label === 'critic') return { text: '{"problems":[]}', model: 'test-only' };
    assert.equal(label, 'code'); return { text: `function drawDot(x,y,r){ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();}
function s1(t){const shot=V.shotAt();bg('#000000');cam(t,[{t:0,zoom:1}],()=>{ctx.fillStyle=shot.id.endsWith('a')?'#00ff00':'#ffff00';drawDot(W*.5,H*.5,10+t*2);});}const SCENES=[{dur:PROJECT.dur,draw:s1}];function score(K){}` };
  };
  const pipeline = await agent.generatePipeline(pipelineId);
  assert.equal(pipeline.validation.ok,true,JSON.stringify(pipeline.validation.errors));
  assert.equal(pipeline.planningVersion,4); assert.equal(pipeline.eventPlan.shots,2); assert.equal(pipeline.production.export,'not_rendered');
  assert.deepEqual(phaseCalls,['creative_brief','narrative','storyboard','code','critic']);
  assert.ok(narrativePromptText.includes('ĐỊNH HƯỚNG SÁNG TẠO ĐÃ CHỐT') && narrativePromptText.includes('Ba chấm có thể thành hình không?'), 'the scriptwriter receives the chosen angle');
  assert.equal(read(agent.dir(pipelineId),'creative-brief.json').brief.hook.options[0].type,'question');
  assert.equal(read(agent.dir(pipelineId),'timeline.json').duration,10);
  pass('Pipeline mới v4 end-to-end: creative brief → narrative → storyboard → timing → code → browser review, không rơi về v3');

  const browserId = 'binding', browserDir = path.join(cfg.projectsDir, browserId); fs.mkdirSync(browserDir);
  const code = `const PROJECT={title:'Binding',font:'Geist',dur:2,fps:30,bpm:100,captions:false,motion:{version:3},events:[{id:'s1-open',t:.25}],shots:[{id:'a',start:0,dur:1},{id:'b',start:1,dur:1}]};const SS=[0],VO=[];
function s1(t){bg('#0000ff');const rig=V.object('phone',T=>{const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,1,.1,20);camera.position.z=3;const mesh=new T.Mesh(new T.PlaneGeometry(1.2,1.6),new T.MeshBasicMaterial());scene.add(mesh);return {scene,camera,mesh};});
rig.mesh.material.map=V.texture('screen',(c,w,h)=>{c.fillStyle='#00ff00';c.fillRect(0,0,w,h);c.fillStyle='#000000';c.font='40px sans-serif';c.fillText('UI',w/2,40);},{width:256,height:256});
rig.mesh.position.x=t*.4-.4;rig.mesh.rotation.y=t*.2;V.render3D(rig.scene,rig.camera);V.label3D('phone',[0,.6,0],rig.camera,{object:rig.mesh,scene:rig.scene,occlusion:true,size:10});}
const SCENES=[{dur:2,draw:s1}];function score(K){K.blip(V.eventTime('s1-open'),440,.05,.03);}`;
  fs.writeFileSync(path.join(browserDir, 'project.js'), code);
  const server = await startStaticServer(cfg), browser = await launchBrowser(cfg);
  try {
    const page = await browser.newPage(); await page.goto(pageUrl(server.base, browserId, { w: 320, h: 180, notl: 1 }));
    await page.waitForFunction(() => window.__ready || window.__error);
    assert.equal(await page.evaluate(() => window.__error || null), null);
    const bind = await page.evaluate(() => {
      const p = window.__p; p.drawAt(0, true); const first = p.studio.bindings[0];
      p.drawAt(1, true); const second = p.studio.bindings[0], rig = p.studio.cache.get('phone');
      const screen = p.studio.project([0,0,0],rig.camera,{object:rig.mesh});
      const pixel = [...p.canvas.getContext('2d').getImageData(Math.round(screen.x),Math.round(screen.y),1,1).data];
      return { first, second, pixel, eventTime:p.studio.eventTime('s1-open'),shot:p.studio.shotAt(1.2).id };
    });
    assert.ok(bind.second.x > bind.first.x + 10); assert.deepEqual(bind.pixel, [0,255,0,255]);
    assert.equal(bind.eventTime, .25); assert.equal(bind.shot, 'b');
    const order = await page.evaluate(seekOrderAudit); assert.equal(order.ok, true, JSON.stringify(order));
    pass('Browser thật: texture UI nằm trên mesh, label đi theo vật thể, event/shot clock đúng và seek ổn định');
    const visibility = await page.evaluate(() => {
      const V = window.__p.studio, T=V.THREE, rig=V.cache.get('phone');rig.mesh.position.x=0;rig.mesh.rotation.y=0;
      const blocker=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial());blocker.position.z=1;rig.scene.add(blocker);
      const hidden=V.project([0,0,0],rig.camera,{object:rig.mesh,scene:rig.scene,occlusion:true});blocker.visible=false;
      const clear=V.project([0,0,0],rig.camera,{object:rig.mesh,scene:rig.scene,occlusion:true});
      rig.mesh.visible=false;const sourceHidden=V.project([0,0,0],rig.camera,{object:rig.mesh});rig.mesh.visible=true;
      rig.mesh.layers.set(2);const layerHidden=V.project([0,0,0],rig.camera,{object:rig.mesh});rig.mesh.layers.set(0);
      const outside=V.project([100,0,0],rig.camera),behind=V.project([0,0,4],rig.camera);
      const camera=new T.OrthographicCamera(-1,1,1,-1,.1,10);camera.position.z=3;
      const ortho=V.project([0,0,0],camera,{x:20,y:30,w:200,h:100});rig.scene.remove(blocker);blocker.geometry.dispose();blocker.material.dispose();
      return {hidden,clear,sourceHidden,layerHidden,outside,behind,ortho};
    });
    assert.equal(visibility.hidden.visible,false);assert.equal(visibility.hidden.occluded,true);assert.equal(visibility.clear.visible,true);
    assert.equal(visibility.outside.visible,false);assert.equal(visibility.behind.visible,false);
    assert.equal(visibility.sourceHidden.visible,false);assert.equal(visibility.layerHidden.visible,false);
    assert.equal(visibility.ortho.x,120);assert.equal(visibility.ortho.y,80);
    pass('Projection kiểm tra viewport, phía sau camera, occlusion và camera trực giao với viewport offset');
    const audio = await page.evaluate(async () => {
      const p=window.__p, other=new MotionRuntime.Player({canvas:document.createElement('canvas'),code:p.code.replaceAll('s1-open','other-event'),width:320,height:180,fontsBase:'/assets/fonts'});
      await other.init();
      const ac=new OfflineAudioContext(2,44100,44100), K=await p._buildAudio(ac,0,0,true);
      const result={event:p.studio.event('s1-open').t,cue:K.stats.cues.find(c=>c.k==='blip').t};other.unloadPlayer();return result;
    });
    assert.equal(audio.event,.25);assert.equal(audio.cue,.25);
    pass('Audio semantic cue vẫn dùng đúng project khi player khác đã khởi tạo trong cùng trang');
    fs.mkdirSync(path.join(ROOT,'.cache/phase-b'),{recursive:true});
    for (const frame of [0,30]) fs.writeFileSync(path.join(ROOT,`.cache/phase-b/binding-${frame}.png`),Buffer.from(await page.evaluate(i=>window.__frame(i,true),frame),'base64'));
    await page.close();
    const validated = await validateProject(cfg,browserId,{base:server.base,browser});
    assert.equal(validated.ok,true,JSON.stringify(validated.errors));
    pass('Code binding + semantic score qua validator, full-frame sequential và direct seek');
  } finally {await browser.close();await server.close();}
} finally {
  await Promise.all([tts,llm].map(s=>new Promise(r=>s.close(r))));fs.rmSync(cfg.projectsDir,{recursive:true,force:true});
}
console.log(`\n${count} kiểm thử Phase B đạt.`);
