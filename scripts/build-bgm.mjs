/* Build 8 rich 44.1 kHz Stereo BGM WAV loops offline (Studio DSP synthesis, no network assets). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeStereoWav } from '../src/wav.mjs';

const SR = 44100;
const TAU = Math.PI * 2;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'assets', 'bgm');

function mulberry(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const midi2f = (m) => 440 * Math.pow(2, (m - 69) / 12);

function panGains(pan = 0) {
  const p = Math.max(-1, Math.min(1, pan));
  const theta = ((p + 1) * 0.25) * Math.PI;
  return [Math.cos(theta), Math.sin(theta)];
}

function addStereoSample(L, R, idx, sample, pan = 0) {
  if (idx < 0 || idx >= L.length) return;
  const [gl, gr] = panGains(pan);
  L[idx] += sample * gl;
  R[idx] += sample * gr;
}

/** RBJ biquad filter in-place (lowpass, highpass, bandpass). */
function biquad(buf, type, freq, q = 0.707) {
  const fc = Math.max(25, Math.min(SR * 0.45, freq));
  const w0 = (TAU * fc) / SR;
  const cosw = Math.cos(w0);
  const sinw = Math.sin(w0);
  const alpha = sinw / (2 * Math.max(0.2, q));
  let b0 = 0, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (type === 'lowpass') {
    b0 = (1 - cosw) / 2; b1 = 1 - cosw; b2 = (1 - cosw) / 2;
    a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cosw) / 2; b1 = -(1 + cosw); b2 = (1 + cosw) / 2;
    a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
  } else {
    b0 = alpha; b1 = 0; b2 = -alpha;
    a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
  }
  const nb0 = b0 / a0, nb1 = b1 / a0, nb2 = b2 / a0, na1 = a1 / a0, na2 = a2 / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const x0 = buf[i];
    const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    buf[i] = y0;
  }
}

/** Warm 2-op FM Rhodes electric piano chord voicing with slight strum spread. */
function addRhodesChord(L, R, notes, start, dur, gain, pan = 0, bright = 1.0, strumSec = 0.012) {
  notes.forEach((midi, idx) => {
    const f = midi2f(midi);
    const s0 = Math.max(0, Math.round((start + idx * strumSec) * SR));
    const n = Math.max(1, Math.round(dur * SR));
    const notePan = Math.max(-0.85, Math.min(0.85, pan + (idx - (notes.length - 1) / 2) * 0.22));
    const [gl, gr] = panGains(notePan);
    let pCar = (idx * 0.7) % TAU;
    let pMod = 0;
    let pDet = 0;
    const dCar = (TAU * f) / SR;
    const dMod = (TAU * f * 2) / SR;
    const dDet = (TAU * (f * 1.0022)) / SR;
    const voiceGain = gain / Math.sqrt(Math.max(1, notes.length));
    for (let i = 0; i < n; i++) {
      const k = s0 + i;
      if (k >= L.length) break;
      const t = i / SR;
      const atk = Math.min(1, t / 0.006);
      const decay = Math.exp(-t * 3.1);
      const rel = Math.min(1, (dur - t) / 0.045);
      const env = Math.max(0, atk * (0.28 + 0.72 * decay) * rel);
      const bell = Math.exp(-t * 28) * 1.45 * bright;
      pCar += dCar;
      pMod += dMod;
      pDet += dDet;
      const body = Math.sin(pCar + Math.sin(pMod) * (0.35 + bell)) + 0.28 * Math.sin(pDet);
      const s = body * env * voiceGain;
      L[k] += s * gl;
      R[k] += s * gr;
    }
  });
}

/** Expressive filtered pluck / bell / guitar lead voice. */
function addPluck(L, R, freq, start, dur, gain, pan = 0, { timbre = 'pluck', slideFrom = 0 } = {}) {
  const s0 = Math.max(0, Math.round(start * SR));
  const n = Math.max(1, Math.round(dur * SR));
  const [gl, gr] = panGains(pan);
  let phase = 0, phase2 = 0, lp = 0;
  for (let i = 0; i < n; i++) {
    const k = s0 + i;
    if (k >= L.length) break;
    const t = i / SR;
    const f = slideFrom > 0 ? freq * Math.pow(slideFrom / freq, Math.exp(-t * 36)) : freq;
    phase += (TAU * f) / SR;
    phase2 += (TAU * f * 2.003) / SR;
    let raw = 0;
    if (timbre === 'bell') {
      raw = Math.sin(phase + Math.sin(phase * 3) * 0.9 * Math.exp(-t * 14)) + 0.25 * Math.sin(phase2);
    } else if (timbre === 'guitar') {
      raw = Math.sin(phase) * 0.65 + Math.sin(phase2) * 0.35 + Math.sin(phase * 3) * 0.2 * Math.exp(-t * 9);
    } else {
      // Resonant synth pluck
      const saw = (((phase / TAU) % 1) * 2 - 1);
      raw = saw * 0.65 + Math.sin(phase2) * 0.35;
    }
    const cutoff = 550 + (timbre === 'bell' ? 4200 : 3400) * Math.exp(-t * 10);
    const alpha = Math.min(0.85, (TAU * cutoff) / (SR + TAU * cutoff));
    lp += alpha * (raw - lp);
    const atk = Math.min(1, t / 0.004);
    const bodyDecay = Math.exp(-t * (timbre === 'bell' ? 4.2 : 5.6));
    const rel = Math.min(1, (dur - t) / 0.03);
    const env = Math.max(0, atk * bodyDecay * rel);
    const s = lp * env * gain;
    L[k] += s * gl;
    R[k] += s * gr;
  }
}

