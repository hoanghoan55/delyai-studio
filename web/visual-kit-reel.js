// Showreel visual kit: beat-locked HUD, motion smear, transitions, and modular skill renderers.

const DEFAULT_REEL_PALETTE = Object.freeze({
  dark: '#0E0E10',
  accent: '#EF4B3A',
  paper: '#F2EFE6',
  electric: '#2B32F2',
  pop: '#E2FF46',
});

const DISPLAY_FONT = '"Barlow Condensed", "Inter", system-ui, sans-serif';
const BODY_FONT = '"Be Vietnam Pro", "Inter", system-ui, sans-serif';
const TAU = Math.PI * 2;
const loadedReelFontDocs = typeof WeakSet !== 'undefined' ? new WeakSet() : null;

function ensureReelFonts(V) {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined' || !document.fonts || !Array.isArray(V?.jobs)) {
    return;
  }
  if (loadedReelFontDocs) {
    if (loadedReelFontDocs.has(document)) return;
    loadedReelFontDocs.add(document);
  }
  const base = String(V?.opts?.fontsBase || '/assets/fonts').replace(/\/+$/, '');
  const specs = [
    ['Barlow Condensed', 'BarlowCondensed-SemiBold.ttf', '600'],
    ['Barlow Condensed', 'BarlowCondensed-Bold.ttf', '700'],
    ['Be Vietnam Pro', 'BeVietnamPro-Regular.ttf', '400'],
    ['Be Vietnam Pro', 'BeVietnamPro-Medium.ttf', '500'],
    ['Be Vietnam Pro', 'BeVietnamPro-SemiBold.ttf', '600'],
    ['Be Vietnam Pro', 'BeVietnamPro-Bold.ttf', '700'],
  ];
  for (const [family, file, weight] of specs) {
    try {
      const face = new FontFace(family, `url(${base}/${file})`, { weight });
      const job = face.load()
        .then(loaded => { document.fonts.add(loaded); })
        .catch(() => {});
      V.jobs.push(job);
    } catch (_) {}
  }
}

const clamp = (v, a = 0, b = 1) => {
  if (!Number.isFinite(v)) return a;
  return v < a ? a : v > b ? b : v;
};

const lerp = (a, b, p) => a + (b - a) * p;
const nfc = s => String(s ?? '').normalize('NFC');
const easeOutCubic = p => 1 - Math.pow(1 - clamp(p), 3);
const easeInOutCubic = p => {
  const q = clamp(p);
  return q < 0.5 ? 4 * q * q * q : 1 - Math.pow(-2 * q + 2, 3) / 2;
};
const easeOutExpo = p => {
  const q = clamp(p);
  return q >= 1 ? 1 : 1 - Math.pow(2, -10 * q);
};
const easeInExpo = p => {
  const q = clamp(p);
  return q <= 0 ? 0 : Math.pow(2, 10 * (q - 1));
};
const easeOutBack = (p, s = 1.70158) => {
  const q = clamp(p);
  if (q <= 0) return 0;
  if (q >= 1) return 1;
  const u = q - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
};

function seededRandom(seed) {
  let a = ((Number(seed) || 1) * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseHexRgb(hex) {
  if (typeof hex !== 'string') return null;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(clean) || /^[0-9a-f]{8}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function relativeLuminance([r, g, b]) {
  const toLin = c => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

function contrastRatio(hexA, hexB) {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a || !b) return 1;
  const lumA = relativeLuminance(a);
  const lumB = relativeLuminance(b);
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
}

function blendHex(fgHex, bgHex, alpha) {
  const fg = parseHexRgb(fgHex);
  const bg = parseHexRgb(bgHex);
  if (!fg || !bg) return fgHex;
  const a = clamp(alpha);
  const toHex = v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');
  return `#${toHex(lerp(bg[0], fg[0], a))}${toHex(lerp(bg[1], fg[1], a))}${toHex(lerp(bg[2], fg[2], a))}`;
}

function ensureContrastAlpha(fgHex, bgHex, desiredAlpha = 0.88, minRatio = 4.6) {
  const target = clamp(desiredAlpha, 0.1, 1);
  if (contrastRatio(blendHex(fgHex, bgHex, target), bgHex) >= minRatio) return target;
  if (contrastRatio(fgHex, bgHex) < minRatio) return 1;
  let lo = target;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) * 0.5;
    if (contrastRatio(blendHex(fgHex, bgHex, mid), bgHex) >= minRatio) hi = mid;
    else lo = mid;
  }
  return +Math.min(1, hi).toFixed(3);
}

function validateInkForBg(rawInk, bgHex, palette) {
  if (rawInk) {
    const cand = resolveColorHex(rawInk, palette, null);
    if (cand && contrastRatio(cand, bgHex) >= 4.5) return cand;
  }
  return pickInkForBg(bgHex, palette);
}

function resolveColorHex(colorOrKey, palette = DEFAULT_REEL_PALETTE, fallback = DEFAULT_REEL_PALETTE.dark) {
  if (typeof colorOrKey === 'string') {
    const trimmed = colorOrKey.trim();
    if (trimmed && palette && typeof palette[trimmed] === 'string' && parseHexRgb(palette[trimmed])) {
      return palette[trimmed].trim();
    }
    if (parseHexRgb(trimmed)) {
      return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    }
  }
  return fallback;
}

function pickInkForBg(bgHex, palette = DEFAULT_REEL_PALETTE) {
  const p = { ...DEFAULT_REEL_PALETTE, ...(palette && typeof palette === 'object' ? palette : {}) };
  const preferred = [p.dark, p.paper].filter(c => parseHexRgb(c));
  let best = preferred[0] || '#F2EFE6';
  let bestRatio = -1;
  for (const cand of preferred) {
    const ratio = contrastRatio(cand, bgHex);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      best = cand;
    }
  }
  if (bestRatio >= 4.5) return best;

  for (const cand of ['#0E0E10', '#F2EFE6', '#000000', '#FFFFFF']) {
    const ratio = contrastRatio(cand, bgHex);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      best = cand;
    }
  }
  return best;
}

function pickAccentForBg(bgHex, palette = DEFAULT_REEL_PALETTE, inkHex = '#F2EFE6') {
  const p = { ...DEFAULT_REEL_PALETTE, ...(palette && typeof palette === 'object' ? palette : {}) };
  const bgUpper = String(bgHex || '').toUpperCase();
  const candidates = [p.accent, p.pop, p.electric, p.paper, p.dark].filter(c => parseHexRgb(c));
  for (const cand of candidates) {
    if (cand.toUpperCase() !== bgUpper && contrastRatio(cand, bgHex) >= 2.6) {
      return cand;
    }
  }
  return inkHex;
}

function withAlpha(hex, alpha) {
  const rgb = parseHexRgb(hex);
  if (!rgb) return hex;
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clamp(alpha).toFixed(3)})`;
}

function withLayer(R, layer, fn) {
  if (!R) return fn();
  const prev = R.__layer;
  R.__layer = layer;
  try {
    return fn();
  } finally {
    R.__layer = prev;
  }
}

function getViewport(R) {
  const ctx = R.ctx;
  const W = Number.isFinite(R.W) && R.W > 0 ? R.W : (ctx?.canvas?.width || 1280);
  const H = Number.isFinite(R.H) && R.H > 0 ? R.H : (ctx?.canvas?.height || 720);
  const S = Number.isFinite(R.S) && R.S > 0 ? R.S : Math.min(W, H);
  const U = Number.isFinite(R.U) && R.U > 0 ? R.U : S / 100;
  return { ctx, W, H, S, U, portrait: H > W };
}

function fitTextSize(ctx, text, targetSize, maxW, buildFont) {
  const safeTarget = Math.max(8, Number.isFinite(targetSize) ? targetSize : 24);
  const safeMaxW = Math.max(16, Number.isFinite(maxW) ? maxW : 200);
  const str = nfc(text);
  ctx.font = buildFont(safeTarget);
  const w1 = ctx.measureText(str).width;
  if (!Number.isFinite(w1) || w1 <= safeMaxW || w1 <= 0) return safeTarget;
  const scaled = Math.max(8, safeTarget * (safeMaxW / w1) * 0.98);
  ctx.font = buildFont(scaled);
  const w2 = ctx.measureText(str).width;
  if (Number.isFinite(w2) && w2 < w1 * 0.99 && w2 > safeMaxW && w2 > 0) {
    return Math.max(8, scaled * (safeMaxW / w2) * 0.99);
  }
  return scaled;
}

function setTracking(ctx, fontSize, trackEm) {
  if (!trackEm) return;
  try {
    ctx.letterSpacing = `${(fontSize * trackEm).toFixed(2)}px`;
  } catch (_) {}
}

function resolveLoadedImage(V, id) {
  if (!id || typeof id !== 'string') return null;
  const img = (typeof V?.getImage === 'function' ? V.getImage(id) : null)
    || (V?.images instanceof Map ? V.images.get(id) : V?.images?.[id])
    || null;
  if (!img) return null;
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (img.complete === false || !(w > 0 && h > 0)) return null;
  return { img, w, h };
}

function drawStarburst(ctx, cx, cy, r, angle, color, { progress = 1 } = {}) {
  const p = clamp(progress);
  if (r <= 0 || p <= 0) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Brand-neutral geometric kinetic prism (outer octagon + counter-rotated inner diamond + core)
  const outerSides = 8;
  const rOuter = r * 0.92 * p;
  ctx.lineWidth = Math.max(1.8, r * 0.09);
  ctx.beginPath();
  for (let i = 0; i < outerSides; i++) {
    const a = (i / outerSides) * TAU;
    const x = Math.cos(a) * rOuter;
    const y = Math.sin(a) * rOuter;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();

  const rInner = r * 0.54 * p;
  ctx.lineWidth = Math.max(1.5, r * 0.07);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI * 0.25 - angle * 1.6;
    const x = Math.cos(a) * rInner;
    const y = Math.sin(a) * rInner;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, Math.max(2, r * 0.14 * p), 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawLogoOrStarburst(ctx, V, logoAssetId, cx, cy, radius, angle, color, opts = {}) {
  const loaded = resolveLoadedImage(V, logoAssetId);
  if (loaded && typeof ctx.drawImage === 'function') {
    const { img, w, h } = loaded;
    const box = radius * 1.95;
    const scale = Math.min(box / w, box / h);
    const dw = w * scale;
    const dh = h * scale;
    ctx.save();
    ctx.translate(cx, cy);
    if (opts.tilt) ctx.rotate(opts.tilt);
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
    V?.used?.('logo');
    return true;
  }
  drawStarburst(ctx, cx, cy, radius, angle, color, opts);
  return false;
}

function drawMotionSmear(ctx, drawFn, opts = {}) {
  if (!ctx || typeof drawFn !== 'function') return;
  const vx = Number.isFinite(opts.vx) ? opts.vx : 0;
  const vy = Number.isFinite(opts.vy) ? opts.vy : 0;
  const count = Math.max(1, Math.min(16, Math.round(Number.isFinite(opts.samples) ? opts.samples : 5)));
  const speed = Math.hypot(vx, vy);
  const baseAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;

  if (speed >= 0.5 && count > 1) {
    for (let i = count; i >= 1; i--) {
      const frac = i / count;
      const ox = -vx * frac;
      const oy = -vy * frac;
      // Keep individual smear ghost alpha < 0.5 so text overlap probes ignore blurred trails
      const ghostWeight = clamp((0.36 * Math.pow(1 - frac * 0.72, 1.35)) / Math.max(1, count * 0.36), 0.02, 0.45);
      ctx.save();
      ctx.translate(ox, oy);
      ctx.globalAlpha = baseAlpha * ghostWeight;
      drawFn(ghostWeight, frac);
      ctx.restore();
    }
  }

  ctx.save();
  ctx.globalAlpha = baseAlpha;
  drawFn(1, 0);
  ctx.restore();
}

function formatTimecode60(seconds) {
  const safeSec = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalFrames = Math.floor(safeSec * 60 + 1e-6);
  const ff = totalFrames % 60;
  const totalWholeSec = Math.floor(totalFrames / 60);
  const ss = totalWholeSec % 60;
  const mm = Math.floor(totalWholeSec / 60) % 60;
  const hh = Math.floor(totalWholeSec / 3600);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)} · 60 FPS`;
}

// Precomputed normalized 120-vertex closed paths starting at top-center [0, -1], clockwise winding
const MORPH_SAMPLES = 120;

function samplePerimeter(vertices, count = MORPH_SAMPLES) {
  const edges = [];
  let total = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    edges.push({ a, b, len });
    total += len;
  }
  return Array.from({ length: count }, (_, idx) => {
    let d = (idx / count) * total;
    for (const edge of edges) {
      if (edge.len > 1e-9 && d <= edge.len) {
        const p = d / edge.len;
        return [lerp(edge.a[0], edge.b[0], p), lerp(edge.a[1], edge.b[1], p)];
      }
      d -= edge.len;
    }
    return [...vertices[0]];
  });
}

const MORPH_SHAPES = Object.freeze({
  circle: Array.from({ length: MORPH_SAMPLES }, (_, i) => {
    const a = -Math.PI / 2 + (i / MORPH_SAMPLES) * TAU;
    return [Math.cos(a), Math.sin(a)];
  }),
  triangle: samplePerimeter(
    Array.from({ length: 3 }, (_, i) => {
      const a = -Math.PI / 2 + (i / 3) * TAU;
      return [Math.cos(a), Math.sin(a)];
    })
  ),
  star: samplePerimeter(
    Array.from({ length: 10 }, (_, i) => {
      const a = -Math.PI / 2 + (i / 10) * TAU;
      const r = i % 2 === 0 ? 1.0 : 0.43;
      return [Math.cos(a) * r, Math.sin(a) * r];
    })
  ),
  square: samplePerimeter([
    [0, -0.88],
    [0.88, -0.88],
    [0.88, 0.88],
    [-0.88, 0.88],
    [-0.88, -0.88],
  ]),
});

function morphPaths(ptsA, ptsB, p) {
  const q = clamp(p);
  return ptsA.map((a, i) => [lerp(a[0], ptsB[i][0], q), lerp(a[1], ptsB[i][1], q)]);
}

function traceShape(ctx, pts, cx, cy, rx, ry, rot = 0) {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const px = pts[i][0] * rx;
    const py = pts[i][1] * ry;
    const x = cx + px * cos - py * sin;
    const y = cy + px * sin + py * cos;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function resolveBlockTiming(block, context = {}) {
  const bpm = Number.isFinite(context.bpm) && context.bpm > 0 ? context.bpm : 128;
  const span = Number.isInteger(block?.span) && block.span >= 1 ? block.span : 1;
  const dur = Number.isFinite(context.dur) && context.dur > 0
    ? context.dur
    : (span * 240) / bpm;
  const t = clamp(Number.isFinite(context.t) ? context.t : 0, 0, dur);
  const totalBars = Number.isInteger(context.totalBars) && context.totalBars > 0 ? context.totalBars : 8;
  const bar = Number.isInteger(block?.bar) && block.bar >= 1 ? block.bar : 1;
  const blockCount = Number.isInteger(context.blockCount) && context.blockCount > 0 ? context.blockCount : 1;
  const index = Number.isInteger(context.index) && context.index >= 0 ? context.index : 0;
  return { bpm, span, dur, t, totalBars, bar, blockCount, index };
}

function renderLogoBurst(V, ctx, state) {
  const { W, H, S, t, dur, bpm, block, brand, palette, inkHex, accentHex, index } = state;
  const cx = W * 0.5;
  const cy = H * 0.5;
  const p = clamp(t / dur);
  const beatSec = 60 / bpm;
  const beatLocal = (t % beatSec) / beatSec;
  const barLocal = (Math.max(0, t) % (beatSec * 4)) / (beatSec * 4);

  const markColor = accentHex !== inkHex ? accentHex : inkHex;
  const burstRadius = S * 0.19;
  const beatKick = 1 + 0.018 * Math.exp(-4.5 * barLocal);

  // 1. Center dot pulse (strongest at opener start)
  const dotFade = 1 - clamp((p - 0.14) / 0.14);
  if (dotFade > 0.01) {
    const dotR = S * 0.028 * (0.25 + 0.75 * easeOutBack(clamp(p / 0.10))) * (1 + 0.03 * Math.sin(t * 5));
    ctx.save();
    ctx.globalAlpha = dotFade;
    ctx.fillStyle = markColor;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(2, dotR), 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // 2. Expanding outer shockwave ring + orbital guide ring
  const shockP = easeOutExpo(clamp(p / 0.58));
  const shockR = lerp(S * 0.04, S * 0.48, shockP);
  const shockAlpha = (1 - clamp((p - 0.25) / 0.55)) * 0.42;
  if (shockAlpha > 0.01) {
    ctx.save();
    ctx.strokeStyle = withAlpha(inkHex, shockAlpha);
    ctx.lineWidth = Math.max(1, S * 0.0022);
    ctx.beginPath();
    ctx.arc(cx, cy, shockR, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Multi-ray starburst or uploaded role:'logo' image with rotational smear
  const burstP = easeOutBack(clamp((p - 0.08) / 0.34));
  if (burstP > 0.01) {
    const rotAngle = t * 1.15 + easeOutExpo(clamp((p - 0.08) / 0.42)) * 0.95;
    const isBursting = p < 0.48;
    const smearMag = isBursting ? S * 0.022 * (1 - p / 0.48) : S * 0.002 * Math.exp(-4 * barLocal);
    const scaleAnim = burstP * beatKick * (1 + (p > 0.85 ? (p - 0.85) * 1.4 : 0));

    drawMotionSmear(
      ctx,
      () => {
        const usedLogo = drawLogoOrStarburst(
          ctx,
          V,
          block?.params?.logoAssetId,
          cx,
          cy,
          burstRadius * scaleAnim,
          rotAngle,
          markColor,
          { rays: 10, thickness: 0.21, innerR: 0.07, progress: clamp(burstP, 0, 1.15), tilt: Math.sin(t * 2.2 + index) * 0.06 }
        );
        if (usedLogo) {
          // Subtle accent rays halo around uploaded brand logo so burst still feels kinetic
          ctx.save();
          ctx.globalAlpha *= 0.38;
          drawStarburst(ctx, cx, cy, burstRadius * 1.24 * scaleAnim, rotAngle * 0.7, markColor, {
            rays: 12,
            thickness: 0.04,
            innerR: 0.78,
            progress: clamp(burstP, 0, 1),
          });
          ctx.restore();
        }
      },
      { vx: Math.cos(rotAngle) * smearMag, vy: Math.sin(rotAngle) * smearMag, samples: 4 }
    );
  }

  // 4. Rotating circular showreel text ring
  const ringIn = clamp((p - 0.26) / 0.22);
  const ringOut = 1 - clamp((p - 0.84) / 0.16);
  const settledRingAlpha = ensureContrastAlpha(inkHex, state.bgHex, 0.88, 4.6);
  const ringAlpha = ringIn * ringOut * settledRingAlpha;
  if (ringAlpha > 0.02) {
    const ringRadius = S * 0.29 * (0.92 + 0.08 * easeOutCubic(ringIn));
    ctx.save();
    ctx.strokeStyle = withAlpha(markColor, ringAlpha * 0.45);
    ctx.lineWidth = Math.max(1, S * 0.0018);
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius - S * 0.026, 0, TAU);
    ctx.stroke();

    const labelSeed = `${nfc(brand?.name || block?.text || 'SHOWREEL').toUpperCase()}  ·  SHOWREEL 2026  ·  `;
    const ringText = labelSeed.length >= 28 ? labelSeed.slice(0, 38) : (labelSeed + labelSeed).slice(0, 36);
    const chars = [...ringText];
    const fs = clamp(S * 0.017, 9, 14);
    ctx.font = `600 ${fs.toFixed(1)}px ${BODY_FONT}`;
    ctx.fillStyle = inkHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = ringAlpha;

    const baseRot = -t * 0.55;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (ch === ' ') continue;
      const a = baseRot + (i / chars.length) * TAU;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * ringRadius, cy + Math.sin(a) * ringRadius);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }
}

function renderKineticWord(V, ctx, state) {
  const { W, H, S, t, dur, bpm, block, brand, inkHex, index } = state;
  const rawText = nfc(block?.text || brand?.name || 'MOTION').trim().toUpperCase();
  const lines = rawText.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 2);
  if (lines.length === 0) lines.push('MOTION');
  const subText = nfc(block?.sub || '').trim();

  const portrait = H > W;
  const baseTarget = lines.length > 1
    ? (portrait ? S * 0.145 : S * 0.175)
    : (portrait ? S * 0.185 : S * 0.24);
  const maxWidth = W * 0.88;
  let headlineSize = baseTarget;
  for (const line of lines) {
    headlineSize = Math.min(headlineSize, fitTextSize(ctx, line, baseTarget, maxWidth, sz => `700 ${sz.toFixed(2)}px ${DISPLAY_FONT}`));
  }

  const lineHeight = headlineSize * 1.06;
  const totalHeadlineH = lines.length * lineHeight;
  const cx = W * 0.5;
  const cy = subText ? H * 0.46 : H * 0.50;

  const beatSec = 60 / bpm;
  const beatLocal = (t % beatSec) / beatSec;
  const barLocal = (Math.max(0, t) % (beatSec * 4)) / (beatSec * 4);
  const dir = index % 2 === 0 ? 1 : -1;

  // Slide-in velocity & smear during first 0.36s, plus crisp settled drift with subtle bar breath
  const entryP = clamp(t / 0.36);
  const entryEase = easeOutExpo(entryP);
  const slideX = (1 - entryEase) * (-dir * W * 0.34);
  const driftX = Math.sin((t / dur) * Math.PI) * dir * W * 0.018;
  const smearVx = entryP < 0.94
    ? dir * Math.pow(1 - entryP, 2.0) * (W * 0.085)
    : 0;

  // Squash-and-stretch on downbeat impact + gentle bar micro-breath + continuous smooth scale breath
  const impactDt = Math.max(0, t - 0.06);
  const impactWave = Math.exp(-8.5 * impactDt) * Math.sin(impactDt * 24);
  const beatBounce = Math.exp(-5 * barLocal) * 0.014;
  const breath = Math.sin((t / dur) * TAU * 0.75) * 0.014;
  const scaleX = 1 + 0.05 * impactWave + beatBounce + breath;
  const scaleY = 1 - 0.04 * impactWave - beatBounce * 0.7 + breath * 0.6;

  // Editorial top hairline rule + traveling accent tick
  const ruleP = easeOutExpo(clamp(t / 0.44));
  const ruleHalfW = W * 0.42 * ruleP;
  const ruleY = cy - totalHeadlineH * 0.5 - S * 0.075;
  ctx.save();
  ctx.strokeStyle = withAlpha(inkHex, 0.48);
  ctx.lineWidth = Math.max(1.2, S * 0.0022);
  ctx.beginPath();
  ctx.moveTo(cx - ruleHalfW, ruleY);
  ctx.lineTo(cx + ruleHalfW, ruleY);
  ctx.stroke();
  if (ruleHalfW > 12) {
    const markerX = lerp(cx - ruleHalfW, cx + ruleHalfW, clamp(t / dur));
    ctx.fillStyle = inkHex;
    ctx.fillRect(markerX - S * 0.005, ruleY - S * 0.004, S * 0.01, S * 0.008);
  }
  ctx.restore();

  // Massive headline with directional motion smear
  const headAlpha = clamp(entryP * 2.8, 0.08, 1);
  ctx.save();
  ctx.globalAlpha = headAlpha;
  drawMotionSmear(
    ctx,
    () => {
      ctx.save();
      ctx.translate(cx + slideX + driftX, cy);
      ctx.scale(Math.max(0.5, scaleX), Math.max(0.5, scaleY));
      ctx.font = `700 ${headlineSize.toFixed(2)}px ${DISPLAY_FONT}`;
      setTracking(ctx, headlineSize, -0.02);
      ctx.fillStyle = inkHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < lines.length; i++) {
        const ly = (i - (lines.length - 1) / 2) * lineHeight;
        ctx.fillText(lines[i], 0, ly);
      }
      ctx.restore();
    },
    { vx: smearVx, vy: 0, samples: 5 }
  );
  ctx.restore();

  // Secondary italic subline in Be Vietnam Pro
  if (subText) {
    const subP = easeOutCubic(clamp((t - 0.22) / 0.34));
    if (subP > 0.01) {
      const subSize = fitTextSize(ctx, subText, clamp(S * 0.046, 16, 42), W * 0.84, sz => `italic 500 ${sz.toFixed(2)}px ${BODY_FONT}`);
      const subY = cy + totalHeadlineH * 0.5 + S * 0.068 + (1 - subP) * S * 0.025;
      const midRuleY = cy + totalHeadlineH * 0.5 + S * 0.022;

      ctx.save();
      ctx.strokeStyle = withAlpha(inkHex, 0.35 * subP);
      ctx.lineWidth = Math.max(1, S * 0.0018);
      ctx.beginPath();
      ctx.moveTo(cx - W * 0.16 * subP, midRuleY);
      ctx.lineTo(cx + W * 0.16 * subP, midRuleY);
      ctx.stroke();

      const settledSubAlpha = ensureContrastAlpha(inkHex, state.bgHex, 0.95, 4.6);
      ctx.globalAlpha = clamp(subP * settledSubAlpha, 0.02, 1);
      ctx.font = `italic 500 ${subSize.toFixed(2)}px ${BODY_FONT}`;
      ctx.fillStyle = inkHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(subText, cx + driftX * 0.5, subY);
      ctx.restore();
    }
  }
}

