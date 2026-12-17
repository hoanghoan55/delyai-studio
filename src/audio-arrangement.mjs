// Declarative musical gestures. No I/O, random state, or independently invented clock.
import { hashSeed, CINEMATIC_PROGRESSIONS, CINEMATIC_PALETTE, MUSIC_SUBSTYLES } from './music-genres.mjs';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const number = (v, a, b, label) => {
  if (!Number.isFinite(v) || v < a || v > b) throw new Error(`audioPlan.${label}: cần số ${a}..${b}`);
  return v;
};
const jitter = (i, salt = 0) => {
  let x = Math.imul(i + 1 + salt, 1597334677); x ^= x >>> 16;
  return (x >>> 0) / 4294967296 * 2 - 1;
};
const note = (offset, midi, dur, gain, extra = {}) => ({ offset, kind: 'tone', wave: 'triangle', midi, endMidi: midi,
  dur, attack: Math.min(.012, dur / 5), decay: Math.min(.06, dur / 5), release: Math.min(.12, dur / 3),
  sustain: .65, gain: clamp(gain, 0, .8), pan: 0, filterHz: 4200, ...extra });
const noise = (offset, dur, gain, extra = {}) => ({ offset, kind: 'noise', dur,
  attack: Math.min(.004, dur / 5), decay: Math.min(.04, dur / 4), release: Math.min(.08, dur / 3),
  sustain: .08, gain: clamp(gain, 0, .8), pan: 0, filterHz: 5000, filterType: 'highpass', ...extra });

export const ACTION_TYPES = ['typing', 'counter', 'node-connect', 'reveal', 'impact', 'transition', 'success', 'glitch', 'click', 'comedy-freeze', 'wrong', 'correct', 'whip', 'paper', 'highlight', 'stamp', 'teletype'];
export const arrangementRoot = section => section?.arrangement?.rootMidi ??
  ({ 'Am-F-C-G': 57, 'C-G-Am-F': 60, 'Dm-Bb-F-C': 62 }[section?.harmonyPreset]) ??
  (section?.arrangement?.style === 'upbeat' ? 60 : 57);

