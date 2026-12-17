/* Lập timeline: đặt từng câu thoại theo độ dài TTS thật, rồi làm tròn mỗi cảnh lên số nguyên bar
   → ranh giới cảnh luôn rơi đúng nhịp, hình/SFX/nhạc đều bám vào cùng một đồng hồ. */
import { getFormat } from './presets.mjs';
import { continuityPlan } from './design.mjs';
import { sharedDesignRuntime } from './shared-design.mjs';
import { normalizeCaptionStyle } from './caption-styles.mjs';

const r3 = x => +x.toFixed(3);
const r4 = x => +x.toFixed(4);

/** Local speech/event bounds before lead/tail. Positive offsets need real scene time. */
export function speechEventBounds(scene) {
  let speech = 0, start = 0, end = 0;
  const voices = new Map();
  (scene.lines || []).forEach((line, i) => {
    if (i) speech += line.gap ?? .2;
    voices.set(line.id, { ...line, local: speech });
    speech += +line.d || 0;
  });
  end = speech;
  for (const event of scene.events || []) {
    const a = event.anchor || {};
    if (!a.utteranceId) continue;
    const voice = voices.get(a.utteranceId);
    if (!voice || !(voice.d > 0)) continue;
    const unit = a.unit == null ? null : voice.syl?.[a.unit];
    if (a.unit != null && !unit) continue;
    let rel = 0;
    if (unit) rel = a.edge === 'end' ? unit.t1 : unit.t0;
    else if (typeof a.phrase === 'string' && a.phrase.trim()) rel = voice.d * (a.edge === 'end' ? 0.85 : 0.35);
    else if (Number.isFinite(a.frac)) rel = voice.d * Math.max(0, Math.min(1, Number(a.frac)));
    else rel = a.edge === 'end' ? voice.d : 0;
    const at = voice.local + rel + (a.offset || 0);
    if (Number.isFinite(at)) { start = Math.min(start, at); end = Math.max(end, at); }
  }
  return { speech, lead: -start, end };
}

/**
 * @param scenes [{name, bars?, lead?, intensity?, lines:[{text, say, gap?, d, file}]}]
 * @returns {{bpm,bar,fps,duration,scenes:[{index,name,start,dur,bars,intensity}],vo:[{scene,t,d,x,say,file}]}}
 */
export function buildTimeline({ scenes, bpm = 128, fps = 30, timing = 'bars', target = 0 }) {
  if (timing === 'editorial') return buildFreeTimeline({ scenes, bpm, fps, target, allocateSlack: false });
  if (timing === 'free') return buildFreeTimeline({ scenes, bpm, fps, target });
  const BAR = 4 * 60 / bpm; let cursor = 0; const outScenes = [], vo = [];
  scenes.forEach((sc, k) => {
    const lead = sc.lead ?? (k === 0 ? .75 : .6); let t = lead; const lines = [];
    sc.lines.forEach((ln, i) => { if (i > 0) t += ln.gap ?? .25; lines.push({ ...ln, local: t }); t += ln.d; });
    /* Số bar do NỘI DUNG quyết định — lời bình là đồng hồ chính, không phải model xin.
       Đo trên project 60s: model xin 4–5 bar cho ~2.2 bar lời → 24s im lặng (48% video không tiếng). */
    const bars = Math.max(1, Math.ceil(t / BAR - 1e-9)), dur = r4(bars * BAR);
    /* `content` = giây NỘI DUNG thật (lead + gap + lời) trước khi tròn. Port trôi cần hiệu
       `Σ(dur − content)` — phần lưới THỰC của build này — thay cho cận trên `bar × số cảnh`, vì cận
       trên đó từng gọi một build thừa 10 s là "thừa lời" và bảo model cắt chữ trong khi 8,25 s là lưới. */
    outScenes.push({ index: k, name: sc.name, start: r4(cursor), dur, bars, content: r4(t), intensity: sc.intensity });
    lines.forEach(ln => vo.push({ scene: k, ...(ln.id ? { utteranceId: ln.id } : {}), t: r3(cursor + ln.local), d: ln.d, x: ln.text, say: ln.say, file: ln.file, ...(ln.beatRole ? { beatRole: ln.beatRole } : {}), ...(ln.dramaticPause ? { dramaticPause: true } : {}), ...(ln.emphasis ? { emphasis: ln.emphasis } : {}), ...(ln.syl ? { syl: ln.syl } : {}) }));
    cursor = r4(cursor + dur);
  });
  return { bpm, bar: r4(BAR), fps, duration: r4(cursor), scenes: outScenes, vo };
}

