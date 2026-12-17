/**
 * stickman-extra.js — Bối cảnh & đạo cụ 2D bổ sung cho bộ Stickman Cartoon.
 *
 * - ES module thuần, Canvas2D thuần, deterministic (không dùng nguồn ngẫu nhiên, đồng hồ hệ thống, mạng hay DOM).
 *   Mọi "ngẫu nhiên" đều lấy từ hash số nguyên cố định; mọi chuyển động chỉ phụ thuộc `t` (giây).
 * - Nét viền #111827, độ dày = Math.min(W, H) * 0.005. Không vẽ chữ.
 * - Hỗ trợ 9:16 (dọc) và 16:9 (ngang): bố cục tự đổi theo tỉ lệ khung.
 *
 * Dùng:
 *   const { groundY, horizonY } = drawStickmanStage(ctx, W, H, 'beach',
 *       { camX: 0, camZoom: 1, timeOfDay: 'day', t });
 *   // đặt chân người que tại y = groundY
 *   drawStickmanProp(ctx, 'coffee', rig.rightHand.x, rig.rightHand.y, 1, 0, { t });
 *
 * Camera: camZoom phóng to quanh điểm (W/2, groundY) nên groundY luôn cố định trên màn hình.
 * camX dương = camera đi sang phải; các lớp xa dịch chậm hơn (parallax).
 * timeOfDay: 'day' | 'dawn' | 'sunset' | 'night' (alias: dusk, evening, morning, sunrise).
 */

const INK = '#111827';
const TAU = Math.PI * 2;

export const STICKMAN_EXTRA_STAGES = Object.freeze(['classroom', 'gym', 'beach', 'rooftop', 'subway']);
export const STICKMAN_EXTRA_PROPS = Object.freeze(['broom', 'laptop', 'megaphone', 'umbrella', 'coffee', 'dumbbell']);

/* ========================================================================== */
/* Tiện ích                                                                    */
/* ========================================================================== */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fin = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const wrap = (v, span, start) => (((v - start) % span) + span) % span + start;

/** Hash số nguyên → [0,1). Thuần số học nên deterministic tuyệt đối. */
function rnd(n) {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
function toRgb(c) {
  let s = c.slice(1);
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  const n = parseInt(s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, k) {
  if (!(k > 0) || !HEX.test(a) || !HEX.test(b)) return a;
  const A = toRgb(a);
  const B = toRgb(b);
  const h = (i) => Math.round(clamp(A[i] + (B[i] - A[i]) * clamp(k, 0, 1), 0, 255)).toString(16).padStart(2, '0');
  return '#' + h(0) + h(1) + h(2);
}

/* Bảng màu theo thời điểm trong ngày */
const TODS = {
  day: { top: '#5EC2FF', bot: '#D9F2FF', sun: '#FFD93D', tint: '#FFFFFF', amt: 0, night: false },
  dawn: { top: '#8FA8FF', bot: '#FFD2B8', sun: '#FFC46B', tint: '#FFB59A', amt: 0.12, night: false },
  sunset: { top: '#6A5BD8', bot: '#FFA45C', sun: '#FF7A3D', tint: '#FF9A5C', amt: 0.18, night: false },
  night: { top: '#0A1440', bot: '#2A4796', sun: '#FEF9C3', tint: '#1B2A78', amt: 0.45, night: true },
};
const TOD_ALIAS = { dusk: 'sunset', evening: 'sunset', morning: 'dawn', sunrise: 'dawn' };

function makeG(ctx, W, H, tod, t, camX, z) {
  const u = Math.min(W, H);
  const portrait = H > W;
  const gy = H * (portrait ? 0.76 : 0.8);
  return {
    ctx, W, H, u, portrait, gy, hy: gy, cx: W / 2, t, camX, z, tod,
    lw: u * 0.005,
    k: (c) => (tod.amt > 0 ? mix(c, tod.tint, tod.amt) : c), // màu ngoài trời
    ki: (c) => (tod.amt > 0 ? mix(c, tod.tint, tod.amt * 0.5) : c), // màu trong nhà (nhẹ hơn)
  };
}

/* ---------- Hình cơ bản (chỉ cần g.ctx và g.lw) ---------- */

function base(g) {
  const c = g.ctx;
  c.lineWidth = g.lw;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.strokeStyle = INK;
  c.globalAlpha = 1;
}
function band(g, y0, y1, fill) {
  g.ctx.fillStyle = fill;
  g.ctx.fillRect(-g.W * 4, y0, g.W * 9, y1 - y0);
}
function hline(g, y) {
  const c = g.ctx;
  c.beginPath();
  c.moveTo(-g.W * 4, y);
  c.lineTo(g.W * 5, y);
  c.stroke();
}
function rrPath(c, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  c.beginPath();
  if (r === 0) {
    c.rect(x, y, w, h);
    return;
  }
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
function box(g, x, y, w, h, fill, r = 0, stroke = true) {
  const c = g.ctx;
  rrPath(c, x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
  if (stroke) c.stroke();
}
function disc(g, x, y, r, fill, stroke = true) {
  const c = g.ctx;
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, TAU);
  c.fillStyle = fill;
  c.fill();
  if (stroke) c.stroke();
}
function poly(g, pts, fill, stroke = true) {
  const c = g.ctx;
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.closePath();
  c.fillStyle = fill;
  c.fill();
  if (stroke) c.stroke();
}
function seg(g, x1, y1, x2, y2) {
  const c = g.ctx;
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();
}
/** Thanh dày có viền đen (ống, cán, lan can...). */
function bar(g, x1, y1, x2, y2, w, col) {
  const c = g.ctx;
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.lineWidth = w + g.lw * 2;
  c.strokeStyle = INK;
  c.stroke();
  c.lineWidth = w;
  c.strokeStyle = col;
  c.stroke();
  c.lineWidth = g.lw;
  c.strokeStyle = INK;
}

function skyGrad(g, y0, y1) {
  const gr = g.ctx.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, g.tod.top);
  gr.addColorStop(1, g.tod.bot);
  return gr;
}

/** Vẽ một lớp với parallax f (0 = đứng yên theo màn hình, 1 = đi cùng camera). fn(x0, x1) nhận vùng nhìn thấy. */
function layer(g, f, fn) {
  const c = g.ctx;
  c.save();
  c.translate(-g.camX * f, 0);
  const m = g.W * 0.15;
  const hw = g.W / (2 * g.z);
  fn(g.W / 2 - hw + g.camX * f - m, g.W / 2 + hw + g.camX * f + m);
  c.restore();
}

/** Vị trí trôi ngang có lặp vòng (mây, thuyền). Dùng với layer f = 0. */
function drift(g, baseX, speed, par, x0, x1, margin) {
  return wrap(baseX + g.t * speed - g.camX * par, x1 - x0 + margin * 2, x0 - margin);
}

/** Đám mây có viền hợp nhất (viền đen bao quanh cả khối). */
function cloud(g, x, y, s, fill) {
  const c = g.ctx;
  const shapes = [
    () => c.arc(x - 0.9 * s, y + 0.1 * s, 0.42 * s, 0, TAU),
    () => c.arc(x - 0.35 * s, y - 0.2 * s, 0.6 * s, 0, TAU),
    () => c.arc(x + 0.35 * s, y - 0.1 * s, 0.52 * s, 0, TAU),
    () => c.arc(x + 0.9 * s, y + 0.12 * s, 0.42 * s, 0, TAU),
    () => c.rect(x - 0.9 * s, y + 0.1 * s, 1.8 * s, 0.42 * s),
  ];
  c.save();
  c.lineWidth = g.lw * 2;
  c.strokeStyle = INK;
  for (const f of shapes) {
    c.beginPath();
    f();
    c.stroke();
  }
  c.fillStyle = fill;
  for (const f of shapes) {
    c.beginPath();
    f();
    c.fill();
  }
  c.restore();
}

/** Mặt trời (ngày/bình minh/hoàng hôn) hoặc mặt trăng (đêm). */
function celestial(g, x, y, r) {
  const c = g.ctx;
  if (g.tod.night) {
    disc(g, x, y, r, '#FEF9C3');
    c.fillStyle = '#E7DFA0';
    const cr = [[-0.3, -0.2, 0.22], [0.25, 0.15, 0.17], [-0.05, 0.4, 0.12]];
    for (const [a, b, s] of cr) {
      c.beginPath();
      c.arc(x + a * r, y + b * r, s * r, 0, TAU);
      c.fill();
    }
    return;
  }
  const pulse = 1 + 0.06 * Math.sin(g.t * 2);
  c.save();
  c.strokeStyle = INK;
  c.lineWidth = g.lw;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + g.t * 0.25;
    const r0 = r * 1.25;
    const r1 = r * (1.5 + (i % 2) * 0.22) * pulse;
    seg(g, x + Math.cos(a) * r0, y + Math.sin(a) * r0, x + Math.cos(a) * r1, y + Math.sin(a) * r1);
  }
  c.restore();
  disc(g, x, y, r, g.tod.sun);
}

/** Sao lấp lánh, đặt theo lưới cố định trong thế giới (không nhảy khi camera đổi). */
function stars(g, x0, x1, ya, yb, cs) {
  if (!g.tod.night) return;
  const c = g.ctx;
  c.fillStyle = '#FFFFFF';
  const ix0 = Math.floor(x0 / cs);
  const ix1 = Math.ceil(x1 / cs);
  const iy1 = Math.max(1, Math.ceil((yb - ya) / cs));
  for (let ix = ix0; ix <= ix1; ix++) {
    for (let iy = 0; iy < iy1; iy++) {
      const s = ix * 131 + iy * 17 + 7;
      if (rnd(s) < 0.45) continue;
      const r = g.lw * (0.5 + rnd(s + 3) * 0.9) * (0.7 + 0.3 * Math.sin(g.t * 2.5 + s));
      c.beginPath();
      c.arc((ix + rnd(s + 1)) * cs, ya + (iy + rnd(s + 2)) * cs, r, 0, TAU);
      c.fill();
    }
  }
}

/** Đường kẻ ván sàn, nhìn xa gần. */
function floorBoards(g, hy, alpha, seams) {
  const { ctx: c, u, H } = g;
  layer(g, 1, (x0, x1) => {
    c.save();
    c.globalAlpha = alpha;
    c.lineWidth = g.lw * 0.7;
    let py = hy;
    for (let i = 1; i <= 16; i++) {
      if (py > H * 1.5) break;
      const y = hy + u * 0.012 * i * i;
      c.beginPath();
      c.moveTo(x0, y);
      c.lineTo(x1, y);
      c.stroke();
      if (seams) {
        const p = u * (0.25 + 0.05 * i);
        const o = i & 1 ? p / 2 : 0;
        for (let j = Math.floor((x0 - o) / p); j <= Math.ceil((x1 - o) / p); j++) {
          const x = j * p + o;
          c.beginPath();
          c.moveTo(x, py);
          c.lineTo(x, y);
          c.stroke();
        }
      }
      py = y;
    }
    c.restore();
  });
}

/* ========================================================================== */
/* 1. CLASSROOM                                                                */
/* ========================================================================== */

function windowPane(g, x, y, w, h, seed) {
  const c = g.ctx;
  const u = g.u;
  const fw = u * 0.014;
  box(g, x - fw, y - fw, w + fw * 2, h + fw * 2, g.ki('#FFFFFF'), fw * 0.6);
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.fillStyle = skyGrad(g, y, y + h);
  c.fillRect(x, y, w, h);
  stars(g, x, x + w, y, y + h, u * 0.06);
  celestial(g, x + w * 0.68, y + h * 0.3, w * 0.13);
  cloud(g, x + w * wrap(0.1 + g.t * 0.02 + seed * 0.37, 1.6, -0.3), y + h * 0.62, w * 0.13, g.ki('#FFFFFF'));
  c.restore();
  c.beginPath();
  c.moveTo(x + w / 2, y);
  c.lineTo(x + w / 2, y + h);
  c.moveTo(x, y + h * 0.5);
  c.lineTo(x + w, y + h * 0.5);
  c.lineWidth = g.lw * 1.4;
  c.stroke();
  c.lineWidth = g.lw;
  c.beginPath();
  c.rect(x, y, w, h);
  c.stroke();
  box(g, x - fw * 1.6, y + h + fw * 0.8, w + fw * 3.2, fw * 1.2, g.ki('#F3E8D0'), fw * 0.4);
}

function wallClock(g, x, y, r) {
  const c = g.ctx;
  disc(g, x, y, r, g.ki('#FFFFFF'));
  c.fillStyle = INK;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    c.beginPath();
    c.arc(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8, g.lw * 0.5, 0, TAU);
    c.fill();
  }
  const hand = (a, len, w) => {
    c.lineWidth = w;
    seg(g, x, y, x + Math.cos(a - Math.PI / 2) * r * len, y + Math.sin(a - Math.PI / 2) * r * len);
  };
  hand(1.1, 0.45, g.lw * 1.3);
  hand((g.t * TAU) / 240, 0.7, g.lw);
  c.strokeStyle = '#EF4444';
  hand((g.t * TAU) / 20, 0.78, g.lw * 0.6);
  c.strokeStyle = INK;
  c.lineWidth = g.lw;
}

