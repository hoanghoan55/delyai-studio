export function create2DKit(V, theme) {
  const R = V.R, clamp = n => Math.max(0, Math.min(1, n));
  const bounds = o => {
    const b = { x: o.x ?? 0, y: o.y ?? 0, w: o.w ?? R.W, h: o.h ?? R.H };
    if (!Object.values(b).every(Number.isFinite) || b.w <= 0 || b.h <= 0) throw new Error('Visual kit needs finite positive bounds');
    return b;
  };
  function draw(o, fn) {
    const b = bounds(o), c = R.ctx, p = clamp(o.progress ?? 1);
    if (!Number.isFinite(p)) throw new Error('Visual kit progress must be finite');
    c.save(); c.beginPath(); c.rect(b.x, b.y, b.w, b.h); c.clip(); c.globalAlpha *= p;
    try { fn(b, theme(o), p); } finally { c.restore(); } V.used('canvas2d');
  }
  function rect(x, y, w, h, color, radius = 8, stroke) {
    const c = R.ctx; c.beginPath(); c.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.max(0, Math.min(radius, w / 2, h / 2)));
    c.fillStyle = color; c.fill(); if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }   // hair = tokens().stroke.hair
  }
  function text(s, x, y, size, maxW, color, weight = 500, align = 'left', track = 0) {
    if (maxW <= 0) return; s = String(s ?? '');
    /* track khác 0 thì đi qua R.type (có letterSpacing) — nhãn IN HOA cần tracking dương theo thang chữ. */
    if (track) return R.type(s, x, y, { size: R.fit(s, size, maxW, weight), weight, color, alpha: R.ctx.globalAlpha, align, track });
    R.txt(s, x, y, R.fit(s, size, maxW, weight), color, R.ctx.globalAlpha, weight, align);
  }
  /* TOKEN thiết kế: trước đây bán kính/độ dày/weight là số cứng rải rác trong từng component (3, 8, 12,
     lineWidth=1, 500/600/700), nên cùng một bộ khối mà mỗi hình trông một kiểu. Gom về một chỗ để
     kit đọc như một hệ thống; giá trị giữ NGUYÊN bản cũ để project đang chạy không đổi hình. */
  function tokens(b) {
    const s = Math.min(b.w, b.h);
    return { radius: { sm: 3, md: 8, lg: 12 }, stroke: { hair: 1, base: 2, bold: 3 },
      type: { display: s * .1, heading: s * .055, body: s * .038, label: s * .03 } };
  }
  function dataOf(o) {
    if (!Array.isArray(o.data) || !o.data.length || o.data.length > 64 || o.data.some(d => !Number.isFinite(d?.value))) throw new Error('Chart data needs 1..64 finite numeric values');
    return o.data;
  }
  function chart(b, c, data, o) {
    const size = Math.min(b.w / 18, b.h / 13, o.fontSize ?? 20), left = b.x + size * 3.1, right = b.x + b.w - size * 1.8;
    const top = b.y + size * 3, bottom = b.y + b.h - size * 2.7;
    const low = Math.min(0, ...data.map(d => d.value)), high = Math.max(0, ...data.map(d => d.value));
    const range = high - low || 1, Y = value => bottom - (value - low) / range * (bottom - top), ctx = R.ctx;
    for (let i = 0; i < 5; i++) {
      const value = low + range * i / 4, y = Y(value); ctx.strokeStyle = c.border; ctx.lineWidth = 1;   // hair
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
      text(Number(value.toPrecision(3)), left - size * .5, y, size * .67, size * 2.5, c.muted, 500, 'right');
    }
    if (o.title) text(o.title, left, b.y + size * .8, size, right - left, c.ink, 700);
    return { left, right, top, bottom, Y, zero: Y(0), size };
  }
  function connector(o) {
    const a = o.from, b = o.to;
    if (![...(a ?? []), ...(b ?? [])].every(Number.isFinite) || a?.length !== 2 || b?.length !== 2) throw new Error('Connector needs from/to pixel coordinates');
    const c = R.ctx, colors = theme(o), dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    const p = clamp(o.progress ?? 1), end = [a[0] + dx * p, a[1] + dy * p], angle = Math.atan2(dy, dx), head = o.head ?? 9;
    if (![p, head, o.width ?? 2].every(Number.isFinite)) throw new Error('Invalid connector options');
    c.save(); try {
      c.strokeStyle = o.color ?? colors.accent; c.fillStyle = c.strokeStyle; c.lineWidth = o.width ?? 2; c.lineCap = 'round';
      c.beginPath(); c.moveTo(...a); c.lineTo(...end); c.stroke();
      if (len > head && p > 0) { c.beginPath(); c.moveTo(...end); c.lineTo(end[0] - head * Math.cos(angle - .42), end[1] - head * Math.sin(angle - .42)); c.lineTo(end[0] - head * Math.cos(angle + .42), end[1] - head * Math.sin(angle + .42)); c.closePath(); c.fill(); }
      if (o.packet != null) { if (!Number.isFinite(o.packet)) throw new Error('Packet position must be finite'); const q = clamp(o.packet) * p; c.fillStyle = o.packetColor ?? colors.accent2; c.beginPath(); c.arc(a[0] + dx * q, a[1] + dy * q, o.packetSize ?? 5, 0, Math.PI * 2); c.fill(); }
    } finally { c.restore(); } V.used('canvas2d');
  }
  function windowFrame(b, c, o) {
    const size = Math.min(b.h / (3.7 + Math.min(6, o.lines?.length ?? 0) * 1.8), b.w / 22, o.fontSize ?? 20), pad = size, header = size * 2.6;
    rect(b.x + 3, b.y + 5, b.w - 6, b.h - 7, c.shadow, 12);
    rect(b.x, b.y, b.w - 4, b.h - 6, c.surface, 12, c.border);
    for (let i = 0; i < 3; i++) { R.ctx.fillStyle = i === 0 ? c.accent2 : i === 1 ? c.accent : c.border; R.ctx.beginPath(); R.ctx.arc(b.x + pad + i * size * .8, b.y + header / 2, size * .2, 0, Math.PI * 2); R.ctx.fill(); }
    text(o.title ?? '', b.x + pad * 3.6, b.y + header / 2, size * .8, b.w - pad * 5, c.muted, 600);
    R.ctx.strokeStyle = c.border; R.ctx.beginPath(); R.ctx.moveTo(b.x + 1, b.y + header); R.ctx.lineTo(b.x + b.w - 5, b.y + header); R.ctx.stroke();
    return { size, pad, header };
  }
  return {
    bars(o = {}) {
      const data = dataOf(o);
      draw(o, (b, c, p) => { const a = chart(b, c, data, o), slot = (a.right - a.left) / data.length;
        const topLimit = a.top - a.size * .4;
        data.forEach((d, i) => {
          const x = a.left + slot * (i + .16), y = a.Y(d.value * p), h = Math.abs(a.zero - y);
          const barW = slot * .68, rad = Math.min(6, barW * .25, Math.max(2, h * .3));
          rect(x, Math.min(y, a.zero), barW, h, d.color ?? c.accent, rad);
          const rawLabelY = d.value < 0 ? y + a.size * .62 : y - a.size * .55;
          const labelY = d.value < 0 ? Math.min(a.bottom - a.size * .35, rawLabelY) : Math.max(topLimit, rawLabelY);
          text(d.value + (o.unit ?? ''), x + slot * .34, labelY, Math.min(a.size * .72, slot * .52), slot * .88, c.ink, 700, 'center');
          text(d.label, x + slot * .34, a.bottom + a.size * 1.85, Math.min(a.size * .7, slot * .5), slot * .92, c.muted, 500, 'center');
        });
      });
    },
    lineChart(o = {}) {
      const data = dataOf(o);
      draw(o, (b, c, p) => { const a = chart(b, c, data, o), ctx = R.ctx;
        const points = data.map((d, i) => [a.left + (a.right - a.left) * (data.length === 1 ? .5 : i / (data.length - 1)), a.Y(d.value)]);
        ctx.save(); ctx.beginPath(); ctx.rect(a.left - a.size * .4, b.y + a.size * 1.5, (a.right - a.left + a.size * .8) * p, a.bottom - b.y + a.size * .5); ctx.clip();
        const traceSmooth = () => {
          ctx.beginPath();
          points.forEach(([x, y], i) => {
            if (i === 0) ctx.moveTo(x, y);
            else if (typeof ctx.bezierCurveTo === 'function') {
              const [px, py] = points[i - 1], mx = (px + x) * .5;
              ctx.bezierCurveTo(mx, py, mx, y, x, y);
            } else ctx.lineTo(x, y);
          });
        };
        if (points.length > 1 && typeof ctx.createLinearGradient === 'function') {
          ctx.save();
          traceSmooth();
          ctx.lineTo(points.at(-1)[0], a.zero);
          ctx.lineTo(points[0][0], a.zero);
          ctx.closePath();
          const ag = ctx.createLinearGradient(0, a.top, 0, a.bottom);
          ag.addColorStop(0, c.accent);
          ag.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha *= .22;
          ctx.fillStyle = ag;
          ctx.fill();
          ctx.restore();
        }
        ctx.strokeStyle = c.accent; ctx.lineWidth = Math.max(2, a.size * .16); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        traceSmooth(); ctx.stroke();
        points.forEach(([x, y], i) => { ctx.fillStyle = c.surface; ctx.beginPath(); ctx.arc(x, y, a.size * .22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          text(data[i].value + (o.unit ?? ''), x, Math.max(a.top - a.size * .45, y - a.size * .72), a.size * .65, Math.max(18, (a.right - a.left) / data.length * .9), c.ink, 600, 'center'); }); ctx.restore();
        points.forEach(([x], i) => { if (i % Math.max(1, Math.ceil(data.length / 8)) === 0) text(data[i].label, x, a.bottom + a.size * 1.2, a.size * .7, (a.right - a.left) / Math.min(data.length, 8) * .92, c.muted, 500, 'center'); });
      });
    },
    flow(o = {}) {
      const nodes = o.nodes ?? [], ids = new Set(nodes.map(n => n.id));
      if (ids.size !== nodes.length || nodes.some(n => !n.id || ![n.x, n.y].every(v => Number.isFinite(v) && v >= 0 && v <= 1))) throw new Error('Flow nodes need unique IDs and normalized x/y in 0..1');
      if ((o.edges ?? []).some(e => !ids.has(e.from) || !ids.has(e.to))) throw new Error('Flow edge references an unknown node');
      draw(o, (b, c, p) => {
        const nw = Math.min(o.nodeWidth ?? b.w * .23, b.w * .8), nh = Math.min(o.nodeHeight ?? b.h * .6, b.h * .8), pad = Math.min(8,b.w*.02,b.h*.02);
        const coords = new Map(nodes.map(n => [n.id, [b.x + nw / 2 + pad + n.x * (b.w - nw - 2 * pad), b.y + nh / 2 + pad + n.y * (b.h - nh - 2 * pad)]]));
        for (const edge of o.edges ?? []) {
          const a = coords.get(edge.from), z = coords.get(edge.to), dx = z[0] - a[0], dy = z[1] - a[1];
          if (dx === 0 && dy === 0) continue;
          const f = 1 / Math.max(Math.abs(dx) / (nw / 2), Math.abs(dy) / (nh / 2));
          connector({ from: [a[0] + dx * f, a[1] + dy * f], to: [z[0] - dx * f, z[1] - dy * f], theme: o.theme, progress: p, packet: o.packet });
        }
        nodes.forEach(n => { const [x, y] = coords.get(n.id); rect(x - nw / 2, y - nh / 2, nw, nh, n.color ?? c.surface, 8, c.border); text(n.label, x, y, Math.min(nh * .27, 24), nw * .85, c.ink, 600, 'center'); });
      });
    },
    window(o = {}) {
      draw(o, (b, c) => { const { size, pad, header } = windowFrame(b, c, o);
        const lines = o.lines ?? []; lines.slice(0, Math.max(0, Math.floor((b.h - header - pad) / (size * 1.8)))).forEach((s, i) => {
          if (i === 0) rect(b.x + pad * .65, b.y + header + pad * .45, b.w - pad * 1.8, size * 1.8, c.paper, 5);
          text(s, b.x + pad, b.y + header + pad * 1.3 + i * size * 1.8, size, b.w - pad * 2.4, i ? c.muted : c.ink, i ? 500 : 700);
        });
      });
    },
    terminal(o = {}) {
      draw(o, (b, c, p) => { const { size, pad, header } = windowFrame(b, c, o), lines = o.lines ?? [], n = Math.min(lines.length, Math.floor((b.h - header - pad) / (size * 1.65)));
        rect(b.x + 1, b.y + header + 1, b.w - 6, b.h - header - 8, c.screen, 0);
        for (let i = 0; i < n; i++) { text(String(i + 1).padStart(2, '0'), b.x + pad, b.y + header + pad * 1.2 + i * size * 1.65, size * .72, pad * 1.3, c.border);
          text(String(lines[i]).slice(0, Math.ceil(String(lines[i]).length * p)), b.x + pad * 3, b.y + header + pad * 1.2 + i * size * 1.65, size * .9, b.w - pad * 4.3, c.paper); }
      });
    },
    panel(o = {}) {
      draw(o, (b, c) => { const size = Math.min(b.h / (3.7 + Math.min(8, o.rows?.length ?? 0) * 1.7), b.w / 17, o.fontSize ?? 20), pad = size * 1.1;
        rect(b.x + 3, b.y + 5, b.w - 5, b.h - 6, c.shadow, 12); rect(b.x, b.y, b.w - 5, b.h - 8, c.surface, 12, c.border);
        text(o.title, b.x + pad, b.y + pad * 1.3, size * 1.15, b.w - pad * 2.5, c.ink, 700);
        (o.rows ?? []).slice(0, Math.max(0, Math.floor((b.h - pad * 3.3) / (size * 1.7)))).forEach((r, i) => {
          const y = b.y + pad * 3 + i * size * 1.7; text(r.label, b.x + pad, y, size * .85, b.w * .48, c.muted);
          text(r.value, b.x + b.w - pad * 1.5, y, size * .85, b.w * .32, c.accent, 600, 'right');
        });
      });
    },
    /* STATROW — nhãn nhỏ trên, số lớn dưới, đơn vị ngay sau số: đúng khuôn "một con số đáng nhớ" mà
       video giải thích cần, và là thứ mọi project trước đây tự dựng bằng R.txt với ba cỡ chữ lệch nhau. */
    statRow(o = {}) {
      draw(o, (b, c) => {
        const tk = tokens(b), items = (o.items ?? []).slice(0, 4);
        if (!items.length) return;
        const gap = b.w * .04, cw = (b.w - gap * (items.length - 1)) / items.length;
        items.forEach((it, i) => {
          const x = b.x + i * (cw + gap);
          text(it.label, x, b.y + tk.type.label * 1.4, tk.type.label, cw, c.muted, 600, 'left', .08);
          const value = String(it.value ?? ''), unit = String(it.unit ?? '');
          const vs = R.fit(value, tk.type.display, cw - (unit ? tk.type.body * 2.4 : 0), 800);
          R.txt(value, x, b.y + tk.type.label * 2.6 + vs * .55, vs, it.color || c.ink, R.ctx.globalAlpha, 800, 'left');
          if (unit) R.txt(unit, x + vs * String(value).length * .6 + tk.type.body * .5, b.y + tk.type.label * 2.6 + vs * .8, tk.type.body, c.muted, R.ctx.globalAlpha, 500, 'left');
        });
      });
    },
    /* PROGRESS — thanh chia đoạn có nhãn, dùng cho "bước 2/4" và tiến trình quy trình. */
    progress(o = {}) {
      draw(o, (b, c) => {
        const tk = tokens(b), segs = Math.max(1, Math.min(8, o.segments ?? 4)), at = clamp(o.at ?? 0);
        const h = Math.min(b.h * .16, tk.type.body * 1.5), gap = tk.stroke.base * 2, y = b.y + b.h * .38;
        const sw = (b.w - gap * (segs - 1)) / segs;
        for (let i = 0; i < segs; i++) {
          const x = b.x + i * (sw + gap), done = (i + 1) / segs <= at + 1e-6, active = !done && i / segs < at;
          rect(x, y, sw, h, done ? (o.doneColor || c.accent) : active ? (o.activeColor || c.accent2) : c.surface, tk.radius.sm, c.border);
        }
        if (o.title) text(o.title, b.x, b.y + tk.type.heading * .9, tk.type.heading, b.w, c.ink, 700);
        if (o.label) text(o.label, b.x, y + h + tk.type.label * 1.8, tk.type.label, b.w, c.muted, 500, 'left', .06);
      });
    },
    /* MESH GRADIENT — Nền chuyển sắc đa nguồn hữu cơ trôi dạt */
    meshGradient(o = {}) {
      draw(o, (b, c, p) => {
        const ctx = R.ctx, t = Number(o.t ?? 0);
        const cols = (Array.isArray(o.colors) && o.colors.length >= 2) ? o.colors : [c.accent, c.accent2, '#F97316'];
        const paper = o.paper || c.paper || '#F5F7FC';
        ctx.save();
        ctx.fillStyle = paper;
        ctx.fillRect(b.x - b.w * 0.25, b.y - b.h * 0.25, b.w * 1.5, b.h * 1.5);
        const blobs = [
          { cx: b.x + b.w * (0.22 + 0.10 * Math.sin(t * 0.35)), cy: b.y + b.h * (0.22 + 0.07 * Math.cos(t * 0.28)), r: Math.max(b.w, b.h) * 0.38, col: cols[0], alpha: 0.18 },
          { cx: b.x + b.w * (0.78 + 0.09 * Math.cos(t * 0.31 + 1.2)), cy: b.y + b.h * (0.44 + 0.08 * Math.sin(t * 0.24 + 0.7)), r: Math.max(b.w, b.h) * 0.42, col: cols[1], alpha: 0.16 },
          { cx: b.x + b.w * (0.48 + 0.12 * Math.sin(t * 0.27 + 2.4)), cy: b.y + b.h * (0.68 + 0.06 * Math.cos(t * 0.33 + 1.8)), r: Math.max(b.w, b.h) * 0.36, col: cols[2] || cols[0], alpha: 0.15 }
        ];
        for (const bl of blobs) {
          const rg = ctx.createRadialGradient(bl.cx, bl.cy, 0, bl.cx, bl.cy, bl.r);
          rg.addColorStop(0, bl.col);
          rg.addColorStop(1, 'rgba(245, 247, 252, 0)');
          ctx.globalAlpha = bl.alpha * p;
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.arc(bl.cx, bl.cy, bl.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      });
    },
    /* SHEEN CARD — Thẻ kính mờ cao cấp với đổ bóng tán xạ và vệt quét sáng viền */
    sheenCard(o = {}) {
      draw(o, (b, c, p) => {
        const ctx = R.ctx, tk = tokens(b);
        const radius = Math.min(o.radius ?? tk.radius.lg, b.w * 0.5, b.h * 0.5);
        const bg = o.background || c.surface || 'rgba(255, 255, 255, 0.92)';
        const borderCols = o.borderColors || [c.accent, c.accent2];
        const sheenP = o.sheenProgress ?? o.p ?? 0;
        ctx.save();
        ctx.shadowColor = o.shadow || c.shadow || 'rgba(15, 23, 42, 0.08)';
        ctx.shadowBlur = Math.min(b.w, b.h) * 0.06;
        ctx.shadowOffsetY = Math.min(b.w, b.h) * 0.015;
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.roundRect(b.x, b.y, b.w, b.h, radius);
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(b.x, b.y, b.w, b.h, radius);
        ctx.lineWidth = o.borderWidth ?? tk.stroke.base;
        const g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
        g.addColorStop(0, borderCols[0]);
        g.addColorStop(1, borderCols[1] || borderCols[0]);
        ctx.strokeStyle = g;
        ctx.stroke();

        if (sheenP > 0 && sheenP < 1) {
          ctx.clip();
          const sx = b.x - b.w * 0.45 + (b.w * 1.6) * sheenP;
          const sg = ctx.createLinearGradient(sx, b.y, sx + b.w * 0.35, b.y + b.h);
          sg.addColorStop(0, 'rgba(255,255,255,0)');
          sg.addColorStop(0.5, 'rgba(255,255,255,0.55)');
          sg.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = sg;
          ctx.fillRect(b.x, b.y, b.w, b.h);
        }
        ctx.restore();

        if (o.title) text(o.title, b.x + b.w * 0.08, b.y + tk.type.heading * 1.2, tk.type.heading, b.w * 0.84, c.ink, 700);
        if (o.body) text(o.body, b.x + b.w * 0.08, b.y + tk.type.heading * 2.2, tk.type.body, b.w * 0.84, c.muted, 500);
      });
    },
    focusTable(o = {}) { V.used('canvas2d'); return R.focusTable?.(o); },
    stamp(o = {}) { V.used('canvas2d'); return R.stamp?.(o); },
    tokenPills(o = {}) { V.used('canvas2d'); return R.tokenPills?.(o); },
    mixedTitle(o = {}) { V.used('canvas2d'); return R.mixedTitle?.(o); },
    kineticTitle(o = {}) { V.used('canvas2d'); return R.kineticTitle?.(o); },
    scanExtract(o = {}) { V.used('canvas2d'); return R.scanExtract?.(o); },
    camFocus(t, stops, drawFn, o = {}) { V.used('canvas2d'); return R.camFocus?.(t, stops, drawFn, o); },
    anchorMorph(o = {}) { V.used('canvas2d'); return R.anchorMorph?.(o); },
    connector,
  };
}