/** Frame-aligned scene lengths. Voice can constrain a shot; it never determines its genre or bar grid. */
export function buildFreeTimeline({ scenes, bpm = 100, fps = 30, target = 0, allocateSlack = true }) {
  const data = scenes.map(sc => {
    let t = sc.lead ?? .15;
    const lines = (sc.lines || []).map((ln, i) => {
      if (!(ln.d > 0)) throw new Error('Voice duration missing');
      if (i) t += ln.gap ?? .2;
      const row = { ...ln, local: t }; t += ln.d; return row;
    });
    const heldUntil = allocateSlack ? 0 : Math.max(0, ...(sc.holds || []).filter(h => h.pauseIntent && (h.visualActivity || h.soundIntent)
      && h.start >= 0 && h.end > h.start && h.payoff >= h.start && h.payoff <= h.end).map(h => +h.end || 0));
    const eventEnd = !allocateSlack && lines.length ? (sc.lead ?? .15) + speechEventBounds(sc).end : 0;
    const content = Math.max(lines.length ? t + (sc.tail ?? .3) : .1, heldUntil, eventEnd);
    return { sc, lines, content, minimum: Math.max(1, Math.ceil(content * fps - 1e-8)) };
  });
  const noSpeechVideo = data.every(d => !d.lines.length);
  const allocate = allocateSlack || noSpeechVideo;
  const minimum = data.reduce((n, d) => n + d.minimum, 0);
  const desired = Math.round((target > 0 ? target : scenes.reduce((n, s) => n + (s.dur || 5), 0)) * fps);
  const total = allocate ? Math.max(minimum, desired) : minimum;
  const slack = total - minimum;
  const weights = data.map(d => Math.max(.01, (d.sc.dur || 5) * fps - d.minimum));
  const sum = weights.reduce((a, b) => a + b, 0), allocations = weights.map(w => slack * w / sum);
  const frames = data.map((d, i) => d.minimum + Math.floor(allocations[i]));
  let left = total - frames.reduce((a, b) => a + b, 0);
  const order = allocations.map((v, i) => ({ i, remainder: v - Math.floor(v) })).sort((a, b) => b.remainder - a.remainder);
  for (let k = 0; k < left; k++) frames[order[k % order.length].i]++;
  let cursor = 0; const out = [], vo = [], bar = 240 / bpm;
  data.forEach((d, i) => {
    const start = cursor / fps, dur = frames[i] / fps;
    out.push({ index: i, name: d.sc.name, start, dur, bars: dur / bar, content: d.content, intensity: d.sc.intensity,
      slack: r4(Math.max(0, dur - d.content)), holds: d.sc.holds || [] });
    for (const ln of d.lines) vo.push({ scene: i, ...(ln.id ? { utteranceId: ln.id } : {}), t: r4(start + ln.local), d: ln.d, x: ln.text, say: ln.say, file: ln.file,
      ...(ln.beatRole ? { beatRole: ln.beatRole } : {}), ...(ln.dramaticPause ? { dramaticPause: true } : {}),
      ...(ln.emphasis ? { emphasis: ln.emphasis } : {}),
      ...(ln.syl ? { syl: ln.syl, sylSrc: ln.sylSrc } : {}) });
    cursor += frames[i];
  });
  return { timing: allocateSlack ? 'free' : 'editorial', bpm, bar: r4(bar), fps, duration: cursor / fps,
    ...(allocateSlack ? {} : { target, unassignedSlack: noSpeechVideo ? 0 : r4(Math.max(0, desired - total) / fps) }),
    allocatedSlack: r4(slack / fps), scenes: out, vo };
}

/**
 * Custom VO timeline locked to exact uploaded audio timestamps [seg.start, seg.end] (0ms drift).
 * Scene cuts snap to real musical beats inside inter-scene pauses when musicRhythm is present.
 */
export function buildCustomVoTimeline({ scenes = [], customVo, bpm = 100, fps = 30, musicRhythm = null } = {}) {
  const segs = Array.isArray(customVo?.segments) ? customVo.segments : [];
  if (!segs.length || !(customVo?.duration > 0)) {
    throw new Error('buildCustomVoTimeline cần customVo có segments và duration > 0');
  }
  const segById = new Map(segs.map((s, idx) => [s.id || `u${idx + 1}`, s]));
  let flatIdx = 0;
  const boundScenes = scenes.map(sc => {
    const lines = (sc.lines || []).map(ln => {
      const seg = segById.get(ln.id) || segById.get(ln.utteranceId) || segs[flatIdx];
      flatIdx++;
      if (!seg || !(seg.d > 0)) throw new Error(`Thiếu phân đoạn Custom VO cho câu ${ln.id || flatIdx}`);
      return {
        ...ln,
        start: +seg.start,
        end: +seg.end,
        d: +seg.d,
        file: seg.file || ln.file,
        syl: seg.syl || ln.syl,
        sylSrc: seg.sylSrc || ln.sylSrc || 'interpolated',
      };
    });
    return { sc, lines };
  });

  const beats = Array.isArray(musicRhythm?.beats) ? musicRhythm.beats : [];
  const barSet = new Set((Array.isArray(musicRhythm?.bars) ? musicRhythm.bars : []).map(b => +Number(b).toFixed(2)));
  const starts = new Array(boundScenes.length).fill(0);

  for (let si = 1; si < boundScenes.length; si++) {
    const curLines = boundScenes[si].lines;
    const prevLines = boundScenes[si - 1].lines;
    const prevBound = starts[si - 1] + 1 / fps;
    const firstStart = curLines.length ? curLines[0].start : Math.max(prevBound, (prevLines.at(-1)?.end ?? prevBound) + 0.1);
    const prevEnd = prevLines.length ? prevLines.at(-1).end : starts[si - 1];
    const maxAllowed = Math.max(prevBound, Math.floor(firstStart * fps) / fps);
    let cut = maxAllowed;

    if (firstStart - prevEnd >= 0.25 && beats.length) {
      const wLo = prevEnd + 0.04;
      const wHi = firstStart;
      const mid = (wLo + wHi) * 0.5;
      const candidates = beats.filter(b => b >= wLo && b <= wHi);
      if (candidates.length) {
        candidates.sort((a, b) => {
          const aBar = barSet.has(+Number(a).toFixed(2)) ? 1 : 0;
          const bBar = barSet.has(+Number(b).toFixed(2)) ? 1 : 0;
          if (aBar !== bBar) return bBar - aBar;
          return Math.abs(a - mid) - Math.abs(b - mid);
        });
        cut = Math.floor(candidates[0] * fps) / fps;
      }
    }
    starts[si] = Math.max(prevBound, Math.min(maxAllowed, cut));
  }

  const lastStart = starts.length ? starts[starts.length - 1] : 0;
  const totalFrames = Math.max(Math.round(lastStart * fps) + 1, Math.round(customVo.duration * fps));
  const totalDur = totalFrames / fps;
  const bar = 240 / (bpm || 100);
  const out = [];
  const vo = [];

  for (let i = 0; i < boundScenes.length; i++) {
    const { sc, lines } = boundScenes[i];
    const start = Math.round(starts[i] * fps) / fps;
    const nextStart = i + 1 < boundScenes.length ? Math.round(starts[i + 1] * fps) / fps : totalDur;
    const dur = Math.max(1 / fps, +(nextStart - start).toFixed(4));
    const heldUntil = Math.max(0, ...(sc.holds || [])
      .filter(h => h.pauseIntent && (h.visualActivity || h.soundIntent) && h.start >= 0 && h.end > h.start && h.payoff >= h.start && h.payoff <= h.end)
      .map(h => +h.end || 0));
    const lastEnd = lines.length ? lines.at(-1).end - start : 0;
    const content = Math.min(dur, Math.max(lastEnd, heldUntil, 0.1));
    out.push({
      index: i,
      name: sc.name,
      start: r4(start),
      dur: r4(dur),
      bars: dur / bar,
      content: r4(content),
      intensity: sc.intensity,
      slack: r4(Math.max(0, dur - content)),
      holds: sc.holds || [],
    });
    for (const ln of lines) {
      vo.push({
        scene: i,
        ...(ln.id ? { utteranceId: ln.id } : {}),
        t: r4(ln.start),
        d: ln.d,
        x: ln.text,
        say: ln.say,
        file: ln.file,
        ...(ln.beatRole ? { beatRole: ln.beatRole } : {}),
        ...(ln.dramaticPause ? { dramaticPause: true } : {}),
        ...(ln.emphasis ? { emphasis: ln.emphasis } : {}),
        ...(ln.syl ? { syl: ln.syl, sylSrc: ln.sylSrc } : {}),
      });
    }
  }

  return {
    timing: 'editorial',
    bpm,
    bar: r4(bar),
    fps,
    duration: r4(totalDur),
    target: customVo.duration,
    unassignedSlack: 0,
    allocatedSlack: 0,
    customVoTrack: {
      file: customVo.file || 'vo/uploaded-vo.wav',
      dur: customVo.duration,
      hasEmbeddedMusic: Boolean(customVo.rhythm?.hasEmbeddedMusic),
    },
    scenes: out,
    vo,
  };
}