function desk(g, x, by, s, i) {
  const k = g.ki;
  const u = g.u * s;
  const w = u * 0.2;
  const topY = by - u * 0.105;
  const th = u * 0.018;
  const chair = ['#3B82F6', '#10B981', '#A855F7'][((i % 3) + 3) % 3];
  box(g, x + w * 0.22, topY - u * 0.1, w * 0.56, u * 0.115, k(chair), u * 0.012); // lưng ghế
  bar(g, x + w * 0.1, topY + th, x + w * 0.1, by, u * 0.012, k('#7A8794'));
  bar(g, x + w * 0.9, topY + th, x + w * 0.9, by, u * 0.012, k('#7A8794'));
  box(g, x + w * 0.14, topY + th, w * 0.72, u * 0.04, k('#E58E3C'), u * 0.005); // hộc bàn
  box(g, x, topY, w, th, k('#F4A261'), u * 0.006); // mặt bàn
  const r = rnd(i * 7 + 3);
  if (r > 0.35) {
    const bc = ['#EF4444', '#22C55E', '#3B82F6', '#F59E0B'][Math.floor(r * 40) % 4];
    box(g, x + w * 0.12, topY - u * 0.016, w * 0.32, u * 0.016, k(bc), u * 0.003);
  }
  if (r > 0.6) {
    box(g, x + w * 0.72, topY - u * 0.03, u * 0.026, u * 0.03, k('#60A5FA'), u * 0.004); // ống bút
    seg(g, x + w * 0.75, topY - u * 0.03, x + w * 0.77, topY - u * 0.05);
  }
}

