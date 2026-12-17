import crypto from 'node:crypto';
import fs from 'node:fs';
import { actionRecipes, arrangementNotes, arrangementRoot } from './audio-arrangement.mjs';

const catalog = (type, field) => {
  try { return JSON.parse(fs.readFileSync(new URL(`../assets/${type}/manifest.json`, import.meta.url), 'utf8'))[field]; }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
};
const sfxCatalog = catalog('sfx', 'samples'), bgmCatalog = catalog('bgm', 'loops');
const asset = (entries, id, name) => {
  if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)) throw new Error(`audioPlan.${name}: ID không hợp lệ`);
  const entry = entries.find(e => e.id === id);
  if (!entry || !/^[a-z0-9-]+\.(?:wav|mp3|ogg|m4a)$/.test(entry.file)) throw new Error(`audioPlan.${name}: không có trong thư viện ${id}`);
  return entry;
};

const num = (v, lo, hi, name) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error(`audioPlan.${name}: cần số ${lo}..${hi}`);
  return v;
};
const text = (v, name) => { if (typeof v !== 'string' || !v.trim()) throw new Error(`audioPlan.${name}: thiếu mô tả`); return v.trim().slice(0, 1000); };
export const audioPlanKey = (sb, tl, brief = '', customBgm = null, customVo = null, opts = {}) => {
  const embeddedVoMusic = Boolean((!customBgm?.mode || customBgm.mode === 'auto') && customVo?.rhythm?.hasEmbeddedMusic);
  const styleGuides = Array.isArray(sb?.style_guides) ? sb.style_guides : [];
  const scriptGenre = String(opts?.scriptGenre || sb?.creative?.scriptGenre || '');
  const visualPresentation = String(opts?.visualPresentation || sb?.creative?.visualPresentation || '');
  const sfxMode = ['minimal', 'off'].includes(String(opts?.sfxMode || '').toLowerCase()) ? String(opts.sfxMode).toLowerCase() : 'auto';
  return crypto.createHash('sha256').update(JSON.stringify({ audioContract: 'theme-audio-3', brief, ...(styleGuides.length ? { styleGuides } : {}), ...(scriptGenre ? { scriptGenre } : {}), ...(visualPresentation ? { visualPresentation } : {}), ...(sfxMode !== 'auto' ? { sfxMode } : {}), ...(customBgm ? { customBgm } : {}), ...(embeddedVoMusic ? { embeddedVoMusic: true } : {}), creative: sb.creative, scenes: sb.scenes, duration: tl.duration, bpm: tl.bpm, events: tl.events, vo: tl.vo?.map(v => [v.t, v.d]) })).digest('hex');
};
const optNum = (v, lo, hi, name) => {
  if (v === undefined || v === null) return undefined;
  return num(v, lo, hi, name);
};
const optText = (v, name, max = 500) => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || !v.trim()) throw new Error(`audioPlan.${name}: thieu mo ta`);
  return v.trim().slice(0, max);
};
const optBool = (v, name) => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'boolean') throw new Error(`audioPlan.${name}: can boolean`);
  return v;
};
const parseGroove = (v) => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('audioPlan.groove: can object');
  const out = {};
  if (v.bpm !== undefined) out.bpm = num(v.bpm, 40, 240, 'groove.bpm');
  if (v.swing !== undefined) out.swing = num(v.swing, 0, 0.4, 'groove.swing');
  if (v.humanizeMs !== undefined) out.humanizeMs = num(v.humanizeMs, 0, 20, 'groove.humanizeMs');
  if (v.velocityJitter !== undefined) out.velocityJitter = num(v.velocityJitter, 0, 0.5, 'groove.velocityJitter');
  return out;
};
const parseVoicing = (v) => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('audioPlan.voicing: can object');
  const out = {};
  for (const k of ['bass', 'pad', 'arp', 'lead']) {
    if (v[k] !== undefined) {
      if (typeof v[k] !== 'string' || !v[k].trim()) throw new Error(`audioPlan.voicing.${k}: can string`);
      out[k] = v[k].trim().slice(0, 500);
    }
  }
  return out;
};

