const rmsRange = (m, from, to) => {
  let energy = 0, weight = 0;
  for (const w of m?.windows || []) {
    const start = Number.isFinite(w.t) ? w.t : 0, end = start + (w.dur || m.windowSec || .1);
    const overlap = Math.max(0, Math.min(to, end) - Math.max(from, start));
    if (!overlap) continue;
    energy += w.rms ** 2 * overlap; weight += overlap;
  }
  return weight ? Math.sqrt(energy / weight) : 0;
};
const db = n => n > 0 ? 20 * Math.log10(n) : -120;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** A single measured correction for generated plans; user-edited levels stay untouched. */
export function recommendAudioMix(review, plan) {
  if (!plan?.generator) return null;
  const voices = (review?.voice || []).filter(v => v.speechRms > 0 && v.musicMarginDb !== null && Number.isFinite(v.musicMarginDb));
  const sorted = voices.map(v => v.musicMarginDb).sort((a, b) => a - b), middle = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  const current = plan.mix?.musicDb ?? -10;
  const peak = review?.stems?.mix?.metrics?.peak ?? 0;
  const currentSfx = plan.mix?.sfxDb ?? -5;
  if (middle === null) {
    // Instrumental / No-TTS Motion Graphics: balance upfront BGM & SFX loudness safely below peak ceiling.
    const musicRms = review?.stems?.music?.metrics?.rms ?? 0;
    const sfxRms = review?.stems?.sfx?.metrics?.rms ?? 0;
    const musicLevelDb = musicRms > 0 ? db(musicRms) : null;
    const sfxLevelDb = sfxRms > 0 ? db(sfxRms) : null;
    let nextMusic = current;
    if (plan.musicGain > 0 && plan.sections?.length && musicLevelDb !== null) {
      if (musicLevelDb < -19 && peak < .88) nextMusic = clamp(current + Math.min(3.5, -16 - musicLevelDb), -12, -3);
      else if (peak > .95) nextMusic = clamp(current - 1.5, -16, -3);
    }
    let nextSfx = currentSfx;
    if (plan.sfxGain > 0 && sfxLevelDb !== null && musicLevelDb !== null) {
      if (sfxLevelDb < musicLevelDb - 6 && peak < .9) nextSfx = clamp(currentSfx + Math.min(3, musicLevelDb - sfxLevelDb), -18, 0);
      else if (peak > .96) nextSfx = clamp(currentSfx - 1, -18, 0);
    }
    if (Math.abs(nextMusic - current) < 1 && Math.abs(nextSfx - currentSfx) < 1) return null;
    return { musicDb: nextMusic, sfxDb: nextSfx, beforeMusicMarginDb: null, beforeCueMedianMarginDb: null, beforePeak: peak };
  }
  // The target is audible under speech while preserving a clear voice lead.
  const wanted = plan.musicGain === 0 || !plan.sections?.length ? current
    : middle > 20 ? clamp(current + Math.min(5, middle - 16), -16, -4)
      : middle < 9 ? clamp(current - Math.min(4, 12 - middle), -16, -4) : current;
  const nextMusic = wanted > current && peak > .9 ? current : wanted;
  const cueMargins = (review?.cues || []).filter(c => c.speechRms > 0 && Number.isFinite(c.sfxToVoiceMarginDb)).map(c => c.sfxToVoiceMarginDb).sort((a, b) => a - b);
  const cueMedian = cueMargins.length ? cueMargins[Math.floor(cueMargins.length / 2)] : null;
  let nextSfx = currentSfx;
  if (cueMedian !== null) {
    // Under narration, never auto-boost SFX closer to speech; only trim back when SFX crowds the voice.
    const loudFloorDb = 14;
    const targetMarginDb = 17;
    if (cueMedian < loudFloorDb) {
      nextSfx = clamp(currentSfx - Math.min(6, targetMarginDb - cueMedian), -20, 0);
    }
  }
  if (Math.abs(nextMusic - current) < 1 && Math.abs(nextSfx - currentSfx) < 1) return null;
  return { musicDb: nextMusic, sfxDb: nextSfx, beforeMusicMarginDb: middle === null ? null : +middle.toFixed(2),
    beforeCueMedianMarginDb: cueMedian === null ? null : +cueMedian.toFixed(2), beforePeak: peak };
}