function stageClassroom(g) {
  const { ctx: c, W, H, u, gy, cx, k, ki } = g;
  const hy = gy - u * 0.17;
  g.hy = hy;
  base(g);
  const wh = u * 0.2;
  band(g, -H * 4, hy, ki('#FFF0C4'));
  band(g, hy - wh, hy, ki('#86BFF3'));
  hline(g, hy - wh);
  band(g, hy - u * 0.022, hy, ki('#B8692F'));
  hline(g, hy - u * 0.022);
  band(g, hy, H * 5, ki('#EDB874'));
  hline(g, hy);
  floorBoards(g, hy, 0.3, true);

  layer(g, 0.7, () => {
    const bw = Math.min(u * 0.8, W * 0.62);
    const bh = bw * 0.5;
    const bb = hy - wh - u * 0.03;
    const by = bb - bh;
    const bx = cx - bw / 2;
    const fw = u * 0.016;
    // bảng xanh
    box(g, bx - fw, by - fw, bw + fw * 2, bh + fw * 2, k('#9A5B2A'), fw * 0.6);
    box(g, bx, by, bw, bh, k('#2F8F6A'), 0);
    c.save();
    c.beginPath();
    c.rect(bx, by, bw, bh);
    c.clip();
    c.strokeStyle = k('#F1F5F9');
    c.lineWidth = g.lw * 0.9;
    // tam giác vuông + dấu vuông góc
    c.beginPath();
    c.moveTo(bx + bw * 0.12, by + bh * 0.78);
    c.lineTo(bx + bw * 0.38, by + bh * 0.78);
    c.lineTo(bx + bw * 0.12, by + bh * 0.38);
    c.closePath();
    c.stroke();
    c.beginPath();
    c.rect(bx + bw * 0.12, by + bh * 0.78 - bh * 0.07, bh * 0.07, bh * 0.07);
    c.stroke();
    // đường tròn + bán kính
    c.beginPath();
    c.arc(bx + bw * 0.62, by + bh * 0.42, bh * 0.16, 0, TAU);
    c.stroke();
    seg(g, bx + bw * 0.62, by + bh * 0.42, bx + bw * 0.62 + bh * 0.16, by + bh * 0.42);
    // sóng sin
    c.beginPath();
    for (let i = 0; i <= 24; i++) {
      const px = bx + bw * (0.45 + (0.45 * i) / 24);
      const py = by + bh * 0.8 + Math.sin((i / 24) * TAU * 2) * bh * 0.07;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.stroke();
    // dấu cộng, bằng
    seg(g, bx + bw * 0.45, by + bh * 0.2, bx + bw * 0.5, by + bh * 0.2);
    seg(g, bx + bw * 0.475, by + bh * 0.2 - bh * 0.025, bx + bw * 0.475, by + bh * 0.2 + bh * 0.025);
    seg(g, bx + bw * 0.56, by + bh * 0.185, bx + bw * 0.61, by + bh * 0.185);
    seg(g, bx + bw * 0.56, by + bh * 0.215, bx + bw * 0.61, by + bh * 0.215);
    c.restore();
    // khay phấn
    box(g, bx + bw * 0.04, bb, bw * 0.92, u * 0.014, k('#9A5B2A'), u * 0.004);
    box(g, bx + bw * 0.2, bb - u * 0.008, u * 0.03, u * 0.008, '#FFFFFF', u * 0.002);
    box(g, bx + bw * 0.27, bb - u * 0.008, u * 0.02, u * 0.008, k('#FDE68A'), u * 0.002);
    box(g, bx + bw * 0.7, bb - u * 0.016, u * 0.05, u * 0.016, k('#F59E0B'), u * 0.004);

    // cửa sổ nắng + đồng hồ
    const ww = g.portrait ? u * 0.26 : u * 0.22;
    const wH = u * 0.34;
    let wins;
    let clock;
    if (g.portrait) {
      const wb = by - u * 0.06;
      wins = [[cx - ww - u * 0.03, wb, -1], [cx + u * 0.03, wb, 1]];
      clock = [cx, wb - wH - u * 0.09, u * 0.055];
    } else {
      const wb = hy - u * 0.26;
      const xl = bx - u * 0.1 - ww;
      const xr = bx + bw + u * 0.1;
      wins = [[xl, wb, -1], [xr, wb, 1]];
      clock = [xr + ww + u * 0.09, wb - wH + u * 0.07, u * 0.05];
    }
    wins.forEach(([wx, wb, dir], idx) => {
      windowPane(g, wx, wb - wH, ww, wH, idx);
      if (!g.portrait && !g.tod.night) {
        c.save();
        c.globalAlpha = 0.22;
        poly(g, [[wx + ww * 0.1, wb], [wx + ww * 0.9, wb], [wx + ww * 0.9 + dir * u * 0.18, hy - u * 0.02], [wx + ww * 0.1 + dir * u * 0.18, hy - u * 0.02]], '#FFFFFF', false);
        c.restore();
      }
    });
    wallClock(g, clock[0], clock[1], clock[2]);
  });

  // bàn ghế: hàng xa rồi hàng gần
  const rows = [
    { by: hy + (gy - hy) * 0.2, s: 0.72, off: 0.5 },
    { by: hy + (gy - hy) * 0.62, s: 0.95, off: 0 },
  ];
  layer(g, 0.85, (x0, x1) => {
    rows.forEach((r, ri) => {
      const pitch = u * 0.34 * r.s;
      const w = u * r.s * 0.2;
      for (let i = Math.floor((x0 - cx) / pitch) - 1; i <= Math.ceil((x1 - cx) / pitch) + 1; i++) {
        desk(g, cx + (i + r.off) * pitch - w / 2, r.by, r.s, i * 2 + ri);
      }
    });
  });
  return hy;
}

/* ========================================================================== */
/* 2. GYM                                                                      */
/* ========================================================================== */

function miniDB(g, x, cy, len, hh, col) {
  const pw = len * 0.24;
  box(g, x + pw * 0.9, cy - hh * 0.15, len - pw * 1.8, hh * 0.3, g.ki('#9CA3AF'), hh * 0.1);
  box(g, x, cy - hh / 2, pw, hh, col, hh * 0.12);
  box(g, x + len - pw, cy - hh / 2, pw, hh, col, hh * 0.12);
}

function sparkle(g, x, y, r) {
  const c = g.ctx;
  c.beginPath();
  c.moveTo(x, y - r);
  c.lineTo(x + r * 0.22, y - r * 0.22);
  c.lineTo(x + r, y);
  c.lineTo(x + r * 0.22, y + r * 0.22);
  c.lineTo(x, y + r);
  c.lineTo(x - r * 0.22, y + r * 0.22);
  c.lineTo(x - r, y);
  c.lineTo(x - r * 0.22, y - r * 0.22);
  c.closePath();
  c.fillStyle = '#FFFFFF';
  c.fill();
}

function stageGym(g) {
  const { ctx: c, W, H, u, gy, cx, t, ki } = g;
  const hy = gy - u * 0.17;
  g.hy = hy;
  base(g);
  const sb = u * 0.16;
  band(g, -H * 4, hy, ki('#CBD8FF'));
  band(g, hy - sb, hy, ki('#6366F1'));
  band(g, hy - sb * 0.62, hy - sb * 0.5, ki('#FFFFFF'));
  hline(g, hy - sb);
  band(g, hy, H * 5, ki('#F0B866'));
  hline(g, hy);
  floorBoards(g, hy, 0.22, true);

  const mw = Math.min(u * 1.0, W * 0.86);
  const mh = mw * 0.42;

  // thảm tập + vạch sân
  layer(g, 1, () => {
    c.save();
    c.strokeStyle = '#FFFFFF';
    c.globalAlpha = 0.9;
    c.lineWidth = g.lw * 2;
    seg(g, -W * 4, hy + u * 0.06, W * 5, hy + u * 0.06);
    c.beginPath();
    c.ellipse(cx, hy + u * 0.06, u * 0.55, u * 0.2, 0, 0, Math.PI);
    c.stroke();
    c.restore();
    poly(g, [[cx - u * 0.46, hy + u * 0.025], [cx + u * 0.46, hy + u * 0.025], [cx + u * 0.6, gy + u * 0.1], [cx - u * 0.6, gy + u * 0.1]], ki('#5AA9F7'));
    c.save();
    c.globalAlpha = 0.5;
    c.strokeStyle = '#FFFFFF';
    c.lineWidth = g.lw * 1.2;
    seg(g, cx - u * 0.4, hy + u * 0.05, cx + u * 0.4, hy + u * 0.05);
    seg(g, cx - u * 0.52, gy + u * 0.06, cx + u * 0.52, gy + u * 0.06);
    c.restore();
  });

  // gương lớn
  layer(g, 0.75, () => {
    const mb = hy - u * 0.15;
    const my = mb - mh;
    const mx = cx - mw / 2;
    const fw = u * 0.014;
    box(g, mx - fw, my - fw, mw + fw * 2, mh + fw * 2, ki('#4B5563'), fw * 0.6);
    c.save();
    c.beginPath();
    c.rect(mx, my, mw, mh);
    c.clip();
    const gr = c.createLinearGradient(0, my, 0, my + mh);
    gr.addColorStop(0, ki('#D4F0FF'));
    gr.addColorStop(1, ki('#9ED8F5'));
    c.fillStyle = gr;
    c.fillRect(mx, my, mw, mh);
    c.globalAlpha = 0.35;
    for (let s = 0; s < 3; s++) {
      const x = mx + wrap(t * u * 0.12 + s * mw * 0.45, mw * 1.5, -mw * 0.3);
      const w = u * 0.05 * (1 + s * 0.5);
      poly(g, [[x, my + mh], [x + w, my + mh], [x + w + mh * 0.35, my], [x + mh * 0.35, my]], '#FFFFFF', false);
    }
    c.globalAlpha = 1;
    sparkle(g, mx + mw * 0.9, my + mh * 0.18, u * 0.03 * (0.6 + 0.4 * Math.sin(t * 3)));
    c.restore();
    c.lineWidth = g.lw * 0.8;
    seg(g, mx + mw / 3, my, mx + mw / 3, my + mh);
    seg(g, mx + (mw * 2) / 3, my, mx + (mw * 2) / 3, my + mh);
    c.lineWidth = g.lw;
    c.beginPath();
    c.rect(mx, my, mw, mh);
    c.stroke();
  });

  // giá tạ + tạ đơn, bóng rổ
  layer(g, 0.95, () => {
    const rw = u * 0.36;
    const rh = u * 0.3;
    const rx = cx - mw * 0.34;
    const ry = hy + u * 0.06;
    const pw = u * 0.014;
    const cols = ['#F43F5E', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6'];
    box(g, rx - rw / 2, ry - rh, pw, rh, ki('#374151'), pw * 0.3);
    box(g, rx + rw / 2 - pw, ry - rh, pw, rh, ki('#374151'), pw * 0.3);
    [0.38, 0.75].forEach((hf, s) => {
      const sy = ry - rh * (1 - hf);
      box(g, rx - rw / 2, sy, rw, u * 0.012, ki('#4B5563'), u * 0.003);
      const inner = rw - pw * 2;
      for (let i = 0; i < 5; i++) {
        const hh = u * (0.03 + 0.008 * (s ? 4 - i : i));
        const len = (inner / 5) * 0.86;
        miniDB(g, rx - rw / 2 + pw + (i + 0.07) * (inner / 5), sy - hh / 2, len, hh, ki(cols[(i + s * 2) % 5]));
      }
    });

    const by2 = hy + u * 0.09;
    const bx2 = cx + mw * 0.3;
    miniDB(g, bx2 - u * 0.1, by2 - u * 0.035, u * 0.2, u * 0.07, ki('#F43F5E'));
    miniDB(g, bx2 - u * 0.09, by2 + u * 0.012 - u * 0.03, u * 0.18, u * 0.06, ki('#3B82F6'));
    const r = u * 0.05;
    const bxb = bx2 + u * 0.17;
    c.fillStyle = 'rgba(17,24,39,0.18)';
    c.beginPath();
    c.ellipse(bxb, by2 + u * 0.006, r * 1.1, r * 0.28, 0, 0, TAU);
    c.fill();
    disc(g, bxb, by2 - r, r, ki('#F97316'));
    c.save();
    c.beginPath();
    c.arc(bxb, by2 - r, r, 0, TAU);
    c.clip();
    c.lineWidth = g.lw * 0.9;
    seg(g, bxb - r, by2 - r, bxb + r, by2 - r);
    seg(g, bxb, by2 - r * 2, bxb, by2);
    c.beginPath();
    c.arc(bxb - r * 1.5, by2 - r, r * 1.15, 0, TAU);
    c.stroke();
    c.beginPath();
    c.arc(bxb + r * 1.5, by2 - r, r * 1.15, 0, TAU);
    c.stroke();
    c.restore();
  });
  return hy;
}

/* ========================================================================== */
/* 3. BEACH                                                                    */
/* ========================================================================== */

function stageBeach(g) {
  const { ctx: c, W, H, u, gy, cx, t, k } = g;
  const sb = gy - u * 0.18; // đường bờ sóng trung bình
  const hy = sb - u * 0.26; // đường chân trời
  g.hy = hy;
  base(g);
  c.fillStyle = skyGrad(g, 0, hy);
  c.fillRect(-W * 4, -H * 4, W * 9, hy + H * 4);

  layer(g, 0, (x0, x1) => {
    stars(g, x0, x1, -H * 0.3, hy * 0.95, u * 0.18);
    celestial(g, cx + W * 0.26 - g.camX * 0.05, hy * 0.45, u * 0.09);
    for (let i = 0; i < 4; i++) {
      const x = drift(g, i * W * 0.55, u * (0.008 + 0.004 * (i % 3)), 0.12, x0, x1, u * 0.4);
      cloud(g, x, hy * (0.28 + 0.14 * (i % 3)), u * (0.09 + 0.03 * (i % 2)), k('#FFFFFF'));
    }
  });

  // cát nền
  band(g, hy, H * 5, k('#FFE08A'));

  // biển + sóng
  const amp = u * 0.012;
  const k1 = TAU / (u * 0.35);
  const wy = (x) => sb + amp * Math.sin(x * k1 + t * 1.5) + amp * 0.6 * Math.sin(x * k1 * 2.3 - t * 1.1 + 1.3);
  const step = u * 0.03;
  layer(g, 1, (x0, x1) => {
    const xs = [];
    for (let x = Math.floor(x0 / step) * step; x <= x1 + step; x += step) xs.push(x);
    const xa = xs[0];
    const xb = xs[xs.length - 1];
    // cát ướt
    c.beginPath();
    c.moveTo(xa, wy(xa));
    xs.forEach((x) => c.lineTo(x, wy(x)));
    for (let i = xs.length - 1; i >= 0; i--) c.lineTo(xs[i], wy(xs[i]) + u * 0.022);
    c.closePath();
    c.fillStyle = k('#F2C867');
    c.fill();
    // thân biển
    const gr = c.createLinearGradient(0, hy, 0, sb + amp);
    gr.addColorStop(0, k('#1B9AE6'));
    gr.addColorStop(1, k('#6AD6F5'));
    c.beginPath();
    c.moveTo(xa, hy);
    c.lineTo(xb, hy);
    for (let i = xs.length - 1; i >= 0; i--) c.lineTo(xs[i], wy(xs[i]));
    c.closePath();
    c.fillStyle = gr;
    c.fill();
    // gợn sóng xa
    c.save();
    c.strokeStyle = '#FFFFFF';
    c.globalAlpha = 0.55;
    c.lineWidth = g.lw * 0.9;
    for (let r = 0; r < 5; r++) {
      const y = hy + (sb - hy) * (0.14 + 0.16 * r);
      const p = u * (0.28 + 0.06 * r);
      const sh = wrap(t * u * 0.02 * (1 + 0.3 * r), p, 0) + (r & 1 ? p / 2 : 0);
      for (let j = Math.floor((x0 - sh) / p); j <= Math.ceil((x1 - sh) / p); j++) {
        const x = j * p + sh;
        c.beginPath();
        c.moveTo(x, y);
        c.quadraticCurveTo(x + p * 0.12, y - u * 0.009, x + p * 0.25, y);
        c.stroke();
      }
    }
    c.restore();
    // bọt sóng
    const fh = u * 0.022;
    c.beginPath();
    c.moveTo(xa, wy(xa));
    xs.forEach((x) => c.lineTo(x, wy(x)));
    for (let i = xs.length - 1; i >= 0; i--) {
      const x = xs[i];
      c.lineTo(x, wy(x) - fh * (0.75 + 0.25 * Math.sin(x * k1 * 3 + t * 2)));
    }
    c.closePath();
    c.save();
    c.globalAlpha = 0.9;
    c.fillStyle = '#FFFFFF';
    c.fill();
    c.restore();
    // viền mép sóng
    c.beginPath();
    c.moveTo(xa, wy(xa));
    xs.forEach((x) => c.lineTo(x, wy(x)));
    c.stroke();
  });
  hline(g, hy);

  // thuyền buồm ở chân trời
  layer(g, 0, (x0, x1) => {
    const s = u * 0.09;
    const bx = drift(g, cx - W * 0.15, u * 0.006, 0.3, x0, x1, u * 0.3);
    const by = hy + u * 0.03 + Math.sin(t * 1.3) * u * 0.004;
    c.save();
    c.translate(bx, by);
    c.rotate(Math.sin(t * 1.1) * 0.03);
    bar(g, 0, -s * 1.02, 0, 0, s * 0.03, '#6B4423');
    poly(g, [[s * 0.05, -s * 1.0], [s * 0.05, -s * 0.1], [s * 0.52, -s * 0.1]], '#FFFFFF');
    poly(g, [[-s * 0.05, -s * 0.8], [-s * 0.05, -s * 0.1], [-s * 0.4, -s * 0.1]], '#FACC15');
    poly(g, [[-s * 0.6, 0], [s * 0.6, 0], [s * 0.42, s * 0.2], [-s * 0.42, s * 0.2]], '#EF4444');
    c.restore();
  });

  // chấm cát, sao biển, vỏ sò
  layer(g, 1, (x0, x1) => {
    const p = u * 0.075;
    c.fillStyle = k('#E3B84F');
    for (let rr = 0; rr < 14; rr++) {
      const y0 = sb + u * 0.05 + rr * p;
      if (y0 > H * 1.6) break;
      for (let i = Math.floor(x0 / p); i <= Math.ceil(x1 / p); i++) {
        const s = i * 53 + rr * 11;
        if (rnd(s) < 0.45) continue;
        c.beginPath();
        c.arc((i + rnd(s + 1)) * p, y0 + rnd(s + 2) * p, g.lw * (0.4 + rnd(s + 3) * 0.5), 0, TAU);
        c.fill();
      }
    }
    // sao biển
    const sx = cx + u * 0.5;
    const sy = gy + u * 0.07;
    const sr = u * 0.035;
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? sr * 0.45 : sr;
      pts.push([sx + Math.cos(a) * rr, sy + Math.sin(a) * rr]);
    }
    poly(g, pts, k('#FB923C'));
    // vỏ sò quạt
    const vx = cx - u * 0.52;
    const vy = gy + u * 0.075;
    const vr = u * 0.03;
    c.beginPath();
    c.moveTo(vx - vr, vy);
    c.arc(vx, vy, vr, Math.PI, TAU);
    c.closePath();
    c.fillStyle = k('#FBCFE8');
    c.fill();
    c.stroke();
    c.lineWidth = g.lw * 0.7;
    for (let i = 1; i < 4; i++) seg(g, vx, vy, vx + Math.cos(Math.PI + (i * Math.PI) / 4) * vr, vy + Math.sin(Math.PI + (i * Math.PI) / 4) * vr);
    c.lineWidth = g.lw;
  });

  // ô che nắng + khăn trải cát + cây dừa
  layer(g, 1, () => {
    const pu = Math.min(u * 0.55, W * 0.32);
    const px = cx - pu;
    const R = Math.max(u * 0.1, Math.min(u * 0.22, px * 0.97));
    const baseY = sb + (gy - sb) * 0.62;
    // khăn
    const y0 = baseY + u * 0.005;
    const y1 = baseY + u * 0.075;
    const topL = px - R * 0.55;
    const topR = px + R * 0.55;
    const botL = px - R * 0.8;
    const botR = px + R * 0.8;
    for (let i = 0; i < 5; i++) {
      const a = i / 5;
      const b = (i + 1) / 5;
      poly(g, [[topL + (topR - topL) * a, y0], [topL + (topR - topL) * b, y0], [botL + (botR - botL) * b, y1], [botL + (botR - botL) * a, y1]], i % 2 ? '#FFFFFF' : k('#F43F5E'), false);
    }
    poly(g, [[topL, y0], [topR, y0], [botR, y1], [botL, y1]], 'rgba(0,0,0,0)');
    // cán ô
    const poleTop = baseY - u * 0.46;
    const apexY = poleTop - R * 0.62;
    bar(g, px, apexY - u * 0.025, px, baseY, u * 0.012, '#E5E7EB');
    // mái ô
    const n = 5;
    const dome = () => {
      c.beginPath();
      c.ellipse(px, poleTop, R, R * 0.62, 0, Math.PI, TAU, false);
      for (let j = n; j >= 1; j--) {
        const xr = px - R + (2 * R * j) / n;
        const xl = px - R + (2 * R * (j - 1)) / n;
        c.quadraticCurveTo((xr + xl) / 2, poleTop + R * 0.2, xl, poleTop);
      }
      c.closePath();
    };
    dome();
    c.fillStyle = k('#F43F5E');
    c.fill();
    c.save();
    dome();
    c.clip();
    for (let j = 1; j < n; j += 2) {
      const xa = px - R + (2 * R * j) / n;
      const xb = px - R + (2 * R * (j + 1)) / n;
      poly(g, [[px, apexY], [px + (xa - px) * 1.6, apexY + (poleTop - apexY) * 1.6], [px + (xb - px) * 1.6, apexY + (poleTop - apexY) * 1.6]], k('#FFFFFF'), false);
    }
    c.restore();
    dome();
    c.stroke();
    c.lineWidth = g.lw * 0.8;
    for (let j = 1; j < n; j++) seg(g, px, apexY, px - R + (2 * R * j) / n, poleTop);
    c.lineWidth = g.lw;
    disc(g, px, apexY - u * 0.008, u * 0.012, '#E5E7EB');

    // cây dừa
    const tx = cx + Math.min(u * 0.65, W * 0.38);
    const ty = sb + (gy - sb) * 0.5;
    const P0 = [tx, ty];
    const P1 = [tx - u * 0.08, ty - u * 0.27];
    const P2 = [tx + u * 0.05, ty - u * 0.56];
    const bz = (s) => [
      (1 - s) * (1 - s) * P0[0] + 2 * (1 - s) * s * P1[0] + s * s * P2[0],
      (1 - s) * (1 - s) * P0[1] + 2 * (1 - s) * s * P1[1] + s * s * P2[1],
    ];
    const tw = u * 0.036;
    c.beginPath();
    c.moveTo(P0[0], P0[1]);
    c.quadraticCurveTo(P1[0], P1[1], P2[0], P2[1]);
    c.lineWidth = tw + g.lw * 2;
    c.strokeStyle = INK;
    c.stroke();
    c.lineWidth = tw;
    c.strokeStyle = k('#A0662E');
    c.stroke();
    c.strokeStyle = INK;
    c.lineWidth = g.lw * 0.8;
    c.save();
    c.globalAlpha = 0.5;
    for (let s = 0.12; s < 0.95; s += 0.14) {
      const a = bz(s);
      const b = bz(s + 0.01);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const d = Math.hypot(dx, dy) || 1;
      seg(g, a[0] - (dy / d) * tw * 0.42, a[1] + (dx / d) * tw * 0.42, a[0] + (dy / d) * tw * 0.42, a[1] - (dx / d) * tw * 0.42);
    }
    c.restore();
    c.lineWidth = g.lw;
    const L = u * 0.26;
    const angs = [200, 235, 270, 305, 340, 20, 160];
    angs.forEach((deg, i) => {
      const a = (deg * Math.PI) / 180 + Math.sin(t * 1.4 + i * 0.9) * 0.05;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const nx = -dy;
      const ny = dx;
      c.beginPath();
      c.moveTo(P2[0], P2[1]);
      c.quadraticCurveTo(P2[0] + dx * L * 0.5 + nx * L * 0.18, P2[1] + dy * L * 0.5 + ny * L * 0.18 - L * 0.12, P2[0] + dx * L, P2[1] + dy * L + L * 0.3);
      c.quadraticCurveTo(P2[0] + dx * L * 0.5 - nx * L * 0.18, P2[1] + dy * L * 0.5 - ny * L * 0.18 - L * 0.12, P2[0], P2[1]);
      c.closePath();
      c.fillStyle = k(i % 2 ? '#2FBF5B' : '#22A84E');
      c.fill();
      c.stroke();
    });
    disc(g, P2[0] - u * 0.012, P2[1] + u * 0.014, u * 0.014, k('#8B5A2B'));
    disc(g, P2[0] + u * 0.014, P2[1] + u * 0.016, u * 0.014, k('#8B5A2B'));
  });
  return hy;
}

/* ========================================================================== */
/* 4. ROOFTOP                                                                  */
/* ========================================================================== */

function bld(g, i, o) {
  const r1 = rnd(i * 5 + o.seed);
  const r2 = rnd(i * 5 + o.seed + 1);
  return { x: i * o.sw, w: o.sw * (0.9 + 0.8 * r1), h: g.u * (o.hmin + (o.hmax - o.hmin) * r2) };
}

function skyline(g, x0, x1, o) {
  const { ctx: c, u, k } = g;
  c.lineWidth = g.lw * o.line;
  for (let i = Math.floor(x0 / o.sw) - 2; i <= Math.ceil(x1 / o.sw) + 1; i++) {
    const b = bld(g, i, o);
    const col = k(o.cols[Math.floor(rnd(i * 5 + o.seed + 2) * o.cols.length) % o.cols.length]);
    const top = o.baseY - b.h;
    box(g, b.x, top, b.w, b.h + u * 0.08, col, 0);
    const nc = Math.max(2, Math.floor(b.w / (u * 0.04)));
    const nr = Math.max(2, Math.floor(b.h / (u * 0.05)));
    const cw = b.w / nc;
    const ch = b.h / nr;
    for (let r = 1; r < nr; r++) {
      for (let cc = 0; cc < nc; cc++) {
        const lit = rnd(i * 977 + r * 31 + cc * 7 + o.seed) > 0.45;
        if (g.tod.night) c.fillStyle = lit ? '#FFE27A' : mix(col, '#000000', 0.3);
        else c.fillStyle = lit ? k(o.win) : mix(col, '#FFFFFF', 0.12);
        c.fillRect(b.x + cc * cw + cw * 0.25, top + r * ch + ch * 0.25, cw * 0.5, ch * 0.45);
      }
    }
    const r3 = rnd(i * 5 + o.seed + 3);
    if (r3 > 0.78) seg(g, b.x + b.w * 0.5, top, b.x + b.w * 0.5, top - u * 0.05);
    else if (r3 < 0.2) box(g, b.x + b.w * 0.2, top - u * 0.02, b.w * 0.3, u * 0.02, col, 0);
  }
}

function stageRooftop(g) {
  const { ctx: c, W, H, u, gy, cx, t, k } = g;
  const hy = gy - u * 0.2; // mép lan can (đường chân trời)
  g.hy = hy;
  base(g);
  c.fillStyle = skyGrad(g, 0, hy);
  c.fillRect(-W * 4, -H * 4, W * 9, hy + H * 4);

  layer(g, 0, (x0, x1) => {
    stars(g, x0, x1, -H * 0.3, hy * 0.9, u * 0.18);
    celestial(g, cx + W * 0.22 - g.camX * 0.05, hy * 0.3, u * 0.075);
    for (let i = 0; i < 5; i++) {
      const x = drift(g, i * W * 0.6, u * (0.012 + 0.006 * (i % 3)), 0.1, x0, x1, u * 0.4);
      cloud(g, x, hy * (0.2 + 0.13 * (i % 3)), u * (0.1 + 0.03 * (i % 2)), k('#FFFFFF'));
    }
  });

  const far = { sw: u * 0.1, hmin: 0.1, hmax: 0.28, cols: ['#C5D0F4', '#BCCAF0', '#CFD8F6'], win: '#E3E9FB', seed: 11, line: 0.8, baseY: hy + u * 0.06 };
  const mid = { sw: u * 0.16, hmin: 0.14, hmax: 0.46, cols: ['#98A9E6', '#A7B4EA', '#8C9EE0'], win: '#D0D9F7', seed: 29, line: 1, baseY: hy + u * 0.06 };
  layer(g, 0.2, (x0, x1) => skyline(g, x0, x1, far));
  layer(g, 0.4, (x0, x1) => {
    skyline(g, x0, x1, mid);
    // bồn nước
    const it = Math.round((cx + W * 0.33) / mid.sw);
    const b = bld(g, it, mid);
    const tx = b.x + b.w / 2;
    const ty = mid.baseY - b.h;
    const ts = u * 0.07;
    bar(g, tx - ts * 0.4, ty, tx - ts * 0.4, ty - ts * 0.6, ts * 0.08, k('#6B7280'));
    bar(g, tx + ts * 0.4, ty, tx + ts * 0.4, ty - ts * 0.6, ts * 0.08, k('#6B7280'));
    box(g, tx - ts * 0.55, ty - ts * 1.5, ts * 1.1, ts * 0.9, k('#B45309'), ts * 0.1);
    poly(g, [[tx - ts * 0.6, ty - ts * 1.5], [tx + ts * 0.6, ty - ts * 1.5], [tx, ty - ts * 1.9]], k('#92400E'));
    c.lineWidth = g.lw * 0.8;
    seg(g, tx - ts * 0.55, ty - ts * 1.2, tx + ts * 0.55, ty - ts * 1.2);
    seg(g, tx - ts * 0.55, ty - ts * 0.9, tx + ts * 0.55, ty - ts * 0.9);
    c.lineWidth = g.lw;
    // cột ăng-ten có đèn nhấp nháy
    const ia = Math.round((cx - W * 0.28) / mid.sw);
    const ba = bld(g, ia, mid);
    const ax = ba.x + ba.w / 2;
    const ay = mid.baseY - ba.h;
    bar(g, ax, ay, ax, ay - u * 0.14, u * 0.006, k('#6B7280'));
    c.save();
    c.globalAlpha = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 4));
    disc(g, ax, ay - u * 0.145, u * 0.011, '#FF4D4D');
    c.restore();
  });

  // sàn + gờ tường + lan can sắt
  band(g, hy + u * 0.05, H * 5, k('#AEB6C2'));
  layer(g, 0.9, (x0, x1) => {
    band(g, hy, hy + u * 0.05, k('#E5E7EB'));
    hline(g, hy);
    hline(g, hy + u * 0.05);
    const iron = k('#4B5563');
    const top = hy - u * 0.14;
    bar(g, x0 - W, top, x1 + W, top, u * 0.011, iron);
    bar(g, x0 - W, hy - u * 0.07, x1 + W, hy - u * 0.07, u * 0.008, iron);
    const p = u * 0.055;
    for (let i = Math.floor(x0 / p); i <= Math.ceil(x1 / p); i++) {
      const x = i * p;
      bar(g, x, hy, x, top, u * 0.008, iron);
      poly(g, [[x, top - u * 0.024], [x + u * 0.007, top - u * 0.008], [x, top], [x - u * 0.007, top - u * 0.008]], iron);
    }
  });

  // gạch sàn (hội tụ về điểm tụ)
  layer(g, 1, (x0, x1) => {
    c.save();
    c.globalAlpha = 0.3;
    c.lineWidth = g.lw * 0.7;
    const ya = hy + u * 0.05;
    const yb = Math.max(H * 1.3, gy + u);
    const vpY = hy - u * 0.6;
    const t0 = (ya - vpY) / (yb - vpY);
    const pb = u * 0.45;
    for (let j = Math.floor((x0 - cx) / pb) - 6; j <= Math.ceil((x1 - cx) / pb) + 6; j++) {
      const xb = cx + j * pb;
      seg(g, cx + (xb - cx) * t0, ya, xb, yb);
    }
    for (let i = 1; i <= 14; i++) {
      const y = ya + u * 0.012 * i * i;
      if (y > H * 1.5) break;
      seg(g, x0, y, x1, y);
    }
    c.restore();
  });

  // chòi cầu thang + máy lạnh
  layer(g, 1, () => {
    const hx = cx - Math.min(u * 0.62, W * 0.36);
    const hb = hy + u * 0.1;
    const hw = u * 0.3;
    const hh = u * 0.36;
    box(g, hx - hw / 2, hb - hh, hw, hh, k('#F3E3C3'), 0);
    box(g, hx - hw / 2 - u * 0.02, hb - hh - u * 0.025, hw + u * 0.04, u * 0.03, k('#9CA3AF'), u * 0.006);
    box(g, hx - hw * 0.2, hb - hh * 0.62, hw * 0.4, hh * 0.62, k('#3B82F6'), u * 0.006);
    disc(g, hx + hw * 0.13, hb - hh * 0.3, u * 0.009, '#FDE047');
    box(g, hx - hw * 0.13, hb - hh * 0.5, hw * 0.26, hh * 0.18, k('#BFDBFE'), u * 0.004);
    const ax = cx + Math.min(u * 0.55, W * 0.34);
    const ab = hy + u * 0.09;
    const aw = u * 0.22;
    const ah = u * 0.14;
    box(g, ax - aw / 2, ab - ah, aw, ah, k('#E5E7EB'), u * 0.01);
    const fr = ah * 0.34;
    disc(g, ax - aw * 0.18, ab - ah / 2, fr, k('#CBD5E1'));
    for (let b = 0; b < 3; b++) {
      const a = (b / 3) * TAU + t * 4;
      seg(g, ax - aw * 0.18, ab - ah / 2, ax - aw * 0.18 + Math.cos(a) * fr * 0.9, ab - ah / 2 + Math.sin(a) * fr * 0.9);
    }
    for (let l = 0; l < 4; l++) seg(g, ax + aw * 0.12, ab - ah * (0.22 + 0.17 * l), ax + aw * 0.42, ab - ah * (0.22 + 0.17 * l));
  });
  return hy;
}

