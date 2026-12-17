// Product Launch Minimal kit (ElevenLabs-style SaaS launch films).
// Off-white canvas, one brand mesh gradient, product UI as hero, proof visuals synced to the voice.
// 100% deterministic by t/progress — never calls Math.random(). Theme-aware via MotionVisualKit theme(o).

const clamp = (v, a = 0, b = 1) => (!Number.isFinite(v) ? a : v < a ? a : v > b ? b : v);
const lerp = (a, b, p) => a + (b - a) * p;
const easeOut = p => 1 - Math.pow(1 - clamp(p), 3);
const easeInOut = p => { const q = clamp(p); return q < .5 ? 4 * q * q * q : 1 - Math.pow(-2 * q + 2, 3) / 2; };
const easeBack = p => { const q = clamp(p); if (q <= 0) return 0; if (q >= 1) return 1; const s = 1.4, u = q - 1; return 1 + (s + 1) * u * u * u + s * u * u; };
const fract = x => x - Math.floor(x);
const hash1 = n => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

function parseHex(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[\da-f]{3}$/i.test(clean)) return [0, 1, 2].map(i => parseInt(clean[i] + clean[i], 16));
  if (/^[\da-f]{6,8}$/i.test(clean)) return [0, 2, 4].map(i => parseInt(clean.slice(i, i + 2), 16));
  return null;
}
const rgba = (color, a = 1, fb = [20, 20, 22]) => { const c = parseHex(color) || fb; return `rgba(${c[0]},${c[1]},${c[2]},${clamp(a).toFixed(3)})`; };
const mix = (a, b, p) => { const x = parseHex(a) || [0, 0, 0], y = parseHex(b) || [255, 255, 255]; const m = x.map((v, i) => Math.round(lerp(v, y[i], clamp(p)))); return `#${m.map(v => v.toString(16).padStart(2, '0')).join('')}`; };
const luma = c => { const x = parseHex(c); return x ? (.2126 * x[0] + .7152 * x[1] + .0722 * x[2]) / 255 : .5; };

export const LAUNCH_DEFAULTS = { paper: '#f3f4f1', ink: '#0f1012', accent: '#3fb8a6', accent2: '#e0794f', accent3: '#6d8fd6' };

