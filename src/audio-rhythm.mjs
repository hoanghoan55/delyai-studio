import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseWav } from './wav.mjs';

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const r3 = x => +Number(x || 0).toFixed(3);
const r4 = x => +Number(x || 0).toFixed(4);

function biquadCoeffs(type, sr, fc, Q = 0.707) {
  const safeFc = Math.max(20, Math.min(fc, sr * 0.45));
  const w0 = (2 * Math.PI * safeFc) / sr;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const alpha = s / (2 * Q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') {
    b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2;
    a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha;
  } else if (type === 'hp') {
    b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2;
    a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha;
  } else {
    b0 = alpha; b1 = 0; b2 = -alpha;
    a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

function applyBiquad(samples, coeffs) {
  const [b0, b1, b2, a1, a2] = coeffs;
  const out = new Float32Array(samples.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y;
    x2 = x1; x1 = x;
    y2 = y1; y1 = y;
  }
  return out;
}

function percentileSorted(sortedArr, frac) {
  if (!sortedArr.length) return 0;
  const idx = Math.max(0, Math.min(sortedArr.length - 1, Math.floor(sortedArr.length * frac)));
  return sortedArr[idx] || 0;
}

function emptyRhythm(dur, hasEmbeddedMusic = false) {
  return {
    version: 1,
    bpm: null,
    offset: 0,
    barSec: null,
    dur,
    step: 0.05,
    beatConfidence: 0,
    hasEmbeddedMusic,
    musicConfidence: 0,
    beats: [],
    bars: [],
    drops: [],
    hits: [],
    bass: [],
    energy: [],
  };
}

function computeGapFloorRatio(samples, sr, segments, rmsAll) {
  if (!Array.isArray(segments) || !segments.length || !(rmsAll > 1e-6)) return null;
  const totalDur = samples.length / sr;
  const sorted = [...segments]
    .filter(s => Number.isFinite(+s.start) && Number.isFinite(+s.end) && +s.end > +s.start)
    .sort((a, b) => +a.start - +b.start);
  if (!sorted.length) return null;

  const gaps = [];
  let cursor = 0;
  for (const s of sorted) {
    if (+s.start > cursor) gaps.push([cursor, +s.start]);
    cursor = Math.max(cursor, +s.end);
  }
  if (totalDur > cursor) gaps.push([cursor, totalDur]);

  let sq = 0;
  let count = 0;
  for (const [g0, g1] of gaps) {
    if (g1 - g0 < 0.20) continue;
    const s0 = Math.max(0, Math.floor((g0 + 0.08) * sr));
    const s1 = Math.min(samples.length, Math.floor((g1 - 0.08) * sr));
    if (s1 <= s0) continue;
    for (let i = s0; i < s1; i++) {
      const v = samples[i];
      sq += v * v;
    }
    count += (s1 - s0);
  }
  if (count < Math.round(sr * 0.25)) return null;
  return Math.sqrt(sq / count) / rmsAll;
}

/**
 * Pure-Node DSP rhythm, beat, bar, drop, bass-envelope, and embedded-music detector.
 * Works identically on uploaded BGM WAVs and uploaded Custom VO WAVs.
 */
export function analyzeAudioRhythm(samples, sr, { segments = null, isVoiceUpload = false, maxDuration = 600, hintBpm = null } = {}) {
  if (!samples || !samples.length || !(sr > 0)) return null;
  const maxSamples = Math.min(samples.length, Math.round(sr * maxDuration));
  const pcm = maxSamples < samples.length ? samples.subarray(0, maxSamples) : samples;
  const dur = r3(pcm.length / sr);
  if (dur < 1.5) return emptyRhythm(dur, false);

  const sub = applyBiquad(pcm, biquadCoeffs('lp', sr, 145, 0.707));
  const mid = applyBiquad(applyBiquad(pcm, biquadCoeffs('hp', sr, 180, 0.707)), biquadCoeffs('lp', sr, 2400, 0.707));
  const hi = applyBiquad(pcm, biquadCoeffs('hp', sr, 2600, 0.707));

  const hopSec = 0.01;
  const hop = Math.max(1, Math.round(sr * hopSec));
  const n = Math.floor(pcm.length / hop);
  if (n < 20) return emptyRhythm(dur, false);

  const eAll = new Float32Array(n);
  const eSub = new Float32Array(n);
  const eMid = new Float32Array(n);
  const eHi = new Float32Array(n);

  let sqAll = 0, sqSub = 0;
  for (let f = 0; f < n; f++) {
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    const base = f * hop;
    for (let k = 0; k < hop; k++) {
      const a = pcm[base + k], b = sub[base + k], c = mid[base + k], d = hi[base + k];
      s0 += a * a; s1 += b * b; s2 += c * c; s3 += d * d;
    }
    sqAll += s0; sqSub += s1;
    eAll[f] = Math.sqrt(s0 / hop);
    eSub[f] = Math.sqrt(s1 / hop);
    eMid[f] = Math.sqrt(s2 / hop);
    eHi[f] = Math.sqrt(s3 / hop);
  }

  const rmsAll = Math.sqrt(sqAll / (n * hop));
  const rmsSub = Math.sqrt(sqSub / (n * hop));
  if (!(rmsAll > 1e-5)) return emptyRhythm(dur, false);

  const flux = new Float32Array(n);
  for (let f = 1; f < n; f++) {
    const dSub = Math.max(0, Math.log1p(eSub[f] * 50) - Math.log1p(eSub[f - 1] * 50));
    const dHi = Math.max(0, Math.log1p(eHi[f] * 50) - Math.log1p(eHi[f - 1] * 50));
    const dMid = isVoiceUpload ? 0 : Math.max(0, Math.log1p(eMid[f] * 50) - Math.log1p(eMid[f - 1] * 50));
    flux[f] = dSub * 2.5 + dHi * 0.8 + dMid * 0.35;
  }

  const win = 15;
  const odf = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let sum = 0, cnt = 0;
    const j0 = Math.max(0, f - win), j1 = Math.min(n - 1, f + win);
    for (let j = j0; j <= j1; j++) { sum += flux[j]; cnt++; }
    odf[f] = Math.max(0, flux[f] - (sum / cnt) * 1.05);
  }

  const sm = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    sm[f] = odf[Math.max(0, f - 1)] * 0.25 + odf[f] * 0.5 + odf[Math.min(n - 1, f + 1)] * 0.25;
  }

  let mean = 0;
  for (let i = 0; i < n; i++) mean += sm[i];
  mean /= n;
  let var0 = 0;
  for (let i = 0; i < n; i++) {
    const d = sm[i] - mean;
    var0 += d * d;
  }

  const acf = (L) => {
    const L0 = Math.floor(L), frac = L - L0;
    if (L0 < 1 || L0 + 1 >= n - 5 || !(var0 > 1e-12)) return 0;
    let s0 = 0, s1 = 0;
    const lim = n - L0 - 1;
    for (let i = 0; i < lim; i++) {
      const a = sm[i] - mean;
      s0 += a * (sm[i + L0] - mean);
      s1 += a * (sm[i + L0 + 1] - mean);
    }
    return (s0 * (1 - frac) + s1 * frac) / var0;
  };

  const combWeights = [[1, 0.30], [2, 0.28], [4, 0.30], [8, 0.12]];
  const evalBpm = (candBpm) => {
    const lag = 60 / (candBpm * hopSec);
    let acc = 0, wSum = 0;
    for (const [mult, wt] of combWeights) {
      const Lm = lag * mult;
      if (Math.floor(Lm) + 1 >= n - 5) continue;
      acc += acf(Lm) * wt;
      wSum += wt;
    }
    const raw = wSum > 0 ? acc / wSum : 0;
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(candBpm / 116) / 0.42, 2));
    return { bpm: candBpm, raw, score: raw * (0.85 + 0.15 * prior) };
  };

  let best = { bpm: 100, raw: 0, score: -Infinity };
  for (let b = 72; b <= 160; b += 0.25) {
    const cur = evalBpm(b);
    if (cur.score > best.score) best = cur;
  }
  const refineLo = Math.max(72, best.bpm - 0.5);
  const refineHi = Math.min(160, best.bpm + 0.5);
  for (let b = refineLo; b <= refineHi + 1e-6; b += 0.05) {
    const cur = evalBpm(+b.toFixed(2));
    if (cur.score > best.score) best = cur;
  }

  const targetHintBpm = Number(hintBpm);
  const prelimConf = clamp((best.raw - 0.07) / 0.35, 0, 1);
  if (Number.isFinite(targetHintBpm) && targetHintBpm >= 60 && targetHintBpm <= 200 && prelimConf < 0.5 && Math.abs(best.bpm - targetHintBpm) > 1.5) {
    let hinted = { bpm: targetHintBpm, raw: 0, score: -Infinity };
    const hLo = Math.max(60, targetHintBpm - 2);
    const hHi = Math.min(200, targetHintBpm + 2);
    for (let b = hLo; b <= hHi + 1e-6; b += 0.05) {
      const cur = evalBpm(+b.toFixed(2));
      if (cur.score > hinted.score) hinted = cur;
    }
    best = hinted;
  }

  const nearestInt = Math.round(best.bpm);
  const bpm = Math.abs(best.bpm - nearestInt) <= 0.18 ? nearestInt : +best.bpm.toFixed(1);
  const beatConfidence = r3(clamp((best.raw - 0.07) / 0.35, 0, 1));

  const sortedAll = Float32Array.from(eAll).sort();
  const sortedSub = Float32Array.from(eSub).sort();
  const p15All = percentileSorted(sortedAll, 0.15);
  const p90All = percentileSorted(sortedAll, 0.90);
  const p20Sub = percentileSorted(sortedSub, 0.20);
  const p70Env = percentileSorted(isVoiceUpload ? sortedSub : sortedAll, 0.70);
  const subRatio = rmsAll > 1e-6 ? rmsSub / rmsAll : 0;
  const floorRatio = p90All > 1e-6 ? p15All / p90All : 0;

  let hasEmbeddedMusic = false;
  let musicConfidence = 0;
  if (isVoiceUpload) {
    const gapFloorRatio = computeGapFloorRatio(pcm, sr, segments, rmsAll);
    const rhythmScore = clamp((best.raw - 0.10) / 0.22, 0, 1);
    const bassScore = clamp((subRatio - 0.48) / 0.22, 0, 1) * clamp((p20Sub - 0.010) / 0.020, 0, 1);
    const bedScore = gapFloorRatio != null
      ? clamp((gapFloorRatio - 0.12) / 0.25, 0, 1)
      : clamp((floorRatio - 0.10) / 0.18, 0, 1);
    musicConfidence = r3(Math.max(rhythmScore * 0.6 + bassScore * 0.4, bedScore * 0.55 + bassScore * 0.45));
    hasEmbeddedMusic = Boolean(
      (best.raw >= 0.16 && subRatio >= 0.50)
      || (musicConfidence >= 0.48 && (best.raw >= 0.12 || (gapFloorRatio ?? 0) >= 0.20))
    );
  } else {
    hasEmbeddedMusic = false;
    musicConfidence = rmsAll > 1e-4 ? 1 : 0;
  }

  const beatSec = 60 / bpm;
  const barSec = r4(beatSec * 4);

  // Align downbeat phase phi in [0, beatSec)
  const phiSteps = Math.max(1, Math.round(beatSec / hopSec));
  let bestPhi = 0, bestPhiScore = -Infinity;
  for (let pi = 0; pi < phiSteps; pi++) {
    const phi = pi * hopSec;
    let sc = 0;
    for (let m = 0; ; m++) {
      const t = phi + m * beatSec;
      if (t >= dur - 0.04) break;
      const k = Math.max(0, Math.min(n - 1, Math.round(t / hopSec)));
      sc += sm[k] + 0.5 * eSub[k];
    }
    if (sc > bestPhiScore) {
      bestPhiScore = sc;
      bestPhi = phi;
    }
  }

  // Refine beat timestamps within ±0.035s local window
  const beats = [];
  const beatRawStrength = [];
  const winFrames = Math.round(0.035 / hopSec);
  for (let m = 0; ; m++) {
    const g = bestPhi + m * beatSec;
    if (g >= dur - 0.04) break;
    const center = Math.max(0, Math.min(n - 1, Math.round(g / hopSec)));
    const fLo = Math.max(0, center - winFrames);
    const fHi = Math.min(n - 1, center + winFrames);
    let bestF = center, bestVal = -Infinity;
    for (let f = fLo; f <= fHi; f++) {
      const val = sm[f] + 0.35 * eSub[f];
      if (val > bestVal) { bestVal = val; bestF = f; }
    }
    const bt = r3(bestF * hopSec);
    if (!beats.length || bt > beats[beats.length - 1] + 0.08) {
      beats.push(bt);
      beatRawStrength.push(Math.max(0, eSub[bestF] + sm[bestF] * 0.6));
    }
  }
  const offset = beats.length ? beats[0] : r3(bestPhi);

  // Choose barStart in {0,1,2,3} maximizing summed downbeat weight
  let bestBarStart = 0, bestBarSum = -Infinity;
  for (let bs = 0; bs < 4; bs++) {
    let s = 0;
    for (let i = bs; i < beats.length; i += 4) {
      s += beatRawStrength[i] || 0;
    }
    if (s > bestBarSum) { bestBarSum = s; bestBarStart = bs; }
  }
  const bars = beats.filter((_, i) => i % 4 === bestBarStart);

  // Per-beat normalized strength (0..1) via 95th percentile
  const sortedBeatStr = Float32Array.from(beatRawStrength).sort();
  const beatStrRef = Math.max(1e-6, percentileSorted(sortedBeatStr, 0.95));
  const beatNorm = beatRawStrength.map(v => r3(clamp(v / beatStrRef, 0, 1)));

  // RMS helper on 100Hz contour
  const contourArr = isVoiceUpload ? eSub : eAll;
  const rangeRms = (tStart, tEnd) => {
    const k0 = Math.max(0, Math.floor(tStart / hopSec));
    const k1 = Math.min(n, Math.ceil(tEnd / hopSec));
    if (k1 <= k0) return 0;
    let sq = 0;
    for (let k = k0; k < k1; k++) sq += contourArr[k] * contourArr[k];
    return Math.sqrt(sq / (k1 - k0));
  };

  // Drops: sustained 2s lift + strong beat transient, min spacing 3.0s, top 8 sorted chronologically
  const dropCandidates = [];
  for (let i = 0; i < beats.length; i++) {
    const t = beats[i], st = beatNorm[i];
    if (t < 1.5 || st < 0.45) continue;
    const preE = rangeRms(Math.max(0, t - 2.0), t);
    const postE = rangeRms(t, Math.min(dur, t + 2.0));
    const lift = postE / Math.max(preE, 0.015);
    if (lift >= 1.38 && postE >= p70Env) {
      dropCandidates.push({ t, strength: r3(clamp(st * Math.min(1.25, lift / 1.45), 0, 1)), _score: st * lift });
    }
  }
  dropCandidates.sort((a, b) => b._score - a._score);
  const pickedDrops = [];
  for (const cand of dropCandidates) {
    if (pickedDrops.length >= 8) break;
    if (pickedDrops.every(d => Math.abs(d.t - cand.t) >= 3.0)) {
      pickedDrops.push({ t: cand.t, strength: cand.strength });
    }
  }
  pickedDrops.sort((a, b) => a.t - b.t);

  // Strong hits: beatNorm >= 0.65, min spacing 0.8s, capped dynamically
  const maxHits = Math.min(32, Math.max(4, Math.ceil(dur * 0.6)));
  const hits = [];
  for (let i = 0; i < beats.length; i++) {
    const t = beats[i], st = beatNorm[i];
    if (st < 0.65) continue;
    if (!hits.length || t - hits[hits.length - 1].t >= 0.8) {
      hits.push({ t, strength: st });
      if (hits.length >= maxHits) break;
    }
  }

  // Compact 20Hz normalized envelopes (step = 0.05s)
  const step = 0.05;
  const binRatio = Math.max(1, Math.round(step / hopSec));
  const envLen = Math.max(1, Math.ceil(dur / step));
  const rawBass = new Float32Array(envLen);
  const rawEnergy = new Float32Array(envLen);
  for (let i = 0; i < envLen; i++) {
    const f0 = i * binRatio, f1 = Math.min(n, f0 + binRatio);
    let sB = 0, sE = 0, c = 0;
    for (let f = f0; f < f1; f++) { sB += eSub[f]; sE += eAll[f]; c++; }
    rawBass[i] = c ? sB / c : 0;
    rawEnergy[i] = c ? sE / c : 0;
  }
  const bassRef = Math.max(1e-6, percentileSorted(Float32Array.from(rawBass).sort(), 0.95));
  const enRef = Math.max(1e-6, percentileSorted(Float32Array.from(rawEnergy).sort(), 0.95));
  let bass = Array.from({ length: envLen }, (_, i) => clamp(rawBass[i] / bassRef, 0, 1));
  let energy = Array.from({ length: envLen }, (_, i) => clamp(rawEnergy[i] / enRef, 0, 1));

  // Smooth bass (1 pass [0.2, 0.6, 0.2]) and energy (2 passes [0.25, 0.5, 0.25])
  {
    const prev = bass.slice();
    for (let i = 0; i < envLen; i++) {
      bass[i] = +(prev[Math.max(0, i - 1)] * 0.2 + prev[i] * 0.6 + prev[Math.min(envLen - 1, i + 1)] * 0.2).toFixed(3);
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    const prev = energy.slice();
    for (let i = 0; i < envLen; i++) {
      energy[i] = +(prev[Math.max(0, i - 1)] * 0.25 + prev[i] * 0.5 + prev[Math.min(envLen - 1, i + 1)] * 0.25).toFixed(3);
    }
  }

  return {
    version: 1,
    bpm,
    offset,
    barSec,
    dur,
    step,
    beatConfidence,
    hasEmbeddedMusic,
    musicConfidence,
    beats,
    bars,
    drops: pickedDrops,
    hits,
    bass,
    energy,
  };
}