/** Lush detuned stereo pad (warmed with internal low-pass). */
function addWarmPad(L, R, notes, start, dur, gain, wave = 'tri') {
  notes.forEach((midi, idx) => {
    const f = midi2f(midi);
    const s0 = Math.max(0, Math.round(start * SR));
    const n = Math.max(1, Math.round(dur * SR));
    const spread = (idx % 2 === 0 ? -1 : 1) * (0.28 + idx * 0.1);
    const [gl, gr] = panGains(spread);
    let p1 = (idx * 1.1) % TAU;
    let p2 = (idx * 2.3) % TAU;
    const d1 = (TAU * f * 0.997) / SR;
    const d2 = (TAU * f * 1.003) / SR;
    let lp = 0;
    const alpha = (TAU * (wave === 'saw' ? 1400 : 1850)) / (SR + TAU * 1500);
    const g = gain / Math.max(1, notes.length * 0.72);
    for (let i = 0; i < n; i++) {
      const k = s0 + i;
      if (k >= L.length) break;
      const t = i / SR;
      p1 += d1;
      p2 += d2;
      const raw = wave === 'saw'
        ? (((p1 / TAU) % 1) + ((p2 / TAU) % 1) - 1) * 0.65
        : (Math.sin(p1) + Math.sin(p2)) * 0.55 + (Math.sin(p1 * 2) * 0.14);
      lp += alpha * (raw - lp);
      const atk = Math.min(1, t / 0.24);
      const rel = Math.min(1, (dur - t) / 0.28);
      const env = Math.max(0, Math.min(atk, rel));
      const s = lp * env * g;
      L[k] += s * gl;
      R[k] += s * gr;
    }
  });
}

/** Mono centered punchy bass with sub-sine + warm harmonic pluck filter. */
function addBassNote(L, R, freq, start, dur, gain, style = 'warm', slideFromFreq = 0) {
  const s0 = Math.max(0, Math.round(start * SR));
  const n = Math.max(1, Math.round(dur * SR));
  let p = 0, lp = 0;
  for (let i = 0; i < n; i++) {
    const k = s0 + i;
    if (k >= L.length) break;
    const t = i / SR;
    const f = slideFromFreq > 0 ? freq * Math.pow(slideFromFreq / freq, Math.exp(-t * 24)) : freq;
    p += (TAU * f) / SR;
    const sub = Math.sin(p);
    const harm = style === 'saw'
      ? (((p / TAU) % 1) * 2 - 1) * 0.55 + Math.sin(p * 2) * 0.35
      : Math.sin(p * 2) * 0.42 + Math.sin(p * 3) * 0.16;
    const cutoff = style === 'sub' ? 280 : (240 + 1350 * Math.exp(-t * 14));
    const alpha = Math.min(0.8, (TAU * cutoff) / (SR + TAU * cutoff));
    lp += alpha * ((sub * 0.72 + harm * 0.45) - lp);
    const atk = Math.min(1, t / 0.007);
    const dec = style === 'sub' ? 1 : (0.52 + 0.48 * Math.exp(-t * 7));
    const rel = Math.min(1, (dur - t) / 0.035);
    const s = Math.tanh(lp * 1.25) * Math.max(0, atk * dec * rel) * gain;
    L[k] += s * 0.707;
    R[k] += s * 0.707;
  }
}

function addKick(L, R, start, gain = 0.56) {
  const dur = 0.28;
  const s0 = Math.max(0, Math.round(start * SR));
  const n = Math.max(1, Math.round(dur * SR));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const k = s0 + i;
    if (k >= L.length) break;
    const t = i / SR;
    const f = 46 + 135 * Math.exp(-t * 42);
    phase += (TAU * f) / SR;
    const click = Math.exp(-t * 280) * 0.35 * Math.sin(TAU * 1400 * t);
    const body = Math.tanh(Math.sin(phase) * 1.35) * Math.exp(-t * 11.5);
    const s = (body + click) * gain * 0.707;
    L[k] += s;
    R[k] += s;
  }
}

function addSnare(L, R, start, gain = 0.28, seed = 13, isRim = false) {
  const dur = isRim ? 0.08 : 0.17;
  const s0 = Math.max(0, Math.round(start * SR));
  const n = Math.max(1, Math.round(dur * SR));
  const r = mulberry(seed + s0);
  let hp1 = 0, prevW = 0;
  for (let i = 0; i < n; i++) {
    const k = s0 + i;
    if (k >= L.length) break;
    const t = i / SR;
    const w = r() * 2 - 1;
    hp1 = 0.78 * (hp1 + w - prevW);
    prevW = w;
    if (isRim) {
      const s = (Math.sin(TAU * (820 + 280 * Math.exp(-t * 90)) * t) * 0.7 + hp1 * 0.3) * Math.exp(-t * 48) * gain;
      addStereoSample(L, R, k, s, 0.14);
    } else {
      const body = Math.sin(TAU * (185 + 95 * Math.exp(-t * 70)) * t) * Math.exp(-t * 26) * 0.65;
      const snap = hp1 * Math.exp(-t * 22) * 0.78;
      const s = (body + snap) * gain;
      L[k] += s * 0.72;
      R[k] += s * 0.69;
    }
  }
}

