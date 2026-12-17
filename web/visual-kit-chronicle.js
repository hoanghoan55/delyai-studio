// Illustrated Story Chronicle kit (OverSimplified / Hồ Sơ Vượt Thời Gian storytelling style).
// Bold-ink storybook environments, 4-angle illustrated character rigs, chapter slates,
// typewriter place+year headers, crisp white pills, vector X/checkmark lists, crimson stamps,
// floating dialogue quotes, parchment maps, and symbolic still-life props.
// 100% deterministic by t/progress/seed — never calls Math.random(). Theme-aware via V.kit.theme(o).

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (!Number.isFinite(v) ? a : v < a ? a : v > b ? b : v);
const lerp = (a, b, p) => a + (b - a) * p;
const easeOut = p => 1 - Math.pow(1 - clamp(p), 3);
const easeInOut = p => { const q = clamp(p); return q < 0.5 ? 4 * q * q * q : 1 - Math.pow(-2 * q + 2, 3) / 2; };
const easeBack = (p, s = 1.6) => {
  const q = clamp(p);
  if (q <= 0) return 0;
  if (q >= 1) return 1;
  const u = q - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
};

function hashStr(str) {
  let h = 2166136261 >>> 0;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function detRand(seed, step = 0) {
  let a = ((seed ^ Math.imul(step + 1, 0x9e3779b1)) >>> 0) || 1;
  a = (a + 0x6d2b79f5) >>> 0;
  let x = Math.imul(a ^ (a >>> 15), a | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}

function parseHex(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[\da-f]{3}$/i.test(clean)) return [0, 1, 2].map(i => parseInt(clean[i] + clean[i], 16));
  if (/^[\da-f]{6,8}$/i.test(clean)) return [0, 2, 4].map(i => parseInt(clean.slice(i, i + 2), 16));
  return null;
}

const mix = (a, b, p) => {
  const x = parseHex(a) || [31, 25, 22];
  const y = parseHex(b) || [245, 236, 216];
  const m = x.map((v, i) => Math.round(lerp(v, y[i], clamp(p))));
  return `#${m.map(v => v.toString(16).padStart(2, '0')).join('')}`;
};

const luma = c => {
  const x = parseHex(c);
  return x ? (0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2]) / 255 : 0.5;
};

export const CHRONICLE_DEFAULTS = {
  paper: '#F5ECD8',
  ink: '#231C18',
  accent: '#C84B31',
  accent2: '#D99B26',
  accent3: '#23395B',
};

