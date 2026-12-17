import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { buildEventPlan } from '../src/event-plan.mjs';
import { generateThemeAudioPlan } from '../src/theme-audio.mjs';
import { compileAudioPlan } from '../src/audio-plan.mjs';
import { codegenPrompt } from '../src/prompts.mjs';
import { validateProject } from '../src/validate.mjs';

let count = 0;
const pass = s => { count++; console.log('✔ ' + s); };

// 1. Pre-roll edge:'end' climax events & advance Critic acceptanceAt
const sb = {
  title: 'Pre-roll Check',
  font: 'Be Vietnam Pro',
  creative: { planningVersion: 4, narration: 'voiceover', style_guides: ['investigative_dossier'] },
  scenes: [
    {
      name: 'Hồ sơ Enron',
      dur: 6.53,
      lines: [{ id: 'u1', text: 'Houston năm 2001 hồ sơ Enron.', on: 'HỒ SƠ ENRON', d: 6.15 }],
      events: [
        { id: 'e1', action: 'Địa cầu lao xuống Houston khóa tọa độ', anchor: { utteranceId: 'u1', edge: 'start', offset: 0 } },
        { id: 'e2', action: 'Bút dạ gạch dòng số liệu và đóng mộc đỏ', anchor: { utteranceId: 'u1', edge: 'end', offset: 0 } },
      ],
      shots: [
        {
          id: 'main', from: 0, to: 1, engines: ['canvas2d'], focalEntity: 'dossier',
          meaningBefore: 'Chưa đóng mộc', meaningAfter: 'Đã bôi vàng và đóng mộc đỏ',
          visibleEvent: 'Đóng mộc đỏ', cameraPurpose: 'Giữ khung đọc', composition: 'Trung tâm',
          acceptanceFrame: 'Thẻ hồ sơ nổi chữ rõ và có dấu mộc đỏ hoàn tất',
        },
      ],
      render_plan: { engines: ['canvas2d'], animation: 'gsap' },
    },
    {
      name: 'Kết thúc giữ offset dương',
      dur: 3.5,
      lines: [{ id: 'u2', text: 'Kết thúc bản án.', on: '60 NGÀY', d: 2.9 }],
      events: [
        { id: 'e3', action: 'Chờ sau đọc xong', anchor: { utteranceId: 'u2', edge: 'end', offset: 0.25 } },
      ],
      shots: [
        {
          id: 'main', from: 0, to: 1, engines: ['canvas2d'], focalEntity: 'slate',
          meaningBefore: 'Đang mở', meaningAfter: 'Đứng yên', visibleEvent: 'Dừng',
          cameraPurpose: 'Cố định', composition: 'Giữa', acceptanceFrame: 'Slate đứng yên',
        },
      ],
      render_plan: { engines: ['canvas2d'], animation: 'gsap' },
    },
  ],
};
const tl = {
  duration: 10.03,
  bpm: 96,
  fps: 30,
  scenes: [
    { index: 0, start: 0, dur: 6.53 },
    { index: 1, start: 6.53, dur: 3.5 },
  ],
  vo: [
    { scene: 0, utteranceId: 'u1', t: 0.15, d: 6.15, x: 'Houston năm 2001 hồ sơ Enron.' },
    { scene: 1, utteranceId: 'u2', t: 6.68, d: 2.9, x: 'Kết thúc bản án.' },
  ],
};

const plan = buildEventPlan(sb, tl);
assert.equal(plan.ok, true);
const evEnd = plan.events.find(e => e.id === 's1-e2');
assert.ok(evEnd, 'Missing s1-e2');
assert.equal(evEnd.timingSource, 'measured-utterance-preroll');
assert.ok(evEnd.remaining >= 0.89, `Expected pre-rolled remaining >= 0.89s, got ${evEnd.remaining}`);
assert.ok(evEnd.preRoll > 0.5, `Expected preRoll > 0.5s, got ${evEnd.preRoll}`);
const evPos = plan.events.find(e => e.id === 's2-e3');
assert.equal(evPos.timingSource, 'measured-utterance', 'Explicit positive offset must never be shifted backwards');
const shot1 = plan.shots[0];
assert.ok(shot1.acceptanceAt > evEnd.t + 0.15, `Critic acceptanceAt (${shot1.acceptanceAt}) must sample AFTER pre-rolled event (${evEnd.t})`);
pass('buildEventPlan pre-rolls speech-end climax events, keeps explicit positive offsets intact, and advances acceptanceAt');