function addClap(L, R, start, gain = 0.24, seed = 91) {
  // 3 micro-bursts across stereo field for wide crisp handclap
  [-0.011, 0, 0.014].forEach((off, idx) => {
    const pan = idx === 0 ? -0.35 : (idx === 2 ? 0.35 : 0);
    const dur = idx === 2 ? 0.15 : 0.032;
    const s0 = Math.max(0, Math.round((start + off) * SR));
    const n = Math.max(1, Math.round(dur * SR));
    const r = mulberry(seed + idx * 97 + s0);
    let bp = 0, lp = 0;
    for (let i = 0; i < n; i++) {
      const k = s0 + i;
      if (k >= L.length) break;
      const t = i / SR;
      const w = r() * 2 - 1;
      lp += 0.26 * (w - lp);
      bp += 0.18 * ((lp - w * 0.25) - bp);
      const env = Math.exp(-t * (idx === 2 ? 24 : 75));
      addStereoSample(L, R, k, bp * 2.2 * env * gain, pan);
    }
  });
}

function addHat(L, R, start, gain = 0.12, seed = 7, { open = false, pan = 0.24 } = {}) {
  const dur = open ? 0.22 : 0.055;
  const s0 = Math.max(0, Math.round(start * SR));
  const n = Math.max(1, Math.round(dur * SR));
  const r = mulberry(seed + s0);
  let y = 0, lastW = 0;
  for (let i = 0; i < n; i++) {
    const k = s0 + i;
    if (k >= L.length) break;
    const t = i / SR;
    const w = r() * 2 - 1;
    // Metallic 6-partial sheen + bright filtered noise
    const metal = (Math.sin(TAU * 3180 * t) + Math.sin(TAU * 4730 * t) + Math.sin(TAU * 6890 * t)) * 0.22;
    y = 0.72 * (y + w - lastW);
    lastW = w;
    const env = Math.exp(-t * (open ? 14 : 62));
    addStereoSample(L, R, k, (y * 0.75 + metal * 0.3) * env * gain, pan);
  }
}

function addShaker(L, R, start, gain = 0.055, seed = 33, pan = -0.3) {
  const dur = 0.045;
  const s0 = Math.max(0, Math.round(start * SR));
  const n = Math.max(1, Math.round(dur * SR));
  const r = mulberry(seed + s0);
  let lp = 0, hp = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const k = s0 + i;
    if (k >= L.length) break;
    const p = i / Math.max(1, n - 1);
    const w = r() * 2 - 1;
    lp += 0.35 * (w - lp);
    hp = 0.8 * (hp + lp - prev);
    prev = lp;
    const env = Math.sin(Math.PI * p);
    addStereoSample(L, R, k, hp * env * gain, pan);
  }
}

function addSweepRiser(L, R, start, dur, gain = 0.14, seed = 55) {
  const s0 = Math.max(0, Math.round(start * SR));
  const n = Math.max(1, Math.round(dur * SR));
  const r = mulberry(seed);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const k = s0 + i;
    if (k >= L.length) break;
    const p = i / Math.max(1, n - 1);
    const fc = 280 + 4800 * (p * p);
    const a = Math.min(0.85, (TAU * fc) / (SR + TAU * fc));
    lp += a * ((r() * 2 - 1) - lp);
    const env = Math.pow(p, 1.8) * Math.min(1, (n - i) / (SR * 0.04));
    const pan = Math.sin(p * TAU) * 0.45;
    addStereoSample(L, R, k, lp * env * gain, pan);
  }
}

/** Pump a melodic stereo bus cleanly against kick drum hits. */
function applySidechain(L, R, kickTimes, depth = 0.42, releaseSec = 0.22) {
  if (!kickTimes.length || depth <= 0) return;
  const env = new Float32Array(L.length);
  env.fill(1);
  const relSamples = Math.max(1, Math.round(releaseSec * SR));
  const atkSamples = Math.round(0.008 * SR);
  for (const kt of kickTimes) {
    const k0 = Math.round(kt * SR);
    for (let i = 0; i < relSamples; i++) {
      const idx = k0 + i;
      if (idx < 0 || idx >= env.length) continue;
      let g = 1;
      if (i < atkSamples) {
        g = 1 - depth * (i / Math.max(1, atkSamples));
      } else {
        const p = (i - atkSamples) / Math.max(1, relSamples - atkSamples);
        g = (1 - depth) + depth * (1 - Math.exp(-3.4 * p)) / (1 - Math.exp(-3.4));
      }
      if (g < env[idx]) env[idx] = g;
    }
  }
  for (let i = 0; i < L.length; i++) {
    L[i] *= env[i];
    R[i] *= env[i];
  }
}