/** Whitespace-separated spoken units (Vietnamese syllable-like units, English lexical words). */
export const spokenUnits = text => String(text || '').trim().split(/\s+/).filter(Boolean).length;
/** A short-clip estimate. Use measured rate only when it came from several clips. */
export const shortClipRate = (language = 'vi', rate) => rate?.lines >= 7 && +rate?.spokenUnitsPerSec > 0
  ? +rate.spokenUnitsPerSec : language === 'vi' ? 5.1 : 2.7;
/**
 * GIÂY CƠ HỌC đã đo của chính project này: `speechRateOf` ghi `gridSeconds = duration − lời`, tức
 * lead + tail + gap + làm tròn lên frame của mọi cảnh. Chỉ dùng khi có bằng chứng đủ dày (≥7 đoạn
 * WAV thật) — cùng cái cổng mà mọi nơi lấy `rate` đang dùng.
 */
export const measuredOverheadSec = rate => +rate?.lines >= 7 && rate?.speechBased === true && +rate.gridSeconds > 0
  ? +rate.gridSeconds : 0;
/**
 * @param overheadSec giây cơ học; mặc định TỰ LẤY từ `rate` đã đo để không tồn tại nguồn số thứ hai.
 *   `buildFreeTimeline` chế độ editorial cho `video = lời + mechanical`, nên bản lời nhắm đúng
 *   `duration * voiceFraction` vẫn ra video NGẮN HƠN yêu cầu đúng phần đó — đây là `unassignedSlack`
 *   từng làm chết build 20261016-151137 (lời 102.94 + 8.83 lưới = 111.77s / xin 120s).
 */
export function speechBudgetOf({ duration = 30, language = 'vi', rate, voiceFraction = .65, fallbackRate, overheadSec } = {}) {
  const measured = rate?.speechBased !== false && +rate?.spokenUnitsPerSec > 0;
  const spokenUnitsPerSec = measured ? +rate.spokenUnitsPerSec : +fallbackRate > 0 ? +fallbackRate : language === 'vi' ? 4.6 : 2.6;
  const fraction = Math.max(0, Math.min(1, +voiceFraction || 0));
  const d = Math.max(0, +duration || 0), mechanical = Math.max(0, +(overheadSec ?? measuredOverheadSec(rate)) || 0);
  const targetSec = d * fraction, restCapSec = d * .95, filmFloorSec = Math.max(0, d - mechanical);
  /* Có số đo lưới thì nhắm giữa (sàn để video đủ) và trần nghỉ — nhằm sát fraction cũ là chắc chắn thiếu. */
  const aimSec = mechanical > 0 ? Math.min(Math.max(targetSec, (filmFloorSec + restCapSec) / 2), restCapSec) : targetSec;
  return { spokenUnitsPerSec, speechTargetSec: r3(aimSec), textBudget: Math.round(aimSec * spokenUnitsPerSec),
    voiceFraction: fraction, measured, mechanicalOverheadSec: r3(mechanical),
    unit: 'whitespace-separated spoken units' };
}

/** Ngưỡng nhịp: im lặng tối đa giữa hai câu / đuôi im lặng / tỉ lệ có tiếng. */
export const PACE = { maxGap: 2.6, tail: 2.0, ratio: .5 };

/** Ngân sách lời TÍNH TRƯỚC theo giây thật — một nguồn duy nhất cho cả prompt lẫn cổng trôi.
    Số ĐO trên 41 build tiếng Việt ở projects/, rồi chốt theo median của hai build ≥90 s
    (20261011-013617: 56 dòng/574 từ/121.875s → 2.18 s/dòng, 4.71 từ mỗi giây video;
     20261011-024318: 56 dòng/447 từ/114.375s → 2.04 s/dòng, 3.91 từ mỗi giây video).
    Vì sao lấy hai build DÀI chứ không lấy median 41 build (2.53 s/dòng, 3.54 từ/giây):
    yêu cầu càng dài thì model viết câu CÀNG NGẮN, nên build dài nằm ở ĐUỐI của phân phối giây/câu —
    mà cổng trôi 15 % lại cắt đúng vào vùng build dài (đo: hai build 180 s ra 121.9 s và 114.4 s, −32 %).
    Hiệu định theo vùng mà cổng sống là có chủ đích, không phải chọn số đẹp.
    `wordsPerVideoSec` đếm trên GIÂY VIDEO (cả khoảng lặng) chứ không phải giây lời tinh — vì thứ
    phải khớp là độ dài timeline; 574/121.875 = 4.71 chứ không phải 574/(121.875×0.77) = 6.1.
    Tên trường cũ là `wps` gây nhầm với vận tốc đọc của TTS, chính là một phần của lỗi.
    Từ 13/10 đây là số của dải DÀI (≥76 s); build ngắn hơn đi theo CALIB_BANDS bên dưới — cùng một
    phép kiểm chứng: số chỉ được đổi khi nó giải thích được một độ lệch ĐÃ ĐO trên build thật. */
export const CALIB = {
  vi: { secPerLine: 2.11, wordsPerVideoSec: 4.31 },
  /* en: CHƯA ĐO TRÊN BUILD THẬT (toàn bộ projects/ đều tiếng Việt) — giữ nguyên hành vi cũ
     3.2 s/câu + 2.0 từ/giây, không bịa số. Lượt dựng tiếng Anh đầu tiên sẽ tự tái hiệu định qua `rate`. */
  en: { secPerLine: 3.2, wordsPerVideoSec: 2.0 },
};