export function analyzeWavRhythm(wavPath, opts = {}) {
  if (!wavPath || !fs.existsSync(wavPath)) return null;
  const parsed = parseWav(fs.readFileSync(wavPath));
  if (!parsed || !parsed.sr || !parsed.samples.length) return null;
  return analyzeAudioRhythm(parsed.samples, parsed.sr, opts);
}

/** Decode any compressed audio (e.g. MP3/M4A/OGG) via ffmpeg into temp stereo WAV before running rhythm analysis. */
export function analyzeAudioFileRhythm(audioPath, opts = {}) {
  if (!audioPath || !fs.existsSync(audioPath)) return null;
  if (/\.wav$/i.test(audioPath)) return analyzeWavRhythm(audioPath, opts);
  const ffmpeg = opts?.ffmpeg || 'ffmpeg';
  const tmpWav = path.join(os.tmpdir(), `rhythm-${process.pid}-${crypto.randomBytes(6).toString('hex')}.wav`);
  try {
    const res = spawnSync(
      ffmpeg,
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', audioPath, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', tmpWav],
      { timeout: 20000, windowsHide: true }
    );
    if (res.status !== 0 || !fs.existsSync(tmpWav)) return null;
    return analyzeWavRhythm(tmpWav, opts);
  } finally {
    try { fs.unlinkSync(tmpWav); } catch { /* ignore */ }
  }
}

