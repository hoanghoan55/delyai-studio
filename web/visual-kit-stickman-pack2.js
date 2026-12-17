// stickman-extra2.js — Delyai Studio (kit:stickman)
// Pure Canvas2D vector stages & handheld props (deterministic, zero external assets)

export const STICKMAN_EXTRA2_STAGES = [
  'cafe',
  'hospital',
  'kitchen',
  'forestNight',
  'supermarket',
];

export const STICKMAN_EXTRA2_PROPS = [
  'sword2d',
  'phone2d',
  'flashlight2d',
  'guitar2d',
  'pan',
  'moneyBag',
  'shield2d',
  'briefcase2d',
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

function lerpColor(hexA, hexB, u) {
  const t = clamp(u, 0, 1);
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return `rgb(${r},${g},${bl})`;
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

function drawStar(ctx, cx, cy, outerR, innerR, points = 5) {
  ctx.beginPath();
  const step = Math.PI / points;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = -Math.PI / 2 + i * step;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawSteamWisp(ctx, x, y, height, phase, alpha = 0.5, lw = 2.5) {
  ctx.save();
  ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const py = y - u * height;
    const px = x + Math.sin(u * Math.PI * 2.2 - phase) * (4 + u * 5);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

function applyDaylightTint(ctx, W, H, timeOfDay) {
  const tod = clamp(timeOfDay, 0, 1);
  if (tod <= 0.02) return;
  ctx.save();
  if (tod < 0.55) {
    const u = tod / 0.55;
    ctx.fillStyle = `rgba(251, 146, 60, ${u * 0.14})`;
  } else {
    const u = (tod - 0.55) / 0.45;
    ctx.fillStyle = `rgba(15, 23, 42, ${0.08 + u * 0.24})`;
  }
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// WORLD STAGES
// ---------------------------------------------------------------------------

function drawCafeStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const portrait = H > W;
  const u = Math.min(W, H);
  const lw = clamp(u * 0.0042, 2, 3.2);
  const tod = clamp(timeOfDay, 0, 1);

  // Back wall (warm cream)
  const wallGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  wallGrad.addColorStop(0, '#FDF6EC');
  wallGrad.addColorStop(1, '#F5E6D3');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, W, groundY);

  // Lower wood wainscot
  const wainscotY = horizonY + (groundY - horizonY) * 0.28;
  ctx.fillStyle = '#D9B38C';
  ctx.fillRect(0, wainscotY, W, groundY - wainscotY);
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, wainscotY);
  ctx.lineTo(W, wainscotY);
  ctx.stroke();

  // Large café window looking out to street & trees
  const winW = portrait ? W * 0.78 : W * 0.46;
  const winH = (wainscotY - H * 0.1) * 0.92;
  const winX = (portrait ? W * 0.11 : W * 0.06) - camX * 0.22;
  const winY = H * 0.1;

  ctx.save();
  roundRectPath(ctx, winX, winY, winW, winH, 10);
  ctx.clip();

  // Outdoor sky responds to timeOfDay
  const skyTop = tod < 0.5
    ? lerpColor('#7DD3FC', '#FB923C', tod * 2)
    : lerpColor('#FB923C', '#1E293B', (tod - 0.5) * 2);
  const skyBot = tod < 0.5
    ? lerpColor('#E0F2FE', '#FDE68A', tod * 2)
    : lerpColor('#FDE68A', '#334155', (tod - 0.5) * 2);
  const skyGrad = ctx.createLinearGradient(0, winY, 0, winY + winH);
  skyGrad.addColorStop(0, skyTop);
  skyGrad.addColorStop(1, skyBot);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(winX, winY, winW, winH);

  // Distant street buildings (parallax)
  const bgShift = -camX * 0.1;
  ctx.fillStyle = tod > 0.6 ? '#475569' : '#CBD5E1';
  for (let i = -1; i < 7; i++) {
    const bx = winX + bgShift + i * (winW * 0.2);
    const bh = winH * (0.32 + hash01(i + 11) * 0.24);
    ctx.fillRect(bx, winY + winH - bh, winW * 0.17, bh);
  }

  // Outdoor trees
  const treeShift = -camX * 0.16;
  for (let i = 0; i < 4; i++) {
    const tx = winX + treeShift + winW * (0.14 + i * 0.27);
    const tr = winH * (0.14 + hash01(i + 3) * 0.05);
    const ty = winY + winH - tr * 1.15;
    ctx.fillStyle = '#78350F';
    ctx.fillRect(tx - tr * 0.14, ty, tr * 0.28, winH);
    ctx.fillStyle = tod > 0.65 ? '#166534' : '#4ADE80';
    ctx.beginPath();
    ctx.arc(tx, ty, tr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = lw * 0.75;
    ctx.stroke();
  }

  // Soft window glass sheen
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.moveTo(winX + winW * 0.1, winY);
  ctx.lineTo(winX + winW * 0.26, winY);
  ctx.lineTo(winX + winW * 0.06, winY + winH);
  ctx.lineTo(winX - winW * 0.1, winY + winH);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Window frame & mullions
  fillStrokeRoundRect(ctx, winX, winY, winW, winH, 10, null, '#5C3A21', lw * 2.2);
  fillStrokeRoundRect(ctx, winX, winY, winW, winH, 10, null, INK, lw);
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(winX + winW * 0.5, winY);
  ctx.lineTo(winX + winW * 0.5, winY + winH);
  ctx.moveTo(winX, winY + winH * 0.65);
  ctx.lineTo(winX + winW, winY + winH * 0.65);
  ctx.stroke();

  // Bar counter & espresso machine (right side in landscape, centered-right in portrait)
  const barW = portrait ? W * 0.68 : W * 0.38;
  const barH = (groundY - horizonY) * 1.05;
  const barX = (portrait ? W * 0.28 : W * 0.57) - camX * 0.35;
  const barY = groundY - barH;

  // Back shelf with cups & coffee jars
  const shelfY = barY - u * 0.16;
  fillStrokeRoundRect(ctx, barX + barW * 0.06, shelfY, barW * 0.86, 10, 4, '#8B5A2B', INK, lw);
  for (let i = 0; i < 4; i++) {
    const cx = barX + barW * (0.14 + i * 0.19);
    const col = i % 2 === 0 ? '#FEF3C7' : '#FDBA74';
    fillStrokeRoundRect(ctx, cx, shelfY - 20, 18, 20, 4, col, INK, lw * 0.85);
  }

  // Counter body & wooden top
  fillStrokeRoundRect(ctx, barX, barY, barW, barH, 6, '#B47B48', INK, lw);
  // Subtle vertical wood slats on counter
  ctx.strokeStyle = 'rgba(17,24,39,0.22)';
  ctx.lineWidth = lw * 0.65;
  const slatStep = Math.max(18, barW / 10);
  for (let sx = barX + slatStep; sx < barX + barW - 6; sx += slatStep) {
    ctx.beginPath();
    ctx.moveTo(sx, barY + 14);
    ctx.lineTo(sx, groundY - 2);
    ctx.stroke();
  }
  fillStrokeRoundRect(ctx, barX - 8, barY - 10, barW + 16, 14, 5, '#6B4226', INK, lw);

  // Espresso machine on counter
  const machW = clamp(barW * 0.28, 56, 105);
  const machH = machW * 0.72;
  const machX = barX + barW * 0.12;
  const machY = barY - 10 - machH;
  fillStrokeRoundRect(ctx, machX, machY, machW, machH, 6, '#E2E8F0', INK, lw);
  fillStrokeRoundRect(ctx, machX + 6, machY + 6, machW - 12, machH * 0.32, 3, '#94A3B8', INK, lw * 0.8);
  // Coffee cup under group head + animated steam
  const cupX = machX + machW * 0.42;
  const cupY = machY + machH - 16;
  fillStrokeRoundRect(ctx, cupX, cupY, 14, 14, 3, '#FFFFFF', INK, lw * 0.8);
  drawSteamWisp(ctx, cupX + 7, cupY - 4, 26, t * 2.6, 0.65, 2.2);

  // Pastry dome on counter
  const domeX = barX + barW * 0.66;
  const domeR = clamp(barW * 0.11, 20, 36);
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.arc(domeX, barY - 12, domeR * 0.55, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = 'rgba(224,242,254,0.45)';
  ctx.beginPath();
  ctx.arc(domeX, barY - 10, domeR, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.stroke();

  // Hanging pendant lamps
  const lampXs = portrait ? [W * 0.28, W * 0.72] : [W * 0.25, W * 0.52, W * 0.78];
  for (let i = 0; i < lampXs.length; i++) {
    const lx = lampXs[i] - camX * 0.3;
    const cordH = H * (0.14 + (i % 2) * 0.03);
    // Warm glow cone
    const glow = ctx.createRadialGradient(lx, cordH + 18, 4, lx, cordH + 75, u * 0.22);
    glow.addColorStop(0, `rgba(253, 224, 71, ${0.26 + tod * 0.18})`);
    glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lx, cordH + 40, u * 0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = INK;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, cordH);
    ctx.stroke();

    // Shade
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(lx - 8, cordH);
    ctx.lineTo(lx + 8, cordH);
    ctx.lineTo(lx + 24, cordH + 18);
    ctx.lineTo(lx - 24, cordH + 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bulb
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.arc(lx, cordH + 19, 6, 0, Math.PI);
    ctx.fill();
    ctx.stroke();
  }

  // Wooden floor (clean below H * 0.84 for subtitles)
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H);
  floorGrad.addColorStop(0, '#C69C6D');
  floorGrad.addColorStop(1, '#A67B5B');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();

  // Subtle floor planks only in upper strip of floor
  ctx.strokeStyle = 'rgba(17,24,39,0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, groundY + (H - groundY) * 0.22);
  ctx.lineTo(W, groundY + (H - groundY) * 0.22);
  ctx.stroke();

  // Foreground wooden cafe table & two chairs (left side, above subtitle safe zone)
  const tblX = (portrait ? W * 0.22 : W * 0.26) - camX * 0.45;
  const tblW = clamp(u * 0.18, 72, 124);
  const tblH = clamp(u * 0.13, 52, 86);
  const tblTopY = groundY - tblH;

  // Chairs left & right
  const drawChair = (cx, dir) => {
    const seatY = groundY - tblH * 0.56;
    const cw = tblW * 0.34;
    ctx.strokeStyle = INK;
    ctx.lineWidth = lw;
    // Legs
    ctx.beginPath();
    ctx.moveTo(cx - cw * 0.4, seatY);
    ctx.lineTo(cx - cw * 0.45, groundY);
    ctx.moveTo(cx + cw * 0.4, seatY);
    ctx.lineTo(cx + cw * 0.45, groundY);
    // Backrest post
    const bx = cx + dir * cw * 0.42;
    ctx.moveTo(bx, seatY);
    ctx.lineTo(bx + dir * 4, seatY - tblH * 0.52);
    ctx.stroke();
    fillStrokeRoundRect(ctx, cx - cw * 0.5, seatY - 5, cw, 9, 4, '#9A5B2F', INK, lw);
  };
  drawChair(tblX - tblW * 0.62, -1);
  drawChair(tblX + tblW * 0.62, 1);

  // Table pedestal & top
  ctx.fillStyle = '#475569';
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.fillRect(tblX - 5, tblTopY + 8, 10, tblH - 12);
  ctx.strokeRect(tblX - 5, tblTopY + 8, 10, tblH - 12);
  fillStrokeRoundRect(ctx, tblX - tblW * 0.26, groundY - 7, tblW * 0.52, 7, 3, '#475569', INK, lw);
  fillStrokeRoundRect(ctx, tblX - tblW * 0.5, tblTopY, tblW, 11, 5, '#8B5A2B', INK, lw);

  applyDaylightTint(ctx, W, H, tod * 0.55);
}

function drawHospitalStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const portrait = H > W;
  const u = Math.min(W, H);
  const lw = clamp(u * 0.0042, 2, 3.2);

  // Two-tone wall: soft cream top, pale mint/blue bottom
  const splitY = horizonY + (groundY - horizonY) * 0.15;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, W, splitY);
  ctx.fillStyle = '#CCFBF1';
  ctx.fillRect(0, splitY, W, groundY - splitY);

  // Ceiling light panels
  const lightCount = portrait ? 2 : 3;
  for (let i = 0; i < lightCount; i++) {
    const lx = W * ((i + 0.5) / lightCount) - camX * 0.15;
    fillStrokeRoundRect(ctx, lx - u * 0.12, H * 0.03, u * 0.24, H * 0.025, 6, '#FFFFFF', '#94A3B8', 1.8);
  }

  // Wall bumper rail
  fillStrokeRoundRect(ctx, 0, splitY - 6, W, 12, 0, '#99F6E4', INK, lw * 0.85);

  // Room door with red cross emblem
  const doorW = clamp(u * 0.24, 96, 175);
  const doorH = Math.min(groundY - H * 0.14, doorW * 1.85);
  const doorX = (portrait ? W * 0.1 : W * 0.12) - camX * 0.3;
  const doorY = groundY - doorH;

  fillStrokeRoundRect(ctx, doorX - 7, doorY - 7, doorW + 14, doorH + 7, 6, '#CBD5E1', INK, lw);
  fillStrokeRoundRect(ctx, doorX, doorY, doorW, doorH, 4, '#FFFFFF', INK, lw);
  // Door porthole glass
  fillStrokeRoundRect(ctx, doorX + doorW * 0.18, doorY + doorH * 0.12, doorW * 0.64, doorH * 0.26, 6, '#E0F2FE', INK, lw * 0.85);
  // Red cross badge
  const crossCx = doorX + doorW * 0.5;
  const crossCy = doorY + doorH * 0.25;
  const cr = clamp(doorW * 0.13, 12, 22);
  ctx.fillStyle = '#EF4444';
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw * 0.75;
  ctx.beginPath();
  ctx.rect(crossCx - cr * 0.34, crossCy - cr, cr * 0.68, cr * 2);
  ctx.rect(crossCx - cr, crossCy - cr * 0.34, cr * 2, cr * 0.68);
  ctx.fill();
  // Clean outline around red cross
  const arm = cr * 0.34;
  ctx.beginPath();
  ctx.moveTo(crossCx - arm, crossCy - cr);
  ctx.lineTo(crossCx + arm, crossCy - cr);
  ctx.lineTo(crossCx + arm, crossCy - arm);
  ctx.lineTo(crossCx + cr, crossCy - arm);
  ctx.lineTo(crossCx + cr, crossCy + arm);
  ctx.lineTo(crossCx + arm, crossCy + arm);
  ctx.lineTo(crossCx + arm, crossCy + cr);
  ctx.lineTo(crossCx - arm, crossCy + cr);
  ctx.lineTo(crossCx - arm, crossCy + arm);
  ctx.lineTo(crossCx - cr, crossCy + arm);
  ctx.lineTo(crossCx - cr, crossCy - arm);
  ctx.lineTo(crossCx - arm, crossCy - arm);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Door handle
  fillStrokeRoundRect(ctx, doorX + doorW * 0.78, doorY + doorH * 0.54, doorW * 0.14, 7, 3, '#94A3B8', INK, lw * 0.8);

  // Distant ECG / heart-rate monitor mounted on wall
  const monW = clamp(u * 0.24, 92, 165);
  const monH = monW * 0.64;
  const monX = (portrait ? W * 0.56 : W * 0.68) - camX * 0.26;
  const monY = Math.max(H * 0.18, splitY - monH - u * 0.06);

  fillStrokeRoundRect(ctx, monX, monY, monW, monH, 8, '#334155', INK, lw);
  fillStrokeRoundRect(ctx, monX + 8, monY + 8, monW - 16, monH - 16, 4, '#0F172A', INK, lw * 0.7);

  // Animated ECG heartbeat trace
  ctx.save();
  roundRectPath(ctx, monX + 8, monY + 8, monW - 16, monH - 16, 4);
  ctx.clip();
  const sx = monX + 10;
  const sw = monW - 20;
  const midY = monY + monH * 0.54;
  const amp = monH * 0.26;

  // Faint grid
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.12)';
  ctx.lineWidth = 1;
  for (let gx = sx; gx <= sx + sw; gx += 14) {
    ctx.beginPath();
    ctx.moveTo(gx, monY + 8);
    ctx.lineTo(gx, monY + monH - 8);
    ctx.stroke();
  }

  // Sweep wave
  ctx.strokeStyle = '#34D399';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const samples = 48;
  const shift = (t * 0.65) % 1;
  for (let i = 0; i <= samples; i++) {
    const u0 = i / samples;
    const phase = (u0 + shift) % 1;
    let dy = 0;
    if (phase > 0.36 && phase < 0.42) dy = -amp * 0.22 * Math.sin(((phase - 0.36) / 0.06) * Math.PI);
    else if (phase >= 0.46 && phase < 0.49) dy = amp * 0.25;
    else if (phase >= 0.49 && phase < 0.53) dy = -amp;
    else if (phase >= 0.53 && phase < 0.57) dy = amp * 0.42;
    else if (phase >= 0.64 && phase < 0.74) dy = -amp * 0.3 * Math.sin(((phase - 0.64) / 0.1) * Math.PI);
    const px = sx + u0 * sw;
    const py = midY + dy;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Pulsing dot indicator
  const pulse = 0.5 + 0.5 * Math.sin(t * 6.2);
  ctx.fillStyle = `rgba(52, 211, 153, ${0.55 + pulse * 0.45})`;
  ctx.beginPath();
  ctx.arc(monX + monW - 18, monY + 18, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Waiting chairs row
  const seatCount = portrait ? 2 : 3;
  const chairW = clamp(u * 0.11, 46, 74);
  const benchStart = (portrait ? W * 0.52 : W * 0.42) - camX * 0.36;
  const seatY = groundY - clamp(u * 0.085, 36, 56);
  const backH = clamp(u * 0.095, 38, 60);

  // Metal beam under chairs
  fillStrokeRoundRect(ctx, benchStart - 6, seatY + 8, seatCount * (chairW + 8) + 4, 8, 3, '#64748B', INK, lw * 0.85);
  // Legs
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw * 1.1;
  ctx.beginPath();
  ctx.moveTo(benchStart + 6, seatY + 16);
  ctx.lineTo(benchStart + 2, groundY);
  ctx.moveTo(benchStart + seatCount * (chairW + 8) - 10, seatY + 16);
  ctx.lineTo(benchStart + seatCount * (chairW + 8) - 6, groundY);
  ctx.stroke();

  for (let i = 0; i < seatCount; i++) {
    const cx = benchStart + i * (chairW + 8);
    fillStrokeRoundRect(ctx, cx, seatY - backH, chairW, backH - 4, 7, '#38BDF8', INK, lw);
    fillStrokeRoundRect(ctx, cx - 2, seatY - 6, chairW + 4, 14, 5, '#0284C7', INK, lw);
  }

  // Clean hospital floor (kept calm for subtitles below H * 0.84)
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H);
  floorGrad.addColorStop(0, '#E2E8F0');
  floorGrad.addColorStop(1, '#CBD5E1');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();

  // Subtle tile line just below groundY
  ctx.strokeStyle = 'rgba(17,24,39,0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, groundY + (H - groundY) * 0.22);
  ctx.lineTo(W, groundY + (H - groundY) * 0.22);
  ctx.stroke();

  applyDaylightTint(ctx, W, H, timeOfDay * 0.35);
}

function drawKitchenStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const portrait = H > W;
  const u = Math.min(W, H);
  const lw = clamp(u * 0.0042, 2, 3.2);

  // Wall background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, W, groundY);

  // Subtle subway tile backsplash band
  const counterH = (groundY - horizonY) * 1.1;
  const counterY = groundY - counterH;
  const upperCabBot = counterY - clamp(u * 0.19, 76, 130);
  const upperCabTop = Math.max(H * 0.08, upperCabBot - clamp(u * 0.22, 85, 145));

  ctx.fillStyle = '#E0F2FE';
  ctx.fillRect(0, upperCabBot, W, counterY - upperCabBot);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1.2;
  const tileH = 18;
  const tileW = 36;
  for (let row = 0, ty = upperCabBot; ty < counterY; row++, ty += tileH) {
    ctx.beginPath();
    ctx.moveTo(0, ty);
    ctx.lineTo(W, ty);
    ctx.stroke();
    const off = (row % 2) * (tileW * 0.5) - ((camX * 0.28) % tileW);
    for (let tx = off; tx < W; tx += tileW) {
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx, Math.min(ty + tileH, counterY));
      ctx.stroke();
    }
  }

  const shift = -camX * 0.32;

  // Refrigerator on the left
  const fridgeW = clamp(u * 0.24, 92, 165);
  const fridgeH = Math.min(groundY - H * 0.1, counterH * 2.35);
  const fridgeX = (portrait ? W * 0.04 : W * 0.06) + shift;
  const fridgeY = groundY - fridgeH;

  fillStrokeRoundRect(ctx, fridgeX, fridgeY, fridgeW, fridgeH, 10, '#E2E8F0', INK, lw);
  // Freezer divider
  const freezerY = fridgeY + fridgeH * 0.36;
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(fridgeX, freezerY);
  ctx.lineTo(fridgeX + fridgeW, freezerY);
  ctx.stroke();
  // Handles
  fillStrokeRoundRect(ctx, fridgeX + fridgeW - 18, fridgeY + fridgeH * 0.12, 6, fridgeH * 0.16, 3, '#64748B', INK, lw * 0.7);
  fillStrokeRoundRect(ctx, fridgeX + fridgeW - 18, freezerY + 18, 6, fridgeH * 0.24, 3, '#64748B', INK, lw * 0.7);

  // Lower cabinets & stove run
  const runX = fridgeX + fridgeW + 12;
  const runW = Math.max(W - runX + 80, W * 0.65);

  fillStrokeRoundRect(ctx, runX, counterY, runW, counterH, 4, '#CBD5E1', INK, lw);
  // Countertop slab
  fillStrokeRoundRect(ctx, runX - 4, counterY - 10, runW + 8, 12, 4, '#475569', INK, lw);

  // Stove section in middle of run
  const stoveW = clamp(u * 0.24, 96, 168);
  const stoveX = (portrait ? W * 0.48 : W * 0.44) + shift;
  fillStrokeRoundRect(ctx, stoveX, counterY, stoveW, counterH, 3, '#F1F5F9', INK, lw);
  // Control knobs
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(stoveX + stoveW * (0.2 + i * 0.2), counterY + 16, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  // Oven door & window
  fillStrokeRoundRect(ctx, stoveX + 12, counterY + 32, stoveW - 24, counterH - 44, 5, '#E2E8F0', INK, lw * 0.85);
  fillStrokeRoundRect(ctx, stoveX + 20, counterY + 46, stoveW - 40, counterH - 72, 4, '#1E293B', INK, lw * 0.8);
  // Oven handle
  fillStrokeRoundRect(ctx, stoveX + 22, counterY + 37, stoveW - 44, 5, 2, '#94A3B8', INK, 1.5);

  // Cabinet doors left & right of stove
  const drawCabDoor = (dx, dw) => {
    if (dw < 28) return;
    fillStrokeRoundRect(ctx, dx + 6, counterY + 10, dw - 12, counterH - 18, 4, '#FFFFFF', INK, lw * 0.85);
    fillStrokeRoundRect(ctx, dx + dw * 0.5 - 10, counterY + 20, 20, 5, 2, '#94A3B8', INK, 1.5);
  };
  if (stoveX - runX > 40) drawCabDoor(runX, stoveX - runX);
  const rightStart = stoveX + stoveW;
  const cabUnit = clamp(u * 0.16, 66, 112);
  for (let cx = rightStart; cx < W + 60; cx += cabUnit) {
    drawCabDoor(cx, cabUnit);
  }

  // Range hood over stove
  const hoodY = upperCabBot + 10;
  ctx.fillStyle = '#94A3B8';
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(stoveX + stoveW * 0.25, 0);
  ctx.lineTo(stoveX + stoveW * 0.75, 0);
  ctx.lineTo(stoveX + stoveW * 0.75, hoodY - 26);
  ctx.lineTo(stoveX + stoveW + 6, hoodY);
  ctx.lineTo(stoveX - 6, hoodY);
  ctx.lineTo(stoveX + stoveW * 0.25, hoodY - 26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Upper cabinets (to the right of hood)
  const upStart = stoveX + stoveW + 14;
  for (let ux = upStart; ux < W + 60; ux += cabUnit) {
    fillStrokeRoundRect(ctx, ux, upperCabTop, cabUnit - 4, upperCabBot - upperCabTop, 5, '#FFFFFF', INK, lw);
    fillStrokeRoundRect(ctx, ux + 12, upperCabBot - 22, 6, 14, 2, '#94A3B8', INK, 1.5);
  }

  // Spice shelf between fridge and hood (or to the right if narrow)
  const spiceX = stoveX - runX > 70 ? runX + 10 : stoveX + stoveW + 18;
  const spiceY = upperCabBot + (counterY - upperCabBot) * 0.45;
  const spiceW = clamp(u * 0.17, 68, 120);
  fillStrokeRoundRect(ctx, spiceX, spiceY, spiceW, 8, 3, '#B45309', INK, lw * 0.85);
  const jarCols = ['#EF4444', '#F59E0B', '#22C55E', '#A855F7'];
  for (let i = 0; i < 4; i++) {
    const jx = spiceX + 8 + i * ((spiceW - 20) / 3.6);
    fillStrokeRoundRect(ctx, jx, spiceY - 18, 12, 18, 3, jarCols[i], INK, lw * 0.7);
    fillStrokeRoundRect(ctx, jx + 1, spiceY - 22, 10, 5, 2, '#94A3B8', INK, lw * 0.6);
  }

  // Cooking pot on stove + subtle burner glow + animated steam
  const potW = clamp(stoveW * 0.42, 40, 66);
  const potH = potW * 0.56;
  const potX = stoveX + stoveW * 0.5 - potW * 0.5;
  const potY = counterY - 10 - potH;

  // Burner flame glow
  const flamePulse = 0.65 + 0.35 * Math.sin(t * 9);
  ctx.fillStyle = `rgba(56, 189, 248, ${flamePulse * 0.85})`;
  roundRectPath(ctx, potX + 6, counterY - 13, potW - 12, 4, 2);
  ctx.fill();

  // Pot body & handles
  fillStrokeRoundRect(ctx, potX - 8, potY + 8, 10, 6, 3, '#475569', INK, lw * 0.75);
  fillStrokeRoundRect(ctx, potX + potW - 2, potY + 8, 10, 6, 3, '#475569', INK, lw * 0.75);
  fillStrokeRoundRect(ctx, potX, potY, potW, potH, 6, '#F97316', INK, lw);
  // Lid slightly tilted by boiling steam
  const lidTilt = Math.sin(t * 7) * 0.035;
  ctx.save();
  ctx.translate(potX + potW * 0.5, potY);
  ctx.rotate(lidTilt);
  fillStrokeRoundRect(ctx, -potW * 0.52, -6, potW * 1.04, 7, 3, '#94A3B8', INK, lw * 0.85);
  fillStrokeRoundRect(ctx, -6, -12, 12, 6, 3, '#334155', INK, lw * 0.75);
  ctx.restore();

  // Animated steam wisps
  drawSteamWisp(ctx, potX + potW * 0.34, potY - 12, 34, t * 2.4, 0.7, 2.5);
  drawSteamWisp(ctx, potX + potW * 0.64, potY - 10, 42, t * 2.4 + 1.8, 0.6, 2.2);

  // Clean kitchen floor
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H);
  floorGrad.addColorStop(0, '#E2E8F0');
  floorGrad.addColorStop(1, '#CBD5E1');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();

  applyDaylightTint(ctx, W, H, timeOfDay * 0.45);
}

function drawForestNightStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const u = Math.min(W, H);
  const lw = clamp(u * 0.004, 1.8, 3);

  // Deep night sky gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGrad.addColorStop(0, '#070B1A');
  skyGrad.addColorStop(0.55, '#0F1B3D');
  skyGrad.addColorStop(1, '#1E2952');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, W, groundY);

  // Twinkling stars (deterministic)
  const starCount = 42;
  for (let i = 0; i < starCount; i++) {
    const sx = ((hash01(i * 3.1 + 1) * W * 1.3 - camX * 0.04) % W + W) % W;
    const sy = hash01(i * 7.3 + 2) * horizonY * 0.88;
    const r = 1 + hash01(i * 5.7) * 1.8;
    const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * (1.8 + hash01(i) * 2.4) + i * 2.1));
    ctx.fillStyle = `rgba(248, 250, 252, ${tw})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Full moon + soft halo
  const moonX = W * 0.76 - camX * 0.06;
  const moonY = H * 0.19;
  const moonR = clamp(u * 0.075, 28, 52);

  const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.6, moonX, moonY, moonR * 3.2);
  halo.addColorStop(0, 'rgba(254, 249, 195, 0.35)');
  halo.addColorStop(0.5, 'rgba(147, 197, 253, 0.12)');
  halo.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR * 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FEF9C3';
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();
  // Subtle moon craters
  ctx.fillStyle = 'rgba(202, 138, 4, 0.14)';
  ctx.beginPath();
  ctx.arc(moonX - moonR * 0.28, moonY - moonR * 0.14, moonR * 0.22, 0, Math.PI * 2);
  ctx.arc(moonX + moonR * 0.24, moonY + moonR * 0.22, moonR * 0.15, 0, Math.PI * 2);
  ctx.fill();

  // Parallax tree layers (far -> mid -> near)
  const drawTreeLayer = (count, parallax, trunkCol, canopyCol, minW, maxW, canopyScale, seedOff) => {
    const span = W + 240;
    for (let i = 0; i < count; i++) {
      const base = hash01(i * 11.3 + seedOff) * span;
      const x = ((base - camX * parallax) % span + span) % span - 120;
      const tw = lerp(minW, maxW, hash01(i * 4.7 + seedOff));
      const trunkTop = H * (0.04 + hash01(i * 6.1 + seedOff) * 0.18);

      // Trunk
      ctx.fillStyle = trunkCol;
      ctx.fillRect(x - tw * 0.5, trunkTop, tw, groundY - trunkTop + 4);

      // Layered pine / canopy silhouette
      ctx.fillStyle = canopyCol;
      for (let tier = 0; tier < 3; tier++) {
        const ty = trunkTop + tier * u * 0.11 * canopyScale;
        const bw = tw * (3.2 + tier * 1.2) * canopyScale;
        const bh = u * 0.18 * canopyScale;
        ctx.beginPath();
        ctx.moveTo(x, ty - bh * 0.6);
        ctx.lineTo(x + bw * 0.5, ty + bh * 0.45);
        ctx.lineTo(x - bw * 0.5, ty + bh * 0.45);
        ctx.closePath();
        ctx.fill();
      }
    }
  };

  drawTreeLayer(11, 0.1, '#1E293B', '#172554', 10, 18, 0.72, 10);
  drawTreeLayer(8, 0.22, '#0F172A', '#13203D', 18, 30, 0.92, 40);
  drawTreeLayer(5, 0.38, '#090E1A', '#0B1326', 28, 44, 1.15, 80);

  // Dark mossy ground (clean below H * 0.84 for subtitles)
  const gGrad = ctx.createLinearGradient(0, groundY, 0, H);
  gGrad.addColorStop(0, '#143326');
  gGrad.addColorStop(0.32, '#0B1F19');
  gGrad.addColorStop(1, '#06110E');
  ctx.fillStyle = gGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  // Subtle grass tufts right along groundY
  ctx.strokeStyle = '#1E4D3A';
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const gx = (((i / 18) * (W + 100) - camX * 0.45) % (W + 100) + (W + 100)) % (W + 100) - 50;
    const gh = 6 + hash01(i * 9.1) * 9;
    ctx.beginPath();
    ctx.moveTo(gx, groundY + 2);
    ctx.lineTo(gx - 4, groundY - gh);
    ctx.moveTo(gx, groundY + 2);
    ctx.lineTo(gx + 3, groundY - gh * 0.8);
    ctx.stroke();
  }

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();

  // Gently drifting fireflies (stay above subtitle zone)
  const fireflyCount = 14;
  for (let i = 0; i < fireflyCount; i++) {
    const baseX = hash01(i * 13.7 + 5) * W;
    const baseY = lerp(horizonY * 0.55, groundY - 12, hash01(i * 17.3 + 9));
    const speed = 0.7 + hash01(i * 2.9) * 0.9;
    const fx = ((baseX + Math.sin(t * speed + i * 1.7) * 28 - camX * 0.35) % W + W) % W;
    const fy = baseY + Math.cos(t * speed * 1.2 + i * 2.3) * 16;
    const glowA = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 3.1 + i * 4.1));

    const rg = ctx.createRadialGradient(fx, fy, 1, fx, fy, 13);
    rg.addColorStop(0, `rgba(253, 224, 71, ${glowA})`);
    rg.addColorStop(0.4, `rgba(163, 230, 53, ${glowA * 0.45})`);
    rg.addColorStop(1, 'rgba(163, 230, 53, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(fx, fy, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(254, 249, 195, ${glowA})`;
    ctx.beginPath();
    ctx.arc(fx, fy, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSupermarketStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY) {
  const portrait = H > W;
  const u = Math.min(W, H);
  const lw = clamp(u * 0.004, 2, 3);

  // Bright store interior wall & ceiling
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, W, groundY);

  // Soft ceiling accent band
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(0, 0, W, H * 0.09);

  // Hanging aisle icon signs (no long text, only clean icons)
  const signDefs = [
    { col: '#22C55E', icon: 'apple' },
    { col: '#3B82F6', icon: 'bottle' },
    { col: '#F59E0B', icon: 'bread' },
  ];
  const signCount = portrait ? 2 : 3;
  for (let i = 0; i < signCount; i++) {
    const def = signDefs[i % signDefs.length];
    const sx = W * ((i + 0.5) / signCount) - camX * 0.18;
    const sy = H * 0.12;
    const sw = clamp(u * 0.13, 54, 86);
    const sh = sw * 0.58;

    ctx.strokeStyle = INK;
    ctx.lineWidth = lw * 0.8;
    ctx.beginPath();
    ctx.moveTo(sx - sw * 0.3, 0);
    ctx.lineTo(sx - sw * 0.3, sy);
    ctx.moveTo(sx + sw * 0.3, 0);
    ctx.lineTo(sx + sw * 0.3, sy);
    ctx.stroke();

    fillStrokeRoundRect(ctx, sx - sw * 0.5, sy, sw, sh, 8, def.col, INK, lw);

    // Simple icon inside sign
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    const icx = sx;
    const icy = sy + sh * 0.52;
    if (def.icon === 'apple') {
      ctx.beginPath();
      ctx.arc(icx, icy + 2, sh * 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(icx, icy - sh * 0.23);
      ctx.lineTo(icx + 4, icy - sh * 0.35);
      ctx.stroke();
    } else if (def.icon === 'bottle') {
      fillStrokeRoundRect(ctx, icx - 6, icy - 8, 12, 18, 3, '#FFFFFF', INK, 1.8);
      fillStrokeRoundRect(ctx, icx - 3, icy - 13, 6, 5, 1, '#FFFFFF', INK, 1.6);
    } else {
      fillStrokeRoundRect(ctx, icx - 13, icy - 7, 26, 15, 7, '#FFFFFF', INK, 1.8);
    }
  }

  // Distant checkout counter on far right
  const chkW = clamp(u * 0.22, 86, 150);
  const chkH = (groundY - horizonY) * 0.68;
  const chkX = (portrait ? W * 0.7 : W * 0.77) - camX * 0.24;
  const chkY = groundY - chkH;
  fillStrokeRoundRect(ctx, chkX, chkY, chkW, chkH, 5, '#E2E8F0', INK, lw);
  fillStrokeRoundRect(ctx, chkX - 4, chkY - 6, chkW + 8, 8, 3, '#475569', INK, lw * 0.85);
  // Register monitor silhouette
  fillStrokeRoundRect(ctx, chkX + chkW * 0.55, chkY - 30, 26, 20, 3, '#334155', INK, lw * 0.8);
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(chkX + chkW * 0.55 + 4, chkY - 26, 18, 12);

  // Colorful stocked supermarket shelves
  const palette = ['#EF4444', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6', '#EC4899', '#14B8A6'];
  const shelfW = portrait ? W * 0.56 : W * 0.31;
  const shelfH = Math.min(groundY - H * 0.24, (groundY - horizonY) * 2.15);
  const shelfY = groundY - shelfH;
  const shelfXs = portrait
    ? [W * 0.05 - camX * 0.34]
    : [W * 0.04 - camX * 0.34, W * 0.39 - camX * 0.34];

  for (let s = 0; s < shelfXs.length; s++) {
    const sx = shelfXs[s];
    // Shelf backing & frame
    fillStrokeRoundRect(ctx, sx, shelfY, shelfW, shelfH, 5, '#F1F5F9', INK, lw);
    // Colored top header bar (clean, no text)
    fillStrokeRoundRect(ctx, sx, shelfY, shelfW, 14, 4, s % 2 === 0 ? '#EF4444' : '#3B82F6', INK, lw);

    const rows = 4;
    const rowH = (shelfH - 22) / rows;
    for (let r = 0; r < rows; r++) {
      const plankY = shelfY + 18 + (r + 1) * rowH;
      // Draw neatly packed items on this shelf row
      let ix = sx + 8;
      let idx = 0;
      while (ix < sx + shelfW - 22) {
        const seed = s * 97 + r * 31 + idx * 13;
        const isBottle = hash01(seed + 1) > 0.55;
        const iw = isBottle ? 13 : 18 + Math.floor(hash01(seed + 2) * 10);
        const ih = Math.min(rowH - 10, (isBottle ? 0.72 : 0.62) * rowH + hash01(seed + 3) * 6);
        if (ix + iw > sx + shelfW - 6) break;
        const col = palette[Math.floor(hash01(seed + 4) * palette.length)];
        if (isBottle) {
          fillStrokeRoundRect(ctx, ix, plankY - ih, iw, ih, 3, col, INK, lw * 0.65);
          fillStrokeRoundRect(ctx, ix + iw * 0.25, plankY - ih - 5, iw * 0.5, 5, 1.5, '#FFFFFF', INK, lw * 0.55);
        } else {
          fillStrokeRoundRect(ctx, ix, plankY - ih, iw, ih, 2.5, col, INK, lw * 0.65);
          // Crisp label stripe (no text)
          ctx.fillStyle = 'rgba(255,255,255,0.65)';
          ctx.fillRect(ix + 3, plankY - ih * 0.55, iw - 6, ih * 0.22);
        }
        ix += iw + 4;
        idx++;
      }
      // Shelf plank
      fillStrokeRoundRect(ctx, sx + 2, plankY - 4, shelfW - 4, 6, 2, '#94A3B8', INK, lw * 0.75);
    }
  }

  // Bright tiled floor (clean below H * 0.84 for subtitles)
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H);
  floorGrad.addColorStop(0, '#F1F5F9');
  floorGrad.addColorStop(1, '#CBD5E1');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, W, H - groundY);

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();

  // Gentle tile perspective lines only near groundY
  ctx.strokeStyle = 'rgba(17,24,39,0.09)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, groundY + (H - groundY) * 0.24);
  ctx.lineTo(W, groundY + (H - groundY) * 0.24);
  ctx.stroke();

  applyDaylightTint(ctx, W, H, timeOfDay * 0.25);
}

