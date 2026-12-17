import { scaleLinear, scaleBand } from 'd3-scale';
import { line, area, pie, arc, curveMonotoneX } from 'd3-shape';
import { layoutChart } from './chart-layout.js';
import { recordVisualDiagnostics } from './visual-diagnostics.js';

export function drawChartPresentation(V, key, s, o = {}) {
  const { R } = V, c = R.ctx, x = o.x ?? 0, y = o.y ?? 0, w = o.w ?? R.W, h = o.h ?? R.H, progress = Math.max(0, Math.min(1, o.progress ?? 1));
  if (![x, y, w, h, progress].every(Number.isFinite) || w <= 0 || h <= 0) throw new Error('Invalid chart viewport/progress');
  V.used('kit:chart');
  const alpha = c.globalAlpha * (o.alpha ?? 1);
  let defaultInk = '#172133';
  try {
    const px = c.getImageData(Math.max(0, Math.min(R.W - 1, Math.round(x + w * 0.5))), Math.max(0, Math.min(R.H - 1, Math.round(y + h * 0.5))), 1, 1).data;
    const lum = (px[0] * 299 + px[1] * 587 + px[2] * 114) / 1000;
    if (lum < 128) defaultInk = '#F8FAFC';
  } catch (_) {}
  const palette = R.__P?.palette || {}, ink = s.textColor || palette.ink || defaultInk, accent = s.colors?.[0] || palette.accent1 || '#297c77';
  const measureText = (text, size) => {
    c.font = `500 ${size}px "${R.__P?.font || 'sans-serif'}"`;
    return c.measureText(String(text)).width;
  };
  const layout = layoutChart(s, { x, y, w, h, measureText, shortEdge: Math.min(R.W, R.H, w * 1.4, h * 1.6) });
  const p = layout.plotRect, size = layout.size;

  c.save();
  try {
    c.beginPath(); c.rect(x, y, w, h); c.clip(); c.globalAlpha = alpha;
    for (const label of layout.labels) {
      const legend = label.role === 'legend';
      if (legend) {
        const i = label.dataIndex;
        c.fillStyle = s.colors?.[i] || [accent, palette.accent2 || '#df8657', palette.accent3 || '#87959c'][i % 3];
        if (typeof c.roundRect === 'function') {
          c.beginPath(); c.roundRect(label.x, label.y + label.h * 0.22, size * 0.65, size * 0.65, 2); c.fill();
        } else {
          c.fillRect(label.x, label.y + label.h * 0.22, size * 0.65, size * 0.65);
        }
      }
      const align = label.align || 'left';
      const drawX = align === 'center' && Number.isFinite(label.centerX)
        ? label.centerX
        : label.x + (legend ? size : 0);
      const drawY = Number.isFinite(label.centerY) ? label.centerY : label.y + label.h * 0.52;
      const roleAlpha = label.role === 'source' ? alpha * 0.78 : label.role === 'axis' ? alpha * 0.88 : alpha;
      const weight = label.role === 'takeaway' ? 750 : label.role === 'axis' ? 600 : 500;
      R.txt(label.text, drawX, drawY, label.font, ink, roleAlpha, weight, align);
    }

    if (s.type === 'donut') {
      const total = s.data.reduce((a, d) => a + d.value, 0), cx = p.x + p.w / 2, cy = p.y + p.h / 2, radius = Math.min(p.w, p.h) * 0.43;
      if (total === 0) {
        const emptyTxt = R.__P?.language === 'en' ? 'No data' : 'Chưa có dữ liệu';
        R.txt(emptyTxt, cx, cy, size, ink, alpha, 600, 'center');
      } else {
        const shape = arc().innerRadius(radius * 0.72).outerRadius(radius).padAngle(0.028).cornerRadius(Math.max(2, radius * 0.05)).context(c);
        c.save(); c.translate(cx, cy);
        for (const [i, d] of pie().sort(null).value(d => d.value)(s.data).entries()) {
          c.beginPath(); shape({ ...d, endAngle: d.startAngle + (d.endAngle - d.startAngle) * progress });
          c.fillStyle = s.colors?.[i] || [accent, palette.accent2 || '#df8657', palette.accent3 || '#87959c'][i % 3];
          c.fill();
        }
        c.restore();
        const centerFont = Math.min(size * 2.1, radius * 0.72);
        R.txt(String(total), cx, cy, centerFont, ink, alpha, 800, 'center');
      }
    } else {
      const values = s.data.map(d => d.value), low = Math.min(0, ...values), high = Math.max(0, ...values);
      const horizontal = s.type === 'bar' && s.orientation === 'horizontal';
      const extent = low === high ? [low - 1, high + 1] : [low, high];

      // Reserve headroom inside plot area so bar value numbers never collide with top border or X-axis ticks
      const topValuePad = !horizontal && s.type === 'bar' ? Math.min(p.h * 0.24, size * 1.18) : 0;
      const rightValuePad = horizontal && s.type === 'bar' ? Math.min(p.w * 0.18, size * 1.9) : 0;
      const plotX1 = p.x + Math.max(4, p.w - rightValuePad);
      const plotY0 = p.y + topValuePad;
      const plotY1 = p.y + p.h;

      const value = scaleLinear().domain(extent).nice().range(horizontal ? [p.x, plotX1] : [plotY1, plotY0]);
      const band = scaleBand().domain(values.map((_, i) => i)).range(horizontal ? [p.y, p.y + p.h] : [p.x, p.x + p.w]).padding(0.3);

      // Adaptive tick count based on actual plot pixel span to prevent 0/2/4 or 0/5/10/15 vertical crushing
      const tickFont = Math.max(7, size * 0.68);
      const axisSpanPx = horizontal ? (plotX1 - p.x) : (plotY1 - plotY0);
      const desiredTicks = Math.max(2, Math.min(4, Math.floor(axisSpanPx / Math.max(16, tickFont * 2.2))));
      const rawTicks = value.ticks(desiredTicks);

      c.save();
      c.strokeStyle = s.gridColor || ink;
      c.lineWidth = 0.8;
      c.globalAlpha = alpha * 0.14;
      if (typeof c.setLineDash === 'function') c.setLineDash([3, 3]);
      for (const tick of rawTicks) {
        const at = value(tick);
        c.beginPath();
        if (horizontal) { c.moveTo(at, p.y); c.lineTo(at, p.y + p.h); }
        else { c.moveTo(p.x, at); c.lineTo(p.x + p.w, at); }
        c.stroke();
      }
      c.restore();

      // Anti-collision tick label loop
      let lastTickPx = null;
      const minTickGap = horizontal ? tickFont * 2.3 : tickFont * 1.28;
      for (const tick of rawTicks) {
        const at = value(tick);
        if (lastTickPx !== null && Math.abs(at - lastTickPx) < minTickGap) continue;
        lastTickPx = at;
        const tickStr = String(Number(tick.toPrecision(3)));
        R.txt(
          tickStr,
          horizontal ? at : p.x - size * 0.35,
          horizontal ? p.y + p.h + tickFont * 0.82 : at,
          tickFont,
          ink,
          alpha * 0.68,
          500,
          horizontal ? 'center' : 'right'
        );
      }

      // Signed domains always include zero; movement changes geometry, never input data.
      const points = s.data.map((d, i) => [band(i) + band.bandwidth() / 2, value(d.value * progress)]);
      if (s.type === 'bar') {
        const stepPx = band.step ? band.step() : (horizontal ? p.h : p.w) / Math.max(1, s.data.length);
        s.data.forEach((d, i) => {
          const a = value(0), b = value(d.value * progress), emphasized = !s.emphasis?.length || s.emphasis.includes(i);
          const barCol = s.colors?.[i] || accent;
          c.fillStyle = barCol;
          c.globalAlpha = alpha * (emphasized ? 1 : 0.28);
          const bx = horizontal ? Math.min(a, b) : band(i);
          const by = horizontal ? band(i) : Math.min(a, b);
          const bw = horizontal ? Math.max(1.5, Math.abs(b - a)) : band.bandwidth();
          const bh = horizontal ? band.bandwidth() : Math.max(1.5, Math.abs(b - a));
          const rad = Math.min(5, bw * 0.28, bh * 0.28);
          if (typeof c.roundRect === 'function' && rad >= 1) {
            c.beginPath(); c.roundRect(bx, by, bw, bh, rad); c.fill();
          } else {
            c.fillRect(bx, by, bw, bh);
          }
          c.globalAlpha = alpha;

          if (s.data.length <= 12) {
            const text = String(d.value);
            // Fit value font size strictly to column/row slot so adjacent numbers ("6 10 18") never collide
            let valFont = horizontal
              ? Math.min(size * 0.82, stepPx * 0.68)
              : Math.min(size * 0.84, stepPx * 0.72);
            const maxValW = horizontal ? Math.max(14, size * 2.4) : Math.max(10, stepPx * 0.88);
            const rawW = measureText(text, valFont);
            if (rawW > maxValW && rawW > 0) valFont = Math.max(6.5, valFont * (maxValW / rawW) * 0.94);
            const tw = measureText(text, valFont);

            if (horizontal) {
              const tx = d.value < 0
                ? Math.max(p.x + 2, b - tw - 4)
                : Math.min(p.x + p.w - tw - 2, Math.max(p.x + 3, b + 5));
              const ty = band(i) + band.bandwidth() / 2;
              R.txt(text, tx, ty, valFont, ink, alpha * (emphasized ? 0.96 : 0.65), 700, 'left');
            } else {
              const tx = band(i) + band.bandwidth() / 2;
              const barTopY = Math.min(a, b);
              const barBotY = Math.max(a, b);
              const ty = d.value < 0
                ? Math.min(p.y + p.h - valFont * 0.45, barBotY + valFont * 0.68)
                : Math.max(p.y + valFont * 0.52, barTopY - valFont * 0.58);
              R.txt(text, tx, ty, valFont, ink, alpha * (emphasized ? 0.96 : 0.65), 700, 'center');
            }
          }
        });
      } else {
        c.strokeStyle = accent; c.lineWidth = Math.max(2, size * 0.13); c.lineJoin = 'round'; c.lineCap = 'round';
        if (s.type === 'area' || s.type === 'line') {
          c.save();
          c.beginPath(); area().x(d => d[0]).y0(value(0)).y1(d => d[1]).curve(curveMonotoneX).context(c)(points);
          if (typeof c.createLinearGradient === 'function') {
            const g = c.createLinearGradient(0, plotY0, 0, plotY1);
            g.addColorStop(0, accent);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            c.fillStyle = g;
            c.globalAlpha = alpha * (s.type === 'area' ? 0.24 : 0.12);
          } else {
            c.fillStyle = accent;
            c.globalAlpha = alpha * 0.16;
          }
          c.fill();
          c.restore();
        }
        c.beginPath(); line().curve(curveMonotoneX).context(c)(points); c.stroke();
        points.forEach(([px, py], i) => {
          if (s.data.length <= 12 || s.emphasis?.includes(i)) {
            c.fillStyle = accent; c.beginPath(); c.arc(px, py, Math.max(2.5, size * 0.18), 0, Math.PI * 2); c.fill();
            if (s.emphasis?.includes(i)) {
              const vFont = Math.min(size * 0.88, (p.w / Math.max(1, s.data.length)) * 0.78);
              R.txt(String(s.data[i].value), px, Math.max(p.y + vFont * 0.6, py - vFont * 0.85), vFont, ink, alpha, 700, 'center');
            }
          }
        });
      }
    }
  } finally { c.restore(); }
  recordVisualDiagnostics(V, layout.diagnostics.map(d => ({ ...d, key }))); V.used('d3'); return layout;
}