/* ========================================================================== */
/* 5. SUBWAY                                                                   */
/* ========================================================================== */

function tunnelGlass(g, x, y, w, h, seed, sv) {
  const c = g.ctx;
  c.save();
  rrPath(c, x, y, w, h, sv * 0.02);
  c.clip();
  const gr = c.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, '#0F1B3A');
  gr.addColorStop(1, '#25366B');
  c.fillStyle = gr;
  c.fillRect(x, y, w, h);
  for (let s = 0; s < 5; s++) {
    const f = wrap(s * 0.21 + g.t * 0.9 + seed * 0.13, 1.3, -0.15);
    const sx = x + w * f;
    const sw = w * (0.03 + 0.02 * rnd(seed * 5 + s));
    c.globalAlpha = 0.25;
    poly(g, [[sx - sw, y + h], [sx + sw * 2, y + h], [sx + sw * 2 + h * 0.15, y], [sx - sw + h * 0.15, y]], '#FFE9A6', false);
    c.globalAlpha = 0.85;
    poly(g, [[sx, y + h], [sx + sw, y + h], [sx + sw + h * 0.15, y], [sx + h * 0.15, y]], '#FFF3C4', false);
  }
  c.restore();
  rrPath(c, x, y, w, h, sv * 0.02);
  c.stroke();
}