/** Compact summary stored in manifests, meta.json, and PROJECT.rhythm. */
export function rhythmSummaryOf(full) {
  if (!full || typeof full !== 'object') return null;
  const beats = Array.isArray(full.beats) ? full.beats : [];
  const bars = Array.isArray(full.bars) ? full.bars : [];
  const drops = Array.isArray(full.drops) ? full.drops : [];
  const hits = Array.isArray(full.hits) ? full.hits : [];
  return {
    version: full.version || 1,
    bpm: full.bpm ?? null,
    offset: full.offset ?? 0,
    barSec: full.barSec ?? null,
    dur: full.dur ?? 0,
    beatConfidence: full.beatConfidence ?? 0,
    hasEmbeddedMusic: Boolean(full.hasEmbeddedMusic),
    musicConfidence: full.musicConfidence ?? 0,
    beatCount: Number.isInteger(full.beatCount) ? full.beatCount : beats.length,
    barCount: Number.isInteger(full.barCount) ? full.barCount : bars.length,
    dropCount: Number.isInteger(full.dropCount) ? full.dropCount : drops.length,
    drops: drops.slice(0, 8),
    bars: bars.slice(0, 48),
    hits: hits.slice(0, 24),
    ...(full.source ? { source: String(full.source) } : {}),
    ...(full.label ? { label: String(full.label).slice(0, 120) } : {}),
  };
}