/** Diagnostics of measured pre-export stems; never claim that energy proves musical quality. */
export function reviewAudioStems(stems, tl) {
  const warnings = [], mix = stems.mix?.metrics;
  for (const [name, data] of Object.entries(stems)) {
    if (data.metrics?.clipped) warnings.push(`${name}: ${data.metrics.clipped} mẫu vượt full scale trước xuất WAV`);
    warnings.push(...(data.issues || []).map(x => `${name}: ${x}`));
  }
  const voice = (tl.vo || []).map(v => {
    const speech = rmsRange(stems.vo?.metrics, v.t, v.t + v.d), music = rmsRange(stems.music?.metrics, v.t, v.t + v.d), sfx = rmsRange(stems.sfx?.metrics, v.t, v.t + v.d);
    const bed = Math.sqrt(music ** 2 + sfx ** 2), marginDb = db(speech) - db(bed);
    if (!speech) warnings.push(`VO tại ${v.t}s không có năng lượng đo được`);
    else if (bed > 0 && marginDb < 6) warnings.push(`VO tại ${v.t}s: khoảng cách RMS lời/nền ${marginDb.toFixed(1)} dB; cần nghe kiểm tra masking`);
    const musicMarginDb = music > 0 && speech > 0 ? db(speech) - db(music) : null;
    const hasMusic = tl.audioPlan?.musicGain !== 0 && tl.audioPlan?.events?.some(e => e.bus === 'music' && e.gain > 0 && e.t < v.t + v.d && e.t + e.dur > v.t);
    if (hasMusic && speech > 0 && (musicMarginDb === null || musicMarginDb > 24)) warnings.push(`VO tại ${v.t}s: nhạc nền quá nhỏ${musicMarginDb === null ? '/im lặng' : ` (${musicMarginDb.toFixed(1)} dB dưới lời)`}; cần kiểm tra mức nền`);
    const sfxMarginDb = sfx > 0 && speech > 0 ? db(speech) - db(sfx) : null;
    return { t: v.t, d: v.d, speechRms: speech, bedRms: bed, marginDb, musicMarginDb, sfxMarginDb };
  });
  const sfxGroups = new Map();
  for (const event of tl.audioPlan?.events || []) if (event.bus === 'sfx' && Number.isFinite(event.t)) {
    const id = event.groupId || event.id;
    if (!sfxGroups.has(id)) sfxGroups.set(id, { groupId: id, eventId: event.eventId || null,
      actionType: event.actionType || null, events: [] });
    sfxGroups.get(id).events.push(event);
  }
  const cues = [...sfxGroups.values()].map(group => {
    const start = Math.max(0, Math.min(...group.events.map(e => e.t)) - .02);
    const end = Math.min(tl.duration, Math.max(...group.events.map(e => e.t + (e.dur || .1))) + .02);
    const sfxRms = rmsRange(stems.sfx?.metrics, start, end), speechRms = rmsRange(stems.vo?.metrics, start, end);
    const musicRms = rmsRange(stems.music?.metrics, start, end), voiceOverlap = speechRms > 0;
    const margin = voiceOverlap && sfxRms > 0 ? db(speechRms) - db(sfxRms) : null;
    if (voiceOverlap && sfxRms === 0) warnings.push(`SFX cue ${group.groupId}: không có năng lượng trong cửa sổ event`);
    if (voiceOverlap && margin !== null && margin < 10) warnings.push(`SFX cue ${group.groupId}: cao gần VO (chỉ thấp hơn ${margin.toFixed(1)} dB), dễ lấn lời đọc`);
    const windows = (stems.sfx?.metrics?.windows || []).filter(w => w.t < end && w.t + (w.dur || .1) > start);
    const cuePeak = windows.reduce((max, w) => Math.max(max, w.peak || 0), 0);
    return { groupId: group.groupId, eventId: group.eventId, actionType: group.actionType, t: start, dur: end - start,
      sfxRms, speechRms, musicRms, speechOverlap: voiceOverlap,
      sfxToVoiceMarginDb: margin === null ? null : +margin.toFixed(2),
      sfxToMusicMarginDb: sfxRms > 0 && musicRms > 0 ? +(db(sfxRms) - db(musicRms)).toFixed(2) : null,
      peak: cuePeak, layers: group.events.length };
  });
  const sections = (tl.audioPlan?.sections || []).map(s => ({ id: s.id, start: s.start, end: s.end, intent: s.intent, musicRms: rmsRange(stems.music?.metrics, s.start, s.end) }));
  const bedWindows = (stems.music?.metrics?.windows || []).filter(w => w.t < tl.duration && !(tl.vo || []).some(v => w.t >= v.t && w.t < v.t + v.d));
  const betweenVoiceRms = bedWindows.length ? Math.sqrt(bedWindows.reduce((s, w) => s + w.rms ** 2, 0) / bedWindows.length) : null;
  if ((tl.audioPlan?.events || []).length && !mix?.rms) warnings.push('Plan có nốt/cue nhưng mix đo được im lặng');
  return { status: 'measured', composition: 'unreviewed', scope: 'RMS/peak/clipping and approximate speech-to-bed energy; masking and composition require listening',
    warnings: [...new Set(warnings)], voice, cues, sections, betweenVoiceRms,
    ending: { intent: tl.audioPlan?.ending, finalSecondRms: rmsRange(mix, Math.max(0, tl.duration - 1), tl.duration), reverbTailRms: rmsRange(mix, tl.duration, tl.duration + 1.5) },
    stems, at: new Date().toISOString() };
}