/**
 * Draw one of the 5 extra Stickman 2D world stages across the full W x H canvas.
 * Keeps y > H * 0.84 clean for subtitles. Returns { groundY, horizonY }.
 */
export function drawStickmanExtra2Stage(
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
    case 'hospital':
      drawHospitalStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
    case 'kitchen':
      drawKitchenStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
    case 'forestNight':
      drawForestNightStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
    case 'supermarket':
      drawSupermarketStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
    case 'cafe':
    default:
      drawCafeStage(ctx, W, H, camX, timeOfDay, t, groundY, horizonY);
      break;
  }

  ctx.restore();
  return { groundY, horizonY };
}

// ---------------------------------------------------------------------------
// HANDHELD PROPS (drawn around grip origin (0,0), 45px..95px at scale = 1)
// ---------------------------------------------------------------------------

function drawSword2d(ctx) {
  // Diagonal upward (+x, -y), total length ~86px
  ctx.save();
  ctx.rotate(-Math.PI / 4);

  // Leather grip centered on (0,0)
  fillStrokeRoundRect(ctx, -14, -4, 24, 8, 3, '#78350F', INK, 3);

  // Gold pommel
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.arc(-16, 0, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Silver blade (split tone for crisp vector shine)
  ctx.beginPath();
  ctx.moveTo(12, -7);
  ctx.lineTo(58, -5.5);
  ctx.lineTo(70, 0);
  ctx.lineTo(58, 5.5);
  ctx.lineTo(12, 7);
  ctx.closePath();
  ctx.fillStyle = '#E2E8F0';
  ctx.fill();

  // Lower blade bevel
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(70, 0);
  ctx.lineTo(58, 5.5);
  ctx.lineTo(12, 7);
  ctx.closePath();
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();

  // Blade outline
  ctx.beginPath();
  ctx.moveTo(12, -7);
  ctx.lineTo(58, -5.5);
  ctx.lineTo(70, 0);
  ctx.lineTo(58, 5.5);
  ctx.lineTo(12, 7);
  ctx.closePath();
  ctx.stroke();

  // Fuller line
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(54, 0);
  ctx.stroke();

  // Gold crossguard
  ctx.lineWidth = 3;
  fillStrokeRoundRect(ctx, 7, -14, 7, 28, 3, '#FBBF24', INK, 3);

  ctx.restore();
}

function drawPhone2d(ctx, t) {
  // Height ~56px, width ~32px, held near lower center (0,0)
  const w = 32;
  const h = 56;
  const x = -w * 0.5;
  const y = -44;

  // Soft screen glow aura
  const pulse = 0.22 + 0.08 * Math.sin(t * 3.5);
  const glow = ctx.createRadialGradient(0, y + h * 0.48, 6, 0, y + h * 0.48, 34);
  glow.addColorStop(0, `rgba(56, 189, 248, ${pulse})`);
  glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, y + h * 0.48, 34, 0, Math.PI * 2);
  ctx.fill();

  // Phone chassis
  fillStrokeRoundRect(ctx, x, y, w, h, 6, '#1E293B', INK, 3);

  // Glowing light-blue screen
  const scrGrad = ctx.createLinearGradient(x, y + 6, x + w, y + h - 6);
  scrGrad.addColorStop(0, '#BAE6FD');
  scrGrad.addColorStop(1, '#38BDF8');
  fillStrokeRoundRect(ctx, x + 3.5, y + 6, w - 7, h - 13, 3, scrGrad, INK, 1.8);

  // Diagonal glass reflection
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.moveTo(x + 7, y + 8);
  ctx.lineTo(x + 16, y + 8);
  ctx.lineTo(x + 6, y + 26);
  ctx.lineTo(x + 5, y + 18);
  ctx.closePath();
  ctx.fill();

  // Top speaker notch & bottom home pill
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-4, y + 3);
  ctx.lineTo(4, y + 3);
  ctx.moveTo(-5, y + h - 3.5);
  ctx.lineTo(5, y + h - 3.5);
  ctx.stroke();
}