export function createLaunchKit(V, theme) {
  const R = V.R;
  const box = o => {
    const b = { x: o.x ?? 0, y: o.y ?? 0, w: o.w ?? R.W, h: o.h ?? R.H };
    if (!Object.values(b).every(Number.isFinite) || b.w <= 0 || b.h <= 0) throw new Error('Launch kit needs finite positive bounds');
    return b;
  };
  const S = () => Math.min(R.W, R.H);
  const pal = o => {
    const t = theme(o);
    const p = V.projectData?.palette ?? R.__P?.palette ?? {};
    const paper = o?.paper ?? p.paper ?? LAUNCH_DEFAULTS.paper;
    const ink = o?.ink ?? p.ink ?? (luma(paper) > .5 ? LAUNCH_DEFAULTS.ink : '#f5f6f4');
    const colors = Array.isArray(o?.colors) && o.colors.length >= 2
      ? o.colors
      : [p.accent1 ?? t.accent ?? LAUNCH_DEFAULTS.accent, p.accent2 ?? t.accent2 ?? LAUNCH_DEFAULTS.accent2, p.accent3 ?? LAUNCH_DEFAULTS.accent3];
    return { paper, ink, muted: mix(ink, paper, .62), hair: mix(ink, paper, .84), soft: mix(ink, paper, .93), colors };
  };
  const used = () => { V.used('canvas2d'); V.used('kit:launch'); };
  const font = (size, weight = 500) => { R.ctx.font = R.fnt(Math.max(1, size), weight); };
  const measure = (s, size, weight = 500) => { const c = R.ctx; c.save(); font(size, weight); const w = c.measureText(R.nfc(String(s ?? ''))).width; c.restore(); return w; };
  const say = (s, x, y, size, color, alpha = 1, weight = 500, align = 'left') => R.txt(String(s ?? ''), x, y, size, color, alpha, weight, align);
  const rr = (x, y, w, h, r) => R.rr(x, y, Math.max(0, w), Math.max(0, h), r);
  const softShadow = (c, a = .1, blur = .035, dy = .012) => { c.shadowColor = `rgba(15,16,18,${a})`; c.shadowBlur = S() * blur; c.shadowOffsetY = S() * dy; };

  function fillMesh(c, b, colors, t, base) {
    c.fillStyle = base; c.fillRect(b.x, b.y, b.w, b.h);
    const n = Math.min(4, Math.max(2, colors.length + 1));
    for (let i = 0; i < n; i++) {
      const col = colors[i % colors.length];
      const ph = i * 2.1;
      const cx = b.x + b.w * (.5 + .34 * Math.sin(t * .35 + ph) * (i % 2 ? 1 : -1));
      const cy = b.y + b.h * (.5 + .3 * Math.cos(t * .28 + ph * 1.3));
      const rad = Math.max(b.w, b.h) * (.62 + .12 * Math.sin(t * .2 + i));
      const g = c.createRadialGradient(cx, cy, 0, cx, cy, rad);
      g.addColorStop(0, rgba(col, .95)); g.addColorStop(.55, rgba(col, .38)); g.addColorStop(1, rgba(col, 0));
      c.fillStyle = g; c.fillRect(b.x, b.y, b.w, b.h);
    }
    const hl = c.createRadialGradient(b.x + b.w * .35, b.y + b.h * .3, 0, b.x + b.w * .35, b.y + b.h * .3, Math.max(b.w, b.h) * .55);
    hl.addColorStop(0, 'rgba(255,255,255,.35)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = hl; c.fillRect(b.x, b.y, b.w, b.h);
  }

  function launchBackdrop(o = {}) {
    const c = R.ctx, P = pal(o), dark = o.tone === 'dark';
    const base = dark ? (o.paper ?? '#0c0d10') : P.paper;
    R.bg(base);
    const v = clamp(o.vignette ?? (dark ? .55 : .12));
    if (v > 0) {
      const g = c.createRadialGradient(R.W / 2, R.H / 2, S() * .2, R.W / 2, R.H / 2, Math.hypot(R.W, R.H) * .62);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${(v * (dark ? .8 : .18)).toFixed(3)})`);
      c.save(); c.fillStyle = g; c.fillRect(0, 0, R.W, R.H); c.restore();
    }
    if (o.glow) {
      const col = P.colors[0], g = c.createRadialGradient(R.W / 2, R.H / 2, 0, R.W / 2, R.H / 2, S() * .7);
      g.addColorStop(0, rgba(col, (dark ? .22 : .16) * clamp(o.glow === true ? 1 : o.glow))); g.addColorStop(1, rgba(col, 0));
      c.save(); c.fillStyle = g; c.fillRect(0, 0, R.W, R.H); c.restore();
    }
    used();
  }

  function launchMesh(o = {}) {
    const b = box(o), c = R.ctx, P = pal(o), p = clamp(o.progress ?? 1), t = o.t ?? 0;
    if (p <= 0) return { rect: b };
    c.save();
    c.globalAlpha *= p;
    const s = lerp(.94, 1, easeOut(p));
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const bb = { x: cx - b.w * s / 2, y: cy - b.h * s / 2, w: b.w * s, h: b.h * s };
    if (o.shadow !== false) softShadow(c, .12);
    c.beginPath();
    if (o.shape === 'circle') c.arc(cx, cy, Math.min(bb.w, bb.h) / 2, 0, Math.PI * 2);
    else c.roundRect(bb.x, bb.y, bb.w, bb.h, Math.min(o.radius ?? S() * .03, bb.w / 2, bb.h / 2));
    c.fillStyle = P.colors[0]; c.fill();
    c.shadowColor = 'transparent';
    c.clip();
    fillMesh(c, bb, P.colors, t, mix(P.colors[0], P.paper, .2));
    c.restore(); used();
    return { rect: bb };
  }

  function voiceOrb(o = {}) {
    const c = R.ctx, P = pal(o), p = clamp(o.progress ?? 1), t = o.t ?? 0;
    const cx = o.cx ?? R.W / 2, cy = o.cy ?? R.H / 2, r0 = o.r ?? S() * .2;
    if (![cx, cy, r0].every(Number.isFinite) || r0 <= 0) throw new Error('voiceOrb needs finite cx/cy/r');
    const voice = Number.isFinite(o.level) ? clamp(o.level) : (typeof R.energy === 'function' ? clamp(R.energy(R.now ?? 0)) : 0);
    const breath = .5 + .5 * Math.sin(t * 1.6);
    const r = r0 * easeBack(p) * (1 + .1 * voice + .018 * breath);
    if (r <= 0) return { cx, cy, r: 0, level: voice };
    c.save();
    if (o.rings !== false) {
      for (let i = 1; i <= 2; i++) {
        c.beginPath(); c.arc(cx, cy, r * (1 + i * .22 + .06 * voice), 0, Math.PI * 2);
        c.strokeStyle = rgba(P.ink, (.08 / i) * p); c.lineWidth = Math.max(1, S() * .0015); c.stroke();
      }
    }
    softShadow(c, .16, .06, .02);
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fillStyle = P.colors[0]; c.fill();
    c.shadowColor = 'transparent';
    c.clip();
    fillMesh(c, { x: cx - r, y: cy - r, w: r * 2, h: r * 2 }, P.colors, t * (.5 + voice * 1.4), mix(P.colors[1] ?? P.colors[0], '#ffffff', .25));
    const rim = c.createRadialGradient(cx, cy, r * .72, cx, cy, r);
    rim.addColorStop(0, 'rgba(255,255,255,0)'); rim.addColorStop(1, 'rgba(255,255,255,.28)');
    c.fillStyle = rim; c.fillRect(cx - r, cy - r, r * 2, r * 2);
    c.restore(); used();
    return { cx, cy, r, level: voice };
  }

  function transcriptReveal(o = {}) {
    const P = pal(o), text = String(o.text ?? '');
    const x = o.x ?? R.W * .12, y = o.y ?? R.H * .4, w = o.w ?? R.W * .76;
    const size = o.size ?? S() * .042, weight = o.weight ?? 500, lh = size * (o.lineHeight ?? 1.32);
    const words = text.split(/\s+/).filter(Boolean);
    let shown = words.length;
    if (Number.isInteger(o.line) && typeof R.ns === 'function' && typeof R.st === 'function' && Number.isFinite(o.t) && R.clock?.vo?.[o.line]) {
      const n = Math.max(1, R.ns(o.line));
      let k = 0;
      for (let i = 0; i < n; i++) if (R.st(o.line, i) <= o.t + 1e-3) k = i + 1;
      shown = Math.round(words.length * k / n);
    } else if (o.progress != null) {
      shown = Math.floor(words.length * clamp(o.progress) + 1e-6);
    }
    const rows = []; let row = [], rowW = 0;
    const space = measure(' ', size, weight);
    words.forEach((wd, i) => {
      const ww = measure(wd, size, weight);
      if (row.length && rowW + space + ww > w) { rows.push(row); row = []; rowW = 0; }
      row.push({ wd, ww, i }); rowW += (row.length > 1 ? space : 0) + ww;
    });
    if (row.length) rows.push(row);
    const align = o.align ?? 'left', upcoming = clamp(o.upcomingAlpha ?? .26), fade = clamp(o.alpha ?? 1);
    rows.forEach((r, ri) => {
      const total = r.reduce((s, it, k) => s + it.ww + (k ? space : 0), 0);
      let cx = align === 'center' ? x + (w - total) / 2 : align === 'right' ? x + w - total : x;
      for (const it of r) {
        const on = it.i < shown;
        say(it.wd, cx, y + ri * lh, size, on ? (o.color ?? P.ink) : P.ink, fade * (on ? 1 : upcoming), weight, 'left');
        cx += it.ww + space;
      }
    });
    const rect = { x, y: y - lh / 2, w, h: rows.length * lh };
    if (o.latency) {
      const ly = y + rows.length * lh + size * .55, ls = size * .62;
      say(o.latency, x, ly, ls, o.latencyColor ?? '#2f9e5b', fade * clamp(shown / Math.max(1, words.length) * 3), 600, 'left');
      if (o.latencyLabel) say(o.latencyLabel, x + w, ly, ls * .78, P.muted, fade, 500, 'right');
      rect.h += size * 1.2;
    }
    used();
    return { shown, total: words.length, rect };
  }

  function chatThread(o = {}) {
    const b = box({ x: o.x ?? R.W * .2, y: o.y ?? R.H * .2, w: o.w ?? R.W * .6, h: o.h ?? R.H * .6 });
    const P = pal(o), c = R.ctx, msgs = Array.isArray(o.messages) ? o.messages.slice(0, 8) : [];
    const size = o.size ?? S() * .026, pad = size * .9, gap = size * .7, p = clamp(o.progress ?? 1);
    let yy = b.y;
    if (o.label) { say(o.label, b.x + b.w / 2, yy + size * .6, size * .78, P.muted, p > 0 ? 1 : 0, 600, 'center'); yy += size * 2.1; }
    const n = msgs.length || 1, rects = [];
    msgs.forEach((m, i) => {
      const local = clamp((p - i / n) * n * 1.15);
      if (local <= 0) return;
      const lines = R.wrap(m.text, b.w * .74 - pad * 2, size, 500).slice(0, 4);
      const tw = Math.max(...lines.map(l => measure(l, size, 500)));
      const bw = tw + pad * 2, bh = lines.length * size * 1.32 + pad * 1.2;
      const right = m.side === 'right';
      const bx = right ? b.x + b.w - bw : b.x;
      const e = easeBack(local), dy = (1 - easeOut(local)) * size * 1.2;
      c.save(); c.globalAlpha *= clamp(local * 1.6);
      const ax = bx + (right ? bw : 0);
      c.translate(ax, yy + dy); c.scale(lerp(.92, 1, e), lerp(.92, 1, e)); c.translate(-ax, -(yy + dy));
      if (!right) softShadow(c, .07, .02, .006);
      rr(bx, yy + dy, bw, bh, Math.min(size * .9, bh / 2));
      c.fillStyle = right ? (m.color ?? P.soft) : '#ffffff'; c.fill();
      c.shadowColor = 'transparent';
      lines.forEach((ln, k) => say(ln, bx + pad, yy + dy + pad * .6 + size * .66 + k * size * 1.32, size, P.ink, 1, 500, 'left'));
      c.restore();
      rects.push({ x: bx, y: yy, w: bw, h: bh });
      yy += bh + gap;
    });
    used(); V.used('kit:ui');
    return { rects, bottom: yy };
  }

  function benchmarkBars(o = {}) {
    const b = box({ x: o.x ?? R.W * .2, y: o.y ?? R.H * .22, w: o.w ?? R.W * .6, h: o.h ?? R.H * .56 });
    const rawData = Array.isArray(o.data) ? o.data.slice(0, 6) : [];
    const data = rawData.map(d => ({ ...d, label: String(d?.label ?? d?.name ?? ''), value: Number(d?.value ?? d?.val ?? d?.score) }));
    if (!data.length || data.some(d => !Number.isFinite(d.value))) throw new Error('benchmarkBars needs 1..6 finite values');
    const P = pal(o), c = R.ctx, p = clamp(o.progress ?? 1), size = o.size ?? S() * .022;
    const hi = Math.max(...data.map(d => d.value), 1e-6), top = b.y + size * (o.title ? 2.6 : 1.4), bottom = b.y + b.h - size * (o.caption ? 3.3 : 2.4);
    if (o.title) say(o.title, b.x, b.y + size * .8, size * 1.05, P.ink, 1, 600, 'left');
    for (let i = 0; i <= 3; i++) {
      const yy = lerp(bottom, top, i / 3);
      c.save(); c.strokeStyle = P.soft; c.lineWidth = 1; c.beginPath(); c.moveTo(b.x, yy); c.lineTo(b.x + b.w, yy); c.stroke(); c.restore();
    }
    const slot = b.w / data.length, bw = Math.min(slot * .34, size * 2.6);
    const bars = data.map((d, i) => {
      const local = easeOut(clamp(p * 1.25 - i * .08));
      const h = (bottom - top) * (d.value / hi) * local;
      const x = b.x + slot * (i + .5) - bw / 2;
      const isHi = Boolean(d.highlight) || (o.highlight === i);
      rr(x, bottom - h, bw, h, Math.min(bw * .18, size * .3));
      c.fillStyle = isHi ? (o.color ?? P.ink) : P.hair; c.fill();
      say(d.label, x + bw / 2, bottom + size * 1.1, size * .78, isHi ? P.ink : P.muted, 1, isHi ? 600 : 500, 'center');
      if (isHi || o.showValues) say(`${d.value}${o.unit ?? ''}`, x + bw / 2, bottom - h - size * .9, size * .9, isHi ? P.ink : P.muted, local, 600, 'center');
      return { x, y: bottom - h, w: bw, h, highlight: isHi };
    });
    if (o.caption) say(o.caption, b.x + b.w, b.y + b.h - size * .3, size * .7, P.muted, 1, 500, 'right');
    used(); V.used('kit:chart');
    return { bars, rect: b };
  }

  function metricCounter(o = {}) {
    const P = pal(o), p = easeOut(clamp(o.progress ?? 1));
    const from = Number(o.from ?? 0), to = Number(o.to ?? 0);
    if (![from, to].every(Number.isFinite)) throw new Error('metricCounter needs finite from/to');
    const dec = Math.max(0, Math.min(3, o.decimals ?? 0));
    const v = lerp(from, to, p);
    const str = `${o.prefix ?? ''}${v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}${o.suffix ?? ''}`;
    const x = o.x ?? R.W / 2, y = o.y ?? R.H / 2, align = o.align ?? 'center';
    const size = o.size ?? S() * .12;
    const fitted = o.maxW ? Math.min(size, R.fit(str, size, o.maxW, o.weight ?? 600)) : size;
    say(str, x, y, fitted, o.color ?? P.ink, clamp((o.progress ?? 1) * 4), o.weight ?? 600, align);
    if (o.label) say(o.label, x, y + fitted * .78, fitted * .2, P.muted, clamp((o.progress ?? 1) * 3), 500, align);
    used(); V.used('kit:chart');
    return { value: v, text: str, size: fitted };
  }

  function wordTriad(o = {}) {
    const rawWords = Array.isArray(o.words) ? o.words : typeof o.words === 'string' ? o.words.split(/\s*[·|,•/]\s*|\s+/).filter(Boolean) : [];
    const words = rawWords.slice(0, 4).map(String);
    if (!words.length) throw new Error('wordTriad needs words');
    const P = pal(o), c = R.ctx, p = clamp(o.progress ?? 1);
    const cx = o.cx ?? R.W / 2, cy = o.cy ?? R.H / 2, big = o.size ?? S() * .07, small = big * .42;
    const n = words.length, seg = 1 / n;
    const cur = Math.min(n - 1, Math.floor(p / seg));
    const out = [];
    words.forEach((wd, i) => {
      if (i > cur) return;
      const local = clamp((p - i * seg) / seg);
      const settled = i < cur ? 1 : clamp((local - .55) / .45);
      const size = lerp(big, small, easeInOut(settled));
      const tx = lerp(cx, cx + (i - cur) * big * 1.25 + (i % 2 ? big * .6 : -big * .6), easeInOut(settled));
      const ty = lerp(cy, cy - big * 1.15 + (i - cur) * small * 2.1, easeInOut(settled));
      const pw = measure(wd, size, 600) + size * 1.4, ph = size * 1.85;
      const a = clamp(local * 3);
      c.save(); c.globalAlpha *= a;
      softShadow(c, .07, .02, .006);
      rr(tx - pw / 2, ty - ph / 2, pw, ph, ph / 2); c.fillStyle = o.pill ?? '#ffffff'; c.fill();
      c.restore();
      const reveal = i < cur ? wd : wd.slice(0, Math.max(1, Math.ceil(wd.length * clamp(local * 2.2))));
      say(reveal, tx, ty, size, P.ink, a, 600, 'center');
      out.push({ word: wd, x: tx, y: ty, size });
    });
    used();
    return { items: out, current: cur };
  }

  function wireGlobe(o = {}) {
    const P = pal(o), c = R.ctx, p = clamp(o.progress ?? 1), t = o.t ?? 0;
    const cx = o.cx ?? R.W / 2, cy = o.cy ?? R.H * .58, r = o.r ?? S() * .3;
    const spin = (o.spin ?? .25) * t, tilt = o.tilt ?? .32;
    const proj = (lat, lon) => {
      const x3 = Math.cos(lat) * Math.sin(lon), y3 = Math.sin(lat), z3 = Math.cos(lat) * Math.cos(lon);
      return [cx + x3 * r, cy - (y3 * Math.cos(tilt) - z3 * Math.sin(tilt)) * r];
    };
    c.save(); c.globalAlpha *= easeOut(p);
    c.strokeStyle = rgba(P.ink, .38); c.lineWidth = Math.max(1, S() * .0012);
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = rgba(P.ink, .16);
    for (let m = 0; m < 12; m++) {
      const lon = m / 12 * Math.PI + spin; c.beginPath();
      for (let k = 0; k <= 48; k++) { const [px, py] = proj(-Math.PI / 2 + k / 48 * Math.PI, lon); k ? c.lineTo(px, py) : c.moveTo(px, py); }
      c.stroke();
    }
    for (let l = 1; l < 6; l++) {
      const lat = -Math.PI / 2 + l / 6 * Math.PI; c.beginPath();
      for (let k = 0; k <= 64; k++) { const [px, py] = proj(lat, k / 64 * Math.PI * 2); k ? c.lineTo(px, py) : c.moveTo(px, py); }
      c.stroke();
    }
    c.restore();
    const labels = (Array.isArray(o.labels) ? o.labels : []).slice(0, 12);
    const size = o.size ?? S() * .018;
    labels.forEach((lb, i) => {
      const local = clamp(p * 1.3 - i * .06);
      if (local <= 0) return;
      const ang = Math.PI * (1.08 + .84 * (labels.length === 1 ? .5 : i / (labels.length - 1)));
      const ax = cx + Math.cos(ang) * r, ay = cy + Math.sin(ang) * r;
      const lift = r * (.12 + .1 * hash1(i + 3));
      c.save(); c.globalAlpha *= easeOut(local);
      c.strokeStyle = rgba(P.ink, .3); c.lineWidth = 1; c.beginPath(); c.moveTo(ax, ay); c.lineTo(ax, ay - lift); c.stroke();
      c.restore();
      say(lb, ax + size * .3, ay - lift - size * .7, size, P.muted, easeOut(local), 500, ax < cx ? 'right' : 'left');
    });
    used();
    return { cx, cy, r };
  }

  function brandLockup(o = {}) {
    const P = pal(o), c = R.ctx, p = clamp(o.progress ?? 1);
    const cx = o.cx ?? R.W / 2, cy = o.cy ?? R.H / 2, size = o.size ?? S() * .07;
    const name = String(o.name ?? ''), partner = o.partner ? String(o.partner) : '';
    const sep = partner ? '  ×  ' : '';
    const sz = Math.min(size, R.fit(name + sep + partner, size, o.maxW ?? R.W * .84, 700));
    const wName = measure(name, sz, 700), wSep = sep ? measure(sep, sz, 400) : 0, wPar = partner ? measure(partner, sz, 700) : 0;
    const total = wName + wSep + wPar, x0 = cx - total / 2, e = easeOut(p);
    c.save();
    c.beginPath(); c.rect(x0 - sz * .2, cy - sz, (total + sz * .4) * e, sz * 2); c.clip();
    say(name, x0, cy, sz, o.color ?? P.ink, 1, 700, 'left');
    if (partner) { say(sep, x0 + wName, cy, sz, P.muted, 1, 400, 'left'); say(partner, x0 + wName + wSep, cy, sz, o.partnerColor ?? P.ink, 1, 700, 'left'); }
    c.restore();
    if (o.sub) say(o.sub, cx, cy + sz * .9, sz * .3, P.ink, clamp((p - .55) / .45), 500, 'center');
    used();
    return { rect: { x: x0, y: cy - sz / 2, w: total, h: sz } };
  }

  function cardCarousel(o = {}) {
    const P = pal(o), c = R.ctx;
    const rawCards = Array.isArray(o.cards) ? o.cards : Array.isArray(o.items) ? o.items : [];
    const cards = rawCards.slice(0, 8);
    if (!cards.length) throw new Error('cardCarousel needs cards');
    const t = o.t ?? 0, p = clamp(o.progress ?? 1);
    const cw = o.cardW ?? S() * .36, ch = o.cardH ?? cw * 1.32, cy = o.cy ?? R.H / 2;
    const focus = Number.isFinite(o.focus) ? o.focus : (cards.length - 1) * p;
    const spacing = cw * 1.08;
    const order = cards.map((cd, i) => ({ cd, i, d: i - focus })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    const out = [];
    for (const { cd, i, d } of order) {
      const ad = Math.abs(d);
      if (ad > 3) continue;
      const s = lerp(1, .82, clamp(ad));
      const x = R.W / 2 + d * spacing - cw * s / 2, y = cy - ch * s / 2;
      c.save(); c.globalAlpha *= clamp(1.25 - ad * .35);
      const colors = cd.colors ?? [P.colors[i % P.colors.length], P.colors[(i + 1) % P.colors.length], P.colors[(i + 2) % P.colors.length]];
      launchMesh({ x, y, w: cw * s, h: ch * s, colors, t: t + i * 1.7, radius: S() * .018, progress: 1 });
      const pad = cw * s * .08, ts = cw * s * .055;
      if (cd.title) {
        c.beginPath(); c.roundRect(x + pad, y + pad, ts * 1.1, ts * 1.1, ts * .25); c.fillStyle = 'rgba(255,255,255,.28)'; c.fill();
        say(cd.title, x + pad + ts * 1.4, y + pad + ts * .6, ts, '#ffffff', 1, 600, 'left');
      }
      if (cd.body) {
        R.wrap(cd.body, cw * s - pad * 2, ts * .95, 500).slice(0, 4)
          .forEach((ln, k) => say(ln, x + pad, y + pad + ts * 3.2 + k * ts * 1.35, ts * .95, '#ffffff', ad < .5 ? 1 : .75, 500, 'left'));
      }
      c.restore();
      out.push({ index: i, x, y, w: cw * s, h: ch * s });
    }
    used(); V.used('kit:ui');
    return { cards: out, focus };
  }

  function particleField(o = {}) {
    const P = pal(o), c = R.ctx, p = clamp(o.progress ?? 1), t = o.t ?? 0;
    if (o.background !== false) R.bg(o.paper ?? '#05070a');
    const cols = o.cols ?? 18, rows = Math.round(cols * R.H / R.W) + 1;
    const glow = c.createRadialGradient(R.W / 2, R.H / 2, 0, R.W / 2, R.H / 2, S() * .7);
    glow.addColorStop(0, rgba(P.colors[2] ?? P.colors[0], .28 * p)); glow.addColorStop(1, rgba(P.colors[0], 0));
    c.save(); c.fillStyle = glow; c.fillRect(0, 0, R.W, R.H);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const k = i * 97 + j * 13, h = hash1(k);
      const on = clamp((p * 1.4 - h) * 4);
      if (on <= 0) continue;
      const x = (i + .5) * R.W / cols + Math.sin(t * .4 + k) * S() * .004, y = (j + .5) * R.H / rows;
      const tw = .55 + .45 * Math.sin(t * 2 + k);
      c.beginPath(); c.arc(x, y, S() * .0035 * (.7 + h), 0, Math.PI * 2);
      c.fillStyle = h > .78 ? rgba(P.colors[0], on * tw) : rgba('#e9f1ef', on * tw * .8); c.fill();
    }
    c.restore(); used();
  }

  function codeType(o = {}) {
    const b = box({ x: o.x ?? R.W * .1, y: o.y ?? R.H * .3, w: o.w ?? R.W * .8, h: o.h ?? R.H * .4 });
    const P = pal(o), dark = o.tone !== 'light', p = clamp(o.progress ?? 1), t = o.t ?? 0;
    const rawLines = Array.isArray(o.lines) ? o.lines : typeof o.lines === 'string' ? o.lines.split(/\r?\n/) : typeof o.code === 'string' ? o.code.split(/\r?\n/) : [];
    const lines = rawLines.slice(0, 12).map(String);
    const size = o.size ?? S() * .026, lh = size * 1.5;
    const total = lines.reduce((s, l) => s + l.length, 0) || 1;
    let budget = Math.floor(total * p);
    const ink = dark ? '#e8ebe9' : P.ink, dim = dark ? 'rgba(232,235,233,.42)' : P.muted;
    if (o.card !== false && !dark) { const c = R.ctx; c.save(); softShadow(c, .06); rr(b.x, b.y, b.w, b.h, S() * .012); c.fillStyle = '#ffffff'; c.fill(); c.restore(); }
    let lastX = b.x + size * .8, lastY = b.y + size * 1.4;
    lines.forEach((ln, i) => {
      if (budget <= 0) return;
      const part = ln.slice(0, budget); budget -= ln.length;
      const yy = b.y + size * 1.4 + i * lh;
      if (o.numbers) say(String(i + 1), b.x + size * .9, yy, size * .8, dim, 1, 500, 'right');
      const xx = b.x + size * (o.numbers ? 1.6 : .8);
      say(part, xx, yy, size, ink, 1, 500, 'left');
      lastX = xx + measure(part, size, 500); lastY = yy;
    });
    if ((p < 1 || o.cursor) && Math.floor(t * 2.2) % 2 === 0) {
      const c = R.ctx; c.save(); c.fillStyle = ink; c.fillRect(lastX + size * .12, lastY - size * .6, size * .08, size * 1.2); c.restore();
    }
    used(); V.used('kit:ui');
    return { rect: b };
  }

  function morphRect(a, b, p) {
    const e = easeInOut(p);
    return { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), w: lerp(a.w, b.w, e), h: lerp(a.h, b.h, e) };
  }

  return { launchBackdrop, launchMesh, voiceOrb, transcriptReveal, chatThread, benchmarkBars, metricCounter,
    wordTriad, wireGlobe, brandLockup, cardCarousel, particleField, codeType, morphRect };
}