/** Stereo ping-pong rhythmic echo with warm high-cut on feedback. */
function applyStereoDelay(L, R, delaySec, feedback = 0.34, mix = 0.28) {
  const dL = Math.max(1, Math.round(delaySec * SR));
  const dR = Math.max(1, Math.round(delaySec * 1.5 * SR));
  const bufL = new Float32Array(L.length);
  const bufR = new Float32Array(R.length);
  let lpL = 0, lpR = 0;
  for (let i = 0; i < L.length; i++) {
    const tapL = i >= dR ? bufR[i - dR] * feedback : 0;
    const tapR = i >= dL ? bufL[i - dL] * feedback : 0;
    lpL += 0.32 * ((L[i] + tapL) - lpL);
    lpR += 0.32 * ((R[i] + tapR) - lpR);
    bufL[i] = lpL;
    bufR[i] = lpR;
  }
  for (let i = 0; i < L.length; i++) {
    L[i] += bufL[i] * mix;
    R[i] += bufR[i] * mix;
  }
}

/** Clean Schroeder 4-comb stereo room reverb. */
function applyStereoReverb(L, R, mix = 0.16) {
  if (mix <= 0) return;
  const combLensL = [1117, 1327, 1559, 1777];
  const combLensR = [1151, 1367, 1597, 1811];
  const decays = [0.72, 0.69, 0.66, 0.63];
  const wetL = new Float32Array(L.length);
  const wetR = new Float32Array(R.length);

  for (let c = 0; c < 4; c++) {
    const lenL = combLensL[c], lenR = combLensR[c], fb = decays[c];
    const lineL = new Float32Array(lenL);
    const lineR = new Float32Array(lenR);
    let idxL = 0, idxR = 0, dampL = 0, dampR = 0;
    for (let i = 0; i < L.length; i++) {
      const yL = lineL[idxL];
      dampL = yL * 0.68 + dampL * 0.32;
      lineL[idxL] = L[i] + dampL * fb;
      if (++idxL >= lenL) idxL = 0;
      wetL[i] += yL * 0.25;

      const yR = lineR[idxR];
      dampR = yR * 0.68 + dampR * 0.32;
      lineR[idxR] = R[i] + dampR * fb;
      if (++idxR >= lenR) idxR = 0;
      wetR[i] += yR * 0.25;
    }
  }
  biquad(wetL, 'highpass', 220, 0.7);
  biquad(wetR, 'highpass', 220, 0.7);
  for (let i = 0; i < L.length; i++) {
    L[i] += wetL[i] * mix;
    R[i] += wetR[i] * mix;
  }
}

function loopCrossfadeStereo(L, R, n, xfLen) {
  const xf = Math.min(xfLen, Math.floor(n / 8));
  for (let i = 0; i < xf; i++) {
    const angle = (i / Math.max(1, xf)) * (Math.PI * 0.5);
    const gIn = Math.sin(angle);
    const gOut = Math.cos(angle);
    L[i] = L[i] * gIn + L[n + i] * gOut;
    R[i] = R[i] * gIn + R[n + i] * gOut;
  }
  return [L.subarray(0, n), R.subarray(0, n)];
}

function masterStereo(L, R, peakTarget = 0.76) {
  biquad(L, 'highpass', 30, 0.7);
  biquad(R, 'highpass', 30, 0.7);
  const normDrive = Math.tanh(1.1);
  let maxAbs = 0;
  for (let i = 0; i < L.length; i++) {
    const l = Math.tanh(L[i] * 1.1) / normDrive;
    const r = Math.tanh(R[i] * 1.1) / normDrive;
    L[i] = l;
    R[i] = r;
    const a = Math.max(Math.abs(l), Math.abs(r));
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs > 1e-6) {
    const g = peakTarget / maxAbs;
    for (let i = 0; i < L.length; i++) {
      L[i] *= g;
      R[i] *= g;
    }
  }
}