/* CALIB THEO DẢI THỜI LƯỢNG — đo 13/10 trên 51 project có đủ timeline.json + storyboard.json
   (median giây/câu và từ/giây-video, chia theo độ dài build thật):
     ≤45 s   n=33  2.73 / 3.36 (trải 1.99–5.00)     46–75 s  n=9  2.53 / 3.56 (2.21–4.02)
     76–120 s n=6  2.29 / 3.58 (2.04–2.81)          >120 s   n=3  2.54 / 4.27 (2.18–2.63)
   ÁP DỤNG hai dải dưới, giữ CALIB cho ≥76 s. Tiêu chí chọn là SỐ ĐO ĐƯỢC, không phải "dải nào có median
   thì dùng": với chính CALIB, dự đoán overshoot = (d/2.11) × spl_dải − d.
     30 s: 14 câu × 2.73 = 38 s → +27 % — và build thật 20261012-103534 (xin 30 s) ra đúng 37.5 s.
     60 s: 28 câu × 2.53 = 71 s → +18 %, vượt trần 15 % của cổng trôi ⇒ dải giữa cũng phải đổi.
     76 s: 36 câu × 2.29 = 82 s → +8 % (NẰM TRONG ngưỡng) và 120 s: 57 câu × 2.118 = 114.4 s → −4.7 %,
   tức ≥76 s không có lỗi để sửa, trong khi dải 76–120 (n=6, trải 2.04–2.81) lại MÂU THUẪN với bằng chứng
   mạnh nhất vùng đó: build 120 s đã nghiệm thu (160122) tự đo 2.007–2.118 s/câu, khớp CALIB 0.4 %.
   Đổi sang 2.29 sẽ xin 52 dòng ≈ −12.5 % — TỆ hơn số đang có. Vì vậy <76 s theo dải, ≥76 s theo CALIB,
   và `rate` của chính project (vòng tự hiệu định) vẫn thắng cả bảng. */
/* CALIB THEO DẢI — HAI THÀNH PHẦN (đo lại 13/10 trên 52 project có đủ timeline.json + storyboard.json).
   Bản trước (2.73 / 2.53 s mỗi câu) ĐÃ NHIỄM ĐƠN VỊ: `speechRateOf` cũ chia GIÂY VIDEO cho số dòng,
   mà giây video = giây đọc thật + phần lưới bar + khoảng lặng. Số median toàn dải trên 52 project:
     ≤45 s   n=30  s/câu VIDEO 2,81 trong khi s/câu LỜI THỰC 1,81 | lưới+lặng 1,88 s/CẢNH | 2,12 câu/cảnh
     46–75 s n=13  2,53 / 1,75                                  | 2,48 s/cảnh              | 3,01 câu/cảnh
     76 s+   n=9   2,54 / 2,03                                  | 2,01 s/cảnh              | 4,83 câu/cảnh
   Vì sao đơn vị sai lại chỉ giết video NGẮN: phần dôi ≈ số cảnh × 1,9 s là SỐ TUYỆT ĐỐI. Ở 120 s nó là
   15 % (vừa trần cổng trôi), ở 30 s nó là 37 %, ở 15 s nó là ~65 % — tức bảng một thành phí không thể
   hội tụ ở video ngắn dù model viết đúng số dòng được xin.
   Bảng mới dùng MỘT CÔNG THỨC CỘNG ĐƯỢC (aggregate, không phải median-of-ratios: Σlời/Σdòng +
   Σlưới/Σcảnh nên reconstructed total khớp actual total tới từng chữ số):
     duration ≈ lines × secPerLine + (lines / linesPerScene) × overheadPerScene
     ⇒ lines = round(duration / (secPerLine + overheadPerScene / linesPerScene))
   Kiểm chứng dự đoán trên chính số median thật: 15 s → 6 câu ≈ 16,5 s (+10 %); 30 s → 11 câu ≈ 29,3 s
   (−2 %, build thật 30 s median đúng 12 câu/6 cảnh ra 30,9 s); 60 s → 23 câu ≈ 59,5 s; 46 s → 18 câu.
   DẢI ≥76 s GIỮ NGUYÊN CALIB một thành phần: đường 120 s đã NGHIỆM THU (−4,7 %, QA PASS) và spl_video
   2,11 tự nó đã hấp thụ phần lưới ở tỷ lệ dòng/cảnh của video dài — trừ thêm lưới vào đó sẽ xin thiếu
   (49 dòng ≈ 100 s = −17 %, tự tay tạo lỗi mới). Số 2,01 s/cảnh của dải dài chỉ được ghi để BÁO, không
   dùng để lập ngân sách. `rate` của chính project vẫn thắng cả bảng. */