function stageSubway(g) {
  const { ctx: c, W, H, u, gy, cx, t, ki } = g;
  const hy = gy - u * 0.12;
  g.hy = hy;
  const sv = Math.min(u, hy / 0.85);
  base(g);
  band(g, -H * 4, hy, ki('#EEF0F4'));
  const ceilB = hy - 0.76 * sv;
  band(g, -H * 4, ceilB, ki('#D5D9E0'));
  hline(g, ceilB);
  band(g, hy, H * 5, ki('#8E96A3'));
  hline(g, hy);
  band(g, hy + u * 0.015, hy + u * 0.04, ki('#FACC15'));
  floorBoards(g, hy, 0.25, false);

  // đèn trần
  const hs = Math.min(sv * 0.035, ceilB * 0.35);
  if (ceilB > hs * 3) {
    layer(g, 1, (x0, x1) => {
      const p = sv * 0.55;
      for (let i = Math.floor(x0 / p); i <= Math.ceil(x1 / p); i++) {
        box(g, i * p, ceilB * 0.5 - hs / 2, sv * 0.4, hs, '#FFFFFF', hs * 0.3);
      }
    });
  }

  const dw = sv * 0.32;
  const ww = sv * 0.5;
  const gap = sv * 0.05;
  const pitch = dw + 2 * ww + 4 * gap;
  const wT = hy - 0.64 * sv;
  const wB = hy - 0.36 * sv;
  const railY = ceilB + sv * 0.035;

  layer(g, 1, (x0, x1) => {
    const i0 = Math.floor((x0 - cx) / pitch) - 1;
    const i1 = Math.ceil((x1 - cx) / pitch) + 1;
    for (let i = i0; i <= i1; i++) {
      const mx = cx + i * pitch;
      // cửa
      const dx = mx - dw / 2;
      const dTop = hy - 0.72 * sv;
      box(g, dx, dTop, dw, hy - dTop, ki('#B9BFC9'), 0);
      seg(g, mx, dTop, mx, hy);
      const gw = dw * 0.32;
      tunnelGlass(g, dx + dw * 0.1, dTop + sv * 0.1, gw, sv * 0.24, i * 2 + 1, sv);
      tunnelGlass(g, mx + dw * 0.08, dTop + sv * 0.1, gw, sv * 0.24, i * 2 + 2, sv);
      box(g, dx, hy - sv * 0.05, dw, sv * 0.05, ki('#FACC15'), 0);
      // hai cửa sổ + ghế
      [[-1, 0], [1, 1]].forEach(([sg, si]) => {
        const wx = sg < 0 ? mx - dw / 2 - gap - ww : mx + dw / 2 + gap;
        box(g, wx - gap * 0.3, wT - gap * 0.3, ww + gap * 0.6, wB - wT + gap * 0.6, ki('#9CA3AF'), sv * 0.02);
        tunnelGlass(g, wx, wT, ww, wB - wT, i * 4 + si + 3, sv);
        const bx = wx - gap * 0.5;
        const bw = ww + gap;
        const seat = ki('#2F7DE1');
        box(g, bx + bw * 0.04, hy - 0.1 * sv, bw * 0.92, 0.09 * sv, ki('#4B5563'), 0);
        box(g, bx - gap * 0.2, hy - 0.16 * sv, bw + gap * 0.4, 0.06 * sv, seat, sv * 0.012);
        box(g, bx, hy - 0.34 * sv, bw, 0.18 * sv, seat, sv * 0.02);
        c.lineWidth = g.lw * 0.8;
        for (let s = 1; s < 3; s++) seg(g, bx + (bw * s) / 3, hy - 0.34 * sv, bx + (bw * s) / 3, hy - 0.1 * sv);
        c.lineWidth = g.lw;
      });
    }
    // sơ đồ tuyến trên cửa sổ
    const my = ceilB + sv * 0.085;
    bar(g, x0 - W, my, x1 + W, my, sv * 0.012, '#22C55E');
    const sp = pitch / 2;
    for (let j = Math.floor(x0 / sp); j <= Math.ceil(x1 / sp); j++) disc(g, j * sp, my, sv * 0.016, '#FFFFFF');
    // tay vịn trần + tay nắm đung đưa
    bar(g, x0 - W, railY, x1 + W, railY, sv * 0.012, '#D1D5DB');
    const gp = sv * 0.3;
    for (let j = Math.floor(x0 / gp); j <= Math.ceil(x1 / gp); j++) {
      const x = j * gp;
      const a = Math.sin(t * 1.8 + j * 0.9) * 0.07;
      const L = sv * (0.15 + 0.03 * rnd(j * 3 + 1));
      const ex = x + Math.sin(a) * L;
      const ey = railY + Math.cos(a) * L;
      bar(g, x, railY, ex, ey, sv * 0.008, '#374151');
      const rr = sv * 0.04;
      const rcx = ex + Math.sin(a) * rr;
      const rcy = ey + Math.cos(a) * rr;
      c.beginPath();
      c.arc(rcx, rcy, rr, 0, TAU);
      c.lineWidth = sv * 0.014 + g.lw * 2;
      c.strokeStyle = INK;
      c.stroke();
      c.lineWidth = sv * 0.014;
      c.strokeStyle = '#F59E0B';
      c.stroke();
      c.lineWidth = g.lw;
      c.strokeStyle = INK;
    }
    // cột inox
    for (let i = i0; i <= i1; i++) {
      const mx = cx + i * pitch;
      bar(g, mx - dw / 2 - gap * 0.5, railY, mx - dw / 2 - gap * 0.5, hy + u * 0.02, sv * 0.014, '#D1D5DB');
      bar(g, mx + dw / 2 + gap * 0.5, railY, mx + dw / 2 + gap * 0.5, hy + u * 0.02, sv * 0.014, '#D1D5DB');
    }
  });
  return hy;
}