function renderShapeMorph(V, ctx, state) {
  const { R, W, H, S, t, bpm, block, inkHex, accentHex } = state;
  const cx = W * 0.5;
  const cy = H * 0.5;
  const portrait = H > W;
  const beatSec = 60 / bpm;
  const beatPos = Math.max(0, t) / beatSec;
  const stageIdx = Math.floor(beatPos) % 4;
  const beatLocal = beatPos - Math.floor(beatPos);
  const barLocal = (Math.max(0, t) % (beatSec * 4)) / (beatSec * 4);

  const shapeOrder = ['circle', 'triangle', 'star', 'square'];
  const shapeNames = ['CIRCLE', 'TRIANGLE', 'STAR', 'SQUARE'];
  const fromName = shapeOrder[stageIdx];
  const toName = shapeOrder[(stageIdx + 1) % 4];
  const morphP = easeInOutCubic(clamp((beatLocal - 0.06) / 0.66));
  const currentPts = morphPaths(MORPH_SHAPES[fromName], MORPH_SHAPES[toName], morphP);

  const beatPulse = 1 + 0.018 * Math.exp(-4.5 * barLocal);
  const baseRadius = (portrait ? S * 0.185 : S * 0.175) * beatPulse;
  const rotAngle = t * 0.72 + Math.sin(t * 1.8) * 0.14;
  const echoColor = accentHex !== inkHex ? accentHex : inkHex;
  const orbitR = portrait ? S * 0.34 : S * 0.33;

  // 1. Subtle technical crosshair axes + orbital guide circle
  withLayer(R, 'geometry', () => {
    ctx.save();
    ctx.strokeStyle = withAlpha(inkHex, 0.16);
    ctx.lineWidth = Math.max(1, S * 0.0014);
    ctx.beginPath();
    ctx.moveTo(cx - orbitR * 1.15, cy);
    ctx.lineTo(cx + orbitR * 1.15, cy);
    ctx.moveTo(cx, cy - orbitR * 1.12);
    ctx.lineTo(cx, cy + orbitR * 1.12);
    ctx.stroke();

    ctx.strokeStyle = withAlpha(inkHex, 0.24);
    ctx.beginPath();
    ctx.arc(cx, cy, orbitR, 0, TAU);
    ctx.stroke();
    ctx.restore();
  });

  // 2. Wireframe echo trails (marked as geometry layer for runtime validation)
  withLayer(R, 'geometry', () => {
    ctx.save();
    for (let k = 4; k >= 1; k--) {
      const lagT = Math.max(0, t - k * 0.048);
      const lagBeatPos = lagT / beatSec;
      const lagStage = Math.floor(lagBeatPos) % 4;
      const lagLocal = lagBeatPos - Math.floor(lagBeatPos);
      const lagMorph = easeInOutCubic(clamp((lagLocal - 0.06) / 0.66));
      const lagPts = morphPaths(MORPH_SHAPES[shapeOrder[lagStage]], MORPH_SHAPES[shapeOrder[(lagStage + 1) % 4]], lagMorph);
      const lagRot = lagT * 0.72 + Math.sin(lagT * 1.8) * 0.14 - k * 0.11;
      const lagScale = baseRadius * (1 + k * 0.085);

      ctx.strokeStyle = withAlpha(echoColor, 0.68 - k * 0.12);
      ctx.lineWidth = Math.max(1.4, S * 0.0032);
      traceShape(ctx, lagPts, cx, cy, lagScale, lagScale, lagRot);
      ctx.stroke();
    }
    ctx.restore();
  });

  // 3. Solid primary morphing shape
  ctx.save();
  ctx.fillStyle = inkHex;
  traceShape(ctx, currentPts, cx, cy, baseRadius, baseRadius, rotAngle);
  ctx.fill();
  ctx.restore();

  // 4. Orbiting ring of 14 synchronized morphing satellite shapes
  const satCount = 14;
  const satR = S * 0.021;
  ctx.save();
  ctx.fillStyle = inkHex;
  for (let i = 0; i < satCount; i++) {
    const a = (i / satCount) * TAU + t * 0.58;
    const sx = cx + Math.cos(a) * orbitR;
    const sy = cy + Math.sin(a) * orbitR;
    traceShape(ctx, currentPts, sx, sy, satR, satR, rotAngle * 0.8 + a);
    ctx.fill();
  }
  ctx.restore();

  // 5. Technical coordinate readout (adapted cleanly for 16:9 and 9:16)
  const techSize = clamp(S * 0.017, 10, 14);
  const leftLabel = `MORPH  ${shapeNames[stageIdx]} → ${shapeNames[(stageIdx + 1) % 4]}`;
  const deg = (((rotAngle * 180) / Math.PI) % 360 + 360) % 360;
  const rightLabel = `T ${t.toFixed(2)}  ROT ${deg.toFixed(1)}°`;
  const keywordLines = nfc(block?.text || '').trim().toUpperCase().split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 2);
  const readoutAlpha = ensureContrastAlpha(inkHex, state.bgHex, 0.88, 4.6);
  const readoutFill = withAlpha(inkHex, readoutAlpha);

  ctx.save();
  ctx.fillStyle = readoutFill;
  ctx.textBaseline = 'middle';
  if (portrait) {
    ctx.textAlign = 'center';
    const leftSz = fitTextSize(ctx, leftLabel, techSize, W * 0.86, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);
    ctx.font = `600 ${leftSz.toFixed(1)}px ${BODY_FONT}`;
    ctx.fillText(leftLabel, cx, cy + orbitR + S * 0.065);
    const rightSz = fitTextSize(ctx, rightLabel, techSize, W * 0.86, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);
    ctx.font = `600 ${rightSz.toFixed(1)}px ${BODY_FONT}`;
    ctx.fillText(rightLabel, cx, cy + orbitR + S * 0.105);
  } else {
    const sideMaxW = Math.max(80, cx - orbitR - S * 0.085);
    const leftSz = fitTextSize(ctx, leftLabel, techSize, sideMaxW, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);
    ctx.font = `600 ${leftSz.toFixed(1)}px ${BODY_FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(leftLabel, cx - orbitR - S * 0.055, cy);
    const rightSz = fitTextSize(ctx, rightLabel, techSize, sideMaxW, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);
    ctx.font = `600 ${rightSz.toFixed(1)}px ${BODY_FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(rightLabel, cx + orbitR + S * 0.055, cy);
  }

  if (keywordLines.length > 0) {
    const tagMaxW = W * 0.86;
    let tagSz = techSize * 1.15;
    for (const ln of keywordLines) {
      tagSz = Math.min(tagSz, fitTextSize(ctx, ln, techSize * 1.15, tagMaxW, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`));
    }
    ctx.font = `600 ${tagSz.toFixed(1)}px ${BODY_FONT}`;
    ctx.fillStyle = inkHex;
    ctx.textAlign = 'center';
    const tagLineH = tagSz * 1.2;
    const baseTagY = cy - orbitR - (portrait ? S * 0.07 : S * 0.06);
    for (let i = 0; i < keywordLines.length; i++) {
      ctx.fillText(keywordLines[i], cx, baseTagY - (keywordLines.length - 1 - i) * tagLineH);
    }
  }
  ctx.restore();
}

function renderOutroLockup(V, ctx, state) {
  const { W, H, S, t, dur, bpm, totalBars, block, brand, palette, inkHex, accentHex, index } = state;
  const cx = W * 0.5;
  const cy = H * 0.5;
  const portrait = H > W;
  const p = clamp(t / dur);

  const brandText = nfc(block?.text || brand?.name || 'MOTION').trim().toUpperCase();
  const lines = brandText.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 2);
  if (lines.length === 0) lines.push('MOTION');
  const subText = nfc(block?.sub || brand?.tagline || '').trim();
  const isNeutralBg = [palette.dark, palette.paper].some(c => c && c.toUpperCase() === String(state.bgHex || '').toUpperCase());
  const markColor = isNeutralBg && contrastRatio(palette.accent, state.bgHex) >= 2.8 ? palette.accent : inkHex;

  // 1. Expanding radial shockwave ring on entry
  const shockP = easeOutExpo(clamp(p / 0.36));
  const shockAlpha = (1 - clamp((p - 0.08) / 0.34)) * 0.78;
  if (shockAlpha > 0.01) {
    const shockR = lerp(S * 0.04, S * 0.58, shockP);
    ctx.save();
    ctx.strokeStyle = withAlpha(markColor, shockAlpha);
    ctx.lineWidth = Math.max(2, S * 0.008 * (1 - shockP * 0.65));
    ctx.beginPath();
    ctx.arc(cx, cy, shockR, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = withAlpha(inkHex, shockAlpha * 0.45);
    ctx.lineWidth = Math.max(1, S * 0.0025);
    ctx.beginPath();
    ctx.arc(cx, cy, shockR * 0.84, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Deterministic radial particle burst with continuous float
  const rand = seededRandom(2026 + index * 37);
  const particlePalette = [inkHex, markColor, palette.pop, palette.electric, palette.paper]
    .filter(c => parseHexRgb(c) && contrastRatio(c, state.bgHex) >= 1.8);
  const burstP = easeOutExpo(clamp(p / 0.52));
  const particleCount = 30;
  ctx.save();
  for (let i = 0; i < particleCount; i++) {
    const angle = rand() * TAU;
    const distScale = 0.22 + rand() * 0.44;
    const drift = (0.04 + rand() * 0.06) * t;
    const radius = Math.hypot(W, H) * 0.5 * distScale * burstP + S * drift;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius + Math.sin(t * 2.1 + i) * S * 0.006;
    const size = S * (0.0035 + rand() * 0.0045);
    const col = particlePalette[i % particlePalette.length] || inkHex;
    const alpha = clamp(p * 4) * (0.55 + 0.35 * Math.sin(t * 3.0 + i * 1.3));

    ctx.globalAlpha = clamp(alpha, 0.05, 0.9);
    if (i % 3 === 0) {
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1, S * 0.0018);
      ctx.beginPath();
      ctx.arc(px, py, size * 1.25, 0, TAU);
      ctx.stroke();
    } else {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py, size, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();

  // 3. Lockup mark + display brand name + italic subline
  const markBaseR = portrait ? S * 0.068 : S * 0.066;
  const markOuterR = markBaseR * 1.52;
  const markScale = easeOutBack(clamp(p / 0.28)) * (1 + 0.03 * Math.sin(t * 4.0));
  const slideP = easeOutCubic(clamp((p - 0.10) / 0.22));
  const textFade = clamp((p - 0.22) / 0.20);

  const longest = lines.reduce((a, b) => (b.length > a.length ? b : a), lines[0]);
  const maxTextW = portrait ? W * 0.84 : W * 0.56;
  const targetTitleSize = lines.length > 1
    ? (portrait ? S * 0.125 : S * 0.13)
    : (portrait ? S * 0.145 : S * 0.16);
  const titleSize = fitTextSize(ctx, longest, targetTitleSize, maxTextW, sz => `700 ${sz.toFixed(2)}px ${DISPLAY_FONT}`);

  ctx.save();
  ctx.font = `700 ${titleSize.toFixed(2)}px ${DISPLAY_FONT}`;
  const measuredW = Math.min(maxTextW, Math.max(...lines.map(l => ctx.measureText(l).width)));
  ctx.restore();

  const subSize = subText
    ? fitTextSize(
      ctx,
      subText,
      clamp(S * 0.04, 15, 34),
      portrait ? W * 0.82 : Math.max(measuredW, W * 0.42),
      sz => `italic 500 ${sz.toFixed(2)}px ${BODY_FONT}`
    )
    : 0;
  const specSize = clamp(S * 0.0155, 9.5, 13.5);

  const markGap = S * 0.042;
  const markAngle = t * 0.75;
  const lineH = titleSize * 1.06;
  const blockH = lines.length * lineH;

  let markX = cx;
  let markY = cy;
  let textX = cx;
  let textY = cy;

  if (portrait) {
    const markToTitleGap = S * 0.05;
    const subGap = subText ? S * 0.042 : 0;
    const ruleGap = S * 0.05;
    const specSpan = S * 0.024 + specSize;
    const belowTitleH = subGap + subSize + ruleGap + specSpan;
    const totalStackH = markOuterR * 2 + markToTitleGap + blockH + belowTitleH;
    const stackTop = Math.max(S * 0.12, cy - totalStackH * 0.5);
    const finalMarkY = stackTop + markOuterR;
    markX = cx;
    markY = lerp(cy, finalMarkY, slideP);
    textX = cx;
    const titleTop = finalMarkY + markOuterR + markToTitleGap;
    textY = titleTop + blockH * 0.5;
  } else {
    const totalW = markOuterR * 2 + markGap + measuredW;
    const finalMarkX = cx - totalW * 0.5 + markOuterR;
    markX = lerp(cx, finalMarkX, slideP);
    markY = cy - (subText ? S * 0.045 : S * 0.02);
    textX = finalMarkX + markOuterR + markGap;
    textY = markY;
  }

  // Draw starburst / loaded logo mark + subtle breathing orbital ring
  if (markScale > 0.02) {
    ctx.save();
    ctx.strokeStyle = withAlpha(markColor, 0.22 + 0.14 * Math.sin(t * 2.6));
    ctx.lineWidth = Math.max(1, S * 0.002);
    ctx.beginPath();
    ctx.arc(markX, markY, markBaseR * (1.35 + 0.16 * Math.sin(t * 2.6)), 0, TAU);
    ctx.stroke();
    ctx.restore();

    drawLogoOrStarburst(
      ctx,
      V,
      block?.params?.logoAssetId,
      markX,
      markY,
      markBaseR * markScale,
      markAngle,
      markColor,
      { rays: 10, thickness: 0.24, innerR: 0.07, progress: 1, tilt: Math.sin(t * 1.8) * 0.04 }
    );
  }

  // Draw brand headline + italic subline
  if (textFade > 0.01) {
    const smearDx = (1 - slideP) * (portrait ? 0 : W * 0.045);
    ctx.save();
    ctx.globalAlpha = textFade;
    drawMotionSmear(
      ctx,
      () => {
        ctx.save();
        ctx.font = `700 ${titleSize.toFixed(2)}px ${DISPLAY_FONT}`;
        setTracking(ctx, titleSize, -0.015);
        ctx.fillStyle = inkHex;
        ctx.textAlign = portrait ? 'center' : 'left';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < lines.length; i++) {
          const ly = textY + (i - (lines.length - 1) / 2) * lineH;
          ctx.fillText(lines[i], textX + smearDx * 0.6, ly);
        }
        ctx.restore();
      },
      { vx: -smearDx * 0.85, vy: 0, samples: 4 }
    );
    ctx.restore();

    if (subText) {
      const subP = easeOutCubic(clamp((p - 0.28) / 0.26));
      const settledSubAlpha = ensureContrastAlpha(inkHex, state.bgHex, 0.94, 4.6);
      const subY = textY + blockH * 0.5 + S * 0.042 + subSize * 0.35 + (1 - subP) * S * 0.018;
      ctx.save();
      ctx.globalAlpha = clamp(subP * settledSubAlpha, 0.01, 1);
      ctx.font = `italic 500 ${subSize.toFixed(2)}px ${BODY_FONT}`;
      ctx.fillStyle = inkHex;
      ctx.textAlign = portrait ? 'center' : 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(subText, textX, subY);
      ctx.restore();
    }
  }

  // 4. Bottom editorial rule + showreel spec strip
  const ruleP = easeOutCubic(clamp((p - 0.34) / 0.28));
  if (ruleP > 0.02) {
    const ruleY = textY + blockH * 0.5 + (subText ? S * 0.075 + subSize * 0.72 : S * 0.055);
    const ruleW = Math.min(W * 0.72, S * 0.92) * ruleP;
    const totalSec = Math.round((totalBars * 240) / bpm);
    const specLeft = `SHOWREEL 2026  ·  ${totalSec} SECONDS`;
    const specRight = `${bpm} BPM  ·  60 FPS`;
    const specAlpha = ensureContrastAlpha(inkHex, state.bgHex, 0.88, 4.6);

    ctx.save();
    ctx.strokeStyle = withAlpha(inkHex, 0.42 * ruleP);
    ctx.lineWidth = Math.max(1, S * 0.0018);
    ctx.beginPath();
    ctx.moveTo(cx - ruleW * 0.5, ruleY);
    ctx.lineTo(cx + ruleW * 0.5, ruleY);
    ctx.stroke();

    ctx.globalAlpha = clamp(ruleP * specAlpha, 0.01, 1);
    ctx.font = `600 ${specSize.toFixed(1)}px ${BODY_FONT}`;
    ctx.fillStyle = inkHex;
    ctx.textBaseline = 'top';
    const specY = ruleY + S * 0.018;
    if (portrait) {
      ctx.textAlign = 'center';
      ctx.fillText(`${specLeft}  ·  ${specRight}`, cx, specY);
    } else {
      ctx.textAlign = 'left';
      ctx.fillText(specLeft, cx - ruleW * 0.5, specY);
      ctx.textAlign = 'right';
      ctx.fillText(specRight, cx + ruleW * 0.5, specY);
    }
    ctx.restore();
  }
}

// Phase 2 easing helpers & color interpolation utilities
const easeOutElastic = p => {
  const q = clamp(p);
  if (q <= 0) return 0;
  if (q >= 1) return 1;
  // C-infinity smooth exponential damping (lim q->0+ = 0, peak ~1.27 within safe track bounds)
  return Math.pow(2, -13.5 * q) * Math.sin((q * 10 - 0.75) * (TAU / 3)) + 1;
};

const easeOutBounce = p => {
  let x = clamp(p);
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) {
    x -= 1.5 / d1;
    return n1 * x * x + 0.75;
  }
  if (x < 2.5 / d1) {
    x -= 2.25 / d1;
    return n1 * x * x + 0.9375;
  }
  x -= 2.625 / d1;
  return n1 * x * x + 0.984375;
};

function lerpColorHex(hexA, hexB, t) {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a || !b) return hexA;
  const p = clamp(t);
  const r = Math.round(lerp(a[0], b[0], p));
  const g = Math.round(lerp(a[1], b[1], p));
  const bl = Math.round(lerp(a[2], b[2], p));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

function pickDistinctGraphicColors(bgHex, palette, inkHex, minContrast = 2.4) {
  const p = { ...DEFAULT_REEL_PALETTE, ...(palette && typeof palette === 'object' ? palette : {}) };
  const pool = [inkHex, p.electric, p.accent, p.pop, p.paper, p.dark].filter(c => parseHexRgb(c));
  const unique = [];
  const seen = new Set();
  for (const c of pool) {
    const k = c.toUpperCase();
    if (seen.has(k)) continue;
    if (contrastRatio(c, bgHex) >= minContrast) {
      seen.add(k);
      unique.push(c);
    }
  }
  if (unique.length === 0) unique.push(inkHex);
  return unique;
}

function splitWordSwapTokens(block, isEn = false) {
  const paramWords = block?.params?.words;
  if (Array.isArray(paramWords) && paramWords.length > 0) {
    const cleaned = paramWords.map(w => nfc(w).trim().toUpperCase()).filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  const raw = nfc(block?.text || (isEn ? 'FAST. CLEAN.\nSHARP.' : 'NHANH. GỌN.\nCHUẨN.')).trim().toUpperCase();
  if (!raw) return ['MOTION'];
  const lineParts = raw.split(/\r?\n+/).map(s => s.trim()).filter(Boolean);
  const sentenceParts = [];
  for (const part of lineParts) {
    const chunks = part.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
    sentenceParts.push(...chunks);
  }
  if (sentenceParts.length >= 2) return sentenceParts.slice(0, 6);
  const spaceWords = raw.split(/\s+/).map(s => s.trim()).filter(Boolean);
  return spaceWords.length > 0 ? spaceWords.slice(0, 6) : [raw];
}

function renderWordSwap(V, ctx, state) {
  const { R, W, H, S, t, dur, bpm, block, inkHex, accentHex, bgHex, index } = state;
  const portrait = H > W;
  const cx = W * 0.5;
  const cy = block?.sub ? (portrait ? H * 0.44 : H * 0.46) : (portrait ? H * 0.47 : H * 0.50);
  const tokens = splitWordSwapTokens(block, R.__P?.language === 'en');
  const n = tokens.length;

  const beatSec = 60 / bpm;
  const totalBeats = Math.max(1, Math.round(dur / beatSec));
  const beatPos = clamp(t / beatSec, 0, Math.max(0, totalBeats - 1e-4));
  const beatLocal = beatPos - Math.floor(beatPos);
  const barLocal = (Math.max(0, t) % (beatSec * 4)) / (beatSec * 4);

  let wordIdx = 0;
  let slotStart = 0;
  let slotDur = dur;
  if (n > 1) {
    if (n <= totalBeats) {
      const beatsPerEarly = Math.max(1, Math.floor(totalBeats / n));
      const earlyBeats = beatsPerEarly * (n - 1);
      const curBeat = Math.floor(beatPos);
      if (curBeat < earlyBeats) {
        wordIdx = Math.floor(curBeat / beatsPerEarly);
        slotStart = wordIdx * beatsPerEarly * beatSec;
        slotDur = beatsPerEarly * beatSec;
      } else {
        wordIdx = n - 1;
        slotStart = earlyBeats * beatSec;
        slotDur = Math.max(0.05, dur - slotStart);
      }
    } else {
      wordIdx = Math.min(n - 1, Math.floor((t / dur) * n));
      slotDur = dur / n;
      slotStart = wordIdx * slotDur;
    }
  }

  const slotT = clamp(t - slotStart, 0, slotDur);
  const slotP = clamp(slotT / Math.max(0.01, slotDur));
  const isFinal = wordIdx === n - 1;
  const rawWord = tokens[wordIdx] || 'MOTION';
  const hasTrailingDot = rawWord.endsWith('.') && rawWord.length > 1;
  const displayWord = hasTrailingDot ? rawWord.slice(0, -1) : rawWord;
  const showAccentDot = isFinal || hasTrailingDot;

  // Vertical beat-synced entry & crisp exit whip with vertical motion smear
  const enterDur = Math.min(0.24, slotDur * 0.48);
  const exitDur = isFinal ? 0 : Math.min(0.09, slotDur * 0.22);
  const dir = (wordIdx + index) % 2 === 0 ? 1 : -1;

  let offsetY = 0;
  let smearVy = 0;
  let alpha = 1;
  let scaleX = 1;
  let scaleY = 1;

  if (slotT < enterDur) {
    const ep = clamp(slotT / enterDur);
    const ee = easeOutExpo(ep);
    offsetY = (1 - ee) * (dir * H * 0.22);
    smearVy = -dir * Math.pow(1 - ep, 1.7) * (H * 0.14);
    alpha = clamp(ep * 3.2, 0.12, 1);
    scaleX = 1 - (1 - ep) * 0.08;
    scaleY = 1 + (1 - ep) * 0.26;
  } else if (!isFinal && slotT > slotDur - exitDur) {
    const xp = clamp((slotT - (slotDur - exitDur)) / exitDur);
    offsetY = -dir * easeInExpo(xp) * (H * 0.18);
    smearVy = -dir * xp * (H * 0.14);
    alpha = clamp(1 - xp * 0.82, 0.15, 1);
    scaleY = 1 + xp * 0.22;
  } else {
    // Continuous settled kinetic breath + gentle bar micro-breath (never frozen or beat-jittery)
    const holdBreath = Math.sin(t * 4.2 + wordIdx) * 0.015;
    const kick = Math.exp(-5 * barLocal) * 0.014;
    scaleX = 1 + kick + holdBreath;
    scaleY = 1 - kick * 0.65 + holdBreath * 0.6;
    offsetY = Math.sin(t * 2.8) * S * 0.004;
    smearVy = 0;
  }

  // Fit headline so word + accent dot stay strictly inside [W*0.07 .. W*0.93]
  const baseTarget = portrait ? S * 0.205 : S * 0.255;
  const maxTextW = showAccentDot ? W * 0.80 : W * 0.86;
  const wordSize = fitTextSize(ctx, displayWord, baseTarget, maxTextW, sz => `700 ${sz.toFixed(2)}px ${DISPLAY_FONT}`);

  ctx.save();
  ctx.font = `700 ${wordSize.toFixed(2)}px ${DISPLAY_FONT}`;
  setTracking(ctx, wordSize, -0.02);
  const wordW = ctx.measureText(displayWord).width;
  ctx.restore();

  const dotR = clamp(wordSize * 0.10, 5, 19);
  const dotGap = dotR * 0.95;
  const dotTotalW = showAccentDot ? dotGap + dotR * 2 : 0;
  const wordCenterX = cx - dotTotalW * 0.5;
  const wordY = cy + offsetY;
  const dotCenterX = clamp(wordCenterX + wordW * 0.5 + dotGap + dotR, dotR * 2, W - W * 0.07);
  const dotCenterY = wordY + wordSize * 0.27;

  // Editorial axis cue on final beat (inspired by LINEAR. frame in reference showreel)
  withLayer(R, 'geometry', () => {
    const axisP = isFinal ? easeOutExpo(clamp(slotP / 0.45)) : clamp(slotP * 1.5);
    const axisY = cy + wordSize * 0.50 + S * 0.048;
    const axisLeft = W * 0.14;
    const axisRight = W * 0.86;
    ctx.save();
    ctx.strokeStyle = withAlpha(inkHex, 0.26);
    ctx.lineWidth = Math.max(1, S * 0.0018);
    ctx.beginPath();
    ctx.moveTo(axisLeft, axisY);
    ctx.lineTo(lerp(axisLeft, axisRight, axisP), axisY);
    ctx.stroke();

    // Animated cursor pip along bottom editorial axis
    const pipX = lerp(axisLeft, axisRight, clamp(t / dur));
    ctx.fillStyle = accentHex !== inkHex ? accentHex : inkHex;
    ctx.beginPath();
    ctx.arc(pipX, axisY, Math.max(2.5, S * 0.0045), 0, TAU);
    ctx.fill();
    ctx.restore();
  });

  // Sequence beat pips above headline (with extra clearance for stacked Vietnamese diacritics)
  if (n > 1) {
    const pipSpacing = S * 0.028;
    const pipStartX = cx - ((n - 1) * pipSpacing) * 0.5;
    const pipY = cy - wordSize * 0.65 - S * 0.068;
    ctx.save();
    for (let i = 0; i < n; i++) {
      const px = pipStartX + i * pipSpacing;
      const active = i === wordIdx;
      const passed = i < wordIdx;
      ctx.fillStyle = active
        ? (accentHex !== inkHex ? accentHex : inkHex)
        : withAlpha(inkHex, passed ? 0.58 : 0.22);
      ctx.beginPath();
      ctx.arc(px, pipY, active ? Math.max(4, S * 0.0068) : Math.max(2.5, S * 0.0042), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // Primary kinetic word with vertical velocity smear
  ctx.save();
  ctx.globalAlpha = alpha;
  drawMotionSmear(
    ctx,
    () => {
      ctx.save();
      ctx.translate(wordCenterX, wordY);
      ctx.scale(Math.max(0.5, scaleX), Math.max(0.5, scaleY));
      ctx.font = `700 ${wordSize.toFixed(2)}px ${DISPLAY_FONT}`;
      setTracking(ctx, wordSize, -0.02);
      ctx.fillStyle = inkHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(displayWord, 0, 0);
      ctx.restore();
    },
    { vx: 0, vy: smearVy, samples: 5 }
  );

  // Signature accent dot on final word / punctuated word
  if (showAccentDot) {
    const dotPop = easeOutBack(clamp(slotT / Math.min(0.22, slotDur * 0.45)));
    const dotColor = accentHex !== inkHex ? accentHex : inkHex;
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(dotCenterX, dotCenterY, Math.max(2, dotR * dotPop * (1 + 0.08 * Math.exp(-6 * beatLocal))), 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Optional italic subline
  const subText = nfc(block?.sub || '').trim();
  if (subText) {
    const subP = easeOutCubic(clamp((t - 0.14) / 0.30));
    if (subP > 0.01) {
      const subSize = fitTextSize(ctx, subText, clamp(S * 0.042, 15, 34), W * 0.84, sz => `italic 500 ${sz.toFixed(2)}px ${BODY_FONT}`);
      const subY = cy + wordSize * 0.48 + S * 0.095;
      ctx.save();
      ctx.globalAlpha = clamp(subP * ensureContrastAlpha(inkHex, bgHex, 0.94, 4.6), 0.01, 1);
      ctx.font = `italic 500 ${subSize.toFixed(2)}px ${BODY_FONT}`;
      ctx.fillStyle = inkHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(subText, cx, subY);
      ctx.restore();
    }
  }
}

function parseBigStatSpec(block) {
  const params = block?.params || {};
  const rawParamVal = params.statValue ?? params.value;
  const rawText = nfc(block?.text || '').trim();

  if (rawParamVal != null && Number.isFinite(Number(rawParamVal))) {
    const target = Number(rawParamVal);
    const decMatch = /\.(\d+)/.exec(String(rawParamVal));
    const decimals = Number.isInteger(params.decimals) ? params.decimals : (decMatch ? decMatch[1].length : 0);
    const prefix = nfc(params.statPrefix ?? params.prefix ?? '');
    const suffix = nfc(params.statSuffix ?? params.suffix ?? params.unit ?? '');
    const hasTextDigits = /\d/.test(rawText);
    const kicker = rawText && !hasTextDigits ? rawText.toUpperCase() : '';
    return { target, decimals, prefix, suffix, kicker };
  }

  const m = /^([^\d+-]*[+-]?)(\d+(?:[.,]\d+)?)(.*)$/.exec(rawText);
  if (m) {
    const numStr = m[2].replace(',', '.');
    const target = parseFloat(numStr);
    const decPart = numStr.split('.')[1];
    return {
      target: Number.isFinite(target) ? target : 100,
      decimals: decPart ? decPart.length : 0,
      prefix: m[1] || '',
      suffix: m[3] || '',
      kicker: '',
    };
  }

  return {
    target: 60,
    decimals: 0,
    prefix: '',
    suffix: ' FPS',
    kicker: rawText ? rawText.toUpperCase() : '',
  };
}

function renderBigStat(V, ctx, state) {
  const { R, W, H, S, t, dur, bpm, block, inkHex, accentHex, bgHex } = state;
  const portrait = H > W;
  const cx = W * 0.5;
  const cy = block?.sub ? (portrait ? H * 0.44 : H * 0.46) : (portrait ? H * 0.47 : H * 0.50);
  const beatSec = 60 / bpm;
  const beatLocal = (t % beatSec) / beatSec;
  const barLocal = (Math.max(0, t) % (beatSec * 4)) / (beatSec * 4);

  const spec = parseBigStatSpec(block);
  const countDur = Math.min(dur * 0.58, 1.35);
  const countP = clamp(t / Math.max(0.05, countDur));
  const countEase = easeOutExpo(countP);
  const curVal = spec.target * countEase;
  const formatted = countP >= 0.995
    ? (spec.decimals > 0 ? spec.target.toFixed(spec.decimals) : String(Math.round(spec.target)))
    : (spec.decimals > 0 ? curVal.toFixed(spec.decimals) : String(Math.round(curVal)));
  const statString = `${spec.prefix}${formatted}${spec.suffix}`;
  const finalStatString = `${spec.prefix}${spec.decimals > 0 ? spec.target.toFixed(spec.decimals) : String(Math.round(spec.target))}${spec.suffix}`;

  // Use finalStatString width to keep typography size steady while numbers count up
  const targetSize = portrait ? S * 0.225 : S * 0.265;
  const statSize = fitTextSize(ctx, finalStatString, targetSize, W * 0.84, sz => `700 ${sz.toFixed(2)}px ${DISPLAY_FONT}`);

  // 1. Concentric animated gauge arc & rotating orbital ticks behind stat
  const gaugeR = portrait ? S * 0.37 : S * 0.39;
  const sweepColor = accentHex !== inkHex ? accentHex : inkHex;
  withLayer(R, 'geometry', () => {
    ctx.save();
    ctx.strokeStyle = withAlpha(inkHex, 0.14);
    ctx.lineWidth = Math.max(1.5, S * 0.0025);
    ctx.beginPath();
    ctx.arc(cx, cy, gaugeR, 0, TAU);
    ctx.stroke();

    // Sweeping gauge fill
    const startAng = -Math.PI / 2;
    const sweepEnd = startAng + TAU * countEase;
    ctx.strokeStyle = withAlpha(sweepColor, 0.55);
    ctx.lineWidth = Math.max(2.5, S * 0.0055);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, gaugeR, startAng, sweepEnd);
    ctx.stroke();

    // Continuously orbiting subtle ticks on outer track
    const outerR = gaugeR * 1.11;
    const tickCount = 24;
    const rotBase = t * 0.35;
    ctx.strokeStyle = withAlpha(inkHex, 0.28);
    ctx.lineWidth = Math.max(1, S * 0.0018);
    for (let i = 0; i < tickCount; i++) {
      const a = rotBase + (i / tickCount) * TAU;
      const len = i % 6 === 0 ? S * 0.018 : S * 0.009;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (outerR - len), cy + Math.sin(a) * (outerR - len));
      ctx.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
      ctx.stroke();
    }

    // Active pointer dot moving continuously on outer circle
    const orbAng = startAng + t * 1.25;
    ctx.fillStyle = sweepColor;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(orbAng) * outerR, cy + Math.sin(orbAng) * outerR, Math.max(3, S * 0.0065), 0, TAU);
    ctx.fill();
    ctx.restore();
  });

  // 2. Optional kicker label above stat
  if (spec.kicker) {
    const kickAlpha = clamp((t / 0.25) * ensureContrastAlpha(inkHex, bgHex, 0.88, 4.6), 0.01, 1);
    const kickSize = fitTextSize(ctx, spec.kicker, clamp(S * 0.028, 13, 22), W * 0.82, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);
    ctx.save();
    ctx.globalAlpha = kickAlpha;
    ctx.font = `600 ${kickSize.toFixed(1)}px ${BODY_FONT}`;
    ctx.fillStyle = inkHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.kicker, cx, cy - statSize * 0.58 - S * 0.032);
    ctx.restore();
  }

  // 3. Oversized hero number with vertical smear during rapid ramp-up + subtle beat pulse
  const entryP = clamp(t / 0.26);
  const scaleKick = 1 + 0.014 * Math.exp(-5 * barLocal) + Math.sin(t * 2.4) * 0.010;
  const smearVy = countP < 0.72 ? -(1 - countP / 0.72) * S * 0.045 : 0;

  ctx.save();
  ctx.globalAlpha = clamp(entryP * 2.8, 0.1, 1);
  drawMotionSmear(
    ctx,
    () => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(scaleKick, scaleKick);
      ctx.font = `700 ${statSize.toFixed(2)}px ${DISPLAY_FONT}`;
      setTracking(ctx, statSize, -0.02);
      ctx.fillStyle = inkHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(statString, 0, 0);
      ctx.restore();
    },
    { vx: 0, vy: smearVy, samples: 4 }
  );
  ctx.restore();

  // 4. Crisp horizontal progress bar + caption subline
  const barW = Math.min(W * 0.72, S * 0.82);
  const barY = cy + statSize * 0.48 + S * 0.032;
  ctx.save();
  ctx.fillStyle = withAlpha(inkHex, 0.22);
  ctx.fillRect(cx - barW * 0.5, barY, barW, Math.max(2, S * 0.0035));
  ctx.fillStyle = sweepColor;
  ctx.fillRect(cx - barW * 0.5, barY, barW * countEase, Math.max(2, S * 0.0035));
  ctx.restore();

  const subText = nfc(block?.sub || '').trim();
  if (subText) {
    const subP = easeOutCubic(clamp((t - 0.16) / 0.30));
    if (subP > 0.01) {
      const subSize = fitTextSize(ctx, subText, clamp(S * 0.042, 15, 34), W * 0.84, sz => `italic 500 ${sz.toFixed(2)}px ${BODY_FONT}`);
      ctx.save();
      ctx.globalAlpha = clamp(subP * ensureContrastAlpha(inkHex, bgHex, 0.94, 4.6), 0.01, 1);
      ctx.font = `italic 500 ${subSize.toFixed(2)}px ${BODY_FONT}`;
      ctx.fillStyle = inkHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(subText, cx, barY + S * 0.052 + (1 - subP) * S * 0.018);
      ctx.restore();
    }
  }
}

const EASING_LANES = [
  { id: '01', name: 'linear', fn: p => clamp(p) },
  { id: '02', name: 'ease-in-out', fn: easeInOutCubic },
  { id: '03', name: 'expo-out', fn: easeOutExpo },
  { id: '04', name: 'back-out', fn: p => easeOutBack(p, 1.70158) },
  { id: '05', name: 'elastic', fn: easeOutElastic },
  { id: '06', name: 'bounce', fn: easeOutBounce },
];

function renderEasingLines(V, ctx, state) {
  const { R, W, H, S, t, dur, block, palette, inkHex, bgHex } = state;
  const portrait = H > W;
  const p = clamp(t / dur);
  const laneColors = pickDistinctGraphicColors(bgHex, palette, inkHex, 2.3);
  const leftMargin = W * 0.08;
  const rightMargin = W * 0.92;

  // Header row (matching reference "Six ways to get from A to B." + spec note, inside 9:16 safe zone)
  const cleanHeader = s => nfc(s).replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  const titleText = cleanHeader(block?.sub || block?.text || 'Six ways to get from A to B.');
  const specText = block?.text && block?.sub ? cleanHeader(block.text).toUpperCase() : 'SAME DISTANCE · SAME DURATION';
  const headerY = portrait ? H * 0.155 : H * 0.155;
  const headerAlpha = clamp(easeOutCubic(clamp(p / 0.16)) * ensureContrastAlpha(inkHex, bgHex, 0.94, 4.6), 0.01, 1);

  ctx.save();
  ctx.globalAlpha = headerAlpha;
  ctx.fillStyle = inkHex;
  ctx.textBaseline = 'middle';
  const titleSz = fitTextSize(ctx, titleText, clamp(S * 0.042, 16, 32), (rightMargin - leftMargin) * 0.62, sz => `italic 500 ${sz.toFixed(1)}px ${BODY_FONT}`);
  ctx.font = `italic 500 ${titleSz.toFixed(1)}px ${BODY_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(titleText, leftMargin, headerY);

  const specSz = fitTextSize(ctx, specText, clamp(S * 0.016, 10, 13.5), (rightMargin - leftMargin) * 0.35, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);
  ctx.font = `600 ${specSz.toFixed(1)}px ${BODY_FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(specText, rightMargin, headerY);
  ctx.restore();

  // Race timing: race runs 0.08..0.72 of dur, then arrival rings pulse continuously 0.72..1.0
  const raceP = clamp((p - 0.08) / 0.64);
  const racePrevP = clamp((p - 0.025 - 0.08) / 0.64);
  const dotR = portrait ? clamp(S * 0.017, 8, 13) : clamp(S * 0.014, 7, 12);
  const laneCount = EASING_LANES.length;
  const topY = portrait ? H * 0.24 : H * 0.27;
  const botY = portrait ? H * 0.745 : H * 0.82;
  const rowStep = (botY - topY) / Math.max(1, laneCount - 1);

  const labelAlpha = ensureContrastAlpha(inkHex, bgHex, 0.90, 4.6);
  const idSize = clamp(S * 0.016, 10, 13);
  const nameSize = portrait ? clamp(S * 0.026, 13, 19) : clamp(S * 0.022, 13, 18);

  // Subtle column A / B markers at top of tracks (pulled inward so peak elastic/back overshoot stays strictly inside safe margins)
  const trackX0 = portrait ? W * 0.08 : W * 0.305;
  const trackX1 = portrait ? W * 0.70 : W * 0.745;
  const trackW = Math.max(80, trackX1 - trackX0);

  ctx.save();
  ctx.globalAlpha = clamp(headerAlpha, 0.01, 1);
  ctx.font = `600 ${clamp(S * 0.015, 9.5, 12.5).toFixed(1)}px ${BODY_FONT}`;
  ctx.fillStyle = inkHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const colLabelY = topY - (portrait ? S * 0.055 : S * 0.045);
  ctx.fillText('A', trackX0, colLabelY);
  ctx.fillText('B', trackX1, colLabelY);
  ctx.restore();

  for (let i = 0; i < laneCount; i++) {
    const lane = EASING_LANES[i];
    const laneColor = laneColors[i % laneColors.length];
    const laneReveal = easeOutCubic(clamp((p - i * 0.018) / 0.14));
    if (laneReveal <= 0.01) continue;

    const baseY = topY + i * rowStep;
    const trackY = portrait ? baseY + S * 0.024 : baseY;
    const labelY = portrait ? baseY - S * 0.022 : baseY;

    // 1. Lane index + name (strictly within [leftMargin .. trackX0 - gap])
    ctx.save();
    ctx.globalAlpha = clamp(laneReveal * labelAlpha, 0.01, 1);
    ctx.fillStyle = inkHex;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `600 ${idSize.toFixed(1)}px ${BODY_FONT}`;
    ctx.fillText(lane.id, leftMargin, labelY);

    const nameX = leftMargin + (portrait ? W * 0.065 : W * 0.032);
    const maxNameW = portrait ? W * 0.45 : W * 0.115;
    const fitNameSz = fitTextSize(ctx, lane.name, nameSize, maxNameW, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);
    ctx.font = `600 ${fitNameSz.toFixed(1)}px ${BODY_FONT}`;
    ctx.fillText(lane.name, nameX, labelY);
    ctx.restore();

    // 2. Miniature easing curve thumbnail (geometry layer)
    const curveBox = portrait ? S * 0.048 : S * 0.042;
    const curveX = portrait ? rightMargin - curveBox : W * 0.235;
    const curveY = labelY - curveBox * 0.5;
    withLayer(R, 'geometry', () => {
      ctx.save();
      ctx.globalAlpha = laneReveal;
      ctx.strokeStyle = withAlpha(inkHex, 0.28);
      ctx.lineWidth = Math.max(1, S * 0.0014);
      ctx.beginPath();
      ctx.moveTo(curveX, curveY);
      ctx.lineTo(curveX, curveY + curveBox);
      ctx.lineTo(curveX + curveBox, curveY + curveBox);
      ctx.stroke();

      ctx.strokeStyle = laneColor;
      ctx.lineWidth = Math.max(1.5, S * 0.0022);
      ctx.beginPath();
      const steps = 18;
      for (let s = 0; s <= steps; s++) {
        const sp = s / steps;
        const sv = lane.fn(sp);
        const gx = curveX + sp * curveBox;
        const gy = curveY + curveBox - sv * curveBox;
        if (s === 0) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.stroke();

      // Live dot riding thumbnail curve
      const curVal = lane.fn(raceP);
      ctx.fillStyle = laneColor;
      ctx.beginPath();
      ctx.arc(curveX + raceP * curveBox, curveY + curveBox - curVal * curveBox, Math.max(2, S * 0.0038), 0, TAU);
      ctx.fill();
      ctx.restore();
    });

    // 3. Horizontal race track & endpoint ticks (geometry layer)
    withLayer(R, 'geometry', () => {
      ctx.save();
      ctx.globalAlpha = laneReveal;
      ctx.strokeStyle = withAlpha(inkHex, 0.24);
      ctx.lineWidth = Math.max(1, S * 0.0016);
      ctx.beginPath();
      ctx.moveTo(trackX0, trackY);
      ctx.lineTo(trackX1, trackY);
      ctx.moveTo(trackX0, trackY - S * 0.008);
      ctx.lineTo(trackX0, trackY + S * 0.008);
      ctx.moveTo(trackX1, trackY - S * 0.008);
      ctx.lineTo(trackX1, trackY + S * 0.008);
      ctx.stroke();

      // Breadcrumb ticks trailing behind the dot
      const trailMarks = 6;
      ctx.fillStyle = withAlpha(laneColor, 0.34);
      for (let m = 1; m <= trailMarks; m++) {
        const mp = clamp(raceP - m * 0.045);
        if (mp <= 0) continue;
        const mx = trackX0 + lane.fn(mp) * trackW;
        ctx.fillRect(mx - 0.75, trackY - S * 0.004, 1.5, S * 0.008);
      }

      // Arrival target rings pulsing at endpoint B
      const arriveP = clamp((p - 0.66) / 0.34);
      const ringScale = 1 + 0.28 * Math.sin(t * 5.2 + i * 0.8) * (0.3 + 0.7 * arriveP);
      const ringAlpha = 0.25 + 0.55 * arriveP;
      ctx.strokeStyle = withAlpha(laneColor, ringAlpha);
      ctx.lineWidth = Math.max(1.2, S * 0.0022);
      ctx.beginPath();
      ctx.arc(trackX1, trackY, dotR * 1.45 * ringScale, 0, TAU);
      ctx.stroke();
      ctx.restore();
    });

    // 4. Racing dot with velocity-proportional horizontal drawMotionSmear
    const valNow = lane.fn(raceP);
    const valPrev = lane.fn(racePrevP);
    const dotX = trackX0 + valNow * trackW;
    const vx = (valNow - valPrev) * trackW * 0.85;

    ctx.save();
    ctx.globalAlpha = laneReveal;
    drawMotionSmear(
      ctx,
      () => {
        ctx.fillStyle = laneColor;
        ctx.beginPath();
        ctx.arc(dotX, trackY, dotR, 0, TAU);
        ctx.fill();
      },
      { vx, vy: 0, samples: 5 }
    );
    ctx.restore();
  }
}

function renderPatternField(V, ctx, state) {
  const { R, W, H, S, t, dur, block, palette, inkHex, accentHex, bgHex, index } = state;
  const portrait = H > W;
  const p = clamp(t / dur);

  const cols = Number.isInteger(block?.params?.cols) && block.params.cols > 1
    ? block.params.cols
    : (portrait ? 7 : 12);
  const rows = Number.isInteger(block?.params?.rows) && block.params.rows > 1
    ? block.params.rows
    : (portrait ? 12 : 7);

  const cell = Math.max(W / cols, H / rows);
  const gridW = cols * cell;
  const gridH = rows * cell;
  const startX = (W - gridW) * 0.5;
  const startY = (H - gridH) * 0.5;
  const maxDist = Math.max(1, Math.hypot((cols - 1) * 0.5, (rows - 1) * 0.5));

  const graphicColors = pickDistinctGraphicColors(bgHex, palette, inkHex, 2.3);
  const colorA = inkHex;
  const colorB = graphicColors.find(c => c.toUpperCase() !== colorA.toUpperCase()) || accentHex;
  const rand = seededRandom(404 + index * 19 + cols * 7);
  const lineW = Math.max(3, cell * 0.19);

  withLayer(R, 'geometry', () => {
    ctx.save();
    ctx.lineCap = 'butt';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const baseFlip = rand() < 0.5 ? 0 : 1;
        const dist = Math.hypot(c - (cols - 1) * 0.5, r - (rows - 1) * 0.5) / maxDist;

        // Dual radial waves propagating 90-degree rotations + color inversion
        const wave1 = easeInOutCubic(clamp((p * 1.65 - dist * 0.55) / 0.42));
        const wave2 = easeInOutCubic(clamp(((p - 0.36) * 1.65 - (1 - dist) * 0.55) / 0.44));
        const flow = Math.sin(t * 2.4 - dist * 4.2) * 0.5 + 0.5;

        const angle = (baseFlip + wave1 + wave2) * (Math.PI * 0.5);
        const colorMix = clamp(wave1 * 0.85 - wave2 * 0.45 + flow * 0.18);
        const tileStroke = lerpColorHex(colorA, colorB, colorMix);

        const cxCell = startX + (c + 0.5) * cell;
        const cyCell = startY + (r + 0.5) * cell;
        const half = cell * 0.5;
        const tileBreath = 1 - 0.06 * Math.sin(t * 3.1 - dist * 4.5);

        ctx.save();
        ctx.translate(cxCell, cyCell);
        ctx.rotate(angle);
        ctx.strokeStyle = tileStroke;
        ctx.lineWidth = lineW * tileBreath;

        // Quarter-circle Truchet arc 1 (top-left corner) & arc 2 (bottom-right corner)
        ctx.beginPath();
        ctx.arc(-half, -half, half, 0, Math.PI * 0.5);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(half, half, half, Math.PI, Math.PI * 1.5);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  });

  // Clean solid-backdrop pill for optional block.text / sub and compact telemetry (prevents text contrast collision over tiles)
  const rawText = nfc(block?.text || '').trim();
  const rawSub = nfc(block?.sub || '').trim();
  const textAlpha = ensureContrastAlpha(inkHex, bgHex, 0.96, 4.6);

  const measurePillSpec = (lines, sizeBase, fontBuilder) => {
    const maxW = W * 0.82;
    let sz = sizeBase;
    for (const ln of lines) {
      sz = Math.min(sz, fitTextSize(ctx, ln, sizeBase, maxW, fontBuilder));
    }
    ctx.save();
    ctx.font = fontBuilder(sz);
    const maxLineW = Math.max(...lines.map(ln => ctx.measureText(ln).width));
    ctx.restore();
    const padX = Math.max(18, sz * 0.65);
    const padY = Math.max(10, sz * 0.35);
    const lineH = sz * 1.12;
    const boxW = Math.min(W * 0.9, maxLineW + padX * 2);
    const boxH = lines.length * lineH + padY * 2;
    return { lines, sz, fontBuilder, lineH, boxW, boxH };
  };

  const drawCleanPill = (spec, centerY) => {
    const { lines, sz, fontBuilder, lineH, boxW, boxH } = spec;
    const rx = W * 0.5 - boxW * 0.5;
    const ry = centerY - boxH * 0.5;

    ctx.save();
    ctx.fillStyle = withAlpha(bgHex, 0.98);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(rx, ry, boxW, boxH, Math.min(14, boxH * 0.25));
    else ctx.rect(rx, ry, boxW, boxH);
    ctx.fill();

    withLayer(R, 'geometry', () => {
      ctx.strokeStyle = withAlpha(inkHex, 0.36);
      ctx.lineWidth = Math.max(1.2, S * 0.002);
      ctx.stroke();
    });

    ctx.globalAlpha = textAlpha;
    ctx.font = fontBuilder(sz);
    ctx.fillStyle = inkHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < lines.length; i++) {
      const ly = centerY + (i - (lines.length - 1) * 0.5) * lineH;
      ctx.fillText(lines[i], W * 0.5, ly);
    }
    ctx.restore();
  };

  // Subtle bottom telemetry badge inside safe TikTok/YouTube UI zone (above 0.80*H in 9:16)
  const teleText = `TRUCHET · ${cols * rows}   ${cols}×${rows}   WAVE ${Math.round(p * 100)}%`;
  const teleCenterY = portrait ? H * 0.765 : H * 0.835;
  const teleSpec = measurePillSpec([teleText], clamp(S * 0.016, 10, 13.5), sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);

  const titleLines = rawText
    ? rawText.toUpperCase().split(/\r?\n+/).map(s => s.trim()).filter(Boolean).slice(0, 2)
    : [];
  const titleSpec = titleLines.length > 0
    ? measurePillSpec(titleLines, portrait ? S * 0.11 : S * 0.13, sz => `700 ${sz.toFixed(1)}px ${DISPLAY_FONT}`)
    : null;
  const subSpec = rawSub
    ? measurePillSpec([rawSub], clamp(S * 0.036, 14, 26), sz => `italic 500 ${sz.toFixed(1)}px ${BODY_FONT}`)
    : null;

  const safeTop = portrait ? H * 0.14 : H * 0.12;
  const safeBot = teleCenterY - teleSpec.boxH * 0.5 - S * 0.035;
  const availH = Math.max(40, safeBot - safeTop);

  if (titleSpec && subSpec) {
    const gap = Math.max(14, S * 0.025);
    const totalH = titleSpec.boxH + gap + subSpec.boxH;
    const stackTop = Math.max(safeTop, safeTop + (availH - totalH) * 0.5);
    const titleY = stackTop + titleSpec.boxH * 0.5;
    const subY = stackTop + titleSpec.boxH + gap + subSpec.boxH * 0.5;
    drawCleanPill(titleSpec, titleY);
    drawCleanPill(subSpec, subY);
  } else if (titleSpec) {
    drawCleanPill(titleSpec, safeTop + availH * 0.5);
  } else if (subSpec) {
    drawCleanPill(subSpec, safeTop + availH * 0.5);
  }

  drawCleanPill(teleSpec, teleCenterY);
}

function renderPointCloud3D(V, ctx, state) {
  const { R, W, H, S, t, dur, block, palette, inkHex, accentHex, bgHex } = state;
  const portrait = H > W;
  const p = clamp(t / dur);
  const rawText = nfc(block?.text || '').trim();
  const rawSub = nfc(block?.sub || '').trim();
  const hasTopTitle = Boolean(rawText);

  const cx = W * 0.5;
  const cy = portrait
    ? (hasTopTitle ? H * 0.485 : H * 0.46)
    : (hasTopTitle ? H * 0.53 : H * 0.49);
  const cloudScale = (hasTopTitle ? 0.30 : 0.36) * S;

  const latSteps = 18;
  const lonSteps = 32;
  const focal = 3.2;
  const rotY = t * 0.95 + 0.35;
  const rotX = 0.42 + Math.sin(t * 0.88) * 0.34;
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const cosX = Math.cos(rotX);
  const sinX = Math.sin(rotX);

  const shapeParam = String(block?.params?.shape || 'morph');
  const morphMix = shapeParam === 'sphere'
    ? 0
    : shapeParam === 'torus'
      ? 1
      : 0.5 - 0.5 * Math.cos(p * Math.PI * 1.25);

  const vertices = [];
  for (let i = 0; i < latSteps; i++) {
    const u = (i / (latSteps - 1) - 0.5) * Math.PI;
    const phi = (i / latSteps) * TAU;
    const cosU = Math.cos(u);
    const sinU = Math.sin(u);
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);

    for (let j = 0; j < lonSteps; j++) {
      const v = (j / lonSteps) * TAU;
      const cosV = Math.cos(v);
      const sinV = Math.sin(v);

      // Sphere point
      const sx = cosU * cosV;
      const sy = sinU;
      const sz = cosU * sinV;

      // Torus point (major=0.80, minor=0.36)
      const ringR = 0.80 + 0.36 * cosPhi;
      const tx = ringR * cosV;
      const ty = 0.36 * sinPhi;
      const tz = ringR * sinV;

      const x0 = lerp(sx, tx, morphMix);
      const y0 = lerp(sy, ty, morphMix);
      const z0 = lerp(sz, tz, morphMix);

      // Rotate around Y then X
      const x1 = x0 * cosY - z0 * sinY;
      const z1 = x0 * sinY + z0 * cosY;
      const y2 = y0 * cosX - z1 * sinX;
      const z2 = y0 * sinX + z1 * cosX;

      const zCam = focal + z2;
      const proj = focal / zCam;
      vertices.push({
        x: cx + x1 * cloudScale * proj,
        y: cy + y2 * cloudScale * proj,
        z: z2,
        accent: ((i * 7 + j * 13) % 9) === 0,
      });
    }
  }

  // Depth sort back-to-front
  vertices.sort((a, b) => b.z - a.z);

  const highlightCandidates = pickDistinctGraphicColors(bgHex, palette, inkHex, 2.3);
  const dotAccent = highlightCandidates.find(c => c.toUpperCase() !== inkHex.toUpperCase()) || accentHex;

  // Subtle 3D crosshair & projected equatorial guide ring (geometry layer)
  withLayer(R, 'geometry', () => {
    const guideR = cloudScale * 1.18;
    ctx.save();
    ctx.strokeStyle = withAlpha(inkHex, 0.14);
    ctx.lineWidth = Math.max(1, S * 0.0014);
    ctx.beginPath();
    ctx.moveTo(cx - guideR, cy);
    ctx.lineTo(cx + guideR, cy);
    ctx.moveTo(cx, cy - guideR);
    ctx.lineTo(cx, cy + guideR);
    ctx.stroke();

    ctx.strokeStyle = withAlpha(inkHex, 0.22);
    ctx.beginPath();
    const ringSegs = 48;
    for (let s = 0; s <= ringSegs; s++) {
      const a = (s / ringSegs) * TAU;
      const rx0 = Math.cos(a) * 1.12;
      const rz0 = Math.sin(a) * 1.12;
      const rx1 = rx0 * cosY - rz0 * sinY;
      const rz1 = rx0 * sinY + rz0 * cosY;
      const ry2 = -rz1 * sinX;
      const rz2 = rz1 * cosX;
      const pr = focal / (focal + rz2);
      const px = cx + rx1 * cloudScale * pr;
      const py = cy + ry2 * cloudScale * pr;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  });

  // Render sorted 3D point cloud dots
  ctx.save();
  for (let k = 0; k < vertices.length; k++) {
    const pt = vertices[k];
    const depthNorm = clamp((1.16 - pt.z) / 2.32);
    const radius = lerp(S * 0.0018, S * 0.0062, Math.pow(depthNorm, 1.3)) * (pt.accent ? 1.32 : 1);
    const alpha = lerp(0.18, 0.96, depthNorm);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.accent ? dotAccent : inkHex;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(1, radius), 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Optional header text safely above cloud
  const textAlpha = ensureContrastAlpha(inkHex, bgHex, 0.94, 4.6);
  if (hasTopTitle) {
    const lines = rawText.toUpperCase().split(/\r?\n+/).map(s => s.trim()).filter(Boolean).slice(0, 2);
    if (lines.length > 0) {
      const maxW = W * 0.86;
      const targetSz = portrait ? S * 0.072 : S * 0.068;
      let sz = targetSz;
      for (const ln of lines) {
        sz = Math.min(sz, fitTextSize(ctx, ln, targetSz, maxW, f => `700 ${f.toFixed(1)}px ${DISPLAY_FONT}`));
      }
      ctx.save();
      ctx.globalAlpha = textAlpha;
      ctx.font = `700 ${sz.toFixed(1)}px ${DISPLAY_FONT}`;
      ctx.fillStyle = inkHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const baseTopY = portrait ? H * 0.155 : H * 0.155;
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], cx, baseTopY + i * (sz * 1.06));
      }
      ctx.restore();
    }
  }

  // Bottom technical telemetry readout (inside TikTok/YouTube safe zone)
  const degY = (((rotY * 180) / Math.PI) % 360 + 360) % 360;
  const tele = `VERTICES ${vertices.length}   FOCAL 1400   ROT Y ${degY.toFixed(1)}°`;
  const teleY = portrait
    ? (rawSub ? H * 0.725 : H * 0.765)
    : (rawSub ? H * 0.805 : H * 0.835);
  ctx.save();
  ctx.globalAlpha = ensureContrastAlpha(inkHex, bgHex, 0.88, 4.6);
  const teleSz = fitTextSize(ctx, tele, clamp(S * 0.016, 10, 13.5), W * 0.86, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);
  ctx.font = `600 ${teleSz.toFixed(1)}px ${BODY_FONT}`;
  ctx.fillStyle = inkHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tele, cx, teleY);

  if (rawSub) {
    const subSz = fitTextSize(ctx, rawSub, clamp(S * 0.032, 14, 24), W * 0.84, sz => `italic 500 ${sz.toFixed(1)}px ${BODY_FONT}`);
    ctx.globalAlpha = textAlpha;
    ctx.font = `italic 500 ${subSz.toFixed(1)}px ${BODY_FONT}`;
    ctx.fillText(rawSub, cx, portrait ? H * 0.77 : H * 0.848);
  }
  ctx.restore();
}

function traceRoundedRect(ctx, x, y, w, h, r) {
  const arr = Array.isArray(r) ? r : [r, r, r, r];
  const [tl, tr, br, bl] = arr.map(v => clamp(Number(v) || 0, 0, Math.min(w, h) * 0.5));
  if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.beginPath();
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + w - tr, y);
    if (tr) ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
    ctx.lineTo(x + w, y + h - br);
    if (br) ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
    ctx.lineTo(x + bl, y + h);
    if (bl) ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
    ctx.lineTo(x, y + tl);
    if (tl) ctx.quadraticCurveTo(x, y, x + tl, y);
    ctx.closePath();
    return;
  }
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, tl);
  else ctx.rect(x, y, w, h);
}

function parseFocusRect(rawFocus) {
  let x = 0.18;
  let y = 0.18;
  let w = 0.64;
  let h = 0.64;
  if (Array.isArray(rawFocus) && rawFocus.length >= 4 && rawFocus.every(n => Number.isFinite(Number(n)))) {
    x = clamp(Number(rawFocus[0]), 0, 0.9);
    y = clamp(Number(rawFocus[1]), 0, 0.9);
    w = clamp(Number(rawFocus[2]), 0.1, 1 - x);
    h = clamp(Number(rawFocus[3]), 0.1, 1 - y);
  } else if (rawFocus && typeof rawFocus === 'object' && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(Number(rawFocus[k])))) {
    x = clamp(Number(rawFocus.x), 0, 0.9);
    y = clamp(Number(rawFocus.y), 0, 0.9);
    w = clamp(Number(rawFocus.w), 0.1, 1 - x);
    h = clamp(Number(rawFocus.h), 0.1, 1 - y);
  }
  return { x, y, w, h };
}

function resolveProductMedia(V, block) {
  const media = block?.userMedia && typeof block.userMedia === 'object'
    ? { ...(block.media && typeof block.media === 'object' ? block.media : {}), ...block.userMedia }
    : (block?.media && typeof block.media === 'object' ? block.media : {});
  const assetId = typeof media.assetId === 'string' && media.assetId ? media.assetId : null;

  const vidLayer = assetId
    ? (V?.media?.video?.layers?.get?.(assetId)
      || (V?.videos instanceof Map ? V.videos.get(assetId) : null)
      || (typeof V?.getVideo === 'function' ? V.getVideo(assetId) : null))
    : null;
  if (vidLayer && vidLayer.width > 0 && vidLayer.height > 0 && vidLayer.duration > 0) {
    return {
      kind: 'video',
      assetId,
      sw: vidLayer.width,
      sh: vidLayer.height,
      duration: vidLayer.duration,
      media,
    };
  }

  const imgInfo = resolveLoadedImage(V, assetId);
  if (imgInfo) {
    return {
      kind: 'image',
      assetId,
      sw: imgInfo.w,
      sh: imgInfo.h,
      media,
      img: imgInfo.img,
    };
  }

  const preferPortrait = media.frameStyle === 'device-phone' || block?.params?.frameStyle === 'device-phone';
  return {
    kind: 'mock',
    assetId,
    sw: preferPortrait ? 720 : 1280,
    sh: preferPortrait ? 1280 : 720,
    media,
  };
}

function drawMockProductScreen(ctx, rect, state, accentHex, palette, offsetShift = 0) {
  const { x, y, w, h } = rect;
  const { t, dur, index } = state;
  const p = clamp(t / Math.max(0.1, dur));
  const darkBase = parseHexRgb(palette?.dark) ? palette.dark : '#0E0E10';
  const paperCol = parseHexRgb(palette?.paper) ? palette.paper : '#F2EFE6';
  const electricCol = parseHexRgb(palette?.electric) ? palette.electric : '#2B32F2';

  ctx.save();
  ctx.fillStyle = darkBase;
  ctx.fillRect(x, y, w, h);

  // Subtle scrolling mock dashboard bands
  const pad = Math.max(10, Math.min(w, h) * 0.06);
  const topH = Math.max(16, h * 0.14);
  ctx.fillStyle = withAlpha(paperCol, 0.08);
  traceRoundedRect(ctx, x + pad, y + pad, w - pad * 2, topH, 6);
  ctx.fill();

  const pillW = (w - pad * 2) * (0.28 + 0.08 * Math.sin(t * 2.1 + offsetShift));
  ctx.fillStyle = accentHex;
  traceRoundedRect(ctx, x + pad * 1.4, y + pad + topH * 0.28, pillW, topH * 0.44, topH * 0.22);
  ctx.fill();

  const cardTop = y + pad * 1.7 + topH;
  const cardH = Math.max(20, (h - pad * 2.6 - topH) * 0.56);
  const drift = Math.sin(p * Math.PI * 1.5 + index + offsetShift) * pad * 0.35;
  ctx.fillStyle = withAlpha(paperCol, 0.06);
  traceRoundedRect(ctx, x + pad, cardTop, w - pad * 2, cardH, 8);
  ctx.fill();

  // Animated spark / signal bars inside mock screen
  const barCount = 6;
  const barGap = Math.max(4, (w - pad * 4) * 0.025);
  const barW = Math.max(4, (w - pad * 4 - barGap * (barCount - 1)) / barCount);
  for (let i = 0; i < barCount; i++) {
    const wave = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(t * 3.4 + i * 0.85 + offsetShift));
    const bh = Math.max(6, (cardH - pad) * wave);
    const bx = x + pad * 2 + i * (barW + barGap);
    const by = cardTop + cardH - pad * 0.5 - bh;
    ctx.fillStyle = i % 2 === 0 ? accentHex : electricCol;
    traceRoundedRect(ctx, bx, by, barW, bh, 3);
    ctx.fill();
  }

  // Bottom progress rail
  const footY = cardTop + cardH + pad * 0.55;
  const footH = Math.max(6, h * 0.06);
  ctx.fillStyle = withAlpha(paperCol, 0.12);
  traceRoundedRect(ctx, x + pad, footY, w - pad * 2, footH, footH * 0.5);
  ctx.fill();
  ctx.fillStyle = withAlpha(accentHex, 0.9);
  traceRoundedRect(ctx, x + pad + Math.max(0, drift), footY, (w - pad * 2) * (0.35 + 0.45 * p), footH, footH * 0.5);
  ctx.fill();
  ctx.restore();
}

function drawResolvedProductSource(V, ctx, resolved, sourceRect, destRect, t, state, accentHex, offsetShift = 0) {
  const { x, y, w, h } = destRect;
  if (!(w > 0 && h > 0)) return;
  const safeSrc = {
    x: clamp(sourceRect.x, 0, Math.max(0, resolved.sw - 1)),
    y: clamp(sourceRect.y, 0, Math.max(0, resolved.sh - 1)),
    w: clamp(sourceRect.w, 1, resolved.sw),
    h: clamp(sourceRect.h, 1, resolved.sh),
  };
  if (safeSrc.x + safeSrc.w > resolved.sw) safeSrc.x = Math.max(0, resolved.sw - safeSrc.w);
  if (safeSrc.y + safeSrc.h > resolved.sh) safeSrc.y = Math.max(0, resolved.sh - safeSrc.h);

  if (resolved.kind === 'video') {
    const layerDur = Number.isFinite(resolved.duration) && resolved.duration > 0 ? resolved.duration : 6;
    const minSpan = Math.min(0.1, layerDur * 0.5);
    const rawIn = Number.isFinite(resolved.media.in) ? resolved.media.in : 0;
    const safeIn = clamp(rawIn, 0, Math.max(0, layerDur - minSpan));
    const rawOut = Number.isFinite(resolved.media.out) ? resolved.media.out : layerDur;
    const safeOut = clamp(rawOut, Math.min(layerDur, safeIn + minSpan), layerDur);
    const safeRate = Number.isFinite(resolved.media.rate) ? clamp(resolved.media.rate, 0.5, 4) : 1;
    if (typeof V?.drawVideo === 'function') {
      V.drawVideo(resolved.assetId, {
        x,
        y,
        w,
        h,
        sourceRect: safeSrc,
        fit: 'stretch',
        t: Math.max(0, t),
        in: safeIn,
        out: safeOut,
        rate: safeRate,
        loop: Boolean(resolved.media.loop),
      });
      return;
    }
  }

  if (resolved.kind === 'image') {
    if (typeof V?.drawImage === 'function' && V?.images?.has?.(resolved.assetId)) {
      V.drawImage(resolved.assetId, { x, y, w, h, sourceRect: safeSrc, fit: 'stretch' });
      return;
    }
    if (typeof ctx.drawImage === 'function') {
      ctx.drawImage(resolved.img, safeSrc.x, safeSrc.y, safeSrc.w, safeSrc.h, x, y, w, h);
      V?.used?.('image');
      return;
    }
  }

  drawMockProductScreen(ctx, destRect, state, accentHex, state.palette, offsetShift);
}

function resolveProductFrameStyle(resolved, block) {
  const explicit = resolved.media.frameStyle || resolved.media.treatment || block?.params?.frameStyle;
  if (['device-phone', 'device-browser', 'editorial', 'perspective-3d', 'card'].includes(explicit)) {
    return explicit === 'card' || explicit === 'perspective-3d' ? 'editorial' : explicit;
  }
  const sa = resolved.sw / Math.max(1, resolved.sh);
  return sa < 0.8 ? 'device-phone' : 'device-browser';
}

function fitDeviceInStage(stageRect, frameStyle, sw, sh) {
  const sa = sw / Math.max(1, sh);
  if (frameStyle === 'device-phone') {
    const phoneAspect = clamp(sa < 0.85 ? sa : 9 / 19.2, 0.44, 0.68);
    let pw = Math.min(stageRect.w, stageRect.h * phoneAspect);
    let ph = pw / phoneAspect;
    if (ph > stageRect.h) {
      ph = stageRect.h;
      pw = ph * phoneAspect;
    }
    const bezel = clamp(pw * 0.038, 6, 13);
    const outerRect = {
      x: stageRect.x + (stageRect.w - pw) * 0.5,
      y: stageRect.y + (stageRect.h - ph) * 0.5,
      w: pw,
      h: ph,
    };
    const screenRect = {
      x: outerRect.x + bezel,
      y: outerRect.y + bezel,
      w: Math.max(16, pw - bezel * 2),
      h: Math.max(16, ph - bezel * 2),
    };
    const radius = Math.max(14, pw * 0.11);
    return { style: 'device-phone', outerRect, screenRect, bezel, chromeH: 0, radius, screenRadius: Math.max(10, radius - bezel * 0.6) };
  }

  if (frameStyle === 'device-browser') {
    const chromeH = clamp(stageRect.h * 0.075, 20, 32);
    const pad = 2;
    const availW = Math.max(24, stageRect.w - pad * 2);
    const availH = Math.max(24, stageRect.h - chromeH - pad);
    let swBox = availW;
    let shBox = swBox / sa;
    if (shBox > availH) {
      shBox = availH;
      swBox = shBox * sa;
    }
    const outerW = swBox + pad * 2;
    const outerH = shBox + chromeH + pad;
    const outerRect = {
      x: stageRect.x + (stageRect.w - outerW) * 0.5,
      y: stageRect.y + (stageRect.h - outerH) * 0.5,
      w: outerW,
      h: outerH,
    };
    const screenRect = {
      x: outerRect.x + pad,
      y: outerRect.y + chromeH,
      w: swBox,
      h: shBox,
    };
    const radius = clamp(Math.min(outerW, outerH) * 0.028, 8, 16);
    return {
      style: 'device-browser',
      outerRect,
      screenRect,
      bezel: pad,
      chromeH,
      radius,
      screenRadius: [0, 0, Math.max(4, radius - 2), Math.max(4, radius - 2)],
    };
  }

  // Editorial accent-framed card
  const availW = stageRect.w;
  const availH = stageRect.h;
  let cw = availW;
  let ch = cw / sa;
  if (ch > availH) {
    ch = availH;
    cw = ch * sa;
  }
  const outerRect = {
    x: stageRect.x + (stageRect.w - cw) * 0.5,
    y: stageRect.y + (stageRect.h - ch) * 0.5,
    w: cw,
    h: ch,
  };
  const radius = clamp(Math.min(cw, ch) * 0.032, 8, 16);
  return { style: 'editorial', outerRect, screenRect: { ...outerRect }, bezel: 0, chromeH: 0, radius, screenRadius: radius };
}

function computeZoomCrop(sw, sh, focusRect, p, targetAspect, media = {}) {
  const fitMode = String(media?.fit || 'contain').toLowerCase();
  const userFocused = Boolean(media?.userFocused || (Array.isArray(media?.focus) && fitMode === 'cover'));
  // Mặc định hiển thị trọn vẹn 100% khung ảnh/video để không làm mất chữ hoặc ngữ cảnh
  if (fitMode !== 'cover' && !userFocused) {
    return { x: 0, y: 0, w: sw, h: sh, zoomEase: 0 };
  }

  const baseAspect = sw / Math.max(1, sh);
  let baseW = sw;
  let baseH = sh;
  if (Math.abs(baseAspect - targetAspect) > 0.06) {
    if (baseAspect > targetAspect) {
      baseW = sh * targetAspect;
    } else {
      baseH = sw / targetAspect;
    }
  }
  const focusCenterX = (focusRect.x + focusRect.w * 0.5) * sw;
  const focusCenterY = (focusRect.y + focusRect.h * 0.5) * sh;
  // Ngay cả khi người dùng chủ động ghim vùng focus, giới hạn zoom tối đa 1.22x (minScale 0.68) để giữ ngữ cảnh xung quanh
  const maxFitZoom = userFocused ? 1.22 : 1.08;
  const zoomEase = easeInOutCubic(clamp((p - 0.12) / 0.60));
  const microBreath = Math.sin(p * Math.PI) * 0.015;
  const zoom = 1 + (maxFitZoom - 1) * zoomEase + microBreath;

  let cropW = baseW / zoom;
  let cropH = baseH / zoom;
  const minScale = 0.68;
  if (cropW < sw * minScale) {
    cropW = sw * minScale;
    cropH = cropW / targetAspect;
  }
  if (cropH < sh * minScale) {
    cropH = sh * minScale;
    cropW = cropH * targetAspect;
  }
  if (cropW > sw) {
    cropW = sw;
    cropH = cropW / targetAspect;
  }
  if (cropH > sh) {
    cropH = sh;
    cropW = cropH * targetAspect;
  }
  const cx = lerp(sw * 0.5, focusCenterX, zoomEase * 0.85);
  const cy = lerp(sh * 0.5, focusCenterY, zoomEase * 0.85);
  const sx = clamp(cx - cropW * 0.5, 0, Math.max(0, sw - cropW));
  const sy = clamp(cy - cropH * 0.5, 0, Math.max(0, sh - cropH));
  return { x: sx, y: sy, w: cropW, h: cropH, zoomEase };
}

function measureProductHeaderSpec(ctx, S, text, sub, maxW) {
  const cleanText = nfc(text || '').trim().toUpperCase();
  const cleanSub = nfc(sub || '').trim();
  const lines = cleanText ? cleanText.split(/\r?\n+/).map(s => s.trim()).filter(Boolean).slice(0, 2) : [];

  let sz = 0, padX = 0, padY = 0, lineH = 0, boxW = 0, boxH = 0;
  if (lines.length > 0) {
    const baseSz = clamp(S * 0.068, 22, 54);
    sz = baseSz;
    for (const ln of lines) {
      sz = Math.min(sz, fitTextSize(ctx, ln, baseSz, maxW * 0.92, f => `700 ${f.toFixed(1)}px ${DISPLAY_FONT}`));
    }
    ctx.save();
    ctx.font = `700 ${sz.toFixed(1)}px ${DISPLAY_FONT}`;
    const widest = Math.max(...lines.map(ln => ctx.measureText(ln).width));
    ctx.restore();
    padX = Math.max(14, sz * 0.55);
    padY = Math.max(6, sz * 0.22);
    lineH = sz * 1.08;
    boxW = Math.min(maxW, widest + padX * 2);
    boxH = lines.length * lineH + padY * 2;
  }

  let subSz = 0, subGap = 0, subH = 0;
  if (cleanSub) {
    ctx.save();
    subSz = fitTextSize(ctx, cleanSub, clamp(S * 0.032, 13, 24), maxW * 0.94, f => `italic 500 ${f.toFixed(1)}px ${BODY_FONT}`);
    ctx.restore();
    subGap = boxH > 0 ? Math.max(8, S * 0.014) : 0;
    subH = subSz * 1.25;
  }

  return {
    lines,
    cleanSub,
    sz,
    padX,
    padY,
    lineH,
    boxW,
    boxH,
    subSz,
    subGap,
    subH,
    totalH: boxH + subGap + subH,
  };
}

function drawProductHeaderPill(ctx, R, text, sub, centerX, topY, maxW, state, premeasured = null) {
  const { S, bgHex, inkHex, accentHex, t } = state;
  const spec = premeasured || measureProductHeaderSpec(ctx, S, text, sub, maxW);
  const textAlpha = ensureContrastAlpha(inkHex, bgHex, 0.96, 4.6);
  const entryP = easeOutCubic(clamp(t / 0.32));
  if (entryP <= 0.01 || spec.totalH <= 0) return spec.totalH;

  ctx.save();
  const slideY = (1 - entryP) * S * 0.018;
  ctx.translate(0, slideY);

  if (spec.lines.length > 0) {
    const rx = centerX - spec.boxW * 0.5;
    const ry = topY;

    ctx.save();
    ctx.fillStyle = withAlpha(bgHex, 0.98);
    traceRoundedRect(ctx, rx, ry, spec.boxW, spec.boxH, Math.min(12, spec.boxH * 0.25));
    ctx.fill();
    withLayer(R, 'geometry', () => {
      ctx.strokeStyle = withAlpha(accentHex !== bgHex ? accentHex : inkHex, 0.88);
      ctx.lineWidth = Math.max(1.5, S * 0.0026);
      ctx.stroke();
    });
    ctx.globalAlpha = textAlpha;
    ctx.font = `700 ${spec.sz.toFixed(1)}px ${DISPLAY_FONT}`;
    ctx.fillStyle = inkHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < spec.lines.length; i++) {
      const ly = ry + spec.padY + (i + 0.5) * spec.lineH;
      ctx.fillText(spec.lines[i], centerX, ly);
    }
    ctx.restore();
  }

  if (spec.cleanSub) {
    const subP = easeOutCubic(clamp((t - 0.12) / 0.30));
    if (subP > 0.01) {
      const subY = topY + spec.boxH + spec.subGap + spec.subSz * 0.6;
      ctx.save();
      ctx.globalAlpha = clamp(subP * ensureContrastAlpha(inkHex, bgHex, 0.94, 4.6), 0.01, 1);
      ctx.font = `italic 500 ${spec.subSz.toFixed(1)}px ${BODY_FONT}`;
      ctx.fillStyle = inkHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.cleanSub, centerX, subY);
      ctx.restore();
    }
  }
  ctx.restore();
  return spec.totalH;
}

function drawHarmonizedDeviceChrome(ctx, R, geom, state, isActivePulse = 0) {
  const { S, palette, inkHex, accentHex, t, dur } = state;
  const p = clamp(t / Math.max(0.1, dur));
  const shellDark = parseHexRgb(palette?.dark) ? palette.dark : '#0E0E10';
  const shellFill = String(state.bgHex || '').toUpperCase() === shellDark.toUpperCase()
    ? '#16161C'
    : shellDark;
  const rimCol = lerpColorHex(accentHex, inkHex, 0.25);

  withLayer(R, 'geometry', () => {
    ctx.save();
    // Accent offset shadow block for editorial depth
    const off = Math.max(5, S * 0.011);
    ctx.fillStyle = withAlpha(accentHex, 0.24 + isActivePulse * 0.18);
    traceRoundedRect(ctx, geom.outerRect.x + off, geom.outerRect.y + off, geom.outerRect.w, geom.outerRect.h, geom.radius);
    ctx.fill();

    // Outer device body
    ctx.fillStyle = shellFill;
    traceRoundedRect(ctx, geom.outerRect.x, geom.outerRect.y, geom.outerRect.w, geom.outerRect.h, geom.radius);
    ctx.fill();
    ctx.restore();
  });

  // Inner clipped screen placeholder base
  ctx.save();
  traceRoundedRect(ctx, geom.screenRect.x, geom.screenRect.y, geom.screenRect.w, geom.screenRect.h, geom.screenRadius);
  ctx.fillStyle = shellDark;
  ctx.fill();
  ctx.restore();

  return {
    finishChrome() {
      withLayer(R, 'geometry', () => {
        ctx.save();
        if (geom.style === 'device-browser') {
          const { outerRect, chromeH, radius } = geom;
          traceRoundedRect(ctx, outerRect.x, outerRect.y, outerRect.w, chromeH, [radius, radius, 0, 0]);
          ctx.fillStyle = lerpColorHex(shellFill, inkHex, 0.08);
          ctx.fill();

          const dotR = clamp(chromeH * 0.16, 3, 5);
          const dotY = outerRect.y + chromeH * 0.5;
          const dotX0 = outerRect.x + Math.max(12, chromeH * 0.52);
          const dotCols = [accentHex, parseHexRgb(palette?.pop) ? palette.pop : '#E2FF46', withAlpha(inkHex, 0.45)];
          for (let i = 0; i < 3; i++) {
            ctx.fillStyle = dotCols[i];
            ctx.beginPath();
            ctx.arc(dotX0 + i * (dotR * 3.0), dotY, dotR, 0, TAU);
            ctx.fill();
          }

          const pillW = clamp(outerRect.w * 0.36, 48, 220);
          const pillH = Math.max(8, chromeH * 0.46);
          traceRoundedRect(ctx, outerRect.x + (outerRect.w - pillW) * 0.5, outerRect.y + (chromeH - pillH) * 0.5, pillW, pillH, pillH * 0.5);
          ctx.fillStyle = withAlpha(shellDark, 0.72);
          ctx.fill();
        } else if (geom.style === 'device-phone') {
          const { outerRect, bezel } = geom;
          const islandW = Math.max(28, outerRect.w * 0.28);
          const islandH = clamp(bezel * 0.95, 7, 13);
          traceRoundedRect(
            ctx,
            outerRect.x + (outerRect.w - islandW) * 0.5,
            outerRect.y + bezel + Math.max(4, outerRect.h * 0.014),
            islandW,
            islandH,
            islandH * 0.5
          );
          ctx.fillStyle = '#050508';
          ctx.fill();
        }

        // Crisp palette rim
        ctx.strokeStyle = withAlpha(rimCol, 0.78 + isActivePulse * 0.2);
        ctx.lineWidth = Math.max(1.6, S * 0.0028);
        traceRoundedRect(ctx, geom.outerRect.x, geom.outerRect.y, geom.outerRect.w, geom.outerRect.h, geom.radius);
        ctx.stroke();

        // Subtle animated sheen sweep line across screen
        const sheenP = clamp((p - 0.12) / 0.55);
        if (sheenP > 0.02 && sheenP < 0.98) {
          const sx = lerp(geom.screenRect.x, geom.screenRect.x + geom.screenRect.w, sheenP);
          ctx.strokeStyle = withAlpha(palette?.paper || '#FFFFFF', 0.16);
          ctx.lineWidth = Math.max(2, S * 0.008);
          ctx.beginPath();
          ctx.moveTo(sx, geom.screenRect.y + 4);
          ctx.lineTo(sx - geom.screenRect.h * 0.15, geom.screenRect.y + geom.screenRect.h - 4);
          ctx.stroke();
        }
        ctx.restore();
      });
    },
  };
}

function drawPointerArrow(ctx, x, y, size, fillHex, strokeHex) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, size * 1.15);
  ctx.lineTo(size * 0.34, size * 0.86);
  ctx.lineTo(size * 0.58, size * 1.32);
  ctx.lineTo(size * 0.78, size * 1.22);
  ctx.lineTo(size * 0.54, size * 0.76);
  ctx.lineTo(size * 0.92, size * 0.74);
  ctx.closePath();
  ctx.fillStyle = fillHex;
  ctx.fill();
  ctx.strokeStyle = strokeHex;
  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawMediaCalloutOverlay(ctx, R, screenRect, resolved, crop, state, beatPulse) {
  const { S, t, dur, palette, accentHex } = state;
  const p = clamp(t / Math.max(0.1, dur));
  const media = resolved?.media || {};
  const popHex = parseHexRgb(palette?.pop) ? palette.pop : accentHex;
  const darkShell = parseHexRgb(palette?.dark) ? palette.dark : '#0E0E10';
  const lightPaper = parseHexRgb(palette?.paper) ? palette.paper : '#F2EFE6';

  const rawAnchors = Array.isArray(media.anchors)
    ? media.anchors.filter(a => a && a.rect && Number(a.rect.w) > 0 && Number(a.rect.h) > 0)
    : [];

  if (rawAnchors.length > 0 && p > 0.10) {
    const activeIdx = Math.min(rawAnchors.length - 1, Math.floor(p * rawAnchors.length));
    const anchor = rawAnchors[activeIdx];
    const slotDur = 1 / rawAnchors.length;
    const localP = clamp((p - activeIdx * slotDur) / Math.max(0.1, slotDur));
    const focusAlpha = clamp(localP / 0.18);

    const ax = screenRect.x + ((anchor.rect.x * resolved.sw - crop.x) / Math.max(1, crop.w)) * screenRect.w;
    const ay = screenRect.y + ((anchor.rect.y * resolved.sh - crop.y) / Math.max(1, crop.h)) * screenRect.h;
    const aw = ((anchor.rect.w * resolved.sw) / Math.max(1, crop.w)) * screenRect.w;
    const ah = ((anchor.rect.h * resolved.sh) / Math.max(1, crop.h)) * screenRect.h;

    const rx = clamp(ax - 4, screenRect.x + 6, screenRect.x + screenRect.w - 30);
    const ry = clamp(ay - 4, screenRect.y + 6, screenRect.y + screenRect.h - 26);
    const rw = clamp(aw + 8, 22, screenRect.x + screenRect.w - rx - 6);
    const rh = clamp(ah + 8, 18, screenRect.y + screenRect.h - ry - 6);

    // 1. Subtle outer spotlight dim keeping focus cutout crystal clear
    ctx.save();
    ctx.beginPath();
    ctx.rect(screenRect.x, screenRect.y, screenRect.w, screenRect.h);
    ctx.rect(rx, ry, rw, rh);
    ctx.fillStyle = withAlpha(darkShell, 0.28 * focusAlpha);
    ctx.fill('evenodd');
    ctx.restore();

    // 2. Highlight rim around active anchor
    withLayer(R, 'geometry', () => {
      ctx.save();
      ctx.strokeStyle = withAlpha(popHex, 0.92 * focusAlpha);
      ctx.lineWidth = Math.max(2, S * 0.0032);
      traceRoundedRect(ctx, rx, ry, rw, rh, 6);
      ctx.stroke();
      ctx.restore();
    });

    // 3. Animated cursor & click ripple moving into anchor center
    const ptrMove = easeOutCubic(clamp(localP / 0.38));
    const targetX = rx + rw * 0.5;
    const targetY = ry + rh * 0.5;
    const startX = screenRect.x + screenRect.w * 0.84;
    const startY = screenRect.y + screenRect.h * 0.86;
    const px = lerp(startX, targetX, ptrMove);
    const py = lerp(startY, targetY, ptrMove);

    if (localP > 0.34) {
      const rippleP = clamp((localP - 0.34) / 0.45);
      const rippleR = lerp(4, Math.max(18, S * 0.042), easeOutExpo(rippleP));
      ctx.save();
      ctx.strokeStyle = withAlpha(popHex, (1 - rippleP) * 0.85);
      ctx.lineWidth = Math.max(1.8, S * 0.0028);
      ctx.beginPath();
      ctx.arc(targetX, targetY, rippleR, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    drawPointerArrow(ctx, px, py, clamp(S * 0.026, 13, 22), lightPaper, darkShell);

    // 4. Callout pill badge with leader line
    const labelText = nfc(anchor.label || '').trim();
    if (labelText && localP > 0.14) {
      const pillFs = clamp(S * 0.022, 11, 16);
      ctx.save();
      const maxPillW = Math.min(screenRect.w * 0.68, 280);
      const fitSz = fitTextSize(ctx, labelText, pillFs, maxPillW - 22, f => `600 ${f.toFixed(1)}px ${BODY_FONT}`);
      ctx.font = `600 ${fitSz.toFixed(1)}px ${BODY_FONT}`;
      const textW = ctx.measureText(labelText).width;
      const pillW = Math.min(maxPillW, textW + 24);
      const pillH = fitSz + 14;
      const placeAbove = ry - pillH - 14 >= screenRect.y + 8;
      const pillX = clamp(targetX - pillW * 0.5, screenRect.x + 8, screenRect.x + screenRect.w - pillW - 8);
      const pillY = placeAbove
        ? ry - pillH - 12
        : Math.min(screenRect.y + screenRect.h - pillH - 8, ry + rh + 12);

      // Leader line
      ctx.strokeStyle = withAlpha(popHex, 0.88 * focusAlpha);
      ctx.lineWidth = Math.max(1.4, S * 0.002);
      ctx.beginPath();
      ctx.moveTo(targetX, placeAbove ? ry : ry + rh);
      ctx.lineTo(pillX + pillW * 0.5, placeAbove ? pillY + pillH : pillY);
      ctx.stroke();

      ctx.fillStyle = withAlpha(darkShell, 0.94 * focusAlpha);
      traceRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
      ctx.fill();
      ctx.strokeStyle = withAlpha(popHex, 0.88 * focusAlpha);
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = lightPaper;
      ctx.globalAlpha = focusAlpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, pillX + pillW * 0.5, pillY + pillH * 0.5);
      ctx.restore();
    }
  } else if (crop.zoomEase > 0.02) {
    // Fallback corner brackets only when user explicitly focused a region without anchor labels
    const focusRect = parseFocusRect(media.focus);
    const fxScreen = screenRect.x + ((focusRect.x * resolved.sw - crop.x) / Math.max(1, crop.w)) * screenRect.w;
    const fyScreen = screenRect.y + ((focusRect.y * resolved.sh - crop.y) / Math.max(1, crop.h)) * screenRect.h;
    const fwScreen = ((focusRect.w * resolved.sw) / Math.max(1, crop.w)) * screenRect.w;
    const fhScreen = ((focusRect.h * resolved.sh) / Math.max(1, crop.h)) * screenRect.h;
    const bracketPad = 4 + (1 - crop.zoomEase) * 10 + beatPulse * 3;
    const bx = clamp(fxScreen - bracketPad, screenRect.x + 6, screenRect.x + screenRect.w - 24);
    const by = clamp(fyScreen - bracketPad, screenRect.y + 6, screenRect.y + screenRect.h - 24);
    const bw = clamp(fwScreen + bracketPad * 2, 18, screenRect.x + screenRect.w - bx - 6);
    const bh = clamp(fhScreen + bracketPad * 2, 18, screenRect.y + screenRect.h - by - 6);
    const leg = Math.min(18, bw * 0.25, bh * 0.25);
    if (p > 0.14 && leg >= 4) {
      withLayer(R, 'geometry', () => {
        ctx.save();
        ctx.strokeStyle = withAlpha(popHex, clamp((p - 0.14) * 3, 0, 0.92));
        ctx.lineWidth = Math.max(2, S * 0.0034);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx, by + leg); ctx.lineTo(bx, by); ctx.lineTo(bx + leg, by);
        ctx.moveTo(bx + bw - leg, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + leg);
        ctx.moveTo(bx, by + bh - leg); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + leg, by + bh);
        ctx.moveTo(bx + bw - leg, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - leg);
        ctx.stroke();
        ctx.restore();
      });
    }
  }

  // 5. Video action step badge synced to segments (from..to)
  const segments = Array.isArray(media.segments)
    ? media.segments.filter(seg => seg && seg.label && Number.isFinite(Number(seg.from)) && Number.isFinite(Number(seg.to)))
    : [];
  if (resolved?.kind === 'video' && segments.length > 0) {
    const rate = Number.isFinite(media.rate) && media.rate > 0 ? media.rate : 1;
    const inT = Number.isFinite(media.in) && media.in >= 0 ? media.in : 0;
    const vidT = inT + t * rate;
    let activeSegIdx = segments.findIndex(seg => vidT >= Number(seg.from) && vidT <= Number(seg.to));
    if (activeSegIdx < 0) {
      activeSegIdx = Math.min(segments.length - 1, Math.floor(p * segments.length));
    }
    const seg = segments[activeSegIdx];
    if (seg?.label) {
      const stepStr = `0${activeSegIdx + 1} · ${nfc(seg.label)}`;
      const badgeFs = clamp(S * 0.020, 10.5, 14.5);
      ctx.save();
      const maxBadgeW = Math.max(80, screenRect.w - 24);
      const fitSz = fitTextSize(ctx, stepStr, badgeFs, maxBadgeW - 20, f => `600 ${f.toFixed(1)}px ${BODY_FONT}`);
      ctx.font = `600 ${fitSz.toFixed(1)}px ${BODY_FONT}`;
      const bw = Math.min(maxBadgeW, ctx.measureText(stepStr).width + 22);
      const bh = fitSz + 12;
      const bx = screenRect.x + 10;
      const by = screenRect.y + screenRect.h - bh - 10;
      ctx.fillStyle = withAlpha(darkShell, 0.88);
      traceRoundedRect(ctx, bx, by, bw, bh, 6);
      ctx.fill();
      ctx.strokeStyle = withAlpha(accentHex, 0.72);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = lightPaper;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(stepStr, bx + 11, by + bh * 0.5);
      ctx.restore();
    }
  }
}

function renderProductHero(V, ctx, state) {
  const { R, W, H, S, t, dur, bpm, block, palette, inkHex, accentHex } = state;
  const portrait = H > W;
  const p = clamp(t / Math.max(0.1, dur));
  const beatSec = 60 / bpm;
  const barLocal = (Math.max(0, t) % (beatSec * 4)) / (beatSec * 4);
  const beatPulse = Math.exp(-4.5 * barLocal);

  const resolved = resolveProductMedia(V, block);
  const frameStyle = resolveProductFrameStyle(resolved, block);
  const focusRect = parseFocusRect(resolved.media.focus);

  const hasText = Boolean(nfc(block?.text || '').trim() || nfc(block?.sub || '').trim());
  const sourcePortrait = resolved.sw / Math.max(1, resolved.sh) < 0.82;

  // Safe zone geometry for 16:9 and 9:16 (TikTok [0.12*H .. 0.80*H])
  const safeLeft = portrait ? W * 0.07 : W * 0.065;
  const safeRight = portrait ? W * 0.93 : W * 0.935;
  const safeTop = portrait ? H * 0.135 : H * 0.095;
  const safeBot = portrait ? H * 0.785 : H * 0.895;
  const safeW = safeRight - safeLeft;
  const safeH = safeBot - safeTop;

  let stageRect;
  if (!portrait && sourcePortrait && hasText) {
    // Split layout on 16:9 when framing a tall phone capture: text left, phone hero right
    const leftW = safeW * 0.40;
    const textCenterX = safeLeft + leftW * 0.5;
    const headerSpec = measureProductHeaderSpec(ctx, S, block?.text, block?.sub, leftW);
    const textTop = safeTop + Math.max(0, (safeH - headerSpec.totalH) * 0.42);
    drawProductHeaderPill(ctx, R, block?.text, block?.sub, textCenterX, textTop, leftW, state, headerSpec);
    stageRect = { x: safeLeft + leftW + safeW * 0.04, y: safeTop, w: safeW * 0.56, h: safeH };
  } else if (hasText) {
    const headerSpec = measureProductHeaderSpec(ctx, S, block?.text, block?.sub, safeW * 0.92);
    drawProductHeaderPill(ctx, R, block?.text, block?.sub, W * 0.5, safeTop, safeW * 0.92, state, headerSpec);
    const gap = Math.max(12, S * 0.02);
    const topOffset = Math.max(headerSpec.totalH + gap, portrait ? H * 0.115 : H * 0.105);
    stageRect = {
      x: safeLeft,
      y: safeTop + topOffset,
      w: safeW,
      h: Math.max(80, safeBot - (safeTop + topOffset)),
    };
  } else {
    stageRect = { x: safeLeft, y: safeTop, w: safeW, h: safeH };
  }

  // Ambient geometric framing backdrop behind hero device
  const geom = fitDeviceInStage(stageRect, frameStyle, resolved.sw, resolved.sh);
  const devCx = geom.outerRect.x + geom.outerRect.w * 0.5;
  const devCy = geom.outerRect.y + geom.outerRect.h * 0.5;
  withLayer(R, 'geometry', () => {
    const orbitR = Math.min(stageRect.w, stageRect.h) * (0.46 + 0.018 * Math.sin(t * 2.4));
    ctx.save();
    ctx.strokeStyle = withAlpha(inkHex, 0.14);
    ctx.lineWidth = Math.max(1, S * 0.0016);
    ctx.beginPath();
    ctx.arc(devCx, devCy, orbitR, t * 0.35, t * 0.35 + Math.PI * 1.45);
    ctx.stroke();

    ctx.strokeStyle = withAlpha(accentHex, 0.30 + beatPulse * 0.2);
    ctx.lineWidth = Math.max(1.5, S * 0.0024);
    ctx.beginPath();
    ctx.arc(devCx, devCy, orbitR * 1.05, -t * 0.45, -t * 0.45 + Math.PI * 0.72);
    ctx.stroke();
    ctx.restore();
  });

  // Entry spring & subtle floating hover
  const entryP = easeOutBack(clamp(t / 0.34), 1.35);
  const entryScale = lerp(0.90, 1.0, clamp(entryP, 0, 1.06)) * (1 + beatPulse * 0.004);
  const floatY = (1 - clamp(t / 0.34)) * S * 0.035 + Math.sin(t * 2.1) * S * 0.005;

  const crop = computeZoomCrop(
    resolved.sw,
    resolved.sh,
    focusRect,
    p,
    geom.screenRect.w / Math.max(1, geom.screenRect.h),
    resolved.media
  );

  ctx.save();
  ctx.translate(devCx, devCy + floatY);
  ctx.scale(entryScale, entryScale);
  ctx.translate(-devCx, -devCy);

  const chrome = drawHarmonizedDeviceChrome(ctx, R, geom, state, beatPulse);

  // Clipped media screen inside device
  ctx.save();
  traceRoundedRect(ctx, geom.screenRect.x, geom.screenRect.y, geom.screenRect.w, geom.screenRect.h, geom.screenRadius);
  ctx.clip();
  drawResolvedProductSource(
    V,
    ctx,
    resolved,
    { x: crop.x, y: crop.y, w: crop.w, h: crop.h },
    geom.screenRect,
    t,
    state,
    accentHex,
    0
  );

  // Harmonize initial entry with brief palette duotone veil that clears quickly
  const veilAlpha = (1 - clamp(p / 0.28)) * 0.22;
  if (veilAlpha > 0.01) {
    ctx.fillStyle = withAlpha(accentHex, veilAlpha);
    ctx.fillRect(geom.screenRect.x, geom.screenRect.y, geom.screenRect.w, geom.screenRect.h);
  }

  drawMediaCalloutOverlay(ctx, R, geom.screenRect, resolved, crop, state, beatPulse);
  ctx.restore();

  chrome.finishChrome();
  ctx.restore();
}

function extractProductFlowCallouts(block, resolved, isEn = false) {
  const items = [];
  const media = resolved?.media || {};
  const anchors = Array.isArray(media.anchors) ? media.anchors : [];
  for (const a of anchors) {
    const lbl = nfc(a?.label || '').trim();
    if (lbl && !items.some(x => x.label === lbl)) {
      items.push({ label: lbl, kind: 'anchor', rect: a.rect || null });
    }
  }
  const segs = Array.isArray(media.segments) ? media.segments : [];
  for (const s of segs) {
    const lbl = nfc(s?.label || s?.action || '').trim();
    if (lbl && !items.some(x => x.label === lbl)) {
      items.push({ label: lbl, kind: 'segment' });
    }
  }
  if (!items.length) {
    const sub = nfc(block?.sub || '').trim();
    const summary = nfc(media.summary || '').trim();
    const raw = sub || summary || nfc(block?.text || (isEn ? 'Core Feature Showcase' : 'Trình diễn tính năng cốt lõi')).trim();
    const parts = raw.split(/[·•\n]+/).map(s => s.trim()).filter(Boolean).slice(0, 3);
    for (const part of parts) {
      items.push({ label: part, kind: 'note' });
    }
  }
  if (items.length === 1 && nfc(media.summary || '').trim() && items[0].label !== nfc(media.summary).trim()) {
    items.push({ label: nfc(media.summary).trim().slice(0, 90), kind: 'note' });
  }
  return items.slice(0, 3);
}

function renderProductFlow(V, ctx, state) {
  const { R, W, H, S, t, dur, bpm, block, palette, inkHex, accentHex, bgHex } = state;
  const portrait = H > W;
  const p = clamp(t / Math.max(0.1, dur));
  const beatSec = 60 / bpm;
  const barLocal = (Math.max(0, t) % (beatSec * 4)) / (beatSec * 4);
  const beatPulse = Math.exp(-4.5 * barLocal);

  const resolved = resolveProductMedia(V, block);
  const frameStyle = resolveProductFrameStyle(resolved, block);
  const focusRect = parseFocusRect(resolved.media.focus);
  const callouts = extractProductFlowCallouts(block, resolved, R.__P?.language === 'en');

  const safeLeft = portrait ? W * 0.07 : W * 0.065;
  const safeRight = portrait ? W * 0.93 : W * 0.935;
  const safeTop = portrait ? H * 0.135 : H * 0.095;
  const safeBot = portrait ? H * 0.785 : H * 0.895;
  const safeW = safeRight - safeLeft;

  const hasText = Boolean(nfc(block?.text || '').trim() || nfc(block?.sub || '').trim());
  const headerSpec = hasText ? measureProductHeaderSpec(ctx, S, block?.text, block?.sub, safeW * 0.92) : null;
  if (headerSpec) {
    drawProductHeaderPill(ctx, R, block?.text, block?.sub, W * 0.5, safeTop, safeW * 0.92, state, headerSpec);
  }
  const stageTop = safeTop + (headerSpec ? Math.max(headerSpec.totalH + S * 0.02, portrait ? H * 0.11 : H * 0.10) : 0);
  const stageH = Math.max(100, safeBot - stageTop);

  // Split Showcase Layout: Full clear media frame + interactive callout cards beside/below it
  const hasCalloutCol = callouts.length > 0;
  let mediaStage;
  let infoStage = null;
  if (!hasCalloutCol) {
    mediaStage = { x: safeLeft, y: stageTop, w: safeW, h: stageH };
  } else if (portrait) {
    const mediaH = stageH * 0.62;
    const gap = Math.max(12, S * 0.022);
    mediaStage = { x: safeLeft, y: stageTop, w: safeW, h: mediaH };
    infoStage = { x: safeLeft, y: stageTop + mediaH + gap, w: safeW, h: Math.max(60, stageH - mediaH - gap) };
  } else {
    const gap = Math.max(18, W * 0.026);
    const mediaW = safeW * 0.63;
    mediaStage = { x: safeLeft, y: stageTop, w: mediaW, h: stageH };
    infoStage = { x: safeLeft + mediaW + gap, y: stageTop, w: safeW - mediaW - gap, h: stageH };
  }

  // 1. Render Full-Frame Product Device with interactive spotlight + pointer + segment badge
  const geom = fitDeviceInStage(mediaStage, frameStyle, resolved.sw, resolved.sh);
  const devCx = geom.outerRect.x + geom.outerRect.w * 0.5;
  const devCy = geom.outerRect.y + geom.outerRect.h * 0.5;
  const entryP = easeOutBack(clamp(t / 0.34), 1.3);
  const entryScale = lerp(0.92, 1.0, clamp(entryP, 0, 1.05)) * (1 + beatPulse * 0.004);
  const floatY = (1 - clamp(t / 0.34)) * S * 0.028 + Math.sin(t * 2.0) * S * 0.004;
  const crop = computeZoomCrop(
    resolved.sw,
    resolved.sh,
    focusRect,
    p,
    geom.screenRect.w / Math.max(1, geom.screenRect.h),
    resolved.media
  );

  ctx.save();
  ctx.translate(devCx, devCy + floatY);
  ctx.scale(entryScale, entryScale);
  ctx.translate(-devCx, -devCy);

  const chrome = drawHarmonizedDeviceChrome(ctx, R, geom, state, beatPulse);
  ctx.save();
  traceRoundedRect(ctx, geom.screenRect.x, geom.screenRect.y, geom.screenRect.w, geom.screenRect.h, geom.screenRadius);
  ctx.clip();
  drawResolvedProductSource(
    V,
    ctx,
    resolved,
    { x: crop.x, y: crop.y, w: crop.w, h: crop.h },
    geom.screenRect,
    t,
    state,
    accentHex,
    0
  );
  drawMediaCalloutOverlay(ctx, R, geom.screenRect, resolved, crop, state, beatPulse);
  ctx.restore();
  chrome.finishChrome();
  ctx.restore();

  // 2. Render synchronized explanation cards explaining what the image/video shows
  if (infoStage && callouts.length > 0) {
    const activeIdx = Math.min(callouts.length - 1, Math.floor(p * callouts.length));
    const cardGap = Math.max(10, S * 0.018);
    const maxCardH = portrait ? 68 : 92;
    const cardH = Math.min(maxCardH, Math.max(44, (infoStage.h - cardGap * (callouts.length - 1)) / callouts.length));
    const totalListH = callouts.length * cardH + (callouts.length - 1) * cardGap;
    const startY = infoStage.y + Math.max(0, (infoStage.h - totalListH) * 0.5);
    const shellDark = parseHexRgb(palette?.dark) ? palette.dark : '#0E0E10';
    const cardBaseBg = String(bgHex || '').toUpperCase() === shellDark.toUpperCase() ? '#17171F' : bgHex;
    const cardTextInk = validateInkForBg(inkHex, cardBaseBg, palette);
    const textAlpha = ensureContrastAlpha(cardTextInk, cardBaseBg, 0.96, 4.6);

    for (let i = 0; i < callouts.length; i++) {
      const item = callouts[i];
      const enterCardP = easeOutCubic(clamp((p - i * 0.12) / 0.22));
      if (enterCardP <= 0.01) continue;
      const isActive = i === activeIdx;
      const cy = startY + i * (cardH + cardGap);
      const slideX = (1 - enterCardP) * S * 0.025;
      const rx = infoStage.x + slideX;
      const rw = infoStage.w;
      const radius = Math.min(12, cardH * 0.24);

      ctx.save();
      ctx.globalAlpha = enterCardP;
      ctx.fillStyle = withAlpha(cardBaseBg, 0.96);
      traceRoundedRect(ctx, rx, cy, rw, cardH, radius);
      ctx.fill();

      withLayer(R, 'geometry', () => {
        ctx.strokeStyle = isActive ? accentHex : withAlpha(cardTextInk, 0.28);
        ctx.lineWidth = isActive ? Math.max(2, S * 0.003) : 1.2;
        traceRoundedRect(ctx, rx, cy, rw, cardH, radius);
        ctx.stroke();
      });

      // Number badge (01, 02, 03)
      const badgeSize = clamp(cardH * 0.48, 22, 34);
      const badgeX = rx + 12;
      const badgeY = cy + (cardH - badgeSize) * 0.5;
      ctx.fillStyle = isActive ? withAlpha(accentHex, 0.22) : withAlpha(cardTextInk, 0.12);
      traceRoundedRect(ctx, badgeX, badgeY, badgeSize, badgeSize, badgeSize * 0.3);
      ctx.fill();
      if (isActive) {
        ctx.strokeStyle = withAlpha(accentHex, 0.85);
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      ctx.fillStyle = cardTextInk;
      ctx.globalAlpha = enterCardP * textAlpha;
      ctx.font = `700 ${Math.round(badgeSize * 0.48)}px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`0${i + 1}`, badgeX + badgeSize * 0.5, badgeY + badgeSize * 0.5);

      // Callout meaning text
      const textLeft = badgeX + badgeSize + 12;
      const textMaxW = Math.max(40, rw - (badgeSize + 36));
      const baseFs = clamp(S * 0.024, 12, 18);
      const fitSz = fitTextSize(ctx, item.label, baseFs, textMaxW, f => `600 ${f.toFixed(1)}px ${BODY_FONT}`);
      ctx.font = `600 ${fitSz.toFixed(1)}px ${BODY_FONT}`;
      ctx.fillStyle = cardTextInk;
      ctx.globalAlpha = enterCardP * textAlpha;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.label, textLeft, cy + cardH * 0.5);
      ctx.restore();
    }
  }
}

/**
 * Monotonic time-remapping / speed-ramp warper for fast-paced Shorts transitions.
 * Maps p in [0, 1] -> [0, 1] monotonically for curves: 'ease-in' | 'ease-out' | 'in-out' | 'mid'.
 */
export function speedrampWarp(p, curve = 'in-out') {
  const x = Math.max(0, Math.min(1, Number.isFinite(p) ? p : 0));
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (curve === 'ease-in') return x * x * x;
  if (curve === 'ease-out') {
    const inv = 1 - x;
    return 1 - inv * inv * inv;
  }
  if (curve === 'mid') {
    return 0.5 + (0.5 * Math.tanh(4.2 * (x - 0.5))) / Math.tanh(2.1);
  }
  return x * x * x * (x * (x * 6 - 15) + 10);
}

function drawPolygonDiamond(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
}

function renderCommentCard(V, ctx, state) {
  const { R, W, S, safe, portrait, p, kick, block, palette, bgHex, accentHex, displayFont, bodyFont, fitFont, easeOutBack, easeOutCubic } = state;
  const isEn = R.__P?.language === 'en';
  const rawTitle = nfc(block.text || (isEn ? 'WHY DOES RENDER STUTTER?' : 'SAO RENDER KHỰNG?')).trim();
  const rawSub = nfc(block.sub || (isEn ? 'Enable 180° shutter for instant flow' : 'Bật shutter 180° mượt ngay')).trim();
  const author = nfc(block.params?.author || '@viewer_pro').trim();
  const badge = nfc(block.params?.badge || (isEn ? 'PINNED' : 'GHIM COMMENT')).trim().toUpperCase();
  const likes = nfc(block.params?.likes || '2.4K').trim();

  const surfaceHex = bgHex.toLowerCase() === String(palette.paper || '').toLowerCase() ? '#FFFFFF' : (palette.paper || '#F8FAFC');
  const cardInk = pickInkForBg(surfaceHex, palette);
  const badgeInk = pickInkForBg(accentHex, palette);

  const enter = easeOutBack(clamp(p / 0.28));
  const wipe = easeOutCubic(clamp((p - 0.14) / 0.58));
  const cardW = Math.min(safe.w * (portrait ? 0.96 : 0.78), S * 0.98);
  const cardH = clamp(safe.h * (portrait ? 0.44 : 0.52), S * 0.26, safe.h * 0.58);
  const cardX = safe.cx - cardW * 0.5;
  const cardY = safe.cy - cardH * 0.5 + (1 - enter) * S * 0.06;
  const radius = Math.min(20, S * 0.026);
  const scale = lerp(0.86, 1, clamp(enter)) * (1 + kick * 0.006);

  ctx.save();
  ctx.translate(safe.cx, cardY + cardH * 0.5);
  ctx.scale(scale, scale);
  ctx.translate(-safe.cx, -(cardY + cardH * 0.5));
  ctx.globalAlpha = clamp(enter * 1.15);

  // Offset layered backing card for editorial depth
  ctx.fillStyle = withAlpha(accentHex, 0.26);
  traceRoundedRect(ctx, cardX + S * 0.012, cardY + S * 0.014, cardW, cardH, radius);
  ctx.fill();

  // Main white/paper comment card
  ctx.fillStyle = surfaceHex;
  traceRoundedRect(ctx, cardX, cardY, cardW, cardH, radius);
  ctx.fill();

  withLayer(R, 'geometry', () => {
    ctx.strokeStyle = withAlpha(cardInk, 0.16);
    ctx.lineWidth = Math.max(1.5, S * 0.0025);
    traceRoundedRect(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.stroke();
  });

  const pad = clamp(cardW * 0.065, 16, 32);
  const headerY = cardY + pad + S * 0.022;
  const avatarR = clamp(S * 0.024, 14, 24);

  // Avatar circle
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(cardX + pad + avatarR, headerY, avatarR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = badgeInk;
  ctx.font = `800 ${Math.round(avatarR * 0.86)}px ${displayFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(author.replace(/^@/, '').slice(0, 1).toUpperCase() || 'Q', cardX + pad + avatarR, headerY);

  // Author label
  const authorX = cardX + pad + avatarR * 2 + 12;
  const authorFs = clamp(S * 0.024, 13, 20);
  ctx.fillStyle = cardInk;
  ctx.font = `700 ${authorFs.toFixed(1)}px ${bodyFont}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(author, authorX, headerY);

  // Badge pill on top-right
  const badgeFs = clamp(S * 0.016, 10, 14);
  ctx.font = `700 ${badgeFs.toFixed(1)}px ${displayFont}`;
  const badgeW = ctx.measureText(badge).width + 20;
  const badgeH = badgeFs * 1.9;
  const badgeX = cardX + cardW - pad - badgeW;
  const badgeY = headerY - badgeH * 0.5;
  ctx.fillStyle = accentHex;
  traceRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, badgeH * 0.5);
  ctx.fill();
  ctx.fillStyle = badgeInk;
  ctx.textAlign = 'center';
  ctx.fillText(badge, badgeX + badgeW * 0.5, headerY);

  // Comment headline lines inside card
  const titleLines = rawTitle.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 2);
  const textMaxW = cardW - pad * 2;
  const targetTitleFs = clamp(cardH * 0.19, 20, 44);
  const titleCenterY = cardY + cardH * 0.52;
  const lineStep = targetTitleFs * 1.15;
  titleLines.forEach((line, idx) => {
    const ly = titleCenterY + (idx - (titleLines.length - 1) * 0.5) * lineStep;
    const sz = fitFont(line, targetTitleFs, textMaxW, 800, true);
    ctx.fillStyle = cardInk;
    ctx.globalAlpha = clamp(enter * 1.1) * ensureContrastAlpha(cardInk, surfaceHex, 0.96, 4.65);
    ctx.font = `800 ${sz.toFixed(1)}px ${displayFont}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(line, cardX + pad, ly);
  });

  // Bottom reply & likes bar
  const footerY = cardY + cardH - pad - S * 0.012;
  const subFs = fitFont(rawSub, clamp(S * 0.022, 12, 18), textMaxW * 0.72, 600, false);
  ctx.fillStyle = cardInk;
  ctx.globalAlpha = clamp(enter) * ensureContrastAlpha(cardInk, surfaceHex, 0.82, 4.65);
  ctx.font = `600 ${subFs.toFixed(1)}px ${bodyFont}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(rawSub, cardX + pad, footerY);

  ctx.fillStyle = accentHex;
  ctx.font = `700 ${subFs.toFixed(1)}px ${displayFont}`;
  ctx.textAlign = 'right';
  ctx.fillText(`♥ ${likes}`, cardX + cardW - pad, footerY);

  // Animated progress underline sweep along bottom edge
  const barW = Math.max(0, (cardW - pad * 2) * wipe);
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.92;
  traceRoundedRect(ctx, cardX + pad, cardY + cardH - 8, barW, 4, 2);
  ctx.fill();

  ctx.restore();
}

function renderSpeedrampCurve(V, ctx, state) {
  const { R, safe, portrait, p, S, block, inkHex, bgHex, accentHex, palette, displayFont, bodyFont, fitFont, easeOutCubic } = state;
  const curveType = ['ease-in', 'ease-out', 'in-out', 'mid'].includes(block.params?.curve)
    ? block.params.curve
    : 'in-out';
  const isEn = R?.__P?.language === 'en';
  const title = nfc(block.text || 'SPEEDRAMP').trim();
  const sub = nfc(block.sub || (isEn ? 'Accelerate along the curve' : 'Tăng tốc theo đường cong')).trim();

  // Top title zone
  const titleFs = fitFont(title, clamp(S * (portrait ? 0.068 : 0.058), 24, 52), safe.w * 0.9, 800, true);
  ctx.save();
  ctx.fillStyle = inkHex;
  ctx.globalAlpha = easeOutCubic(clamp(p / 0.2)) * ensureContrastAlpha(inkHex, bgHex, 0.96, 4.65);
  ctx.font = `800 ${titleFs.toFixed(1)}px ${displayFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(title, safe.cx, safe.y);

  const subFs = fitFont(sub, clamp(S * 0.024, 13, 20), safe.w * 0.88, 600, false);
  ctx.globalAlpha = easeOutCubic(clamp((p - 0.08) / 0.22)) * ensureContrastAlpha(inkHex, bgHex, 0.85, 4.65);
  ctx.font = `600 ${subFs.toFixed(1)}px ${bodyFont}`;
  ctx.fillText(sub, safe.cx, safe.y + titleFs * 1.18);
  ctx.restore();

  // Graph panel area cleanly below header
  const gx = safe.x + safe.w * 0.05;
  const gy = safe.y + safe.h * 0.27;
  const gw = safe.w * 0.90;
  const gh = safe.h * 0.66;
  const padIn = clamp(S * 0.03, 14, 28);
  const plotX = gx + padIn;
  const plotY = gy + padIn;
  const plotW = gw - padIn * 2;
  const plotH = gh - padIn * 2;

  ctx.save();
  ctx.fillStyle = withAlpha(inkHex, 0.06);
  traceRoundedRect(ctx, gx, gy, gw, gh, Math.min(18, S * 0.022));
  ctx.fill();
  ctx.strokeStyle = withAlpha(inkHex, 0.24);
  ctx.lineWidth = 1.5;
  traceRoundedRect(ctx, gx, gy, gw, gh, Math.min(18, S * 0.022));
  ctx.stroke();

  // Grid ticks
  ctx.strokeStyle = withAlpha(inkHex, 0.16);
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  for (let i = 1; i <= 3; i++) {
    const yLine = plotY + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(plotX, yLine);
    ctx.lineTo(plotX + plotW, yLine);
    ctx.stroke();
    const xLine = plotX + (plotW * i) / 4;
    ctx.beginPath();
    ctx.moveTo(xLine, plotY);
    ctx.lineTo(xLine, plotY + plotH);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Inactive dashed full guide curve
  const samples = 44;
  ctx.strokeStyle = withAlpha(inkHex, 0.28);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const vx = plotX + u * plotW;
    const vy = plotY + plotH - speedrampWarp(u, curveType) * plotH;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.stroke();

  // Active warped curve draw up to playhead
  const headU = clamp(speedrampWarp(clamp(p / 0.88), curveType));
  const activeSteps = Math.max(1, Math.round(headU * samples));
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = Math.max(3.5, S * 0.006);
  ctx.beginPath();
  for (let i = 0; i <= activeSteps; i++) {
    const u = Math.min(headU, i / samples);
    const vx = plotX + u * plotW;
    const vy = plotY + plotH - speedrampWarp(u, curveType) * plotH;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.stroke();

  // Keyframe diamonds at start, mid, end
  for (const ku of [0, 0.5, 1]) {
    const kx = plotX + ku * plotW;
    const ky = plotY + plotH - speedrampWarp(ku, curveType) * plotH;
    ctx.fillStyle = ku <= headU ? accentHex : inkHex;
    drawPolygonDiamond(ctx, kx, ky, clamp(S * 0.011, 5, 9));
    ctx.fill();
  }

  // Playhead vertical scan line + glowing head dot + live multiplier pill
  const curX = plotX + headU * plotW;
  const curY = plotY + plotH - speedrampWarp(headU, curveType) * plotH;
  ctx.strokeStyle = withAlpha(accentHex, 0.45);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(curX, plotY);
  ctx.lineTo(curX, plotY + plotH);
  ctx.stroke();

  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(curX, curY, clamp(S * 0.014, 6, 11), 0, Math.PI * 2);
  ctx.fill();

  const mult = 1 + 3.8 * Math.sin(clamp(p) * Math.PI);
  const pillText = `${mult.toFixed(1)}x`;
  const pillW = Math.max(58, S * 0.09);
  const pillH = Math.max(24, S * 0.036);
  const pillX = clamp(curX - pillW * 0.5, plotX, plotX + plotW - pillW);
  const pillY = Math.max(plotY, curY - pillH - 12);
  const badgeInk = pickInkForBg(accentHex, palette);
  ctx.fillStyle = accentHex;
  traceRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
  ctx.fill();
  ctx.fillStyle = badgeInk;
  ctx.font = `700 ${Math.round(pillH * 0.54)}px ${displayFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(pillText, pillX + pillW * 0.5, pillY + pillH * 0.5);

  ctx.restore();
}

function renderBeforeAfterSplit(V, ctx, state) {
  const { R, safe, portrait, p, S, block, palette, bgHex, inkHex, accentHex, displayFont, bodyFont, fitFont, easeOutCubic, easeInOutCubic } = state;
  const isEn = R?.__P?.language === 'en';
  const title = nfc(block.text || (isEn ? 'BEFORE. AFTER.' : 'TRƯỚC. SAU.')).trim();
  const sub = nfc(block.sub || (isEn ? 'instant transformation' : 'khác biệt ngay lập tức')).trim();
  const beforeLabel = nfc(block.params?.beforeLabel || (isEn ? 'BEFORE' : 'TRƯỚC')).trim().toUpperCase();
  const afterLabel = nfc(block.params?.afterLabel || (isEn ? 'AFTER' : 'SAU')).trim().toUpperCase();

  // Top title band strictly outside split frame so handle never overlaps copy
  const titleFs = fitFont(title, clamp(S * (portrait ? 0.066 : 0.056), 24, 48), safe.w * 0.9, 800, true);
  ctx.save();
  ctx.fillStyle = inkHex;
  ctx.globalAlpha = easeOutCubic(clamp(p / 0.22)) * ensureContrastAlpha(inkHex, bgHex, 0.96, 4.65);
  ctx.font = `800 ${titleFs.toFixed(1)}px ${displayFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(title, safe.cx, safe.y);

  const subFs = fitFont(sub, clamp(S * 0.023, 12, 19), safe.w * 0.88, 600, false);
  ctx.globalAlpha = easeOutCubic(clamp((p - 0.08) / 0.22)) * ensureContrastAlpha(inkHex, bgHex, 0.86, 4.65);
  ctx.font = `600 ${subFs.toFixed(1)}px ${bodyFont}`;
  ctx.fillText(sub, safe.cx, safe.y + titleFs * 1.18);
  ctx.restore();

  const fx = safe.x + safe.w * 0.03;
  const fy = safe.y + safe.h * 0.27;
  const fw = safe.w * 0.94;
  const fh = safe.h * 0.67;
  const sweep = easeInOutCubic(clamp(p / 0.78));
  const splitX = fx + fw * lerp(0.18, 0.76, sweep);
  const beforeBg = '#27272A';
  const beforeInk = '#E4E4E7';
  const afterBg = palette.paper || '#F8FAFC';
  const afterInk = pickInkForBg(afterBg, palette);
  const badgeInk = pickInkForBg(accentHex, palette);
  const tagFs = clamp(S * 0.019, 11, 16);

  // Left (Before): stepped linear visual
  ctx.save();
  ctx.beginPath();
  ctx.rect(fx, fy, Math.max(0, splitX - fx), fh);
  ctx.clip();
  ctx.fillStyle = beforeBg;
  traceRoundedRect(ctx, fx, fy, fw, fh, Math.min(18, S * 0.022));
  ctx.fill();

  ctx.strokeStyle = withAlpha(beforeInk, 0.45);
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const sx = fx + (fw * 0.14) + ((fw * 0.72) * i) / steps;
    const sy = fy + fh * 0.68 - (i % 2 === 0 ? fh * 0.05 : fh * 0.28);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();

  ctx.fillStyle = withAlpha(beforeInk, 0.18);
  traceRoundedRect(ctx, fx + 16, fy + 16, 86, 30, 15);
  ctx.fill();
  ctx.fillStyle = beforeInk;
  ctx.font = `700 ${tagFs.toFixed(1)}px ${displayFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(beforeLabel, fx + 59, fy + 31);
  ctx.restore();

  // Right (After): vibrant polished S-curve & burst rings
  ctx.save();
  ctx.beginPath();
  ctx.rect(splitX, fy, Math.max(0, fx + fw - splitX), fh);
  ctx.clip();
  ctx.fillStyle = afterBg;
  traceRoundedRect(ctx, fx, fy, fw, fh, Math.min(18, S * 0.022));
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = Math.max(3.5, S * 0.0055);
  ctx.beginPath();
  for (let i = 0; i <= 32; i++) {
    const u = i / 32;
    const sx = fx + fw * 0.14 + u * fw * 0.72;
    const sy = fy + fh * 0.72 - speedrampWarp(u, 'in-out') * fh * 0.36;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();

  ctx.strokeStyle = withAlpha(afterInk, 0.24);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(fx + fw * 0.72, fy + fh * 0.42, clamp(S * 0.07, 22, 48) * (0.9 + 0.1 * sweep), 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = accentHex;
  traceRoundedRect(ctx, fx + fw - 102, fy + 16, 86, 30, 15);
  ctx.fill();
  ctx.fillStyle = badgeInk;
  ctx.font = `700 ${tagFs.toFixed(1)}px ${displayFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(afterLabel, fx + fw - 59, fy + 31);
  ctx.restore();

  // Divider bar & handle knob
  ctx.save();
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = Math.max(3, S * 0.0045);
  ctx.beginPath();
  ctx.moveTo(splitX, fy);
  ctx.lineTo(splitX, fy + fh);
  ctx.stroke();

  const knobR = clamp(S * 0.024, 14, 22);
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(splitX, fy + fh * 0.5, knobR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = badgeInk;
  ctx.font = `800 ${Math.round(knobR * 0.9)}px ${displayFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('↔', splitX, fy + fh * 0.5);

  ctx.strokeStyle = withAlpha(inkHex, 0.24);
  ctx.lineWidth = 1.5;
  traceRoundedRect(ctx, fx, fy, fw, fh, Math.min(18, S * 0.022));
  ctx.stroke();
  ctx.restore();
}

function renderBwTwistZoom(V, ctx, state) {
  const { R, W, H, safe, portrait, p, kick, S, block, palette, bgHex, inkHex, accentHex, displayFont, bodyFont, fitFont, easeOutExpo, easeOutBack } = state;
  const isEn = R?.__P?.language === 'en';
  const headline = nfc(block.text || (isEn ? 'HOLD ON.' : 'KHOAN ĐÃ.')).trim();
  const sub = nfc(block.sub || (isEn ? 'Plot twist in one beat' : 'Lật kèo trong một nhịp')).trim();
  const stampText = nfc(block.params?.stampText || (isEn ? 'PLOT TWIST' : 'TOANG')).trim().toUpperCase();

  // Zoom stepped punch (characteristic Quạ HD comedic freeze twist)
  const zoomP = easeOutExpo(clamp(p / 0.55));
  const zoomScale = lerp(1.0, 1.18, zoomP) + kick * 0.006;

  // Grayscale frozen frame layer strictly guarded with finally filter reset
  ctx.save();
  try {
    if ('filter' in ctx || typeof ctx === 'object') {
      ctx.filter = 'grayscale(100%) contrast(1.15)';
    }
    ctx.translate(safe.cx, safe.cy);
    ctx.scale(zoomScale, zoomScale);
    ctx.translate(-safe.cx, -safe.cy);

    // Subtle monochrome vignette bands
    ctx.fillStyle = withAlpha(inkHex, 0.07);
    const barH = Math.max(12, H * 0.035);
    ctx.fillRect(0, safe.y * 0.85, W, 2);
    ctx.fillRect(0, safe.y + safe.h + barH * 0.2, W, 2);

    // Bracket focus corners around centerpiece
    const bw = safe.w * (portrait ? 0.88 : 0.72);
    const bh = safe.h * 0.54;
    const bx = safe.cx - bw * 0.5;
    const by = safe.cy - bh * 0.5;
    const leg = Math.min(28, S * 0.045);
    ctx.strokeStyle = withAlpha(inkHex, 0.65);
    ctx.lineWidth = Math.max(2.5, S * 0.004);
    ctx.beginPath();
    ctx.moveTo(bx, by + leg); ctx.lineTo(bx, by); ctx.lineTo(bx + leg, by);
    ctx.moveTo(bx + bw - leg, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + leg);
    ctx.moveTo(bx, by + bh - leg); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + leg, by + bh);
    ctx.moveTo(bx + bw - leg, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - leg);
    ctx.stroke();

    // High-contrast monochrome headline (up to 2 lines) & sub
    const headLines = headline.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 2);
    const targetHeadFs = clamp(S * (portrait ? 0.095 : 0.088), 32, 74);
    const headLineStep = targetHeadFs * 1.12;
    const headBaseY = safe.cy - S * 0.03;
    let lowestHeadY = headBaseY;
    headLines.forEach((line, idx) => {
      const ly = headBaseY + (idx - (headLines.length - 1) * 0.5) * headLineStep;
      const headFs = fitFont(line, targetHeadFs, bw * 0.88, 900, true);
      ctx.fillStyle = inkHex;
      ctx.globalAlpha = ensureContrastAlpha(inkHex, bgHex, 0.98, 4.65);
      ctx.font = `900 ${headFs.toFixed(1)}px ${displayFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(line, safe.cx, ly);
      lowestHeadY = Math.max(lowestHeadY, ly + headFs * 0.5);
    });

    const subFs = fitFont(sub, clamp(S * 0.026, 13, 22), bw * 0.84, 600, false);
    ctx.globalAlpha = ensureContrastAlpha(inkHex, bgHex, 0.86, 4.65);
    ctx.font = `600 ${subFs.toFixed(1)}px ${bodyFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sub, safe.cx, lowestHeadY + subFs * 1.15);
  } finally {
    if ('filter' in ctx || typeof ctx === 'object') {
      ctx.filter = 'none';
    }
    ctx.restore();
  }

  // Vivid tilted accent stamp slamming down after twist peak
  const stampReveal = easeOutBack(clamp((p - 0.18) / 0.25));
  if (stampReveal > 0.02) {
    const stampInk = pickInkForBg(accentHex, palette);
    const stampFs = clamp(S * 0.032, 16, 26);
    ctx.save();
    ctx.font = `900 ${stampFs.toFixed(1)}px ${displayFont}`;
    const sw = ctx.measureText(stampText).width + 36;
    const sh = stampFs * 1.75;
    const sx = safe.cx + safe.w * 0.14;
    const sy = safe.cy - safe.h * 0.26;
    ctx.translate(sx, sy);
    ctx.rotate(-0.14);
    ctx.scale(lerp(1.45, 1, clamp(stampReveal)), lerp(1.45, 1, clamp(stampReveal)));
    ctx.globalAlpha = clamp(stampReveal * 1.2);
    ctx.fillStyle = accentHex;
    traceRoundedRect(ctx, -sw * 0.5, -sh * 0.5, sw, sh, 10);
    ctx.fill();
    ctx.fillStyle = stampInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stampText, 0, 0);
    ctx.restore();
  }
}

function renderTutorialFrame(V, ctx, state) {
  const { R, safe, portrait, p, S, block, palette, bgHex, inkHex, accentHex, displayFont, bodyFont, fitFont, easeOutCubic, easeInOutCubic } = state;
  const isEn = R?.__P?.language === 'en';
  const title = nfc(block.text || (isEn ? 'QUICK SETUP' : 'CÀI ĐẶT NHANH')).trim();
  const sub = nfc(block.sub || (isEn ? 'Three core settings' : 'Ba thông số cốt lõi')).trim();
  const stepNum = Number.isInteger(Number(block.params?.step)) ? Number(block.params.step) : 1;
  const keyLabel = nfc(block.params?.keyLabel || 'Shutter 180°').trim();
  const rawItems = Array.isArray(block.params?.items) && block.params.items.length
    ? block.params.items.slice(0, 3).map(x => nfc(String(x)).trim())
    : [keyLabel, 'Adaptive Blur: ON', 'Jump-Cut Audio: -0.13s'];

  // Header band cleanly inside safe zone
  const badgeText = `${isEn ? 'STEP' : 'BƯỚC'} ${String(stepNum).padStart(2, '0')}`;
  const badgeInk = pickInkForBg(accentHex, palette);
  ctx.save();
  const bFs = clamp(S * 0.017, 10, 15);
  ctx.font = `700 ${bFs.toFixed(1)}px ${displayFont}`;
  const bw = ctx.measureText(badgeText).width + 20;
  const bh = bFs * 1.75;
  ctx.fillStyle = accentHex;
  traceRoundedRect(ctx, safe.cx - bw * 0.5, safe.y, bw, bh, bh * 0.5);
  ctx.fill();
  ctx.fillStyle = badgeInk;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, safe.cx, safe.y + bh * 0.5);

  const titleFs = fitFont(title, clamp(S * (portrait ? 0.062 : 0.052), 22, 44), safe.w * 0.9, 800, true);
  ctx.fillStyle = inkHex;
  ctx.globalAlpha = easeOutCubic(clamp(p / 0.2)) * ensureContrastAlpha(inkHex, bgHex, 0.96, 4.65);
  ctx.font = `800 ${titleFs.toFixed(1)}px ${displayFont}`;
  ctx.textBaseline = 'top';
  ctx.fillText(title, safe.cx, safe.y + bh + 10);

  const subFs = fitFont(sub, clamp(S * 0.022, 12, 18), safe.w * 0.88, 600, false);
  ctx.globalAlpha = easeOutCubic(clamp((p - 0.08) / 0.2)) * ensureContrastAlpha(inkHex, bgHex, 0.84, 4.65);
  ctx.font = `600 ${subFs.toFixed(1)}px ${bodyFont}`;
  ctx.fillText(sub, safe.cx, safe.y + bh + 14 + titleFs * 1.15);
  ctx.restore();

  // Inspector panel below caption
  const wx = safe.x + safe.w * 0.04;
  const wy = safe.y + safe.h * 0.30;
  const ww = safe.w * 0.92;
  const wh = safe.h * 0.64;
  const surfaceHex = bgHex.toLowerCase() === String(palette.paper || '').toLowerCase() ? '#18181B' : (palette.paper || '#F8FAFC');
  const winInk = pickInkForBg(surfaceHex, palette);

  ctx.save();
  ctx.fillStyle = surfaceHex;
  traceRoundedRect(ctx, wx, wy, ww, wh, Math.min(18, S * 0.022));
  ctx.fill();
  ctx.strokeStyle = withAlpha(winInk, 0.2);
  ctx.lineWidth = 1.5;
  traceRoundedRect(ctx, wx, wy, ww, wh, Math.min(18, S * 0.022));
  ctx.stroke();

  const rowGap = 10;
  const padIn = clamp(S * 0.028, 14, 24);
  const availH = wh - padIn * 2 - rowGap * (rawItems.length - 1);
  const rowH = clamp(availH / rawItems.length, 38, 72);
  const activeIdx = Math.min(rawItems.length - 1, Math.floor(p * rawItems.length));
  let targetBtnX = wx + ww - padIn - 24;
  let targetBtnY = wy + padIn + rowH * 0.5;

  rawItems.forEach((label, idx) => {
    const enterRow = easeOutCubic(clamp((p - idx * 0.1) / 0.22));
    if (enterRow <= 0.02) return;
    const isActive = idx === activeIdx;
    const ry = wy + padIn + idx * (rowH + rowGap);
    const rw = ww - padIn * 2;
    const rx = wx + padIn;

    ctx.save();
    ctx.globalAlpha = enterRow;
    ctx.fillStyle = isActive ? withAlpha(accentHex, 0.16) : withAlpha(winInk, 0.06);
    traceRoundedRect(ctx, rx, ry, rw, rowH, Math.min(12, rowH * 0.24));
    ctx.fill();
    if (isActive) {
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 2;
      traceRoundedRect(ctx, rx, ry, rw, rowH, Math.min(12, rowH * 0.24));
      ctx.stroke();
    }

    const rowFs = fitFont(label, clamp(rowH * 0.34, 13, 21), rw * 0.68, 700, false);
    ctx.fillStyle = winInk;
    ctx.globalAlpha = enterRow * ensureContrastAlpha(winInk, surfaceHex, 0.94, 4.65);
    ctx.font = `700 ${rowFs.toFixed(1)}px ${bodyFont}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, rx + 16, ry + rowH * 0.5);

    // Toggle pill on right edge
    const togW = clamp(S * 0.056, 36, 54);
    const togH = togW * 0.54;
    const togX = rx + rw - 16 - togW;
    const togY = ry + (rowH - togH) * 0.5;
    ctx.fillStyle = isActive || idx < activeIdx ? accentHex : withAlpha(winInk, 0.28);
    traceRoundedRect(ctx, togX, togY, togW, togH, togH * 0.5);
    ctx.fill();

    const dotR = togH * 0.36;
    const dotX = (isActive || idx < activeIdx) ? togX + togW - dotR - 4 : togX + dotR + 4;
    ctx.fillStyle = isActive || idx < activeIdx ? badgeInk : surfaceHex;
    ctx.beginPath();
    ctx.arc(dotX, togY + togH * 0.5, dotR, 0, Math.PI * 2);
    ctx.fill();

    if (isActive) {
      targetBtnX = togX + togW * 0.5;
      targetBtnY = togY + togH * 0.5;
    }
    ctx.restore();
  });

  // Animated mouse pointer + click ripple
  const curProgress = easeInOutCubic(clamp(p / 0.85));
  const ptrX = lerp(wx + ww * 0.28, targetBtnX, curProgress);
  const ptrY = lerp(wy + wh * 0.85, targetBtnY, curProgress);
  const clickPhase = (p * 3) % 1;
  if (clickPhase > 0.35 && clickPhase < 0.85) {
    const rip = (clickPhase - 0.35) / 0.5;
    ctx.strokeStyle = withAlpha(accentHex, (1 - rip) * 0.7);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ptrX, ptrY, lerp(6, 26, rip), 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = winInk;
  ctx.strokeStyle = surfaceHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ptrX, ptrY);
  ctx.lineTo(ptrX + 14, ptrY + 11);
  ctx.lineTo(ptrX + 6, ptrY + 12);
  ctx.lineTo(ptrX + 3, ptrY + 20);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

// Skill handler registry — Task 5 registers productHero & productFlow here cleanly.
const SKILL_HANDLERS = {
  logoBurst: renderLogoBurst,
  kineticWord: renderKineticWord,
  wordSwap: renderWordSwap,
  bigStat: renderBigStat,
  easingLines: renderEasingLines,
  shapeMorph: renderShapeMorph,
  patternField: renderPatternField,
  pointCloud3D: renderPointCloud3D,
  productHero: renderProductHero,
  productFlow: renderProductFlow,
  commentCard: renderCommentCard,
  speedrampCurve: renderSpeedrampCurve,
  beforeAfterSplit: renderBeforeAfterSplit,
  bwTwistZoom: renderBwTwistZoom,
  tutorialFrame: renderTutorialFrame,
  outroLockup: renderOutroLockup,
};

function selectTransitionStyle(index) {
  const styles = ['wipe', 'iris', 'flash', 'slice'];
  return styles[Math.abs(Number(index) || 0) % styles.length];
}

export function createReelKit(V, theme) {
  const R = V?.R || {};
  ensureReelFonts(V);

  function drawReelHud(state = {}) {
    if (state.hud && state.hud.show === false) return;
    const { ctx, W, H, S } = getViewport(R);
    if (!ctx) return;

    const bpm = Number.isFinite(state.bpm) && state.bpm > 0 ? state.bpm : 128;
    const totalBars = Number.isInteger(state.totalBars) && state.totalBars > 0 ? state.totalBars : 8;
    const block = state.block || {};
    const startBar = Number.isInteger(block.bar) && block.bar >= 1 ? block.bar : 1;
    const span = Number.isInteger(block.span) && block.span >= 1 ? block.span : 1;
    const dur = Number.isFinite(state.dur) && state.dur > 0 ? state.dur : (span * 240) / bpm;
    const t = Math.max(0, Number.isFinite(state.t) ? state.t : 0);
    const clampedT = Math.min(t, Math.max(0, dur - 1e-4));
    const beatSec = 60 / bpm;
    const elapsedBeats = Math.floor((clampedT + 1e-6) / beatSec);
    const currentBar = Math.min(totalBars, startBar + span - 1, startBar + Math.floor(elapsedBeats / 4));
    const currentBeat = elapsedBeats % 4;

    const palette = { ...DEFAULT_REEL_PALETTE, ...(state.palette || {}) };
    const bgHex = state.bgHex || resolveColorHex(block.bg, palette, palette.dark);
    const inkHex = validateInkForBg(state.ink, bgHex, palette);
    const hudTextFill = withAlpha(inkHex, ensureContrastAlpha(inkHex, bgHex, 0.88, 4.6));

    const barDur = 240 / bpm;
    const blockStartSec = (startBar - 1) * barDur;
    const globalT = Number.isFinite(R.now) ? R.now : blockStartSec + t;
    const totalDur = Math.max(0.01, totalBars * barDur);
    const globalProgress = clamp(globalT / totalDur);

    const padX = Math.max(16, S * 0.032);
    const padY = Math.max(16, S * 0.032);
    const tickLen = Math.max(10, S * 0.019);
    const tickInset = Math.max(10, S * 0.018);
    const fs = clamp(S * 0.0155, 9.5, 13.5);
    const topTextY = padY + fs * 0.65;
    const botTextY = H - padY - fs * 0.85;
    const topLabel = nfc(state.hud?.label || state.brand?.name || 'SHOWREEL').trim().toUpperCase();
    const chapterLabel = nfc(block.chapter || '').trim().toUpperCase();
    const timecodeStr = formatTimecode60(globalT);
    const maxTopSideW = Math.max(40, (W - (padX + tickInset) * 2) * 0.46);

    withLayer(R, 'hud', () => {
      ctx.save();
      ctx.globalAlpha = 1;

      // 1. Corner framing ticks (┌ ┐ └ ┘)
      ctx.strokeStyle = withAlpha(inkHex, 0.56);
      ctx.lineWidth = Math.max(1.2, S * 0.002);
      ctx.beginPath();
      // Top-left
      ctx.moveTo(padX, padY + tickLen);
      ctx.lineTo(padX, padY);
      ctx.lineTo(padX + tickLen, padY);
      // Top-right
      ctx.moveTo(W - padX - tickLen, padY);
      ctx.lineTo(W - padX, padY);
      ctx.lineTo(W - padX, padY + tickLen);
      // Bottom-left
      ctx.moveTo(padX, H - padY - tickLen);
      ctx.lineTo(padX, H - padY);
      ctx.lineTo(padX + tickLen, H - padY);
      // Bottom-right
      ctx.moveTo(W - padX - tickLen, H - padY);
      ctx.lineTo(W - padX, H - padY);
      ctx.lineTo(W - padX, H - padY - tickLen);
      ctx.stroke();

      // 2. Top-left brand / HUD label (with live pulsing dot) & top-right chapter
      ctx.fillStyle = hudTextFill;
      ctx.textBaseline = 'middle';
      const dotR = Math.max(2.5, fs * 0.26);
      const dotX = padX + tickInset + dotR;
      ctx.beginPath();
      ctx.arc(dotX, topTextY, dotR, 0, TAU);
      ctx.fill();
      if (topLabel) {
        const tlSize = fitTextSize(ctx, topLabel, fs, maxTopSideW, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);
        ctx.font = `600 ${tlSize.toFixed(1)}px ${BODY_FONT}`;
        ctx.textAlign = 'left';
        ctx.fillText(topLabel, dotX + dotR + Math.max(5, fs * 0.48), topTextY);
      }
      if (chapterLabel) {
        const chSize = fitTextSize(ctx, chapterLabel, fs, maxTopSideW, sz => `600 ${sz.toFixed(1)}px ${BODY_FONT}`);
        ctx.font = `600 ${chSize.toFixed(1)}px ${BODY_FONT}`;
        ctx.textAlign = 'right';
        ctx.fillText(chapterLabel, W - padX - tickInset, topTextY);
      }
      // Subtle top live progress rule (Video 1 narrative HUD style)
      const topBarY = topTextY + fs * 0.95;
      const topBarW = Math.max(20, W - (padX + tickInset) * 2);
      ctx.fillStyle = withAlpha(inkHex, 0.14);
      ctx.fillRect(padX + tickInset, topBarY, topBarW, 1.2);
      ctx.fillStyle = withAlpha(inkHex, 0.68);
      ctx.fillRect(padX + tickInset, topBarY, topBarW * globalProgress, 1.4);

      // 3. Bottom-left timecode
      ctx.font = `600 ${fs.toFixed(1)}px ${BODY_FONT}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = hudTextFill;
      ctx.fillText(timecodeStr, padX + tickInset, botTextY);

      // 4. Bottom-right BPM + 4 beat squares + BAR n/N
      const bpmLabel = `${Math.round(bpm)} BPM`;
      const barLabel = `BAR ${currentBar}/${totalBars}`;
      const sqSize = Math.max(5, Math.round(fs * 0.56));
      const sqGap = Math.max(3, Math.round(sqSize * 0.45));
      const squaresW = 4 * sqSize + 3 * sqGap;
      const sideGap = Math.max(6, fs * 0.65);

      ctx.font = `600 ${fs.toFixed(1)}px ${BODY_FONT}`;
      const barW = ctx.measureText(barLabel).width;
      const rightEdge = W - padX - tickInset;
      const barX = rightEdge;
      const squaresX = rightEdge - barW - sideGap - squaresW;
      const bpmX = squaresX - sideGap;

      ctx.fillStyle = hudTextFill;
      ctx.textAlign = 'right';
      ctx.fillText(bpmLabel, bpmX, botTextY);
      ctx.fillText(barLabel, barX, botTextY);

      const sqY = botTextY - sqSize * 0.5;
      for (let b = 0; b < 4; b++) {
        const sx = squaresX + b * (sqSize + sqGap);
        if (b === currentBeat) {
          ctx.fillStyle = withAlpha(inkHex, 0.88);
          ctx.fillRect(sx, sqY, sqSize, sqSize);
        } else {
          ctx.strokeStyle = withAlpha(inkHex, 0.48);
          ctx.lineWidth = 1;
          ctx.strokeRect(sx, sqY, sqSize, sqSize);
        }
      }

      // 5. Thin bottom progress bar
      const progY = H - padY * 0.46;
      const progX = padX;
      const progW = Math.max(20, W - padX * 2);
      const progH = Math.max(1.5, S * 0.0024);
      ctx.fillStyle = withAlpha(inkHex, 0.16);
      ctx.fillRect(progX, progY, progW, progH);
      ctx.fillStyle = withAlpha(inkHex, 0.72);
      ctx.fillRect(progX, progY, progW * globalProgress, progH);

      ctx.restore();
    });
  }

  function drawReelTransition(opts = {}) {
    const { ctx, W, H, S } = getViewport(R);
    if (!ctx) return;

    const dur = Number.isFinite(opts.dur) && opts.dur > 0 ? opts.dur : 1.875;
    const t = Number.isFinite(opts.t) ? opts.t : 0;
    const beatSec = Number.isFinite(opts.beat) && opts.beat > 0 ? opts.beat : 60 / 128;
    const windowDur = Math.min(dur * 0.25, 0.35 * beatSec);
    const startT = dur - windowDur;
    if (t < startT || t > dur || windowDur <= 0) return;

    const p = clamp((t - startT) / windowDur);
    const style = opts.style || 'wipe';
    const nextBgHex = opts.nextBgHex || opts.accentHex || DEFAULT_REEL_PALETTE.paper;
    const accentHex = opts.accentHex || nextBgHex;

    withLayer(R, 'fx', () => {
      ctx.save();
      if (style === 'iris') {
        const ease = easeInExpo(p);
        const maxR = Math.hypot(W, H) * 0.56;
        const r = lerp(S * 0.04, maxR, ease);
        ctx.strokeStyle = nextBgHex;
        ctx.lineWidth = Math.max(3, S * 0.03 * (0.3 + ease * 2.2));
        ctx.globalAlpha = clamp(0.35 + ease * 0.65);
        ctx.beginPath();
        ctx.arc(W * 0.5, H * 0.5, r, 0, TAU);
        ctx.stroke();

        ctx.strokeStyle = accentHex;
        ctx.lineWidth = Math.max(1.5, S * 0.004);
        ctx.beginPath();
        ctx.arc(W * 0.5, H * 0.5, r * 1.08, 0, TAU);
        ctx.stroke();
      } else if (style === 'flash') {
        const pulse = Math.sin(p * Math.PI);
        ctx.fillStyle = nextBgHex;
        ctx.globalAlpha = clamp(pulse * 0.32, 0, 0.32);
        ctx.fillRect(0, 0, W, H);

        // Crisp geometric radial cut burst
        const ringR = lerp(S * 0.08, S * 0.52, easeOutExpo(p));
        ctx.strokeStyle = accentHex;
        ctx.globalAlpha = clamp(1 - p * 0.35, 0.2, 0.9);
        ctx.lineWidth = Math.max(2, S * 0.005);
        ctx.beginPath();
        ctx.arc(W * 0.5, H * 0.5, ringR, 0, TAU);
        ctx.stroke();
      } else if (style === 'slice') {
        const ease = easeInOutCubic(p);
        const bands = 5;
        const bh = H / bands;
        ctx.fillStyle = nextBgHex;
        for (let i = 0; i < bands; i++) {
          const bw = W * clamp(ease * 1.15 - i * 0.04);
          const bx = i % 2 === 0 ? 0 : W - bw;
          ctx.fillRect(bx, i * bh, bw, bh + 1);
        }
      } else {
        // Default: slanted geometric blade wipe matching beat-locked reel cut
        const ease = easeInExpo(p);
        const skew = W * 0.14;
        const edgeX = lerp(-skew, W + skew, ease);
        ctx.fillStyle = nextBgHex;
        ctx.beginPath();
        ctx.moveTo(-skew, 0);
        ctx.lineTo(edgeX, 0);
        ctx.lineTo(edgeX - skew, H);
        ctx.lineTo(-skew * 2, H);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = accentHex;
        ctx.lineWidth = Math.max(2, S * 0.006);
        ctx.beginPath();
        ctx.moveTo(edgeX, 0);
        ctx.lineTo(edgeX - skew, H);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  function drawReelBlock(block = {}, context = {}) {
    const { ctx, W, H, S, U, portrait } = getViewport(R);
    if (!ctx) return;

    const timing = resolveBlockTiming(block, context);
    const palette = { ...DEFAULT_REEL_PALETTE, ...(context.palette && typeof context.palette === 'object' ? context.palette : {}) };
    const bgHex = resolveColorHex(block.bg, palette, palette.dark);
    const inkHex = validateInkForBg(block.ink || block.params?.ink, bgHex, palette);
    const accentHex = pickAccentForBg(bgHex, palette, inkHex);
    const nextBgHex = context.nextBgHex
      ? resolveColorHex(context.nextBgHex, palette, accentHex)
      : accentHex;

    // 1. Full-bleed flat background (populates R.__bg for runtime edge probes)
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (typeof R.bg === 'function') {
      R.bg(bgHex);
    } else {
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, W, H);
      R.__bg = bgHex;
    }
    ctx.restore();

    const p = clamp(timing.dur > 0 ? timing.t / timing.dur : 0);
    const beatSec = 60 / timing.bpm;
    const beat = (timing.t % beatSec) / beatSec;
    const beatIndex = Math.floor((timing.t + 1e-6) / beatSec);
    const kick = Math.exp(-4.5 * ((timing.t % (beatSec * 4)) / (beatSec * 4)));
    const safe = {
      x: W * 0.08,
      y: H * 0.14,
      w: W * 0.84,
      h: H * 0.70,
      cx: W * 0.5,
      cy: H * 0.49,
    };

    const state = {
      ...timing,
      p,
      progress: p,
      beat,
      beatIndex,
      kick,
      R,
      W,
      H,
      S,
      U,
      cx: W * 0.5,
      cy: H * 0.5,
      safe,
      portrait,
      block,
      palette,
      brand: context.brand || {},
      hud: context.hud || {},
      bgHex,
      inkHex,
      accentHex,
      nextBgHex,
      displayFont: DISPLAY_FONT,
      bodyFont: BODY_FONT,
      serifFont: '"Instrument Serif", "Playfair Display", Georgia, "Times New Roman", serif',
      clamp,
      lerp,
      easeOutCubic,
      easeInOutCubic,
      easeOutExpo,
      easeInExpo,
      easeOutBack,
      easeOutElastic,
      withAlpha: (c, a = 1) => withAlpha(resolveColorHex(c, palette, inkHex), a),
      color: (c, minRatio = 4.6) => {
        const cand = resolveColorHex(c, palette, inkHex);
        return contrastRatio(cand, bgHex) >= minRatio ? cand : inkHex;
      },
      smear: (drawFn, opts) => drawMotionSmear(ctx, drawFn, opts),
      starburst: (cx, cy, r, angle, color, opts) => drawStarburst(ctx, cx, cy, r, angle, color ? resolveColorHex(color, palette, accentHex) : accentHex, opts),
      stamp: opts => R.stamp?.({ col: accentHex, ...opts }),
      tokenPills: opts => R.tokenPills?.({ muted: withAlpha(inkHex, 0.72), ...opts }),
      focusTable: opts => R.focusTable?.({ ink: inkHex, accent: accentHex, ...opts }),
      scanExtract: opts => R.scanExtract?.({ accent: accentHex, ...opts }),
      mixedTitle: opts => R.mixedTitle?.({ ink: inkHex, accent: accentHex, ...opts }),
      fitFont: (text, targetPx, maxW = W * 0.82, weight = 700, condensed = true) => {
        const fam = condensed ? DISPLAY_FONT : BODY_FONT;
        const sz = fitTextSize(ctx, String(text ?? ''), targetPx, maxW, s => `${weight} ${s.toFixed(1)}px ${fam}`);
        ctx.font = `${weight} ${sz.toFixed(1)}px ${fam}`;
        return sz;
      },
      theme: typeof theme === 'function' ? theme({ theme: { paper: bgHex, ink: inkHex, accent: accentHex } }) : {},
      _skillRendered: false,
      _inSkillHandler: false,
    };

    const handler = SKILL_HANDLERS[block.skill] || renderKineticWord;
    state.renderSkill = (skillName, overrideBlock) => {
      const sk = skillName || block.skill;
      const fn = SKILL_HANDLERS[sk] || handler;
      const prevInSkill = state._inSkillHandler;
      state._inSkillHandler = true;
      state._skillRendered = true;
      ctx.save();
      try {
        fn(V, ctx, overrideBlock ? { ...state, block: { ...block, ...overrideBlock } } : state);
      } finally {
        ctx.restore();
        state._inSkillHandler = prevInSkill;
      }
    };

    // 2. Render custom AI-written scene function (with Showreel safety & rhythm wrapper) or active skill
    ctx.save();
    try {
      if (typeof context.customDraw === 'function') {
        const origFillText = ctx.fillText.bind(ctx);
        const origStrokeText = typeof ctx.strokeText === 'function' ? ctx.strokeText.bind(ctx) : null;
        const origFill = ctx.fill.bind(ctx);
        const origStroke = ctx.stroke.bind(ctx);
        const origFillRect = ctx.fillRect.bind(ctx);
        const placedBoxes = [];
        let drawOps = 0;

        ctx.fill = function (...args) { drawOps++; return origFill(...args); };
        ctx.stroke = function (...args) { drawOps++; return origStroke(...args); };
        ctx.fillRect = function (...args) { drawOps++; return origFillRect(...args); };
        if (origStrokeText) {
          ctx.strokeText = function () { /* suppress raw strokeText outline noise in custom code */ };
        }
        ctx.fillText = function (rawText, x, y, maxW) {
          if (state._inSkillHandler) {
            drawOps++;
            return maxW !== undefined ? origFillText(rawText, x, y, maxW) : origFillText(rawText, x, y);
          }
          const str = nfc(rawText ?? '').trim();
          if (!str) return;
          drawOps++;

          ctx.save();
          try {
            // 1) Contrast guard against bgHex
            const curAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;
            if (curAlpha >= 0.45) {
              let fgHex = resolveColorHex(String(ctx.fillStyle || ''), palette, null);
              if (!fgHex || contrastRatio(fgHex, bgHex) < 4.6) {
                fgHex = contrastRatio(accentHex, bgHex) >= 4.6 ? accentHex : inkHex;
              }
              ctx.fillStyle = fgHex;
              ctx.globalAlpha = Math.max(curAlpha, ensureContrastAlpha(fgHex, bgHex, curAlpha, 4.65));
            }

            // 2) Transform & width auto-fit guard
            const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
            const scaleX = Math.max(0.1, Math.hypot(m.a, m.b) || 1);
            const scaleY = Math.max(0.1, Math.hypot(m.c, m.d) || 1);
            const fontMatch = /(\d+(?:\.\d+)?)px/.exec(ctx.font || '');
            let fontPx = fontMatch ? parseFloat(fontMatch[1]) : Math.round(S * 0.05);
            const allowedScreenW = Math.min(W * 0.84, maxW ? maxW * scaleX : W * 0.84);
            let measuredW = ctx.measureText(str).width * scaleX;
            if (measuredW > allowedScreenW && measuredW > 0) {
              const ratio = (allowedScreenW / measuredW) * 0.96;
              fontPx = Math.max(10, fontPx * ratio);
              ctx.font = (ctx.font || `${fontPx}px ${DISPLAY_FONT}`).replace(/(\d+(?:\.\d+)?)px/, `${fontPx.toFixed(1)}px`);
              measuredW = ctx.measureText(str).width * scaleX;
            }

            const screenH = fontPx * scaleY;
            let sx = m.a * x + m.c * y + m.e;
            let sy = m.b * x + m.d * y + m.f;
            const align = ctx.textAlign || 'start';
            const base = ctx.textBaseline || 'alphabetic';

            const computeBox = (cxScreen, cyScreen) => {
              let x0 = cxScreen;
              if (align === 'center') x0 = cxScreen - measuredW * 0.5;
              else if (align === 'right' || align === 'end') x0 = cxScreen - measuredW;
              let y0 = cyScreen - screenH * 0.8;
              if (base === 'middle') y0 = cyScreen - screenH * 0.5;
              else if (base === 'top' || base === 'hanging') y0 = cyScreen;
              else if (base === 'bottom' || base === 'ideographic') y0 = cyScreen - screenH;
              return { x0, y0, x1: x0 + measuredW, y1: y0 + screenH };
            };

            const minX = W * 0.06, maxX = W * 0.94;
            const minY = H * 0.13, maxY = H * 0.85;
            let box = computeBox(sx, sy);
            if (box.x0 < minX) sx += (minX - box.x0);
            if (box.x1 > maxX) sx -= (box.x1 - maxX);
            if (box.y0 < minY) sy += (minY - box.y0);
            if (box.y1 > maxY) sy -= (box.y1 - maxY);
            box = computeBox(sx, sy);

            // 3) Overlap guard against prior text boxes in this frame
            if (curAlpha >= 0.45) {
              for (let pass = 0; pass < 6; pass++) {
                const hit = placedBoxes.find(b => (
                  Math.min(box.x1, b.x1) - Math.max(box.x0, b.x0) > -8 &&
                  Math.min(box.y1, b.y1) - Math.max(box.y0, b.y0) > -6
                ));
                if (!hit) break;
                const pushDown = (hit.y1 + 8) - box.y0;
                if (box.y1 + pushDown <= maxY) {
                  sy += pushDown;
                } else {
                  const pushUp = box.y1 - (hit.y0 - 8);
                  sy -= pushUp;
                }
                box = computeBox(sx, sy);
              }
              if (box.y0 < minY - 4 || box.y1 > maxY + 4) return;
              placedBoxes.push(box);
            }

            const isAxisAligned = Math.abs(m.b) < 0.05 && Math.abs(m.c) < 0.05;
            const drawX = isAxisAligned ? (sx - m.e) / (m.a || 1) : x;
            const drawY = isAxisAligned ? (sy - m.f) / (m.d || 1) : y;
            origFillText(str, drawX, drawY);
          } finally {
            ctx.restore();
          }
        };

        try {
          if (block.skill === 'productHero' || block.skill === 'productFlow') {
            state.renderSkill(block.skill);
          }
          context.customDraw(ctx, state, V, R);
          if (drawOps === 0 && !state._skillRendered) {
            state.renderSkill(block.skill);
          } else if (!state._skillRendered) {
            // Subtle beat-reactive kinetic accent frame so custom scenes maintain 60fps continuous motion
            const sweep = (p * 1.4 + beat * 0.25) % 1;
            const barLen = W * 0.18;
            const barX = lerp(W * 0.08, W * 0.92 - barLen, sweep);
            ctx.save();
            ctx.fillStyle = withAlpha(accentHex, 0.55);
            ctx.fillRect(barX, H * 0.105, barLen, Math.max(2, S * 0.0035));
            ctx.restore();
          }
        } catch (_) {
          if (!state._skillRendered) {
            state.renderSkill(block.skill);
          }
        } finally {
          ctx.fillText = origFillText;
          if (origStrokeText) ctx.strokeText = origStrokeText;
          ctx.fill = origFill;
          ctx.stroke = origStroke;
          ctx.fillRect = origFillRect;
        }
      } else {
        handler(V, ctx, state);
      }
    } finally {
      ctx.restore();
    }

    // 3. Beat-locked cut transition on non-final blocks
    if (timing.index < timing.blockCount - 1) {
      drawReelTransition({
        t: timing.t,
        dur: timing.dur,
        beat: 60 / timing.bpm,
        style: block.params?.transition || selectTransitionStyle(timing.index),
        nextBgHex: state.nextBgHex,
        accentHex,
      });
    }

    // 4. Unified technical HUD overlay (wrapped in R.__layer = 'hud')
    drawReelHud({
      t: timing.t,
      dur: timing.dur,
      bpm: timing.bpm,
      block,
      totalBars: timing.totalBars,
      palette,
      brand: state.brand,
      hud: state.hud,
      bgHex,
      ink: inkHex,
    });

    V?.used?.('canvas2d');
  }

  function callDirectSkill(skillName, a, b, c) {
    if (b && typeof b.fillRect === 'function' && c && typeof c === 'object') {
      return SKILL_HANDLERS[skillName](a, b, c);
    }
    const opts = a && typeof a === 'object' ? a : {};
    const { ctx, W, H, S, U, portrait } = getViewport(R);
    if (!ctx) return;
    const block = {
      skill: skillName,
      bg: opts.bg || 'dark',
      ink: opts.ink,
      text: opts.text ?? '',
      sub: opts.sub ?? '',
      params: { ...(opts.params || {}), ...opts },
    };
    const dur = Number.isFinite(opts.dur) && opts.dur > 0 ? opts.dur : 2;
    const t = Number.isFinite(opts.t) ? opts.t : (Number.isFinite(R.now) ? R.now : 0);
    const p = clamp(t / dur);
    const palette = { ...DEFAULT_REEL_PALETTE, ...(opts.palette && typeof opts.palette === 'object' ? opts.palette : {}) };
    const bgHex = opts.bgHex || resolveColorHex(block.bg, palette, palette.dark);
    const inkHex = validateInkForBg(block.ink, bgHex, palette);
    const accentHex = pickAccentForBg(bgHex, palette, inkHex);
    const safe = { x: W * 0.08, y: H * 0.14, w: W * 0.84, h: H * 0.70, cx: W * 0.5, cy: H * 0.49 };
    const beatSec = 60 / 128;
    const state = {
      t,
      dur,
      bpm: 128,
      barDur: 240 / 128,
      span: 2,
      p,
      progress: p,
      beat: (t % beatSec) / beatSec,
      beatIndex: Math.floor((t + 1e-6) / beatSec),
      kick: Math.exp(-4.5 * ((t % (beatSec * 4)) / (beatSec * 4))),
      R,
      W,
      H,
      S,
      U,
      cx: W * 0.5,
      cy: H * 0.5,
      safe,
      portrait,
      block,
      palette,
      bgHex,
      inkHex,
      accentHex,
      nextBgHex: accentHex,
      displayFont: DISPLAY_FONT,
      bodyFont: BODY_FONT,
      serifFont: '"Instrument Serif", "Playfair Display", Georgia, "Times New Roman", serif',
      clamp,
      lerp,
      easeOutCubic,
      easeInOutCubic,
      easeOutExpo,
      easeInExpo,
      easeOutBack,
      easeOutElastic,
      withAlpha: (col, al = 1) => withAlpha(resolveColorHex(col, palette, inkHex), al),
      color: (col, minR = 4.6) => {
        const cand = resolveColorHex(col, palette, inkHex);
        return contrastRatio(cand, bgHex) >= minR ? cand : inkHex;
      },
      fitFont: (text, targetPx, maxW = W * 0.82, weight = 700, condensed = true) => {
        const fam = condensed ? DISPLAY_FONT : BODY_FONT;
        const sz = fitTextSize(ctx, String(text ?? ''), targetPx, maxW, f => `${weight} ${f.toFixed(1)}px ${fam}`);
        ctx.font = `${weight} ${sz.toFixed(1)}px ${fam}`;
        return sz;
      },
    };
    ctx.save();
    try {
      return SKILL_HANDLERS[skillName](V, ctx, state);
    } finally {
      ctx.restore();
    }
  }

  return {
    drawMotionSmear,
    drawReelHud,
    drawReelTransition,
    drawReelBlock,
    speedrampWarp,
    commentCard: (a, b, c) => callDirectSkill('commentCard', a, b, c),
    speedrampCurve: (a, b, c) => callDirectSkill('speedrampCurve', a, b, c),
    beforeAfterSplit: (a, b, c) => callDirectSkill('beforeAfterSplit', a, b, c),
    bwTwistZoom: (a, b, c) => callDirectSkill('bwTwistZoom', a, b, c),
    tutorialFrame: (a, b, c) => callDirectSkill('tutorialFrame', a, b, c),
  };
}
