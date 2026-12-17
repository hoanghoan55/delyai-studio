// stickman-extra3.js — Delyai Studio (kit:stickman)
// Pure Canvas2D vector stages & handheld props (deterministic, zero external assets)

export const STICKMAN_EXTRA3_STAGES = [
  'bedroom',
  'cinema',
  'podcastStudio',
  'spaceDeck',
  'concertStage',
  'rainyBusStop',
];

export const STICKMAN_EXTRA3_PROPS = [
  'mic2d',
  'camera2d',
  'pizza2d',
  'trophy2d',
  'hammer2d',
  'book2d',
  'balloon2d',
  'sign2d',
];

const INK = '#111827';

// ---------------------------------------------------------------------------
// Deterministic math & Canvas2D helpers (no Math.random)
// ---------------------------------------------------------------------------

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, u) {
  return a + (b - a) * u;
}

function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function fillStrokeRoundRect(ctx, x, y, w, h, r, fill, stroke = INK, lw = 2.5) {
  roundRectPath(ctx, x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke && lw > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// WORLD STAGES
// ---------------------------------------------------------------------------

function drawCinemaStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const portrait = H > W;
  const u = Math.min(W, H);
  const lw = clamp(u * 0.004, 2, 3);

  // Dark cinema interior backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  bgGrad.addColorStop(0, '#0B0F19');
  bgGrad.addColorStop(1, '#1A1423');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, groundY);

  // Subtle side acoustic curtains
  const curtainW = W * (portrait ? 0.08 : 0.11);
  ctx.fillStyle = '#3B0D18';
  ctx.fillRect(0, 0, curtainW, groundY);
  ctx.fillRect(W - curtainW, 0, curtainW, groundY);
  ctx.strokeStyle = 'rgba(17,24,39,0.55)';
  ctx.lineWidth = 2;
  for (let i = 1; i <= 3; i++) {
    const cxL = (curtainW / 4) * i;
    const cxR = W - curtainW + (curtainW / 4) * i;
    ctx.beginPath();
    ctx.moveTo(cxL, 0);
    ctx.lineTo(cxL, groundY);
    ctx.moveTo(cxR, 0);
    ctx.lineTo(cxR, groundY);
    ctx.stroke();
  }

  // Large glowing movie screen in background
  const scrW = portrait ? W * 0.78 : W * 0.64;
  const scrH = Math.min(horizonY * 0.72, scrW * 0.46);
  const scrX = (W - scrW) * 0.5 - camX * 0.14;
  const scrY = H * 0.09;

  // Ambient screen spill glow
  const shimmer = 0.85 + 0.15 * Math.sin(t * 2.1);
  const spill = ctx.createRadialGradient(
    scrX + scrW * 0.5,
    scrY + scrH * 0.5,
    scrH * 0.2,
    scrX + scrW * 0.5,
    scrY + scrH * 0.6,
    scrW * 0.78
  );
  spill.addColorStop(0, `rgba(186, 230, 253, ${0.22 * shimmer})`);
  spill.addColorStop(0.55, `rgba(96, 165, 250, ${0.09 * shimmer})`);
  spill.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = spill;
  ctx.fillRect(0, 0, W, groundY);

  // Screen frame & softly illuminated canvas (no text)
  fillStrokeRoundRect(ctx, scrX - 8, scrY - 8, scrW + 16, scrH + 16, 8, '#0F172A', INK, lw);
  const scrGrad = ctx.createLinearGradient(scrX, scrY, scrX + scrW, scrY + scrH);
  scrGrad.addColorStop(0, '#E0F2FE');
  scrGrad.addColorStop(0.5, '#F8FAFC');
  scrGrad.addColorStop(1, '#BAE6FD');
  fillStrokeRoundRect(ctx, scrX, scrY, scrW, scrH, 4, scrGrad, INK, lw * 0.85);

  // Gentle moving light band on screen (purely abstract)
  ctx.save();
  roundRectPath(ctx, scrX, scrY, scrW, scrH, 4);
  ctx.clip();
  const bandX = scrX + ((t * 32) % (scrW + 140)) - 70;
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.moveTo(bandX, scrY);
  ctx.lineTo(bandX + 54, scrY);
  ctx.lineTo(bandX + 14, scrY + scrH);
  ctx.lineTo(bandX - 40, scrY + scrH);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Tiered red cinema seats (3 rows from back to front)
  const aisleGap = portrait ? W * 0.16 : W * 0.12;
  const rows = [
    { y: horizonY + (groundY - horizonY) * 0.08, scale: 0.72, col: '#7F1D1D', par: 0.22 },
    { y: horizonY + (groundY - horizonY) * 0.42, scale: 0.86, col: '#991B1B', par: 0.3 },
    { y: groundY - 4, scale: 1.0, col: '#B91C1C', par: 0.38 },
  ];

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const seatW = clamp(u * 0.085, 34, 58) * row.scale;
    const seatH = seatW * 0.92;
    const stepY = row.y;

    // Tier riser strip
    ctx.fillStyle = '#1E1B2E';
    ctx.fillRect(0, stepY - seatH * 0.28, W, seatH * 0.32);

    // Warm amber aisle step lights on left & right of center aisle
    const aisleCenter = W * 0.5 - camX * row.par;
    const lightLX = aisleCenter - aisleGap * 0.52;
    const lightRX = aisleCenter + aisleGap * 0.52;
    for (const lx of [lightLX, lightRX]) {
      const lg = ctx.createRadialGradient(lx, stepY - 6, 1, lx, stepY - 6, 18 * row.scale);
      lg.addColorStop(0, 'rgba(251, 191, 36, 0.85)');
      lg.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, stepY - 6, 18 * row.scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FDE68A';
      ctx.fillRect(lx - 4, stepY - 8, 8, 3.5);
    }

    // Draw seats left and right of the aisle
    const spacing = seatW + 6 * row.scale;
    const drawSeat = (sx) => {
      fillStrokeRoundRect(ctx, sx, stepY - seatH, seatW, seatH * 0.85, 7 * row.scale, row.col, INK, lw * 0.85);
      // Top headrest cushion highlight
      fillStrokeRoundRect(
        ctx,
        sx + seatW * 0.14,
        stepY - seatH + 4,
        seatW * 0.72,
        seatH * 0.22,
        4 * row.scale,
        '#DC2626',
        INK,
        lw * 0.55
      );
      // Armrests
      fillStrokeRoundRect(ctx, sx - 3, stepY - seatH * 0.42, 6, seatH * 0.35, 2, '#450A0A', INK, lw * 0.6);
      fillStrokeRoundRect(ctx, sx + seatW - 3, stepY - seatH * 0.42, 6, seatH * 0.35, 2, '#450A0A', INK, lw * 0.6);
    };

    for (let sx = aisleCenter - aisleGap * 0.62 - seatW; sx > -seatW; sx -= spacing) {
      drawSeat(sx);
    }
    for (let sx = aisleCenter + aisleGap * 0.62; sx < W + seatW; sx += spacing) {
      drawSeat(sx);
    }
  }

  // Clean dark cinema carpet below groundY (subtitle safe below H * 0.84)
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H);
  floorGrad.addColorStop(0, '#271324');
  floorGrad.addColorStop(1, '#120914');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();
}

function drawPodcastStudioStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const portrait = H > W;
  const u = Math.min(W, H);
  const lw = clamp(u * 0.004, 2, 3);

  // Dark soundproof studio wall
  const wallGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  wallGrad.addColorStop(0, '#111827');
  wallGrad.addColorStop(1, '#1E293B');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, W, groundY);

  // Acoustic foam wedge grid panel on back wall
  const panelW = portrait ? W * 0.84 : W * 0.68;
  const panelH = Math.min(horizonY * 0.72, u * 0.48);
  const panelX = (W - panelW) * 0.5 - camX * 0.18;
  const panelY = H * 0.11;

  fillStrokeRoundRect(ctx, panelX, panelY, panelW, panelH, 10, '#1F2937', INK, lw);

  const cell = clamp(u * 0.065, 28, 46);
  const cols = Math.max(4, Math.floor((panelW - 16) / cell));
  const rows = Math.max(3, Math.floor((panelH - 16) / cell));
  const cw = (panelW - 16) / cols;
  const ch = (panelH - 16) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const fx = panelX + 8 + c * cw;
      const fy = panelY + 8 + r * ch;
      const horiz = (r + c) % 2 === 0;
      ctx.fillStyle = horiz ? '#273449' : '#1E293B';
      ctx.fillRect(fx + 2, fy + 2, cw - 4, ch - 4);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.75)';
      ctx.lineWidth = 1.6;
      const stripes = 3;
      for (let s = 1; s <= stripes; s++) {
        ctx.beginPath();
        if (horiz) {
          const ly = fy + 2 + ((ch - 4) * s) / (stripes + 1);
          ctx.moveTo(fx + 3, ly);
          ctx.lineTo(fx + cw - 3, ly);
        } else {
          const lx = fx + 2 + ((cw - 4) * s) / (stripes + 1);
          ctx.moveTo(lx, fy + 3);
          ctx.lineTo(lx, fy + ch - 3);
        }
        ctx.stroke();
      }
    }
  }

  // Soft neon accent border tubes (cyan left/top, magenta right/bottom)
  const neonPulse = 0.75 + 0.25 * Math.sin(t * 2.5);
  ctx.save();
  ctx.lineWidth = 4;
  ctx.shadowBlur = 16;
  ctx.shadowColor = '#22D3EE';
  ctx.strokeStyle = `rgba(34, 211, 238, ${0.85 * neonPulse})`;
  ctx.beginPath();
  ctx.moveTo(panelX - 6, panelY + panelH * 0.75);
  ctx.lineTo(panelX - 6, panelY - 6);
  ctx.lineTo(panelX + panelW * 0.45, panelY - 6);
  ctx.stroke();

  ctx.shadowColor = '#E879F9';
  ctx.strokeStyle = `rgba(232, 121, 249, ${0.85 * neonPulse})`;
  ctx.beginPath();
  ctx.moveTo(panelX + panelW * 0.55, panelY - 6);
  ctx.lineTo(panelX + panelW + 6, panelY - 6);
  ctx.lineTo(panelX + panelW + 6, panelY + panelH * 0.75);
  ctx.stroke();
  ctx.restore();

  // Studio recording desk
  const deskW = portrait ? W * 0.86 : W * 0.62;
  const deskH = (groundY - horizonY) * 0.96;
  const deskX = (W - deskW) * 0.5 - camX * 0.34;
  const deskY = groundY - deskH;

  // Desk legs
  fillStrokeRoundRect(ctx, deskX + 18, deskY + 12, 14, deskH - 12, 3, '#334155', INK, lw);
  fillStrokeRoundRect(ctx, deskX + deskW - 32, deskY + 12, 14, deskH - 12, 3, '#334155', INK, lw);
  // Modesty panel
  fillStrokeRoundRect(ctx, deskX + 32, deskY + 14, deskW - 64, deskH * 0.58, 4, '#1E293B', INK, lw);
  // Warm wood desk top
  fillStrokeRoundRect(ctx, deskX, deskY, deskW, 15, 5, '#B47B48', INK, lw);

  // Audio interface / mixer with animated level bars
  const mixW = clamp(deskW * 0.24, 68, 124);
  const mixX = deskX + deskW * 0.5 - mixW * 0.5;
  const mixY = deskY - 22;
  fillStrokeRoundRect(ctx, mixX, mixY, mixW, 22, 4, '#334155', INK, lw * 0.85);
  const bars = 6;
  for (let i = 0; i < bars; i++) {
    const level = 0.25 + 0.75 * Math.abs(Math.sin(t * (3.2 + i * 0.7) + i * 1.4));
    const bx = mixX + 8 + i * ((mixW - 16) / bars);
    const bh = 12 * level;
    ctx.fillStyle = level > 0.8 ? '#F43F5E' : level > 0.55 ? '#FBBF24' : '#34D399';
    ctx.fillRect(bx, mixY + 17 - bh, 5, bh);
  }

  // Boom arm + studio condenser mic (left side of desk)
  const armBaseX = deskX + deskW * 0.16;
  const armKneeX = armBaseX + deskW * 0.08;
  const armKneeY = deskY - clamp(u * 0.18, 68, 118);
  const micX = armKneeX + deskW * 0.12;
  const micY = armKneeY + 26;

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw * 1.6;
  ctx.beginPath();
  ctx.moveTo(armBaseX, deskY);
  ctx.lineTo(armKneeX, armKneeY);
  ctx.lineTo(micX, micY);
  ctx.stroke();

  // Mic body & pop filter
  fillStrokeRoundRect(ctx, micX - 8, micY - 2, 16, 28, 7, '#475569', INK, lw * 0.85);
  fillStrokeRoundRect(ctx, micX - 7, micY + 12, 14, 12, 5, '#94A3B8', INK, lw * 0.75);
  // Pop filter disc
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.beginPath();
  ctx.arc(micX + 14, micY + 16, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw * 0.75;
  ctx.stroke();

  // Headphones resting on right side of desk
  const hpX = deskX + deskW * 0.8;
  const hpY = deskY - 2;
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw * 1.3;
  ctx.beginPath();
  ctx.arc(hpX, hpY - 6, 16, Math.PI, 0);
  ctx.stroke();
  fillStrokeRoundRect(ctx, hpX - 21, hpY - 12, 9, 13, 4, '#38BDF8', INK, lw * 0.75);
  fillStrokeRoundRect(ctx, hpX + 12, hpY - 12, 9, 13, 4, '#38BDF8', INK, lw * 0.75);

  // Clean dark studio floor
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H);
  floorGrad.addColorStop(0, '#1E293B');
  floorGrad.addColorStop(1, '#0F172A');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();
}

function drawSpaceDeckStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const portrait = H > W;
  const u = Math.min(W, H);
  const lw = clamp(u * 0.004, 2, 3);

  // Metallic bulkhead interior
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, W, groundY);

  // Large panoramic observation viewport
  const padX = portrait ? W * 0.07 : W * 0.08;
  const vpX = padX;
  const vpY = H * 0.08;
  const vpW = W - padX * 2;
  const vpH = Math.max(horizonY - vpY + (groundY - horizonY) * 0.15, H * 0.42);
  const bevel = clamp(u * 0.04, 16, 30);

  const traceViewport = () => {
    ctx.beginPath();
    ctx.moveTo(vpX + bevel, vpY);
    ctx.lineTo(vpX + vpW - bevel, vpY);
    ctx.lineTo(vpX + vpW, vpY + bevel);
    ctx.lineTo(vpX + vpW, vpY + vpH - bevel);
    ctx.lineTo(vpX + vpW - bevel, vpY + vpH);
    ctx.lineTo(vpX + bevel, vpY + vpH);
    ctx.lineTo(vpX, vpY + vpH - bevel);
    ctx.lineTo(vpX, vpY + bevel);
    ctx.closePath();
  };

  ctx.save();
  traceViewport();
  ctx.clip();

  // Deep cosmos background
  const spaceGrad = ctx.createLinearGradient(vpX, vpY, vpX + vpW, vpY + vpH);
  spaceGrad.addColorStop(0, '#040714');
  spaceGrad.addColorStop(0.55, '#0F1035');
  spaceGrad.addColorStop(1, '#1B1445');
  ctx.fillStyle = spaceGrad;
  ctx.fillRect(vpX, vpY, vpW, vpH);

  // Glowing nebula clouds (parallax)
  const neb1X = vpX + vpW * 0.3 - camX * 0.06;
  const neb1Y = vpY + vpH * 0.42;
  const neb1 = ctx.createRadialGradient(neb1X, neb1Y, 10, neb1X, neb1Y, vpW * 0.38);
  neb1.addColorStop(0, 'rgba(168, 85, 247, 0.38)');
  neb1.addColorStop(0.5, 'rgba(56, 189, 248, 0.16)');
  neb1.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = neb1;
  ctx.fillRect(vpX, vpY, vpW, vpH);

  const neb2X = vpX + vpW * 0.72 - camX * 0.08;
  const neb2Y = vpY + vpH * 0.62;
  const neb2 = ctx.createRadialGradient(neb2X, neb2Y, 8, neb2X, neb2Y, vpW * 0.32);
  neb2.addColorStop(0, 'rgba(236, 72, 153, 0.28)');
  neb2.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = neb2;
  ctx.fillRect(vpX, vpY, vpW, vpH);

  // Twinkling stars
  for (let i = 0; i < 48; i++) {
    const sx = vpX + (((hash01(i * 4.3 + 1) * vpW * 1.2 - camX * 0.04) % vpW + vpW) % vpW);
    const sy = vpY + hash01(i * 7.9 + 3) * vpH;
    const r = 0.9 + hash01(i * 2.7) * 1.8;
    const tw = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * (1.8 + hash01(i) * 3) + i * 1.9));
    ctx.fillStyle = `rgba(248, 250, 252, ${tw})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ringed planet + small moon
  const pX = vpX + vpW * 0.72 - camX * 0.1;
  const pY = vpY + vpH * 0.4;
  const pR = clamp(u * 0.095, 34, 68);

  // Back half of ring
  ctx.save();
  ctx.translate(pX, pY);
  ctx.rotate(-0.28);
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
  ctx.lineWidth = clamp(pR * 0.18, 6, 12);
  ctx.beginPath();
  ctx.ellipse(0, 0, pR * 1.85, pR * 0.44, 0, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Planet sphere
  const pGrad = ctx.createRadialGradient(pX - pR * 0.3, pY - pR * 0.3, pR * 0.15, pX, pY, pR);
  pGrad.addColorStop(0, '#38BDF8');
  pGrad.addColorStop(0.65, '#2563EB');
  pGrad.addColorStop(1, '#1E1B4B');
  ctx.fillStyle = pGrad;
  ctx.beginPath();
  ctx.arc(pX, pY, pR, 0, Math.PI * 2);
  ctx.fill();

  // Front half of ring
  ctx.save();
  ctx.translate(pX, pY);
  ctx.rotate(-0.28);
  ctx.strokeStyle = 'rgba(254, 240, 138, 0.8)';
  ctx.lineWidth = clamp(pR * 0.18, 6, 12);
  ctx.beginPath();
  ctx.ellipse(0, 0, pR * 1.85, pR * 0.44, 0, 0, Math.PI);
  ctx.stroke();
  ctx.restore();

  // Small distant moon
  const mX = vpX + vpW * 0.24 - camX * 0.07;
  const mY = vpY + vpH * 0.32;
  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.arc(mX, mY, clamp(u * 0.032, 12, 22), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Viewport metallic frame
  traceViewport();
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = lw * 3.2;
  ctx.stroke();
  traceViewport();
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.stroke();

  // Control console below viewport
  const conW = portrait ? W * 0.84 : W * 0.66;
  const conH = Math.max(groundY - (vpY + vpH) - 10, 46);
  const conX = (W - conW) * 0.5 - camX * 0.28;
  const conY = groundY - conH;

  ctx.fillStyle = '#475569';
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(conX + 18, conY);
  ctx.lineTo(conX + conW - 18, conY);
  ctx.lineTo(conX + conW, groundY);
  ctx.lineTo(conX, groundY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Blinking indicator LEDs & center holographic mini-screen
  const ledColors = ['#22D3EE', '#34D399', '#FBBF24', '#F43F5E'];
  const ledCount = portrait ? 6 : 10;
  for (let i = 0; i < ledCount; i++) {
    const lx = conX + 26 + i * ((conW - 52) / Math.max(1, ledCount - 1));
    const ly = conY + Math.min(20, conH * 0.36);
    const on = Math.sin(t * (2.5 + hash01(i * 5) * 3.5) + i * 2.1) > -0.15;
    ctx.fillStyle = on ? ledColors[i % ledColors.length] : '#1E293B';
    ctx.beginPath();
    ctx.arc(lx, ly, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Clean deck floor (calm below H * 0.84 for subtitles)
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H);
  floorGrad.addColorStop(0, '#1E293B');
  floorGrad.addColorStop(1, '#0F172A');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();

  // Subtle glowing deck guide strip just below groundY
  ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
  ctx.fillRect(0, groundY + 4, W, 3);
}

function drawConcertStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const portrait = H > W;
  const u = Math.min(W, H);
  const lw = clamp(u * 0.004, 2, 3);

  // Deep dark concert backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  bgGrad.addColorStop(0, '#090915');
  bgGrad.addColorStop(0.7, '#16112B');
  bgGrad.addColorStop(1, '#1E1538');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, groundY);

  // Overhead metal truss bar
  const trussY = H * 0.08;
  fillStrokeRoundRect(ctx, 0, trussY, W, 14, 0, '#334155', INK, lw);
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 1.8;
  for (let tx = 0; tx < W; tx += 28) {
    ctx.beginPath();
    ctx.moveTo(tx, trussY);
    ctx.lineTo(tx + 14, trussY + 14);
    ctx.lineTo(tx + 28, trussY);
    ctx.stroke();
  }

  // Sweeping animated spotlight cones from above
  const spotDefs = portrait
    ? [
        { x: W * 0.25, col: '56, 189, 248', base: 0.22, speed: 1.1, phase: 0 },
        { x: W * 0.5, col: '250, 204, 21', base: 0.0, speed: 0.85, phase: 1.8 },
        { x: W * 0.75, col: '232, 121, 249', base: -0.22, speed: 1.25, phase: 3.1 },
      ]
    : [
        { x: W * 0.2, col: '56, 189, 248', base: 0.25, speed: 1.1, phase: 0 },
        { x: W * 0.42, col: '232, 121, 249', base: 0.08, speed: 0.9, phase: 1.5 },
        { x: W * 0.58, col: '250, 204, 21', base: -0.08, speed: 1.0, phase: 2.7 },
        { x: W * 0.8, col: '52, 211, 153', base: -0.25, speed: 1.2, phase: 4.0 },
      ];

  for (let i = 0; i < spotDefs.length; i++) {
    const sp = spotDefs[i];
    const sx = sp.x - camX * 0.2;
    const sy = trussY + 18;
    const ang = sp.base + Math.sin(t * sp.speed + sp.phase) * 0.18;
    const len = groundY - sy + 30;
    const spread = clamp(u * 0.14, 56, 115);

    const endX = sx + Math.sin(ang) * len;
    const endY = sy + Math.cos(ang) * len;

    const coneGrad = ctx.createLinearGradient(sx, sy, endX, endY);
    coneGrad.addColorStop(0, `rgba(${sp.col}, 0.42)`);
    coneGrad.addColorStop(0.75, `rgba(${sp.col}, 0.12)`);
    coneGrad.addColorStop(1, `rgba(${sp.col}, 0)`);

    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(sx - 8, sy);
    ctx.lineTo(sx + 8, sy);
    ctx.lineTo(endX + spread, endY);
    ctx.lineTo(endX - spread, endY);
    ctx.closePath();
    ctx.fill();

    // Spotlight fixture housing
    ctx.save();
    ctx.translate(sx, sy - 4);
    ctx.rotate(-ang);
    fillStrokeRoundRect(ctx, -9, -6, 18, 16, 4, '#1E293B', INK, lw * 0.85);
    ctx.fillStyle = `rgb(${sp.col})`;
    ctx.fillRect(-6, 7, 12, 4);
    ctx.restore();
  }

  // Large dual speaker stacks on left and right sides
  const spkW = clamp(u * 0.18, 66, 122);
  const spkH = Math.min(groundY - H * 0.24, spkW * 2.25);
  const spkY = groundY - spkH;
  const bassPulse = 1 + 0.04 * Math.sin(t * 11);

  const drawSpeakerStack = (sx) => {
    fillStrokeRoundRect(ctx, sx, spkY, spkW, spkH, 7, '#1F2937', INK, lw);
    // Upper tweeter & lower woofer
    const cx = sx + spkW * 0.5;
    const rTop = spkW * 0.26 * bassPulse;
    const rBot = spkW * 0.34 * bassPulse;
    const cyTop = spkY + spkH * 0.28;
    const cyBot = spkY + spkH * 0.7;

    for (const [cy, r] of [
      [cyTop, rTop],
      [cyBot, rBot],
    ]) {
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = lw * 0.85;
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = lw * 0.7;
      ctx.stroke();
    }
  };

  drawSpeakerStack(W * 0.03 - camX * 0.35);
  drawSpeakerStack(W * 0.97 - spkW - camX * 0.35);

  // Clean dark stage floor (subtitle safe below H * 0.84)
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H);
  floorGrad.addColorStop(0, '#1E1B2E');
  floorGrad.addColorStop(1, '#0B0A14');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  // Subtle stage lip accent line
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();
}

function drawRainyBusStopStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const portrait = H > W;
  const u = Math.min(W, H);
  const lw = clamp(u * 0.004, 2, 3);

  // Rainy night sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGrad.addColorStop(0, '#0B132B');
  skyGrad.addColorStop(0.65, '#1C2541');
  skyGrad.addColorStop(1, '#2B3654');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, W, groundY);

  // Distant city silhouette (parallax)
  ctx.fillStyle = '#111827';
  const bSpan = W + 200;
  for (let i = 0; i < 12; i++) {
    const bx = (((i * (bSpan / 12) - camX * 0.12) % bSpan) + bSpan) % bSpan - 100;
    const bw = 48 + hash01(i * 3.7) * 56;
    const bh = (groundY - horizonY) * (1.2 + hash01(i * 7.1) * 1.4);
    ctx.fillRect(bx, groundY - bh, bw, bh);
    // Dim distant lit windows
    ctx.fillStyle = 'rgba(253, 224, 71, 0.22)';
    for (let wy = groundY - bh + 12; wy < groundY - 30; wy += 18) {
      if (hash01(i * 19 + wy) > 0.55) {
        ctx.fillRect(bx + 10, wy, 7, 9);
      }
      if (hash01(i * 23 + wy + 4) > 0.6) {
        ctx.fillRect(bx + bw - 18, wy, 7, 9);
      }
    }
    ctx.fillStyle = '#111827';
  }

  // Warm streetlamp on right
  const lampX = (portrait ? W * 0.84 : W * 0.8) - camX * 0.3;
  const lampTopY = H * 0.16;
  const lampHeadX = lampX - clamp(u * 0.07, 26, 48);

  // Warm radial streetlamp glow
  const lampGlow = ctx.createRadialGradient(
    lampHeadX,
    lampTopY + 18,
    6,
    lampHeadX,
    lampTopY + 95,
    u * 0.36
  );
  lampGlow.addColorStop(0, 'rgba(254, 240, 138, 0.48)');
  lampGlow.addColorStop(0.45, 'rgba(251, 191, 36, 0.16)');
  lampGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = lampGlow;
  ctx.beginPath();
  ctx.arc(lampHeadX, lampTopY + 60, u * 0.36, 0, Math.PI * 2);
  ctx.fill();

  // Lamp pole & head
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw * 1.9;
  ctx.beginPath();
  ctx.moveTo(lampX, groundY);
  ctx.lineTo(lampX, lampTopY + 12);
  ctx.quadraticCurveTo(lampX, lampTopY, lampHeadX, lampTopY + 6);
  ctx.stroke();

  fillStrokeRoundRect(ctx, lampHeadX - 16, lampTopY + 2, 26, 9, 4, '#334155', INK, lw * 0.8);
  ctx.fillStyle = '#FEF08A';
  ctx.beginPath();
  ctx.arc(lampHeadX - 3, lampTopY + 12, 6, 0, Math.PI);
  ctx.fill();

  // Bus stop shelter (left-center)
  const shW = portrait ? W * 0.62 : W * 0.44;
  const shH = Math.min(groundY - H * 0.26, u * 0.44);
  const shX = (portrait ? W * 0.1 : W * 0.14) - camX * 0.34;
  const shY = groundY - shH;

  // Translucent back glass panel
  fillStrokeRoundRect(ctx, shX + 10, shY + 14, shW - 20, shH - 22, 4, 'rgba(148, 163, 184, 0.18)', INK, lw * 0.8);
  // Subtle glass reflection diagonal
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.moveTo(shX + 24, shY + 16);
  ctx.lineTo(shX + 54, shY + 16);
  ctx.lineTo(shX + 20, groundY - 12);
  ctx.lineTo(shX + 10, groundY - 12);
  ctx.closePath();
  ctx.fill();

  // Shelter posts & sloped canopy roof
  fillStrokeRoundRect(ctx, shX + 6, shY + 10, 9, shH - 10, 2, '#475569', INK, lw * 0.85);
  fillStrokeRoundRect(ctx, shX + shW - 15, shY + 10, 9, shH - 10, 2, '#475569', INK, lw * 0.85);
  fillStrokeRoundRect(ctx, shX - 10, shY, shW + 20, 14, 5, '#334155', INK, lw);

  // Bus stop bench inside shelter
  const benchY = groundY - clamp(u * 0.08, 30, 48);
  fillStrokeRoundRect(ctx, shX + 26, benchY, shW - 52, 9, 3, '#92400E', INK, lw * 0.85);
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(shX + 36, benchY + 9);
  ctx.lineTo(shX + 36, groundY);
  ctx.moveTo(shX + shW - 36, benchY + 9);
  ctx.lineTo(shX + shW - 36, groundY);
  ctx.stroke();

  // Bus icon pole next to shelter (icon only, no text)
  const poleX = shX + shW + 24;
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw * 1.2;
  ctx.beginPath();
  ctx.moveTo(poleX, groundY);
  ctx.lineTo(poleX, shY + 12);
  ctx.stroke();
  fillStrokeRoundRect(ctx, poleX - 14, shY - 6, 28, 28, 6, '#2563EB', INK, lw * 0.85);
  // Minimal white bus icon
  fillStrokeRoundRect(ctx, poleX - 8, shY + 1, 16, 12, 2, '#FFFFFF', INK, 1.4);
  ctx.fillStyle = '#2563EB';
  ctx.fillRect(poleX - 6, shY + 3, 12, 5);

  // Wet dark pavement (kept calm below H * 0.84 for subtitles)
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H);
  floorGrad.addColorStop(0, '#1E293B');
  floorGrad.addColorStop(1, '#0F172A');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  // Warm puddle reflection just below groundY (above subtitle line H * 0.84)
  const pudY = groundY + (H - groundY) * 0.16;
  const pudRx = clamp(u * 0.16, 56, 110);
  const pudRy = clamp((H - groundY) * 0.09, 6, 14);
  const pudGrad = ctx.createRadialGradient(lampHeadX, pudY, 4, lampHeadX, pudY, pudRx);
  pudGrad.addColorStop(0, 'rgba(253, 224, 71, 0.34)');
  pudGrad.addColorStop(0.6, 'rgba(56, 189, 248, 0.16)');
  pudGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = pudGrad;
  ctx.beginPath();
  ctx.ellipse(lampHeadX, pudY, pudRx, pudRy, 0, 0, Math.PI * 2);
  ctx.fill();

  // Animated raindrop ripple rings on puddle
  for (let i = 0; i < 2; i++) {
    const phase = (t * 0.9 + i * 0.5) % 1;
    const rx = lampHeadX + (i === 0 ? -24 : 26);
    ctx.strokeStyle = `rgba(186, 230, 253, ${(1 - phase) * 0.45})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(rx, pudY, 6 + phase * 24, 2 + phase * 5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();

  // Deterministic slanted rain streaks animated by t (fade out above subtitle zone)
  ctx.save();
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.34)';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  const rainCount = portrait ? 46 : 64;
  const fallH = groundY + 18;
  for (let i = 0; i < rainCount; i++) {
    const speed = 340 + hash01(i * 3.1) * 180;
    const baseX = hash01(i * 5.7 + 1) * (W + 160);
    const baseY = hash01(i * 9.3 + 2) * fallH;
    const ry = (baseY + t * speed) % fallH;
    const rx = (((baseX - ry * 0.22 - camX * 0.25) % (W + 120)) + (W + 120)) % (W + 120) - 60;
    const len = 14 + hash01(i * 2.3) * 12;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx - len * 0.24, ry + len);
    ctx.stroke();
  }
  ctx.restore();
}