const STAGES = {
  classroom: stageClassroom,
  gym: stageGym,
  beach: stageBeach,
  rooftop: stageRooftop,
  subway: stageSubway,
};

/**
 * Vẽ bối cảnh. Trả về { groundY, horizonY } (toạ độ màn hình):
 *  - groundY: y đặt chân người que (không đổi theo camZoom)
 *  - horizonY: đường chân trời / đường tường–sàn
 */
export function drawStickmanStage(ctx, W, H, preset, opts) {
  const o = opts || {};
  const camX = fin(o.camX, 0);
  const z = clamp(fin(o.camZoom, 1), 0.35, 4);
  const t = fin(o.t, 0);
  let key = String(o.timeOfDay || 'day').toLowerCase();
  key = TOD_ALIAS[key] || key;
  const tod = TODS[key] || TODS.day;
  const g = makeG(ctx, W, H, tod, t, camX, z);
  const fn = STAGES[preset] || STAGES.classroom;
  ctx.save();
  ctx.translate(W / 2, g.gy);
  ctx.scale(z, z);
  ctx.translate(-W / 2, -g.gy);
  base(g);
  const hy = fn(g);
  ctx.restore();
  return { groundY: g.gy, horizonY: g.gy + (hy - g.gy) * z };
}

/* ========================================================================== */
/* ĐẠO CỤ CẦM TAY                                                              */
/* Quy ước: gốc (0,0) = điểm tay cầm. scale = 1 → chổi dài ~220 đơn vị,       */
/* tạ tay rộng ~130, ly cao ~50 (chỉnh scale cho khớp chiều dài tay của rig).  */
/* ========================================================================== */