/** Compile explicitly authored notes/cues. No default chord progression, cue quota or random scheduling. */
export function compileAudioPlan(raw, tl) {
  if (!raw || typeof raw !== 'object') throw new Error('Thiếu audioPlan JSON');
  const intent = text(raw.intent, 'intent'), ending = text(raw.ending, 'ending');
  if (!Array.isArray(raw.sections) || !Array.isArray(raw.cues)) throw new Error('audioPlan cần sections[] và cues[]');
  if (raw.sections.length > 48 || raw.cues.length > 1000) throw new Error('audioPlan quá lớn');
  const musicContinuity = raw.musicContinuity ?? 'continuous';
  if (!['continuous', 'sectioned'].includes(musicContinuity)) throw new Error('audioPlan.musicContinuity: continuous hoặc sectioned');
  const rawCuts = Array.isArray(raw.musicCuts)
    ? raw.musicCuts
    : (raw.musicCut && typeof raw.musicCut === 'object' ? [raw.musicCut] : []);
  if (rawCuts.length > 16) throw new Error('audioPlan.musicCuts tối đa 16 khoảng ngắt');
  const musicCuts = [];
  const ids = new Set(), sections = [], events = [];
  const unique = (v) => { const id = text(v, 'id'); if (ids.has(id)) throw new Error(`audioPlan trùng id ${id}`); ids.add(id); return id; };
  const recipe = (r, end) => {
    if (!r || !['tone', 'noise', 'sample'].includes(r.kind)) throw new Error('recipe.kind chỉ hỗ trợ tone/noise/sample');
    if (r.kind === 'sample') {
      const sample = asset(sfxCatalog, r.sampleId, 'sampleId');
      const dur = num(r.dur ?? Math.min(sample.dur, end), .01, Math.min(120, end), 'dur');
      const filterHz = r.filterHz !== undefined ? num(r.filterHz, 20, 20000, 'filterHz') : 20000;
      const attack = r.attack !== undefined ? num(r.attack, .001, dur, 'attack') : Math.min(.004, dur / 4);
      const release = r.release !== undefined ? num(r.release, .001, dur, 'release') : Math.min(.015, dur / 4);
      return { kind: 'sample', sampleId: sample.id, file: sample.file, dur,
        gain: num(r.gain ?? .5, 0, 1, 'gain'), pan: num(r.pan ?? 0, -1, 1, 'pan'),
        attack, decay: 0, release, sustain: 1, filterHz };
    }
    // Adding section.start to a local offset can lose a few ulps at the last note.
    const requestedDur = typeof r.dur === 'number' && r.dur > end && r.dur - end < 1e-6 ? end : r.dur;
    const dur = num(requestedDur, .01, Math.min(120, end), 'dur');
    const attack = num(r.attack, .001, dur, 'attack'), release = num(r.release, .001, dur, 'release');
    const decay = num(r.decay ?? Math.min(.08, Math.max(0, (dur - attack - release) / 2)), 0, dur, 'decay');
    if (attack + decay + release > dur + 1e-6) throw new Error('attack + decay + release vượt dur');
    const common = { kind: r.kind, dur, attack, decay, release, sustain: num(r.sustain, 0, 1, 'sustain'), gain: num(r.gain, 0, 1, 'gain'), pan: num(r.pan, -1, 1, 'pan'),
      filterHz: num(r.filterHz, 20, 20000, 'filterHz') };
    if (r.filterType !== undefined) {
      if (!['lowpass', 'highpass', 'bandpass'].includes(r.filterType)) throw new Error('audioPlan.filterType không hợp lệ');
      common.filterType = r.filterType;
    }
    if (r.kind === 'tone') {
      if (!['sine', 'triangle', 'sawtooth', 'square'].includes(r.wave)) throw new Error('wave không hợp lệ');
      return { ...common, wave: r.wave, midi: num(r.midi, 0, 127, 'midi'), endMidi: num(r.endMidi ?? r.midi, 0, 127, 'endMidi') };
    }
    return common;
  };
  for (const s of raw.sections) {
    const id = unique(s.id), start = num(s.start, 0, tl.duration, 'section.start'), end = num(s.end, start + .01, tl.duration, 'section.end');
    const section = { id, start, end, intent: text(s.intent, 'section.intent'), harmony: text(s.harmony, 'section.harmony'), timbre: text(s.timbre, 'section.timbre') };
    const groove = parseGroove(s.groove);
    if (groove) section.groove = groove;
    const voicing = parseVoicing(s.voicing);
    if (voicing) section.voicing = voicing;
    const harmonyPreset = optText(s.harmonyPreset, 'section.harmonyPreset', 200);
    if (harmonyPreset) section.harmonyPreset = harmonyPreset;
    if (s.arrangement !== undefined) section.arrangement = structuredClone(s.arrangement);
    if (s.bgmId !== undefined && s.arrangement === undefined) {
      const loop = asset(bgmCatalog, s.bgmId, 'bgmId');
      section.bgmId = loop.id; section.bgmGain = num(s.bgmGain ?? .4, 0, .8, 'bgmGain');
      const targetBpm = num(groove?.bpm ?? tl.bpm ?? loop.bpm, 40, 240, 'bgm.bpm');
      events.push({ id: unique(`${id}:bgm`), bus: 'music', sectionId: id, kind: 'bgm', bgmId: loop.id, file: loop.file,
        t: start, dur: end - start, gain: section.bgmGain, pan: 0, filterHz: 20000,
        attack: Math.min(.12, (end - start) / 4), decay: 0, sustain: 1, release: Math.min(.6, (end - start) / 4),
        playbackRate: targetBpm / loop.bpm, sourceBpm: loop.bpm, bpm: targetBpm });
    }
    if (s.customBgm !== undefined && s.arrangement === undefined && s.bgmId === undefined) {
      const cb = s.customBgm;
      if (!cb || typeof cb !== 'object' || typeof cb.file !== 'string' || !/^[a-z0-9-]+\.wav$/.test(cb.file)) {
        throw new Error('audioPlan.customBgm.file không hợp lệ');
      }
      const cbId = text(cb.id || cb.file.replace(/\.wav$/, ''), 'customBgm.id');
      section.customBgm = { id: cbId, file: cb.file, ...(cb.name ? { name: String(cb.name).slice(0, 120) } : {}) };
      section.bgmGain = num(s.bgmGain ?? .35, 0, .8, 'bgmGain');
      events.push({ id: unique(`${id}:custom-bgm`), bus: 'music', sectionId: id, kind: 'bgm', bgmId: cbId, bgmSource: 'user', file: cb.file,
        t: start, dur: end - start, gain: section.bgmGain, pan: 0, filterHz: 20000,
        attack: Math.min(.12, (end - start) / 4), decay: 0, sustain: 1, release: Math.min(.25, (end - start) / 4),
        playbackRate: 1, bpm: num(groove?.bpm ?? tl.bpm ?? 100, 40, 240, 'bgm.bpm') });
    }
    const notes = s.notes ?? (s.arrangement || s.bgmId || s.customBgm ? [] : undefined);
    if (!Array.isArray(notes) || notes.length > 1000 || events.length + notes.length > 4000) throw new Error('section.notes không hợp lệ/quá lớn');
    // An authored arrangement owns the bed; explicit notes are not stacked on top accidentally.
    const sectionNotes = s.arrangement ? arrangementNotes({ ...s, groove }, end - start, groove?.bpm ?? tl.bpm ?? 100) : notes;
    for (const n of sectionNotes) {
      const t = start + num(n.offset, 0, end - start - .01, 'note.offset');
      events.push({ id: unique(n.id), bus: 'music', sectionId: id, t, ...recipe(n, end - t) });
    }
    sections.push(section);
  }
  // Validate every authored section above, then retain ONE built-in bed for the complete video.
  // This keeps the same key, instruments, beat phase and density through visual scene boundaries.
  // Explicit note compositions remain authored; sectioned is an intentional opt-out for musical cuts.
  const builtInBed = raw.sections.length > 0 && raw.sections.every(s => s.arrangement || s.bgmId || s.customBgm);
  if (musicContinuity === 'continuous' && builtInBed && (sections.length > 1 || sections[0].start !== 0 || sections[0].end !== tl.duration)) {
    const bed = compileAudioPlan({ ...raw, musicCuts: undefined, musicCut: undefined, musicContinuity: 'sectioned', cues: [], silenceIntent: raw.silenceIntent || 'No music notes; keep authored SFX',
      sections: [{ ...raw.sections[0], start: 0, end: tl.duration }] }, tl);
    sections.splice(0, sections.length, ...bed.sections);
    events.splice(0, events.length, ...bed.events);
  }
  for (let ci = 0; ci < rawCuts.length; ci++) {
    const c = rawCuts[ci];
    if (!c || typeof c !== 'object') throw new Error(`audioPlan.musicCuts[${ci}] không hợp lệ`);
    const start = num(c.start, 0, Math.max(.05, tl.duration - .05), `musicCuts[${ci}].start`);
    const end = num(c.end, start + .1, tl.duration, `musicCuts[${ci}].end`);
    const fadeOutMs = optNum(c.fadeOutMs, 5, 250, `musicCuts[${ci}].fadeOutMs`) ?? 65;
    const fadeInMs = optNum(c.fadeInMs, 5, 400, `musicCuts[${ci}].fadeInMs`) ?? 220;
    const cut = { start: +start.toFixed(4), end: +end.toFixed(4), fadeOutMs, fadeInMs };
    const resumeSfx = optText(c.resumeSfx, `musicCuts[${ci}].resumeSfx`, 80);
    if (resumeSfx) {
      const sample = asset(sfxCatalog, resumeSfx, `musicCuts[${ci}].resumeSfx`);
      const resumeAt = Math.min(Math.max(0, tl.duration - .04), resumeSfx === 'riser' ? Math.max(start, end - .18) : end);
      const avail = Math.max(.04, tl.duration - resumeAt);
      const voOverlapsResume = (tl.vo || []).some(v => Number.isFinite(v.t) && v.d > 0 && v.t < resumeAt + .35 && v.t + v.d > resumeAt - .08);
      const baseGain = optNum(c.resumeGain, .1, 1, `musicCuts[${ci}].resumeGain`) ?? .52;
      const gain = voOverlapsResume ? +(baseGain * .78).toFixed(3) : baseGain;
      cut.resumeSfx = sample.id;
      events.push({
        id: unique(`music-cut-resume-${ci}`),
        bus: 'sfx',
        kind: 'sample',
        sampleId: sample.id,
        file: sample.file,
        priority: voOverlapsResume ? '6' : '9',
        duckOverride: voOverlapsResume ? .55 : 1,
        t: +resumeAt.toFixed(4),
        dur: +Math.min(sample.dur, avail).toFixed(4),
        gain,
        pan: 0,
        attack: .006,
        decay: 0,
        release: Math.min(.025, avail / 4),
        sustain: 1,
        filterHz: voOverlapsResume ? 3600 : 20000,
      });
    }
    musicCuts.push(cut);
  }
  for (const c of raw.cues) {
    const anchor = (tl.events || []).find(e => e.id === c.eventId);
    if (!anchor) throw new Error(`audioPlan cue ${c.id}: eventId không tồn tại ${c.eventId}`);
    const t = anchor.t + num(c.offset ?? 0, -2, 2, 'cue.offset');
    num(t, 0, tl.duration - .01, 'cue.t');
    const priority = typeof c.priority === 'number' ? String(num(c.priority, 0, 10, 'cue.priority')) : text(c.priority, 'cue.priority');
    const cueExtra = {};
    const duckOverride = optNum(c.duckOverride, .05, 1, 'cue.duckOverride');
    if (duckOverride !== undefined) cueExtra.duckOverride = duckOverride;
    const panAuto = optBool(c.panAuto, 'cue.panAuto');
    if (panAuto !== undefined) cueExtra.panAuto = panAuto;
    const subtle = optBool(c.subtle, 'cue.subtle');
    const cueFilterHz = optNum(c.filterHz, 20, 20000, 'cue.filterHz');
    if (c.kind === 'action') {
      const id = unique(c.id), section = sections.find(s => t >= s.start && t < s.end);
      const scene = tl.scenes?.[anchor.scene], sceneEnd = scene ? scene.start + scene.dur : tl.duration;
      const available = Math.min(tl.duration, sceneEnd) - t;
      if (available < .01) throw new Error('audioPlan.action: cue nằm ngoài cảnh');
      const group = actionRecipes(subtle ? { ...c, subtle: true } : c, available, arrangementRoot(section));
      group.forEach((n, i) => {
        const merged = cueFilterHz !== undefined ? { ...n, filterHz: Math.min(n.filterHz ?? 20000, cueFilterHz) } : n;
        events.push({ id: unique(`${id}:${i}`), groupId: id, actionType: c.actionType,
          bus: 'sfx', eventId: anchor.id, action: anchor.action, priority, ...cueExtra, t: t + merged.offset, ...recipe(merged, available - merged.offset) });
      });
      continue;
    }
    events.push({ id: unique(c.id), bus: 'sfx', eventId: anchor.id, action: anchor.action, priority, t, ...cueExtra, ...recipe(c, tl.duration - t) });
  }
  if (!events.length && !raw.silenceIntent?.trim()) throw new Error('Không có âm thanh: cần silenceIntent');
  const space = num(raw.space, 0, .5, 'space');
  if (events.length > 4000) throw new Error('audioPlan quá lớn sau khi phối nhạc');
  const out = { version: 2, intent, ending, silenceIntent: raw.silenceIntent || '', source: 'synthetic oscillators/noise and local procedural WAV library; no recorded instruments',
    musicGain: num(raw.musicGain, 0, 1, 'musicGain'), sfxGain: num(raw.sfxGain, 0, 1, 'sfxGain'), duck: num(raw.duck, .05, 1, 'duck'), space,
    ...(raw.embeddedVoMusic ? { embeddedVoMusic: true } : {}),
    musicContinuity: builtInBed ? musicContinuity : 'authored', ...(musicCuts.length ? { musicCuts } : {}), sections, events: events.sort((a, b) => a.t - b.t) };
  if (raw.mix !== undefined) {
    if (!raw.mix || typeof raw.mix !== 'object' || Array.isArray(raw.mix)) throw new Error('audioPlan.mix cần object');
    out.mix = {};
    if (raw.mix.mode !== undefined) {
      if (!['balanced', 'legacy'].includes(raw.mix.mode)) throw new Error('audioPlan.mix.mode không hợp lệ');
      out.mix.mode = raw.mix.mode;
    }
    for (const [key, lo, hi] of [['musicDb', -30, -3], ['sfxDb', -24, 0], ['musicDuckDb', -8, 0], ['sfxDuckDb', -6, 0]])
      if (raw.mix[key] !== undefined) out.mix[key] = num(raw.mix[key], lo, hi, `mix.${key}`);
  }
  const reverbTime = optNum(raw.reverbTime, 0, 4, 'reverbTime');
  if (reverbTime !== undefined) out.reverbTime = reverbTime;
  const reverbWet = optNum(raw.reverbWet, 0, .5, 'reverbWet');
  if (reverbWet !== undefined) out.reverbWet = reverbWet;
  return out;
}

