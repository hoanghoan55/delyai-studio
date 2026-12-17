import {
  STICKMAN_EXTRA_STAGES,
  STICKMAN_EXTRA_PROPS,
  drawStickmanStage,
  drawStickmanProp,
} from './visual-kit-stickman-pack.js';
import {
  STICKMAN_EXTRA2_STAGES,
  STICKMAN_EXTRA2_PROPS,
  drawStickmanExtra2Stage,
  drawStickmanExtra2Prop,
} from './visual-kit-stickman-pack2.js';
import {
  STICKMAN_EXTRA3_STAGES,
  STICKMAN_EXTRA3_PROPS,
  drawStickmanExtra3Stage,
  drawStickmanExtra3Prop,
} from './visual-kit-stickman-pack3.js';
import {
  STICKMAN_EXTRA_FX,
  drawStickmanExtraFx,
} from './visual-kit-stickman-fx.js';

const EXTRA2_STAGE_BY_LOWER = new Map(STICKMAN_EXTRA2_STAGES.map(s => [s.toLowerCase(), s]));
const EXTRA2_PROP_BY_LOWER = new Map(STICKMAN_EXTRA2_PROPS.map(p => [p.toLowerCase(), p]));
const EXTRA3_STAGE_BY_LOWER = new Map(STICKMAN_EXTRA3_STAGES.map(s => [s.toLowerCase(), s]));
const EXTRA3_PROP_BY_LOWER = new Map(STICKMAN_EXTRA3_PROPS.map(p => [p.toLowerCase(), p]));
const EXTRA_FX_BY_LOWER = new Map(STICKMAN_EXTRA_FX.map(f => [f.toLowerCase(), f]));

// General-purpose 2D Stickman Cartoon & Action kit (poolside/world panoramas + persistent macOS desktop + articulated comic rig + VFX).
// 100% deterministic by t / progress / seed — never calls Math.random().

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (!Number.isFinite(v) ? a : v < a ? a : v > b ? b : v);
const lerp = (a, b, p) => a + (b - a) * p;
const easeOut = p => 1 - Math.pow(1 - clamp(p), 3);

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

function rrPath(ctx, x, y, w, h, r = 0) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), rad);
  } else {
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
}