const LOOPS = [
  {
    id: 'ambient',
    mood: 'calm',
    bars: 8,
    bpm: 100,
    seed: 101,
    prog: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 69]],
    keysStyle: 'pad-swell',
    bassStyle: 'sub',
    hookA: [[0, 12, 0.45], [1.5, 7, 0.35], [2.75, 4, 0.4], [3.5, 7, 0.32]],
    hookB: [[0, 14, 0.45], [1.25, 12, 0.35], [2.5, 9, 0.45], [3.5, 7, 0.32]],
    pluckTimbre: 'bell',
    drums: 'shaker-soft',
    delayMix: 0.36,
    reverbMix: 0.26,
    sidechain: 0,
  },
  {
    id: 'upbeat',
    mood: 'happy',
    bars: 8,
    bpm: 100,
    seed: 202,
    prog: [[48, 52, 55, 59], [55, 59, 62, 69], [57, 60, 64, 67], [53, 57, 60, 64]],
    keysStyle: 'pop-bounce',
    bassStyle: 'bouncy',
    hookA: [[0.5, 12, 0.32], [1.25, 16, 0.28], [2.0, 14, 0.35], [3.25, 19, 0.32]],
    hookB: [[0.5, 19, 0.34], [1.5, 16, 0.3], [2.25, 14, 0.34], [3.0, 12, 0.4]],
    pluckTimbre: 'guitar',
    drums: 'pop',
    delayMix: 0.24,
    reverbMix: 0.16,
    sidechain: 0.36,
  },
  {
    id: 'cinematic',
    mood: 'epic',
    bars: 8,
    bpm: 100,
    seed: 303,
    prog: [[50, 53, 57, 62], [46, 50, 53, 58], [48, 52, 55, 60], [45, 49, 52, 57]],
    keysStyle: 'piano-hits',
    bassStyle: 'cinematic-pulse',
    hookA: [[0, 12, 0.55], [1.5, 15, 0.45], [2.5, 19, 0.6], [3.5, 17, 0.4]],
    hookB: [[0, 19, 0.55], [1.5, 17, 0.45], [2.5, 15, 0.5], [3.25, 14, 0.55]],
    pluckTimbre: 'bell',
    drums: 'cinematic',
    delayMix: 0.32,
    reverbMix: 0.28,
    sidechain: 0.28,
  },
  {
    id: 'chill',
    mood: 'relaxed',
    bars: 4,
    bpm: 100,
    seed: 404,
    prog: [[52, 55, 59, 66], [48, 52, 55, 59], [55, 59, 62, 66], [50, 54, 57, 64]],
    keysStyle: 'lofi-strum',
    bassStyle: 'warm-walk',
    hookA: [[0.75, 12, 0.36], [2.25, 14, 0.32], [3.5, 19, 0.28]],
    hookB: [[0.5, 19, 0.34], [1.75, 16, 0.32], [3.0, 14, 0.38]],
    pluckTimbre: 'bell',
    drums: 'lofi',
    delayMix: 0.25,
    reverbMix: 0.22,
    sidechain: 0.22,
  },
  {
    id: 'tension',
    mood: 'suspense',
    bars: 4,
    bpm: 100,
    seed: 505,
    prog: [[57, 60, 64], [57, 60, 65], [52, 56, 59, 64], [52, 55, 59, 62]],
    keysStyle: 'staccato',
    bassStyle: 'ostinato16',
    hookA: [[0, 12, 0.26], [0.75, 13, 0.25], [1.5, 12, 0.25], [2.5, 19, 0.28], [3.25, 13, 0.24]],
    hookB: [[0, 19, 0.26], [1.0, 18, 0.26], [2.0, 15, 0.28], [3.0, 13, 0.26], [3.5, 12, 0.24]],
    pluckTimbre: 'pluck',
    drums: 'tick-pulse',
    delayMix: 0.3,
    reverbMix: 0.2,
    sidechain: 0.3,
  },
  {
    id: 'funk-124',
    mood: 'groovy',
    bars: 8,
    bpm: 124,
    seed: 606,
    prog: [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65], [52, 55, 59, 62]],
    keysStyle: 'funk-clav',
    bassStyle: 'funk-slap',
    hookA: [[0.5, 12, 0.28], [1.25, 15, 0.26], [2.25, 19, 0.28], [3.25, 15, 0.26]],
    hookB: [[0.5, 19, 0.28], [1.0, 17, 0.24], [2.0, 15, 0.28], [3.5, 14, 0.28]],
    pluckTimbre: 'guitar',
    drums: 'funk',
    delayMix: 0.22,
    reverbMix: 0.14,
    sidechain: 0.44,
  },
  {
    id: 'groovy-hiphop-120',
    mood: 'energetic',
    bars: 8,
    bpm: 120,
    seed: 707,
    prog: [[50, 53, 57, 60], [50, 53, 57, 60], [55, 58, 62, 65], [52, 55, 59, 62]],
    keysStyle: 'soul-chop',
    bassStyle: '808-bounce',
    hookA: [[0.5, 19, 0.36], [1.5, 17, 0.3], [2.75, 15, 0.34]],
    hookB: [[0.5, 22, 0.32], [1.75, 19, 0.32], [3.0, 17, 0.36]],
    pluckTimbre: 'bell',
    drums: 'hiphop',
    delayMix: 0.28,
    reverbMix: 0.18,
    sidechain: 0.48,
  },
  {
    id: 'upbeat-tech-128',
    mood: 'creator',
    bars: 8,
    bpm: 128,
    seed: 808,
    prog: [[48, 52, 55, 59], [55, 59, 62, 69], [57, 60, 64, 67], [53, 57, 60, 64]],
    keysStyle: 'house-stab',
    bassStyle: 'octave-drive',
    hookA: [[0, 12, 0.3], [0.75, 16, 0.28], [1.5, 19, 0.32], [2.5, 16, 0.28], [3.25, 14, 0.3]],
    hookB: [[0, 19, 0.32], [0.75, 17, 0.28], [1.5, 16, 0.3], [2.5, 19, 0.32], [3.25, 24, 0.3]],
    pluckTimbre: 'pluck',
    drums: 'house',
    delayMix: 0.28,
    reverbMix: 0.17,
    sidechain: 0.56,
  },
];