function drawFlashlight2d(ctx, t) {
  // Horizontal pointing right (+x); body ~52px, beam extends to ~88px
  const shimmer = 0.28 + 0.06 * Math.sin(t * 5);

  // Translucent light beam cone
  const beamGrad = ctx.createLinearGradient(28, 0, 90, 0);
  beamGrad.addColorStop(0, `rgba(254, 240, 138, ${shimmer + 0.2})`);
  beamGrad.addColorStop(0.65, `rgba(254, 249, 195, ${shimmer * 0.7})`);
  beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(28, -9);
  ctx.lineTo(90, -28);
  ctx.lineTo(90, 28);
  ctx.lineTo(28, 9);
  ctx.closePath();
  ctx.fill();

  // Cylindrical handle centered on (0,0)
  fillStrokeRoundRect(ctx, -24, -7.5, 42, 15, 4, '#475569', INK, 3);

  // Power switch button
  fillStrokeRoundRect(ctx, -3, -10.5, 9, 4, 2, '#EF4444', INK, 2.2);

  // Flared lamp head
  ctx.fillStyle = '#F59E0B';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(16, -7.5);
  ctx.lineTo(28, -12);
  ctx.lineTo(28, 12);
  ctx.lineTo(16, 7.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bright lens rim
  ctx.fillStyle = '#FEF08A';
  ctx.fillRect(26, -10, 4, 20);
  ctx.strokeRect(26, -10, 4, 20);
}

function drawGuitar2d(ctx) {
  // Horizontal wooden guitar, total length ~90px, grip at neck/body join (0,0)
  // Neck & headstock extending left
  fillStrokeRoundRect(ctx, -40, -4, 42, 8, 2, '#92400E', INK, 3);
  fillStrokeRoundRect(ctx, -50, -6.5, 12, 13, 3, '#78350F', INK, 3);

  // Wooden figure-8 body extending right (x: -4 .. +40, height ~34px)
  ctx.fillStyle = '#D97706';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.bezierCurveTo(6, -16, 15, -14, 18, -10);
  ctx.bezierCurveTo(23, -18, 39, -18, 40, 0);
  ctx.bezierCurveTo(39, 18, 23, 18, 18, 10);
  ctx.bezierCurveTo(15, 14, 6, 16, 0, 11);
  ctx.bezierCurveTo(-5, 7, -5, -7, 0, -11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Sound hole
  ctx.fillStyle = '#451A03';
  ctx.beginPath();
  ctx.arc(13, 0, 6.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Bridge
  fillStrokeRoundRect(ctx, 26, -6, 4.5, 12, 1.5, '#451A03', INK, 2);

  // Subtle strings
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1;
  for (let sy = -2.5; sy <= 2.5; sy += 2.5) {
    ctx.beginPath();
    ctx.moveTo(-42, sy * 0.7);
    ctx.lineTo(27, sy);
    ctx.stroke();
  }
}

function drawPan(ctx) {
  // Black frying pan with long handle, total length ~84px, grip at (0,0)
  // Long handle
  fillStrokeRoundRect(ctx, -12, -4, 40, 8, 4, '#334155', INK, 3);
  // Hanging hole at end of handle
  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.arc(-6, 0, 2, 0, Math.PI * 2);
  ctx.fill();

  // Round pan bowl (centered at x=50, r=22 -> extends to x=72)
  ctx.fillStyle = '#1F2937';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(50, 0, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner cooking surface & crisp metallic highlight
  ctx.fillStyle = '#374151';
  ctx.beginPath();
  ctx.arc(50, 0, 16.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(50, 0, 14, -Math.PI * 0.75, -Math.PI * 0.25);
  ctx.stroke();
}

function drawMoneyBag(ctx) {
  // Tied cloth money bag hanging from grip at (0,0); height ~68px, width ~50px
  // Ruffled sack top above grip
  ctx.fillStyle = '#D6C7A1';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-8, 0);
  ctx.lineTo(-14, -12);
  ctx.lineTo(-4, -9);
  ctx.lineTo(0, -14);
  ctx.lineTo(5, -9);
  ctx.lineTo(14, -12);
  ctx.lineTo(8, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Plump sack body below grip
  ctx.fillStyle = '#E7D8B1';
  ctx.beginPath();
  ctx.moveTo(-9, 2);
  ctx.bezierCurveTo(-24, 14, -27, 46, -12, 52);
  ctx.quadraticCurveTo(0, 56, 12, 52);
  ctx.bezierCurveTo(27, 46, 24, 14, 9, 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tied rope knot at (0,0)
  fillStrokeRoundRect(ctx, -11, -3, 22, 6.5, 3, '#B45309', INK, 2.8);

  // Bold "$" emblem
  ctx.fillStyle = '#15803D';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.font = '900 26px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('$', 0, 31);
  ctx.strokeText('$', 0, 31);
}

function drawShield2d(ctx) {
  // Round shield centered on grip (0,0), diameter 68px (radius 34)
  const R = 34;

  // Outer metallic rim
  ctx.fillStyle = '#CBD5E1';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner colored field
  ctx.fillStyle = '#2563EB';
  ctx.beginPath();
  ctx.arc(0, 0, R - 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner bright ring
  ctx.fillStyle = '#1D4ED8';
  ctx.beginPath();
  ctx.arc(0, 0, R - 13, 0, Math.PI * 2);
  ctx.fill();

  // Metallic rivets around rim
  ctx.fillStyle = INK;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * (R - 3.5), Math.sin(a) * (R - 3.5), 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Center emblem star
  drawStar(ctx, 0, 0, 14, 6, 5);
  ctx.fillStyle = '#FBBF24';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function drawBriefcase2d(ctx) {
  // Held by top handle at (0,0); width 70px, height ~58px
  // Handle arch centered at (0,0)
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-13, 10);
  ctx.lineTo(-13, 2);
  ctx.quadraticCurveTo(-13, -4, -6, -4);
  ctx.lineTo(6, -4);
  ctx.quadraticCurveTo(13, -4, 13, 2);
  ctx.lineTo(13, 10);
  ctx.stroke();

  // Briefcase main body
  fillStrokeRoundRect(ctx, -35, 9, 70, 48, 6, '#78350F', INK, 3);

  // Upper flap
  ctx.fillStyle = '#92400E';
  roundRectPath(ctx, -35, 9, 70, 19, 6);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Two gold clasps
  fillStrokeRoundRect(ctx, -20, 23, 8, 9, 2, '#FBBF24', INK, 2.4);
  fillStrokeRoundRect(ctx, 12, 23, 8, 9, 2, '#FBBF24', INK, 2.4);
}

/**
 * Draw one of the 8 extra Stickman 2D handheld props around grip point (x, y).
 * At scale = 1, each prop fits within 45px..95px with crisp #111827 ink strokes.
 */
export function drawStickmanExtra2Prop(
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
    case 'sword2d':
      drawSword2d(ctx);
      break;
    case 'phone2d':
      drawPhone2d(ctx, t);
      break;
    case 'flashlight2d':
      drawFlashlight2d(ctx, t);
      break;
    case 'guitar2d':
      drawGuitar2d(ctx);
      break;
    case 'pan':
      drawPan(ctx);
      break;
    case 'moneyBag':
      drawMoneyBag(ctx);
      break;
    case 'shield2d':
      drawShield2d(ctx);
      break;
    case 'briefcase2d':
      drawBriefcase2d(ctx);
      break;
    default:
      break;
  }

  ctx.restore();
}