export const CALIB_BANDS = [
  { id: 'short', max: 45, n: 30, secPerLine: 1.81, wordsPerVideoSec: 3.197, overheadPerScene: 1.88, linesPerScene: 2.12, twoTerm: true,
    why: 'video NGẮN bị lưới bar ăn gần một phần ba: lời thực 1,81 s/câu nhưng MỖI CẢNH bị cộng thêm ~1,88 s vì buildTimeline tròn cảnh lên số bar chẵn + khoảng lặng mở cảnh, và các build thật chạy 2,12 câu/cảnh — nên phải trừ phần lưới đó TRƯỚC khi chia. Bằng chứng: build 20261012-103534 xin 30 s ra đúng 37,5 s (+27 %) dù viết 14 câu = đúng số câu bảng cũ (2,73) yêu cầu; build 20261013-064037 xin 20 s ra 30 s (+50 %) với 10 câu trong khi bảng chỉ xin 7' },
  { id: 'mid', max: 75, n: 13, secPerLine: 1.754, wordsPerVideoSec: 3.34, overheadPerScene: 2.483, linesPerScene: 3.01, twoTerm: true,
    why: 'dải 46–75 s: 1,754 s/câu lời thực + 2,48 s lưới mỗi cảnh với 3,01 câu/cảnh; bảng cũ 2,53 (nhiễm lưới) cho ra 24 câu/60 s tức dự đoán 60 s nhưng build thật median 21 câu → −6 %, trong khi brief 20 s+ thì cùng bảng lại overshoot — vì lỗi là đơn vị, không phải con số' },
  /* Dải dài là dải CUỐI CÙNG còn giữ công thức một thành phần, và nó giữ vì một lệnh đo n=2 cộng một
     lý do sai đơn vị. Số dưới là AGGREGATE cộng được trên 21 project tiếng Việt 76–120 s có WAV thật
     trong projects/ (Σlời 2092,10 / Σdòng 929 · Σdôi 362,27 / Σcảnh 174 · Σtừ 9189 / Σvideo 2454,38),
     đo lại 14/10 bằng /d/tmp/agg-long-band.mjs — ca đo đầu (n=19) đã bị mẫu mới đè trong ngày. */
  { id: 'long', max: 120, n: 21, secPerLine: 2.252, wordsPerVideoSec: 3.744, overheadPerScene: 2.082, linesPerScene: 5.339, twoTerm: true,
    why: 'dải 76–120 s: 2,252 GIÂY ĐỌC mỗi câu + 2,082 s lưới mỗi cảnh với 5,339 câu mỗi cảnh; 3,744 từ mỗi giây video. Lý do cũ ("2,11 đã hấp thụ lưới, trừ nữa là xin thiếu") sai đơn vị: giây-VIDEO/câu của dải này là 2,642 (Δ 0,532 so với 2,11) còn giây-ĐỌC là 2,252 (Δ 0,142). Hiện trường: build 20261013-203317 viết đúng ngân sách cũ (60 câu/12 cảnh) ra 146 s = +21,7 %, không MP4, 199k token' },
];

/** Số dùng cho MỘT lượt lập kế hoạch. `basis`/`src` là hai cách NÓI về cùng một nguồn số — prompt cần cả
    câu giải thích, advice của cổng trôi chỉ cần mệnh đề nguồn. Đặt ở đây để prompts.mjs không sao chép
    hằng số: bản sao thứ hai chính là cách build 180 s chết (prompt nói 2.9 trong khi cổng đo 4.71). */
export function calibFor(language = 'vi', duration = 0) {
  const base = CALIB[language] || CALIB.vi;
  const band = language === 'vi' && +duration > 0 ? CALIB_BANDS.find(b => +duration <= b.max) : null;
  if (band) return {
    ...band, band: band.id,
    src: `median ${band.n} build tiếng Việt ≤${band.max} s đã dựng thật`,
    /* Đơn vị phải được nêu TRONG câu cơ sở vì hai số cùng tên "s mỗi câu" đã từng lệch nhau 1,5×:
       đây là GIÂY LỜI THỰC (Σ độ dài WAV / số câu), phần dôi do lưới bar nói riêng bằng một số. */
    basis: `median ${band.n} build tiếng Việt ≤${band.max} s đã dựng thật: ${band.secPerLine} GIÂY ĐỌC THỰC mỗi câu (${band.wordsPerVideoSec} từ mỗi giây video, ${band.linesPerScene} câu mỗi cảnh), và MỖI CẢNH còn bị cộng thêm ~${band.overheadPerScene} s vì buildTimeline tròn cảnh lên số bar chẵn + khoảng lặng mở cảnh — nên ${band.max} s trở xuống phải trừ phần lưới đó trước khi chia (${band.why})`,
  };
  if (language !== 'vi') {
    const name = { en: 'tiếng Anh' }[language] || language;
    return {
      ...base, band: 'unmeasured',
      src: `${name} chưa có build thật để đo — ước lợi`,
      basis: `${base.secPerLine} s mỗi câu và ${base.wordsPerVideoSec} từ mỗi giây video là ƯỚC LỢI — ${name} chưa có build thật nào để đo, lượt dựng đầu sẽ tự hiệu định theo số đo thật.`,
    };
  }
  return {
    ...base, band: 'long-fallback', n: 2,
    /* Chỉ còn đường này khi duration > 120 — mà clampDuration chặn ở 120 nên thực tế không tới. Giữ
       riêng một nhãn để không ai nhầm nó với band 'long' ĐÃ ĐO ở trên: hai số cùng tên "2,11 s/câu"
       mà một cái là giây đọc, một cái là giây video chính là cách build 180 s chết. */
    src: 'median hai build tiếng Việt ≥90 s đã đo (cũ, n=2)',
    basis: `median HAI BUILD TIẾNG VIỆT ≥90 s đã dựng thật (${base.secPerLine} s mỗi câu, ${base.wordsPerVideoSec} từ mỗi giây video) — yêu cầu càng dài thì câu viết càng ngắn, mà cổng thời lượng lại cắt đúng vào vùng video dài, nên không lấy median của mọi build.`,
  };
}

/** Ngân sách lời + lưới cho MỘT lượt lập kế hoạch. Bản hai thành phần (≤75 s) cộng thêm phần dôi mà
    `buildTimeline` gây ra: mỗi cảnh được `ceil(t/BAR)` nên video luôn dài hơn lời ~1,9 s/cảnh.
    `rate` = speechRateOf của lượt dựng trước trong cùng project → cả ba số (s/câu lời thực,
    giây lưới mỗi cảnh, câu mỗi cảnh) được thay bằng số ĐO của chính video đó khi có. */