function renderLoop(def) {
  const beat = 60 / def.bpm;
  const bar = beat * 4;
  const dur = def.bars * bar;
  const n = Math.round(dur * SR);
  const xf = Math.round(0.35 * SR);
  const len = n + xf;

  const padL = new Float32Array(len), padR = new Float32Array(len);
  const keysL = new Float32Array(len), keysR = new Float32Array(len);
  const hookL = new Float32Array(len), hookR = new Float32Array(len);
  const bassL = new Float32Array(len), bassR = new Float32Array(len);
  const drumL = new Float32Array(len), drumR = new Float32Array(len);
  const kickTimes = [];

  for (let b = 0; b < def.bars; b++) {
    const chord = def.prog[b % def.prog.length];
    const nextChord = def.prog[(b + 1) % def.prog.length];
    const t0 = b * bar;
    const isTurnaround = (b % 4) === 3;
    const isFinalBar = b === def.bars - 1;
    const swing = def.id === 'chill' ? 0.015 : (def.id === 'groovy-hiphop-120' ? 0.012 : 0.005);

    // 1. Pad foundation (subtle warmth behind rhythmic elements)
    addWarmPad(padL, padR, chord.slice(0, 3), t0, bar * 1.01, def.id === 'cinematic' ? 0.14 : 0.10, def.id === 'cinematic' ? 'saw' : 'tri');

    // 2. Rhythmic Rhodes / Chord Comping (never flat drones)
    if (def.keysStyle === 'pad-swell') {
      addRhodesChord(keysL, keysR, chord, t0, bar * 0.92, 0.14, -0.1, 0.65, 0.024);
    } else if (def.keysStyle === 'pop-bounce') {
      [[0, 0.65], [1.5, 0.42], [2.25, 0.62], [3.5, 0.35]].forEach(([off, d]) => {
        addRhodesChord(keysL, keysR, chord, t0 + off * beat, beat * d, 0.16, 0.12, 1.0, 0.01);
      });
    } else if (def.keysStyle === 'piano-hits') {
      [[0, 1.4], [1.5, 0.85], [2.5, 1.25]].forEach(([off, d]) => {
        addRhodesChord(keysL, keysR, chord, t0 + off * beat, beat * d, 0.18, 0, 1.25, 0.006);
      });
    } else if (def.keysStyle === 'lofi-strum') {
      [[0, 1.5], [1.75, 0.85], [2.5, 1.15]].forEach(([off, d], idx) => {
        addRhodesChord(keysL, keysR, chord, t0 + off * beat + (idx === 1 ? swing : 0), beat * d, 0.17, -0.15, 0.72, 0.02);
      });
    } else if (def.keysStyle === 'staccato') {
      for (let k = 0; k < 4; k++) {
        addRhodesChord(keysL, keysR, chord.slice(0, 3), t0 + k * beat, beat * 0.42, 0.13, 0.18 * (k % 2 ? -1 : 1), 1.3, 0.004);
      }
    } else if (def.keysStyle === 'funk-clav') {
      [[0.5, 0.32], [1.25, 0.3], [2.0, 0.4], [2.75, 0.28], [3.5, 0.35]].forEach(([off, d], idx) => {
        addRhodesChord(keysL, keysR, chord, t0 + off * beat, beat * d, 0.18, idx % 2 ? -0.22 : 0.22, 1.35, 0.006);
      });
    } else if (def.keysStyle === 'soul-chop') {
      [[0, 0.85], [1.5, 0.55], [2.75, 0.75]].forEach(([off, d], idx) => {
        addRhodesChord(keysL, keysR, chord, t0 + off * beat + (idx ? swing : 0), beat * d, 0.19, idx % 2 ? 0.18 : -0.18, 0.9, 0.015);
      });
    } else if (def.keysStyle === 'house-stab') {
      [[0.5, 0.38], [1.5, 0.38], [2.5, 0.38], [3.5, 0.38]].forEach(([off, d]) => {
        addRhodesChord(keysL, keysR, chord, t0 + off * beat, beat * d, 0.19, 0.15, 1.35, 0.006);
      });
    }

    // 3. Call & Response Melodic Hook (Phrase A bars 0-1, 4-5; Phrase B answer bars 2-3, 6-7)
    const phrase = (b % 4) < 2 ? def.hookA : def.hookB;
    const phraseBase = chord[0] + 12;
    phrase.forEach(([off, semi, d], idx) => {
      const freq = midi2f(phraseBase + semi);
      const slideFrom = idx === 1 ? midi2f(phraseBase + semi - 2) : 0;
      const pan = idx % 2 === 0 ? -0.28 : 0.32;
      addPluck(hookL, hookR, freq, t0 + off * beat, beat * d, 0.16, pan, {
        timbre: def.pluckTimbre,
        slideFrom,
      });
    });

    // 4. Bassline Groove
    const rootMidi = chord[0] - 12;
    const rootF = midi2f(rootMidi);
    const fifthF = midi2f(rootMidi + 7);
    const octF = midi2f(rootMidi + 12);
    const nextF = midi2f(nextChord[0] - 12);

    if (def.bassStyle === 'sub') {
      addBassNote(bassL, bassR, rootF, t0, bar * 0.92, 0.34, 'sub');
    } else if (def.bassStyle === 'bouncy') {
      addBassNote(bassL, bassR, rootF, t0, beat * 0.85, 0.36, 'warm');
      addBassNote(bassL, bassR, octF, t0 + 1.5 * beat, beat * 0.45, 0.28, 'warm');
      addBassNote(bassL, bassR, fifthF, t0 + 2.25 * beat, beat * 0.85, 0.32, 'warm');
      addBassNote(bassL, bassR, rootF, t0 + 3.5 * beat, beat * 0.45, 0.30, 'warm', isTurnaround ? nextF : 0);
    } else if (def.bassStyle === 'cinematic-pulse') {
      for (let k = 0; k < 8; k++) {
        addBassNote(bassL, bassR, k === 6 ? fifthF : rootF, t0 + k * beat * 0.5, beat * 0.44, k % 2 ? 0.24 : 0.34, 'saw');
      }
    } else if (def.bassStyle === 'warm-walk') {
      addBassNote(bassL, bassR, rootF, t0, beat * 1.4, 0.34, 'sub');
      addBassNote(bassL, bassR, fifthF, t0 + 1.75 * beat + swing, beat * 0.7, 0.28, 'sub');
      addBassNote(bassL, bassR, octF, t0 + 2.75 * beat, beat * 0.85, 0.26, 'warm');
    } else if (def.bassStyle === 'ostinato16') {
      for (let k = 0; k < 8; k++) {
        const f = k === 7 && isTurnaround ? fifthF : rootF;
        addBassNote(bassL, bassR, f, t0 + k * beat * 0.5, beat * 0.4, 0.30, 'saw');
      }
    } else if (def.bassStyle === 'funk-slap') {
      [[0, rootF, 0.7, 0], [1.5, octF, 0.42, 0], [2.25, fifthF, 0.52, rootF], [3.25, midi2f(rootMidi + 10), 0.32, 0], [3.75, rootF, 0.22, 0]]
        .forEach(([off, f, d, slide]) => addBassNote(bassL, bassR, f, t0 + off * beat, beat * d, 0.38, 'warm', slide));
    } else if (def.bassStyle === '808-bounce') {
      [[0, rootF, 1.35, 0], [1.75, fifthF, 0.48, rootF], [2.5, rootF, 0.9, 0], [3.5, octF, 0.42, rootF]]
        .forEach(([off, f, d, slide]) => addBassNote(bassL, bassR, f, t0 + off * beat, beat * d, 0.42, 'sub', slide));
    } else if (def.bassStyle === 'octave-drive') {
      for (let k = 0; k < 8; k++) {
        const isUp = k % 2 === 1;
        addBassNote(bassL, bassR, isUp ? octF : rootF, t0 + k * beat * 0.5, beat * 0.42, isUp ? 0.32 : 0.38, 'saw');
      }
    }

    // 5. Drums & Percussion + Turnaround Fills
    const regKick = (t, g = 0.55) => { kickTimes.push(t); addKick(drumL, drumR, t, g); };

    if (def.drums === 'shaker-soft') {
      for (let k = 0; k < 8; k++) addShaker(drumL, drumR, t0 + k * beat * 0.5, k % 2 ? 0.04 : 0.06, def.seed + b * 20 + k, k % 2 ? -0.35 : 0.35);
    } else if (def.drums === 'pop') {
      regKick(t0, 0.55); regKick(t0 + 2 * beat, 0.5); regKick(t0 + 2.5 * beat, 0.38);
      addClap(drumL, drumR, t0 + beat, 0.22, def.seed + b);
      addClap(drumL, drumR, t0 + 3 * beat, 0.23, def.seed + b + 3);
      for (let k = 0; k < 8; k++) {
        addHat(drumL, drumR, t0 + k * beat * 0.5, k % 2 ? 0.11 : 0.07, def.seed + b * 17 + k, { open: k === 7, pan: k % 2 ? 0.25 : -0.15 });
        addShaker(drumL, drumR, t0 + (k + 0.5) * beat * 0.5, 0.045, def.seed + k, 0.32);
      }
    } else if (def.drums === 'cinematic') {
      regKick(t0, 0.58);
      if (b % 2 === 1) regKick(t0 + 1.5 * beat, 0.42);
      regKick(t0 + 2.5 * beat, 0.48);
      addSnare(drumL, drumR, t0 + beat, 0.22, def.seed + b);
      addSnare(drumL, drumR, t0 + 3 * beat, 0.25, def.seed + b + 5);
      for (let k = 0; k < 4; k++) addShaker(drumL, drumR, t0 + (k + 0.5) * beat, 0.06, def.seed + k, 0.2);
      if (isFinalBar) addSweepRiser(padL, padR, t0 + 2 * beat, 2 * beat, 0.12, def.seed + 99);
    } else if (def.drums === 'lofi') {
      regKick(t0, 0.52);
      regKick(t0 + 1.75 * beat + swing, 0.38);
      addSnare(drumL, drumR, t0 + beat, 0.22, def.seed + b, true);
      addSnare(drumL, drumR, t0 + 3 * beat, 0.24, def.seed + b + 7, false);
      for (let k = 0; k < 8; k++) {
        const off = k * beat * 0.5 + (k % 2 ? swing : 0);
        addHat(drumL, drumR, t0 + off, k % 2 ? 0.075 : 0.095, def.seed + b * 13 + k, { pan: 0.22 });
      }
    } else if (def.drums === 'tick-pulse') {
      regKick(t0, 0.50); regKick(t0 + 2 * beat, 0.44);
      addSnare(drumL, drumR, t0 + 3 * beat, 0.20, def.seed + b, true);
      for (let k = 0; k < 8; k++) addHat(drumL, drumR, t0 + k * beat * 0.5, k % 2 ? 0.08 : 0.12, def.seed + b * 11 + k, { pan: k % 2 ? -0.25 : 0.25 });
      if (isFinalBar) addSweepRiser(padL, padR, t0 + 2.5 * beat, 1.5 * beat, 0.11, def.seed + 71);
    } else if (def.drums === 'funk') {
      regKick(t0, 0.58); regKick(t0 + 1.5 * beat, 0.40); regKick(t0 + 2.25 * beat, 0.52);
      addSnare(drumL, drumR, t0 + beat, 0.27, def.seed + b);
      addSnare(drumL, drumR, t0 + 3 * beat, 0.28, def.seed + b + 4);
      addSnare(drumL, drumR, t0 + 1.75 * beat, 0.11, def.seed + b + 9); // ghost note
      for (let k = 0; k < 8; k++) addHat(drumL, drumR, t0 + k * beat * 0.5, k % 2 ? 0.13 : 0.085, def.seed + b * 19 + k, { open: k === 7, pan: 0.26 });
    } else if (def.drums === 'hiphop') {
      regKick(t0, 0.62); regKick(t0 + 1.75 * beat + swing, 0.44); regKick(t0 + 2.5 * beat, 0.56);
      addSnare(drumL, drumR, t0 + beat, 0.26, def.seed + b);
      addClap(drumL, drumR, t0 + beat, 0.16, def.seed + b + 1);
      addSnare(drumL, drumR, t0 + 3 * beat, 0.28, def.seed + b + 5);
      addClap(drumL, drumR, t0 + 3 * beat, 0.17, def.seed + b + 6);
      for (let k = 0; k < 8; k++) {
        addHat(drumL, drumR, t0 + k * beat * 0.5 + (k % 2 ? swing : 0), 0.11, def.seed + b * 23 + k, { pan: -0.24 });
        if (k === 6 && isTurnaround) {
          addHat(drumL, drumR, t0 + (k + 0.33) * beat * 0.5, 0.09, def.seed + 31, { pan: -0.35 });
          addHat(drumL, drumR, t0 + (k + 0.66) * beat * 0.5, 0.08, def.seed + 32, { pan: -0.15 });
        }
      }
    } else if (def.drums === 'house') {
      for (let k = 0; k < 4; k++) regKick(t0 + k * beat, 0.60);
      addClap(drumL, drumR, t0 + beat, 0.25, def.seed + b);
      addClap(drumL, drumR, t0 + 3 * beat, 0.26, def.seed + b + 3);
      for (let k = 0; k < 4; k++) {
        addHat(drumL, drumR, t0 + (k + 0.5) * beat, 0.14, def.seed + b * 17 + k, { open: k === 3, pan: 0.24 });
        addShaker(drumL, drumR, t0 + k * beat + 0.25 * beat, 0.06, def.seed + b * 13 + k, -0.32);
        addShaker(drumL, drumR, t0 + k * beat + 0.75 * beat, 0.06, def.seed + b * 19 + k, 0.32);
      }
      if (isFinalBar) {
        addSnare(drumL, drumR, t0 + 3.5 * beat, 0.22, def.seed + 88);
        addSnare(drumL, drumR, t0 + 3.75 * beat, 0.24, def.seed + 89);
        addSweepRiser(padL, padR, t0 + 2 * beat, 2 * beat, 0.13, def.seed + 44);
      }
    }
  }

  // Stem DSP Effects
  if (def.delayMix > 0) applyStereoDelay(hookL, hookR, beat * 0.75, 0.35, def.delayMix);
  if (def.id === 'chill') {
    biquad(keysL, 'lowpass', 3600, 0.7);
    biquad(keysR, 'lowpass', 3600, 0.7);
  }
  if (def.reverbMix > 0) {
    applyStereoReverb(keysL, keysR, def.reverbMix * 0.85);
    applyStereoReverb(hookL, hookR, def.reverbMix);
  }
  if (def.sidechain > 0) {
    applySidechain(padL, padR, kickTimes, def.sidechain, Math.min(0.24, beat * 0.48));
    applySidechain(keysL, keysR, kickTimes, def.sidechain * 0.75, Math.min(0.20, beat * 0.4));
  }

  // Sum stems into stereo mix
  const mixL = new Float32Array(len);
  const mixR = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    mixL[i] = padL[i] + keysL[i] + hookL[i] + bassL[i] + drumL[i];
    mixR[i] = padR[i] + keysR[i] + hookR[i] + bassR[i] + drumR[i];
  }

  const [outL, outR] = loopCrossfadeStereo(mixL, mixR, n, xf);
  masterStereo(outL, outR, 0.76);
  return { left: outL, right: outR };
}

fs.mkdirSync(OUT, { recursive: true });
const manifest = { version: 2, sr: SR, channels: 2, loops: [] };
for (const def of LOOPS) {
  const { left, right } = renderLoop(def);
  const file = `${def.id}.wav`;
  fs.writeFileSync(path.join(OUT, file), encodeStereoWav(left, right, SR));
  const dur = +(left.length / SR).toFixed(3);
  manifest.loops.push({ id: def.id, file, bpm: def.bpm, bars: def.bars, dur, mood: def.mood, sr: SR, channels: 2 });
  console.log(`${def.id} ${dur}s (stereo ${SR}Hz @ ${def.bpm} BPM)`);
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`wrote ${manifest.loops.length} stereo loops -> ${OUT}`);
