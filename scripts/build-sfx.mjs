/* Build thu vien SFX offline: tong hop WAV bang code, khong tai mang. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeWav } from '../src/wav.mjs';

const SR = 44100;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'assets', 'sfx');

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

function fadeEnds(x, ms = 4) {
  const n = Math.min(x.length - 1, Math.max(1, Math.round(SR * ms / 1000)));
  for (let i = 0; i < n; i++) { const g = i / n; x[i] *= g; x[x.length - 1 - i] *= g; }
  return x;
}

function normalizePeak(x, peak = 0.708) {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (m < 1e-6) return x;
  const g = peak / m;
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return x;
}

function sineSweep(dur, f0, f1, env) {
  const n = Math.max(1, Math.round(SR * dur));
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const p = i / Math.max(1, n - 1);
    const f = f0 * Math.pow(f1 / Math.max(1, f0), p);
    phase += 2 * Math.PI * f / SR;
    out[i] = Math.sin(phase) * env(p, i / SR);
  }
  return out;
}

function noiseBurst(dur, env, seed = 7) {
  const n = Math.max(1, Math.round(SR * dur));
  const out = new Float32Array(n);
  const r = mulberry(seed);
  for (let i = 0; i < n; i++) { const p = i / Math.max(1, n - 1); out[i] = (r() * 2 - 1) * env(p, i / SR); }
  return out;
}

function lowpass(x, cutoff = 1200) {
  const rc = 1 - Math.exp(-2 * Math.PI * cutoff / SR);
  let y = 0;
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { y += rc * (x[i] - y); out[i] = y; }
  return out;
}

function highpass(x, cutoff = 4000) {
  const lp = lowpass(x, cutoff);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] - lp[i];
  return out;
}

function mixInto(dst, src, gain = 1) {
  for (let i = 0; i < Math.min(dst.length, src.length); i++) dst[i] += src[i] * gain;
  return dst;
}

function blank(dur) { return new Float32Array(Math.max(1, Math.round(SR * dur))); }
const exp = (k) => (p) => Math.exp(-k * p);
const swell = (a, b) => (p) => Math.min(1, p / Math.max(1e-3, a)) * Math.exp(-Math.max(0, p - a) * b);

const BUILDERS = {
  'kick': () => sineSweep(0.45, 185, 40, (p) => Math.exp(-9 * p) * (p < 0.02 ? p / 0.02 : 1)),
  'snare': () => { const d = blank(0.3); mixInto(d, highpass(noiseBurst(0.3, exp(14), 21), 5000), 0.8); mixInto(d, sineSweep(0.3, 190, 150, exp(16)), 0.5); return d; },
  'hat-closed': () => highpass(noiseBurst(0.12, exp(28), 31), 7500),
  'hat-open': () => highpass(noiseBurst(0.4, exp(9), 32), 7000),
  'clap': () => { const d = blank(0.35); for (let k = 0; k < 3; k++) { const b = highpass(noiseBurst(0.35, (p) => Math.exp(-30 * Math.abs(p - k * 0.03 - 0.02)), 40 + k), 1400); mixInto(d, b, 0.7); } mixInto(d, highpass(noiseBurst(0.35, exp(10), 44), 1200), 0.5); return d; },
  'crash': () => { const d = blank(1.6); mixInto(d, highpass(noiseBurst(1.6, (p) => Math.exp(-3.2 * p) * Math.min(1, p / 0.004), 51), 4200), 0.9); mixInto(d, sineSweep(1.6, 5200, 4800, exp(2.5)), 0.08); return d; },
  'whoosh': () => { const d = noiseBurst(0.7, (p) => Math.sin(Math.PI * Math.min(1, Math.max(0, p))) ** 1.5, 61); return highpass(lowpass(d, 2600), 150); },
  'riser': () => { const d = noiseBurst(1.0, (p) => Math.pow(p, 1.6) * (p < 0.9 ? 1 : (1 - p) / 0.1), 62); mixInto(d, sineSweep(1.0, 280, 5200, (p) => Math.pow(p, 1.4)), 0.35); return highpass(d, 300); },
  'pop': () => sineSweep(0.16, 900, 380, (p) => Math.exp(-16 * p) * Math.min(1, p / 0.01)),
  'punch': () => { const d = blank(0.55); mixInto(d, sineSweep(0.55, 80, 32, exp(7)), 0.9); mixInto(d, lowpass(noiseBurst(0.55, exp(18), 71), 2500), 0.5); return d; },
  'drop': () => { const d = blank(0.7); mixInto(d, sineSweep(0.7, 210, 38, (p) => Math.exp(-4 * p) * Math.min(1, p / 0.02)), 0.9); mixInto(d, lowpass(noiseBurst(0.7, exp(8), 72), 1100), 0.4); return d; },
  'glitch': () => { const d = blank(0.4); const r = mulberry(99); for (let k = 0; k < 6; k++) { const f = 800 + ((k * 617) % 2400); const b = sineSweep(0.4, f, f * 0.9, (p) => Math.exp(-34 * Math.abs(p - 0.08 - k * 0.045))); mixInto(d, b, k % 2 ? 0.5 : 0.3); } mixInto(d, highpass(noiseBurst(0.4, (p) => Math.exp(-20 * p), 100), 2000), 0.25); void r; return d; },
  'boom': () => { const d = blank(1.2); mixInto(d, sineSweep(1.2, 78, 30, (p) => Math.exp(-3.4 * p) * Math.min(1, p / 0.004)), 0.9); mixInto(d, lowpass(noiseBurst(1.2, exp(5), 81), 500), 0.5); return d; },
  'shimmer': () => { const d = blank(0.6); for (let k = 0; k < 5; k++) { const f = 1250 * Math.pow(1.26, k % 3); mixInto(d, sineSweep(0.6, f, f, (p) => Math.exp(-14 * Math.abs(p - 0.05 - k * 0.09))), 0.55 * (1 - k / 5)); } return highpass(d, 900); },
  // 10 Creator Shorts Micro-SFX (0.08s..0.65s)
  'whip-fast': () => { const d = noiseBurst(0.22, (p) => Math.sin(Math.PI * Math.min(1, Math.max(0, p))) ** 1.3, 161); mixInto(d, sineSweep(0.22, 320, 1450, (p) => Math.sin(Math.PI * p)), 0.25); return highpass(lowpass(d, 4800), 260); },
  'mouse-click': () => { const d = blank(0.08); mixInto(d, highpass(noiseBurst(0.08, exp(58), 162), 2400), 0.75); mixInto(d, sineSweep(0.08, 2200, 680, exp(45)), 0.55); return d; },
  'ui-ding': () => { const d = blank(0.24); mixInto(d, sineSweep(0.24, 1568, 1568, (p) => Math.exp(-10 * p) * Math.min(1, p / 0.008)), 0.72); mixInto(d, sineSweep(0.24, 3136, 3136, exp(18)), 0.22); return d; },
  'vine-boom': () => { const d = blank(0.65); mixInto(d, sineSweep(0.65, 92, 29, (p) => Math.exp(-4.2 * p) * Math.min(1, p / 0.003)), 0.95); mixInto(d, lowpass(noiseBurst(0.65, exp(14), 164), 950), 0.52); return d; },
  'record-scratch': () => { const d = blank(0.28); mixInto(d, sineSweep(0.28, 1280, 175, (p) => Math.exp(-5.5 * p) * (0.65 + 0.35 * Math.sin(p * 38))), 0.65); mixInto(d, highpass(lowpass(noiseBurst(0.28, exp(7), 165), 3600), 800), 0.45); return d; },
  'camera-shutter': () => { const d = blank(0.14); mixInto(d, highpass(noiseBurst(0.14, (p) => Math.exp(-44 * Math.abs(p - 0.14)) + 0.85 * Math.exp(-44 * Math.abs(p - 0.52)), 166), 2100), 0.85); return d; },
  'ding-correct': () => { const d = blank(0.32); mixInto(d, sineSweep(0.32, 880, 880, (p) => Math.exp(-12 * p) * Math.min(1, p / 0.01)), 0.55); mixInto(d, sineSweep(0.32, 1318.5, 1318.5, (p) => (p < 0.22 ? 0 : Math.exp(-9 * (p - 0.22)) * Math.min(1, (p - 0.22) / 0.01))), 0.68); return d; },
  'buzz-wrong': () => { const d = blank(0.28); const n = d.length; for (let i = 0; i < n; i++) { const p = i / n; const t = i / SR; const envV = Math.min(1, p / 0.02) * Math.exp(-4 * p); d[i] = (0.55 * Math.sign(Math.sin(2 * Math.PI * 135 * t)) + 0.45 * Math.sign(Math.sin(2 * Math.PI * 144 * t))) * envV * 0.45; } return lowpass(d, 1100); },
  'pop-soft': () => sineSweep(0.12, 720, 310, (p) => Math.exp(-20 * p) * Math.min(1, p / 0.008)),
  'sub-drop': () => sineSweep(0.42, 145, 33, (p) => Math.exp(-5.8 * p) * Math.min(1, p / 0.008)),
  'paper-slide': () => {
    const d = blank(0.24), n = d.length;
    let seed = 104729;
    const nextN = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed / 4294967296) * 2 - 1; };
    let bp = 0, lp = 0;
    for (let i = 0; i < n; i++) {
      const p = i / n;
      const env = Math.min(1, p / 0.08) * Math.exp(-4.6 * p) * (0.78 + 0.22 * Math.sin(p * Math.PI * 3));
      const x = nextN();
      lp = lp * 0.72 + x * 0.28;
      bp = bp * 0.86 + (x - lp) * 0.14;
      d[i] = bp * env * 1.45;
    }
    return lowpass(d, 5600);
  },
  'paper-flip': () => {
    const d = blank(0.16), n = d.length;
    let seed = 319993;
    const nextN = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed / 4294967296) * 2 - 1; };
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const p = i / n, t = i / SR;
      const snap = Math.min(1, p / 0.04) * Math.exp(-13 * p);
      const x = nextN();
      lp = lp * 0.64 + x * 0.36;
      const hp = x - lp;
      const thump = Math.sin(2 * Math.PI * (420 - 240 * p) * t) * Math.exp(-26 * p) * 0.28;
      d[i] = (hp * 0.95 + thump) * snap;
    }
    return lowpass(d, 6400);
  },
  'marker-highlight': () => {
    const d = blank(0.28), n = d.length;
    let seed = 771133;
    const nextN = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed / 4294967296) * 2 - 1; };
    let lp1 = 0, lp2 = 0;
    for (let i = 0; i < n; i++) {
      const p = i / n, t = i / SR;
      const env = Math.min(1, p / 0.06) * Math.min(1, (1 - p) / 0.18) * (0.85 + 0.15 * Math.sin(p * Math.PI * 5));
      const x = nextN();
      lp1 = lp1 * 0.58 + x * 0.42;
      lp2 = lp2 * 0.84 + x * 0.16;
      const feltBand = lp1 - lp2;
      const squeak = Math.sin(2 * Math.PI * (1450 + 360 * p) * t) * 0.075;
      d[i] = (feltBand * 1.15 + squeak) * env;
    }
    return lowpass(d, 4800);
  },
  'stamp-slam': () => {
    const d = blank(0.22), n = d.length;
    let seed = 551911;
    const nextN = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed / 4294967296) * 2 - 1; };
    for (let i = 0; i < n; i++) {
      const p = i / n, t = i / SR;
      const body = Math.sin(2 * Math.PI * (195 * Math.exp(-7 * p) + 48) * t) * Math.exp(-9.5 * p) * 0.78;
      const crack = nextN() * Math.exp(-42 * p) * 0.55;
      const click = Math.sin(2 * Math.PI * 980 * t) * Math.exp(-55 * p) * 0.25;
      d[i] = Math.min(1, p / 0.012) * (body + crack + click);
    }
    return lowpass(d, 4200);
  },
  'teletype-tick': () => {
    const d = blank(0.055), n = d.length;
    let seed = 918273;
    const nextN = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed / 4294967296) * 2 - 1; };
    for (let i = 0; i < n; i++) {
      const p = i / n, t = i / SR;
      const ping = Math.sin(2 * Math.PI * 3150 * t) * Math.exp(-36 * p) * 0.42;
      const clack = Math.sin(2 * Math.PI * 820 * t) * Math.exp(-24 * p) * 0.48 + nextN() * Math.exp(-38 * p) * 0.35;
      d[i] = Math.min(1, p / 0.02) * (ping + clack);
    }
    return lowpass(d, 7200);
  },
  'cash-drop': () => {
    const d = blank(0.19), n = d.length;
    let seed = 447791;
    const nextN = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed / 4294967296) * 2 - 1; };
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const p = i / n, t = i / SR;
      const thud = Math.sin(2 * Math.PI * (220 - 135 * p) * t) * Math.exp(-15 * p) * 0.58;
      const x = nextN(); lp = lp * 0.62 + x * 0.38;
      const crisp = (x - lp) * (Math.exp(-24 * p) + 0.55 * Math.exp(-28 * Math.max(0, p - 0.16))) * 0.62;
      d[i] = Math.min(1, p / 0.015) * (thud + crisp);
    }
    return lowpass(d, 5400);
  },
};

const CATS = {
  kick: 'drum', snare: 'drum', 'hat-closed': 'drum', 'hat-open': 'drum', clap: 'drum', crash: 'cymbal',
  whoosh: 'transition', riser: 'transition', pop: 'ui', punch: 'impact', drop: 'impact', glitch: 'glitch', boom: 'impact', shimmer: 'sparkle',
  'whip-fast': 'transition', 'mouse-click': 'ui', 'ui-ding': 'ui', 'vine-boom': 'impact', 'record-scratch': 'comedy',
  'camera-shutter': 'ui', 'ding-correct': 'feedback', 'buzz-wrong': 'feedback', 'pop-soft': 'ui', 'sub-drop': 'impact',
  'paper-slide': 'transition', 'paper-flip': 'ui', 'marker-highlight': 'ui', 'stamp-slam': 'impact', 'teletype-tick': 'ui', 'cash-drop': 'impact',
};

fs.mkdirSync(OUT, { recursive: true });
const manifest = [];
for (const [id, fn] of Object.entries(BUILDERS)) {
  let x = fn();
  fadeEnds(x, 4);
  normalizePeak(x, 0.708);
  const file = id + '.wav';
  fs.writeFileSync(path.join(OUT, file), encodeWav(x, SR));
  let peak = 0; for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  manifest.push({ id, file, dur: +(x.length / SR).toFixed(4), peakDb: +(20 * Math.log10(peak || 1e-6)).toFixed(2), category: CATS[id] || 'sfx', sr: SR });
  console.log('sfx', id, manifest[manifest.length - 1].dur + 's');
}
manifest.sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ version: 1, sr: SR, samples: manifest }, null, 2));
console.log('wrote', manifest.length, 'samples to', OUT);