export function durationPlan({ duration = 0, language = 'vi', scenes = 6, rate = null } = {}) {
  const c = calibFor(language, duration);
  const d = +duration || 0;
  const twoBand = !!c.twoTerm;
  /* `rate` chỉ được thay số của BẢNG khi nó cùng đơn vị. speechRateOf cũ (hoặc project chưa có WAV)
     trả giây VIDEO/dòng — đã ngồm lưới — nên mang nó vào công thức trừ lưới là trừ hai lần. */
  const rateSpeech = +rate?.secPerLine > 0 && rate?.speechBased !== false;
  const spl = (+rate?.secPerLine > 0 && (!twoBand || rateSpeech)) ? +rate.secPerLine : c.secPerLine;
  const wvs = +rate?.wordsPerVideoSec > 0 ? +rate.wordsPerVideoSec : c.wordsPerVideoSec;
  const lpc = +rate?.linesPerScene > 0 ? +rate.linesPerScene : +c.linesPerScene || 0;
  const ov = +rate?.overheadPerScene > 0 ? +rate.overheadPerScene : +c.overheadPerScene || 0;
  /* Hai thành phần chạy ở dải CÓ LỖI ĐÃ ĐO (≤75 s) hoặc khi project tự đo đủ cả ba số. Dải ≥76 s giữ
     một thành phần vì đường 120 s đã nghiệm thu; trừ lưới vào số đã hấp thụ lưới là xin thiếu có hệ
     thống (49 dòng ≈ 100 s = −17 %). */
  const two = (twoBand || (+ov > 0 && +lpc > 0 && rateSpeech)) && lpc > 0 && ov > 0;
  const perLine = two && lpc > 0 && ov > 0 ? spl + ov / lpc : spl;   // GIÂY VIDEO mà một câu kéo theo
  const rawLines = Math.max(2, Math.round(d / perLine));
  const lines = two ? rawLines : Math.max(scenes, rawLines);
  const sceneEst = two ? Math.max(2, Math.min(scenes || 12, Math.round(lines / (lpc || 1)))) : (scenes || 6);
  const grid = two && ov > 0 ? +(sceneEst * ov).toFixed(1) : 0;
  return {
    secPerLine: spl, wordsPerVideoSec: wvs, words: Math.round(d * wvs), lines,
    /* SÀN MỖI CẢNH = tổng ngân sách ÷ số cảnh CHÍNH PROMPT ra lệnh, không phải `linesPerScene` trung
       bình của dải: 120 s có lpc 5,339 nhưng quy tắc 2 in ra 8 cảnh ⇒ model nghe "≥5 câu mỗi cảnh" là
       viết 40 câu, dưới sàn 45 của quy tắc 1 đúng 5 câu — hai quy tắc cãi nhau bằng số, và hướng lệch
       là thiếu lời. round() chứ không ceil(): ceil phá bất biến ở 30 s (11/5 → 3 × 5 = 15 > trần 13). */
    perScene: Math.max(1, Math.round(lines / Math.max(1, sceneEst))),
    band: c.band, basis: c.basis, twoTerm: !!two,
    /* perLineVideo KHÁC secPerLine đúng bằng phần lưới — hai số này từng bị dùng lẫn là một, và đó
       là toàn bộ nguyên nhân video ngắn không bao giờ hội tụ. */
    perLineVideo: +perLine.toFixed(2), linesPerScene: lpc || null, overheadPerScene: ov || null,
    gridBudget: grid, speechBudget: +(d - grid).toFixed(1), sceneEst: sceneEst,
    sceneSeconds: sceneEst ? +(d / sceneEst).toFixed(1) : null,
    /* TRẦN số câu = đúng bằng mức mà cổng trôi còn tha (want × 1,15). Trước đây prompt chỉ có SÀN,
       model luôn chọn phía dễ của "1–4 câu mỗi cảnh" — build 20 s xin 7 câu thật sự bị đẩy thành 10
       (10 × 1,81 + 3 lưới = ~25 s = +25 %) mà không lệnh nào cấm con số 10 đó. */
    linesMax: Math.max(lines, Math.floor((d * 1.15 - grid) / (spl || 1))),
  };
}

/** Tốc độ THẬT của một build đã dựng — nửa "đo" của vòng tự hiệu định: lượt write_storyboard sau
    hỏi model bằng số này thay vì hằng số đóng băng (build 180 s: xin 56 dòng, ra 122 s). */
export function speechRateOf(sb, tl) {
  const scList = (sb && sb.scenes) || [];
  const lines = scList.reduce((n, s) => n + ((s.lines || []).length), 0);
  const words = scList.reduce((n, s) => n + (s.lines || []).reduce((k, l) => k + String(l.text || '').split(/\s+/).filter(Boolean).length, 0), 0);
  const d = +((tl && tl.duration) || 0);
  const scenes = ((tl && tl.scenes) || scList).length;
  if (!lines || !d || !scenes) return null;
  /* C1: hai đơn vị khác nhau phải được ĐO RIÊNG, không trộn một số như trước.
     `secPerLine` trước đây = duration/số dòng = GIÂY VIDEO/dòng, tức đã bao gồm phần lưới bar và
     khoảng lặng; dùng nó làm ngân sách lời thì mỗi câu được tính thừa ~1 s, và sai số đó KHÔNG tỉ lệ
     với thời lượng (nó là số tuyệt đối theo cảnh) nên video ngắn chết, video dài sống. */
  const vo = (tl && tl.vo) || [];
  let speech = vo.reduce((a, v) => a + (+v.d || 0), 0);
  if (!speech) speech = scList.reduce((a, s) => a + (s.lines || []).reduce((k, l) => k + (+l.d || 0), 0), 0);
  const grid = Math.max(0, +(d - speech).toFixed(2));
  return {
    lines, words,
    speechSeconds: r3(speech),
    spokenUnitsPerSec: speech > 0 ? r3(scList.reduce((n, s) => n + (s.lines || []).reduce((k, l) => k + spokenUnits(l.say || l.text), 0), 0) / speech) : null,
    unitsPerVideoSec: r3(words / d),
    secPerLine: +((speech > 0 ? speech : d) / lines).toFixed(3),
    wordsPerVideoSec: +(words / d).toFixed(3),
    /* speechBased=false nghĩa là KHÔNG có độ dài WAV để trừ lưới → secPerLine vẫn là giây video,
       và durationPlan phải đối xử như số cũ (không được trừ lưới lần hai). */
    speechBased: speech > 0, gridSeconds: grid,
    overheadPerScene: speech > 0 ? +(grid / scenes).toFixed(3) : null,
    linesPerScene: +(lines / scenes).toFixed(2),
  };
}

/** Cổng trôi thời lượng. buildTimeline làm tròn MỖI cảnh lên số bar chẵn
    (bars = ceil(t/BAR)) nên video luôn dài hơn lời; phần dôi ĐƯỢC ĐO qua `pad` (Σ dur − content,
    buildTimeline ghi `content` cho từng cảnh) và chỉ khi thiếu `pad` mới lùi về cận trên scenes × BAR.
    Phân biệt "thiếu lời" với "dôi do bar" vì hai đường sửa khác nhau. */