// 2. Vietnamese dossier Foley SFX auto-mapping
const tlFoley = {
  ...tl,
  events: [
    { id: 'd1', scene: 0, t: 0.2, action: 'Khóa tọa độ GPS Houston' },
    { id: 'd2', scene: 0, t: 1.5, action: 'Lật bìa hồ sơ mật và rút thẻ SPE' },
    { id: 'd3', scene: 0, t: 3.0, action: 'Bút dạ quang bôi vàng dòng nợ' },
    { id: 'd4', scene: 0, t: 4.5, action: 'Đóng mộc đỏ niêm phong' },
  ],
};
const audioRaw = generateThemeAudioPlan(
  { brief: 'Điều tra hồ sơ tài chính', creative: { intent: 'Phân tích chứng cứ' }, scenes: sb.scenes },
  tlFoley,
);
assert.deepEqual(audioRaw.cues.map(c => c.actionType), ['teletype', 'paper', 'highlight', 'stamp']);
const audioCompiled = compileAudioPlan(audioRaw, tlFoley);
assert.ok(audioCompiled.events.some(e => e.sampleId === 'teletype-tick'));
assert.ok(audioCompiled.events.some(e => e.sampleId === 'paper-slide'));
assert.ok(audioCompiled.events.some(e => e.sampleId === 'marker-highlight'));
assert.ok(audioCompiled.events.some(e => e.sampleId === 'stamp-slam'));
pass('theme-audio auto-maps Vietnamese dossier events cleanly to teletype, paper, highlight & stamp Foley');

// 3. Codegen prompt exposes remaining time budgets & dossier kit guidance
const tlPlan = { ...tl, bar: 2.5, ...plan };
const planAudio = compileAudioPlan(generateThemeAudioPlan({ brief: 'Điều tra Enron', scenes: sb.scenes }, tlPlan), tlPlan);
const tlWithAudio = { ...tlPlan, audioPlan: planAudio };
const sbFull = {
  ...sb,
  timeline: tlWithAudio,
  creative: { planningVersion: 4, narration: 'voiceover', style_guides: ['investigative_dossier'] },
  language: 'vi',
  font: 'Be Vietnam Pro',
  palette: { ink: '#111', paper: '#eee', accent1: '#38bdf8', accent2: '#ef4444', accent3: '#facc15' },
};
const fullPrompt = codegenPrompt({ sb: sbFull, tl: tlWithAudio, header: 'const PROJECT={};' });
const chunkPromptStr = codegenPrompt({ sb: sbFull, tl: tlWithAudio, header: 'const PROJECT={};', chunk: { index: 0, scenes: [0], names: ['s1'] } });
assert.match(fullPrompt, /const elapsed_s1_e2 = V\.eventElapsed\('s1-e2', t\); \/\/ local=.*còn .*s → delay\+duration <=/);
assert.match(chunkPromptStr, /V\.kit\.geoEarth3D|geoEarth3D/);
assert.match(chunkPromptStr, /V\.eventProgress/);
pass('Codegen prompt surfaces per-event remaining time budgets, V.eventProgress, and dossier kit directive');