/** Cozy 2D cartoon bedroom stage (night sky window, warm bedside lamp, bed, wall outlet) adapting to timeOfDay. */
function drawBedroomStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const portrait = H > W;
  const u = Math.min(W, H);
  const lw = clamp(u * 0.004, 2, 3);
  const nightMix = clamp(timeOfDay ?? 0.9, 0, 1);
  const isDay = nightMix < 0.35;

  // 1. Bedroom wall backdrop
  const wallGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  if (isDay) {
    wallGrad.addColorStop(0, '#E2E8F0');
    wallGrad.addColorStop(1, '#CBD5E1');
  } else {
    wallGrad.addColorStop(0, '#0F172A');
    wallGrad.addColorStop(0.58, '#172036');
    wallGrad.addColorStop(1, '#1E293B');
  }
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, W, groundY);

  // Subtle vertical wallpaper stripes
  ctx.strokeStyle = isDay ? 'rgba(148, 163, 184, 0.22)' : 'rgba(148, 163, 184, 0.06)';
  ctx.lineWidth = 1.5;
  const stripeGap = Math.max(44, Math.round(W * 0.08));
  const stripeOffset = ((-camX * 0.12) % stripeGap + stripeGap) % stripeGap;
  for (let sx = stripeOffset; sx < W; sx += stripeGap) {
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, groundY);
    ctx.stroke();
  }

  // 2. Window with sky, twinkling stars, crescent moon, curtains & moonlight cone
  const winW = portrait ? W * 0.36 : W * 0.23;
  const winH = Math.min(groundY * 0.38, winW * 1.1);
  const winX = clamp(W * (portrait ? 0.10 : 0.11) - camX * 0.14, W * 0.05, W * 0.35);
  const winY = H * (portrait ? 0.13 : 0.14);

  const skyGrad = ctx.createLinearGradient(winX, winY, winX, winY + winH);
  if (isDay) {
    skyGrad.addColorStop(0, '#38BDF8');
    skyGrad.addColorStop(1, '#BAE6FD');
  } else {
    skyGrad.addColorStop(0, '#020617');
    skyGrad.addColorStop(1, '#1E1B4B');
  }
  fillStrokeRoundRect(ctx, winX, winY, winW, winH, 10, skyGrad, isDay ? '#334155' : '#94A3B8', lw * 1.15);

  if (!isDay) {
    ctx.save();
    roundRectPath(ctx, winX + 3, winY + 3, winW - 6, winH - 6, 8);
    ctx.clip();
    for (let i = 0; i < 10; i++) {
      const sx = winX + (0.12 + hash01(i * 4.7 + 1) * 0.78) * winW;
      const sy = winY + (0.12 + hash01(i * 7.3 + 2) * 0.65) * winH;
      const tw = 0.45 + 0.55 * Math.sin(t * 2.6 + i * 1.4);
      ctx.fillStyle = `rgba(254, 249, 195, ${tw.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 1.5 + hash01(i * 2.1) * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Crescent moon
    const mx = winX + winW * 0.70;
    const my = winY + winH * 0.30;
    const mr = Math.min(winW, winH) * 0.16;
    ctx.fillStyle = '#FDE68A';
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#090D1F';
    ctx.beginPath();
    ctx.arc(mx + mr * 0.42, my - mr * 0.18, mr * 0.86, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Window crossbars
  ctx.strokeStyle = isDay ? '#334155' : '#94A3B8';
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(winX + winW * 0.5, winY);
  ctx.lineTo(winX + winW * 0.5, winY + winH);
  ctx.moveTo(winX, winY + winH * 0.52);
  ctx.lineTo(winX + winW, winY + winH * 0.52);
  ctx.stroke();

  // Soft moonlight cast toward floor
  if (!isDay) {
    const moonBeam = ctx.createLinearGradient(winX + winW * 0.5, winY + winH, winX + winW * 1.1, groundY);
    moonBeam.addColorStop(0, 'rgba(147, 197, 253, 0.14)');
    moonBeam.addColorStop(1, 'rgba(147, 197, 253, 0)');
    ctx.fillStyle = moonBeam;
    ctx.beginPath();
    ctx.moveTo(winX + winW * 0.1, winY + winH);
    ctx.lineTo(winX + winW * 0.9, winY + winH);
    ctx.lineTo(winX + winW * 1.45, groundY);
    ctx.lineTo(winX - winW * 0.05, groundY);
    ctx.closePath();
    ctx.fill();
  }

  // 3. Cartoon bed resting cleanly on groundY (right-center)
  const bedW = portrait ? W * 0.52 : W * 0.34;
  const bedH = H * (portrait ? 0.13 : 0.16);
  const bedX = clamp(W * (portrait ? 0.42 : 0.54) - camX * 0.18, W * 0.34, W * 0.88 - bedW);
  const bedTopY = groundY - bedH;
  const frameStroke = isDay ? INK : '#E2E8F0';

  // Headboard + footboard
  fillStrokeRoundRect(ctx, bedX + bedW - u * 0.032, bedTopY - bedH * 0.42, u * 0.032, bedH * 1.42, 6, '#5C3D2E', frameStroke, lw);
  fillStrokeRoundRect(ctx, bedX, bedTopY - bedH * 0.14, u * 0.028, bedH * 1.14, 5, '#5C3D2E', frameStroke, lw);
  // Mattress & blanket
  fillStrokeRoundRect(ctx, bedX + u * 0.016, bedTopY + bedH * 0.16, bedW - u * 0.034, bedH * 0.46, 10, '#F8FAFC', frameStroke, lw);
  fillStrokeRoundRect(ctx, bedX + u * 0.016, bedTopY + bedH * 0.24, bedW * 0.66, bedH * 0.42, 10, '#4F46E5', frameStroke, lw);
  // Pillow near headboard
  fillStrokeRoundRect(ctx, bedX + bedW * 0.72, bedTopY - bedH * 0.02, bedW * 0.20, bedH * 0.24, 8, '#FEF3C7', frameStroke, lw * 0.9);
  // Wooden base rail
  fillStrokeRoundRect(ctx, bedX + u * 0.014, bedTopY + bedH * 0.58, bedW - u * 0.028, bedH * 0.24, 5, '#78503C', frameStroke, lw);

  // 4. Nightstand + warm glowing lamp + digital bedside clock (left of bed)
  const standW = portrait ? W * 0.18 : W * 0.11;
  const standH = bedH * 0.78;
  const standX = Math.max(W * 0.07, bedX - standW - W * 0.045);
  const standY = groundY - standH;
  fillStrokeRoundRect(ctx, standX, standY, standW, standH, 6, '#5C3D2E', frameStroke, lw);
  // Drawer line & knob
  ctx.strokeStyle = frameStroke;
  ctx.lineWidth = lw * 0.8;
  ctx.beginPath();
  ctx.moveTo(standX + standW * 0.12, standY + standH * 0.48);
  ctx.lineTo(standX + standW * 0.88, standY + standH * 0.48);
  ctx.stroke();

  // Warm bedside lamp glow + shade
  const lampX = standX + standW * 0.36;
  const lampBaseY = standY;
  const shadeW = standW * 0.54;
  const shadeH = standH * 0.44;
  const shadeTopY = lampBaseY - shadeH * 1.48;
  if (!isDay) {
    const glow = ctx.createRadialGradient(lampX, shadeTopY + shadeH * 0.7, 4, lampX, shadeTopY + shadeH * 0.7, standW * 2.2);
    glow.addColorStop(0, 'rgba(251, 191, 36, 0.34)');
    glow.addColorStop(0.55, 'rgba(251, 191, 36, 0.10)');
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, groundY);
  }
  ctx.strokeStyle = frameStroke;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(lampX, lampBaseY);
  ctx.lineTo(lampX, shadeTopY + shadeH);
  ctx.stroke();
  ctx.fillStyle = '#FCD34D';
  ctx.beginPath();
  ctx.moveTo(lampX - shadeW * 0.32, shadeTopY);
  ctx.lineTo(lampX + shadeW * 0.32, shadeTopY);
  ctx.lineTo(lampX + shadeW * 0.5, shadeTopY + shadeH);
  ctx.lineTo(lampX - shadeW * 0.5, shadeTopY + shadeH);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Digital bedside clock box (clean icon, subtle blinking indicator dot)
  const clkW = standW * 0.42;
  const clkH = standH * 0.24;
  const clkX = standX + standW * 0.56;
  const clkY = standY - clkH;
  fillStrokeRoundRect(ctx, clkX, clkY, clkW, clkH, 4, '#0F172A', frameStroke, lw * 0.8);
  ctx.fillStyle = Math.sin(t * 4) >= 0 ? '#38BDF8' : '#0284C7';
  ctx.fillRect(clkX + clkW * 0.18, clkY + clkH * 0.34, clkW * 0.64, clkH * 0.30);

  // 5. Warm wood floor below groundY (keeps y > H*0.84 clean for subtitles)
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H);
  if (isDay) {
    floorGrad.addColorStop(0, '#92705A');
    floorGrad.addColorStop(1, '#785946');
  } else {
    floorGrad.addColorStop(0, '#29202B');
    floorGrad.addColorStop(1, '#1A131E');
  }
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  // Crisp skirting board & ground line
  ctx.fillStyle = isDay ? '#64748B' : '#334155';
  ctx.fillRect(0, groundY - H * 0.014, W, H * 0.014);
  ctx.strokeStyle = frameStroke;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();
}

/**
 * Draw one of the 6 extra3 Stickman 2D world stages across the full W x H canvas.
 * Keeps y > H * 0.84 clean for subtitles. Returns { groundY, horizonY }.
 */
export function drawStickmanExtra3Stage(
  ctx,
  preset,
  { W, H, camX = 0, camZoom = 1, timeOfDay = 0, t = 0 } = {}
) {
  const portrait = H > W;
  const groundY = Math.round(H * (portrait ? 0.78 : 0.79));
  const horizonY = Math.round(H * (portrait ? 0.56 : 0.58));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (camZoom !== 1) {
    ctx.translate(W * 0.5, groundY);
    ctx.scale(camZoom, camZoom);
    ctx.translate(-W * 0.5, -groundY);
  }

  switch (preset) {
    case 'bedroom':
      drawBedroomStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
    case 'podcastStudio':
      drawPodcastStudioStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
    case 'spaceDeck':
      drawSpaceDeckStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
    case 'concertStage':
      drawConcertStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
    case 'rainyBusStop':
      drawRainyBusStopStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
    case 'cinema':
    default:
      drawCinemaStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
  }

  ctx.restore();
  return { groundY, horizonY };
}

// ---------------------------------------------------------------------------
// HANDHELD PROPS (drawn around grip origin (0,0), 45px..95px at scale = 1)
// ---------------------------------------------------------------------------

function drawMic2d(ctx) {
  // Handheld mic pointing slightly up-right; total height ~82px, grip at (0,0)
  // Short curly cord hanging below handle
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 20);
  ctx.bezierCurveTo(10, 24, -10, 31, 4, 36);
  ctx.bezierCurveTo(12, 39, 4, 45, -4, 46);
  ctx.stroke();

  // Tapered handle centered on (0,0)
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.moveTo(-6.5, -18);
  ctx.lineTo(6.5, -18);
  ctx.lineTo(4.5, 20);
  ctx.lineTo(-4.5, 20);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Power switch detail
  fillStrokeRoundRect(ctx, -2.5, -6, 5, 10, 2, '#94A3B8', INK, 2);

  // Metallic mesh grille head
  ctx.fillStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.arc(0, -28, 12.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Equatorial band & subtle grille crosshatch
  ctx.fillStyle = '#64748B';
  ctx.fillRect(-12, -30, 24, 4);
  ctx.strokeRect(-12, -30, 24, 4);

  ctx.strokeStyle = 'rgba(17,24,39,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-6, -38);
  ctx.lineTo(-6, -30);
  ctx.moveTo(0, -40);
  ctx.lineTo(0, -30);
  ctx.moveTo(6, -38);
  ctx.lineTo(6, -30);
  ctx.stroke();
}

function drawCamera2d(ctx, t) {
  // Compact video/photo camera held at (0,0); width ~66px, height ~48px
  // Main body
  fillStrokeRoundRect(ctx, -26, -32, 48, 36, 6, '#334155', INK, 3);

  // Top viewfinder hump
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(-14, -32);
  ctx.lineTo(-8, -42);
  ctx.lineTo(8, -42);
  ctx.lineTo(14, -32);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Protruding lens barrel on right
  fillStrokeRoundRect(ctx, 22, -24, 14, 20, 3, '#64748B', INK, 3);
  fillStrokeRoundRect(ctx, 33, -26, 6, 24, 2, '#1E293B', INK, 2.6);

  // Front glass lens accent on side
  ctx.fillStyle = '#38BDF8';
  ctx.beginPath();
  ctx.arc(-2, -14, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#E0F2FE';
  ctx.beginPath();
  ctx.arc(-5, -17, 3, 0, Math.PI * 2);
  ctx.fill();

  // Blinking red REC indicator LED
  const recOn = Math.sin(t * 6.0) > -0.15;
  ctx.fillStyle = recOn ? '#EF4444' : '#7F1D1D';
  ctx.beginPath();
  ctx.arc(-17, -23, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();
}

function drawPizza2d(ctx) {
  // Triangular pizza slice held by crust at (0,0); height ~66px, width ~50px
  // Golden crust arc at grip
  ctx.fillStyle = '#D97706';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-25, -4);
  ctx.quadraticCurveTo(0, 10, 25, -4);
  ctx.quadraticCurveTo(28, 4, 21, 9);
  ctx.quadraticCurveTo(0, 18, -21, 9);
  ctx.quadraticCurveTo(-28, 4, -25, -4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cheesy triangular slice pointing up
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.moveTo(-23, -3);
  ctx.quadraticCurveTo(0, 8, 23, -3);
  ctx.lineTo(0, -54);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Pepperoni slices
  const peps = [
    [-7, -14, 5.5],
    [8, -12, 5.2],
    [0, -30, 5.0],
  ];
  ctx.fillStyle = '#DC2626';
  ctx.lineWidth = 2;
  for (const [px, py, pr] of peps) {
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Little green basil accents
  ctx.fillStyle = '#22C55E';
  ctx.beginPath();
  ctx.ellipse(-6, -24, 3.5, 2, -0.4, 0, Math.PI * 2);
  ctx.ellipse(6, -23, 3.5, 2, 0.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawTrophy2d(ctx) {
  // Shiny gold two-handled trophy held by stem at (0,0); height ~70px, width ~58px
  // Curved side handles
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.fillStyle = '#F59E0B';
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dir * 16, -38);
    ctx.bezierCurveTo(dir * 32, -38, dir * 32, -14, dir * 13, -14);
    ctx.lineTo(dir * 12, -19);
    ctx.bezierCurveTo(dir * 25, -19, dir * 25, -33, dir * 16, -33);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Trophy pedestal & stem
  fillStrokeRoundRect(ctx, -5, -8, 10, 22, 2, '#D97706', INK, 3);
  fillStrokeRoundRect(ctx, -16, 13, 32, 11, 3, '#78350F', INK, 3);
  fillStrokeRoundRect(ctx, -11, 16, 22, 5, 1.5, '#FBBF24', INK, 1.6);

  // Main golden cup bowl
  ctx.fillStyle = '#FBBF24';
  ctx.beginPath();
  ctx.moveTo(-19, -44);
  ctx.lineTo(19, -44);
  ctx.bezierCurveTo(19, -16, 10, -7, 0, -7);
  ctx.bezierCurveTo(-10, -7, -19, -16, -19, -44);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crisp highlight streak
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(-10, -38);
  ctx.quadraticCurveTo(-10, -24, -4, -16);
  ctx.stroke();
}

function drawHammer2d(ctx) {
  // Medium cartoon wood/iron hammer held at (0,0); height ~74px, width ~52px
  // Wooden handle
  fillStrokeRoundRect(ctx, -5, -38, 10, 60, 4, '#B45309', INK, 3);

  // Iron hammer head with flat face (left) and curved claw (right)
  ctx.fillStyle = '#64748B';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-25, -50);
  ctx.lineTo(10, -50);
  ctx.quadraticCurveTo(22, -50, 27, -37);
  ctx.quadraticCurveTo(18, -42, 10, -35);
  ctx.lineTo(-14, -35);
  ctx.lineTo(-17, -33);
  ctx.lineTo(-25, -33);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Steel highlight on top of head
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-20, -46);
  ctx.lineTo(6, -46);
  ctx.stroke();
}

function drawBook2d(ctx) {
  // Open blue-covered book held at bottom spine (0,0); width ~70px, height ~48px
  // Outer blue cover
  ctx.fillStyle = '#2563EB';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.lineTo(-35, -2);
  ctx.lineTo(-35, -42);
  ctx.lineTo(0, -35);
  ctx.lineTo(35, -42);
  ctx.lineTo(35, -2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Left cream page
  ctx.fillStyle = '#FEF9C3';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-16, -6, -30, -5);
  ctx.lineTo(-30, -43);
  ctx.quadraticCurveTo(-16, -44, 0, -37);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right cream page
  ctx.fillStyle = '#FFFBEB';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(16, -6, 30, -5);
  ctx.lineTo(30, -43);
  ctx.quadraticCurveTo(16, -44, 0, -37);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Subtle decorative page lines (no text)
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 3; i++) {
    const py = -32 + i * 9;
    ctx.beginPath();
    ctx.moveTo(-24, py);
    ctx.lineTo(-7, py + 2);
    ctx.moveTo(7, py + 2);
    ctx.lineTo(24, py);
    ctx.stroke();
  }
}

function drawBalloon2d(ctx, t) {
  // Red balloon on string held at (0,0), gently swaying with t; total height ~86px
  const sway = Math.sin(t * 2.6) * 7;
  const knotX = sway * 0.55;
  const knotY = -34;

  // Gently curving string
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-sway * 0.45, -17, knotX, knotY);
  ctx.stroke();

  // Balloon body (tilted slightly with sway)
  ctx.save();
  ctx.translate(knotX, knotY);
  ctx.rotate(sway * 0.022);

  // Knot triangle
  ctx.fillStyle = '#DC2626';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-5, 5);
  ctx.lineTo(5, 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Oval red balloon
  ctx.fillStyle = '#EF4444';
  ctx.beginPath();
  ctx.ellipse(0, -25, 20, 25, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glossy white highlight
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.ellipse(-7, -34, 4.5, 8.5, -0.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawSign2d(ctx) {
  // Clean blank handheld white wooden sign held on stick at (0,0); width ~68px, height ~80px
  // Wooden handle stick
  fillStrokeRoundRect(ctx, -4.5, -18, 9, 36, 3, '#B45309', INK, 3);

  // Wooden outer border frame
  fillStrokeRoundRect(ctx, -34, -62, 68, 46, 5, '#D97706', INK, 3);

  // Clean blank white placard face (no junk text)
  fillStrokeRoundRect(ctx, -29, -57, 58, 36, 3, '#FFFFFF', INK, 2.2);
}

/**
 * Draw one of the 8 extra3 Stickman 2D handheld props around grip point (x, y).
 * At scale = 1, each prop fits within 45px..95px with crisp #111827 ink strokes.
 */
export function drawStickmanExtra3Prop(
  ctx,
  kind,
  { x = 0, y = 0, scale = 1, angle = 0, t = 0 } = {}
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (kind) {
    case 'mic2d':
      drawMic2d(ctx);
      break;
    case 'camera2d':
      drawCamera2d(ctx, t);
      break;
    case 'pizza2d':
      drawPizza2d(ctx);
      break;
    case 'trophy2d':
      drawTrophy2d(ctx);
      break;
    case 'hammer2d':
      drawHammer2d(ctx);
      break;
    case 'book2d':
      drawBook2d(ctx);
      break;
    case 'balloon2d':
      drawBalloon2d(ctx, t);
      break;
    case 'sign2d':
      drawSign2d(ctx);
      break;
    default:
      break;
  }

  ctx.restore();
}