export function driftGate({ want, got, tolerance = .10, bar = 0, scenes = 0, rate = null, language = 'vi', pad = null } = {}) {
  const w = +want || 0, g = +got || 0;
  if (!w || !g) return { ok: true, want: w, got: g, pct: 0, why: 'ok', advice: '', pad: 0 };
  const pct = (g - w) / w;
  if (Math.abs(pct) <= tolerance) return { ok: true, want: w, got: g, pct: +pct.toFixed(3), why: 'ok', advice: '', pad: +pad || 0 };
  /* C4: phần dôi do lưới phải ĐO, không ước lượng bằng cận trên `bar × số cảnh`. Cận trên đó
     (1,875 × 6 = 11,25 s) lớn hơn phần lưới thật (~8 s), nên một build 20 s ra 30 s bị gán
     "thừa lời" và advice bảo model cắt chữ — cắt xong vẫn thừa vì lưới ở lại. truyền `pad` từ
     buildTimeline (Σ dur − content) thì nhãn và lời sửa đúng người. */
  const gridPad = +pad > 0 ? +pad : (bar && scenes ? +(+bar * scenes) : 0);
  const padMeasured = +pad > 0;
  /* Mật độ từ dùng để ước tính "thiếu bao nhiêu từ": số đo của chính project này nếu đã có,
     nếu không thì median theo DẢI thời lượng của brief (calibFor) — cùng một nguồn số với
     durationPlan, để lời dạy và lời chẩn đoán không lệch nhau. Model phải ĐỌC RA nguồn nào trong
     câu advice — hai nguồn lệch nhau ~1.5× và đó đúng là chỗ build 180 s hỏng. */
  const c = calibFor(language, w);
  const wvs = +rate?.wordsPerVideoSec > 0 ? +rate.wordsPerVideoSec : c.wordsPerVideoSec;
  const src = +rate?.wordsPerVideoSec > 0
    ? `${wvs} từ mỗi giây video — ĐO từ lượt dựng trước của chính project này`
    : `${wvs} từ mỗi giây video — ${c.src} (hằng số đã đo, chưa phải số của project này)`;
  const why = pct < 0 ? 'thieu-loi' : (g - w <= gridPad ? 'lam-tron-bar' : 'thua-loi');
  /* Lời sửa phải chia đúng phần tội: phần nằm trong lưới thì cắt chữ vô ích, phần ngoài lưới mới là lời. */
  const speechOver = +Math.max(0, (g - w) - gridPad).toFixed(1);
  const advice = why === 'thieu-loi'
    ? `thiếu ~${Math.round((w - g) * wvs)} từ lời (${src}) — viết DÀY hơn bằng write_storyboard (thêm dòng, không thêm khoảng lặng), rồi make_voice + build_timeline`
    : why === 'thua-loi'
      ? `thừa ${(g - w).toFixed(1)}s, trong đó ~${gridPad}s là LƯỚI BAR của ${scenes || '?'} cảnh${padMeasured ? ' (đo thật)' : ' (cận trên bar × số cảnh)'} — chỉ ~${speechOver}s là lời thừa. write_storyboard BỚT ~${Math.ceil(speechOver / (c.secPerLine || 2))} câu HOẶC gộp bớt ${Math.max(1, Math.round(speechOver / (gridPad / Math.max(1, scenes || 1))))} cảnh; cắt lời thuần không ăn hết phần lưới`
      : `lời đã sát nhưng bar làm tròn ${(g - w).toFixed(1)}s — gộp cảnh hoặc bớt một nhịp thừa khi dựng cảnh, đừng cắt lời`;
  return { ok: false, want: w, got: g, pct: +pct.toFixed(3), why, advice, pad: gridPad, padMeasured: !!padMeasured };
}

/** Đo khoảng chết của timeline đã dựng — số liệu để orchestrator biết có phải viết lời dày hơn. */
export function pacingReport(tl, { creative = null } = {}) {
  let maxGap = 0, at = -1, prevEnd = 0, speech = 0;
  const gaps = [];
  [...(tl.vo || [])].sort((a, b) => a.t - b.t).forEach((v, i) => {
    const g = v.t - prevEnd;
    if (g > 0) gaps.push({ start: prevEnd, end: v.t, kind: i ? 'internal' : 'lead' });
    if (g > maxGap) { maxGap = g; at = i; }
    speech += Math.max(0, v.t + v.d - Math.max(prevEnd, v.t));
    prevEnd = Math.max(prevEnd, v.t + v.d);
  });
  const tail = r3(Math.max(0, tl.duration - prevEnd)), ratio = tl.duration ? speech / tl.duration : 0;
  if (tail > 0) gaps.push({ start: prevEnd, end: tl.duration, kind: 'tail' });
  const bad = [];
  if (creative) {
    const mode = creative.narration || 'voiceover';
    const target = mode === 'voiceover' ? (creative.voiceFraction ?? .65) : null;
    if (mode === 'none' && (tl.timing === 'bars' || creative.mode === 'reel' || (tl.events && tl.events.length))) {
      if (!(tl.duration > 0) || !(tl.scenes || []).length) bad.push('Video không thoại cần timeline có duration > 0 và ít nhất 1 cảnh');
      return { schemaVersion: 4, maxGap: r3(maxGap), maxGapAt: at, tail, speech: r3(speech), ratio: r3(ratio),
        targetRatio: target, narration: mode, gaps, unexplained: [], allocatedSlack: tl.allocatedSlack ?? null,
        evidence: 'timing_and_declared_intent', visualReviewRequired: true, ok: !bad.length, bad };
    }
    const holds = (tl.scenes || []).flatMap(s => (s.holds || []).filter(h => h.pauseIntent && (h.visualActivity || h.soundIntent)
      && Number.isFinite(h.start) && Number.isFinite(h.end) && h.end > h.start && h.start >= 0 && h.end <= s.dur + .001
      && Number.isFinite(h.payoff) && h.payoff >= h.start && h.payoff <= h.end)
      .map(h => ({ start: s.start + h.start, end: s.start + h.end }))).sort((a, b) => a.start - b.start);
    const unexplained = gaps.filter(g => g.end - g.start > (g.kind === 'tail' ? 2 : 1)).filter(g => {
      let end = g.start;
      for (const h of holds) { if (h.start <= end + .05 && h.end > end) end = h.end; }
      return end < g.end - .05;
    });
    for (const g of unexplained) bad.push(`khoảng không lời ${r3(g.start)}–${r3(g.end)}s (${g.kind}) chưa có pauseIntent/hoạt động/payoff bao phủ`);
    if (target !== null && ratio + .05 < target) bad.push(`lời ${(ratio * 100).toFixed(1)}% dưới mục tiêu ${(target * 100).toFixed(1)}%`);
    return { schemaVersion: 4, maxGap: r3(maxGap), maxGapAt: at, tail, speech: r3(speech), ratio: r3(ratio),
      targetRatio: target, narration: mode, gaps, unexplained, allocatedSlack: tl.allocatedSlack ?? null,
      evidence: 'timing_and_declared_intent', visualReviewRequired: true, ok: !bad.length, bad };
  }
  if (maxGap > PACE.maxGap) bad.push(`lặng ${maxGap.toFixed(2)}s trước VO[${at}]`);
  if (tail > PACE.tail) bad.push(`đuôi im lặng ${tail.toFixed(2)}s`);
  if (ratio < PACE.ratio) bad.push(`lời chỉ ${(ratio * 100).toFixed(0)}% thời lượng`);
  return { maxGap: r3(maxGap), maxGapAt: at, tail, speech: r3(speech), ratio: r3(ratio), ok: !bad.length, bad };
}