// 4. Real Chromium validateProject: catches incomplete cutoff GSAP timelines AND clears safe V.eventProgress
const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anim-complete-'));
try {
  const cfg = { ...loadConfig(), projectsDir };

  // 4A. Over-long timeline (remaining=0.25s, duration=0.95s) -> caught by incompleteAnimations gate
  const badId = 'bad-cutoff';
  fs.mkdirSync(path.join(projectsDir, badId), { recursive: true });
  fs.writeFileSync(path.join(projectsDir, badId, 'meta.json'), JSON.stringify({ format: 'youtube' }));
  fs.writeFileSync(path.join(projectsDir, badId, 'project.js'), `const PROJECT={title:'Cutoff Test',font:'Be Vietnam Pro',dur:3,fps:30,bpm:100,captions:false,palette:{paper:'#0b0e14',ink:'#f8fafc',accent1:'#38bdf8',accent2:'#ef4444'},
    events:[{id:'s1-late',scene:0,t:2.75,action:'Đóng mộc'},{id:'s1-ok',scene:0,t:0.2,action:'Mở'}],
    renderPlans:[{engines:['canvas2d'],animation:'gsap'}],
    motion:{hud:'none',captions:false}};
  const SS=[0],VO=[];
  function s1(t){
    bg('#0b0e14');
    const elLate=V.eventElapsed('s1-late',t);
    const elOk=V.eventElapsed('s1-ok',t);
    const st=V.animate('s1-cutoff',elLate,()=>({v:0}),(tl,s)=>tl.fromTo(s,{v:0},{v:1,duration:0.95},0));
    const ok=V.animate('s1-done',elOk,()=>({v:0}),(tl,s)=>tl.fromTo(s,{v:0},{v:1,duration:0.40},0));
    R.txt('TITLE '+Math.round(ok.v*100),W*0.5,H*0.4,48,'#f8fafc',1,700,'center');
    R.txt('STAMP '+Math.round(st.v*100),W*0.5,H*0.6,40,'#ef4444',1,700,'center');
  }
  const SCENES=[{dur:3,draw:s1}];function score(K){}`);

  const badRep = await validateProject(cfg, badId, { fast: true });
  assert.ok(badRep.studio.incompleteAnimations.some(a => a.key === 'animate:s1-cutoff' && a.progress < 0.5),
    `Expected animate:s1-cutoff caught < 0.5, got: ${JSON.stringify(badRep.studio.incompleteAnimations)}`);
  assert.ok(!badRep.studio.incompleteAnimations.some(a => a.key === 'animate:s1-done'),
    'Completed s1-done timeline must not be flagged');
  assert.ok(badRep.warns.some(w => /ANIMATION CHƯA CHẠY XONG/.test(w)), 'Expected warning emitted in rep.warns');
  pass('validateProject detects cut-off <90% GSAP animations before scene boundary');

  // 4B. Fixed with V.eventProgress(id, t, 0.55, 0.35) even on tight remaining time -> reaches 100% smoothly, 0 warnings
  const goodId = 'good-complete';
  fs.mkdirSync(path.join(projectsDir, goodId), { recursive: true });
  fs.writeFileSync(path.join(projectsDir, goodId, 'meta.json'), JSON.stringify({ format: 'youtube' }));
  fs.writeFileSync(path.join(projectsDir, goodId, 'project.js'), `const PROJECT={title:'Complete Test',font:'Be Vietnam Pro',dur:3,fps:30,bpm:100,captions:false,palette:{paper:'#0b0e14',ink:'#f8fafc',accent1:'#38bdf8',accent2:'#ef4444'},
    events:[{id:'s1-late',scene:0,t:2.35,action:'Đóng mộc'}],
    renderPlans:[{engines:['canvas2d'],animation:'gsap'}],
    motion:{hud:'none',captions:false}};
  const SS=[0],VO=[];
  function s1(t){
    bg('#0b0e14');
    const p=V.eventProgress('s1-late',t,0.55,0.35);
    const st=V.animate('s1-safe',p,()=>({v:0}),(tl,s)=>tl.fromTo(s,{v:0},{v:1,duration:1},0));
    R.txt('SAFE '+Math.round(st.v*100),W*0.5,H*0.5,48,'#f8fafc',1,700,'center');
  }
  const SCENES=[{dur:3,draw:s1}];function score(K){}`);

  const goodRep = await validateProject(cfg, goodId, { fast: true });
  assert.deepEqual(goodRep.errors, [], `Unexpected errors: ${JSON.stringify(goodRep.errors)}`);
  assert.deepEqual(goodRep.studio.incompleteAnimations, [], `Expected 0 incomplete animations, got ${JSON.stringify(goodRep.studio.incompleteAnimations)}`);
  pass('V.eventProgress clamps tightly and clears validateProject completion gate cleanly');
} finally {
  fs.rmSync(projectsDir, { recursive: true, force: true });
}