/** Project analyzed loop/track rhythm onto targetDur (looping seamlessly when loop=true). */
export function projectRhythmForDuration(rhythm, targetDur, { loop = false, source = '', label = '' } = {}) {
  if (!rhythm || typeof rhythm !== 'object') return null;
  const baseDur = Number(rhythm.dur) || 0;
  const dur = Number(targetDur) > 0 ? r3(Number(targetDur)) : baseDur;
  const step = Number(rhythm.step) > 0 ? Number(rhythm.step) : 0.05;
  const srcBeats = Array.isArray(rhythm.beats) ? rhythm.beats : [];
  const srcBars = Array.isArray(rhythm.bars) ? rhythm.bars : [];
  const srcDrops = Array.isArray(rhythm.drops) ? rhythm.drops : [];
  const srcHits = Array.isArray(rhythm.hits) ? rhythm.hits : [];
  const srcBass = Array.isArray(rhythm.bass) ? rhythm.bass : [];
  const srcEnergy = Array.isArray(rhythm.energy) ? rhythm.energy : [];

  const limit = dur > 0 ? dur - 0.02 : Infinity;
  const shouldLoop = Boolean(loop && baseDur > 0.25 && dur > baseDur + 0.05);
  const cycles = shouldLoop ? Math.ceil(dur / baseDur) : 1;

  const beats = [];
  for (let c = 0; c < cycles; c++) {
    const shift = c * baseDur;
    for (const t of srcBeats) {
      const tt = r3(shift + t);
      if (tt > limit) continue;
      if (!beats.length || tt - beats[beats.length - 1] >= 0.12) beats.push(tt);
    }
  }

  const bars = [];
  for (let c = 0; c < cycles; c++) {
    const shift = c * baseDur;
    for (const t of srcBars) {
      const tt = r3(shift + t);
      if (tt > limit) continue;
      if (!bars.length || tt - bars[bars.length - 1] >= 0.4) bars.push(tt);
    }
  }

  const drops = [];
  for (let c = 0; c < cycles; c++) {
    const shift = c * baseDur;
    for (const d of srcDrops) {
      if (!d || !Number.isFinite(+d.t)) continue;
      const tt = r3(shift + +d.t);
      if (tt > limit) continue;
      drops.push({ t: tt, strength: r3(d.strength ?? 0.8) });
    }
  }

  const hits = [];
  for (let c = 0; c < cycles; c++) {
    const shift = c * baseDur;
    for (const h of srcHits) {
      if (!h || !Number.isFinite(+h.t)) continue;
      const tt = r3(shift + +h.t);
      if (tt > limit) continue;
      if (!hits.length || tt - hits[hits.length - 1].t >= 0.7) {
        hits.push({ t: tt, strength: r3(h.strength ?? 0.75) });
      }
    }
  }

  const outLen = dur > 0 ? Math.max(1, Math.ceil(dur / step)) : srcBass.length;
  const sampleEnvelope = (arr) => {
    if (!arr.length || !outLen) return [];
    const out = new Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const tAbs = i * step;
      const tLocal = (shouldLoop && baseDur > 0) ? (tAbs % baseDur) : Math.min(tAbs, Math.max(0, (arr.length - 1) * step));
      const pos = tLocal / step;
      const k = Math.min(arr.length - 1, Math.max(0, Math.floor(pos)));
      const f = pos - k;
      const v0 = arr[k] ?? 0;
      const v1 = arr[Math.min(arr.length - 1, k + 1)] ?? v0;
      out[i] = r3(v0 * (1 - f) + v1 * f);
    }
    return out;
  };

  return {
    version: rhythm.version || 1,
    bpm: rhythm.bpm ?? null,
    offset: rhythm.offset ?? 0,
    barSec: rhythm.barSec ?? (rhythm.bpm ? r4(240 / rhythm.bpm) : null),
    dur,
    step,
    beatConfidence: rhythm.beatConfidence ?? 0,
    hasEmbeddedMusic: Boolean(rhythm.hasEmbeddedMusic),
    musicConfidence: rhythm.musicConfidence ?? 0,
    beats,
    bars,
    drops: drops.slice(0, 16),
    hits: hits.slice(0, 48),
    bass: sampleEnvelope(srcBass),
    energy: sampleEnvelope(srcEnergy),
    ...(source ? { source } : rhythm.source ? { source: rhythm.source } : {}),
    ...(label ? { label } : rhythm.label ? { label: rhythm.label } : {}),
  };
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, filePath);
}