export function createChronicleKit(V, theme) {
  const R = V.R;
  const S = () => Math.min(R.W, R.H);
  const used = () => { V.used('canvas2d'); V.used('kit:vector'); V.used('kit:chronicle'); };
  const normActorSize = (raw, defPx) => {
    const val = Number(raw);
    if (!Number.isFinite(val) || val <= 0) return defPx;
    return val <= 8 ? clamp(val * defPx, S() * 0.16, S() * 0.95) : Math.max(72, val);
  };

  const box = (o = {}) => {
    const b = { x: o.x ?? 0, y: o.y ?? 0, w: o.w ?? R.W, h: o.h ?? R.H };
    if (!Object.values(b).every(Number.isFinite) || b.w <= 0 || b.h <= 0) {
      throw new Error('Chronicle kit needs finite positive bounds');
    }
    return b;
  };

  const safeZone = () => {
    const safe = V.projectData?.safe ?? R.__P?.safe ?? {};
    const side = +(safe.side ?? 0.06);
    const top = Math.max(0.08, +(safe.top ?? 0.06));
    const bot = Math.max(0.18, +(safe.bottom ?? 0.08));
    return {
      left: R.W * side,
      right: R.W * (1 - side),
      top: R.H * top,
      bottom: R.H * (1 - bot),
      w: R.W * (1 - 2 * side),
      h: Math.max(40, R.H * (1 - top - bot)),
    };
  };

  const pal = (o = {}) => {
    const t = theme(o);
    const p = V.projectData?.palette ?? R.__P?.palette ?? {};
    const paper = o.paper ?? p.paper ?? CHRONICLE_DEFAULTS.paper;
    const ink = o.ink ?? p.ink ?? (luma(paper) > 0.45 ? CHRONICLE_DEFAULTS.ink : '#F7F3EA');
    const accent = o.accent ?? p.accent1 ?? t.accent ?? CHRONICLE_DEFAULTS.accent;
    const accent2 = o.accent2 ?? p.accent2 ?? t.accent2 ?? CHRONICLE_DEFAULTS.accent2;
    const accent3 = o.accent3 ?? p.accent3 ?? CHRONICLE_DEFAULTS.accent3;
    return { paper, ink, accent, accent2, accent3, outline: o.stroke || CHRONICLE_DEFAULTS.ink };
  };

  const measure = (s, size, weight = 600) => {
    const c = R.ctx;
    c.save();
    c.font = R.fnt(Math.max(1, size), weight);
    const w = c.measureText(R.nfc(String(s ?? ''))).width;
    c.restore();
    return w;
  };

  const strokeWidth = (scale = 1) => Math.max(1.8, S() * 0.0042 * scale);

  function computeSpeechActive(o = {}, absT = 0) {
    if (typeof o.talking === 'boolean') return o.talking;
    if (typeof o.active === 'boolean') return o.active;
    const voList = (R?.clock && Array.isArray(R.clock.vo) && R.clock.vo.length)
      ? R.clock.vo
      : (Array.isArray(V.projectData?.VO) ? V.projectData.VO : []);
    if (!voList.length || !Number.isFinite(absT)) return false;
    let activeVo = null;
    for (let i = 0; i < voList.length; i++) {
      const v = voList[i];
      if (!v || !Number.isFinite(v.t)) continue;
      const dur = Number.isFinite(v.d) && v.d > 0 ? v.d : 2.2;
      if (absT >= v.t - 0.02 && absT <= v.t + dur + 0.02) {
        activeVo = { ...v, d: dur };
        break;
      }
    }
    if (!activeVo) return false;
    const rel = Math.max(0, absT - activeVo.t);
    const seed = (activeVo.t * 5.7) % 10;
    const wave = 0.5 + 0.35 * Math.sin(rel * 18 + seed) + 0.2 * Math.sin(rel * 29 + seed * 1.7);
    return wave > 0.32 ? (wave > 0.72 ? 'wide' : 'talk') : false;
  }

  function storyCamera(t, opts = {}, drawFn) {
    if (typeof opts === 'function') { drawFn = opts; opts = {}; }
    if (typeof drawFn !== 'function') throw new Error('storyCamera requires drawFn');
    const c = R.ctx;
    const dur = Math.max(0.1, Number(opts.dur) || 4);
    const rawP = opts.progress != null ? clamp(opts.progress) : clamp((Number(t) || 0) / dur);
    const p = opts.ease === 'linear' ? rawP : easeInOut(rawP);
    const zoom = opts.zoom ?? lerp(opts.fromZoom ?? 1, opts.toZoom ?? 1.06, p);
    const panX = opts.panX ?? lerp(opts.fromX ?? 0, opts.toX ?? 0, p);
    const panY = opts.panY ?? lerp(opts.fromY ?? 0, opts.toY ?? 0, p);
    const focusX = (opts.focusX ?? 0.5) * R.W;
    const focusY = (opts.focusY ?? 0.5) * R.H;
    const shakeAmp = Number(opts.shake) || 0;
    const sx = shakeAmp ? Math.sin((Number(t) || 0) * 37.3) * shakeAmp : 0;
    const sy = shakeAmp ? Math.cos((Number(t) || 0) * 43.1) * shakeAmp : 0;

    c.save();
    try {
      c.translate(focusX + panX * R.W + sx, focusY + panY * R.H + sy);
      c.scale(zoom, zoom);
      c.translate(-focusX, -focusY);
      drawFn();
    } finally {
      c.restore();
    }
  }

  function drawCloud(c, cx, cy, r, fill, stroke, sw) {
    c.save();
    c.globalAlpha *= 0.82;
    const puffs = [
      [cx - r * 0.72, cy + r * 0.14, r * 0.66],
      [cx + r * 0.75, cy + r * 0.12, r * 0.72],
      [cx, cy, r],
    ];
    // Stroke puffs first, then fill interior over seams so clouds never show crossed arcs
    c.fillStyle = fill;
    c.strokeStyle = mix(stroke, fill, 0.72);
    c.lineWidth = Math.max(1.4, sw * 0.85);
    for (const [px, py, pr] of puffs) {
      c.beginPath(); c.arc(px, py, pr, 0, TAU); c.stroke();
    }
    for (const [px, py, pr] of puffs) {
      c.beginPath(); c.arc(px, py, pr, 0, TAU); c.fill();
    }
    c.restore();
  }

  function storyBackdrop(o = {}) {
    const b = box(o);
    const c = R.ctx;
    const preset = String(o.preset || 'farm').toLowerCase();
    const t = Number(o.t ?? 0);
    const sw = strokeWidth(0.95);
    const ink = o.stroke || '#2A211B';
    const groundY = b.y + b.h * clamp(o.groundY ?? (preset === 'standoffroad' ? 0.62 : (preset === 'hearth' || preset === 'cabin' ? 0.78 : preset === 'ridge' ? 0.72 : 0.76)), 0.45, 0.92);
    const horizonY = b.y + b.h * clamp(o.horizonY ?? (preset === 'standoffroad' ? 0.48 : 0.58), 0.3, 0.85);
    const vpX = b.x + b.w * clamp(o.vanishX ?? 0.5, 0.25, 0.75);

    const skyMap = {
      farm: ['#DAE6EE', '#EEF3EC'],
      cabin: ['#9B836B', '#856F59'],
      hearth: ['#7E7469', '#675E54'],
      winter: ['#8DA4BA', '#CBD7E3'],
      gates: ['#A7B2BD', '#CFD6DD'],
      ridge: ['#D97B48', '#F4C674'],
      harbor: ['#B5D4E5', '#E3EFF5'],
      throne: ['#5E5449', '#3D362F'],
      parchment: ['#E5D2AE', '#EFE2C5'],
      standoffroad: ['#78B3E6', '#DCF0FD'],
      courtyard: ['#9CC8E8', '#F4E8CC'],
      wartent: ['#66242A', '#341216'],
      forgenight: ['#1D2638', '#101521'],
    };
    const [topCol, botCol] = skyMap[preset] || skyMap.farm;
    if (b.x <= 1 && b.y <= 1 && b.w >= R.W - 2 && b.h >= R.H - 2) {
      R.bg(topCol);
    }

    c.save();
    try {
      c.beginPath();
      c.rect(b.x, b.y, b.w, b.h);
      c.clip();
      c.lineJoin = 'round';
      c.lineCap = 'round';

      const grad = c.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
      grad.addColorStop(0, topCol);
      grad.addColorStop(1, botCol);
      c.fillStyle = grad;
      c.fillRect(b.x, b.y, b.w, b.h);

      if (preset === 'farm' || preset === 'ridge' || preset === 'harbor') {
        const cloudCol = preset === 'ridge' ? '#F3B478' : '#F8FAF8';
        for (let i = 0; i < 3; i++) {
          const span = b.w + 280;
          const cx = b.x - 140 + ((detRand(17 + i, 0) * span + t * (9 + i * 4)) % span);
          const cy = b.y + b.h * (0.14 + i * 0.08);
          drawCloud(c, cx, cy, S() * (0.036 + (i % 2) * 0.01), cloudCol, ink, sw * 0.65);
        }
        if (preset === 'ridge') {
          const sunX = b.x + b.w * 0.82, sunY = b.y + b.h * 0.42, sunR = S() * 0.08;
          const sg = c.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR * 2.4);
          sg.addColorStop(0, 'rgba(255,244,184,0.85)');
          sg.addColorStop(1, 'rgba(255,244,184,0)');
          c.fillStyle = sg;
          c.fillRect(b.x, b.y, b.w, b.h);
          c.fillStyle = '#FFE799';
          c.beginPath(); c.arc(sunX, sunY, sunR, 0, TAU); c.fill();
        }
        // Distant layered hills
        c.fillStyle = preset === 'ridge' ? '#586A75' : '#85967B';
        c.strokeStyle = ink;
        c.lineWidth = sw * 0.8;
        c.beginPath();
        c.moveTo(b.x, groundY);
        for (let k = 0; k <= 6; k++) {
          const px = b.x + (k / 6) * b.w;
          const py = horizonY + Math.sin(k * 1.4 + (preset === 'ridge' ? 0.5 : 1.1)) * b.h * (preset === 'ridge' ? 0.09 : 0.045);
          c.lineTo(px, py);
        }
        c.lineTo(b.x + b.w, groundY);
        c.closePath();
        c.fill();
        c.stroke();

        if (preset === 'harbor') {
          // Sea water & pier planks
          c.fillStyle = '#6E9CB8';
          c.fillRect(b.x, horizonY + b.h * 0.04, b.w, b.y + b.h - horizonY);
          c.strokeStyle = 'rgba(255,255,255,0.45)';
          c.lineWidth = Math.max(1.5, sw * 0.55);
          for (let i = 0; i < 8; i++) {
            const wx = b.x + b.w * (0.08 + detRand(55 + i, 0) * 0.82);
            const wy = horizonY + b.h * (0.1 + detRand(89 + i, 0) * 0.25);
            c.beginPath(); c.moveTo(wx, wy); c.quadraticCurveTo(wx + 18, wy - 4, wx + 36, wy); c.stroke();
          }
          // Wooden pier
          const pierTop = groundY;
          c.fillStyle = '#9D7753';
          c.strokeStyle = ink;
          c.lineWidth = sw;
          c.fillRect(b.x, pierTop, b.w * 0.42, b.h * 0.06);
          c.strokeRect(b.x, pierTop, b.w * 0.42, b.h * 0.06);
          for (const px of [0.08, 0.22, 0.36]) {
            c.fillStyle = '#7C5C3D';
            c.fillRect(b.x + b.w * px, pierTop, S() * 0.032, b.y + b.h - pierTop);
            c.strokeRect(b.x + b.w * px, pierTop, S() * 0.032, b.y + b.h - pierTop);
          }
        } else {
          // Green meadow / tobacco field rows
          c.fillStyle = preset === 'ridge' ? '#6D8C46' : '#8EA866';
          c.fillRect(b.x, groundY - b.h * 0.06, b.w, b.y + b.h - groundY + b.h * 0.06);
          c.strokeStyle = ink;
          c.lineWidth = sw * 0.85;
          c.beginPath(); c.moveTo(b.x, groundY - b.h * 0.06); c.lineTo(b.x + b.w, groundY - b.h * 0.06); c.stroke();

          if (preset === 'farm') {
            // Winding dirt lane or subtle field rows
            c.fillStyle = '#B89B74';
            c.beginPath();
            c.moveTo(b.x + b.w * 0.38, b.y + b.h);
            c.quadraticCurveTo(b.x + b.w * 0.46, groundY + b.h * 0.04, b.x + b.w * 0.52, groundY - b.h * 0.06);
            c.lineTo(b.x + b.w * 0.6, groundY - b.h * 0.06);
            c.quadraticCurveTo(b.x + b.w * 0.58, groundY + b.h * 0.06, b.x + b.w * 0.62, b.y + b.h);
            c.closePath();
            c.fill();
            // Farmhouse on right ridge
            const hx = b.x + b.w * 0.72, hy = groundY - b.h * 0.22, hw = S() * 0.22, hh = S() * 0.14;
            c.fillStyle = '#DFD2BC'; c.strokeStyle = ink; c.lineWidth = sw * 0.85;
            c.fillRect(hx, hy, hw, hh); c.strokeRect(hx, hy, hw, hh);
            c.fillStyle = '#A14635';
            c.beginPath();
            c.moveTo(hx - hw * 0.08, hy);
            c.lineTo(hx + hw * 0.5, hy - hh * 0.55);
            c.lineTo(hx + hw * 1.08, hy);
            c.closePath();
            c.fill(); c.stroke();
            c.fillStyle = '#70492E';
            c.fillRect(hx + hw * 0.42, hy + hh * 0.42, hw * 0.18, hh * 0.58);
            c.strokeRect(hx + hw * 0.42, hy + hh * 0.42, hw * 0.18, hh * 0.58);
          }
        }
      } else if (preset === 'winter') {
        // Icy sea + snowy shore
        c.fillStyle = '#8AA0B5';
        c.fillRect(b.x, b.y + b.h * 0.12, b.w, groundY - (b.y + b.h * 0.12));
        c.fillStyle = '#DDE7F0';
        c.strokeStyle = ink; c.lineWidth = sw * 0.85;
        c.beginPath();
        c.moveTo(b.x, b.y + b.h);
        c.lineTo(b.x, groundY - b.h * 0.14);
        c.quadraticCurveTo(b.x + b.w * 0.45, groundY - b.h * 0.22, b.x + b.w, groundY - b.h * 0.06);
        c.lineTo(b.x + b.w, b.y + b.h);
        c.closePath();
        c.fill(); c.stroke();
        // Snowflakes seeded by t
        for (let i = 0; i < 24; i++) {
          const sx = b.x + ((detRand(301 + i, 0) * b.w + t * (16 + (i % 4) * 5)) % b.w);
          const sy = b.y + ((detRand(401 + i, 0) * b.h + t * (28 + (i % 3) * 9)) % b.h);
          c.fillStyle = 'rgba(255,255,255,0.75)';
          c.beginPath(); c.arc(sx, sy, 1.5 + (i % 3) * 0.9, 0, TAU); c.fill();
        }
      } else if (preset === 'cabin' || preset === 'hearth' || preset === 'throne') {
        // Wooden horizontal wall planks
        const plankH = Math.max(24, b.h * 0.11);
        c.strokeStyle = 'rgba(35,28,24,0.28)';
        c.lineWidth = Math.max(1.2, sw * 0.5);
        for (let py = b.y + plankH; py < groundY; py += plankH) {
          c.beginPath(); c.moveTo(b.x, py); c.lineTo(b.x + b.w, py); c.stroke();
        }
        // Floorboards
        c.fillStyle = preset === 'throne' ? '#4C3D31' : '#73573E';
        c.fillRect(b.x, groundY, b.w, b.y + b.h - groundY);
        c.strokeStyle = ink; c.lineWidth = sw;
        c.beginPath(); c.moveTo(b.x, groundY); c.lineTo(b.x + b.w, groundY); c.stroke();

        if (preset === 'cabin') {
          // Colonial wooden window on right side
          const wx = b.x + b.w * 0.64, wy = b.y + b.h * 0.16, ww = S() * 0.24, wh = S() * 0.26;
          c.fillStyle = '#B8D0DC'; c.strokeStyle = ink; c.lineWidth = sw;
          c.fillRect(wx, wy, ww, wh); c.strokeRect(wx, wy, ww, wh);
          c.strokeStyle = '#6A4E36'; c.lineWidth = sw * 1.4;
          c.strokeRect(wx, wy, ww, wh);
          c.beginPath();
          c.moveTo(wx + ww * 0.5, wy); c.lineTo(wx + ww * 0.5, wy + wh);
          c.moveTo(wx, wy + wh * 0.5); c.lineTo(wx + ww, wy + wh * 0.5);
          c.stroke();
        } else if (preset === 'hearth') {
          // Stone fireplace on right side
          const fx = b.x + b.w * 0.62, fw = S() * 0.42, fh = S() * 0.42, fy = groundY - fh;
          c.fillStyle = '#8F877E'; c.strokeStyle = ink; c.lineWidth = sw;
          c.fillRect(fx, fy, fw, fh); c.strokeRect(fx, fy, fw, fh);
          // Mantel shelf
          c.fillStyle = '#6C513A';
          c.fillRect(fx - fw * 0.08, fy - fh * 0.08, fw * 1.16, fh * 0.1);
          c.strokeRect(fx - fw * 0.08, fy - fh * 0.08, fw * 1.16, fh * 0.1);
          // Dark empty firebox
          c.fillStyle = '#3B3632';
          c.beginPath();
          c.roundRect(fx + fw * 0.2, fy + fh * 0.24, fw * 0.6, fh * 0.76, [fw * 0.18, fw * 0.18, 0, 0]);
          c.fill(); c.stroke();
        } else {
          // Royal dais + red carpet + throne pillars
          for (const px of [0.16, 0.84]) {
            c.fillStyle = '#4B443E'; c.strokeStyle = ink; c.lineWidth = sw;
            c.fillRect(b.x + b.w * px - S() * 0.04, b.y, S() * 0.08, groundY - b.y);
            c.strokeRect(b.x + b.w * px - S() * 0.04, b.y, S() * 0.08, groundY - b.y);
          }
          c.fillStyle = '#9D2B2B'; c.strokeStyle = '#E0AF48'; c.lineWidth = sw;
          c.beginPath();
          c.moveTo(b.x + b.w * 0.36, b.y + b.h);
          c.lineTo(b.x + b.w * 0.44, groundY - b.h * 0.08);
          c.lineTo(b.x + b.w * 0.56, groundY - b.h * 0.08);
          c.lineTo(b.x + b.w * 0.64, b.y + b.h);
          c.closePath();
          c.fill(); c.stroke();
          // Golden throne silhouette
          const tx = b.x + b.w * 0.5, tw = S() * 0.22, th = S() * 0.28, ty = groundY - b.h * 0.08 - th;
          c.fillStyle = '#B82B2B'; c.strokeStyle = '#E0AF48'; c.lineWidth = sw * 1.3;
          c.beginPath(); c.roundRect(tx - tw * 0.5, ty, tw, th, [tw * 0.25, tw * 0.25, 0, 0]); c.fill(); c.stroke();
        }
      } else if (preset === 'gates') {
        // Grey brick wall + Georgian university building behind wrought-iron locked gate
        const ux = b.x + b.w * 0.28, uw = b.w * 0.64, uh = b.h * 0.44, uy = groundY - uh - b.h * 0.04;
        c.fillStyle = '#8F8C88'; c.strokeStyle = ink; c.lineWidth = sw * 0.9;
        c.fillRect(ux, uy, uw, uh); c.strokeRect(ux, uy, uw, uh);
        // Pediment gable
        c.fillStyle = '#73706C';
        c.beginPath();
        c.moveTo(ux + uw * 0.3, uy);
        c.lineTo(ux + uw * 0.5, uy - uh * 0.35);
        c.lineTo(ux + uw * 0.7, uy);
        c.closePath(); c.fill(); c.stroke();
        // Arched windows
        c.fillStyle = '#535860';
        for (let row = 0; row < 2; row++) {
          for (let col = 0; col < 5; col++) {
            c.fillRect(ux + uw * (0.1 + col * 0.18), uy + uh * (0.18 + row * 0.35), uw * 0.08, uh * 0.2);
          }
        }
        // Cobblestone yard + closed iron gate
        c.fillStyle = '#7D7B78';
        c.fillRect(b.x, groundY - b.h * 0.06, b.w, b.y + b.h - groundY + b.h * 0.06);
        const gx = b.x + b.w * 0.34, gw = b.w * 0.58, gh = b.h * 0.34, gy = groundY - gh;
        c.fillStyle = '#8E7466'; c.strokeStyle = ink; c.lineWidth = sw;
        c.fillRect(b.x, groundY - b.h * 0.26, b.w * 0.34, b.h * 0.2);
        c.strokeRect(b.x, groundY - b.h * 0.26, b.w * 0.34, b.h * 0.2);
        c.strokeStyle = '#1E1D1C'; c.lineWidth = Math.max(2, sw * 0.85);
        for (let bx = gx; bx <= gx + gw; bx += Math.max(16, gw / 14)) {
          c.beginPath(); c.moveTo(bx, gy); c.lineTo(bx, groundY); c.stroke();
        }
        c.strokeRect(gx, gy + gh * 0.14, gw, gh * 0.72);
      } else if (preset === 'parchment') {
        // Subtle aged desk border + vignette for maps or drafting table
        c.fillStyle = '#785B3C';
        c.fillRect(b.x, b.y, b.w, b.h);
        const m = Math.min(b.w, b.h) * 0.04;
        c.fillStyle = '#EFE2C5';
        c.strokeStyle = ink; c.lineWidth = sw;
        c.beginPath();
        c.roundRect(b.x + m, b.y + m, b.w - m * 2, b.h - m * 2, 10);
        c.fill(); c.stroke();
      } else if (preset === 'standoffroad') {
        // Cartoon clouds drifting across deep perspective battle road
        for (let i = 0; i < 4; i++) {
          const span = b.w + 260;
          const cx = b.x - 130 + ((detRand(21 + i, 0) * span + t * (10 + i * 3)) % span);
          const cy = b.y + b.h * (0.1 + (i % 2) * 0.08 + i * 0.03);
          drawCloud(c, cx, cy, S() * (0.044 + (i % 2) * 0.014), '#FFFFFF', ink, sw * 0.45);
        }
        // Distant silhouettes + fortress spires on horizon
        c.fillStyle = '#9BB892';
        c.beginPath();
        c.moveTo(b.x, horizonY);
        for (let k = 0; k <= 8; k++) {
          const hx = b.x + (k / 8) * b.w;
          const hy = horizonY - Math.sin(k * 1.15) * b.h * 0.032 - b.h * 0.018;
          c.lineTo(hx, hy);
        }
        c.lineTo(b.x + b.w, horizonY);
        c.closePath(); c.fill();
        // Distant castle spire hint on right horizon
        const spX = vpX + b.w * 0.24;
        c.fillStyle = '#C7D3DF';
        c.fillRect(spX, horizonY - b.h * 0.08, b.w * 0.055, b.h * 0.08);
        c.beginPath(); c.moveTo(spX - 2, horizonY - b.h * 0.08); c.lineTo(spX + b.w * 0.0275, horizonY - b.h * 0.13); c.lineTo(spX + b.w * 0.055 + 2, horizonY - b.h * 0.08); c.closePath(); c.fill();

        // Lush green grass flanks
        const grassGrad = c.createLinearGradient(0, horizonY, 0, b.y + b.h);
        grassGrad.addColorStop(0, '#9EC268');
        grassGrad.addColorStop(1, '#799D44');
        c.fillStyle = grassGrad;
        c.fillRect(b.x, horizonY, b.w, b.y + b.h - horizonY);
        c.strokeStyle = mix(ink, '#6C8A3F', 0.45);
        c.lineWidth = sw * 0.7;
        c.beginPath(); c.moveTo(b.x, horizonY); c.lineTo(b.x + b.w, horizonY); c.stroke();

        // 1-point perspective dirt road converging to (vpX, horizonY)
        const roadTopW = Math.max(8, b.w * 0.036);
        const roadBotW = b.w * 0.62;
        const roadGrad = c.createLinearGradient(0, horizonY, 0, b.y + b.h);
        roadGrad.addColorStop(0, '#CDB48E');
        roadGrad.addColorStop(1, '#A57E53');
        c.fillStyle = roadGrad;
        c.beginPath();
        c.moveTo(vpX - roadTopW * 0.5, horizonY);
        c.lineTo(vpX + roadTopW * 0.5, horizonY);
        c.lineTo(vpX + roadBotW * 0.5, b.y + b.h);
        c.lineTo(vpX - roadBotW * 0.5, b.y + b.h);
        c.closePath();
        c.fill();
        c.strokeStyle = mix(ink, '#8A6740', 0.45); c.lineWidth = sw * 0.8; c.stroke();

        // Perspective wagon wheel ruts
        c.strokeStyle = 'rgba(110,76,44,0.36)'; c.lineWidth = Math.max(1.5, sw * 0.9);
        for (const frac of [-0.26, -0.18, 0.18, 0.26]) {
          c.beginPath();
          c.moveTo(vpX + roadTopW * frac, horizonY);
          c.lineTo(vpX + roadBotW * frac, b.y + b.h);
          c.stroke();
        }

        // Receding perspective split boundary blocks (classic stalemate motif)
        if (o.markers !== false) {
          const leftCol = o.leftColor || '#C84B31';
          const rightCol = o.rightColor || '#2C8C99';
          for (let i = 0; i < 6; i++) {
            const d0 = Math.pow((i + 1) / 6.3, 2.05);
            const my = lerp(horizonY + 4, b.y + b.h * 0.88, d0);
            const mx = lerp(vpX, vpX + b.w * 0.05, d0);
            const mw = Math.max(5, S() * 0.1 * d0);
            const mh = mw * 0.78;
            c.fillStyle = 'rgba(25,20,18,0.22)';
            c.beginPath(); c.ellipse(mx, my + mh * 0.45, mw * 0.62, mh * 0.2, 0, 0, TAU); c.fill();
            c.strokeStyle = ink; c.lineWidth = Math.max(1, sw * (0.35 + d0 * 0.55));
            c.fillStyle = leftCol;
            c.fillRect(mx - mw * 0.5, my - mh * 0.5, mw * 0.5, mh);
            c.fillStyle = rightCol;
            c.fillRect(mx, my - mh * 0.5, mw * 0.5, mh);
            c.strokeRect(mx - mw * 0.5, my - mh * 0.5, mw, mh);
          }
        }
      } else if (preset === 'courtyard') {
        // Sunlit castle courtyard with perspective stone tiles
        const sunGrad = c.createRadialGradient(b.x + b.w * 0.14, b.y + b.h * 0.12, 0, b.x + b.w * 0.14, b.y + b.h * 0.12, Math.max(b.w, b.h) * 0.85);
        sunGrad.addColorStop(0, 'rgba(255,244,195,0.48)');
        sunGrad.addColorStop(1, 'rgba(255,244,195,0)');
        c.fillStyle = sunGrad; c.fillRect(b.x, b.y, b.w, b.h);
        // Battlement stone wall
        const wy = horizonY - b.h * 0.14;
        c.fillStyle = '#B8B0A4'; c.strokeStyle = ink; c.lineWidth = sw * 0.9;
        c.fillRect(b.x, wy, b.w, groundY - wy);
        for (let cx = b.x; cx < b.x + b.w; cx += S() * 0.11) {
          c.fillRect(cx, wy - S() * 0.045, S() * 0.065, S() * 0.045);
          c.strokeRect(cx, wy - S() * 0.045, S() * 0.065, S() * 0.045);
        }
        // Perspective stone plaza floor
        c.fillStyle = '#CEC4B4';
        c.fillRect(b.x, groundY, b.w, b.y + b.h - groundY);
        c.strokeStyle = 'rgba(35,28,24,0.28)'; c.lineWidth = Math.max(1.2, sw * 0.65);
        for (let i = -5; i <= 5; i++) {
          c.beginPath(); c.moveTo(vpX + i * b.w * 0.06, groundY); c.lineTo(vpX + i * b.w * 0.24, b.y + b.h); c.stroke();
        }
        for (let r = 1; r <= 4; r++) {
          const ry = lerp(groundY, b.y + b.h, Math.pow(r / 4.2, 1.5));
          c.beginPath(); c.moveTo(b.x, ry); c.lineTo(b.x + b.w, ry); c.stroke();
        }
        c.strokeStyle = ink; c.lineWidth = sw;
        c.beginPath(); c.moveTo(b.x, groundY); c.lineTo(b.x + b.w, groundY); c.stroke();
      } else if (preset === 'wartent') {
        // War tent draped folds & wooden strategy table foreground
        c.strokeStyle = 'rgba(20,8,10,0.42)'; c.lineWidth = Math.max(2, sw * 1.1);
        for (const px of [0.16, 0.34, 0.66, 0.84]) {
          c.beginPath(); c.moveTo(b.x + b.w * 0.5, b.y); c.lineTo(b.x + b.w * px, groundY); c.stroke();
        }
        const tableY = b.y + b.h * 0.72;
        c.fillStyle = '#754C30'; c.strokeStyle = ink; c.lineWidth = sw;
        c.fillRect(b.x, tableY, b.w, b.y + b.h - tableY);
        c.strokeRect(b.x - 4, tableY, b.w + 8, b.y + b.h - tableY + 4);
        // Unrolled battle map strip & warm candle flicker
        c.fillStyle = '#E8D9B5';
        c.beginPath(); c.roundRect(b.x + b.w * 0.26, tableY + b.h * 0.05, b.w * 0.48, b.h * 0.16, 6); c.fill(); c.stroke();
        const flk = 1 + Math.sin(t * 14) * 0.06;
        const cg = c.createRadialGradient(b.x + b.w * 0.5, tableY, 0, b.x + b.w * 0.5, tableY, S() * 0.45 * flk);
        cg.addColorStop(0, 'rgba(255,198,90,0.34)'); cg.addColorStop(1, 'rgba(255,198,90,0)');
        c.fillStyle = cg; c.fillRect(b.x, b.y, b.w, b.h);
      } else if (preset === 'forgenight') {
        // Night forge stone wall & glowing arched furnace + wooden workbench
        const flk = 1 + Math.sin(t * 11) * 0.07;
        const fx = b.x + b.w * 0.72, fy = groundY - b.h * 0.14, fr = S() * 0.16;
        const fg = c.createRadialGradient(fx, fy, 0, fx, fy, fr * 3.2 * flk);
        fg.addColorStop(0, 'rgba(255,175,64,0.52)');
        fg.addColorStop(0.5, 'rgba(255,95,30,0.2)');
        fg.addColorStop(1, 'rgba(255,95,30,0)');
        c.fillStyle = fg; c.fillRect(b.x, b.y, b.w, b.h);
        // Stone hearth dome
        c.fillStyle = '#333C4F'; c.strokeStyle = ink; c.lineWidth = sw;
        c.beginPath(); c.roundRect(fx - fr * 1.15, fy - fr * 1.1, fr * 2.3, fr * 2.2, [fr * 1.1, fr * 1.1, 0, 0]); c.fill(); c.stroke();
        c.fillStyle = '#FF8C2B';
        c.beginPath(); c.roundRect(fx - fr * 0.7, fy - fr * 0.5, fr * 1.4, fr * 1.2, [fr * 0.7, fr * 0.7, 0, 0]); c.fill();
        c.fillStyle = '#FFE484';
        c.beginPath(); c.arc(fx, fy + fr * 0.2, fr * 0.45 * flk, 0, TAU); c.fill();
        // Wooden workbench
        const benchY = Math.max(groundY, b.y + b.h * 0.72);
        c.fillStyle = '#6B462C'; c.strokeStyle = ink; c.lineWidth = sw;
        c.fillRect(b.x, benchY, b.w, b.y + b.h - benchY);
        c.beginPath(); c.moveTo(b.x, benchY); c.lineTo(b.x + b.w, benchY); c.stroke();
      }
    } finally {
      c.restore();
    }
    used();
    return { groundY, horizonY, vanishX: vpX };
  }

  function drawFaceParts(c, r, skin, eyeCol, hairCol, emotion, mouthState, blinkClosed, outline, sw, opts = {}) {
    const isStick = Boolean(opts.isStick);
    // Ears (omitted on clean OverSimplified/RicksClips white round stick heads)
    if (!isStick) {
      c.fillStyle = mix(skin, '#C47D53', 0.15);
      c.strokeStyle = outline; c.lineWidth = sw * 0.85;
      c.beginPath(); c.arc(-r * 0.96, r * 0.04, r * 0.16, 0, TAU); c.fill(); c.stroke();
      c.beginPath(); c.arc(r * 0.96, r * 0.04, r * 0.16, 0, TAU); c.fill(); c.stroke();
    }

    // Head circle with cel shade crescent
    c.fillStyle = skin;
    c.strokeStyle = outline;
    c.lineWidth = sw;
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
    c.save();
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.clip();
    c.fillStyle = isStick ? '#E4ECF5' : mix(skin, '#B86E48', 0.18);
    c.beginPath(); c.arc(r * 0.18, -r * 0.04, r * 1.02, 0, TAU); c.fill();
    c.fillStyle = skin;
    c.beginPath(); c.arc(-r * 0.12, -r * 0.05, r * 0.96, 0, TAU); c.fill();
    c.restore();
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();

    // Eyes
    const ex = r * 0.34, ey = -r * 0.04;
    if (blinkClosed) {
      c.strokeStyle = outline; c.lineWidth = Math.max(2, sw * 0.8);
      for (const sgn of [-1, 1]) {
        c.beginPath();
        c.moveTo(sgn * ex - r * 0.12, ey);
        c.quadraticCurveTo(sgn * ex, ey + r * 0.08, sgn * ex + r * 0.12, ey);
        c.stroke();
      }
    } else if (emotion === 'happy') {
      c.strokeStyle = outline; c.lineWidth = Math.max(2, sw * 0.85);
      for (const sgn of [-1, 1]) {
        c.beginPath();
        c.arc(sgn * ex, ey + r * 0.04, r * 0.13, Math.PI * 1.1, Math.PI * 1.9);
        c.stroke();
      }
    } else if (emotion === 'nervous') {
      for (const sgn of [-1, 1]) {
        c.fillStyle = '#FFFFFF'; c.strokeStyle = outline; c.lineWidth = Math.max(1.5, sw * 0.65);
        c.beginPath(); c.ellipse(sgn * ex, ey, r * 0.14, r * 0.17, 0, 0, TAU); c.fill(); c.stroke();
        c.fillStyle = eyeCol;
        c.beginPath(); c.arc(sgn * ex + r * 0.02, ey, r * 0.06, 0, TAU); c.fill();
      }
    } else {
      const er = emotion === 'surprised' ? r * 0.115 : r * 0.095;
      c.fillStyle = eyeCol;
      c.beginPath(); c.ellipse(-ex, ey, er * 0.88, er * 1.25, 0, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(ex, ey, er * 0.88, er * 1.25, 0, 0, TAU); c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath(); c.arc(-ex + er * 0.28, ey - er * 0.38, er * 0.34, 0, TAU); c.fill();
      c.beginPath(); c.arc(ex + er * 0.28, ey - er * 0.38, er * 0.34, 0, TAU); c.fill();
    }

    // Expressive eyebrows
    c.strokeStyle = isStick ? outline : mix(hairCol, outline, 0.35);
    c.lineWidth = Math.max(2, sw * 0.82);
    const by = ey - r * 0.24;
    for (const sgn of [-1, 1]) {
      let dyIn = 0, dyOut = 0;
      if (emotion === 'determined' || emotion === 'angry' || emotion === 'serious') {
        dyIn = r * 0.09; dyOut = -r * 0.06;
      } else if (emotion === 'sad' || emotion === 'nervous') {
        dyIn = -r * 0.1; dyOut = r * 0.07;
      } else if (emotion === 'surprised') {
        dyIn = -r * 0.11; dyOut = -r * 0.08;
      } else if (emotion === 'proud' || emotion === 'happy') {
        dyIn = -r * 0.05; dyOut = -r * 0.05;
      }
      const xIn = sgn * (ex - r * 0.12), xOut = sgn * (ex + r * 0.14);
      c.beginPath(); c.moveTo(xIn, by + dyIn); c.lineTo(xOut, by + dyOut); c.stroke();
    }

    // Mouth (neutral / emotion / VO lipSync)
    const my = r * 0.42;
    c.strokeStyle = outline;
    c.lineWidth = Math.max(2, sw * 0.82);
    if (mouthState === 'wide') {
      c.fillStyle = '#8F2929';
      c.beginPath(); c.ellipse(0, my, r * 0.22, r * 0.16, 0, 0, TAU); c.fill(); c.stroke();
    } else if (mouthState === 'talk') {
      c.fillStyle = '#8F2929';
      c.beginPath(); c.ellipse(0, my, r * 0.16, r * 0.1, 0, 0, TAU); c.fill(); c.stroke();
    } else if (emotion === 'happy' || emotion === 'proud') {
      c.beginPath(); c.arc(0, my - r * 0.08, r * 0.24, Math.PI * 0.18, Math.PI * 0.82); c.stroke();
    } else if (emotion === 'nervous') {
      c.beginPath();
      c.moveTo(-r * 0.22, my + r * 0.04);
      c.quadraticCurveTo(-r * 0.08, my - r * 0.06, 0, my + r * 0.04);
      c.quadraticCurveTo(r * 0.08, my + r * 0.12, r * 0.22, my + r * 0.02);
      c.stroke();
    } else if (emotion === 'sad' || emotion === 'angry' || emotion === 'determined' || emotion === 'serious') {
      c.beginPath(); c.arc(0, my + r * 0.18, r * 0.22, Math.PI * 1.18, Math.PI * 1.82); c.stroke();
    } else if (emotion === 'surprised') {
      c.fillStyle = '#8F2929';
      c.beginPath(); c.ellipse(0, my + r * 0.02, r * 0.1, r * 0.13, 0, 0, TAU); c.fill(); c.stroke();
    } else {
      c.beginPath(); c.moveTo(-r * 0.18, my); c.quadraticCurveTo(0, my + r * 0.05, r * 0.18, my); c.stroke();
    }

    // Animated cartoon sweat droplets (deterministic by t)
    if (opts.sweat) {
      const tCur = Number(opts.t || 0);
      for (const [bx, by0, sc, ph] of [[0.78, -0.34, 1, 0], [0.96, -0.05, 0.72, 1.3]]) {
        const dropDy = ((tCur * 0.9 + ph) % 1) * r * 0.18;
        const dr = r * 0.13 * sc;
        const dx = r * bx, dy = r * by0 + dropDy;
        c.fillStyle = '#7CE0FF'; c.strokeStyle = outline; c.lineWidth = Math.max(1.2, sw * 0.55);
        c.beginPath();
        c.moveTo(dx, dy - dr * 1.4);
        c.bezierCurveTo(dx + dr * 1.1, dy, dx + dr * 0.85, dy + dr * 1.1, dx, dy + dr * 1.1);
        c.bezierCurveTo(dx - dr * 0.85, dy + dr * 1.1, dx - dr * 1.1, dy, dx, dy - dr * 1.4);
        c.closePath(); c.fill(); c.stroke();
      }
    }
  }

  function drawHairStyle(c, r, style, hairCol, outline, sw, isBack) {
    c.save();
    c.fillStyle = hairCol;
    c.strokeStyle = outline;
    c.lineWidth = sw * 0.92;
    if (style === 'wig') {
      // Colonial powdered curly wig (side rolls + top crest)
      c.beginPath();
      c.arc(0, -r * 0.34, r * 0.78, Math.PI * 0.95, Math.PI * 2.05);
      c.arc(r * 0.92, -r * 0.06, r * 0.34, -Math.PI * 0.5, Math.PI * 0.5);
      c.arc(-r * 0.92, -r * 0.06, r * 0.34, Math.PI * 0.5, Math.PI * 1.5);
      c.closePath();
      c.fill(); c.stroke();
      if (isBack) {
        c.beginPath(); c.arc(0, r * 0.12, r * 0.96, 0, TAU); c.fill(); c.stroke();
        // Powdered ponytail ribbon at nape
        c.fillStyle = mix(hairCol, '#D8CFC2', 0.25);
        c.beginPath(); c.ellipse(0, r * 1.08, r * 0.22, r * 0.34, 0, 0, TAU); c.fill(); c.stroke();
        c.fillStyle = '#231C18';
        c.fillRect(-r * 0.12, r * 0.8, r * 0.24, r * 0.09);
      }
    } else if (style === 'bonnet') {
      // Scalloped colonial cap/bonnet
      c.fillStyle = '#F7F4ED';
      c.beginPath();
      c.arc(0, -r * 0.14, r * 1.12, Math.PI * 0.88, Math.PI * 2.12);
      c.lineTo(r * 1.02, r * 0.18);
      c.arc(0, -r * 0.1, r * 0.82, Math.PI * 2.0, Math.PI * 1.0, true);
      c.closePath();
      c.fill(); c.stroke();
      if (isBack) {
        c.beginPath(); c.arc(0, -r * 0.06, r * 1.08, 0, TAU); c.fill(); c.stroke();
      }
    } else if (style === 'tricorn') {
      c.fillStyle = '#2A2B30';
      c.beginPath();
      c.moveTo(-r * 1.32, -r * 0.42);
      c.quadraticCurveTo(0, -r * 1.48, r * 1.32, -r * 0.42);
      c.quadraticCurveTo(0, -r * 0.72, -r * 1.32, -r * 0.42);
      c.closePath(); c.fill(); c.stroke();
      c.strokeStyle = '#D99B26'; c.lineWidth = sw * 0.75;
      c.beginPath(); c.moveTo(-r * 1.08, -r * 0.5); c.quadraticCurveTo(0, -r * 1.18, r * 1.08, -r * 0.5); c.stroke();
    } else if (style === 'crownGold' || style === 'crownSilver') {
      const gold = style === 'crownGold';
      c.fillStyle = gold ? '#F4C430' : '#CFD8E3';
      c.strokeStyle = outline; c.lineWidth = sw * 0.92;
      c.beginPath();
      c.moveTo(-r * 0.72, -r * 0.78);
      c.lineTo(-r * 0.84, -r * 1.48);
      c.lineTo(-r * 0.36, -r * 1.1);
      c.lineTo(0, -r * 1.58);
      c.lineTo(r * 0.36, -r * 1.1);
      c.lineTo(r * 0.84, -r * 1.48);
      c.lineTo(r * 0.72, -r * 0.78);
      c.closePath(); c.fill(); c.stroke();
      c.fillStyle = gold ? '#D12E2E' : '#2589BD';
      c.beginPath(); c.arc(0, -r * 0.98, r * 0.09, 0, TAU); c.fill();
    } else if (style === 'helmet') {
      c.fillStyle = '#94A3B8'; c.strokeStyle = outline; c.lineWidth = sw * 0.95;
      c.beginPath(); c.arc(0, -r * 0.1, r * 1.05, Math.PI, TAU); c.lineTo(r * 1.05, -r * 0.02); c.lineTo(-r * 1.05, -r * 0.02); c.closePath();
      c.fill(); c.stroke();
      c.fillStyle = '#CBD5E1'; c.fillRect(-r * 0.14, -r * 1.18, r * 0.28, r * 0.45);
      c.strokeRect(-r * 0.14, -r * 1.18, r * 0.28, r * 0.45);
    } else if (style === 'hood') {
      c.fillStyle = hairCol || '#334155'; c.strokeStyle = outline; c.lineWidth = sw;
      c.beginPath();
      c.arc(0, -r * 0.04, r * 1.16, Math.PI * 0.82, Math.PI * 2.18);
      c.lineTo(r * 1.02, r * 0.75);
      c.quadraticCurveTo(0, r * 0.42, -r * 1.02, r * 0.75);
      c.closePath(); c.fill(); c.stroke();
      if (!isBack) {
        c.strokeStyle = outline; c.lineWidth = sw * 0.75;
        c.beginPath(); c.arc(0, 0, r * 0.96, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
      }
    } else if (style !== 'bald') {
      if (isBack) {
        c.beginPath(); c.arc(0, 0, r * 1.02, 0, TAU); c.fill(); c.stroke();
        if (style === 'ponytail') {
          c.beginPath(); c.ellipse(0, r * 1.04, r * 0.2, r * 0.34, 0, 0, TAU); c.fill(); c.stroke();
          c.fillStyle = '#E0AF48'; c.fillRect(-r * 0.11, r * 0.8, r * 0.22, r * 0.08);
        }
      } else {
        // Classic swooped comic forelock
        c.beginPath();
        c.moveTo(-r * 0.98, -r * 0.16);
        c.bezierCurveTo(-r * 1.05, -r * 1.08, r * 0.2, -r * 1.32, r * 0.98, -r * 0.72);
        c.bezierCurveTo(r * 1.08, -r * 0.46, r * 0.94, -r * 0.18, r * 0.94, -r * 0.18);
        c.quadraticCurveTo(r * 0.18, -r * 0.62, -r * 0.98, -r * 0.16);
        c.closePath(); c.fill(); c.stroke();
      }
    }
    c.restore();
  }

  function storyActor(o = {}) {
    const p = clamp(o.progress ?? o.p ?? 1);
    if (p <= 0) return;
    const c = R.ctx;
    const P = pal(o);
    const t = Number(o.t ?? 0);
    const absT = Number.isFinite(o.absT) ? o.absT : (R.now ?? t);
    const view = String(o.view || 'full'); // 'full' | 'closeup' | 'back' | 'overShoulder'
    const outfit = o.outfit || 'coat';
    const isStick = o.style === 'stick' || ['king', 'soldier', 'blacksmith', 'cloak'].includes(outfit);
    const skin = o.skin || (isStick ? '#FFFFFF' : '#F2C69D');
    const hairStyle = o.hair || (outfit === 'king' ? 'crownGold' : outfit === 'soldier' ? 'helmet' : outfit === 'cloak' ? 'hood' : 'short');
    const hairCol = o.hairColor || (hairStyle === 'wig' ? '#EFECE6' : outfit === 'cloak' ? '#2E3440' : '#964B2C');
    const coatCol = o.coatColor || (outfit === 'king' ? '#B92B2B' : outfit === 'soldier' ? '#2C6E7F' : outfit === 'blacksmith' ? '#5E4230' : outfit === 'cloak' ? '#2E3440' : outfit === 'dress' ? '#703D2E' : outfit === 'ragged' ? '#8C7A65' : '#4E5D38');
    const vestCol = o.vestColor || '#DDD0B8';
    const outline = o.stroke || P.outline || '#231C18';
    const emotion = String(o.emotion || 'neutral').toLowerCase();
    const sweat = Boolean(o.sweat || emotion === 'nervous');
    const pose = String(o.pose || 'idle').toLowerCase();
    const prop = String(o.prop || 'none').toLowerCase();
    const sw = strokeWidth(o.strokeScale ?? 1);
    const flip = o.flip ? -1 : 1;

    const blinkSeed = hashStr('blink:' + (o.id || hairStyle || 'a'));
    const blinkCycle = (absT + (blinkSeed % 17) * 0.37) % 3.6;
    const blinkClosed = o.blink !== false && blinkCycle > 3.46;
    const mouthState = o.lipSync !== false ? computeSpeechActive(o, absT) : false;
    const breath = o.breath !== false ? Math.sin(t * 2.4) * 0.018 : 0;
    const popScale = lerp(0.86, 1, easeBack(p));

    c.save();
    try {
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.globalAlpha *= clamp(p / 0.2);

      if (view === 'closeup') {
        const cx = o.x ?? R.W * 0.5;
        const cy = o.y ?? R.H * 0.54;
        const size = normActorSize(o.size, S() * 0.62);
        const r = size * 0.44;
        c.translate(cx, cy + (1 - easeOut(p)) * S() * 0.08);
        c.scale(flip * popScale * (1 - breath * 0.4), popScale * (1 + breath));
        // Shoulders & white collar
        c.fillStyle = coatCol; c.strokeStyle = outline; c.lineWidth = sw * 1.15;
        c.beginPath(); c.ellipse(0, r * 1.38, r * 0.92, r * 0.58, 0, Math.PI, TAU); c.fill(); c.stroke();
        c.fillStyle = outfit === 'king' ? '#F4C430' : '#FFFFFF';
        c.beginPath(); c.moveTo(-r * 0.34, r * 0.88); c.lineTo(0, r * 1.15); c.lineTo(r * 0.34, r * 0.88); c.closePath(); c.fill(); c.stroke();
        drawFaceParts(c, r, skin, '#1E1B18', hairCol, emotion, mouthState, blinkClosed, outline, sw * 1.15, { isStick, sweat, t });
        drawHairStyle(c, r, hairStyle, hairCol, outline, sw * 1.15, false);
        used();
        return;
      }

      if (view === 'overShoulder') {
        const onRight = o.side === 'right';
        const cx = o.x ?? (onRight ? R.W * 0.84 : R.W * 0.16);
        const cy = o.y ?? R.H * 0.72;
        const size = normActorSize(o.size, S() * 0.68);
        const r = size * 0.42;
        c.translate(cx, cy);
        c.scale((onRight ? -1 : 1) * popScale, popScale * (1 + breath));
        // Foreground torso silhouette + shoulder lapel
        c.fillStyle = coatCol; c.strokeStyle = outline; c.lineWidth = sw * 1.2;
        c.beginPath(); c.ellipse(-r * 0.15, r * 1.35, r * 1.15, r * 0.92, 0, Math.PI, TAU); c.fill(); c.stroke();
        c.fillStyle = '#F7F4ED';
        c.beginPath(); c.arc(r * 0.06, r * 0.78, r * 0.32, 0, Math.PI); c.fill(); c.stroke();
        // Side cheek/ear hint turned toward speaker + back of head + nape ponytail knot
        c.fillStyle = skin;
        c.beginPath(); c.arc(r * 0.88, r * 0.12, r * 0.2, 0, TAU); c.fill(); c.stroke();
        c.fillStyle = hairCol;
        c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
        c.fillStyle = mix(hairCol, outline, 0.18);
        c.beginPath(); c.arc(-r * 0.22, r * 0.18, r * 0.72, Math.PI * 0.5, Math.PI * 1.5); c.fill();
        c.strokeStyle = outline;
        c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
        drawHairStyle(c, r, hairStyle === 'short' ? 'ponytail' : hairStyle, hairCol, outline, sw * 1.2, true);
        used();
        return;
      }

      // 'full' or 'back' standing rig anchored at foot ground (cx, y)
      const cx = o.x ?? R.W * 0.5;
      const footY = o.y ?? R.H * 0.82;
      const h = normActorSize(o.h ?? o.size, S() * 0.44);
      const headR = h * 0.21;
      const torsoH = h * 0.34;
      const legH = h * 0.24;
      const shiverDx = pose === 'shiver' ? Math.sin(t * 28) * S() * 0.004 : 0;

      c.translate(cx + shiverDx, footY);
      c.scale(flip * popScale * (1 - breath * 0.5), popScale * (1 + breath));

      // Contact or angled directional cast shadow
      c.fillStyle = 'rgba(20,16,14,0.22)';
      if (o.longShadow) {
        c.beginPath(); c.ellipse(headR * 0.85, headR * 0.05, headR * 2.1, headR * 0.28, 0.08, 0, TAU); c.fill();
      } else {
        c.beginPath(); c.ellipse(0, 2, headR * 1.1, headR * 0.22, 0, 0, TAU); c.fill();
      }

      // Stick legs
      const stride = pose === 'walk' ? Math.sin(t * 7) * headR * 0.28 : 0;
      c.strokeStyle = outline; c.lineWidth = Math.max(2.5, sw * 1.05);
      c.beginPath();
      c.moveTo(-headR * 0.28, -legH); c.lineTo(-headR * 0.32 - stride, 0);
      c.moveTo(headR * 0.28, -legH); c.lineTo(headR * 0.32 + stride, 0);
      c.stroke();
      // Simple boots
      c.fillStyle = '#332820';
      for (const bx of [-headR * 0.34 - stride, headR * 0.34 + stride]) {
        c.beginPath(); c.ellipse(bx, 0, headR * 0.14, headR * 0.07, 0, 0, TAU); c.fill();
      }

      const torsoTop = -legH - torsoH;
      const headCy = torsoTop - headR * 0.94;
      const isBack = view === 'back';

      // Torso / Outfit
      c.fillStyle = coatCol; c.strokeStyle = outline; c.lineWidth = sw;
      if (outfit === 'dress') {
        c.beginPath();
        c.moveTo(-headR * 0.48, torsoTop);
        c.lineTo(headR * 0.48, torsoTop);
        c.lineTo(headR * 0.78, -legH + headR * 0.12);
        c.lineTo(-headR * 0.78, -legH + headR * 0.12);
        c.closePath(); c.fill(); c.stroke();
        if (!isBack) {
          c.fillStyle = '#F7F4ED';
          c.beginPath(); c.moveTo(-headR * 0.54, torsoTop + torsoH * 0.05); c.lineTo(0, torsoTop + torsoH * 0.32); c.lineTo(headR * 0.54, torsoTop + torsoH * 0.05); c.lineTo(0, torsoTop - headR * 0.08); c.closePath(); c.fill(); c.stroke();
        }
      } else if (outfit === 'king' || outfit === 'cloak') {
        // Flowing royal tunic/cape silhouette
        c.beginPath();
        c.moveTo(-headR * 0.52, torsoTop);
        c.lineTo(headR * 0.52, torsoTop);
        c.lineTo(headR * 0.84, -legH * 0.35);
        c.lineTo(-headR * 0.84, -legH * 0.35);
        c.closePath(); c.fill(); c.stroke();
        if (!isBack && outfit === 'king') {
          c.fillStyle = o.trimColor || '#E5B842';
          c.beginPath(); c.moveTo(-headR * 0.16, torsoTop); c.lineTo(headR * 0.16, torsoTop); c.lineTo(headR * 0.22, -legH * 0.35); c.lineTo(-headR * 0.22, -legH * 0.35); c.closePath(); c.fill(); c.stroke();
          c.beginPath(); c.arc(0, torsoTop + torsoH * 0.12, headR * 0.12, 0, TAU); c.fill(); c.stroke();
        }
      } else if (outfit === 'blacksmith') {
        c.fillStyle = '#D6CEBE';
        c.beginPath(); c.roundRect(-headR * 0.58, torsoTop, headR * 1.16, torsoH * 1.02, headR * 0.28); c.fill(); c.stroke();
        c.fillStyle = coatCol;
        c.beginPath(); c.roundRect(-headR * 0.44, torsoTop + torsoH * 0.14, headR * 0.88, torsoH * 0.96, 6); c.fill(); c.stroke();
      } else if (outfit === 'soldier') {
        c.fillStyle = '#94A3B8';
        c.beginPath(); c.roundRect(-headR * 0.58, torsoTop, headR * 1.16, torsoH, headR * 0.3); c.fill(); c.stroke();
        c.fillStyle = coatCol;
        c.fillRect(-headR * 0.5, torsoTop + torsoH * 0.44, headR, torsoH * 0.54);
        c.strokeRect(-headR * 0.5, torsoTop + torsoH * 0.44, headR, torsoH * 0.54);
      } else {
        c.beginPath();
        c.roundRect(-headR * 0.62, torsoTop, headR * 1.24, torsoH * 1.04, [headR * 0.42, headR * 0.42, headR * 0.16, headR * 0.16]);
        c.fill(); c.stroke();
        if (outfit === 'coat' || outfit === 'vest' || outfit === 'scholar') {
          if (!isBack) {
            c.fillStyle = vestCol;
            c.beginPath();
            c.moveTo(-headR * 0.25, torsoTop + torsoH * 0.08);
            c.lineTo(headR * 0.25, torsoTop + torsoH * 0.08);
            c.lineTo(headR * 0.3, -legH);
            c.lineTo(-headR * 0.3, -legH);
            c.closePath(); c.fill(); c.stroke();
            c.fillStyle = '#FFFFFF';
            c.beginPath(); c.moveTo(-headR * 0.18, torsoTop); c.lineTo(0, torsoTop + torsoH * 0.22); c.lineTo(headR * 0.18, torsoTop); c.closePath(); c.fill(); c.stroke();
            if (outfit === 'coat' && P.accent2) {
              c.fillStyle = P.accent2;
              c.fillRect(-headR * 0.68, torsoTop - 2, headR * 0.3, headR * 0.14);
              c.fillRect(headR * 0.38, torsoTop - 2, headR * 0.3, headR * 0.14);
            }
          }
        }
      }

      // Stick / sleeve arms
      c.strokeStyle = outline; c.lineWidth = Math.max(2.2, sw);
      const syShoulder = torsoTop + torsoH * 0.16;
      const waveAng = pose === 'point' || pose === 'wave' ? -0.65 + Math.sin(t * 5) * 0.12 : 0;
      if (pose === 'crossed') {
        c.beginPath();
        c.moveTo(-headR * 0.56, syShoulder); c.lineTo(headR * 0.15, syShoulder + torsoH * 0.36);
        c.moveTo(headR * 0.56, syShoulder); c.lineTo(-headR * 0.15, syShoulder + torsoH * 0.36);
        c.stroke();
      } else if (pose === 'handsBehind') {
        c.beginPath();
        c.moveTo(-headR * 0.58, syShoulder); c.lineTo(-headR * 0.4, syShoulder + torsoH * 0.5); c.lineTo(0, syShoulder + torsoH * 0.52);
        c.moveTo(headR * 0.58, syShoulder); c.lineTo(headR * 0.4, syShoulder + torsoH * 0.5); c.lineTo(0, syShoulder + torsoH * 0.52);
        c.stroke();
      } else {
        c.beginPath();
        c.moveTo(-headR * 0.58, syShoulder);
        c.lineTo(-headR * 0.88, syShoulder + torsoH * (pose === 'shiver' ? 0.24 : 0.48));
        c.moveTo(headR * 0.58, syShoulder);
        if (pose === 'point' || pose === 'wave') {
          c.lineTo(headR * 1.15, syShoulder - torsoH * (0.28 + Math.sin(waveAng) * 0.12));
        } else {
          c.lineTo(headR * 0.88, syShoulder + torsoH * 0.48);
        }
        c.stroke();
      }

      // Optional hand prop
      if (prop === 'quill') {
        c.fillStyle = '#F7F4ED'; c.strokeStyle = outline; c.lineWidth = sw * 0.65;
        c.beginPath(); c.moveTo(headR * 0.9, syShoulder + torsoH * 0.36); c.quadraticCurveTo(headR * 1.35, syShoulder - torsoH * 0.1, headR * 1.1, syShoulder - torsoH * 0.35); c.lineTo(headR * 0.85, syShoulder + torsoH * 0.25); c.closePath(); c.fill(); c.stroke();
      } else if (prop === 'axe') {
        c.strokeStyle = '#6E4C2F'; c.lineWidth = sw * 0.9;
        c.beginPath(); c.moveTo(-headR * 0.9, syShoulder + torsoH * 0.42); c.lineTo(-headR * 1.1, syShoulder + torsoH * 0.85); c.stroke();
        c.fillStyle = '#8F969E'; c.strokeStyle = outline; c.lineWidth = sw * 0.65;
        c.fillRect(-headR * 1.24, syShoulder + torsoH * 0.72, headR * 0.28, headR * 0.2);
        c.strokeRect(-headR * 1.24, syShoulder + torsoH * 0.72, headR * 0.28, headR * 0.2);
      } else if (prop === 'scroll') {
        c.fillStyle = '#EFE2C5'; c.strokeStyle = outline; c.lineWidth = sw * 0.7;
        c.fillRect(-headR * 0.35, syShoulder + torsoH * 0.28, headR * 0.7, headR * 0.26);
        c.strokeRect(-headR * 0.35, syShoulder + torsoH * 0.28, headR * 0.7, headR * 0.26);
        c.fillStyle = '#C83E37';
        c.beginPath(); c.arc(0, syShoulder + torsoH * 0.41, headR * 0.08, 0, TAU); c.fill();
      } else if (prop === 'spear') {
        const syH = syShoulder + torsoH * 0.26;
        c.strokeStyle = '#6B4226'; c.lineWidth = Math.max(2.5, sw * 1.15);
        c.beginPath(); c.moveTo(-headR * 1.6, syH + headR * 0.16); c.lineTo(headR * 1.95, syH - headR * 0.22); c.stroke();
        c.fillStyle = '#E2E8F0'; c.strokeStyle = outline; c.lineWidth = sw * 0.75;
        c.beginPath();
        c.moveTo(headR * 1.88, syH - headR * 0.21);
        c.lineTo(headR * 2.15, syH - headR * 0.39);
        c.lineTo(headR * 2.75, syH - headR * 0.3);
        c.lineTo(headR * 2.15, syH - headR * 0.08);
        c.closePath(); c.fill(); c.stroke();
      } else if (prop === 'shield') {
        const shX = headR * 0.85, shY = syShoulder + torsoH * 0.28, shR = headR * 0.88;
        c.fillStyle = '#E5B842'; c.strokeStyle = outline; c.lineWidth = sw * 0.85;
        c.beginPath(); c.arc(shX, shY, shR, 0, TAU); c.fill(); c.stroke();
        c.fillStyle = o.shieldColor || coatCol || '#2C8C99';
        c.beginPath(); c.arc(shX, shY, shR * 0.8, 0, TAU); c.fill(); c.stroke();
        c.fillStyle = '#F8FAFC';
        c.beginPath(); c.arc(shX, shY, shR * 0.28, 0, TAU); c.fill(); c.stroke();
      } else if (prop === 'sword') {
        const swY = syShoulder + torsoH * 0.22;
        c.fillStyle = '#E2E8F0'; c.strokeStyle = outline; c.lineWidth = sw * 0.75;
        c.beginPath(); c.moveTo(headR * 0.85, swY); c.lineTo(headR * 2.1, swY - headR * 0.9); c.lineTo(headR * 2.24, swY - headR * 1.15); c.lineTo(headR * 1.96, swY - headR * 0.98); c.closePath(); c.fill(); c.stroke();
        c.fillStyle = '#D99B26'; c.fillRect(headR * 0.7, swY - headR * 0.14, headR * 0.36, headR * 0.16);
      } else if (prop === 'hammer') {
        const hy = syShoulder + torsoH * 0.28;
        c.strokeStyle = '#6E4C2F'; c.lineWidth = sw * 1.1;
        c.beginPath(); c.moveTo(headR * 0.82, hy + headR * 0.2); c.lineTo(headR * 1.25, hy - headR * 0.6); c.stroke();
        c.fillStyle = '#475569'; c.strokeStyle = outline; c.lineWidth = sw * 0.75;
        c.save(); c.translate(headR * 1.25, hy - headR * 0.6); c.rotate(0.45);
        c.fillRect(-headR * 0.32, -headR * 0.18, headR * 0.64, headR * 0.36);
        c.strokeRect(-headR * 0.32, -headR * 0.18, headR * 0.64, headR * 0.36);
        c.restore();
      } else if (prop === 'blueprint') {
        c.fillStyle = '#2563EB'; c.strokeStyle = outline; c.lineWidth = sw * 0.75;
        c.fillRect(-headR * 0.55, syShoulder + torsoH * 0.22, headR * 1.1, headR * 0.64);
        c.strokeRect(-headR * 0.55, syShoulder + torsoH * 0.22, headR * 1.1, headR * 0.64);
        c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = Math.max(1, sw * 0.45);
        c.beginPath(); c.moveTo(-headR * 0.35, syShoulder + torsoH * 0.42); c.lineTo(headR * 0.35, syShoulder + torsoH * 0.42); c.stroke();
      }

      // Head
      c.save();
      c.translate(0, headCy);
      if (isBack) {
        c.fillStyle = hairCol; c.strokeStyle = outline; c.lineWidth = sw;
        c.beginPath(); c.arc(0, 0, headR, 0, TAU); c.fill(); c.stroke();
        drawHairStyle(c, headR, hairStyle, hairCol, outline, sw, true);
      } else {
        drawFaceParts(c, headR, skin, '#1E1B18', hairCol, emotion, mouthState, blinkClosed, outline, sw, { isStick, sweat, t });
        drawHairStyle(c, headR, hairStyle, hairCol, outline, sw, false);
      }
      c.restore();
    } finally {
      c.restore();
    }
    used();
  }

  function chapterCard(o = {}) {
    const P = pal(o);
    const c = R.ctx;
    const p = clamp(o.progress ?? 1);
    const bg = o.bg ?? '#0D0D0D';
    const ink = o.ink ?? '#F4F4F1';
    const gold = o.gold ?? o.accent2 ?? CHRONICLE_DEFAULTS.accent2;
    R.bg(bg);
    if (p <= 0) { used(); return; }

    const sz = safeZone();
    const fade = clamp(p / 0.28);
    const lineP = easeOut(clamp((p - 0.14) / 0.6));
    const cx = R.W * 0.5;
    const cy = R.H * 0.48;
    const titleSz = Math.min(o.size ?? S() * 0.068, sz.h * 0.26);
    const title = String(o.title || (R.__P?.language === 'en' ? 'Chapter 1' : 'Chương 1'));
    const fittedTitle = R.fit(title, titleSz, sz.w * 0.88, 700);
    const kickerSz = Math.max(12, fittedTitle * 0.34);

    if (o.kicker) {
      const kText = String(o.kicker).toUpperCase();
      const kFit = R.fit(kText, kickerSz, sz.w * 0.72, 600);
      R.type(kText, cx, cy - fittedTitle * 1.15, { size: kFit, color: mix(ink, bg, 0.28), alpha: fade, weight: 600, track: 0.14 });
    }
    R.txt(title, cx, cy, fittedTitle, ink, fade, 700, 'center');

    // Center-expanding gold rule
    const barW = Math.min(sz.w * 0.46, Math.max(measure(title, fittedTitle, 700) * 0.56, S() * 0.18)) * lineP;
    if (barW > 1) {
      c.save();
      c.globalAlpha = fade;
      c.fillStyle = gold;
      c.beginPath();
      c.roundRect(cx - barW * 0.5, cy + fittedTitle * 0.78, barW, Math.max(3, S() * 0.0055), 2);
      c.fill();
      c.restore();
    }

    if (o.subtitle) {
      const subSz = R.fit(String(o.subtitle), Math.max(13, fittedTitle * 0.42), sz.w * 0.84, 500);
      R.txt(String(o.subtitle), cx, cy + fittedTitle * 1.58, subSz, mix(ink, bg, 0.35), fade * lineP, 500, 'center');
    }
    used();
  }

  function placeDateTitle(o = {}) {
    const P = pal(o);
    const p = clamp(o.progress ?? 1);
    if (p <= 0) return { x: 0, y: 0, w: 0, h: 0 };
    const sz = safeZone();
    const place = String(o.place ?? o.prefix ?? '').trim();
    const year = String(o.year ?? o.accent ?? '').trim();
    const fullStr = [place, year].filter(Boolean).join(' ');
    if (!fullStr) return { x: 0, y: 0, w: 0, h: 0 };

    const rawSize = o.size ?? S() * 0.056;
    const size = R.fit(fullStr, rawSize, o.maxW ?? sz.w * 0.84, 700);
    const y = clamp(o.y ?? Math.max(sz.top + size * 0.7, R.H * 0.15), sz.top + size * 0.55, sz.bottom - size * 0.55);
    const cx = o.x ?? R.W * 0.5;

    const placeW = place ? measure(place, size, 700) : 0;
    const yearW = year ? measure(year, size, 700) : 0;
    const gap = place && year ? Math.max(measure(' ', size, 700) * 1.4, size * 0.45, 16) : 0;
    const totalW = placeW + gap + yearW;
    const startX = clamp(cx - totalW * 0.5, sz.left, Math.max(sz.left, sz.right - totalW));

    const totalChars = place.length + year.length;
    const shownChars = Math.max(1, Math.round(totalChars * easeOut(clamp(p / 0.82))));
    const shownPlace = place.slice(0, Math.min(place.length, shownChars));
    const shownYear = shownChars > place.length ? year.slice(0, shownChars - place.length) : '';

    if (o.backdrop) {
      const c = R.ctx;
      c.save();
      c.fillStyle = 'rgba(255,255,255,0.72)';
      c.beginPath();
      c.roundRect(startX - size * 0.4, y - size * 0.72, totalW + size * 0.8, size * 1.44, size * 0.35);
      c.fill();
      c.restore();
    }

    const alpha = clamp(p / 0.15);
    if (shownPlace) {
      R.txt(shownPlace, startX, y, size, o.placeColor ?? '#2E2621', alpha, 700, 'left');
    }
    if (shownYear) {
      R.txt(shownYear, startX + (place ? placeW + gap : 0), y, size, o.yearColor ?? P.accent ?? '#C84B31', alpha, 700, 'left');
    }
    used();
    return { x: startX, y: y - size * 0.65, w: totalW, h: size * 1.3 };
  }

  function storyPill(o = {}) {
    const p = clamp(o.progress ?? o.p ?? 1);
    if (p <= 0) return { x: 0, y: 0, w: 0, h: 0 };
    const P = pal(o);
    const c = R.ctx;
    const sz = safeZone();
    const label = String(o.text ?? '').trim();
    if (!label) return { x: 0, y: 0, w: 0, h: 0 };

    const weight = o.weight ?? 600;
    const rawSize = o.size ?? S() * 0.025;
    const maxPillW = Math.min(o.maxW ?? sz.w * 0.66, sz.w);
    const padX = Math.max(12, rawSize * 0.82);
    const fontSize = R.fit(label, rawSize, maxPillW - padX * 2, weight);
    const textW = measure(label, fontSize, weight);
    const pw = Math.min(maxPillW, textW + padX * 2);
    const ph = Math.max(fontSize * 1.95, rawSize * 1.95);
    const cx = clamp(o.x ?? R.W * 0.5, sz.left + pw * 0.5, sz.right - pw * 0.5);
    const cy = clamp(o.y ?? R.H * 0.5, sz.top + ph * 0.5, sz.bottom - ph * 0.5);
    const x = cx - pw * 0.5;
    const y = cy - ph * 0.5;
    const rad = Math.min(ph * 0.34, o.radius ?? S() * 0.015);
    const sc = Math.max(0.05, easeBack(p, 1.55));
    const alpha = clamp(p / 0.22);

    c.save();
    try {
      c.globalAlpha *= alpha;
      c.translate(cx, cy);
      c.scale(sc, sc);
      c.translate(-cx, -cy);

      c.shadowColor = 'rgba(22,18,14,0.20)';
      c.shadowBlur = Math.max(6, ph * 0.24);
      c.shadowOffsetY = Math.max(2, ph * 0.1);
      c.beginPath(); c.roundRect(x, y, pw, ph, rad);
      c.fillStyle = o.bg ?? '#FFFFFF'; c.fill();
      c.shadowColor = 'transparent';

      c.strokeStyle = o.border ?? '#4A443F';
      c.lineWidth = Math.max(1.5, S() * 0.0024);
      c.stroke();

      R.txt(label, cx, cy, fontSize, o.ink ?? '#231C18', c.globalAlpha, weight, 'center');
    } finally {
      c.restore();
    }
    used();
    return { x, y, w: pw, h: ph };
  }

  function traitPills(o = {}) {
    const items = Array.isArray(o.items) ? o.items.map(x => String(x || '').trim()).filter(Boolean).slice(0, 8) : [];
    if (!items.length) return [];
    const sz = safeZone();
    const p = clamp(o.progress ?? o.p ?? 1);
    const rawSize = o.size ?? S() * 0.024;
    const stagger = clamp(o.stagger ?? 0.14, 0, 0.22);
    const colGap = Math.max(14, o.gap ?? S() * 0.022);
    const areaX = clamp(o.x ?? sz.left, sz.left, sz.right - 80);
    const areaY = clamp(o.y ?? sz.top + S() * 0.04, sz.top, sz.bottom - 60);
    const areaW = Math.min(o.w ?? sz.w * 0.45, sz.right - areaX);
    const padX = Math.max(12, rawSize * 0.82);
    const pillH = rawSize * 1.95;
    const rowStep = pillH + Math.max(14, o.rowGap ?? S() * 0.024);

    // Pre-lay out rows so pills NEVER overlap and never exceed safe bounds
    let curX = areaX, curY = areaY;
    const placements = [];
    for (let i = 0; i < items.length; i++) {
      const txt = items[i];
      const fSize = R.fit(txt, rawSize, areaW - padX * 2, 600);
      const pw = Math.min(areaW, measure(txt, fSize, 600) + padX * 2);
      if (placements.length && curX + pw > areaX + areaW + 0.5) {
        curX = areaX;
        curY += rowStep;
      }
      if (curY + pillH > sz.bottom) break;
      placements.push({ txt, cx: curX + pw * 0.5, cy: curY + pillH * 0.5, maxW: areaW, idx: i });
      curX += pw + colGap;
    }

    const out = [];
    for (const pl of placements) {
      const local = clamp((p - pl.idx * stagger) / Math.max(0.25, 1 - stagger * Math.max(1, placements.length - 1)));
      if (local <= 0) continue;
      out.push(storyPill({ text: pl.txt, x: pl.cx, y: pl.cy, size: rawSize, maxW: pl.maxW, progress: local, bg: o.bg, border: o.border, ink: o.ink }));
    }
    return out;
  }

  function drawVectorMark(c, kind, cx, cy, r, sw, alpha) {
    c.save();
    c.globalAlpha *= alpha;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.lineWidth = Math.max(3, sw * 1.4);
    if (kind === 'cross') {
      c.strokeStyle = '#C83E37';
      c.beginPath();
      c.moveTo(cx - r, cy - r); c.lineTo(cx + r, cy + r);
      c.moveTo(cx + r, cy - r); c.lineTo(cx - r, cy + r);
      c.stroke();
    } else if (kind === 'check') {
      c.strokeStyle = '#2E7D4F';
      c.beginPath();
      c.moveTo(cx - r * 1.05, cy + r * 0.08);
      c.lineTo(cx - r * 0.2, cy + r * 0.85);
      c.lineTo(cx + r * 1.15, cy - r * 0.78);
      c.stroke();
    }
    c.restore();
  }

  function storyChecklist(o = {}) {
    const rawItems = Array.isArray(o.items) ? o.items.slice(0, 6) : [];
    const items = rawItems.map(it => typeof it === 'string'
      ? { text: it, status: o.defaultStatus || 'cross' }
      : { text: String(it?.text || '').trim(), status: it?.status || o.defaultStatus || 'cross' }).filter(it => it.text);
    if (!items.length) return [];

    const c = R.ctx;
    const sz = safeZone();
    const p = clamp(o.progress ?? o.p ?? 1);
    const rawSize = o.size ?? S() * 0.025;
    const pillH = rawSize * 1.95;
    const rowStep = pillH + Math.max(14, o.gap ?? S() * 0.025);
    const centerX = clamp(o.x ?? R.W * 0.64, sz.left + 90, sz.right - 90);
    const maxRows = Math.max(1, Math.floor((sz.h) / rowStep));
    const shownItems = items.slice(0, maxRows);
    const totalH = shownItems.length * pillH + Math.max(0, shownItems.length - 1) * (rowStep - pillH);
    const startY = clamp(o.y ?? sz.top + S() * 0.08, sz.top + pillH * 0.5, Math.max(sz.top + pillH * 0.5, sz.bottom - totalH));
    const maxW = Math.min(o.maxW ?? sz.w * 0.5, sz.right - sz.left - S() * 0.06);

    const out = [];
    for (let i = 0; i < shownItems.length; i++) {
      const it = shownItems[i];
      const itemP = clamp((p - i * 0.16) / 0.36);
      if (itemP <= 0) continue;
      const cy = startY + i * rowStep + pillH * 0.5;
      const rect = storyPill({ text: it.text, x: centerX, y: cy, size: rawSize, maxW, progress: itemP, bg: o.bg, border: o.border, ink: o.ink });
      if (it.status === 'cross' || it.status === 'check') {
        const markP = clamp((p - i * 0.16 - 0.18) / 0.25);
        if (markP > 0) {
          const mr = Math.max(7, rawSize * 0.56) * easeBack(markP, 2.0);
          drawVectorMark(c, it.status, rect.x - mr * 1.85, cy, mr, strokeWidth(1.0), clamp(markP * 1.5));
        }
      }
      out.push(rect);
    }
    return out;
  }

  function storyStamp(o = {}) {
    const p = clamp(o.progress ?? o.p ?? 1);
    if (p <= 0) return { x: 0, y: 0, w: 0, h: 0 };
    const P = pal(o);
    const c = R.ctx;
    const sz = safeZone();
    const label = String(o.text ?? (R.__P?.language === 'en' ? '2X' : '2 LẦN')).trim().toUpperCase();
    const size = o.size ?? S() * 0.036;
    const fitSz = R.fit(label, size, sz.w * 0.58, 800);
    const pw = measure(label, fitSz, 800) + fitSz * 1.5;
    const ph = fitSz * 1.95;
    const cx = clamp(o.x ?? R.W * 0.62, sz.left + pw * 0.6, sz.right - pw * 0.6);
    const cy = clamp(o.y ?? R.H * 0.42, sz.top + ph * 0.7, sz.bottom - ph * 0.7);
    const angle = ((o.angle ?? -8) * Math.PI) / 180;
    const slam = lerp(1.72, 1.0, easeOut(p));
    const col = o.color ?? P.accent ?? '#C83E37';

    c.save();
    try {
      c.globalAlpha *= clamp(p / 0.18);
      c.translate(cx, cy);
      c.rotate(angle);
      c.scale(slam, slam);
      c.shadowColor = 'rgba(20,16,12,0.28)';
      c.shadowBlur = Math.max(8, ph * 0.22);
      c.shadowOffsetY = Math.max(3, ph * 0.08);

      c.fillStyle = o.bg ?? '#FFF9F5';
      c.beginPath(); c.roundRect(-pw * 0.5, -ph * 0.5, pw, ph, Math.min(10, ph * 0.2)); c.fill();
      c.shadowColor = 'transparent';

      c.strokeStyle = col;
      c.lineWidth = Math.max(2.5, S() * 0.004);
      c.stroke();

      c.lineWidth = Math.max(1.2, S() * 0.0018);
      c.beginPath();
      c.roundRect(-pw * 0.5 + 5, -ph * 0.5 + 5, pw - 10, ph - 10, Math.max(4, Math.min(7, ph * 0.12)));
      c.stroke();

      R.txt(label, 0, 0, fitSz, col, c.globalAlpha, 800, 'center');
    } finally {
      c.restore();
    }
    used();
    return { x: cx - pw * 0.5, y: cy - ph * 0.5, w: pw, h: ph };
  }

  function dialogueQuote(o = {}) {
    const p = clamp(o.progress ?? o.p ?? 1);
    if (p <= 0) return { x: 0, y: 0, w: 0, h: 0 };
    const sz = safeZone();
    const rawLines = Array.isArray(o.lines)
      ? o.lines.map(l => String(l ?? '').trim()).filter(Boolean)
      : null;
    const maxW = Math.min(o.maxW ?? o.w ?? sz.w * 0.55, sz.w);
    const weight = o.weight ?? 600;
    const baseSize = o.size ?? S() * 0.028;
    const lines = rawLines && rawLines.length
      ? rawLines.slice(0, 4)
      : R.wrap(String(o.text ?? '').trim(), maxW, baseSize, weight).slice(0, 4);
    if (!lines.length) return { x: 0, y: 0, w: 0, h: 0 };

    const fontSize = Math.min(...lines.map(l => R.fit(l, baseSize, maxW, weight)));
    const lh = Math.max(fontSize * 1.56, fontSize + 10);
    const totalH = (lines.length - 1) * lh + fontSize * 1.1;
    const maxLineW = Math.max(...lines.map(l => measure(l, fontSize, weight)));
    const align = o.align || 'center';
    const cx = align === 'center'
      ? clamp(o.x ?? R.W * 0.52, sz.left + maxLineW * 0.5, sz.right - maxLineW * 0.5)
      : align === 'right'
        ? clamp(o.x ?? sz.right, sz.left + maxLineW, sz.right)
        : clamp(o.x ?? sz.left, sz.left, sz.right - maxLineW);
    const startY = clamp(o.y ?? sz.top + S() * 0.06, sz.top + fontSize * 0.7, Math.max(sz.top + fontSize * 0.7, sz.bottom - totalH));
    const bx = align === 'center' ? cx - maxLineW * 0.5 : (align === 'right' ? cx - maxLineW : cx);

    if (o.backdrop !== false) {
      const c = R.ctx;
      const padX = Math.max(12, fontSize * 0.6);
      const padY = Math.max(8, fontSize * 0.45);
      c.save();
      c.globalAlpha = clamp(p / 0.25) * 0.78;
      c.fillStyle = o.backdropColor || '#F7F2E7';
      c.beginPath();
      c.roundRect(bx - padX, startY - fontSize * 0.55 - padY, maxLineW + padX * 2, totalH + padY * 2, 12);
      c.fill();
      c.restore();
    }

    for (let i = 0; i < lines.length; i++) {
      const lineP = clamp((p - i * 0.12) / 0.45);
      if (lineP <= 0) continue;
      R.txt(lines[i], cx, startY + i * lh + (1 - easeOut(lineP)) * 8, fontSize, o.color ?? '#231C18', lineP, weight, align);
    }
    used();
    return { x: bx, y: startY - fontSize * 0.5, w: maxLineW, h: totalH };
  }

  function parchmentMap(o = {}) {
    const b = box(o);
    const P = pal(o);
    const c = R.ctx;
    const p = clamp(o.progress ?? 1);
    const sw = strokeWidth(0.95);
    const ink = o.stroke || '#33261B';
    if (b.x <= 1 && b.y <= 1 && b.w >= R.W - 2 && b.h >= R.H - 2) {
      R.bg('#8DB8C2');
    }

    c.save();
    try {
      c.beginPath(); c.rect(b.x, b.y, b.w, b.h); c.clip();
      c.lineJoin = 'round'; c.lineCap = 'round';
      // Ocean base
      c.fillStyle = o.waterColor || '#8DB8C2';
      c.fillRect(b.x, b.y, b.w, b.h);

      // Wave ticks on right ocean side
      c.strokeStyle = 'rgba(255,255,255,0.45)';
      c.lineWidth = Math.max(1.4, sw * 0.55);
      for (let i = 0; i < 12; i++) {
        const wx = b.x + b.w * (0.56 + detRand(700 + i, 0) * 0.36);
        const wy = b.y + b.h * (0.12 + detRand(750 + i, 0) * 0.78);
        c.beginPath(); c.moveTo(wx, wy); c.quadraticCurveTo(wx + 12, wy - 5, wx + 24, wy); c.stroke();
      }

      // Illustrated coastline landmass (left 58%)
      c.fillStyle = o.landColor || '#E8D5A3';
      c.strokeStyle = ink; c.lineWidth = sw;
      c.beginPath();
      c.moveTo(b.x, b.y);
      c.lineTo(b.x + b.w * 0.64, b.y);
      c.bezierCurveTo(b.x + b.w * 0.54, b.y + b.h * 0.28, b.x + b.w * 0.72, b.y + b.h * 0.56, b.x + b.w * 0.44, b.y + b.h);
      c.lineTo(b.x, b.y + b.h);
      c.closePath();
      c.fill(); c.stroke();

      // Winding rivers
      c.strokeStyle = '#6A9DA8';
      c.lineWidth = Math.max(3, sw * 1.4);
      c.beginPath();
      c.moveTo(b.x + b.w * 0.14, b.y + b.h * 0.25);
      c.bezierCurveTo(b.x + b.w * 0.28, b.y + b.h * 0.42, b.x + b.w * 0.4, b.y + b.h * 0.46, b.x + b.w * 0.58, b.y + b.h * 0.44);
      c.stroke();

      // Drawn mountain range triangles
      for (const [mx, my, ms] of [[0.18, 0.22, 0.055], [0.24, 0.34, 0.048], [0.12, 0.56, 0.06], [0.22, 0.72, 0.05]]) {
        const px = b.x + b.w * mx, py = b.y + b.h * my, s = S() * ms;
        c.fillStyle = '#C6AE7A'; c.strokeStyle = ink; c.lineWidth = sw * 0.7;
        c.beginPath(); c.moveTo(px - s, py + s * 0.7); c.lineTo(px, py - s * 0.6); c.lineTo(px + s, py + s * 0.7); c.closePath(); c.fill(); c.stroke();
      }
      // Storybook green tree clusters
      for (const [tx, ty] of [[0.34, 0.24], [0.46, 0.34], [0.36, 0.66], [0.28, 0.84]]) {
        const cx2 = b.x + b.w * tx, cy2 = b.y + b.h * ty, tr = S() * 0.022;
        c.fillStyle = '#799951'; c.strokeStyle = ink; c.lineWidth = sw * 0.65;
        c.beginPath(); c.arc(cx2 - tr * 0.55, cy2 + tr * 0.2, tr * 0.7, 0, TAU); c.fill(); c.stroke();
        c.beginPath(); c.arc(cx2 + tr * 0.55, cy2 + tr * 0.2, tr * 0.7, 0, TAU); c.fill(); c.stroke();
        c.beginPath(); c.arc(cx2, cy2 - tr * 0.25, tr * 0.85, 0, TAU); c.fill(); c.stroke();
      }

      // 8-point brass compass rose top-right
      const crX = b.x + b.w * 0.86, crY = b.y + b.h * 0.22, crR = S() * 0.075;
      c.save();
      c.translate(crX, crY);
      c.fillStyle = '#D99B26'; c.strokeStyle = ink; c.lineWidth = sw * 0.7;
      for (let i = 0; i < 4; i++) {
        c.save();
        c.rotate(i * Math.PI * 0.5);
        c.beginPath(); c.moveTo(0, -crR); c.lineTo(crR * 0.22, 0); c.lineTo(0, 0); c.closePath();
        c.fillStyle = '#F2C14E'; c.fill(); c.stroke();
        c.beginPath(); c.moveTo(0, -crR); c.lineTo(-crR * 0.22, 0); c.lineTo(0, 0); c.closePath();
        c.fillStyle = '#A86E1D'; c.fill(); c.stroke();
        c.restore();
      }
      c.beginPath(); c.arc(0, 0, crR * 0.16, 0, TAU); c.fillStyle = '#F5ECD8'; c.fill(); c.stroke();
      c.restore();

      // Animated dashed voyage/march route
      if (Array.isArray(o.route) && o.route.length >= 2) {
        c.save();
        c.strokeStyle = o.routeColor || P.accent || '#C84B31';
        c.lineWidth = Math.max(2.5, sw * 1.1);
        c.setLineDash([8, 6]);
        c.beginPath();
        const totalSegs = o.route.length - 1;
        const limit = totalSegs * p;
        c.moveTo(b.x + o.route[0][0] * b.w, b.y + o.route[0][1] * b.h);
        for (let i = 0; i < totalSegs; i++) {
          const segP = clamp(limit - i);
          if (segP <= 0) break;
          const x0 = b.x + o.route[i][0] * b.w, y0 = b.y + o.route[i][1] * b.h;
          const x1 = b.x + o.route[i + 1][0] * b.w, y1 = b.y + o.route[i + 1][1] * b.h;
          c.lineTo(lerp(x0, x1, segP), lerp(y0, y1, segP));
        }
        c.stroke();
        c.restore();
      }

      // Pins
      const pins = Array.isArray(o.pins) ? o.pins.slice(0, 5) : [];
      for (let i = 0; i < pins.length; i++) {
        const pin = pins[i];
        const px = b.x + clamp(pin.nx ?? 0.5, 0.08, 0.92) * b.w;
        const py = b.y + clamp(pin.ny ?? 0.5, 0.12, 0.88) * b.h;
        const pinP = clamp((p - i * 0.14) / 0.35);
        if (pinP <= 0) continue;
        c.fillStyle = pin.highlight ? P.accent : '#FFFFFF';
        c.strokeStyle = ink; c.lineWidth = sw * 0.8;
        c.beginPath(); c.arc(px, py, Math.max(5, S() * 0.011) * easeBack(pinP), 0, TAU); c.fill(); c.stroke();
        if (pin.label) {
          storyPill({ text: pin.label, x: px, y: py - S() * 0.048, size: S() * 0.02, progress: pinP });
        }
      }
    } finally {
      c.restore();
    }
    used();
  }

  function symbolicStill(o = {}) {
    const p = clamp(o.progress ?? 1);
    if (p <= 0) return;
    const c = R.ctx;
    const P = pal(o);
    const kind = String(o.kind || 'emptyChair');
    const cx = o.x ?? R.W * 0.5;
    const cy = o.y ?? R.H * 0.58;
    const size = o.size ?? S() * 0.32;
    const sw = strokeWidth(1.0);
    const ink = o.stroke || '#231C18';

    c.save();
    try {
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.globalAlpha *= clamp(p / 0.25);
      c.translate(cx, cy);
      const sc = lerp(0.92, 1, easeOut(p));
      c.scale(sc, sc);

      if (kind === 'emptyChair') {
        const w = size * 0.82, h = size * 1.05;
        // Chair back spindles
        c.fillStyle = '#9D6A40'; c.strokeStyle = ink; c.lineWidth = sw;
        c.fillRect(-w * 0.34, -h * 0.52, w * 0.09, h * 0.6); c.strokeRect(-w * 0.34, -h * 0.52, w * 0.09, h * 0.6);
        c.fillRect(w * 0.25, -h * 0.52, w * 0.09, h * 0.6); c.strokeRect(w * 0.25, -h * 0.52, w * 0.09, h * 0.6);
        for (const sx of [-0.16, 0, 0.16]) {
          c.fillRect(w * sx - 3, -h * 0.44, 6, h * 0.5); c.strokeRect(w * sx - 3, -h * 0.44, 6, h * 0.5);
        }
        c.beginPath(); c.roundRect(-w * 0.38, -h * 0.58, w * 0.76, h * 0.12, 8); c.fill(); c.stroke();
        // Seat
        c.fillStyle = '#B37B4E';
        c.beginPath(); c.roundRect(-w * 0.42, h * 0.04, w * 0.84, h * 0.12, 6); c.fill(); c.stroke();
        // Four legs
        for (const lx of [-0.34, -0.18, 0.14, 0.3]) {
          c.fillStyle = '#855732';
          c.fillRect(w * lx, h * 0.16, w * 0.07, h * 0.36);
          c.strokeRect(w * lx, h * 0.16, w * 0.07, h * 0.36);
        }
        // Father's tricorn hat resting quietly on empty seat
        c.fillStyle = '#25262B'; c.strokeStyle = ink;
        c.beginPath();
        c.moveTo(-w * 0.32, h * 0.06);
        c.quadraticCurveTo(0, -h * 0.18, w * 0.32, h * 0.06);
        c.closePath(); c.fill(); c.stroke();
        c.strokeStyle = '#D99B26'; c.lineWidth = sw * 0.65;
        c.beginPath(); c.moveTo(-w * 0.24, h * 0.03); c.quadraticCurveTo(0, -h * 0.12, w * 0.24, h * 0.03); c.stroke();
      } else if (kind === 'trunk') {
        const w = size * 0.96, h = size * 0.68;
        c.fillStyle = '#875632'; c.strokeStyle = ink; c.lineWidth = sw;
        c.beginPath(); c.roundRect(-w * 0.5, -h * 0.08, w, h * 0.58, 8); c.fill(); c.stroke();
        // Open lid tilted up
        c.save();
        c.translate(0, -h * 0.08);
        c.rotate(-0.22);
        c.fillStyle = '#A0693F';
        c.beginPath(); c.roundRect(-w * 0.5, -h * 0.42, w, h * 0.42, [14, 14, 4, 4]); c.fill(); c.stroke();
        c.fillStyle = '#C99B3C';
        c.fillRect(-w * 0.36, -h * 0.42, w * 0.09, h * 0.42);
        c.fillRect(w * 0.27, -h * 0.42, w * 0.09, h * 0.42);
        c.restore();
        // Folded white linen shirt poking out
        c.fillStyle = '#EFECE5';
        c.beginPath(); c.roundRect(-w * 0.32, -h * 0.22, w * 0.64, h * 0.2, 6); c.fill(); c.stroke();
        // Brass bands & lockplate
        c.fillStyle = '#D4A53B';
        c.fillRect(-w * 0.36, -h * 0.08, w * 0.09, h * 0.58);
        c.fillRect(w * 0.27, -h * 0.08, w * 0.09, h * 0.58);
        c.beginPath(); c.roundRect(-w * 0.09, -h * 0.04, w * 0.18, h * 0.2, 4); c.fill(); c.stroke();
      } else if (kind === 'surveyTable') {
        const w = size * 1.15, h = size * 0.85;
        // Drafting parchment sheet
        c.fillStyle = '#F2E5C7'; c.strokeStyle = ink; c.lineWidth = sw;
        c.beginPath(); c.roundRect(-w * 0.48, -h * 0.44, w * 0.96, h * 0.88, 6); c.fill(); c.stroke();
        // Wooden ruler bottom-left
        c.save();
        c.translate(-w * 0.25, h * 0.26); c.rotate(0.28);
        c.fillStyle = '#B8844A';
        c.fillRect(-w * 0.26, -h * 0.06, w * 0.52, h * 0.12); c.strokeRect(-w * 0.26, -h * 0.06, w * 0.52, h * 0.12);
        c.restore();
        // Brass divider compass top-right
        c.save();
        c.translate(w * 0.26, -h * 0.14); c.rotate(0.18);
        c.fillStyle = '#E0AF3E'; c.strokeStyle = ink; c.lineWidth = sw * 0.85;
        c.beginPath(); c.arc(0, -h * 0.24, h * 0.06, 0, TAU); c.fill(); c.stroke();
        c.beginPath();
        c.moveTo(-h * 0.03, -h * 0.18); c.lineTo(-h * 0.16, h * 0.24); c.lineTo(-h * 0.08, h * 0.24); c.lineTo(0, -h * 0.12);
        c.lineTo(h * 0.08, h * 0.24); c.lineTo(h * 0.16, h * 0.24); c.lineTo(h * 0.03, -h * 0.18);
        c.closePath(); c.fill(); c.stroke();
        c.restore();
      } else if (kind === 'cherryTree') {
        const w = size * 1.2, h = size * 0.8;
        // Stump on left
        c.fillStyle = '#8C5B35'; c.strokeStyle = ink; c.lineWidth = sw;
        c.beginPath(); c.roundRect(-w * 0.42, h * 0.1, w * 0.18, h * 0.26, 4); c.fill(); c.stroke();
        c.fillStyle = '#D9B683';
        c.beginPath(); c.ellipse(-w * 0.33, h * 0.1, w * 0.09, h * 0.035, 0, 0, TAU); c.fill(); c.stroke();
        // Fallen trunk + leafy canopy
        c.fillStyle = '#8C5B35';
        c.save(); c.rotate(-0.14);
        c.fillRect(-w * 0.18, h * 0.04, w * 0.36, h * 0.12); c.strokeRect(-w * 0.18, h * 0.04, w * 0.36, h * 0.12);
        c.fillStyle = '#6A9648';
        for (const [cx2, cy2, cr] of [[0.2, -0.02, 0.22], [0.34, 0.06, 0.18], [0.1, 0.08, 0.16]]) {
          c.beginPath(); c.arc(w * cx2, h * cy2, h * cr, 0, TAU); c.fill(); c.stroke();
        }
        // Bright red cherries
        c.fillStyle = '#D12E2E';
        for (const [rx, ry] of [[0.14, 0.02], [0.26, -0.05], [0.34, 0.08], [0.2, 0.14]]) {
          c.beginPath(); c.arc(w * rx, h * ry, Math.max(4, h * 0.045), 0, TAU); c.fill(); c.stroke();
        }
        c.restore();
      } else if (kind === 'quillBook') {
        const w = size * 0.96, h = size * 0.72;
        c.fillStyle = '#7C5131'; c.strokeStyle = ink; c.lineWidth = sw;
        c.fillRect(-w * 0.48, h * 0.12, w * 0.96, h * 0.36); c.strokeRect(-w * 0.48, h * 0.12, w * 0.96, h * 0.36);
        // Open book
        c.fillStyle = '#F7F3E7';
        c.beginPath(); c.roundRect(-w * 0.36, -h * 0.12, w * 0.34, h * 0.26, 4); c.fill(); c.stroke();
        c.beginPath(); c.roundRect(-w * 0.02, -h * 0.12, w * 0.34, h * 0.26, 4); c.fill(); c.stroke();
        // Inkpot & white quill
        c.fillStyle = '#2B303A';
        c.beginPath(); c.roundRect(w * 0.34, -h * 0.06, w * 0.1, h * 0.18, 4); c.fill(); c.stroke();
        c.fillStyle = '#FFFFFF';
        c.beginPath(); c.moveTo(w * 0.38, 0); c.quadraticCurveTo(w * 0.48, -h * 0.38, w * 0.32, -h * 0.48); c.quadraticCurveTo(w * 0.26, -h * 0.25, w * 0.38, 0); c.fill(); c.stroke();
      } else if (kind === 'ship') {
        const w = size * 1.15, h = size * 0.88;
        c.fillStyle = '#6D4B2F'; c.strokeStyle = ink; c.lineWidth = sw;
        c.beginPath();
        c.moveTo(-w * 0.46, h * 0.08);
        c.lineTo(w * 0.48, h * 0.04);
        c.lineTo(w * 0.34, h * 0.34);
        c.lineTo(-w * 0.32, h * 0.34);
        c.closePath(); c.fill(); c.stroke();
        // Three masts + billowing sails
        for (const [mx, sh] of [[-0.18, 0.56], [0.06, 0.66], [0.28, 0.5]]) {
          c.strokeStyle = '#4B331F'; c.lineWidth = sw * 1.1;
          c.beginPath(); c.moveTo(w * mx, h * 0.06); c.lineTo(w * mx, -h * sh); c.stroke();
          c.fillStyle = '#EFE9DA'; c.strokeStyle = ink; c.lineWidth = sw * 0.8;
          c.beginPath();
          c.moveTo(w * mx - w * 0.09, -h * sh * 0.85);
          c.quadraticCurveTo(w * mx + w * 0.12, -h * sh * 0.48, w * mx + w * 0.09, -h * 0.04);
          c.lineTo(w * mx - w * 0.09, -h * 0.04);
          c.closePath(); c.fill(); c.stroke();
        }
      } else if (kind === 'horse') {
        const w = size * 0.95, h = size * 0.8;
        c.fillStyle = '#8F5834'; c.strokeStyle = ink; c.lineWidth = sw;
        // Body
        c.beginPath(); c.ellipse(0, 0, w * 0.32, h * 0.2, 0, 0, TAU); c.fill(); c.stroke();
        // Legs
        for (const lx of [-0.22, -0.1, 0.12, 0.24]) {
          c.fillRect(w * lx, h * 0.14, w * 0.06, h * 0.32); c.strokeRect(w * lx, h * 0.14, w * 0.06, h * 0.32);
        }
        // Neck & head
        c.beginPath();
        c.moveTo(w * 0.16, -h * 0.08);
        c.lineTo(w * 0.34, -h * 0.38);
        c.lineTo(w * 0.48, -h * 0.24);
        c.lineTo(w * 0.38, -h * 0.12);
        c.lineTo(w * 0.28, h * 0.05);
        c.closePath(); c.fill(); c.stroke();
        // Saddle
        c.fillStyle = '#C69748';
        c.beginPath(); c.roundRect(-w * 0.12, -h * 0.24, w * 0.24, h * 0.12, 6); c.fill(); c.stroke();
      } else if (kind === 'anvil') {
        const w = size * 0.96, h = size * 0.82;
        // Oak stump base
        c.fillStyle = '#7C5131'; c.strokeStyle = ink; c.lineWidth = sw;
        c.beginPath(); c.roundRect(-w * 0.28, h * 0.08, w * 0.56, h * 0.38, 6); c.fill(); c.stroke();
        // Forged iron anvil body & horn
        c.fillStyle = '#475569';
        c.beginPath();
        c.moveTo(-w * 0.46, -h * 0.2);
        c.lineTo(w * 0.36, -h * 0.22);
        c.lineTo(w * 0.36, -h * 0.04);
        c.lineTo(w * 0.2, h * 0.02);
        c.lineTo(w * 0.26, h * 0.12);
        c.lineTo(-w * 0.26, h * 0.12);
        c.lineTo(-w * 0.18, -h * 0.02);
        c.closePath(); c.fill(); c.stroke();
      } else if (kind === 'blueprint') {
        const w = size * 1.18, h = size * 0.86;
        c.fillStyle = '#1D4ED8'; c.strokeStyle = '#93C5FD'; c.lineWidth = sw * 0.95;
        c.beginPath(); c.roundRect(-w * 0.5, -h * 0.46, w, h * 0.92, 8); c.fill(); c.stroke();
        // Blueprint schematic grid
        c.strokeStyle = 'rgba(219,234,254,0.22)'; c.lineWidth = 1;
        for (let gx = -0.4; gx <= 0.41; gx += 0.16) {
          c.beginPath(); c.moveTo(w * gx, -h * 0.42); c.lineTo(w * gx, h * 0.42); c.stroke();
        }
        for (let gy = -0.32; gy <= 0.33; gy += 0.16) {
          c.beginPath(); c.moveTo(-w * 0.46, h * gy); c.lineTo(w * 0.46, h * gy); c.stroke();
        }
        // White technical spear & shield diagram
        c.strokeStyle = '#EFF6FF'; c.lineWidth = Math.max(1.8, sw * 0.8);
        c.beginPath(); c.moveTo(-w * 0.34, h * 0.06); c.lineTo(w * 0.02, -h * 0.14); c.stroke();
        c.beginPath(); c.arc(w * 0.22, -h * 0.04, h * 0.18, 0, TAU); c.stroke();
        if (o.stamp) {
          c.save(); c.translate(0, h * 0.18); c.rotate(-0.14);
          c.fillStyle = 'rgba(220,38,38,0.18)'; c.strokeStyle = '#EF4444'; c.lineWidth = Math.max(2, sw * 0.85);
          c.strokeRect(-w * 0.34, -h * 0.11, w * 0.68, h * 0.22);
          R.txt(String(o.stamp).toUpperCase(), 0, 0, Math.max(11, h * 0.14), '#EF4444', 1, 800, 'center');
          c.restore();
        }
      }
    } finally {
      c.restore();
    }
    used();
  }

  function armyFormation(o = {}) {
    const p = clamp(o.progress ?? o.p ?? 1);
    if (p <= 0) return;
    const c = R.ctx;
    const P = pal(o);
    const t = Number(o.t ?? 0);
    const mode = String(o.mode || 'perspective').toLowerCase();
    const horizonY = o.horizonY ?? R.H * 0.48;
    const groundY = o.groundY ?? R.H * 0.72;
    const vpX = o.vanishX ?? R.W * 0.5;
    const leftColor = o.leftColor || P.accent || '#C84B31';
    const rightColor = o.rightColor || P.accent3 || '#2C8C99';
    const outline = o.stroke || P.outline || '#231C18';
    const sideOpt = String(o.side || 'both').toLowerCase();
    const rows = Math.max(2, Math.min(8, Math.round(Number(o.rows) || 4)));
    const cols = Math.max(2, Math.min(12, Math.round(Number(o.cols) || 6)));
    const sides = sideOpt === 'both' ? [-1, 1] : [sideOpt === 'right' ? 1 : -1];

    c.save();
    try {
      c.globalAlpha *= clamp(p / 0.25);
      c.lineJoin = 'round';
      c.lineCap = 'round';
      for (const sgn of sides) {
        const col = sgn < 0 ? leftColor : rightColor;
        for (let r = 0; r < rows; r++) {
          const depth = rows <= 1 ? 0.5 : r / (rows - 1);
          const sc = lerp(0.32, 1, depth);
          const unitH = Math.max(12, S() * 0.14 * sc);
          const sw = Math.max(1.1, unitH * 0.045);
          const rowY = mode === 'birdseye'
            ? lerp(R.H * 0.18, R.H * 0.84, (r + 0.5) / rows)
            : lerp(horizonY + S() * 0.04, groundY + S() * 0.06, Math.pow(depth, 1.35));
          const roadHalf = mode === 'birdseye' ? R.W * 0.09 : lerp(R.W * 0.06, R.W * 0.24, depth);
          const colSpan = mode === 'birdseye' ? R.W * 0.34 : R.W * lerp(0.18, 0.36, depth);
          for (let k = 0; k < cols; k++) {
            const frac = cols <= 1 ? 0 : k / (cols - 1);
            const sx = vpX + sgn * (roadHalf + frac * colSpan + (detRand(19 + r * 13 + k, sgn > 0 ? 1 : 0) - 0.5) * unitH * 0.22);
            const bob = Math.sin(t * 4.5 + r + k * 0.7) * unitH * 0.03;
            const sy = rowY + bob;
            // Mini spear rising behind soldier
            if (o.spears !== false) {
              c.strokeStyle = '#6B4226'; c.lineWidth = sw;
              c.beginPath(); c.moveTo(sx, sy - unitH * 0.3); c.lineTo(sx - sgn * unitH * 0.12, sy - unitH * 1.45); c.stroke();
            }
            // Body tunic
            c.fillStyle = col; c.strokeStyle = outline; c.lineWidth = sw;
            c.beginPath(); c.roundRect(sx - unitH * 0.18, sy - unitH * 0.55, unitH * 0.36, unitH * 0.55, unitH * 0.08); c.fill(); c.stroke();
            // Round white cartoon head + helmet dome
            const hr = unitH * 0.18;
            c.fillStyle = '#FFFFFF';
            c.beginPath(); c.arc(sx, sy - unitH * 0.72, hr, 0, TAU); c.fill(); c.stroke();
            c.fillStyle = '#94A3B8';
            c.beginPath(); c.arc(sx, sy - unitH * 0.75, hr * 1.04, Math.PI, TAU); c.fill(); c.stroke();
            // Small round shield
            if (o.shields !== false) {
              c.fillStyle = col;
              c.beginPath(); c.arc(sx - sgn * unitH * 0.18, sy - unitH * 0.36, unitH * 0.18, 0, TAU); c.fill(); c.stroke();
            }
          }
        }
      }
    } finally {
      c.restore();
    }
    used();
  }

  function storyGlow(o = {}) {
    const p = clamp(o.progress ?? o.p ?? 1);
    if (p <= 0) return;
    const c = R.ctx;
    const kind = String(o.kind || 'flare').toLowerCase();
    const x = o.x ?? R.W * 0.5;
    const y = o.y ?? R.H * 0.5;
    const r = Math.max(12, o.radius ?? S() * 0.22);
    const t = Number(o.t ?? 0);
    const intensity = clamp(o.intensity ?? 0.9, 0.05, 1.5) * p;
    const color = o.color || (kind === 'candle' ? '#FFB703' : '#7FE7FF');

    c.save();
    try {
      if (kind === 'candle') {
        const pulse = 1 + Math.sin(t * 13) * 0.06;
        const g = c.createRadialGradient(x, y, 0, x, y, r * pulse);
        g.addColorStop(0, color);
        g.addColorStop(0.35, 'rgba(255,162,48,0.42)');
        g.addColorStop(1, 'rgba(255,140,20,0)');
        c.globalCompositeOperation = 'screen';
        c.globalAlpha = clamp(intensity * 0.65);
        c.fillStyle = g;
        c.beginPath(); c.arc(x, y, r * pulse, 0, TAU); c.fill();
      } else if (kind === 'sunbeams') {
        const rays = Math.max(2, Math.min(7, Math.round(o.rays || 4)));
        c.globalCompositeOperation = 'screen';
        c.fillStyle = color;
        for (let i = 0; i < rays; i++) {
          c.globalAlpha = clamp(intensity * 0.09);
          const a = -0.35 + (i / Math.max(1, rays - 1)) * 0.7;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + Math.cos(a + 0.65) * R.W * 1.4, y + Math.sin(a + 0.65) * R.H * 1.4);
          c.lineTo(x + Math.cos(a + 0.8) * R.W * 1.4, y + Math.sin(a + 0.8) * R.H * 1.4);
          c.closePath(); c.fill();
        }
      } else if (kind === 'vignette') {
        const g = c.createRadialGradient(R.W * 0.5, R.H * 0.5, Math.min(R.W, R.H) * 0.34, R.W * 0.5, R.H * 0.5, Math.hypot(R.W, R.H) * 0.6);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, `rgba(6,8,14,${Math.min(0.45, intensity * 0.25).toFixed(3)})`);
        c.fillStyle = g; c.fillRect(0, 0, R.W, R.H);
      } else {
        // Gleaming shield/prop optical lens flare
        const shimmer = 1 + Math.sin(t * 7.5) * 0.08;
        const rr = r * shimmer;
        c.globalCompositeOperation = 'screen';
        const bloom = c.createRadialGradient(x, y, 0, x, y, rr);
        bloom.addColorStop(0, '#FFFFFF');
        bloom.addColorStop(0.28, color);
        bloom.addColorStop(1, 'rgba(127,231,255,0)');
        c.globalAlpha = clamp(intensity * 0.85);
        c.fillStyle = bloom;
        c.beginPath(); c.arc(x, y, rr, 0, TAU); c.fill();
        // Crisp 4-point star spikes
        c.fillStyle = '#FFFFFF';
        c.globalAlpha = clamp(intensity * 0.92);
        const rays = Math.max(4, Math.min(8, Math.round(o.rays || 4)));
        for (let i = 0; i < rays; i++) {
          const ang = (i * Math.PI) / (rays * 0.5) + t * 0.25;
          const len = (i % 2 === 0 ? 1.25 : 0.72) * rr;
          const wid = rr * 0.1;
          c.save();
          c.translate(x, y); c.rotate(ang);
          c.beginPath(); c.moveTo(-len, 0); c.lineTo(0, -wid); c.lineTo(len, 0); c.lineTo(0, wid); c.closePath();
          c.fill();
          c.restore();
        }
      }
    } finally {
      c.restore();
    }
    used();
  }

  return {
    storyBackdrop,
    storyActor,
    storyCamera,
    chapterCard,
    placeDateTitle,
    storyPill,
    traitPills,
    storyChecklist,
    storyStamp,
    dialogueQuote,
    parchmentMap,
    symbolicStill,
    armyFormation,
    storyGlow,
  };
}
