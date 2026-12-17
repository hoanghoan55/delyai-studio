// Cinematic & Hybrid Music Generator Engine for Motion Agent
// Procedural Web Audio Synthesis with Dynamic Energy Curves & Distinct Substyles

export const CINEMATIC_PROGRESSIONS = {
  'epic-minor': [0, 5, 2, 6],      // i - VI - III - VII (Am - F - C - G)
  'heroic-climb': [0, 3, 5, 4],    // i - iv - VI - v   (Am - Dm - F - Em)
  'dark-tension': [0, 0, 5, 6],    // i - i - VI - VII
  'modal-power': [0, 6, 5, 4],     // i - VII - VI - v
  'tension-drone': [0, 0, 0, 0],   // Single rooted pedal point with evolving overtones
};

export const MAJOR_PROGRESSIONS = {
  'saas-anthem': [0, 4, 5, 3],      // I - V - vi - IV
  'modern-sheen': [3, 0, 4, 5],     // IV - I - V - vi
  'uplifting-pop': [0, 3, 4, 3],    // I - IV - V - IV
  'crisp-modern': [0, 3, 1, 4],     // I - IV - ii - V
  'warm-editorial': [5, 3, 0, 4],   // vi - IV - I - V
  'bright-drive': [0, 2, 3, 4],     // I - iii - IV - V
  'chill-jazz': [1, 4, 0, 5],       // ii - V - I - vi
  'dreamy-drift': [3, 4, 2, 5],     // IV - V - iii - vi
};

export const MINOR_PROGRESSIONS = {
  'epic-minor': [0, 5, 2, 6],       // i - VI - III - VII
  'heroic-climb': [0, 3, 5, 4],     // i - iv - VI - v
  'tech-cycle': [0, 6, 5, 6],       // i - VII - VI - VII
  'deep-pulse': [0, 2, 0, 6],       // i - III - i - VII
  'dark-tension': [0, 0, 5, 6],     // i - i - VI - VII
  'tension-drone': [0, 0, 4, 4],    // i - i - v - v
  'dorian-groove': [0, 3, 6, 0],    // i - iv - VII - i
  'neon-drive': [5, 6, 0, 2],       // VI - VII - i - III
};