/**
 * Single source of truth resolving active music rhythm for a project:
 * 1) Explicit user BGM (looped) -> 2) Explicit builtin BGM (looped) -> 3) Custom VO embedded BGM (when BGM is Auto/null).
 */
export function resolveProjectMusicRhythm(cfg, projectDir, meta, targetDur = 0) {
  const projectsDir = cfg?.projectsDir || path.resolve(cfg?.root || process.cwd(), 'projects');
  const libRoot = path.join(projectsDir, '_audio-library');
  const customBgm = meta?.customBgm || null;
  if (customBgm?.mode === 'none') return null;

  if (customBgm?.mode === 'user') {
    const userDir = path.join(libRoot, 'bgm');
    const id = String(customBgm.id || customBgm.file?.replace(/\.wav$/i, '') || '').trim();
    const safeId = /^[a-z0-9-]+$/.test(id) ? id : '';
    const sidecar = safeId ? path.join(userDir, `${safeId}.rhythm.json`) : '';
    let full = sidecar ? readJsonSafe(sidecar) : null;
    const wavFile = customBgm.file && /^[a-z0-9-]+\.wav$/.test(customBgm.file)
      ? customBgm.file
      : (safeId ? `${safeId}.wav` : '');
    if (!full && wavFile) {
      const wavPath = path.join(userDir, wavFile);
      if (fs.existsSync(wavPath)) {
        full = analyzeWavRhythm(wavPath, { isVoiceUpload: false });
        if (full && sidecar) writeJsonAtomic(sidecar, full);
      }
    }
    if (!full || !(full.bpm > 0)) return null;
    const dur = targetDur > 0 ? targetDur : (Number(meta?.duration) || full.dur);
    return projectRhythmForDuration(full, dur, {
      loop: true,
      source: 'user-bgm',
      label: customBgm.name || safeId || wavFile,
    });
  }

  if (customBgm?.mode === 'builtin') {
    const builtinId = String(customBgm.id || '').trim();
    const safeId = /^[a-z0-9-]+$/.test(builtinId) ? builtinId : '';
    const rootDir = cfg?.root || path.resolve(import.meta.dirname || process.cwd(), '..');
    const man = safeId ? readJsonSafe(path.join(rootDir, 'assets', 'bgm', 'manifest.json')) : null;
    const entry = safeId
      ? (Array.isArray(man?.loops) ? man.loops : []).find(e => e && e.id === safeId && /^[a-z0-9-]+\.(?:wav|mp3|ogg|m4a)$/i.test(e.file))
      : null;
    let file = customBgm.file && /^[a-z0-9-]+\.(?:wav|mp3|ogg|m4a)$/i.test(customBgm.file) ? customBgm.file : '';
    if (!file && safeId) {
      if (entry) file = entry.file;
      else if (fs.existsSync(path.join(rootDir, 'assets', 'bgm', `${safeId}.mp3`))) file = `${safeId}.mp3`;
      else file = `${safeId}.wav`;
    }
    if (!file) return null;
    const cachePath = path.join(libRoot, 'builtin-rhythm', `${(safeId || file).replace(/\.(?:wav|mp3|ogg|m4a)$/i, '')}.rhythm.json`);
    let full = readJsonSafe(cachePath);
    if (!full) {
      const audioPath = path.join(rootDir, 'assets', 'bgm', file);
      if (fs.existsSync(audioPath)) {
        full = analyzeAudioFileRhythm(audioPath, {
          ffmpeg: cfg?.ffmpeg || 'ffmpeg',
          isVoiceUpload: false,
          ...(entry?.bpm > 0 ? { hintBpm: entry.bpm } : {}),
        });
        if (full) writeJsonAtomic(cachePath, full);
      }
    }
    if (!full || !(full.bpm > 0)) return null;
    const dur = targetDur > 0 ? targetDur : (Number(meta?.duration) || full.dur);
    return projectRhythmForDuration(full, dur, {
      loop: true,
      source: 'builtin-bgm',
      label: customBgm.name || safeId || file,
    });
  }

  if (meta?.customVo && projectDir) {
    const voDir = path.join(projectDir, 'vo');
    const voRhythmPath = path.join(voDir, 'vo-rhythm.json');
    let full = readJsonSafe(voRhythmPath);
    const wavPath = path.join(voDir, 'uploaded-vo.wav');
    if (!full && fs.existsSync(wavPath)) {
      const segs = Array.isArray(meta.customVo.segments) ? meta.customVo.segments : null;
      full = analyzeWavRhythm(wavPath, { segments: segs, isVoiceUpload: true });
      if (full) writeJsonAtomic(voRhythmPath, full);
    }
    if (!full || !full.hasEmbeddedMusic || !(full.bpm > 0)) return null;
    const dur = targetDur > 0 ? targetDur : (Number(meta.customVo.duration) || Number(meta.duration) || full.dur);
    return projectRhythmForDuration(full, dur, {
      loop: false,
      source: 'custom-vo-bgm',
      label: meta.customVo.originalName || 'Giọng đọc tải lên',
    });
  }

  return null;
}