function pBroom(g, o) {
  const c = g.ctx;
  const col = o.color || '#F2C14E';
  bar(g, 0, -95, 0, 60, 7, '#B7791F');
  disc(g, 0, -97, 5.5, '#B7791F');
  box(g, -11, 52, 22, 14, '#EF4444', 3);
  const bot = 128;
  c.beginPath();
  c.moveTo(-12, 66);
  c.lineTo(12, 66);
  c.lineTo(26, bot);
  for (let i = 1; i <= 7; i++) c.lineTo(26 - (i * 52) / 7, i % 2 ? bot - 9 : bot);
  c.lineTo(-26, bot);
  c.closePath();
  c.fillStyle = col;
  c.fill();
  c.stroke();
  c.save();
  c.globalAlpha = 0.5;
  c.lineWidth = g.lw * 0.7;
  for (const x of [-12, -4, 4, 12]) seg(g, x * 0.45, 70, x * 1.8, bot - 12);
  c.restore();
}

function pLaptop(g, o, t) {
  const c = g.ctx;
  box(g, -44, -66, 88, 58, '#374151', 4);
  box(g, -38, -60, 76, 46, '#0F172A', 2);
  const cols = ['#38BDF8', '#F472B6', '#FACC15', '#34D399', '#A78BFA'];
  const lens = [0.5, 0.8, 0.35, 0.65, 0.45];
  let lx = 0;
  let ly = 0;
  let ll = 0;
  for (let i = 0; i < 5; i++) {
    lx = -33 + (i % 3 === 1 ? 8 : 0);
    ly = -54 + i * 8;
    ll = lens[i] * 58;
    box(g, lx, ly, ll, 3.2, cols[i], 1.5, false);
  }
  if (Math.floor(t * 2) % 2 === 0) box(g, lx + ll + 2, ly, 3, 3.2, '#F8FAFC', 0, false);
  box(g, -52, -8, 104, 8, o.color || '#A8B0BC', 3);
  c.lineWidth = g.lw * 0.8;
  seg(g, -9, -4, 9, -4);
  c.lineWidth = g.lw;
}