export const MUSIC_SUBSTYLES = {
  'lofi-chillhop': {
    id: 'lofi-chillhop',
    style: 'chill',
    mode: 'minor',
    bpmRange: [78, 92],
    swing: 0.16,
    energy: 0.48,
    chordColor: 'seventh',
    arpMode: 'pendulum',
    palette: { padWave: 'sine', leadWave: 'triangle', arpWave: 'sine', filterHz: 1650 },
  },
  'minimal-tech': {
    id: 'minimal-tech',
    style: 'chill',
    mode: 'minor',
    bpmRange: [98, 114],
    swing: 0.05,
    energy: 0.56,
    chordColor: 'sus2',
    arpMode: 'ostinato',
    palette: { padWave: 'triangle', leadWave: 'sine', arpWave: 'triangle', filterHz: 2400 },
  },
  'synthwave-pulse': {
    id: 'synthwave-pulse',
    style: 'cinematic',
    mode: 'minor',
    bpmRange: [104, 120],
    swing: 0.04,
    energy: 0.68,
    chordColor: 'add9',
    arpMode: 'up',
    palette: { padWave: 'sawtooth', leadWave: 'sawtooth', arpWave: 'triangle', filterHz: 2900 },
  },
  'future-garage': {
    id: 'future-garage',
    style: 'chill',
    mode: 'minor',
    bpmRange: [116, 128],
    swing: 0.18,
    energy: 0.60,
    chordColor: 'seventh',
    arpMode: 'sparkle',
    palette: { padWave: 'sine', leadWave: 'triangle', arpWave: 'sine', filterHz: 2150 },
  },
  'upbeat-indie': {
    id: 'upbeat-indie',
    style: 'upbeat',
    mode: 'major',
    bpmRange: [110, 126],
    swing: 0.09,
    energy: 0.72,
    chordColor: 'add9',
    arpMode: 'sparkle',
    palette: { padWave: 'triangle', leadWave: 'triangle', arpWave: 'sine', filterHz: 3800 },
  },
  'cinematic-hybrid': {
    id: 'cinematic-hybrid',
    style: 'cinematic',
    mode: 'minor',
    bpmRange: [88, 106],
    swing: 0.04,
    energy: 0.66,
    chordColor: 'add9',
    arpMode: 'down',
    palette: { padWave: 'sawtooth', leadWave: 'triangle', arpWave: 'triangle', filterHz: 2650 },
  },
  'ambient-ethereal': {
    id: 'ambient-ethereal',
    style: 'ambient',
    mode: 'major',
    bpmRange: [74, 88],
    swing: 0.06,
    energy: 0.42,
    chordColor: 'add9',
    arpMode: 'pendulum',
    palette: { padWave: 'sine', leadWave: 'sine', arpWave: 'sine', filterHz: 1950 },
  },
  'dark-cyber': {
    id: 'dark-cyber',
    style: 'tension',
    mode: 'minor',
    bpmRange: [92, 108],
    swing: 0.04,
    energy: 0.64,
    chordColor: 'sus2',
    arpMode: 'ostinato',
    palette: { padWave: 'sawtooth', leadWave: 'square', arpWave: 'triangle', filterHz: 1550 },
  },
  'investigative-noir': {
    id: 'investigative-noir',
    style: 'tension',
    mode: 'minor',
    bpmRange: [84, 96],
    swing: 0.04,
    energy: 0.48,
    chordColor: 'sus2',
    arpMode: 'ostinato',
    palette: { padWave: 'triangle', leadWave: 'sine', arpWave: 'triangle', filterHz: 1350 },
  },
  'funk-creator': {
    id: 'funk-creator',
    style: 'upbeat',
    mode: 'minor',
    bpmRange: [120, 128],
    swing: 0.14,
    energy: 0.78,
    chordColor: 'seventh',
    arpMode: 'sparkle',
    palette: { padWave: 'triangle', leadWave: 'sine', arpWave: 'triangle', filterHz: 3900 },
  },
  'groovy-hiphop': {
    id: 'groovy-hiphop',
    style: 'upbeat',
    mode: 'minor',
    bpmRange: [118, 126],
    swing: 0.16,
    energy: 0.74,
    chordColor: 'seventh',
    arpMode: 'ostinato',
    palette: { padWave: 'sine', leadWave: 'triangle', arpWave: 'sine', filterHz: 2800 },
  },
};

/**
 * Generate a dynamic Energy Arc following the narrative arc:
 * Intro (0..20%) -> Build (20..65%) -> Climax/Drop (65..85%) -> Outro (85..100%)
 */
export function generateEnergyArc(duration = 30, baseEnergy = 0.6) {
  const points = [
    { at: 0, energy: Math.max(0.2, baseEnergy - 0.22) },
    { at: 0.18, energy: Math.max(0.3, baseEnergy - 0.08) },
    { at: 0.45, energy: Math.min(0.85, baseEnergy + 0.12) },
    { at: 0.72, energy: Math.min(0.96, baseEnergy + 0.28) },
    { at: 0.88, energy: Math.min(0.92, baseEnergy + 0.22) },
    { at: 1.0, energy: Math.max(0.18, baseEnergy - 0.3) },
  ];
  return points.sort((a, b) => a.at - b.at);
}

/**
 * Cinematic Sound Palette
 */
export const CINEMATIC_PALETTE = {
  padWave: 'sawtooth',
  leadWave: 'triangle',
  arpWave: 'triangle',
  filterHz: 2800,
  subBassWave: 'sine',
  brassWave: 'sawtooth',
};

/**
 * Deterministic hash from seed string to unsigned 32-bit integer.
 */
export function hashSeed(str = '') {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  }
  return h;
}

/**
 * Seeded PRNG in range [0, 1)
 */
export function seededRandom(seedInt) {
  let t = (seedInt += 0x6D2B79F5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
