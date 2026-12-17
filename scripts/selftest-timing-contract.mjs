import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Agent, normalizeStoryboard, renderBlock } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { buildTimeline } from '../src/timeline.mjs';
import { buildEventPlan } from '../src/event-plan.mjs';
import { fitEditorialPadding, timingReviewOf, timingEditContractError } from '../src/editorial.mjs';
import { normalizeNarrative, reviewNarrative, reviewSpeechBudget, reviewNeedsFix, narrativeBudget, narrativePrompt, narrativeBudgetEdit, applyNarrativeBudgetEdit, OVER_ALLOW } from '../src/narrative.mjs';
import { spokenUnits } from '../src/timeline.mjs';
import { productionReport } from '../src/production.mjs';
import { buildTools } from '../src/ai-tools.mjs';
import { encodeWav } from '../src/wav.mjs';
import { runChatTurn } from '../src/orchestrator.mjs';

// Reduced data from the two real Claude Code failures; never mutate the user's projects.
const plan = { focalEntity: 'caret', meaningBefore: 'typing', meaningAfter: 'resting', visibleEvent: 'caret stops', cameraPurpose: 'read', composition: 'center', acceptanceFrame: 'caret at rest' };
const scenes = [9.59, 4.99, 11.13, 3.24].map((d, i) => ({
  name: `s${i + 1}`, lead: .15, tail: .3, dur: 8, holds: [], render_plan: plan,
  lines: [{ id: `u${i + 1}`, d, text: 'lời', say: 'lời' }],
  events: i === 3 ? [{ id: 'rest', action: 'caret stops', anchor: { utteranceId: 'u4', edge: 'end', offset: .25 } }] : [],
}));
const board = { creative: { planningVersion: 4, narration: 'voiceover', voiceFraction: .65 }, scenes };
const fit = fitEditorialPadding(board, 30);
assert.ok(fit);
assert.ok(fit.scenes[3].tail >= .25 - 1e-8);
const timeline = buildTimeline({ scenes: fit.scenes, timing: 'editorial', target: 30 });
assert.equal(timeline.duration, 30);
assert.equal(timingReviewOf(board, { ...timeline, duration: 29.9, unassignedSlack: .1 }, 30).status, 'pass',
  'A measured 100ms shortfall must not trigger a paid timing rewrite');
assert.equal(timingReviewOf(board, { ...timeline, duration: 29.7, unassignedSlack: .3 }, 30).status, 'needs_review',
  'A shortfall beyond the 250ms allowance still requires a real correction');
assert.equal(buildEventPlan({ ...board, scenes: fit.scenes }, timeline).ok, true);
assert.deepEqual(fit.scenes.flatMap(s => s.lines), scenes.flatMap(s => s.lines));
console.log('✔ 28.95s WAV fits 30s while preserving the final event offset; no WAV changes');

const over = structuredClone(board);
over.scenes[3].events[0].anchor.offset = 2;
assert.equal(fitEditorialPadding(over, 30), null);
const out = buildTimeline({ scenes: over.scenes, timing: 'editorial', target: 30 });
assert.ok(out.duration > 30);
assert.equal(buildEventPlan(over, out).ok, true);
assert.equal(timingReviewOf(over, out, 30).status, 'needs_review');
assert.ok(timingReviewOf(over, out, 30).durationNotice?.pct > 0);
assert.ok(timingReviewOf(over, out, 30).problems.some(p => /khoảng không lời/.test(p)));
console.log('✔ An event requiring more time is reported, while unexplained silence still requires review');

const short = { ...board, scenes: [12.5, 8.14].map(d => ({ ...scenes[0], dur: 15, lead: 0, tail: 0, events: [], lines: [{ d, text: 'lời', say: 'lời' }] })) };
const shortTl = buildTimeline({ scenes: short.scenes, timing: 'editorial', target: 30 });
assert.ok(shortTl.duration < 21);
assert.equal(timingReviewOf(short, shortTl, 30).status, 'needs_review');
console.log('✔ dur=15 + dur=15 cannot disguise 20.64s of content as a 30s video');

