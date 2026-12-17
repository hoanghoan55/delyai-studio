/* ============================================================
 * Delyai Studio — Stickman 2D Motion FX Pack 2 (Pure Canvas2D ESM)
 * Zero external imports | Zero DOM | 100% deterministic
 * ============================================================ */

export const STICKMAN_EXTRA_FX = [
  'speedLines',
  'explosionComic',
  'heartPop',
  'angerVein',
  'moneyRain',
  'sparkleShine',
  'shockBolts',
  'rainStreaks2d',
];

function clamp01(v) {
  return Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
}

function easeOutCubic(p) {
  const t = clamp01(p);
  return 1 - Math.pow(1 - t, 3);
}

function mulberry32(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawHeartPath(ctx, r) {
  ctx.beginPath();
  ctx.moveTo(0, r * 0.35);
  ctx.bezierCurveTo(r * 0.05, -r * 0.2, r * 0.95, -r * 0.2, r * 0.95, r * 0.42);
  ctx.bezierCurveTo(r * 0.95, r * 0.85, r * 0.42, r * 1.15, 0, r * 1.45);
  ctx.bezierCurveTo(-r * 0.42, r * 1.15, -r * 0.95, r * 0.85, -r * 0.95, r * 0.42);
  ctx.bezierCurveTo(-r * 0.95, -r * 0.2, -r * 0.05, -r * 0.2, 0, r * 0.35);
  ctx.closePath();
}

function drawStar4Path(ctx, outerR, innerR) {
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const rad = i % 2 === 0 ? outerR : innerR;
    const ang = (i * Math.PI) / 4;
    const px = Math.cos(ang) * rad;
    const py = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawStarburstPath(ctx, spikes, outerR, innerR, jitterFn) {
  ctx.beginPath();
  const total = spikes * 2;
  for (let i = 0; i < total; i += 1) {
    const a = (i / total) * Math.PI * 2;
    const baseR = i % 2 === 0 ? outerR : innerR;
    const r = baseR * (0.86 + jitterFn(i) * 0.28);
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

const FX_RENDERERS = {
  // 1. Anime speed lines converging around { x, y, w, h }
  speedLines(ctx, o) {
    const x = o.x ?? 0;
    const y = o.y ?? 0;
    const w = o.w ?? o.size * 3;
    const h = o.h ?? o.size * 3;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const maxR = Math.hypot(w, h) * 0.56;
    const minClearR = Math.min(w, h) * 0.34;
    const count = 44;
    const tick = Math.floor((o.t || 0) * 14);
    const r = mulberry32((o.seed || 1) * 97 + tick * 13);

    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    ctx.fillStyle = o.color || o.stroke;
    for (let i = 0; i < count; i += 1) {
      const baseAngle = (i / count) * Math.PI * 2;
      const jitter = (r() - 0.5) * 0.045;
      const a = baseAngle + jitter;
      const innerR = minClearR + r() * (maxR - minClearR) * 0.42;
      const spread = (0.008 + r() * 0.016);
      const tipX = cx + Math.cos(a) * innerR;
      const tipY = cy + Math.sin(a) * innerR;
      const outX1 = cx + Math.cos(a - spread) * (maxR * 1.15);
      const outY1 = cy + Math.sin(a - spread) * (maxR * 1.15);
      const outX2 = cx + Math.cos(a + spread) * (maxR * 1.15);
      const outY2 = cy + Math.sin(a + spread) * (maxR * 1.15);

      ctx.globalAlpha = 0.45 + r() * 0.45;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(outX1, outY1);
      ctx.lineTo(outX2, outY2);
      ctx.closePath();
      ctx.fill();
    }
  },

  // 2. Multi-layered comic explosion driven by progress (0..1)
  explosionComic(ctx, o) {
    const p = clamp01(o.progress);
    const ep = easeOutCubic(p);
    const fade = p > 0.72 ? clamp01(1 - (p - 0.72) / 0.28) : 1;
    const r = mulberry32((o.seed || 1) * 31);
    const jitters = Array.from({ length: 28 }, () => r());
    const radius = o.size * (0.28 + ep * 0.85);

    ctx.translate(o.x, o.y);
    ctx.globalAlpha *= fade;

    // Expanding round smoke puffs
    const puffCount = 8;
    for (let i = 0; i < puffCount; i += 1) {
      const a = (i / puffCount) * Math.PI * 2 + jitters[i] * 0.35;
      const dist = radius * (0.55 + ep * 0.52);
      const pr = o.size * (0.14 + jitters[i + 8] * 0.12) * (0.65 + ep * 0.55);
      const px = Math.cos(a) * dist;
      const py = Math.sin(a) * dist;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fillStyle = '#e5e7eb';
      ctx.fill();
      ctx.lineWidth = Math.max(2, o.size * 0.025);
      ctx.strokeStyle = o.stroke;
      ctx.stroke();
    }

    // Outer red-orange jagged burst
    drawStarburstPath(ctx, 12, radius, radius * 0.52, (i) => jitters[i % jitters.length]);
    ctx.fillStyle = o.color || '#ef4444';
    ctx.fill();
    ctx.lineWidth = Math.max(2.5, o.size * 0.032);
    ctx.strokeStyle = o.stroke;
    ctx.stroke();

    // Mid orange burst
    ctx.save();
    ctx.rotate(0.22);
    drawStarburstPath(ctx, 10, radius * 0.74, radius * 0.38, (i) => jitters[(i + 5) % jitters.length]);
    ctx.fillStyle = '#f97316';
    ctx.fill();
    ctx.restore();

    // Bright yellow inner core
    drawStarburstPath(ctx, 8, radius * 0.48, radius * 0.24, (i) => jitters[(i + 11) % jitters.length]);
    ctx.fillStyle = '#fde047';
    ctx.fill();
  },

  // 3. Five hearts popping and floating upward by progress (0..1)
  heartPop(ctx, o) {
    const p = clamp01(o.progress);
    const r = mulberry32((o.seed || 1) * 53);
    const mainCol = o.color || '#f43f5e';
    const altCols = [mainCol, '#fb7185', '#ec4899', '#fda4af', mainCol];

    for (let i = 0; i < 5; i += 1) {
      const delay = i * 0.08;
      const lp = clamp01((p - delay) / (1 - delay));
      if (lp <= 0) continue;

      const spreadX = (i - 2) * o.size * 0.28 + (r() - 0.5) * o.size * 0.16;
      const sway = Math.sin(lp * Math.PI * 2 + i * 1.4) * o.size * 0.09;
      const rise = easeOutCubic(lp) * o.size * (0.95 + r() * 0.45);
      const popScale = lp < 0.25 ? easeOutCubic(lp / 0.25) * 1.15 : 1.15 - (lp - 0.25) * 0.35;
      const alpha = lp > 0.65 ? clamp01(1 - (lp - 0.65) / 0.35) : 1;
      const hr = o.size * (0.12 + r() * 0.05) * popScale;

      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(o.x + spreadX + sway, o.y - rise);
      ctx.rotate(Math.sin(lp * Math.PI + i) * 0.22);
      drawHeartPath(ctx, hr);
      ctx.fillStyle = altCols[i % altCols.length];
      ctx.fill();
      ctx.lineWidth = Math.max(1.8, hr * 0.16);
      ctx.strokeStyle = o.stroke;
      ctx.stroke();
      ctx.restore();
    }
  },

  // 4. Anime 4-corner red anger vein throbbing with t
  angerVein(ctx, o) {
    const beat = 1 + Math.sin((o.t || 0) * 10.5) * 0.13 + Math.sin((o.t || 0) * 21) * 0.04;
    const rad = o.size * 0.38 * beat;
    const col = o.color || '#ef4444';

    ctx.translate(o.x, o.y);
    ctx.lineWidth = Math.max(3, o.size * 0.075);

    for (let i = 0; i < 4; i += 1) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2 + Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(rad * 0.28, -rad * 0.92);
      ctx.quadraticCurveTo(rad * 0.28, -rad * 0.28, rad * 0.92, -rad * 0.28);
      // Crisp dark outer stroke + vibrant red inner stroke
      ctx.strokeStyle = o.stroke;
      ctx.lineWidth = Math.max(5, o.size * 0.115);
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.6, o.size * 0.062);
      ctx.stroke();
      ctx.restore();
    }
  },

  // 5. 14 green bills & gold coins falling and rotating smoothly inside size * 2
  moneyRain(ctx, o) {
    const span = o.size * 2;
    const half = span / 2;
    const r = mulberry32((o.seed || 1) * 71);
    const time = o.t || 0;
    const billCol = o.color || '#22c55e';

    for (let i = 0; i < 14; i += 1) {
      const isCoin = i % 3 === 2;
      const baseX = (r() - 0.5) * span;
      const phase = r();
      const speed = 0.32 + r() * 0.28;
      const cycle = ((time * speed + phase) % 1 + 1) % 1;
      const py = o.y - half + cycle * span;
      const swayX = Math.sin(time * (2.6 + r() * 1.8) + i * 1.7) * o.size * 0.14;
      const rot = Math.sin(time * 3.1 + i * 2.1) * 0.65;
      const flip = Math.cos(time * 4.2 + i * 1.3);
      const edgeFade = cycle < 0.12 ? cycle / 0.12 : cycle > 0.86 ? (1 - cycle) / 0.14 : 1;

      ctx.save();
      ctx.globalAlpha *= clamp01(edgeFade);
      ctx.translate(o.x + baseX + swayX, py);
      ctx.rotate(rot);

      if (isCoin) {
        const cr = o.size * 0.085;
        ctx.scale(Math.max(0.28, Math.abs(flip)), 1);
        ctx.beginPath();
        ctx.arc(0, 0, cr, 0, Math.PI * 2);
        ctx.fillStyle = '#facc15';
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, cr * 0.18);
        ctx.strokeStyle = o.stroke;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, cr * 0.62, 0, Math.PI * 2);
        ctx.strokeStyle = '#ca8a04';
        ctx.lineWidth = Math.max(1.2, cr * 0.12);
        ctx.stroke();
      } else {
        const bw = o.size * 0.26;
        const bh = o.size * 0.13;
        ctx.scale(1, Math.max(0.35, Math.abs(flip)));
        ctx.fillStyle = billCol;
        ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
        ctx.lineWidth = Math.max(1.6, o.size * 0.015);
        ctx.strokeStyle = o.stroke;
        ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
        ctx.beginPath();
        ctx.ellipse(0, 0, bw * 0.2, bh * 0.32, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#86efac';
        ctx.fill();
      }
      ctx.restore();
    }
  },

  // 6. Six 4-point sparkles rotating & twinkling around (x, y) by t
  sparkleShine(ctx, o) {
    const r = mulberry32((o.seed || 1) * 113);
    const time = o.t || 0;
    const col = o.color || '#fde047';

    for (let i = 0; i < 6; i += 1) {
      const ang = (i / 6) * Math.PI * 2 + (r() - 0.5) * 0.45;
      const dist = o.size * (0.28 + r() * 0.46);
      const phase = r() * Math.PI * 2;
      const pulse = 0.5 + 0.5 * Math.sin(time * (4.2 + r() * 2.4) + phase);
      const outerR = o.size * (0.1 + r() * 0.09) * (0.45 + pulse * 0.75);
      const px = o.x + Math.cos(ang) * dist;
      const py = o.y + Math.sin(ang) * dist;

      ctx.save();
      ctx.globalAlpha *= 0.35 + pulse * 0.65;
      ctx.translate(px, py);
      ctx.rotate(time * (i % 2 === 0 ? 1.1 : -1.1) + phase);
      drawStar4Path(ctx, outerR, outerR * 0.24);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = Math.max(1.4, outerR * 0.12);
      ctx.strokeStyle = o.stroke;
      ctx.stroke();
      ctx.restore();
    }
  },

  // 7. Four jagged shock bolts radiating around top of head by progress
  shockBolts(ctx, o) {
    const p = clamp01(o.progress);
    const ep = easeOutCubic(p);
    const fade = p > 0.78 ? clamp01(1 - (p - 0.78) / 0.22) : 1;
    const angles = [-2.45, -1.9, -1.24, -0.69];
    const col = o.color || '#facc15';
    const len = o.size * (0.35 + ep * 0.52);

    ctx.globalAlpha *= fade;
    angles.forEach((ang, idx) => {
      const startR = o.size * 0.26;
      const sx = o.x + Math.cos(ang) * startR;
      const sy = o.y + Math.sin(ang) * startR;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      const nx = -dy;
      const ny = dx;
      const zig = o.size * 0.08 * (idx % 2 === 0 ? 1 : -1);

      const p1x = sx + dx * len * 0.34 + nx * zig;
      const p1y = sy + dy * len * 0.34 + ny * zig;
      const p2x = sx + dx * len * 0.64 - nx * zig * 0.85;
      const p2y = sy + dy * len * 0.64 - ny * zig * 0.85;
      const p3x = sx + dx * len;
      const p3y = sy + dy * len;

      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.lineTo(p3x, p3y);

      ctx.strokeStyle = o.stroke;
      ctx.lineWidth = Math.max(4.5, o.size * 0.065);
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.2, o.size * 0.032);
      ctx.stroke();
    });
  },

  // 8. Diagonal 2D rain streaks + bottom splash ripples across { x, y, w, h }
  rainStreaks2d(ctx, o) {
    const x = o.x ?? 0;
    const y = o.y ?? 0;
    const w = o.w ?? o.size * 3;
    const h = o.h ?? o.size * 3;
    const time = o.t || 0;
    const r = mulberry32((o.seed || 1) * 149);
    const col = o.color || '#93c5fd';

    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    // Diagonal falling rain streaks
    const drops = 38;
    const slantX = -Math.max(12, w * 0.035);
    const lenY = Math.max(22, h * 0.09);
    ctx.strokeStyle = col;
    for (let i = 0; i < drops; i += 1) {
      const rx = r();
      const phase = r();
      const speed = 1.25 + r() * 0.75;
      const cyc = ((time * speed + phase) % 1 + 1) % 1;
      const px = x + rx * (w + Math.abs(slantX) * 2) - Math.abs(slantX) + cyc * slantX * 1.4;
      const py = y - lenY + cyc * (h + lenY * 1.5);
      ctx.globalAlpha = 0.28 + r() * 0.42;
      ctx.lineWidth = 1.2 + r() * 1.2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + slantX * 0.45, py + lenY * (0.7 + r() * 0.5));
      ctx.stroke();
    }

    // Subtle splash ellipses near bottom edge
    const splashes = 10;
    const floorBand = Math.max(16, h * 0.08);
    for (let i = 0; i < splashes; i += 1) {
      const sx = x + (0.06 + r() * 0.88) * w;
      const sy = y + h - floorBand * (0.2 + r() * 0.7);
      const sp = ((time * (1.4 + r() * 0.9) + r()) % 1 + 1) % 1;
      const radX = (6 + r() * 10) * easeOutCubic(sp);
      const radY = radX * 0.34;
      ctx.globalAlpha = (1 - sp) * 0.55;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(sx, sy, Math.max(1, radX), Math.max(0.6, radY), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  },
};

export function drawStickmanExtraFx(ctx, kind, opts = {}) {
  const fn = FX_RENDERERS[kind];
  if (!ctx || !fn) return;
  const o = {
    x: opts.x ?? 0,
    y: opts.y ?? 0,
    w: opts.w,
    h: opts.h,
    size: Number.isFinite(opts.size) ? opts.size : 120,
    progress: Number.isFinite(opts.progress) ? opts.progress : 0.5,
    t: Number.isFinite(opts.t) ? opts.t : 0,
    color: opts.color,
    stroke: opts.stroke || '#111827',
    seed: Number.isFinite(opts.seed) ? opts.seed : 1,
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  fn(ctx, o);
  ctx.restore();
}