export const AUDIO_PLAN_SYSTEM = `Bạn là AUDIO DESIGNER V4. Chỉ trả JSON; bạn thiết kế âm thanh, không viết code hình hay score(K).
Lập nhạc theo cảm xúc/nội dung, không quota SFX, không mặc định vòng hợp âm. Có thể im lặng có chủ đích.
Có tone/noise tổng hợp và thư viện WAV tổng hợp sẵn trên máy (không phải nhạc cụ/foley thu thật). Chỉ chọn ID, không viết đường dẫn hay URL.
SFX sampleId: ${sfxCatalog.map(e => `${e.id} (${e.category}, ${e.dur}s)`).join(', ')}.
BGM bgmId: ${bgmCatalog.map(e => `${e.id} (${e.mood}, ${e.bpm} BPM, ${e.bars} bars)`).join(', ')}.
Mặc định musicContinuity:"continuous": MỘT section duy nhất start:0,end:timeline.duration, giữ cùng giọng, BPM, nhạc cụ và mức năng lượng xuyên video. Không chuyển ambient → tension → chill khi đổi cảnh; SFX chịu trách nhiệm nhấn hành động. Chỉ chọn musicContinuity:"sectioned" khi người dùng yêu cầu rõ đổi nhạc/chương âm nhạc.
Ưu tiên chọn bgmId + bgmGain (thường .28–.38, mức tương đối), notes:[] từ kho ${bgmCatalog.length} track thật BGM bgmCatalog ở trên cho hợp chủ đề/cảm xúc. Chỉ dùng section.arrangement (nhạc synth dự phòng) khi thật sự không có bgmId phù hợp; không chọn cả hai. Runtime nối nền built-in thành một bed duy nhất khi continuous, giữ bộ nhạc đầu tiên; hãy chọn bộ đầu tiên hợp toàn video.
arrangement (chỉ dùng dự phòng): {style:"ambient|chill|upbeat|cinematic|tension",energy:0..1,rootMidi:36..72,mode:"minor|major",layers:["bass","pad","arp","lead","drums"]}. Engine tạo bè/nốt/nhịp thật, áp groove swing/humanize/velocity; đổi energy/layers theo chương. voicing chọn các bè khi không có layers; harmonyPreset hỗ trợ Am-F-C-G, C-G-Am-F, Dm-Bb-F-C. Không cần tự liệt kê hàng trăm nốt.
Với plan generator.version=1, giữ arrangement.motif (4 bậc 0..6), arc ([{at:0..1,energy:0..1}] tăng at), palette ({padWave,leadWave,arpWave,filterHz}) và một section xuyên video trừ khi yêu cầu sửa rõ các trường đó. Chỉnh âm lượng thì chỉ sửa gain/mix, không đổi motif hay cue.
SFX theo hành động: {id,eventId,offset:0,priority,kind:"action",actionType:"typing|counter|node-connect|reveal|impact|transition|success|glitch|click|comedy-freeze|wrong|correct|whip|paper|highlight|stamp|teletype",gain:.6,pan:0,count?:1..24,span?:.03..2}. Một nhóm tạo chuỗi âm nhỏ bám event: typing cho chữ gõ, counter cho số chạy, node-connect cho kết nối, reveal cho nhãn/chip, click cho thao tác chuột/UI, whip cho chuyển cảnh nhanh/speedramp, comedy-freeze cho cú ngắt hài/twist (đi cùng musicCuts), correct/wrong cho đúng-sai, paper cho lật/trải hồ sơ (paper-slide/paper-flip), highlight cho bút dạ quang, stamp cho đóng mộc, teletype cho tọa độ/archive. Chỉ chọn hành động có trong hình; impact dành cho điểm lớn (gain .7, duckOverride:1), transition dùng glide êm. Tránh whoosh liên tiếp. Không ép quota SFX, cho phép khoảng thở. Nếu visualPresentation là "world_action" hoặc sfxMode là "minimal", CHỈ đặt 2–6 SFX thật sự là điểm nhấn lớn (cách nhau >=5s), tránh hẳn tiếng UI (pop/node-connect/click/typing/teletype/counter). Nếu sfxMode là "off", trả cues:[] và sfxGain:0.
Nếu làm Creator Shorts có cú twist hài/ngắt nhịp đột ngột, thêm musicCuts:[{start,end,fadeOutMs?:40,fadeInMs?:180,resumeSfx?:"vine-boom|whip-fast|mouse-click"}] (tối đa 2 lần, dài 0.25–1.5s) để câm hẳn nhạc nền rồi thả drop lại.
Mixer mặc định balanced: chuẩn mức nguồn BGM, giới hạn duck tự động để không mất nhạc. musicGain .3, sfxGain .7 là mức danh định; duck .65 khoảng -4dB, không cần nhân thêm gain nhỏ ở nhiều tầng. mix tùy chọn:{mode:"balanced",musicDb:-10,sfxDb:0,musicDuckDb:-4,sfxDuckDb:-.5}. musicGain hoặc sfxGain bằng 0 vẫn là chủ đích tắt bus. SFX gain .5-.7 là mức nghe rõ; gain < .4 sẽ bị duck dưới VO và gần như không nghe thấy.
Runtime lặp BGM và đồng bộ BPM theo groove.bpm hoặc timeline.bpm bằng playbackRate (có đổi cao độ); fade hai đầu, tự duck dưới VO.
Note sample: {id,offset,kind:"sample",sampleId,gain,pan,dur?}; cue sample: {id,eventId,offset:0,priority:"nhẹ",kind:"sample",sampleId,gain,pan,dur?}. dur mặc định bằng độ dài mẫu kẹp theo thời gian còn lại.
space là WET SEND GAIN tuyến tính từ 0 đến 0.5, KHÔNG phải thời gian reverb. priority là ghi chú chữ hoặc số mức ưu tiên 0..10.
Schema: {intent,ending,silenceIntent,musicContinuity:"continuous",musicGain:0..1,sfxGain:0..1,duck:.05..1,space:0.12,
 musicCuts?:[{start,end,fadeOutMs?:40,fadeInMs?:180,resumeSfx?:string}],
 sections:[{id,start,end,intent,harmony,timbre,bgmId?,bgmGain?:0...8,groove?:{bpm:40..240,swing:0..0.4,humanizeMs:0..20,velocityJitter:0..0.5},voicing?:{bass,pad,arp,lead},harmonyPreset?,notes:[{id,offset,kind:"tone|noise",dur,attack,decay,release,sustain:0..1,gain:0...8,pan:-1..1,filterHz:20..20000,wave:"sine|triangle|sawtooth|square",midi:0..127,endMidi:0..127}]}],
 cues:[{id,eventId,offset,priority,duckOverride?:.05..1,panAuto?,kind,dur,attack,decay,release,sustain,gain:.5..8,pan,filterHz,wave,midi,endMidi}]}
Nếu tự viết nhạc tone/noise thay vì BGM, viết 3-4 bè bass/pad/arp/lead rõ ràng; tránh chồng thêm nhạc dày lên BGM đã chọn.
Dung groove: swing 0.05..0.2, humanizeMs 3..10, velocityJitter 0.1..0.3 de tiet tau co ho hap; khong xep tat ca not dung luoi cung.
space vẫn là wet gain 0..0.5; reverbTime (giây, 0..4) và reverbWet (0..0.5) tùy chọn để điều khiển không gian.
musicGain ~0.3 khi co loi; giu khoang tho cho VO, giam mat do not khi loi noi day.
Tất cả số theo giây trừ MIDI/gain. notes.offset local từ section.start, note kết thúc trước section.end. attack+decay+release<=dur.
musicGain khoảng .3 khi có lời; tự quyết theo chủ đích. Không dùng MIDI cho noise. Cue neo eventId thật từ timeline và offset tối đa ±2 giây.
Mô tả section harmony/timbre rõ; tự viết MIDI khi dùng notes, hoặc để arrangement tạo bè. sections/cues có thể rỗng; nếu tất cả rỗng cần silenceIntent.
Giữ khoảng thở cho lời; ending giải thích cách âm thanh kết thúc. Không kéo âm vượt timeline.duration.`;