const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timing-contract-'));
try {
  const cfg = { ...loadConfig(), projectsDir };
  const agent = new Agent(cfg), id = agent.create('test', { duration: 30 });
  const rawNarrative = { audience: 'dev', viewerQuestion: 'why', takeaway: 'try', narration: 'voiceover', voiceFraction: .65,
    utterances: [{ id: 'u1', text: 'Một câu rất ngắn.' }], beats: [], ending: { form: 'open', reason: 'try' } };
  const narrative = normalizeNarrative(rawNarrative);
  assert.ok(reviewNarrative(narrative, { duration: 30 }).issues.some(p => /Bản lời ước/.test(p.problem)));
  assert.equal(reviewNarrative(narrative, { duration: 30 }).blocking,true);
  const none = normalizeNarrative({ ...rawNarrative, narration: 'none', utterances: [], script: '' });
  assert.ok(!reviewNarrative(none, { duration: 30 }).issues.some(p => /Bản lời ước/.test(p.problem)));
  console.log('✔ Narration length is reviewed before storyboard; silent videos do not receive a speech quota');

  /* Muốn thấy hàng rào vượt lời chạy thì bản fixture phải đứng NGOÀI dải 50 %: đơn 90s ⇒ trần 135s
     lời ⇒ 643 đơn vị (4,76 đơn vị/giây). 601 đơn vị = 126,3s là +40 % — từ 18/10 là SỐ LẺ, im lặng. */
  const longNarrative = normalizeNarrative({ ...rawNarrative, voiceFraction:.9,
    utterances:[{id:'u1',text:'nội '.repeat(700).trim()}] });
  const measuredRate={lines:51,spokenUnitsPerSec:4.76,speechBased:true};
  const budget=narrativeBudget(longNarrative,{duration:90,rate:measuredRate});
  assert.equal(budget.textBudget,386);assert.equal(budget.maxUnits,406);
  /* Lời dài hơn kế hoạch không phải lỗi nội dung nên không chặn: nó kích ĐÚNG MỘT lượt biên tập cắt
     chữ, sau đó người dùng quyết. Chỉ phần THIẾU lời mới chặn trước TTS (xem sàn bên dưới). */
  const over700=reviewNarrative(longNarrative,{duration:90,rate:measuredRate});
  assert.equal(over700.blocking,false);
  assert.equal(over700.issues.find(p=>p.code==='speech_over_budget').severity,'info');
  assert.equal(over700.issues.find(p=>p.code==='speech_over_budget').overUnits,700-406);
  assert.match(over700.issues.find(p=>p.code==='speech_over_budget').problem,/\+63%/);
  assert.deepEqual(reviewSpeechBudget(normalizeNarrative({...longNarrative,utterances:[{id:'u1',text:'nội '.repeat(601).trim()}]}),{duration:90,rate:measuredRate}),[],
    '601 đơn vị = 126,3s lời cho đơn 90s là +40 %, TRONG dải 50 % ⇒ không issue, không hỏi, không cắt');
  assert.equal(reviewNarrative(longNarrative,{duration:90}).blocking,false);
  const withinBudget=normalizeNarrative({...longNarrative,utterances:[{id:'u1',text:'nội '.repeat(386).trim()}]});
  assert.equal(reviewNarrative(withinBudget,{duration:90,rate:measuredRate}).blocking,false);
  assert.equal(narrativeBudget(longNarrative,{duration:90}).textBudget,373);
  assert.match(narrativePrompt({duration:90,rate:measuredRate}),/KHÔNG dưới 365 đơn vị/);
  assert.match(narrativePrompt({duration:90,rate:measuredRate}),/Vượt trần tham khảo 406 thì chưa chắc bị cắt/,
    'prompt phải nói ĐÚNG điều kiện cắt: vượt trần đơn vị chỉ là ghi chú, chỉ video ngoài dải 50% mới bị cắt — chủ trương 18/10');
  assert.match(narrativePrompt({duration:90,rate:measuredRate}),/vượt 50% đơn hàng \(qua ~135s cho 90s\)/,
    'trần cắt phải hiện bằng GIÂY VIDEO của chính đơn hàng, không phải bằng số đơn vị');
  assert.ok(!/đừng cắt ý có ích chỉ để vừa/.test(narrativePrompt({duration:90,rate:measuredRate})),
    'câu "đừng cắt ý có ích" là giấy phép viết thừa — chính nó đưa 709 đơn vị vào dự án 120s');
  /* Hợp đồng MỚI (17/10, sau sự cố đơn hàng ~30s xuất 44,9s): bản THỪA lời được sửa chữ ĐÚNG MỘT lần
     bằng lượt ngân sách — trước thay đổi này lượt đó KHÔNG BAO GIỜ chạy vì over-budget là `info` và
     reviewNeedsFix bỏ qua `info`. Vẫn không chặn pipeline (quyết định của owner), vẫn không tạo WAV,
     và vòng lặp bị khoá ở một lượt: phần còn lại là quyết định của người dùng.
     Mock trả bản sửa 660 đơn vị (143,5s lời = +59 %, vẫn NGOÀI dải 50 % của đơn 90s) để đo cùng lúc:
     số đã cắt xuống, ghi chú tới người dùng, ba đường quyết định, và không có lượt thứ ba. */
  const budgetId=agent.create('over-plan pre-TTS budget',{duration:90});
  let budgetCalls=0, editSystem='';
  agent._llm=async(id,label,messages)=>{budgetCalls++;
    if(budgetCalls===1) return {text:JSON.stringify(longNarrative)};
    editSystem=String(messages?.[0]?.content||'');
    return {text:JSON.stringify({utterances:[{id:'u1',text:'nội '.repeat(660).trim()}]})};
  };
  const longOut=await agent.stageNarrative(budgetId);
  assert.equal(budgetCalls,2,'phải chạy ĐÚNG một lượt biên tập ngân sách sau bản thừa lời');
  assert.match(editSystem,/biên tập viên lời đọc/,'lượt thứ hai là sửa chữ theo ngân sách, không phải viết lại từ đầu');
  assert.equal(longOut.utterances.reduce((n,u)=>n+spokenUnits(u.text),0),660,'bản cuối phải là bản đã cắt, không phải bản 700');
  assert.equal(agent.meta(budgetId).storyReview.blocking,false,'thừa lời vẫn không chặn pipeline');
  assert.ok(agent.meta(budgetId).chat.some(m=>/Lời vẫn dài hơn ngân sách sau MỘT lượt biên tập chữ/.test(m.text)),'người dùng được báo SAU khi lượt cắt đã chạy');
  assert.ok(agent.meta(budgetId).chat.some(m=>/Chọn một trong ba/.test(m.text)),'ba đường quyết định, không mời nhắn tiếp vô hạn');
  assert.ok(agent.meta(budgetId).chat.some(m=>/Độ dài dự kiến/.test(m.text)),'the estimated VIDEO length is shown before TTS');
  assert.equal(fs.existsSync(path.join(agent.dir(budgetId),'vo')),false);
  console.log('✔ 700-unit/90s speech gets exactly one budget-edit pass (→660), stays non-blocking, then hands three choices to the user; 601 units (+40%) and 386 measured-rate units stay silent');

  // A 120s script that is short of the measured floor still gets one counted text-only correction.
  // Allocate the original paragraphs before TTS splits them into shorter clips.
  const thin=normalizeNarrative({...rawNarrative,voiceFraction:.9,
    facts:[{id:'f1',text:'A general concept',kind:'general_knowledge'}],
    utterances:Array.from({length:27},(_,i)=>({id:`p${i+1}`,text:'ý '.repeat(14).trim(),beatIds:['b1']})),
    beats:[{id:'b1',claim:'One idea',evidence:'An illustration',contribution:'Explain it',factIds:['f1'],
      utteranceIds:Array.from({length:27},(_,i)=>`p${i+1}`)}]});
  const allocation=narrativeBudgetEdit(thin,{duration:120});
  assert.equal(allocation.currentUnits,378);assert.equal(allocation.targetUnits,497);
  assert.equal(allocation.utterances.length,27);assert.equal(allocation.utterances.reduce((a,u)=>a+u.targetUnits,0),497);
  const edit={utterances:allocation.utterances.map(u=>({id:u.id,text:'ý '.repeat(u.targetUnits).trim()}))};
  const corrected=applyNarrativeBudgetEdit(thin,edit);
  assert.equal(reviewNarrative(corrected,{duration:120}).blocking,false);
  assert.deepEqual(corrected.facts,thin.facts);assert.deepEqual(corrected.beats,thin.beats);
  assert.equal(corrected.script,corrected.utterances.map(u=>u.text).join(' '));
  assert.equal(corrected.voiceFraction,thin.voiceFraction);
  assert.throws(()=>applyNarrativeBudgetEdit(thin,{...edit,narration:'sparse'}),/chỉ được trả/);
  assert.throws(()=>applyNarrativeBudgetEdit(thin,{utterances:[...edit.utterances].reverse()}),/đổi id/);
  assert.throws(()=>applyNarrativeBudgetEdit(thin,{utterances:edit.utterances.slice(1)}),/chỉ được trả/);
  assert.throws(()=>applyNarrativeBudgetEdit(thin,{utterances:edit.utterances.map((u,i)=>i?u:{...u,text:''})}),/thiếu text/);
  const thinAgent=new Agent(cfg),thinId=thinAgent.create('120s compact editorial correction',{duration:120});
  let thinCalls=0;
  thinAgent._llm=async(_id,label,messages)=>{
    assert.equal(label,'narrative');thinCalls++;
    if(thinCalls===1)return{text:JSON.stringify(thin)};
    assert.equal(messages.length,2,'Do not resend the full initial conversation and prior JSON draft');
    assert.match(messages[0].content,/Chỉ sửa utterances.text/);
    assert.match(messages[1].content,/Cần thêm 119 đơn vị/);
    const request=JSON.parse(messages[1].content.split('NGÂN SÁCH VÀ BẢN LỜI MÁY ĐÃ ĐẾM: ')[1]);
    assert.equal(request.utterances.length,27,'Budget original paragraphs, not segmented TTS fragments');
    assert.equal(request.targetUnits,497);assert.equal(request.maxUnits,524);
    return{text:JSON.stringify(edit)};
  };
  const fixed=await thinAgent.stageNarrative(thinId);
  assert.equal(thinCalls,2);assert.equal(fixed.script.trim().split(/\s+/).length,497);
  assert.equal(fs.existsSync(path.join(thinAgent.dir(thinId),'vo')),false);
  assert.equal(thinAgent.meta(thinId).duration,120);
  assert.equal(thinAgent.meta(thinId).storyReview.blocking,false);
  // An unhelpful text edit must still stop after the single correction, before any TTS.
  let stillShortCalls=0;
  thinAgent._llm=async()=>({text:JSON.stringify(++stillShortCalls===1?thin:{utterances:thin.utterances.map(({id,text})=>({id,text}))})});
  await assert.rejects(thinAgent.stageNarrative(thinId),/Bản lời ước/);
  assert.equal(stillShortCalls,3,'one bounded recovery follows an underfilled budget edit');assert.equal(fs.existsSync(path.join(thinAgent.dir(thinId),'vo')),false);

  const retryId=agent.create('one bounded short-script recovery',{duration:30});
  const retryFloor=narrativeBudget(normalizeNarrative({...rawNarrative,voiceFraction:.9,utterances:[{id:'u1',text:'ý '.repeat(90).trim()}]}),{duration:30}).minUnits;
  const retryDraft=units=>normalizeNarrative({...rawNarrative,voiceFraction:.9,utterances:[{id:'u1',text:'ý '.repeat(units).trim()}]});
  let retryCalls=0;
  agent._llm=async(_id,label,messages)=>{
    assert.equal(label,'narrative');retryCalls++;
    if(retryCalls===1)return{text:JSON.stringify(retryDraft(90))};
    if(retryCalls===2)return{text:JSON.stringify({utterances:[{id:'u1',text:'ý '.repeat(retryFloor-1).trim()}]})};
    assert.match(messages[1].content,/Cần thêm \d+ đơn vị/);
    return{text:JSON.stringify({utterances:[{id:'u1',text:'ý '.repeat(retryFloor+1).trim()}]})};
  };
  const retried=await agent.stageNarrative(retryId);
  assert.equal(retryCalls,3);assert.equal(retried.utterances.reduce((n, u) => n + u.text.trim().split(/\s+/).length, 0),retryFloor+1);
  assert.equal(agent.meta(retryId).storyReview.blocking,false);assert.equal(fs.existsSync(path.join(agent.dir(retryId),'vo')),false);
  console.log('✔ An underfilled one-shot correction gets exactly one targeted recovery, then passes the floor before TTS');
  console.log('✔ 378-unit/120s script uses one counted text-only correction to 497, preserves evidence/IDs, and still stops an unhelpful edit before TTS');

  const shortId=agent.create('120s voiceover regression',{duration:120}), shortDir=agent.dir(shortId);
  const shortNarrative=normalizeNarrative({...rawNarrative,voiceFraction:.9,
    utterances:Array.from({length:19},(_,i)=>({id:`u${i+1}`,text:'ý '.repeat(16).trim()}))});
  assert.equal(reviewNarrative(shortNarrative,{duration:120}).blocking,true);
  let shortCalls=0;
  agent._llm=async()=>{shortCalls++;return{text:JSON.stringify(shortNarrative)};};
  await assert.rejects(agent.stageNarrative(shortId),/Bản lời ước/);
  assert.equal(shortCalls,2);
  const shortBoard={productionKit:{},creative:{planningVersion:4,narration:'voiceover',voiceFraction:.9},narrative:shortNarrative,
    scenes:[{name:'short',dur:120,lead:.15,tail:.3,utteranceIds:shortNarrative.utterances.map(u=>u.id),
      lines:shortNarrative.utterances.map(u=>({...u})),render_plan:plan,events:[],holds:[]}]};
  fs.writeFileSync(path.join(shortDir,'storyboard.json'),JSON.stringify(shortBoard));
  // A stale "reviewed_clear" flag must not permit a direct TTS call on short canonical speech.
  agent.saveMeta(shortId,{storyReview:{status:'reviewed_clear',blocking:false,issues:[]}});
  const beforeShort=fs.readFileSync(path.join(shortDir,'storyboard.json'));
  await assert.rejects(agent.stageVoice(shortId),/Bản lời ước/);
  assert.equal(fs.existsSync(path.join(shortDir,'vo')),false);
  assert.deepEqual(fs.readFileSync(path.join(shortDir,'storyboard.json')),beforeShort);
  const enoughNarrative=normalizeNarrative({...shortNarrative,utterances:[{id:'u1',text:'ý '.repeat(497).trim()}]});
  assert.equal(reviewNarrative(enoughNarrative,{duration:120}).blocking,false);
  // Generic approval resumes the exact saved draft with one targeted correction, not a fresh draft.
  const pendingId=agent.create('pending editorial repair',{duration:120}),pendingDir=agent.dir(pendingId);
  const pendingReview=reviewNarrative(shortNarrative,{duration:120});
  fs.writeFileSync(path.join(pendingDir,'narrative.json'),JSON.stringify(shortNarrative));
  fs.writeFileSync(path.join(pendingDir,'story-review.json'),JSON.stringify(pendingReview));
  agent.saveMeta(pendingId,{storyReview:pendingReview,chat:[{role:'user',text:'làm đi'}]});
  let pendingCalls=0;
  agent._llm=async(_id,label,messages)=>{
    assert.equal(label,'narrative');pendingCalls++;
    assert.match(messages[1].content,/bản narrative đang chờ duyệt; không viết lại từ đầu/);
    return{text:JSON.stringify(enoughNarrative)};
  };
  const resumed=await agent.stageNarrative(pendingId);
  assert.equal(pendingCalls,1);assert.equal(reviewNarrative(resumed,{duration:120}).blocking,false);
  assert.equal(agent.meta(pendingId).editorialRepair,null);
  assert.equal(fs.existsSync(path.join(pendingDir,'vo')),false,'editorial correction remains before TTS');
  console.log('✔ Generic approval repairs the saved narrative once, never drafts a replacement, and stays before TTS');

  // A failed targeted repair is a hard one-call cap: another "ok" cannot buy another model request.
  const lockedId=agent.create('locked editorial repair',{duration:120}),lockedDir=agent.dir(lockedId);
  fs.writeFileSync(path.join(lockedDir,'narrative.json'),JSON.stringify(shortNarrative));
  fs.writeFileSync(path.join(lockedDir,'story-review.json'),JSON.stringify(pendingReview));
  agent.saveMeta(lockedId,{storyReview:pendingReview,chat:[{role:'user',text:'ok'}]});
  let lockedCalls=0;
  agent._llm=async()=>{lockedCalls++;return{text:JSON.stringify(shortNarrative)};};
  await assert.rejects(agent.stageNarrative(lockedId),/Bản lời ước/);
  assert.equal(lockedCalls,1);assert.equal(agent.meta(lockedId).editorialRepair.used,true);
  agent.saveMeta(lockedId,{chat:[{role:'user',text:'ok'}]});
  await assert.rejects(agent.stageNarrative(lockedId),/Bản lời ước/);
  assert.equal(lockedCalls,1,'repeated generic approval must not trigger another paid model call');
  assert.equal(fs.existsSync(path.join(lockedDir,'vo')),false);
  console.log('✔ A failed correction cannot loop: repeated approval does not call the model or TTS again');

  const sparseNarrative={...shortNarrative,narration:'sparse'};
  assert.equal(reviewNarrative(sparseNarrative,{duration:120}).blocking,false);
  console.log('✔ 19 short clips for 120s block before TTS even with stale review metadata; 497 units fit and intentional sparse speech remains valid');

  // Legacy project already has short WAVs. A timing editor that still undershoots
  // must be rejected before asking TTS to regenerate the changed lines.
  fs.mkdirSync(path.join(shortDir,'vo'));
  const wav=encodeWav(new Float32Array(24000*3),24000);
  fs.writeFileSync(path.join(shortDir,'vo','short.wav'),wav);
  shortBoard.scenes[0].lines=shortNarrative.utterances.map(u=>({...u,d:3,file:'vo/short.wav'}));
  fs.writeFileSync(path.join(shortDir,'storyboard.json'),JSON.stringify(shortBoard));
  agent.stageTimeline(shortId);
  const timingBefore=fs.readFileSync(path.join(shortDir,'storyboard.json'));
  const underEdit=normalizeNarrative({...shortNarrative,utterances:shortNarrative.utterances.map(u=>({...u,text:'ý '.repeat(20).trim()}))});
  agent._llm=async(_id,_label,messages)=>{
    const request=JSON.parse(messages[1].content);
    assert.equal(request.target,120);assert.ok(request.speechBudget.minUnits>380);
    return{text:JSON.stringify({narrative:underEdit,scenes:shortBoard.scenes})};
  };
  let forbiddenVoiceCalls=0;const realStageVoice=agent.stageVoice;
  agent.stageVoice=async()=>{forbiddenVoiceCalls++;throw new Error('Unexpected TTS call');};
  await assert.rejects(agent.stageTimingReview(shortId),/Bản lời ước/);
  agent.stageVoice=realStageVoice;
  assert.equal(forbiddenVoiceCalls,0);
  assert.deepEqual(fs.readFileSync(path.join(shortDir,'storyboard.json')),timingBefore);
  assert.deepEqual(fs.readFileSync(path.join(shortDir,'vo','short.wav')),wav);
  console.log('✔ Timing edit retains the requested 120s budget and rejects another under-length script before new TTS; prior WAVs stay intact');

  /* ===== SÀN NGÂN SÁCH TÍNH THEO GIÂY VIDEO (đo trên build thật 20261016-151137) =====
     Project đó: 35 đoạn/478 đơn vị, tốc độ ĐO 4.643 đơn vị/giây nói, phần cơ học đã đo 8.83s
     → video 111.7667s / xin 120s, và cổng cũ chỉ bắt tối thiểu 474 đơn vị (= 110.83s video).
     Mọi bản lời 474..515 đơn vị đều lọt cổng mà vẫn chắc chắn thiếu giây. */
  const realRate = { lines: 35, spokenUnitsPerSec: 4.643, speechBased: true, gridSeconds: 8.83 };
  const filmNarrative = units => normalizeNarrative({ voiceFraction: .9, audience: 'a', viewerQuestion: 'q', takeaway: 't',
    utterances: [{ id: 'u1', text: 'ý '.repeat(units).trim() }], beats: [], ending: { form: 'kết', reason: 'vì brief' } });
  const filmBudget = narrativeBudget(filmNarrative(523), { duration: 120, rate: realRate });
  assert.equal(filmBudget.mechanicalOverheadSec, 8.83);
  assert.equal(filmBudget.minUnits, 502); assert.equal(filmBudget.maxUnits, 529);
  assert.ok(filmBudget.textBudget >= filmBudget.minUnits, 'aim must not sit below the floor it enforces');
  /* ĐÍCH (textBudget) mới là thứ mua đủ chiều dài video; SÀN không được cắt gần chạm đích,
     nếu không thì project có lưới mỏng bị đòi điều không thể đạt và lại kẹt vòng chết. */
  assert.ok(filmBudget.textBudget / realRate.spokenUnitsPerSec + filmBudget.mechanicalOverheadSec >= 120 - 1 / 30 - .001,
    'the aimed budget has to buy a full 120s film, not 110.8s of it');
  assert.ok(filmBudget.maxUnits - filmBudget.minUnits >= 20, 'the accepted band never collapses');
  // The real 478-unit script passed the old gate and produced the 8.23s hole; it must now be caught pre-TTS.
  const under = reviewNarrative(filmNarrative(478), { duration: 120, rate: realRate });
  assert.equal(under.blocking, true);
  assert.match(under.issues.find(p => p.code === 'speech_under_budget').problem, /8\.83s cơ học đã đo/);
  assert.match(under.issues.find(p => p.code === 'speech_under_budget').suggestion, /Bổ sung ~24 đơn vị/);
  assert.equal(reviewNarrative(filmNarrative(filmBudget.textBudget), { duration: 120, rate: realRate }).blocking, false);
  // A storyboard whose scenes carry almost no mechanics must NOT be told to speak for 100% of the film.
  for (const gridSeconds of [0.5, 1.5, 20, 25]) {
    const thin = narrativeBudget(filmNarrative(500), { duration: 120, rate: { ...realRate, gridSeconds } });
    assert.ok(thin.maxUnits - thin.minUnits >= 20, `band collapsed at ${gridSeconds}s of mechanics`);
    assert.ok(thin.minUnits <= 502 + 1 && thin.textBudget <= thin.maxUnits, `impossible demand at ${gridSeconds}s`);
  }
  // Nothing measured yet ⇒ the pre-TTS numbers from docs/2026-10-16 stay byte-identical.
  assert.deepEqual([narrativeBudget(filmNarrative(497), { duration: 120 }).textBudget,
    narrativeBudget(filmNarrative(497), { duration: 120 }).minUnits,
    narrativeBudget(filmNarrative(497), { duration: 120 }).maxUnits], [497, 470, 524]);
  console.log('✔ Speech floor+aim follow the measured film arithmetic (aim 523 = 121.5s video, band never collapses), catch the real 478-unit script before TTS, and leave the unmeasured path at 497/470/524');

  // The corrected budget must actually build a 120s film; the old one demonstrably did not.
  const filmBoard = units => {
    const per = units / realRate.spokenUnitsPerSec, scenes = Array.from({ length: 19 }, (_, i) => ({
      name: `f${i + 1}`, dur: 120 / 19, lead: .15, tail: .3, holds: [], events: [], render_plan: plan,
      lines: [{ id: `u${i + 1}`, text: 'ý '.repeat(Math.round(units / 19)).trim(), say: 'ý '.repeat(Math.round(units / 19)).trim(), d: per / 19 }],
    }));
    return { scenes };
  };
  const oldFilm = buildTimeline({ scenes: filmBoard(478).scenes, timing: 'editorial', target: 120 });
  const oldReview = timingReviewOf({ creative: { narration: 'voiceover', voiceFraction: .9 } }, oldFilm, 120);
  assert.ok(oldFilm.duration < 120 - 1 / 30 - .001);
  assert.ok(oldReview.problems.some(p => /Thời lượng thật/.test(p)));
  assert.ok(oldReview.problems.some(p => /Cách đóng — thêm ~\d+ đơn vị lời/.test(p)), 'the report must carry the fix, not just the number');
  const newFilm = buildTimeline({ scenes: filmBoard(filmBudget.textBudget).scenes, timing: 'editorial', target: 120 });
  assert.ok(newFilm.duration >= 120 - 1 / 30 - .001, `aimed budget must fill the film, got ${newFilm.duration}`);
  assert.ok(!timingReviewOf({ creative: { narration: 'voiceover', voiceFraction: .9 } }, newFilm, 120).problems.some(p => /Thời lượng thật/.test(p)));
  console.log(`✔ 478 units builds ${oldFilm.duration.toFixed(2)}s (rejected with an actionable fix); the corrected aim builds ${newFilm.duration.toFixed(2)}s of film`);

  /* ===== NGƯỠNG DUY NHẤT: 50 % GIÂY VIDEO — DƯỚI NGƯỠNG LÀ IM LẶNG TUYỆT ĐỐI =====
     Build thật 20261017-075925 (Monty Hall, 120 s): lượt 1 viết 709 đơn vị, lượt biên tập cắt về 537.
     709 đơn vị = 154,1 s LỜI cho đơn hàng 120 s (+28 %), 537 = 116,7 s — cả hai đều TRONG dải 50 %, nên
     chủ trương 18/10 ("không vượt 50 % thì không hỏi và tạo lại nữa, trực tiếp vào bước tiếp theo") dịch
     thành: không sinh nổi một issue. Muốn xem hàng rào chạy phải ra ngoài dải — 120 s ⇒ trần 180 s lời
     ⇒ 828 đơn vị (4,6 đơn vị/giây, chưa đo phần cơ học). Phần THIẾU lời vẫn 'high' như owner chốt
     17/10, và 'info' vẫn không chặn pipeline. */
  const overUnits = u => normalizeNarrative({ voiceFraction: .9, audience: 'a', viewerQuestion: 'q', takeaway: 't',
    utterances: [{ id: 'u1', text: 'ý '.repeat(u).trim() }], beats: [], ending: { form: 'kết', reason: 'vì brief' } });
  for (const u of [537, 552, 601, 630, 709, 828]) assert.deepEqual(reviewSpeechBudget(overUnits(u), { duration: 120 }), [],
    `${u} đơn vị = ${(u / 4.6).toFixed(1)}s lời ≤ 180s cho đơn 120s ⇒ không hỏi, không cắt, không ghi chú`);
  assert.equal(reviewNarrative(overUnits(709), { duration: 120 }).issues.filter(p => /^speech_/.test(p.code || '')).length, 0,
    'bản của build thật 075925 không còn mang án ngân sách nào');
  const over = reviewSpeechBudget(overUnits(900), { duration: 120 });
  assert.equal(over.length, 1, '195,7s lời cho đơn 120s là +63 % — ngoài dải thì hàng rào còn tác dụng');
  assert.equal(over[0].severity, 'info'); assert.equal(over[0].code, 'speech_over_budget');
  assert.equal(over[0].overUnits, 900 - 524);
  assert.match(over[0].problem, /\+63%, vượt ngưỡng cho phép 50%/, 'án phải nói bằng GIÂY và bằng ngưỡng đang áp dụng');
  assert.equal(/giữ đủ lời rồi báo thời lượng đo được/.test(over[0].problem), false,
    'ghi chú không còn hứa giữ nguyên lời — một lượt cắt sẽ chạy trước');
  assert.match(over[0].suggestion, /lệnh cắt MỘT lượt/);
  assert.match(over[0].suggestion, /CHO người dùng chọn|cho người dùng chọn/);
  assert.match(over[0].suggestion, /Không viết lại lần hai/);
  assert.equal(reviewNarrative(overUnits(900), { duration: 120 }).blocking, false);
  assert.equal(reviewNeedsFix(reviewNarrative(overUnits(900), { duration: 120 })), false, 'a budget note must not spend a rewrite round');
  // The floor is unchanged: under-length still stops before TTS.
  assert.equal(reviewSpeechBudget(overUnits(478), { duration: 120, rate: realRate }).some(p => p.severity === 'high'), true,
    'under-length stays blocking');
  // A budget note must not park the editorial column in needs_review forever.
  const infoReview = reviewNarrative(overUnits(900), { duration: 120 });
  const held = { pacing: { ok: true }, storyReview: infoReview, timingReview: { status: 'pass' }, eventPlan: { ok: true } };
  assert.equal(productionReport(held).editorial, 'pass', 'an info budget note cannot hold editorial at needs_review');
  assert.ok(!productionReport(held).reviewReasons.some(r => /vượt trần/.test(r)));
  /* Chưa ĐO gì ≠ cần duyệt. Cột biên tập đỏ vì chưa tới lượt (chưa có WAV, chưa có timeline) chính là cái
     mà model đọc thành "hệ thống vẫn báo vượt ngân sách ~1,1 giây, chưa thể tiếp tục dựng giọng đọc và
     hình ảnh" rồi dừng giữa pipeline — đo 18/10 trên 163301: storyReview reviewed_clear, blocking false,
     durationDrift null, vậy mà productionReport báo needs_review + "Biên tập/timing chưa được đánh giá". */
  assert.equal(productionReport({ storyReview: { issues: [] } }).editorial, 'pending', 'chưa có số đo nào ⇒ chưa tới lượt, không phải needs_review');
  assert.match(productionReport({ storyReview: { issues: [] } }).reviewReasons.join(' '), /không phải hàng rào/);
  assert.equal(productionReport({ storyReview: { issues: [{ severity: 'high', problem: 'thiếu nguồn' }] } }).editorial, 'needs_review',
    'có lỗi thật thì vẫn phải là needs_review — pending không phải giấy thông hành');
  /* End-to-end, hợp đồng 18/10: ngoài dải thì chạy ĐÚNG MỘT lượt biên tập ngân sách rồi dừng ở quyết
     định của người dùng; trong dải thì MỘT lượt viết duy nhất, không hỏi. Mock trả lại đúng 900 đơn vị
     ở lượt sửa để chứng minh vòng lặp bị khoá chứ không do model chiều. */
  const nearId = agent.create('120s over the band', { duration: 120 });
  let nearCalls = 0;
  agent._llm = async () => { nearCalls++;
    return nearCalls === 1 ? { text: JSON.stringify(overUnits(900)) }
      : { text: JSON.stringify({ utterances: overUnits(900).utterances.map(u => ({ id: u.id, text: u.text })) }) };
  };
  const nearOut = await agent.stageNarrative(nearId);
  assert.equal(nearCalls, 2, 'một lượt biên tập ngân sách phải chạy — và chỉ một');
  assert.equal(nearOut.utterances.reduce((n, u) => n + spokenUnits(u.text), 0), 900, 'model không chịu cắt thì hệ thống KHÔNG cắt hộ bằng vũ lực, cũng không sửa lần hai');
  assert.equal(agent.meta(nearId).storyReview.blocking, false);
  assert.ok(agent.meta(nearId).chat.some(m => /Chọn một trong ba/.test(m.text)), 'người dùng nhận ba đường quyết định, không phải một lời mời nhắn tiếp');
  const inId = agent.create('120s trong dải 50%', { duration: 120 });
  let inCalls = 0;
  agent._llm = async () => { inCalls++; return { text: JSON.stringify(overUnits(709)) }; };
  const inOut = await agent.stageNarrative(inId);
  assert.equal(inCalls, 1, '709 đơn vị = +28 % so đơn 120s: trong dải thì KHÔNG mở lượt cắt chữ');
  assert.equal(inOut.utterances.reduce((n, u) => n + spokenUnits(u.text), 0), 709, 'giữ nguyên bản lời');
  assert.ok(!agent.meta(inId).chat.some(m => /Chọn một trong ba/.test(m.text)), 'trong dải thì không phát câu hỏi ba lựa chọn');
  console.log('✔ ngoài dải 50 % (900/120s): một lượt biên tập rồi dừng ở ba lựa chọn; trong dải (537→828): im lặng tuyệt đối, một lượt viết; under-length vẫn chặn; chưa đo ⇒ editorial pending');

  /* ===== HỢP ĐỒNG BẢN TRẢ LỜI: bản vá không được đốt lượt biên tập =====
     Mô hình thật đã trả đúng dạng này: narrative còn 1/35 đoạn lời trong khi scenes vẫn tham chiếu
     đủ id. Hệ thống cũ coi đó là "lời dự án quá ngắn" và báo án sai cho người dùng. */
  const contractNarrative = normalizeNarrative({ voiceFraction: .9, audience: 'a', viewerQuestion: 'q', takeaway: 't',
    utterances: Array.from({ length: 4 }, (_, i) => ({ id: `u${i + 1}`, text: 'ý '.repeat(120).trim() })), beats: [],
    ending: { form: 'kết', reason: 'vì brief' } });
  assert.equal(timingEditContractError(contractNarrative, 2, { narrative: contractNarrative, scenes: [{ utteranceIds: ['u1'] }, { utteranceIds: ['u2', 'u3', 'u4'] }] }), null);
  const patch = { narrative: { ...contractNarrative, utterances: [contractNarrative.utterances[0]] },
    scenes: [{ utteranceIds: ['u1', 'u2'] }, { utteranceIds: ['u3', 'u4'] }] };
  assert.match(timingEditContractError(contractNarrative, 2, patch), /đây là bản vá/);
  assert.match(timingEditContractError(contractNarrative, 3, { narrative: contractNarrative, scenes: [{ utteranceIds: ['u1'] }] }), /3 cảnh/);
  const contractId = agent.create('120s patch-shaped timing answer', { duration: 120 }), contractDir = agent.dir(contractId);
  const contractBoard = { productionKit: {}, creative: { planningVersion: 4, narration: 'voiceover', voiceFraction: .9 }, narrative: contractNarrative,
    scenes: [{ name: 'a', dur: 60, lead: .15, tail: .3, holds: [], events: [], render_plan: plan, utteranceIds: ['u1', 'u2'] },
      { name: 'b', dur: 60, lead: .15, tail: .3, holds: [], events: [], render_plan: plan, utteranceIds: ['u3', 'u4'] }] };
  for (const scene of contractBoard.scenes) scene.lines = scene.utteranceIds.map(id => {
    const u = contractNarrative.utterances.find(x => x.id === id);
    return { id, text: u.text, say: u.text, d: 25 };
  });
  fs.writeFileSync(path.join(contractDir, 'narrative.json'), JSON.stringify(contractNarrative));
  fs.writeFileSync(path.join(contractDir, 'storyboard.json'), JSON.stringify(contractBoard));
  agent.stageTimeline(contractId);
  const boardBytes = fs.readFileSync(path.join(contractDir, 'storyboard.json')), narrativeBytes = fs.readFileSync(path.join(contractDir, 'narrative.json'));
  let contractCalls = 0, sawContractError = false;
  agent._llm = async (_id, _label, messages) => {
    contractCalls++;
    if (contractCalls > 1) sawContractError = /"contractError"/.test(messages[1].content);
    return { text: JSON.stringify(patch) };
  };
  const realStageVoice2 = agent.stageVoice;
  let ttsCalls = 0;
  agent.stageVoice = async () => { ttsCalls++; throw new Error('Unexpected TTS call'); };
  await assert.rejects(agent.stageTimingReview(contractId), /không trả đúng hợp đồng/);
  agent.stageVoice = realStageVoice2;
  assert.equal(contractCalls, 2, 'One corrective retry, then stop — never an unbounded loop');
  assert.ok(sawContractError, 'The retry is told exactly which contract rule it broke');
  assert.equal(ttsCalls, 0);
  assert.deepEqual(fs.readFileSync(path.join(contractDir, 'storyboard.json')), boardBytes);
  assert.deepEqual(fs.readFileSync(path.join(contractDir, 'narrative.json')), narrativeBytes);
  const contractMeta = agent.meta(contractId).timingReview;
  assert.equal(contractMeta.attempts, 0, 'A protocol failure is not an editorial attempt and must not lock the project');
  assert.equal(contractMeta.contractErrors, 1);
  assert.ok(!/Chưa nêu cách kết/.test(agent.meta(contractId).timingReview.error), 'low-severity draft noise never becomes a blocking verdict');
  console.log('✔ A patch-shaped answer is rejected as a contract error, retried once with the reason, keeps every artifact and WAV, and does not burn the editorial attempt');

  const awaitingId=agent.create('bounded editorial turn',{duration:120});
  let awaitingCalls=0;
  agent._llm=async()=>{awaitingCalls++;return{text:JSON.stringify(shortNarrative)};};
  const tools=buildTools(agent,awaitingId,{});
  assert.match(await tools.write_storyboard.execute({},{}),/CHƯA ĐỦ ĐIỀU KIỆN/);
  assert.equal(awaitingCalls,2);assert.equal(agent.meta(awaitingId).status,'awaiting_input');
  assert.match(await tools.write_storyboard.execute({},{}),/ĐÃ DỪNG/);
  assert.match(await tools.make_voice.execute({},{}),/ĐÃ DỪNG/);
  assert.equal(awaitingCalls,2,'An orchestrator cannot restart the bounded narrative loop in the same turn');
  console.log('✔ A failed bounded narrative correction waits for the user; repeated tools cannot restart planning or TTS');

  let orchestrationCalls=0,plannedCalls=0;
  const router=http.createServer(async(req,res)=>{
    for await(const _chunk of req) { /* consume OpenAI-compatible request */ }
    orchestrationCalls++;
    const base={id:'editorial-stop',object:'chat.completion.chunk',created:1,model:'mock/editorial'};
    res.writeHead(200,{'content-type':'text/event-stream'});
    const send=choices=>res.write(`data: ${JSON.stringify({...base,choices})}\n\n`);
    send([{index:0,delta:{role:'assistant'},finish_reason:null}]);
    send([{index:0,delta:{tool_calls:[{index:0,id:`call_${orchestrationCalls}`,type:'function',function:{name:'write_storyboard',arguments:'{}'}}]},finish_reason:null}]);
    send([{index:0,delta:{},finish_reason:'tool_calls'}]);
    res.write(`data: ${JSON.stringify({...base,choices:[],usage:{prompt_tokens:1,completion_tokens:1}})}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve=>router.listen(0,'127.0.0.1',resolve));
  try {
    const liveAgent=new Agent({...cfg,router:{...cfg.router,url:`http://127.0.0.1:${router.address().port}`,key:'mock',model:'mock/editorial',chatModel:'mock/editorial'}});
    const liveId=liveAgent.create('120s editorial stop',{duration:120});
    liveAgent._llm=async()=>{plannedCalls++;return{text:JSON.stringify(shortNarrative)};};
    const result=await runChatTurn(liveAgent,liveId,'Dựng video theo brief đã có');
    assert.equal(result.status,'awaiting_input');assert.equal(plannedCalls,2);
    assert.equal(orchestrationCalls,1,'SDK must stop immediately at the editorial result, without another orchestration call');
    assert.equal(result.agent.actions.length,1);
  } finally { router.closeAllConnections(); await new Promise(resolve=>router.close(resolve)); }
  console.log('✔ Real SDK/SSE turn stops after one orchestrator request and one bounded narrative correction, preserving awaiting_input');

  agent.stageNarrative = async () => narrative;
  const raw = { title: 'test', font: 'Geist', creative: { planningVersion: 4, narration: 'voiceover', voiceFraction: .65 },
    scenes: [{ ...scenes[0], utteranceIds: ['u1'], lines: [] }] };
  let calls = 0;
  agent._llm = async () => { calls++; return { text: JSON.stringify(calls === 1 ? { ...raw, scenes: [{ ...raw.scenes[0], render_plan: {} }] } : raw) }; };
  await agent.stageStoryboard(id);
  assert.equal(calls, 2, 'Rejected candidate must not terminate the retry loop');
  agent._llm = async () => ({ text: JSON.stringify({ ...raw, scenes: [{ ...raw.scenes[0], render_plan: {} }] }) });
  await assert.rejects(agent.stageStoryboard(id), /Không có kịch bản hợp lệ/);
  console.log('✔ Invalid render plans are rejected before TTS, including after all retries');

  const measured = normalizeStoryboard(raw, { fonts: ['Geist'], language: 'vi' });
  measured.scenes[0].lines = [{ id: 'u1', text: 'Một hai ba bốn.', say: 'Một hai ba bốn.', d: 2, file: 'missing.wav' }];
  fs.writeFileSync(path.join(agent.dir(id), 'storyboard.json'), JSON.stringify(measured));
  agent.saveMeta(id, { wordBudget: { got: 999, actualSpeechSeconds: 99 } });
  agent.stageTimeline(id);
  assert.equal(agent.meta(id).wordBudget.got, 4);
  assert.equal(agent.meta(id).wordBudget.actualSpeechSeconds, 2);
  console.log('✔ Timeline replaces stale word budget with current text and measured speech');

  const longId = agent.create('keep the complete voice', { duration: 30 });
  const longDir = agent.dir(longId), speech = 32.8 / 9;
  const longBoard = { creative: { planningVersion: 4, narration: 'voiceover', voiceFraction: .9 }, productionKit: {},
    scenes: Array.from({ length: 9 }, (_, i) => ({ name: `scene ${i + 1}`, dur: 30 / 9, lead: .15, tail: .3,
      lines: [{ id: `u${i + 1}`, d: speech, text: `Đoạn lời ${i + 1}.`, say: `Đoạn lời ${i + 1}.` }], events: [], holds: [], render_plan: plan })) };
  fs.writeFileSync(path.join(longDir, 'storyboard.json'), JSON.stringify(longBoard));
  agent._llm = async () => { throw new Error('Accepted overrun must not call the timing editor'); };
  agent.stageTimeline(longId);
  const longTimeline = JSON.parse(fs.readFileSync(path.join(longDir, 'timeline.json')));
  const review = await agent.stageTimingReview(longId);
  assert.equal(review.status, 'pass');
  assert.ok(longTimeline.duration > 30 && review.durationNotice.got === longTimeline.duration);
  assert.equal(agent.meta(longId).chat.filter(m => /Video dự kiến dài/.test(m.text)).length, 1);
  await agent.stageTimingReview(longId);
  assert.equal(agent.meta(longId).chat.filter(m => /Video dự kiến dài/.test(m.text)).length, 1);
  const gateMeta = { ...agent.meta(longId), validation: { ok: true, lawLeft: 0, motionAudit: { ok: true } } };
  assert.equal(renderBlock(gateMeta), null, 'Approved V4 overrun should export without a force flag');
  /* Dải 18/10: phần THỪA tới 50 % được cổng ship tha kể cả khi chưa có nhánh reviewedOverrun — escape
     hatch chỉ còn tác dụng với bản vượt dải. Vì vậy phải đo cả hai mức trên cùng một fixture. */
  assert.equal(gateMeta.durationDrift.pct < OVER_ALLOW, true, 'fixture 32,8s cho đơn 30s phải nằm TRONG dải');
  assert.equal(renderBlock({ ...gateMeta, timingReview: null }), null, 'trong dải thì không cần đến escape hatch');
  const farDrift = { ...gateMeta, durationDrift: { want: 30, got: 48, pct: .6 } };
  assert.equal(renderBlock(farDrift).code, 'drift', 'ngoài dải mà chưa được duyệt/tha thì vẫn chặn');
  assert.equal(renderBlock({ ...farDrift, planningVersion: 3 }).code, 'drift', 'project cũ cũng dùng đúng một dải');
  assert.equal(renderBlock({ ...farDrift, durationWaiver: { units: gateMeta.wordBudget?.got, film: 48 } }), null,
    'người dùng đã bấm "chấp nhận video dài hơn" thì cổng cuối không được hỏi lại lần hai');
  console.log('✔ 32.8s WAV across nine scenes keeps every line, skips timing LLM/TTS and reports one exportable duration notice');
} finally { fs.rmSync(projectsDir, { recursive: true, force: true }); }