// 5. anchor.phrase (aligned + interpolated with -0.12s pre-roll), anchor.frac, and blind offset collision guard
{
  const sbSync = {
    title: 'Phrase Sync Check',
    font: 'Be Vietnam Pro',
    creative: { planningVersion: 4, narration: 'voiceover' },
    scenes: [{
      name: 'Trả thù giờ ngủ',
      dur: 6.0,
      lines: [{
        id: 'u1',
        text: 'Thức đến hai giờ sáng để lướt điện thoại liên tục',
        say: 'Thức đến hai giờ sáng để lướt điện thoại liên tục',
        d: 4.5,
        sylSrc: 'deepgram',
        syl: [
          { w: 'Thức', t0: 0.0, t1: 0.3 },
          { w: 'đến', t0: 0.3, t1: 0.6 },
          { w: 'hai', t0: 0.6, t1: 0.85 },
          { w: 'giờ', t0: 0.85, t1: 1.1 },
          { w: 'sáng', t0: 1.1, t1: 1.45 },
        ],
      }],
      events: [
        { id: 'ePhrase', action: 'Hiện đồng hồ 2 giờ sáng', anchor: { utteranceId: 'u1', phrase: 'hai giờ sáng', edge: 'start' } },
        { id: 'eInterp', action: 'Mở màn hình điện thoại', anchor: { utteranceId: 'u1', phrase: 'lướt điện thoại', edge: 'start' } },
        { id: 'eFrac', action: 'Đẩy mốc giữa câu', anchor: { utteranceId: 'u1', frac: 0.5 } },
        { id: 'eCol1', action: 'Rung cảnh báo 1', anchor: { utteranceId: 'u1', edge: 'start', offset: 0.1 } },
        { id: 'eCol2', action: 'Rung cảnh báo 2', anchor: { utteranceId: 'u1', edge: 'start', offset: 0.16 } },
      ],
      shots: [{
        id: 'main', from: 0, to: 1, engines: ['canvas2d'], focalEntity: 'phone',
        meaningBefore: 'Chưa sáng', meaningAfter: 'Đồng hồ 2h và điện thoại sáng',
        visibleEvent: 'Hiện đồng hồ', cameraPurpose: 'Giữ khung', composition: 'Trung tâm',
        acceptanceFrame: 'Thấy đồng hồ và màn hình điện thoại',
      }],
      render_plan: { engines: ['canvas2d'], animation: 'gsap' },
    }],
  };
  const tlSync = {
    bpm: 100, bar: 2.4, duration: 6.0,
    scenes: [{ index: 0, name: 'Trả thù giờ ngủ', start: 0, dur: 6.0 }],
    vo: [{ scene: 0, utteranceId: 'u1', t: 0.25, d: 4.5, say: sbSync.scenes[0].lines[0].say, x: sbSync.scenes[0].lines[0].say, sylSrc: 'deepgram', syl: sbSync.scenes[0].lines[0].syl }],
  };
  const syncPlan = buildEventPlan(sbSync, tlSync);
  assert.equal(syncPlan.ok, true, `Phrase sync plan must succeed: ${syncPlan.errors.join('; ')}`);
  const evP = syncPlan.events.find(e => e.id === 's1-ePhrase');
  const evI = syncPlan.events.find(e => e.id === 's1-eInterp');
  const evF = syncPlan.events.find(e => e.id === 's1-eFrac');
  const evC1 = syncPlan.events.find(e => e.id === 's1-eCol1');
  const evC2 = syncPlan.events.find(e => e.id === 's1-eCol2');
  assert.equal(evP.timingSource, 'aligned-phrase');
  assert.ok(Math.abs(evP.t - (0.25 + 0.6 - 0.12)) < 0.01, `Expected -0.12s pre-roll on aligned phrase, got ${evP.t}`);
  assert.equal(evP.preRoll, 0.12);
  assert.equal(evI.timingSource, 'interpolated-phrase');
  assert.ok(evI.t > evP.t, `Interpolated phrase "lướt điện thoại" (${evI.t}) should follow "hai giờ sáng" (${evP.t})`);
  assert.equal(evF.timingSource, 'measured-utterance-frac');
  assert.ok(Math.abs(evF.t - (0.25 + 2.25)) < 0.01, `Expected frac=0.5 at 2.5s, got ${evF.t}`);
  assert.ok(evC2.t - evC1.t >= 0.29, `Collision guard must separate blind offsets (${evC1.t} vs ${evC2.t})`);
  pass('buildEventPlan supports anchor.phrase (aligned + interpolated w/ -0.12s anticipation), anchor.frac, and separates blind offset collisions');
}

console.log(`\n✔ ${count} systemic animation-completion & Foley tests passed!`);