/** Expand one explicitly selected gesture, preserving its event anchor and available scene span. */
export function actionRecipes(cue, available, root = 57) {
  if (!ACTION_TYPES.includes(cue.actionType)) throw new Error('audioPlan.actionType không hợp lệ');
  const gain = number(cue.gain ?? .4, 0, .8, 'action.gain'), pan = number(cue.pan ?? 0, -1, 1, 'action.pan');
  const type = cue.actionType, multi = ['typing', 'counter', 'node-connect', 'glitch'].includes(type);
  const subtle = cue.subtle === true;
  const count = cue.count === undefined ? (multi ? 6 : 3) : number(cue.count, 1, 24, 'action.count');
  if (!Number.isInteger(count)) throw new Error('audioPlan.action.count cần số nguyên');
  const span = Math.min(available, number(cue.span ?? (multi ? .7 : .3), .03, 2, 'action.span'));
  const out = [];

  const seed = hashSeed(cue.id || cue.eventId || type);
  const variant = seed % 4;

  const add = (offset, midi, dur, scale, extra = {}) => {
    dur = Math.min(dur, available - offset);
    if (dur < .01) return;
    out.push(note(offset, midi, dur, gain * scale, { pan, ...extra }));
  };
  const addNoise = (offset, dur, scale, extra = {}) => {
    dur = Math.min(dur, available - offset);
    if (dur >= .01) out.push(noise(offset, dur, gain * scale, { pan, ...extra }));
  };
  const addSample = (offset, sampleId, dur, scale = 1, extra = {}) => {
    dur = Math.min(dur, available - offset);
    if (dur >= .01) {
      out.push({
        offset,
        kind: 'sample',
        sampleId,
        dur,
        gain: clamp(gain * scale, 0, .8),
        pan: extra.pan ?? pan,
        ...(extra.filterHz !== undefined ? { filterHz: extra.filterHz } : {}),
        ...(extra.attack !== undefined ? { attack: extra.attack } : {}),
        ...(extra.release !== undefined ? { release: extra.release } : {}),
      });
    }
  };

  if (subtle) {
    // Emphasis cues overlapping speech use a single filtered sample layer so they frame words cleanly without synthetic doubling.
    const filterHz = number(cue.filterHz ?? 3000, 20, 20000, 'action.filterHz');
    const softEnv = { filterHz, attack: .008, release: .025 };
    if (type === 'impact') addSample(0, 'drop', Math.min(.42, span + .12), .68, softEnv);
    else if (type === 'whip') addSample(0, 'whoosh', Math.min(.22, span), .52, softEnv);
    else if (type === 'reveal') addSample(0, 'pop', Math.min(.14, span), .5, softEnv);
    else if (type === 'highlight') addSample(0, 'marker-highlight', Math.min(.2, span), .52, softEnv);
    else if (type === 'stamp') addSample(0, 'stamp-slam', Math.min(.2, span), .65, softEnv);
    else if (type === 'correct') addSample(0, 'ding-correct', Math.min(.24, span), .55, softEnv);
    else if (type === 'wrong') addSample(0, 'buzz-wrong', Math.min(.2, span), .48, softEnv);
    else addSample(0, 'pop', Math.min(.14, span), .45, softEnv);
    return out;
  }

  if (type === 'typing') {
    for (let i = 0; i < count; i++) {
      const offset = span * i / count;
      const keyPitchOffset = ((seed + i * 7) % 5) * 2;
      const midi = 84 + keyPitchOffset;
      const panJitter = clamp(pan + 0.15 * jitter(i, seed % 97), -1, 1);
      addNoise(offset, .024, .28 + .12 * (i / count), { filterHz: 5000 + (i % 3) * 600, pan: panJitter });
      if (i % 2 === 0) add(offset + .003, midi, .04, .16, { wave: 'sine', filterHz: 4800, sustain: .08, pan: panJitter });
    }
  } else if (type === 'counter') {
    const scaleSteps = [0, 2, 4, 7, 9];
    for (let i = 0; i < count; i++) {
      const offset = span * i / count;
      const step = scaleSteps[(i + variant) % scaleSteps.length];
      const midi = root + 12 + step;
      add(offset, midi, .07, .32 + .16 * (i / count), { wave: 'triangle', filterHz: 3400 + variant * 200, sustain: .08 });
    }
    addNoise(Math.max(0, span - .055), .055, .2, { filterHz: 6500 });
  } else if (type === 'node-connect') {
    const intervals = [
      [root + 7, root + 12],
      [root + 5, root + 12],
      [root + 12, root + 16],
      [root + 9, root + 16],
    ][variant];
    addSample(0, 'pop', .12, .52, { pan, filterHz: 5200 });
    add(Math.min(.14, span * .55), intervals[1], Math.min(.14, Math.max(.03, span * .32)), .26, { wave: 'sine', sustain: .08, filterHz: 4200 });
  } else if (type === 'glitch') {
    addSample(0, 'glitch', .4, .75);
    addNoise(0, Math.min(.12, span), .2, { filterHz: [1800, 2400, 1400, 3200][variant], filterType: 'bandpass' });
  } else if (type === 'impact') {
    if (variant === 0) {
      addSample(0, 'punch', .55, .74);
    } else if (variant === 1) {
      // Cinematic boom (sub drop)
      addSample(0, 'boom', 1.2, .78);
    } else if (variant === 2) {
      // Modern drop
      addSample(0, 'drop', .7, .74);
    } else {
      // Dramatic crash & slam
      addSample(0, 'crash', 1.5, .64);
    }
  } else if (type === 'transition') {
    if (variant === 0) {
      addSample(0, 'whoosh', .7, .66, { filterHz: 6000 });
    } else if (variant === 1) {
      // Airy riser
      addSample(0, 'riser', 1.0, .58, { filterHz: 7500 });
    } else if (variant === 2) {
      // Sub dip whoosh
      addSample(0, 'whoosh', .7, .62, { pan: -.2, filterHz: 4800 });
    } else {
      // Crisp swipe
      addSample(0, 'whoosh', .7, .64, { pan: .2, filterHz: 6800 });
    }
  } else if (type === 'reveal') {
    if (variant === 0) {
      addSample(0, 'pop', .16, .62, { filterHz: 6500 });
      addNoise(0, Math.min(.14, span), .09, { filterHz: 6000, filterType: 'highpass' });
      add(.02, root + 12, Math.min(.18, Math.max(.03, span - .02)), .14, { wave: 'sine', endMidi: root + 19, sustain: .1, filterHz: 3800 });
    } else if (variant === 1) {
      // Clean high ping
      addSample(0, 'pop', .16, .56, { filterHz: 7200 });
      addNoise(0, Math.min(.06, span), .08, { filterHz: 6800, filterType: 'highpass' });
      add(.01, root + 12, Math.min(.16, Math.max(.03, span - .01)), .14, { wave: 'sine', sustain: .08, filterHz: 4200 });
    } else if (variant === 2) {
      // Harmonic chime
      addSample(0, 'shimmer', .6, .54, { filterHz: 7500 });
      addNoise(0, Math.min(.1, span), .08, { filterHz: 5600, filterType: 'highpass' });
      add(.015, root + 12, Math.min(.18, Math.max(.03, span - .015)), .14, { wave: 'sine', sustain: .1, filterHz: 3800 });
    } else {
      // Warm pop
      addSample(0, 'pop', .16, .58, { filterHz: 5200 });
      addNoise(0, Math.min(.12, span), .08, { filterHz: 4800, filterType: 'bandpass' });
      add(.02, root + 12, Math.min(.18, Math.max(.03, span - .02)), .14, { wave: 'triangle', endMidi: root + 19, sustain: .12, filterHz: 3600 });
    }
  } else if (type === 'success') {
    if (variant === 0) {
      addSample(0, 'shimmer', .6, .66, { filterHz: 8500 });
      add(Math.min(.12, span * .45), root + 19, Math.min(.22, Math.max(.03, span - .12)), .24, { wave: 'triangle', sustain: .18, filterHz: 4200 });
    } else if (variant === 1) {
      addSample(0, 'ding-correct', .32, .62, { filterHz: 7500 });
    } else {
      addSample(0, 'shimmer', .6, .62, { pan: .1, filterHz: 8000 });
    }
  } else if (type === 'click') {
    addSample(0, 'mouse-click', .08, .75);
  } else if (type === 'comedy-freeze') {
    addSample(0, 'record-scratch', .28, .75);
  } else if (type === 'wrong') {
    addSample(0, 'buzz-wrong', .28, .72);
  } else if (type === 'correct') {
    addSample(0, 'ding-correct', .32, .75);
  } else if (type === 'whip') {
    addSample(0, 'whip-fast', .22, .72, { filterHz: 6800 });
  } else if (type === 'paper') {
    const step = span / Math.max(1, count);
    addSample(0, 'paper-slide', Math.min(.24, span), .78);
    for (let i = 1; i < Math.min(8, count); i++) {
      addSample(Math.min(available - .04, i * step), 'paper-flip', Math.min(.16, step * .9), .68, { pan: ((i % 3) - 1) * .18 });
    }
  } else if (type === 'highlight') {
    addSample(0, 'marker-highlight', Math.min(.28, span), .78, { filterHz: 5600 });
  } else if (type === 'stamp') {
    addSample(0, 'stamp-slam', .22, .85);
  } else if (type === 'teletype') {
    const ticks = Math.min(18, Math.max(3, count || 8));
    const step = span / ticks;
    for (let i = 0; i < ticks; i++) {
      addSample(i * step, 'teletype-tick', .055, .64, { pan: ((i % 2) ? .08 : -.08) });
    }
  } else {
    // Restrained signature
    addSample(0, 'pop', .16, .52, { filterHz: 5800 });
  }
  return out;
}