function pMegaphone(g, o, t) {
  const c = g.ctx;
  const col = o.color || '#EF4444';
  const yt = (x) => -47 + ((x + 36) / 76) * -21;
  const yb = (x) => -29 + ((x + 36) / 76) * 21;
  box(g, -6, -24, 12, 40, '#374151', 3);
  box(g, -44, -48, 10, 20, '#374151', 3);
  poly(g, [[-36, -47], [40, -68], [40, -8], [-36, -29]], col);
  poly(g, [[22, yt(22)], [30, yt(30)], [30, yb(30)], [22, yb(22)]], '#FFFFFF');
  box(g, 38, -71, 9, 66, '#F3F4F6', 4);
  c.beginPath();
  c.ellipse(47, -38, 3.5, 28, 0, 0, TAU);
  c.fillStyle = '#7F1D1D';
  c.fill();
  box(g, 6, -6, 6, 10, '#9CA3AF', 2);
  if (o.waves !== false) {
    c.save();
    c.lineWidth = g.lw * 0.9;
    for (let i = 0; i < 3; i++) {
      const ph = wrap(t * 1.4 + i / 3, 1, 0);
      c.globalAlpha = (1 - ph) * 0.9;
      c.beginPath();
      c.arc(52, -38, 16 + ph * 34, -0.55, 0.55);
      c.stroke();
    }
    c.restore();
  }
}

function pUmbrella(g, o) {
  const c = g.ctx;
  const col = o.color || '#3B82F6';
  const hook = () => {
    c.beginPath();
    c.arc(-9, 44, 9, 0, Math.PI, false);
    c.lineWidth = 8 + g.lw * 2;
    c.strokeStyle = INK;
    c.stroke();
    c.lineWidth = 8;
    c.strokeStyle = '#374151';
    c.stroke();
    c.lineWidth = g.lw;
    c.strokeStyle = INK;
  };
  if (o.open === false) {
    bar(g, 0, -34, 0, 44, 5, '#6B7280');
    hook();
    poly(g, [[0, -158], [14, -110], [16, -60], [9, -32], [-9, -32], [-16, -60], [-14, -110]], col);
    c.save();
    c.lineWidth = g.lw * 0.8;
    for (const x of [-8, 0, 8]) seg(g, x * 0.2, -156, x, -36);
    c.restore();
    box(g, -15, -84, 30, 8, '#1F2937', 3);
    return;
  }
  const RX = 82;
  const RY = 58;
  const yBase = -92;
  const apexY = yBase - RY;
  const n = 5;
  bar(g, 0, apexY - 14, 0, 44, 5, '#6B7280');
  hook();
  const dome = () => {
    c.beginPath();
    c.ellipse(0, yBase, RX, RY, 0, Math.PI, TAU, false);
    for (let j = n; j >= 1; j--) {
      const xr = -RX + (2 * RX * j) / n;
      const xl = -RX + (2 * RX * (j - 1)) / n;
      c.quadraticCurveTo((xr + xl) / 2, yBase + 14, xl, yBase);
    }
    c.closePath();
  };
  dome();
  c.fillStyle = col;
  c.fill();
  c.save();
  dome();
  c.clip();
  const light = mix(col, '#FFFFFF', 0.55);
  for (let j = 1; j < n; j += 2) {
    const xa = -RX + (2 * RX * j) / n;
    const xb = -RX + (2 * RX * (j + 1)) / n;
    poly(g, [[0, apexY], [xa * 1.6, apexY + RY * 1.6], [xb * 1.6, apexY + RY * 1.6]], light, false);
  }
  c.restore();
  dome();
  c.stroke();
  c.save();
  c.lineWidth = g.lw * 0.8;
  for (let j = 1; j < n; j++) seg(g, 0, apexY, -RX + (2 * RX * j) / n, yBase);
  c.restore();
  disc(g, 0, apexY - 2, 4, '#374151');
}

function pCoffee(g, o, t) {
  const c = g.ctx;
  const accent = o.color || '#F97316';
  // quai ly
  c.beginPath();
  c.arc(22, 0, 13, -Math.PI / 2, Math.PI / 2, false);
  c.lineWidth = 9 + g.lw * 2;
  c.strokeStyle = INK;
  c.stroke();
  c.lineWidth = 9;
  c.strokeStyle = '#FFFFFF';
  c.stroke();
  c.lineWidth = g.lw;
  c.strokeStyle = INK;
  // thân ly
  box(g, -22, -25, 44, 50, '#FFFFFF', 7);
  box(g, -22, -6, 44, 12, accent, 0);
  // miệng ly + cà phê
  c.beginPath();
  c.ellipse(0, -25, 22, 6.5, 0, 0, TAU);
  c.fillStyle = '#FFFFFF';
  c.fill();
  c.stroke();
  c.beginPath();
  c.ellipse(0, -25, 18, 4.5, 0, 0, TAU);
  c.fillStyle = '#7B4A24';
  c.fill();
  // khói bốc lên
  c.save();
  c.strokeStyle = '#94A3B8';
  c.lineWidth = g.lw * 0.9;
  c.setLineDash([7, 6]);
  c.lineDashOffset = -t * 18;
  for (let i = 0; i < 3; i++) {
    c.globalAlpha = 0.55 + 0.35 * Math.sin(t * 2.2 + i * 1.3);
    c.beginPath();
    for (let s = 0; s <= 10; s++) {
      const x = (i - 1) * 10 + Math.sin(t * 3 + i * 2.1 + s * 0.7) * 3.2 * (s / 10 + 0.3);
      const y = -34 - s * 4;
      if (s === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
  }
  c.setLineDash([]);
  c.lineDashOffset = 0;
  c.restore();
}

function pDumbbell(g, o) {
  const big = o.color || '#EF4444';
  const small = mix(big, '#000000', 0.25);
  box(g, -34, -4, 68, 8, '#9CA3AF', 3);
  g.ctx.save();
  g.ctx.lineWidth = g.lw * 0.6;
  g.ctx.globalAlpha = 0.6;
  for (let x = -12; x <= 12; x += 6) seg(g, x, -4, x, 4);
  g.ctx.restore();
  for (const sg of [-1, 1]) {
    box(g, sg * 40 - 8, -32, 16, 64, big, 4);
    box(g, sg * 53 - 5, -22, 10, 44, small, 3);
    box(g, sg * 62 - 3, -7, 6, 14, '#9CA3AF', 2);
  }
}

const PROPS = {
  broom: pBroom,
  laptop: pLaptop,
  megaphone: pMegaphone,
  umbrella: pUmbrella,
  coffee: pCoffee,
  dumbbell: pDumbbell,
};

/**
 * Vẽ đạo cụ cầm tay. (x, y) là điểm tay cầm (nối vào rig.rightHand / rig.leftHand).
 * angle (rad) xoay quanh điểm cầm. Tư thế angle = 0:
 *   broom: cán dựng đứng, chổi hướng xuống | laptop: màn hình dựng đứng, đáy ở tay |
 *   megaphone: loa hướng sang phải | umbrella: ô dựng đứng | coffee: ly thẳng, quai bên phải |
 *   dumbbell: nằm ngang.
 * opts: { t, color, lineWidth (px, mặc định 4), flip, open (umbrella), waves (megaphone) }
 * Trả về true nếu `kind` hợp lệ.
 */
export function drawStickmanProp(ctx, kind, x, y, scale, angle, opts) {
  const fn = PROPS[kind];
  if (!fn) return false;
  const o = opts || {};
  const sc = fin(scale, 1) || 1;
  const abs = Math.max(1e-6, Math.abs(sc));
  const g = { ctx, lw: fin(o.lineWidth, 4) / abs };
  ctx.save();
  ctx.translate(fin(x, 0), fin(y, 0));
  ctx.rotate(fin(angle, 0));
  ctx.scale(o.flip ? -sc : sc, sc);
  ctx.lineWidth = g.lw;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  fn(g, o, fin(o.t, 0));
  ctx.restore();
  return true;
}