export function createStickmanKit(V, theme) {
  const R = V.R;
  const markUsed = () => { V.used('canvas2d'); V.used('kit:stickman'); };
  const S = () => Math.min(R.W, R.H);
  const DARK_STAGES = new Set(['bedroom', 'cinema', 'forestnight', 'spacedeck', 'concertstage', 'rainybusstop']);
  let lastStage = null;

  /** Returns true when a hex color string has low perceptual luminance (< 96/255). */
  function isDarkHex(col) {
    if (typeof col !== 'string') return false;
    const m = col.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return false;
    const hex = m[1].length === 3 ? m[1].replace(/(.)/g, '$1$1') : m[1];
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) < 96;
  }

  function drawAnyStickProp(ctx, kind, x, y, sc, ang, opts) {
    const key = String(kind || '').toLowerCase();
    const canonical2 = EXTRA2_PROP_BY_LOWER.get(key);
    if (canonical2) {
      drawStickmanExtra2Prop(ctx, canonical2, { x, y, scale: sc, angle: ang, t: opts?.t ?? 0 });
      return true;
    }
    const canonical3 = EXTRA3_PROP_BY_LOWER.get(key);
    if (canonical3) {
      drawStickmanExtra3Prop(ctx, canonical3, { x, y, scale: sc, angle: ang, t: opts?.t ?? 0 });
      return true;
    }
    return drawStickmanProp(ctx, kind, x, y, sc, ang, opts);
  }

  function drawLimb(c, pts, lw, stroke, haloStroke = null) {
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    if (haloStroke) {
      c.strokeStyle = haloStroke;
      c.lineWidth = lw + Math.max(3, lw * 0.55);
      c.stroke();
    }
    c.strokeStyle = stroke;
    c.lineWidth = lw;
    c.stroke();
    c.restore();
  }

  function drawExpression(c, cx, cy, hr, facing, expr, stroke, headFill) {
    const f = facing >= 0 ? 1 : -1;
    const ox = f * hr * 0.14;
    const ex = cx + ox;
    const eyeY = cy - hr * 0.08;
    const eyeSep = hr * 0.34;
    const lw = Math.max(1.5, hr * 0.11);
    const e = String(expr || 'smile').toLowerCase();

    c.save();
    c.strokeStyle = stroke;
    c.fillStyle = stroke;
    c.lineWidth = lw;
    c.lineCap = 'round';
    c.lineJoin = 'round';

    const dotEye = (px, py, r = hr * 0.11) => {
      c.beginPath();
      c.arc(px, py, Math.max(1.2, r), 0, TAU);
      c.fill();
    };

    if (e === 'happy') {
      for (const s of [-1, 1]) {
        c.beginPath();
        c.arc(ex + s * eyeSep, eyeY + hr * 0.04, hr * 0.16, Math.PI * 1.15, Math.PI * 1.85);
        c.stroke();
      }
      c.beginPath();
      c.arc(ex, cy + hr * 0.14, hr * 0.34, 0.15 * Math.PI, 0.85 * Math.PI);
      c.fill();
    } else if (e === 'shocked') {
      for (const s of [-1, 1]) {
        c.fillStyle = headFill;
        c.beginPath();
        c.arc(ex + s * eyeSep, eyeY - hr * 0.02, hr * 0.22, 0, TAU);
        c.fill();
        c.stroke();
        c.fillStyle = stroke;
        dotEye(ex + s * eyeSep + f * hr * 0.03, eyeY - hr * 0.02, hr * 0.07);
      }
      c.fillStyle = stroke;
      c.beginPath();
      c.ellipse(ex, cy + hr * 0.42, hr * 0.16, hr * 0.22, 0, 0, TAU);
      c.fill();
    } else if (e === 'angry' || e === 'grit') {
      for (const s of [-1, 1]) {
        const px = ex + s * eyeSep;
        if (e === 'grit') {
          c.beginPath();
          c.moveTo(px - hr * 0.16, eyeY - hr * 0.06);
          c.lineTo(px + hr * 0.16, eyeY + hr * 0.02);
          c.stroke();
        } else {
          dotEye(px, eyeY + hr * 0.04, hr * 0.11);
        }
        c.beginPath();
        c.moveTo(px - s * hr * 0.22, eyeY - hr * 0.24);
        c.lineTo(px + s * hr * 0.14, eyeY - hr * 0.09);
        c.stroke();
      }
      if (e === 'grit') {
        c.fillStyle = '#ffffff';
        rrPath(c, ex - hr * 0.34, cy + hr * 0.22, hr * 0.68, hr * 0.24, hr * 0.08);
        c.fill();
        c.stroke();
        c.beginPath();
        c.moveTo(ex - hr * 0.32, cy + hr * 0.34);
        c.lineTo(ex + hr * 0.32, cy + hr * 0.34);
        c.moveTo(ex - hr * 0.11, cy + hr * 0.22);
        c.lineTo(ex - hr * 0.11, cy + hr * 0.46);
        c.moveTo(ex + hr * 0.11, cy + hr * 0.22);
        c.lineTo(ex + hr * 0.11, cy + hr * 0.46);
        c.stroke();
      } else {
        c.beginPath();
        c.arc(ex, cy + hr * 0.48, hr * 0.26, Math.PI * 1.18, Math.PI * 1.82);
        c.stroke();
      }
    } else if (e === 'worried' || e === 'sad') {
      for (const s of [-1, 1]) {
        const px = ex + s * eyeSep;
        dotEye(px, eyeY, hr * 0.1);
        c.beginPath();
        c.moveTo(px - s * hr * 0.18, eyeY - hr * 0.16);
        c.lineTo(px + s * hr * 0.14, eyeY - hr * 0.26);
        c.stroke();
      }
      c.beginPath();
      if (e === 'worried') {
        c.moveTo(ex - hr * 0.26, cy + hr * 0.36);
        c.quadraticCurveTo(ex - hr * 0.08, cy + hr * 0.26, ex, cy + hr * 0.36);
        c.quadraticCurveTo(ex + hr * 0.1, cy + hr * 0.46, ex + hr * 0.26, cy + hr * 0.34);
      } else {
        c.arc(ex, cy + hr * 0.52, hr * 0.24, Math.PI * 1.2, Math.PI * 1.8);
      }
      c.stroke();
    } else if (e === 'crying') {
      c.fillStyle = '#60a5fa';
      for (const s of [-1, 1]) {
        const px = ex + s * eyeSep;
        c.fillRect(px - hr * 0.09, eyeY + hr * 0.05, hr * 0.18, hr * 0.42);
        c.beginPath();
        c.moveTo(px - s * hr * 0.16, eyeY - hr * 0.1);
        c.lineTo(px + s * hr * 0.14, eyeY);
        c.lineTo(px - s * hr * 0.16, eyeY + hr * 0.1);
        c.stroke();
      }
      c.fillStyle = '#dc2626';
      c.beginPath();
      c.ellipse(ex, cy + hr * 0.44, hr * 0.24, hr * 0.18, 0, 0, TAU);
      c.fill();
      c.stroke();
    } else if (e === 'dizzy') {
      for (const s of [-1, 1]) {
        const px = ex + s * eyeSep;
        c.beginPath();
        c.moveTo(px - hr * 0.13, eyeY - hr * 0.13);
        c.lineTo(px + hr * 0.13, eyeY + hr * 0.13);
        c.moveTo(px + hr * 0.13, eyeY - hr * 0.13);
        c.lineTo(px - hr * 0.13, eyeY + hr * 0.13);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(ex - hr * 0.22, cy + hr * 0.36);
      c.quadraticCurveTo(ex, cy + hr * 0.48, ex + hr * 0.22, cy + hr * 0.36);
      c.stroke();
    } else if (e === 'blank') {
      for (const s of [-1, 1]) {
        const px = ex + s * eyeSep;
        c.beginPath();
        c.moveTo(px - hr * 0.15, eyeY);
        c.lineTo(px + hr * 0.15, eyeY);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(ex - hr * 0.2, cy + hr * 0.35);
      c.lineTo(ex + hr * 0.2, cy + hr * 0.35);
      c.stroke();
    } else if (e === 'smirk') {
      for (const s of [-1, 1]) {
        const px = ex + s * eyeSep;
        dotEye(px, eyeY + hr * 0.04, hr * 0.1);
        c.beginPath();
        c.moveTo(px - hr * 0.16, eyeY - hr * 0.08);
        c.lineTo(px + hr * 0.16, eyeY - hr * 0.08);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(ex - hr * 0.18, cy + hr * 0.34);
      c.quadraticCurveTo(ex + hr * 0.1, cy + hr * 0.42, ex + hr * 0.3, cy + hr * 0.22);
      c.stroke();
    } else if (e === 'cool') {
      rrPath(c, ex - eyeSep - hr * 0.2, eyeY - hr * 0.16, hr * 0.46, hr * 0.28, hr * 0.06);
      c.fill();
      rrPath(c, ex + eyeSep - hr * 0.26, eyeY - hr * 0.16, hr * 0.46, hr * 0.28, hr * 0.06);
      c.fill();
      c.beginPath();
      c.moveTo(ex - hr * 0.14, eyeY - hr * 0.05);
      c.lineTo(ex + hr * 0.14, eyeY - hr * 0.05);
      c.stroke();
      c.beginPath();
      c.moveTo(ex - hr * 0.18, cy + hr * 0.34);
      c.quadraticCurveTo(ex + hr * 0.08, cy + hr * 0.42, ex + hr * 0.28, cy + hr * 0.25);
      c.stroke();
    } else {
      // 'smile' default
      for (const s of [-1, 1]) dotEye(ex + s * eyeSep, eyeY, hr * 0.11);
      c.beginPath();
      c.arc(ex, cy + hr * 0.16, hr * 0.3, 0.18 * Math.PI, 0.82 * Math.PI);
      c.stroke();
    }
    c.restore();
  }

  /**
   * Articulated 2D comic Stickman rig grounded cleanly at (x, y).
   * Returns exact anchor coordinates so held props/FX attach cleanly.
   */
  function stickRig(opts = {}) {
    markUsed();
    V.used('kit:stickman:rig');
    const c = R.ctx;
    const x = opts.x ?? R.W * 0.5;
    const y = opts.y ?? R.H * 0.72;
    const rawScale = Number(opts.scale);
    const defaultScale = S() * 0.34;
    // Treat small multiplier values (<= 8, e.g. scale: 1) as factor of defaultScale so rig never collapses to 36px.
    const scale = Number.isFinite(rawScale) && rawScale > 0
      ? (rawScale <= 8 ? clamp(rawScale * defaultScale, S() * 0.16, S() * 0.85) : Math.max(72, rawScale))
      : defaultScale;
    const f = (opts.facing ?? 1) >= 0 ? 1 : -1;
    const t = Number.isFinite(opts.t) ? opts.t : 0;
    const pose = String(opts.pose || 'idle').toLowerCase();
    const expr = opts.expression || 'smile';
    const stageIsCurrent = Boolean(lastStage && lastStage.now === R.now);
    const darkScene = stageIsCurrent ? lastStage.dark : isDarkHex(theme?.bg);
    const stroke = opts.stroke || (darkScene ? '#f8fafc' : '#111827');
    const headFill = opts.headFill || '#ffffff';
    const faceStroke = isDarkHex(headFill) ? '#f8fafc' : '#111827';
    const haloStroke = darkScene && isDarkHex(stroke) ? 'rgba(241, 245, 249, 0.88)' : null;
    const accent = opts.accentColor || '#ef4444';
    const u = scale / 100;
    const lw = Math.max(2.4, opts.lineWidth ?? 4.2 * u);
    const headR = 17.5 * u;

    // Grounded joint offsets relative to ground point (x, y) in unit u (up is negative Y).
    const breath = Math.sin(t * 3.1) * 1.2;
    let hipX = 0, hipY = -34 + breath * 0.4;
    let neckX = 0, neckY = -62 + breath;
    let lKnee = [-7, -17], lFoot = [-11, 0];
    let rKnee = [7, -17], rFoot = [11, 0];
    let lElbow = [-14, -47], lHand = [-18, -32];
    let rElbow = [14, -47], rHand = [18, -32];
    let headTilt = 0;
    let jumpLift = 0;

    if (pose === 'walk') {
      const ph = t * 6.8;
      const s1 = Math.sin(ph), c1 = Math.cos(ph);
      jumpLift = -Math.abs(s1) * 3.5;
      hipY = -34 + jumpLift;
      neckX = f * 3;
      neckY = -62 + jumpLift;
      lFoot = [-s1 * 15 * f, Math.min(0, -Math.max(0, -c1) * 7)];
      lKnee = [(lFoot[0] * 0.5 + f * 3), -17 + jumpLift * 0.5];
      rFoot = [s1 * 15 * f, Math.min(0, -Math.max(0, c1) * 7)];
      rKnee = [(rFoot[0] * 0.5 + f * 3), -17 + jumpLift * 0.5];
      lHand = [s1 * 14 * f, -34 + jumpLift];
      lElbow = [(neckX + lHand[0]) * 0.5 - f * 2, -47 + jumpLift];
      rHand = [-s1 * 14 * f, -34 + jumpLift];
      rElbow = [(neckX + rHand[0]) * 0.5 - f * 2, -47 + jumpLift];
    } else if (pose === 'run') {
      const ph = t * 12;
      const s1 = Math.sin(ph), c1 = Math.cos(ph);
      jumpLift = -Math.abs(s1) * 6;
      hipY = -34 + jumpLift;
      neckX = f * 10;
      neckY = -60 + jumpLift;
      lFoot = [-s1 * 20 * f, Math.min(0, c1 * 10)];
      lKnee = [lFoot[0] * 0.55 + f * 6, -18 + jumpLift];
      rFoot = [s1 * 20 * f, Math.min(0, -c1 * 10)];
      rKnee = [rFoot[0] * 0.55 + f * 6, -18 + jumpLift];
      lElbow = [neckX - s1 * 12 * f, -46 + jumpLift];
      lHand = [lElbow[0] + f * 11, -40 + jumpLift];
      rElbow = [neckX + s1 * 12 * f, -46 + jumpLift];
      rHand = [rElbow[0] + f * 11, -40 + jumpLift];
    } else if (pose === 'jump') {
      const bob = Math.sin(t * 4) * 3;
      jumpLift = -14 + bob;
      hipX = -f * 2; hipY = -44 + bob;
      neckX = f * 4; neckY = -72 + bob;
      lKnee = [f * 10, -29 + bob]; lFoot = [-f * 4, -14 + bob];
      rKnee = [f * 15, -31 + bob]; rFoot = [f * 8, -16 + bob];
      lElbow = [-14, -76 + bob]; lHand = [-22, -92 + bob];
      rElbow = [14, -76 + bob]; rHand = [24, -90 + bob];
    } else if (pose === 'sit') {
      hipX = -f * 4; hipY = -22 + breath * 0.3;
      neckX = -f * 8; neckY = -50 + breath;
      lKnee = [f * 14, -21]; lFoot = [f * 14, 0];
      rKnee = [f * 19, -21]; rFoot = [f * 19, 0];
      lElbow = [neckX + f * 4, -36]; lHand = [f * 10, -23];
      rElbow = [neckX + f * 9, -35]; rHand = [f * 15, -23];
    } else if (pose === 'lie') {
      hipX = f * 2; hipY = -14;
      neckX = -f * 22; neckY = -28;
      lKnee = [f * 18, -14]; lFoot = [f * 32, -8];
      rKnee = [f * 20, -11]; rFoot = [f * 34, -4];
      lElbow = [-f * 12, -19]; lHand = [-f * 2, -16];
      rElbow = [-f * 18, -26]; rHand = [-f * 12, -34];
      headTilt = -f * 0.4;
    } else if (pose === 'guard') {
      const bounce = Math.sin(t * 7) * 1.8;
      hipY = -30 + bounce;
      neckX = f * 4; neckY = -58 + bounce;
      lKnee = [-f * 13, -15]; lFoot = [-f * 17, 0];
      rKnee = [f * 13, -15]; rFoot = [f * 15, 0];
      rElbow = [f * 14, -44 + bounce]; rHand = [f * 21, -56 + bounce];
      lElbow = [-f * 6, -42 + bounce]; lHand = [f * 9, -51 + bounce];
    } else if (pose === 'punch') {
      hipX = f * 5; hipY = -30;
      neckX = f * 12; neckY = -56;
      lKnee = [-f * 14, -15]; lFoot = [-f * 20, 0];
      rKnee = [f * 18, -16]; rFoot = [f * 22, 0];
      rElbow = [f * 26, -54]; rHand = [f * 42, -55];
      lElbow = [-f * 6, -44]; lHand = [-f * 10, -50];
    } else if (pose === 'kick') {
      hipY = -33;
      neckX = -f * 6; neckY = -60;
      lKnee = [-f * 5, -16]; lFoot = [-f * 6, 0];
      rKnee = [f * 18, -37]; rFoot = [f * 38, -42];
      lElbow = [-f * 18, -48]; lHand = [-f * 24, -36];
      rElbow = [f * 10, -49]; rHand = [f * 18, -42];
    } else if (pose === 'shieldblock') {
      const brace = Math.sin(t * 14) * 0.8;
      hipX = -f * 4 + brace; hipY = -29;
      neckX = f * 3 + brace; neckY = -56;
      lKnee = [-f * 14, -15]; lFoot = [-f * 19, 0];
      rKnee = [f * 14, -15]; rFoot = [f * 16, 0];
      lElbow = [f * 12, -48]; lHand = [f * 24, -52];
      rElbow = [f * 15, -43]; rHand = [f * 26, -45];
    } else if (pose === 'point') {
      hipY = -34 + breath * 0.3;
      neckX = f * 2; neckY = -62 + breath;
      lKnee = [-f * 8, -17]; lFoot = [-f * 10, 0];
      rKnee = [f * 9, -17]; rFoot = [f * 11, 0];
      rElbow = [f * 18, -60]; rHand = [f * 34, -63];
      lElbow = [-f * 11, -46]; lHand = [-f * 13, -33];
    } else if (pose === 'shrug') {
      hipY = -33; neckY = -61 + breath;
      lElbow = [-14, -46]; lHand = [-22, -55];
      rElbow = [14, -46]; rHand = [22, -55];
      headTilt = f * 0.14;
    } else if (pose === 'celebrate') {
      const hop = Math.abs(Math.sin(t * 7)) * 5;
      hipY = -35 - hop; neckY = -63 - hop;
      lKnee = [-8, -17 - hop * 0.4]; lFoot = [-11, -hop * 0.2];
      rKnee = [8, -17 - hop * 0.4]; rFoot = [11, -hop * 0.2];
      lElbow = [-14, -72 - hop]; lHand = [-20, -88 - hop];
      rElbow = [14, -72 - hop]; rHand = [20, -88 - hop];
    } else if (pose === 'fall') {
      hipX = f * 6; hipY = -12;
      neckX = -f * 20; neckY = -20;
      lKnee = [f * 16, -24]; lFoot = [f * 28, -32];
      rKnee = [f * 22, -16]; rFoot = [f * 34, -18];
      lElbow = [-f * 16, -34]; lHand = [-f * 28, -42];
      rElbow = [-f * 8, -30]; rHand = [f * 4, -40];
      headTilt = -f * 0.5;
    } else if (pose === 'meditate') {
      const floatY = Math.sin(t * 2.5) * 1.5;
      hipY = -10 + floatY;
      neckY = -39 + floatY;
      lKnee = [-18, -6 + floatY]; lFoot = [-4, -3 + floatY];
      rKnee = [18, -6 + floatY]; rFoot = [4, -3 + floatY];
      lElbow = [-16, -24 + floatY]; lHand = [-17, -11 + floatY];
      rElbow = [16, -24 + floatY]; rHand = [17, -11 + floatY];
    } else if (pose === 'holdprop') {
      hipY = -34 + breath * 0.4;
      neckY = -62 + breath;
      lElbow = [-f * 12, -47]; lHand = [-f * 14, -33];
      rElbow = [f * 14, -48]; rHand = [f * 23, -44];
    }

    const pt = ([px, py]) => [x + px * u, y + py * u];
    const pHip = pt([hipX, hipY]);
    const pNeck = pt([neckX, neckY]);
    const pLKnee = pt(lKnee), pLFoot = pt(lFoot);
    const pRKnee = pt(rKnee), pRFoot = pt(rFoot);
    const pShoulder = [lerp(pHip[0], pNeck[0], 0.84), lerp(pHip[1], pNeck[1], 0.84)];
    const pLElbow = pt(lElbow), pLHand = pt(lHand);
    const pRElbow = pt(rElbow), pRHand = pt(rHand);

    const torsoAng = Math.atan2(pNeck[1] - pHip[1], pNeck[0] - pHip[0]);
    const headCx = pNeck[0] + Math.cos(torsoAng) * (headR * 0.96);
    const headCy = pNeck[1] + Math.sin(torsoAng) * (headR * 0.96);

    c.save();
    // Ground contact shadow
    if (opts.shadow !== false) {
      const liftRatio = clamp(1 - Math.abs(jumpLift) / 36, 0.45, 1);
      c.save();
      c.fillStyle = `rgba(15, 23, 42, ${(0.22 * liftRatio).toFixed(3)})`;
      c.beginPath();
      c.ellipse(x + hipX * u, y + 1.5 * u, 16 * u * liftRatio, 4.2 * u * liftRatio, 0, 0, TAU);
      c.fill();
      c.restore();
    }

    // Back cape accessory
    if (opts.accessory === 'cape') {
      const wave = Math.sin(t * 7) * 5 * u;
      c.save();
      c.fillStyle = accent;
      c.strokeStyle = stroke;
      c.lineWidth = Math.max(1.5, lw * 0.55);
      c.beginPath();
      c.moveTo(pShoulder[0], pShoulder[1]);
      c.quadraticCurveTo(pShoulder[0] - f * 20 * u, lerp(pShoulder[1], pHip[1], 0.5), pHip[0] - f * 30 * u, pHip[1] + 18 * u + wave);
      c.lineTo(pHip[0] - f * 12 * u, pHip[1] + 22 * u - wave * 0.5);
      c.closePath();
      c.fill();
      c.stroke();
      c.restore();
    }

    // Legs & feet
    drawLimb(c, [pHip, pLKnee, pLFoot, [pLFoot[0] + f * 5.2 * u, pLFoot[1]]], lw, stroke, haloStroke);
    drawLimb(c, [pHip, pRKnee, pRFoot, [pRFoot[0] + f * 5.2 * u, pRFoot[1]]], lw, stroke, haloStroke);

    // Back arm
    drawLimb(c, [pShoulder, pLElbow, pLHand], lw * 0.92, stroke, haloStroke);

    // Torso
    drawLimb(c, [pHip, pNeck], lw * 1.12, stroke, haloStroke);

    // Optional tie accessory
    if (opts.accessory === 'tie') {
      c.save();
      c.fillStyle = accent;
      c.strokeStyle = stroke;
      c.lineWidth = Math.max(1.2, lw * 0.45);
      c.beginPath();
      c.moveTo(pShoulder[0], pShoulder[1] + 2 * u);
      c.lineTo(pShoulder[0] - 3 * u, lerp(pShoulder[1], pHip[1], 0.65));
      c.lineTo(pShoulder[0], lerp(pShoulder[1], pHip[1], 0.85));
      c.lineTo(pShoulder[0] + 3 * u, lerp(pShoulder[1], pHip[1], 0.65));
      c.closePath();
      c.fill();
      c.stroke();
      c.restore();
    }

    // Front arm
    drawLimb(c, [pShoulder, pRElbow, pRHand], lw * 0.92, stroke, haloStroke);
    if (pose === 'punch' || pose === 'guard') {
      c.save();
      c.fillStyle = stroke;
      c.beginPath();
      c.arc(pRHand[0], pRHand[1], lw * 0.82, 0, TAU);
      c.fill();
      c.restore();
    }

    // Crisp cartoon white circle head + expression
    c.save();
    c.translate(headCx, headCy);
    if (headTilt) c.rotate(headTilt);
    c.fillStyle = headFill;
    c.strokeStyle = !isDarkHex(headFill) && !isDarkHex(stroke) ? '#cbd5e1' : stroke;
    c.lineWidth = Math.max(2, lw * 0.72);
    c.beginPath();
    c.arc(0, 0, headR, 0, TAU);
    c.fill();
    c.stroke();

    drawExpression(c, 0, 0, headR, f, expr, faceStroke, headFill);

    if (opts.accessory === 'headband') {
      const wave = Math.sin(t * 9) * 3.5 * u;
      c.fillStyle = accent;
      c.strokeStyle = stroke;
      c.lineWidth = Math.max(1.4, lw * 0.45);
      rrPath(c, -headR * 0.96, -headR * 0.62, headR * 1.92, headR * 0.28, headR * 0.1);
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(-f * headR * 0.88, -headR * 0.48);
      c.quadraticCurveTo(-f * headR * 1.5, -headR * 0.6 + wave, -f * headR * 1.9, -headR * 0.25 + wave);
      c.lineTo(-f * headR * 1.65, -headR * 0.08 + wave);
      c.closePath();
      c.fill();
      c.stroke();
    } else if (opts.accessory === 'crown') {
      c.fillStyle = '#facc15';
      c.strokeStyle = stroke;
      c.lineWidth = Math.max(1.4, lw * 0.45);
      c.beginPath();
      c.moveTo(-headR * 0.6, -headR * 0.86);
      c.lineTo(-headR * 0.7, -headR * 1.45);
      c.lineTo(-headR * 0.25, -headR * 1.15);
      c.lineTo(0, -headR * 1.55);
      c.lineTo(headR * 0.25, -headR * 1.15);
      c.lineTo(headR * 0.7, -headR * 1.45);
      c.lineTo(headR * 0.6, -headR * 0.86);
      c.closePath();
      c.fill();
      c.stroke();
    }
    c.restore();
    c.restore();

    const normPropScale = raw => (raw > 12 ? raw / 260 : raw);

    if (opts.handProp) {
      const hPt = opts.handPropSide === 'left' ? pLHand : pRHand;
      const hSc = normPropScale(scale) * (opts.handPropScale ?? 1);
      drawAnyStickProp(R.ctx, opts.handProp, hPt[0], hPt[1], hSc, opts.handPropAngle ?? 0, { t, stroke, ...(opts.handPropOpts || {}) });
    }

    return {
      headCenter: { x: headCx, y: headCy },
      headTop: { x: headCx, y: headCy - headR },
      neck: { x: pNeck[0], y: pNeck[1] },
      leftHand: { x: pLHand[0], y: pLHand[1] },
      rightHand: { x: pRHand[0], y: pRHand[1] },
      hip: { x: pHip[0], y: pHip[1] },
      feet: { x, y },
      bounds: { x: x - 26 * u, y: headCy - headR, w: 52 * u, h: y - (headCy - headR) },
    };
  }

  /** Expressive cartoon VFX & enemy swarms (100% deterministic). */
  function cartoonFx(type, opts = {}) {
    markUsed();
    const c = R.ctx;
    const kind = String(type || 'impactBurst').toLowerCase();
    const x = opts.x ?? R.W * 0.5;
    const y = opts.y ?? R.H * 0.5;
    const size = Math.max(16, Number(opts.size) || S() * 0.14);
    const p = clamp(opts.progress ?? opts.p ?? 0.55);
    const t = Number.isFinite(opts.t) ? opts.t : p;
    const stroke = opts.stroke || '#0f172a';
    const seed = hashStr(opts.seed || kind);

    const canonicalFx = EXTRA_FX_BY_LOWER.get(kind);
    if (canonicalFx) {
      const isFullFrame = canonicalFx === 'speedLines' || canonicalFx === 'rainStreaks2d';
      drawStickmanExtraFx(c, canonicalFx, {
        x: isFullFrame ? (opts.x ?? 0) : x,
        y: isFullFrame ? (opts.y ?? 0) : y,
        w: isFullFrame ? (opts.w ?? R.W) : opts.w,
        h: isFullFrame ? (opts.h ?? R.H) : opts.h,
        size,
        progress: p,
        t,
        color: opts.color,
        stroke: opts.stroke || '#111827',
        seed,
      });
      return;
    }

    c.save();
    if (kind === 'watersplash') {
      const burst = Math.sin(p * Math.PI);
      const rad = size * (0.45 + 0.35 * easeOut(p));
      c.translate(x, y);
      c.fillStyle = '#e0f2fe';
      c.strokeStyle = stroke;
      c.lineWidth = Math.max(1.8, size * 0.028);
      // Crown of lower splash lobes anchored near ground/waterline (keeps torso/head visible)
      c.globalAlpha = 0.88;
      for (let i = 0; i < 6; i++) {
        const ang = -Math.PI + (i / 5) * Math.PI;
        const dist = rad * (0.38 + detRand(seed, i) * 0.28);
        const r = rad * (0.14 + detRand(seed, i + 17) * 0.08);
        c.beginPath();
        c.arc(Math.cos(ang) * dist * 1.15, Math.sin(ang) * dist * 0.45 - r * 0.2 * burst, r, 0, TAU);
        c.fill();
        c.stroke();
      }
      // Crisp arcing water droplets spraying upward
      c.globalAlpha = 0.96;
      c.fillStyle = '#bae6fd';
      for (let i = 0; i < 12; i++) {
        const ang = -Math.PI * 0.92 + (i / 11) * Math.PI * 0.84 + (detRand(seed, i + 40) - 0.5) * 0.14;
        const d = rad * (0.85 + p * (0.85 + detRand(seed, i + 60) * 0.55));
        const dx = Math.cos(ang) * d;
        const dy = Math.sin(ang) * d * 0.95 + p * p * rad * 0.42;
        c.beginPath();
        c.ellipse(dx, dy, size * 0.042, size * 0.072, ang + Math.PI * 0.5, 0, TAU);
        c.fill();
        c.stroke();
      }
    } else if (kind === 'heatwaves') {
      c.strokeStyle = opts.color || '#ea580c';
      c.lineWidth = Math.max(2, size * 0.035);
      c.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const lx = x + (i - 1.5) * size * 0.42;
        const rise = ((t * 1.4 + i * 0.25) % 1);
        c.globalAlpha = Math.sin(rise * Math.PI) * 0.85;
        c.beginPath();
        for (let k = 0; k <= 10; k++) {
          const frac = k / 10;
          const px = lx + Math.sin(frac * Math.PI * 3 + t * 8 + i) * size * 0.09;
          const py = y - frac * size * 1.15 - rise * size * 0.25;
          if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.stroke();
      }
    } else if (kind === 'impactburst') {
      const sc = easeOut(p);
      const spikes = 12;
      c.translate(x, y);
      c.rotate(opts.angle ?? 0.15);
      c.fillStyle = opts.color || '#facc15';
      c.strokeStyle = stroke;
      c.lineWidth = Math.max(2, size * 0.04);
      c.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const r = (i % 2 === 0 ? size : size * 0.42) * (0.65 + 0.45 * sc);
        const a = (i / (spikes * 2)) * TAU;
        if (i === 0) c.moveTo(Math.cos(a) * r, Math.sin(a) * r); else c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(0, 0, size * 0.24 * (1 - p * 0.35), 0, TAU);
      c.fill();
    } else if (kind === 'dustcloud') {
      c.translate(x, y);
      c.fillStyle = opts.color || '#f1f5f9';
      c.strokeStyle = stroke;
      c.lineWidth = Math.max(1.5, size * 0.03);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        const d = size * 0.42 * p;
        const r = size * (0.28 - p * 0.12) * (0.8 + detRand(seed, i) * 0.3);
        c.globalAlpha = (1 - p * 0.85) * 0.9;
        c.beginPath();
        c.arc(Math.cos(a) * d, Math.sin(a) * d * 0.55, Math.max(2, r), 0, TAU);
        c.fill();
        c.stroke();
      }
    } else if (kind === 'sweatdrop') {
      const dropY = y + ((t * 2.2) % 1) * size * 0.25;
      c.translate(x, dropY);
      c.fillStyle = '#38bdf8';
      c.strokeStyle = stroke;
      c.lineWidth = Math.max(1.5, size * 0.04);
      c.beginPath();
      c.moveTo(0, -size * 0.35);
      c.bezierCurveTo(size * 0.25, 0, size * 0.24, size * 0.3, 0, size * 0.3);
      c.bezierCurveTo(-size * 0.24, size * 0.3, -size * 0.25, 0, 0, -size * 0.35);
      c.fill();
      c.stroke();
    } else if (kind === 'dizzystars') {
      for (let i = 0; i < 3; i++) {
        const a = t * 4.5 + (i / 3) * TAU;
        const sx = x + Math.cos(a) * size * 0.55;
        const sy = y + Math.sin(a) * size * 0.16;
        c.save();
        c.translate(sx, sy);
        c.fillStyle = '#facc15';
        c.strokeStyle = stroke;
        c.lineWidth = 1.5;
        c.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 === 0 ? size * 0.14 : size * 0.06;
          const ka = (k / 10) * TAU;
          if (k === 0) c.moveTo(Math.cos(ka) * r, Math.sin(ka) * r); else c.lineTo(Math.cos(ka) * r, Math.sin(ka) * r);
        }
        c.closePath();
        c.fill();
        c.stroke();
        c.restore();
      }
    } else if (kind === 'nightoverlay') {
      const bx = opts.x ?? 0, by = opts.y ?? 0, bw = opts.w ?? R.W, bh = opts.h ?? R.H;
      c.fillStyle = `rgba(15, 23, 42, ${(0.55 * p).toFixed(3)})`;
      c.fillRect(bx, by, bw, bh);
      c.globalAlpha = clamp((p - 0.25) / 0.75);
      c.fillStyle = '#fef08a';
      for (let i = 0; i < 14; i++) {
        const sx = bx + detRand(seed, i * 2) * bw;
        const sy = by + detRand(seed, i * 2 + 1) * bh * 0.42;
        const sr = 1.5 + Math.sin(t * 4 + i) * 0.8;
        c.beginPath();
        c.arc(sx, sy, Math.max(1, sr), 0, TAU);
        c.fill();
      }
    } else if (kind === 'motionsmear') {
      const r0 = size * 0.9;
      c.translate(x, y);
      c.rotate(opts.angle ?? -0.4);
      c.strokeStyle = opts.color || '#ffffff';
      c.lineWidth = Math.max(3, size * 0.12 * (1 - p * 0.5));
      c.lineCap = 'round';
      c.globalAlpha = (1 - p * 0.65) * 0.9;
      c.beginPath();
      c.arc(0, 0, r0, -0.7, 0.7);
      c.stroke();
    } else if (kind === 'virusswarm') {
      const count = Math.max(1, Math.min(24, Number(opts.count ?? 7)));
      const mode = String(opts.mode || 'circle').toLowerCase();
      const spread = opts.spread ?? size * 1.4;
      const bodyCol = opts.color || '#e11d48';
      const coreCol = opts.coreColor || '#fb7185';
      for (let i = 0; i < count; i++) {
        const bob = Math.sin(t * 5.2 + i * 1.7) * size * 0.08;
        let vx = x, vy = y + bob;
        if (mode === 'circle') {
          const ang = (i / count) * TAU + t * 0.85;
          const rad = spread * (1 - 0.25 * p);
          vx = x + Math.cos(ang) * rad;
          vy = y + Math.sin(ang) * rad * 0.75 + bob;
        } else if (mode === 'chase') {
          const lane = ((i % 3) - 1) * size * 0.55;
          vx = x + (detRand(seed, i) - 0.5) * spread * 0.9 - p * spread * 0.25;
          vy = y + lane + bob;
        } else {
          // 'scatter'
          const ang = detRand(seed, i * 3) * TAU;
          const d = spread * (0.35 + p * (0.9 + detRand(seed, i * 3 + 1)));
          vx = x + Math.cos(ang) * d;
          vy = y + Math.sin(ang) * d * 0.75 + bob;
        }
        const vr = size * (0.24 + detRand(seed, i + 99) * 0.08);
        c.save();
        c.translate(vx, vy);
        c.fillStyle = bodyCol;
        c.strokeStyle = stroke;
        c.lineWidth = Math.max(1.5, vr * 0.14);
        c.beginPath();
        const spikes = 10;
        for (let k = 0; k < spikes * 2; k++) {
          const sr = k % 2 === 0 ? vr * 1.32 : vr * 0.84;
          const sa = (k / (spikes * 2)) * TAU + t * (i % 2 === 0 ? 0.6 : -0.6);
          if (k === 0) c.moveTo(Math.cos(sa) * sr, Math.sin(sa) * sr); else c.lineTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
        }
        c.closePath();
        c.fill();
        c.stroke();
        c.fillStyle = coreCol;
        c.beginPath();
        c.arc(0, 0, vr * 0.58, 0, TAU);
        c.fill();
        // Angry cartoon eyes + V brows
        c.fillStyle = '#ffffff';
        c.beginPath();
        c.arc(-vr * 0.28, -vr * 0.05, vr * 0.18, 0, TAU);
        c.arc(vr * 0.28, -vr * 0.05, vr * 0.18, 0, TAU);
        c.fill();
        c.fillStyle = '#0f172a';
        c.beginPath();
        c.arc(-vr * 0.26, -vr * 0.03, vr * 0.08, 0, TAU);
        c.arc(vr * 0.26, -vr * 0.03, vr * 0.08, 0, TAU);
        c.fill();
        c.strokeStyle = '#0f172a';
        c.lineWidth = Math.max(1.2, vr * 0.12);
        c.beginPath();
        c.moveTo(-vr * 0.45, -vr * 0.3);
        c.lineTo(-vr * 0.12, -vr * 0.16);
        c.moveTo(vr * 0.45, -vr * 0.3);
        c.lineTo(vr * 0.12, -vr * 0.16);
        c.stroke();
        c.restore();
      }
    }
    c.restore();
  }

  /** Continuous 2D cartoon panorama background returning exact groundY for consistent staging across shots. */
  function worldStage(opts = {}) {
    markUsed();
    V.used('kit:stickman:stage');
    const c = R.ctx;
    const W = R.W, H = R.H;
    const preset = String(opts.preset || 'poolside').toLowerCase();
    const camX = Number.isFinite(opts.camX) ? opts.camX : 0;
    const zoom = clamp(opts.camZoom ?? 1, 0.7, 1.8);
    const t = Number.isFinite(opts.t) ? opts.t : 0;
    const tod = clamp(opts.timeOfDay ?? 0);
    if (STICKMAN_EXTRA_STAGES.includes(preset)) {
      const modeStr = typeof opts.timeOfDay === 'string'
        ? opts.timeOfDay
        : (tod >= 0.7 ? 'night' : tod >= 0.35 ? 'sunset' : 'day');
      lastStage = { now: R.now, dark: modeStr === 'night' || DARK_STAGES.has(preset) };
      return drawStickmanStage(c, W, H, preset, { camX, camZoom: zoom, timeOfDay: modeStr, t });
    }
    const canonical2Stage = EXTRA2_STAGE_BY_LOWER.get(preset);
    if (canonical2Stage) {
      const todNum = typeof opts.timeOfDay === 'string'
        ? (opts.timeOfDay === 'night' ? 1 : opts.timeOfDay === 'sunset' ? 0.5 : 0)
        : tod;
      lastStage = { now: R.now, dark: DARK_STAGES.has(preset) || todNum >= 0.55 };
      return drawStickmanExtra2Stage(c, canonical2Stage, { W, H, camX, camZoom: zoom, timeOfDay: todNum, t });
    }
    const canonical3Stage = EXTRA3_STAGE_BY_LOWER.get(preset);
    if (canonical3Stage) {
      const todNum = typeof opts.timeOfDay === 'string'
        ? (opts.timeOfDay === 'night' ? 1 : opts.timeOfDay === 'sunset' ? 0.5 : 0)
        : (preset === 'bedroom' && opts.timeOfDay == null ? 0.9 : tod);
      const isDarkStage = DARK_STAGES.has(preset)
        ? !(preset === 'bedroom' && (opts.timeOfDay === 'day' || (typeof opts.timeOfDay === 'number' && opts.timeOfDay > 0 && opts.timeOfDay < 0.35)))
        : todNum >= 0.55;
      lastStage = { now: R.now, dark: isDarkStage };
      return drawStickmanExtra3Stage(c, canonical3Stage, { W, H, camX, camZoom: zoom, timeOfDay: todNum, t });
    }
    lastStage = { now: R.now, dark: tod >= 0.55 };
    const lw = Math.max(2, S() * 0.004);
    const groundFrac = preset === 'poolside' ? 0.72 : preset === 'office' ? 0.76 : 0.74;
    const groundY = H * groundFrac;
    const horizonY = H * 0.34;

    c.save();
    // Full-frame background gradient (safe against camera zoom edges)
    const sky = c.createLinearGradient(0, 0, 0, horizonY * 1.4);
    if (preset === 'office') {
      sky.addColorStop(0, '#f1f5f9');
      sky.addColorStop(1, '#e2e8f0');
    } else {
      sky.addColorStop(0, '#38bdf8');
      sky.addColorStop(1, '#bae6fd');
    }
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);

    c.translate(W * 0.5, groundY);
    c.scale(zoom, zoom);
    c.translate(-W * 0.5 - camX, -groundY);

    const spanStart = -W * 1.4, spanEnd = W * 2.4;
    if (preset === 'poolside') {
      // Distant resort facade
      const bldgY = H * 0.12, bldgH = H * 0.24;
      c.fillStyle = '#fef3c7';
      c.strokeStyle = '#1e293b';
      c.lineWidth = lw;
      c.fillRect(spanStart, bldgY, spanEnd - spanStart, bldgH);
      c.strokeRect(spanStart, bldgY, spanEnd - spanStart, bldgH);
      c.fillStyle = '#7dd3fc';
      for (let wx = spanStart + 36; wx < spanEnd; wx += S() * 0.18) {
        c.fillRect(wx, bldgY + 24, S() * 0.09, S() * 0.11);
        c.strokeRect(wx, bldgY + 24, S() * 0.09, S() * 0.11);
      }
      // Hedge strip
      c.fillStyle = '#22c55e';
      c.fillRect(spanStart, horizonY - 12, spanEnd - spanStart, 30);
      for (let hx = spanStart; hx < spanEnd; hx += 46) {
        c.beginPath();
        c.arc(hx, horizonY - 8, 26, Math.PI, 0);
        c.fill();
        c.stroke();
      }
      // Turquoise pool
      const poolY = horizonY + 18, poolH = groundY - poolY - H * 0.08;
      c.fillStyle = '#06b6d4';
      c.fillRect(spanStart, poolY, spanEnd - spanStart, poolH);
      c.strokeStyle = '#ffffff';
      c.lineWidth = Math.max(2, lw * 0.8);
      for (let rx = spanStart; rx < spanEnd; rx += S() * 0.22) {
        const shift = Math.sin(t * 2 + rx * 0.02) * 12;
        c.beginPath();
        c.moveTo(rx + shift, poolY + poolH * 0.38);
        c.lineTo(rx + shift + S() * 0.09, poolY + poolH * 0.38);
        c.moveTo(rx - shift, poolY + poolH * 0.7);
        c.lineTo(rx - shift + S() * 0.07, poolY + poolH * 0.7);
        c.stroke();
      }
      // Tiled deck
      c.fillStyle = '#f5e6c8';
      c.fillRect(spanStart, groundY - H * 0.08, spanEnd - spanStart, H * 0.45);
      c.strokeStyle = '#d6c39c';
      c.lineWidth = 1.5;
      for (let tx = spanStart; tx < spanEnd; tx += S() * 0.16) {
        c.beginPath();
        c.moveTo(tx, groundY - H * 0.08);
        c.lineTo(tx, H * 1.4);
        c.stroke();
      }
      // Cartoon sunbeds + beach umbrellas along deck
      const towelCols = ['#ef4444', '#eab308', '#3b82f6', '#22c55e', '#a855f7'];
      let idx = 0;
      for (let sx = spanStart + W * 0.18; sx < spanEnd - W * 0.1; sx += S() * 0.56) {
        const col = towelCols[idx % towelCols.length];
        if (idx % 2 === 0) {
          c.strokeStyle = '#475569'; c.lineWidth = lw * 1.1;
          c.beginPath(); c.moveTo(sx + S() * 0.04, groundY - H * 0.03); c.lineTo(sx + S() * 0.04, groundY - H * 0.25); c.stroke();
          c.fillStyle = col; c.strokeStyle = '#0f172a'; c.lineWidth = lw;
          c.beginPath(); c.arc(sx + S() * 0.04, groundY - H * 0.24, S() * 0.15, Math.PI, 0); c.closePath(); c.fill(); c.stroke();
        }
        // Lounger frame legs + angled backrest + striped towel
        const bedY = groundY - S() * 0.055;
        const bedW = S() * 0.24;
        c.strokeStyle = '#0f172a'; c.lineWidth = lw;
        c.beginPath();
        c.moveTo(sx - bedW * 0.35, bedY); c.lineTo(sx - bedW * 0.35, groundY);
        c.moveTo(sx + bedW * 0.42, bedY); c.lineTo(sx + bedW * 0.42, groundY);
        c.stroke();
        c.fillStyle = '#ffffff';
        rrPath(c, sx - bedW * 0.42, bedY - S() * 0.025, bedW * 0.92, S() * 0.028, 5);
        c.fill(); c.stroke();
        c.beginPath();
        c.moveTo(sx - bedW * 0.4, bedY - S() * 0.01);
        c.lineTo(sx - bedW * 0.62, bedY - S() * 0.11);
        c.lineWidth = lw * 1.4; c.stroke();
        c.fillStyle = col;
        c.fillRect(sx - bedW * 0.25, bedY - S() * 0.022, bedW * 0.65, S() * 0.02);
        idx++;
      }
    } else if (preset === 'office') {
      c.fillStyle = '#cbd5e1';
      c.fillRect(spanStart, horizonY * 0.35, spanEnd - spanStart, groundY - horizonY * 0.35);
      c.fillStyle = '#94a3b8';
      c.fillRect(spanStart, groundY, spanEnd - spanStart, H * 0.45);
      c.strokeStyle = '#1e293b'; c.lineWidth = lw;
      for (let dx = spanStart + W * 0.1; dx < spanEnd; dx += S() * 0.72) {
        c.fillStyle = '#ffffff';
        c.fillRect(dx, H * 0.22, S() * 0.36, S() * 0.22);
        c.strokeRect(dx, H * 0.22, S() * 0.36, S() * 0.22);
      }
    } else {
      // 'street' / 'park' / 'arena'
      const grassCol = preset === 'park' ? '#86efac' : '#cbd5e1';
      const roadCol = preset === 'park' ? '#fef3c7' : '#94a3b8';
      c.fillStyle = grassCol;
      c.fillRect(spanStart, horizonY, spanEnd - spanStart, groundY - horizonY);
      c.fillStyle = roadCol;
      c.fillRect(spanStart, groundY - H * 0.04, spanEnd - spanStart, H * 0.45);
      c.strokeStyle = '#1e293b'; c.lineWidth = lw;
      c.beginPath(); c.moveTo(spanStart, groundY - H * 0.04); c.lineTo(spanEnd, groundY - H * 0.04); c.stroke();
    }
    c.restore();

    if (tod > 0.02) {
      cartoonFx('nightOverlay', { x: 0, y: 0, w: W, h: H, progress: tod, t });
    }
    return { groundY, horizonY, camX, camZoom: zoom };
  }

  /**
   * Persistent macOS-style desktop stage (layered gradient wallpaper, crisp Menu Bar, and ONE consistent Dock).
   * Designed so every shot in a screen-world stickman video shares identical OS chrome.
   */
  function desktopStage(opts = {}) {
    markUsed();
    V.used('kit:stickman:stage');
    const c = R.ctx;
    const W = R.W, H = R.H;
    const variant = String(opts.variant || 'day').toLowerCase();
    lastStage = { now: R.now, dark: variant === 'dusk' };
    const t = Number.isFinite(opts.t) ? opts.t : 0;
    const menuH = Math.round(H * 0.036);
    const isPort = H > W;
    const dockIconSz = Math.round(S() * (isPort ? 0.088 : 0.062));
    const dockH = Math.round(dockIconSz * 1.28);
    // Keep Dock cleanly above bottom subtitle safe zone so captions never collide.
    const dockCenterY = Number.isFinite(opts.dockY) ? opts.dockY : Math.round(H * (isPort ? 0.78 : 0.87));
    const dockTopY = dockCenterY - dockH / 2;
    const floorY = dockTopY - Math.round(H * 0.012);

    c.save();
    // Vibrant macOS layered abstract mountain/wave wallpaper
    const bg = c.createLinearGradient(0, 0, W, H);
    if (variant === 'dusk') {
      bg.addColorStop(0, '#1e1b4b');
      bg.addColorStop(0.5, '#312e81');
      bg.addColorStop(1, '#701a75');
    } else if (variant === 'cleanlight') {
      bg.addColorStop(0, '#dbeafe');
      bg.addColorStop(0.5, '#e0e7ff');
      bg.addColorStop(1, '#fce7f3');
    } else {
      bg.addColorStop(0, '#0ea5e9');
      bg.addColorStop(0.52, '#6366f1');
      bg.addColorStop(1, '#f97316');
    }
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);

    // Subtle sweeping desktop wallpaper curves
    c.fillStyle = variant === 'cleanlight' ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.12)';
    c.beginPath();
    c.moveTo(0, H * 0.56);
    c.bezierCurveTo(W * 0.35, H * 0.42, W * 0.65, H * 0.70, W, H * 0.48);
    c.lineTo(W, H); c.lineTo(0, H); c.closePath();
    c.fill();

    // Subtle bright working stage area so black stickman strokes read crisp everywhere
    c.fillStyle = variant === 'dusk' ? 'rgba(15,23,42,0.22)' : 'rgba(255,255,255,0.16)';
    c.fillRect(0, menuH, W, floorY - menuH);

    // Top persistent macOS Menu Bar
    c.fillStyle = variant === 'dusk' ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.78)';
    c.fillRect(0, 0, W, menuH);
    const barInk = variant === 'dusk' ? '#f8fafc' : '#0f172a';
    const barFont = Math.max(10, Math.round(menuH * 0.46));
    c.fillStyle = barInk;
    c.font = R.fnt(barFont, 700);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillText(R.nfc(opts.menuTitle || 'Finder   File   Edit   View'), Math.round(W * 0.045), menuH / 2);
    c.textAlign = 'right';
    c.fillText(R.nfc(opts.clock || '9:41'), Math.round(W * 0.955), menuH / 2);

    // Optional desktop file icons on right edge (consistent across shots)
    if (opts.showFiles !== false) {
      const fileW = Math.round(S() * 0.085), fileH = Math.round(fileW * 1.15);
      const fx = Math.round(W * 0.84);
      const files = Array.isArray(opts.desktopFiles) ? opts.desktopFiles : ['Work', 'virus.dmg'];
      files.slice(0, 3).forEach((name, idx) => {
        const fy = menuH + Math.round(H * 0.04) + idx * (fileH + Math.round(H * 0.032));
        c.fillStyle = idx === files.length - 1 && /virus|dmg/i.test(name) ? '#fee2e2' : '#f8fafc';
        c.strokeStyle = '#334155';
        c.lineWidth = 1.6;
        rrPath(c, fx, fy, fileW, fileH * 0.74, 8);
        c.fill(); c.stroke();
        c.fillStyle = barInk;
        c.font = R.fnt(Math.max(9, Math.round(S() * 0.018)), 600);
        c.textAlign = 'center';
        c.fillText(R.nfc(name), fx + fileW / 2, fy + fileH * 0.92);
      });
    }

    // Persistent Dock (always identical layout & app icons across all shots)
    const icons = [
      { bg: '#38bdf8', label: 'Finder' },
      { bg: '#2563eb', label: 'Web' },
      { bg: '#22c55e', label: 'Msg' },
      { bg: '#eab308', label: 'Notes' },
      { bg: '#1e293b', label: 'Term' },
      { bg: '#cbd5e1', label: 'Trash' },
    ];
    const gap = Math.round(dockIconSz * 0.24);
    const padX = Math.round(dockIconSz * 0.28);
    const dockW = icons.length * dockIconSz + (icons.length - 1) * gap + padX * 2;
    const dockX = (W - dockW) / 2;

    c.fillStyle = variant === 'dusk' ? 'rgba(30, 41, 59, 0.76)' : 'rgba(255, 255, 255, 0.62)';
    c.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    c.lineWidth = 1.8;
    rrPath(c, dockX, dockTopY, dockW, dockH, Math.round(dockH * 0.28));
    c.fill(); c.stroke();

    const bounceIdx = Number.isInteger(opts.dockBounceIndex) ? opts.dockBounceIndex : -1;
    const bounceLift = clamp(opts.dockBounce ?? 0, 0, 1.5) * dockIconSz * 0.35;

    icons.forEach((ic, idx) => {
      const ix = dockX + padX + idx * (dockIconSz + gap);
      const lift = idx === bounceIdx ? -bounceLift : 0;
      const iy = dockCenterY - dockIconSz / 2 + lift;
      c.fillStyle = ic.bg;
      c.strokeStyle = '#0f172a';
      c.lineWidth = 1.5;
      rrPath(c, ix, iy, dockIconSz, dockIconSz, Math.round(dockIconSz * 0.24));
      c.fill(); c.stroke();

      // Simple crisp icon glyph
      c.strokeStyle = ic.label === 'Trash' ? '#334155' : '#ffffff';
      c.fillStyle = ic.label === 'Trash' ? '#334155' : '#ffffff';
      c.lineWidth = Math.max(1.5, dockIconSz * 0.055);
      const icx = ix + dockIconSz / 2, icy = iy + dockIconSz / 2;
      if (ic.label === 'Finder') {
        c.beginPath(); c.arc(icx, icy + dockIconSz * 0.04, dockIconSz * 0.22, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
      } else if (ic.label === 'Term') {
        c.font = R.fnt(Math.max(10, Math.round(dockIconSz * 0.36)), 800);
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('>_', icx, icy);
      } else {
        c.beginPath(); c.arc(icx, icy, dockIconSz * 0.16, 0, TAU); c.stroke();
      }
    });
    c.restore();

    return {
      menuBarH: menuH,
      dockTopY,
      dockCenterY,
      floorY,
      workRect: { x: 0, y: menuH, w: W, h: floorY - menuH },
    };
  }

  /** Authentic macOS window card (with red/yellow/green traffic lights) that can also tilt as a shield/weapon. */
  function desktopWindow(opts = {}) {
    markUsed();
    const c = R.ctx;
    const x = opts.x ?? R.W * 0.22;
    const y = opts.y ?? R.H * 0.26;
    const w = opts.w ?? R.W * 0.56;
    const h = opts.h ?? R.H * 0.26;
    const angle = opts.angle ?? 0;
    const dark = Boolean(opts.dark);
    const barH = Math.max(22, Math.round(h * 0.18));

    c.save();
    c.translate(x + w / 2, y + h / 2);
    if (angle) c.rotate(angle);
    c.translate(-w / 2, -h / 2);

    // Shadow
    c.fillStyle = 'rgba(15, 23, 42, 0.26)';
    rrPath(c, 4, 8, w, h, 14);
    c.fill();

    // Body
    c.fillStyle = dark ? '#0f172a' : '#f8fafc';
    c.strokeStyle = dark ? '#334155' : '#cbd5e1';
    c.lineWidth = 2;
    rrPath(c, 0, 0, w, h, 14);
    c.fill(); c.stroke();

    // Header
    c.fillStyle = dark ? '#1e293b' : '#e2e8f0';
    rrPath(c, 0, 0, w, barH, 14);
    c.fill();
    c.fillRect(0, barH * 0.5, w, barH * 0.5);

    // 3 Traffic light dots
    const dotR = Math.max(4, barH * 0.18);
    ['#ef4444', '#f59e0b', '#22c55e'].forEach((col, i) => {
      c.fillStyle = col;
      c.beginPath();
      c.arc(barH * 0.6 + i * dotR * 2.9, barH * 0.5, dotR, 0, TAU);
      c.fill();
    });

    // Title
    c.fillStyle = dark ? '#f1f5f9' : '#0f172a';
    c.font = R.fnt(Math.max(10, Math.round(barH * 0.48)), 700);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(R.nfc(opts.title || 'Finder'), w / 2, barH * 0.5);

    // Body lines
    const lines = Array.isArray(opts.lines) ? opts.lines : [];
    const bodySz = Math.max(11, Math.round(barH * 0.46));
    c.font = R.fnt(bodySz, 600);
    c.textAlign = 'left';
    lines.slice(0, 4).forEach((ln, idx) => {
      c.fillStyle = dark ? '#cbd5e1' : '#334155';
      c.fillText(R.nfc(ln), barH * 0.6, barH + (idx + 0.9) * bodySz * 1.45);
    });
    c.restore();
    return { x, y, w, h };
  }

  /** Standalone 2D cartoon hand/scene prop rendered via the deterministic extra pack. */
  function stickProp(kind, opts = {}) {
    markUsed();
    const x = opts.x ?? R.W * 0.5;
    const y = opts.y ?? R.H * 0.5;
    const rawSc = opts.scale ?? Math.max(0.8, S() / 480);
    const sc = rawSc > 12 ? rawSc / 260 : rawSc;
    const ang = opts.angle ?? 0;
    return drawAnyStickProp(R.ctx, kind, x, y, sc, ang, opts);
  }

  return {
    stickRig,
    cartoonFx,
    worldStage,
    desktopStage,
    desktopWindow,
    stickProp,
  };
}