/** Phần đầu cố định của project.js: PROJECT + SS + VO (LLM không được tự viết lại phần này). */
export function makeHeader({ title, hud, font, weights = [500, 900], tl, format = 'youtube', motion = null, creative = null, renderPlans = [], finish = null, captions = undefined, captionStyle = undefined, language = undefined }) {
  const fmt = getFormat(format);
  /* PROJECT.intensity: mảng 0..1 theo cảnh, từ storyboard. Cổng "thứ bậc" trong validate đọc nó để
     bắt cú level 5 đặt sai chỗ; project cũ không có thì mảng vắng mặt và cổng tự im. */
  const hasInt = tl.scenes.some(s => typeof s.intensity === 'number');
  const capStyle = normalizeCaptionStyle(captionStyle, 'classic');
  const capOn = Boolean(tl.vo?.length && captions !== false && capStyle !== 'off' && motion?.captions !== false);
  const lang = String(language || tl?.language || '').trim().toLowerCase();
  const P = { title, hud: hud || title, font, weights, bpm: tl.bpm, dur: tl.duration, fps: tl.fps,
    ...(lang && lang !== 'vi' ? { language: lang } : {}),
    ...(creative ? { creative, renderPlans, timing: tl.timing || 'free' } : {}),
    ...(tl.events ? { events: tl.events, shots: tl.shots } : {}),
    ...(tl.audioPlan ? { audioPlan: tl.audioPlan } : {}),
    ...(tl.rhythm ? { rhythm: tl.rhythm } : {}),
    ...(hasInt ? { intensity: tl.scenes.map(s => +(typeof s.intensity === 'number' ? s.intensity : .6).toFixed(2)) } : {}),
    /* Lớp hoàn thiện hình. Chỉ ghi khi storyboard CÓ chọn — vắng mặt thì runtime không vẽ gì và project
       cũ ra ảnh y hệt từng byte (điều kiện để thêm lớp này mà không phá kho video đã có). */
    ...(finish ? { finish } : {}),
    /* `safe` (lề thiết kế) và `ui` (vùng app thật sự vẽ đè) đi thẳng vào PROJECT để validator ĐO được,
       không chỉ dạy trong prompt: cổng CHỮ BỊ UI CHE (web/runtime.js) đọc `ui`. Project cũ dựng trước
       khi có hai trường thì cổng im lặng — cùng một lối xử lý `intensity` ở trên. */
    captions: capOn ? { y: +(1 - fmt.safe.bottom - .02).toFixed(3), ...(capStyle !== 'classic' ? { style: capStyle } : {}) } : false, safe: fmt.safe, ui: fmt.ui,
    ...(motion ? { motion: { ...motion, continuity: undefined, handoffs: continuityPlan(motion, tl) } } : {}) };
  const SS = tl.scenes.map(s => s.start), VO = (tl.vo || []).map(v => ({ t: v.t, d: v.d, x: v.x, s: v.scene }));
  const bars = tl.scenes.map(s => s.bars).join('+');
  const isSilentReel = creative?.narration === 'none' || creative?.mode === 'reel';
  const headerComment = isSilentReel
    ? `/* ${title} — ${tl.duration}s, ${tl.bpm} bpm (lưới nhịp Showreel không thoại, ${tl.scenes.length} khối). */\n`
    : `/* ${title} — ${tl.duration}s, ${tl.bpm} bpm (1 bar = ${tl.bar}s, ${tl.scenes.reduce((a, s) => a + s.bars, 0)} bars = ${bars}), ${tl.scenes.length} cảnh.\n` +
      `   PROJECT / SS / VO do hệ thống sinh từ độ dài TTS thật — KHÔNG sửa tay.\n   VO = các câu thoại {t: giây bắt đầu, d: độ dài, x: lời, s: chỉ số cảnh}. Hình ảnh và SFX bám theo VO.` +
      (hasInt ? `\n   PROJECT.intensity[i] = CƯỜNG ĐỘ cảnh i (0..1): biên độ chuyển động + mật độ SFX nhân theo số này; đỉnh nằm ở cảnh cao trào.` : '') + ` */\n`;
  return headerComment +
    `const PROJECT=${JSON.stringify(P)};\nconst SS=${JSON.stringify(SS)};          // thời điểm bắt đầu mỗi cảnh\nconst VO=${JSON.stringify(VO)};\nvar lockIn = (typeof R !== 'undefined' && R.lockIn) ? R.lockIn : Object.assign((u, a = 0, b = 1) => (typeof u === 'number' ? (typeof clamp === 'function' ? clamp(u, a, b) : Math.max(a, Math.min(b, u))) : 1), { valueOf: () => 1, [Symbol.toPrimitive]: () => 1 });\n` + sharedDesignRuntime(tl.sharedDesign);
}

/** Gỡ các khai báo PROJECT/SS/VO mà LLM lỡ viết lại (hệ thống đã sinh sẵn ở đầu file). */
export function stripHeaderDecls(code) {
  return code.replace(/^[ \t]*(?:const|let|var)\s+(?:PROJECT|SS|VO|lockIn)\s*=[\s\S]*?;[ \t]*(?:\/\/[^\n]*)?$/gm, '').replace(/\n{3,}/g, '\n\n');
}