function defaultSubstyleFor(style) {
  return {
    ambient: 'ambient-ethereal',
    chill: 'lofi-chillhop',
    upbeat: 'upbeat-indie',
    cinematic: 'cinematic-hybrid',
    tension: 'dark-cyber',
  }[style] || 'minimal-tech';
}

function buildChord(at, degree, chordColor, root, presetChord) {
  if (presetChord) {
    const base = presetChord.map(m => m + root - presetChord[0]);
    if (chordColor === 'add9') return [...base, base[0] + 14];
    if (chordColor === 'seventh') return [...base, base[2] + 3];
    return base;
  }
  if (chordColor === 'sus2') return [at(degree), at(degree + 1), at(degree + 4)];
  if (chordColor === 'add9') return [at(degree), at(degree + 2), at(degree + 4), at(degree + 8)];
  if (chordColor === 'seventh') return [at(degree), at(degree + 2), at(degree + 4), at(degree + 6)];
  return [at(degree), at(degree + 2), at(degree + 4)];
}

/** Produce notes only when arrangement is explicitly requested. All offsets are local to the section. */
export function arrangementNotes(section, duration, fallbackBpm = 100) {
  const a = section.arrangement;
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error('audioPlan.arrangement cần object');
  const style = a.style ?? 'chill';
  if (!['ambient', 'chill', 'upbeat', 'cinematic', 'tension'].includes(style)) throw new Error('audioPlan.arrangement.style không hợp lệ');
  const substyle = (typeof a.substyle === 'string' && MUSIC_SUBSTYLES[a.substyle])
    ? a.substyle
    : defaultSubstyleFor(style);
  const arpMode = ['up', 'down', 'pendulum', 'sparkle', 'ostinato'].includes(a.arpMode)
    ? a.arpMode
    : (MUSIC_SUBSTYLES[substyle]?.arpMode || 'up');
  const chordColor = ['triad', 'seventh', 'add9', 'sus2'].includes(a.chordColor)
    ? a.chordColor
    : (MUSIC_SUBSTYLES[substyle]?.chordColor || 'triad');

  const energy = number(a.energy ?? ({ ambient: .3, chill: .45, upbeat: .75, cinematic: .6, tension: .65 }[style]), 0, 1, 'arrangement.energy');
  const root = number(arrangementRoot(section), 36, 72, 'arrangement.rootMidi');
  const mode = a.mode ?? (style === 'upbeat' ? 'major' : 'minor');
  if (!['minor', 'major'].includes(mode)) throw new Error('audioPlan.arrangement.mode không hợp lệ');
  const leadVariant = Number.isInteger(a.leadVariant) ? ((a.leadVariant % 4) + 4) % 4 : (root % 4);
  const preset = {
    'Am-F-C-G': [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
    'C-G-Am-F': [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
    'Dm-Bb-F-C': [[62, 65, 69], [58, 62, 65], [53, 57, 60], [60, 64, 67]],
  }[section.harmonyPreset];
  const scale = mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
  const at = degree => root + scale[degree % 7] + 12 * Math.floor(degree / 7);
  const progression = (Array.isArray(a.progression) && a.progression.length === 4 && a.progression.every(n => Number.isInteger(n) && n >= 0 && n <= 6))
    ? a.progression
    : (style === 'tension' ? [0, 0, 4, 4] : mode === 'major' ? [0, 4, 5, 3] : [0, 5, 2, 6]);
  const groove = section.groove || {}, bpm = number(groove.bpm ?? fallbackBpm, 40, 240, 'arrangement.bpm');
  const beat = 60 / bpm, bar = beat * 4, swing = number(groove.swing ?? .08, 0, .4, 'groove.swing');
  const human = number(groove.humanizeMs ?? 5, 0, 20, 'groove.humanizeMs') / 1000;
  const velocity = number(groove.velocityJitter ?? .12, 0, .5, 'groove.velocityJitter');
  const voiced = section.voicing && Object.keys(section.voicing).filter(k => !/^(none|off|tắt)$/i.test(section.voicing[k]));
  const layers = a.layers ?? (voiced?.length ? [...voiced, ...(energy > .45 && style !== 'ambient' ? ['drums'] : [])] : [
    ...(style === 'ambient' ? [] : ['bass']), 'pad', 'arp', ...(energy > .45 && style !== 'ambient' ? ['drums'] : [])]);
  if (!Array.isArray(layers) || layers.some(l => !['bass', 'pad', 'arp', 'lead', 'drums'].includes(l)) || new Set(layers).size !== layers.length)
    throw new Error('audioPlan.arrangement.layers không hợp lệ/trùng');
  const motif = a.motif;
  if (motif !== undefined && (!Array.isArray(motif) || motif.length !== 4 || motif.some(n => !Number.isInteger(n) || n < 0 || n > 6)))
    throw new Error('audioPlan.arrangement.motif cần 4 bậc từ 0..6');
  const arc = a.arc || [];
  if (!Array.isArray(arc) || arc.length > 48 || arc.some((p, i) => !p || !Number.isFinite(p.at) || p.at < 0 || p.at > 1 ||
    !Number.isFinite(p.energy) || p.energy < 0 || p.energy > 1 || (i && p.at <= arc[i - 1].at)))
    throw new Error('audioPlan.arrangement.arc không hợp lệ');
  const wave = x => ['sine', 'triangle', 'sawtooth', 'square'].includes(x);
  const palette = a.palette || {};
  if (!palette || typeof palette !== 'object' || Array.isArray(palette) ||
    ['padWave', 'leadWave', 'arpWave'].some(k => palette[k] !== undefined && !wave(palette[k])) ||
    (palette.filterHz !== undefined && (!Number.isFinite(palette.filterHz) || palette.filterHz < 100 || palette.filterHz > 10000)))
    throw new Error('audioPlan.arrangement.palette không hợp lệ');
  const energyAt = t => {
    if (!arc.length) return energy;
    const x = t / duration;
    if (x <= arc[0].at) return arc[0].energy;
    for (let i = 1; i < arc.length; i++) if (x <= arc[i].at) {
      const prev = arc[i - 1], next = arc[i], f = (x - prev.at) / (next.at - prev.at);
      return prev.energy + (next.energy - prev.energy) * f;
    }
    return arc.at(-1).energy;
  };

  const out = []; let index = 0;
  let barEnergy = energy;
  const add = (offset, midi, dur, gain, extra = {}, offbeat = false) => {
    const k = index++, shift = human * jitter(k) + (offbeat ? swing * beat / 2 : 0);
    offset = clamp(offset + shift, 0, duration); dur = Math.min(dur, duration - offset);
    if (dur < .015) return;
    out.push(note(offset, midi, dur, gain * (.4 + .6 * barEnergy) * (1 + velocity * jitter(k, 131)), extra));
  };

  const LEAD_PHRASINGS = [
    [0, 0.75, 1.75, 2.75],
    [0.5, 1.5, 2.25, 3.0],
    [0, 1.0, 2.0, 2.75],
    [0.25, 1.0, 1.75, 3.0],
  ];

  for (let b = 0; b * bar < duration; b++) {
    if (out.length > 3700) break;
    const degree = progression[b % 4];
    const chord = buildChord(at, degree, chordColor, root, preset?.[b % 4]);
    const t = b * bar;
    barEnergy = energyAt(t);
    const padFilter = clamp((palette.filterHz || (style === 'tension' ? 950 : 2200)) * (0.78 + 0.32 * barEnergy), 300, 9500);

    // 1. PAD / HARMONY
    if (layers.includes('pad')) {
      const padWave = palette.padWave || (style === 'ambient' ? 'sine' : style === 'tension' ? 'sawtooth' : 'triangle');
      if (substyle === 'upbeat-indie' || substyle === 'lofi-chillhop') {
        // Rhythmic comping stabs instead of flat 1-bar drone
        chord.forEach((m, i) => add(t, m, beat * 2.1, .18, {
          wave: padWave, attack: Math.min(.08, beat / 4), sustain: .72, pan: (i - 1.5) * .25, filterHz: padFilter,
        }));
        chord.forEach((m, i) => add(t + 2.5 * beat, m, beat * 1.35, .14, {
          wave: padWave, attack: Math.min(.06, beat / 4), sustain: .68, pan: (i - 1.5) * .25, filterHz: padFilter * 0.9,
        }, true));
      } else {
        chord.forEach((m, i) => add(t, m, bar * .98, .2, {
          wave: padWave, attack: Math.min(style === 'ambient' ? .4 : .2, bar / 8), sustain: .8, pan: (i - 1.5) * .26, filterHz: padFilter,
        }));
      }
    }

    // 2. BASSLINE (substyle-specific rhythmic bass patterns)
    if (layers.includes('bass')) {
      const rootBass = chord[0] - 12;
      const fifthBass = rootBass + 7;
      const octBass = chord[0];
      if (substyle === 'lofi-chillhop') {
        add(t, rootBass, beat * 1.4, .46, { wave: 'sine', filterHz: 750, sustain: .75 });
        add(t + 1.5 * beat, fifthBass - 12, beat * .45, .32, { wave: 'sine', filterHz: 700, sustain: .55 }, true);
        add(t + 2.5 * beat, fifthBass, beat * .9, .40, { wave: 'sine', filterHz: 780, sustain: .65 }, true);
        add(t + 3.5 * beat, rootBass + 5, beat * .4, .30, { wave: 'sine', filterHz: 700, sustain: .5 }, true);
      } else if (substyle === 'synthwave-pulse') {
        for (let step = 0; step < 8; step++) {
          const m = step % 2 === 0 ? rootBass : octBass;
          add(t + step * (beat / 2), m, beat * .42, step % 2 === 0 ? .45 : .36, {
            wave: 'sawtooth', filterHz: 880 + barEnergy * 320, sustain: .62,
          }, step % 2 === 1);
        }
      } else if (substyle === 'upbeat-indie') {
        add(t, rootBass, beat * .65, .46, { wave: 'triangle', filterHz: 950, sustain: .68 });
        if (barEnergy > .5) add(t + 0.5 * beat, octBass, beat * .4, .34, { wave: 'triangle', filterHz: 950, sustain: .5 }, true);
        add(t + 1.5 * beat, fifthBass, beat * .45, .40, { wave: 'triangle', filterHz: 900, sustain: .6 }, true);
        add(t + 2.0 * beat, rootBass, beat * .85, .44, { wave: 'triangle', filterHz: 920, sustain: .68 });
        add(t + 3.0 * beat, octBass, beat * .45, .36, { wave: 'triangle', filterHz: 950, sustain: .55 });
        add(t + 3.5 * beat, fifthBass, beat * .45, .34, { wave: 'triangle', filterHz: 900, sustain: .5 }, true);
      } else if (substyle === 'future-garage') {
        add(t, rootBass, beat * 1.85, .48, { wave: 'sine', filterHz: 680, sustain: .82 });
        add(t + 2.5 * beat, fifthBass, beat * .9, .42, { wave: 'sine', filterHz: 720, sustain: .72 }, true);
        add(t + 3.5 * beat, rootBass, beat * .45, .35, { wave: 'sine', filterHz: 680, sustain: .6 }, true);
      } else if (substyle === 'minimal-tech') {
        [0, 0.75, 1.5, 2.25, 3.0].forEach((bOff, idx) => {
          const m = idx === 4 ? fifthBass : rootBass;
          add(t + bOff * beat, m, beat * .45, idx === 0 ? .46 : .35, { wave: 'triangle', filterHz: 760, sustain: .58 }, idx % 2 === 1);
        });
      } else if (substyle === 'dark-cyber') {
        [0, 0.75, 1.5, 2.5, 3.25].forEach((bOff, idx) => {
          add(t + bOff * beat, idx === 3 ? rootBass + 1 : rootBass, beat * .38, idx === 0 ? .48 : .38, {
            wave: 'sawtooth', filterHz: 700, sustain: .5,
          }, idx % 2 === 1);
        });
      } else if (substyle === 'investigative-noir') {
        add(t, rootBass, beat * 1.9, .46, { wave: 'sine', filterHz: 520, sustain: .82 });
        if (barEnergy > .36) {
          add(t + 2.5 * beat, fifthBass, beat * .55, .30, { wave: 'sine', filterHz: 560, sustain: .60 }, true);
        }
      } else if (substyle === 'funk-creator') {
        add(t, rootBass, beat * .55, .48, { wave: 'triangle', filterHz: 960, sustain: .7 });
        add(t + 1.5 * beat, octBass, beat * .4, .38, { wave: 'triangle', filterHz: 1050, sustain: .55 }, true);
        add(t + 2.25 * beat, fifthBass, beat * .45, .44, { wave: 'triangle', filterHz: 920, sustain: .62 }, true);
        add(t + 3.5 * beat, rootBass + 5, beat * .35, .36, { wave: 'triangle', filterHz: 880, sustain: .5 }, true);
      } else if (substyle === 'groovy-hiphop') {
        add(t, rootBass, beat * 1.1, .50, { wave: 'sine', filterHz: 760, sustain: .8 });
        add(t + 1.75 * beat, fifthBass - 12, beat * .42, .38, { wave: 'sine', filterHz: 720, sustain: .58 }, true);
        add(t + 2.5 * beat, fifthBass, beat * .8, .44, { wave: 'sine', filterHz: 780, sustain: .7 }, true);
      } else {
        // cinematic-hybrid
        add(t, rootBass, beat * 1.6, .48, { wave: 'sine', filterHz: 720, sustain: .78 });
        add(t + 2 * beat, fifthBass, beat * 1.4, .42, { wave: 'sine', filterHz: 760, sustain: .72 });
        if (barEnergy > .6) {
          add(t + 1.5 * beat, rootBass, beat * .4, .32, { wave: 'triangle', filterHz: 680, sustain: .5 }, true);
          add(t + 3.5 * beat, fifthBass, beat * .4, .34, { wave: 'triangle', filterHz: 680, sustain: .5 }, true);
        }
      }
    }

    // 3. DRUMS (substyle-specific beat & percussion)
    if (layers.includes('drums')) {
      if (substyle === 'cinematic-hybrid') {
        add(t, 46, .24, .6, { wave: 'sine', endMidi: 22, attack: .002, sustain: .16, filterHz: 1300 });
        if (barEnergy > .58) add(t + 2.5 * beat, 46, .2, .48, { wave: 'sine', endMidi: 24, attack: .002, sustain: .12, filterHz: 1200 }, true);
        add(t + 2 * beat, 64, .16, .3, { kind: 'noise', filterType: 'bandpass', filterHz: 1650, sustain: .06 });
        for (let k = 0; k < 4; k++) {
          add(t + k * beat + beat / 2, 88, .04, .09, { kind: 'noise', filterType: 'highpass', filterHz: 7500, sustain: .03 }, true);
        }
      } else if (substyle === 'lofi-chillhop') {
        // Boom-bap kick (1, 2.75) + soft rim snare (2, 4) + swung hats
        add(t, 47, .18, .48, { wave: 'sine', endMidi: 26, attack: .003, sustain: .11, filterHz: 1100 });
        add(t + 1.75 * beat, 47, .16, .38, { wave: 'sine', endMidi: 27, attack: .003, sustain: .1, filterHz: 1100 }, true);
        add(t + 2.5 * beat, 47, .18, .42, { wave: 'sine', endMidi: 26, attack: .003, sustain: .1, filterHz: 1100 }, true);
        add(t + 1 * beat, 62, .11, .21, { kind: 'noise', filterType: 'bandpass', filterHz: 1350, sustain: .04 });
        add(t + 3 * beat, 62, .12, .22, { kind: 'noise', filterType: 'bandpass', filterHz: 1350, sustain: .04 });
        for (let k = 0; k < 4; k++) {
          add(t + k * beat + beat / 2, 86, .038, .08, { kind: 'noise', filterType: 'highpass', filterHz: 6200, sustain: .03 }, true);
        }
      } else if (substyle === 'future-garage') {
        // 2-step syncopated UK garage groove
        add(t, 49, .18, .50, { wave: 'sine', endMidi: 26, attack: .002, sustain: .12, filterHz: 1350 });
        add(t + 2.5 * beat, 49, .18, .45, { wave: 'sine', endMidi: 26, attack: .002, sustain: .11, filterHz: 1350 }, true);
        add(t + 1 * beat, 65, .11, .20, { kind: 'noise', filterType: 'bandpass', filterHz: 1850, sustain: .04 });
        add(t + 3 * beat, 65, .11, .21, { kind: 'noise', filterType: 'bandpass', filterHz: 1850, sustain: .04 });
        [0.75, 1.5, 2.25, 3.5].forEach(hOff => {
          add(t + hOff * beat, 90, .035, .085, { kind: 'noise', filterType: 'highpass', filterHz: 7400, sustain: .03 }, true);
        });
      } else if (substyle === 'minimal-tech') {
        add(t, 48, .17, .50, { wave: 'sine', endMidi: 25, attack: .002, sustain: .1, filterHz: 1300 });
        add(t + 2 * beat, 48, .17, .48, { wave: 'sine', endMidi: 25, attack: .002, sustain: .1, filterHz: 1300 });
        add(t + 1 * beat, 64, .09, .17, { kind: 'noise', filterType: 'bandpass', filterHz: 1700, sustain: .03 });
        add(t + 3 * beat, 64, .09, .17, { kind: 'noise', filterType: 'bandpass', filterHz: 1700, sustain: .03 });
        [0.5, 1.25, 1.5, 2.5, 3.25, 3.5].forEach(hOff => {
          add(t + hOff * beat, 92, .03, .08, { kind: 'noise', filterType: 'highpass', filterHz: 7800, sustain: .025 }, true);
        });
      } else if (substyle === 'dark-cyber') {
        [0, 1.5, 2.5].forEach((kOff, i) => {
          add(t + kOff * beat, 46, .20, .54, { wave: 'sine', endMidi: 23, attack: .002, sustain: .14, filterHz: 1200 }, i > 0);
        });
        [1, 3].forEach(sOff => {
          add(t + sOff * beat, 66, .14, .25, { kind: 'noise', filterType: 'bandpass', filterHz: 1950, sustain: .05 });
        });
        [0.5, 2.0, 3.5].forEach(hOff => {
          add(t + hOff * beat, 89, .04, .09, { kind: 'noise', filterType: 'highpass', filterHz: 7200, sustain: .03 }, hOff % 1 !== 0);
        });
      } else if (substyle === 'investigative-noir') {
        if (barEnergy > .32) {
          add(t, 44, .22, .44, { wave: 'sine', endMidi: 24, attack: .004, sustain: .12, filterHz: 850 });
        }
        if (barEnergy > .36) {
          add(t + 1 * beat, 64, .06, .12, { kind: 'noise', filterType: 'bandpass', filterHz: 1200, sustain: .03 }, true);
          add(t + 3 * beat, 64, .06, .13, { kind: 'noise', filterType: 'bandpass', filterHz: 1200, sustain: .03 }, true);
        }
      } else {
        // upbeat-indie & synthwave-pulse: punchy 4-bar energetic beat
        for (let k = 0; k < 4; k++) {
          if (k % 2 === 0 || substyle === 'synthwave-pulse' || barEnergy > .6) {
            add(t + k * beat, 50, .18, .52, { wave: 'sine', endMidi: 27, attack: .002, sustain: .12, filterHz: 1500 });
          }
          if (k % 2 === 1) {
            add(t + k * beat, 64, .13, .22, { kind: 'noise', filterType: 'bandpass', filterHz: 1600, sustain: .05 });
          }
          add(t + k * beat + beat / 2, 90, .045, .09, { kind: 'noise', filterType: 'highpass', filterHz: 7000, sustain: .04 }, true);
          if (barEnergy > .58 && (k === 0 || k === 2)) {
            add(t + k * beat + beat * 0.75, 90, .035, .06, { kind: 'noise', filterType: 'highpass', filterHz: 7600, sustain: .03 }, true);
          }
        }
      }
    }

    // 4. ARPEGGIO / PLUCK (patterned by arpMode)
    if (layers.includes('arp')) {
      const arpWave = palette.arpWave || (style === 'cinematic' ? 'triangle' : 'sine');
      const pool = chord.length >= 4 ? chord : [chord[0], chord[1], chord[2], chord[0] + 12];
      const pattern = {
        up: [0, 1, 2, 3],
        down: [3, 2, 1, 0],
        pendulum: [0, 2, 1, 2],
        sparkle: [0, 2, 3, 1],
        ostinato: [0, 1, 0, 2],
      }[arpMode] || [0, 1, 2, 3];

      if (style === 'ambient') {
        [0, 1.5, 2.5, 3.5].forEach((aOff, idx) => {
          add(t + aOff * beat, pool[pattern[idx % 4]] + 12, beat * .7, .15, {
            wave: arpWave, sustain: .22, pan: idx % 2 ? .28 : -.28,
          }, aOff % 1 !== 0);
        });
      } else if (arpMode === 'sparkle') {
        [0, 0.5, 0.75, 1.5, 2.0, 2.5, 3.0, 3.5].forEach((aOff, idx) => {
          add(t + aOff * beat, pool[pattern[idx % 4]] + 12, beat * .32, .17, {
            wave: arpWave, sustain: .18, pan: idx % 2 ? .32 : -.32,
          }, aOff % 1 !== 0);
        });
      } else {
        for (let k = 0; k < 4; k++) {
          const steps = barEnergy > .48 ? 2 : 1;
          for (let h = 0; h < steps; h++) {
            const pIdx = (k * steps + h) % 4;
            const octave = h === 1 && arpMode !== 'ostinato' ? 12 : 12;
            add(t + k * beat + h * beat / 2, pool[pattern[pIdx]] + octave, beat * .34, .18, {
              wave: arpWave, sustain: .18, pan: (k + h) % 2 ? .3 : -.3,
            }, h === 1);
          }
        }
      }
    }

    // 5. LEAD PHRASE
    if (!motif && layers.includes('lead') && b % 2 === 0) {
      add(t + 0.5 * beat, chord[b % chord.length] + 12, beat * .75, .14, { sustain: .4, pan: .12 }, true);
      add(t + 2.0 * beat, chord[(b + 1) % chord.length] + 12, beat * .85, .14, { sustain: .4, pan: -.12 });
    }
    if (motif && layers.includes('lead') && b % 4 === 0) {
      const phrase = b % 8 === 0 ? motif : [...motif.slice(0, 3), (motif[3] + 2) % 7];
      const chordTones = [chord[0], chord[1], chord[2], chord[0] + 12, chord[1] + 12, chord[2] + 12, chord[0] + 24];
      const offsets = LEAD_PHRASINGS[(leadVariant + (b % 8 === 0 ? 0 : 1)) % LEAD_PHRASINGS.length];
      offsets.forEach((beatOffset, i) => {
        const midi = chordTones[phrase[i]] + 12;
        add(t + beatOffset * beat, midi, beat * (i === 3 ? .85 : .5), i === 0 ? .24 : .16, {
          wave: palette.leadWave || 'sine',
          filterHz: palette.filterHz || 3500,
          sustain: .45,
          pan: i % 2 ? .14 : -.14,
        }, beatOffset % 1 !== 0);
      });
    }
  }

  // Clip envelope stages after notes at the end of a section have been shortened.
  return out.map((n, i) => ({
    ...n,
    id: `${section.id}:arr:${i}`,
    attack: Math.min(n.attack, n.dur / 5),
    decay: Math.min(n.decay, n.dur / 5),
    release: Math.min(n.release, n.dur / 3),
  }));
}
