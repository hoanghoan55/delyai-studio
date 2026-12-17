export function layoutChart(spec, { x = 0, y = 0, w, h, measureText, shortEdge = Math.min(w, h) }) {
  if (![x, y, w, h, shortEdge].every(Number.isFinite) || w <= 0 || h <= 0) throw new Error('Invalid chart bounds');
  const data = Array.isArray(spec.data) ? spec.data : [];
  const horizontal = spec.type === 'bar' && spec.orientation === 'horizontal';
  const hasTitle = Boolean(spec.takeaway);
  const hasFooter = Boolean(spec.source || spec.unit);
  const rowCount = Math.max(1, data.length);

  // Scale base font size to BOTH the global shortEdge and this chart's actual box (w, h)
  // so compact cards (e.g. h=110..180px or w=160..240px) never collapse plotRect.h to 1px.
  const globalBase = Math.max(12, shortEdge * 30 / 1080);
  const minVertUnits = (hasTitle ? 2.1 : 0.7) + (hasFooter ? 1.65 : 0.7) + (horizontal ? Math.min(7.5, Math.max(3.6, rowCount * 1.15)) : 4.6);
  const minHorizUnits = horizontal ? 11.5 : Math.max(8.5, Math.min(16, rowCount * 2.1));
  const boxBoundSize = Math.min(h / minVertUnits, w / minHorizUnits);
  const size = Math.max(8, Math.min(spec.fontSize ?? globalBase, boxBoundSize));

  const compactH = h < size * 10.5;
  const pad = size * (compactH ? 0.85 : 1.2);
  const labels = [], diagnostics = [];

  const titleH = hasTitle ? size * (compactH ? 2.05 : 2.75) : pad * 0.75;
  const sourceH = hasFooter ? size * (compactH ? 1.55 : 2.05) : pad * 0.75;
  const titleRect = { x: x + pad, y: y + pad * 0.65, w: Math.max(1, w - 2 * pad), h: Math.max(0, titleH - pad * 0.5) };
  const sourceRect = { x: x + pad, y: Math.max(y + titleH, y + h - sourceH), w: Math.max(1, w - 2 * pad), h: sourceH };

  function label(text, lx, ly, maxW, role, font = size, extra = {}) {
    text = String(text ?? '');
    const full = text;
    let curFont = Math.max(7, font);
    const minScale = role === 'takeaway' ? 0.64 : role === 'source' ? 0.62 : 0.56;
    const minFont = Math.max(7, font * minScale);
    const fullW = measureText(full, curFont);

    // 1) First try auto-shrinking font down to minFont before truncating with ellipsis
    if (fullW > maxW && maxW > 0 && fullW > 0) {
      const fitted = curFont * (maxW / fullW) * 0.96;
      if (fitted >= minFont || full.length <= 3) {
        curFont = Math.max(6.5, fitted);
      } else {
        curFont = minFont;
      }
    }

    let value = full;
    // Never replace 1..3 character symbols (like "Ne", "Ar", "He") with "…"
    if (full.length > 3 && measureText(value, curFont) > maxW) {
      while (value.length > 1 && measureText(value + '…', curFont) > maxW) {
        value = value.slice(0, -1);
      }
      if (value !== full) {
        diagnostics.push({
          code: 'chart-label-overflow',
          rect: { x: lx, y: ly, w: Math.max(1, maxW), h: curFont * 1.25 },
          message: 'Label shortened; full text remains in chart data.',
        });
        value += '…';
      }
    }

    const measuredW = Math.min(Math.max(1, maxW), measureText(value, curFont));
    const hBox = Math.min(curFont * 1.28, Math.max(8, h - ly));
    const clampX = Math.max(x, Math.min(x + w - measuredW, lx));
    const clampY = Math.max(y, Math.min(y + h - hBox, ly));
    const l = { text: value, x: clampX, y: clampY, w: measuredW, h: hBox, role, font: curFont, ...extra };
    labels.push(l);
    return l;
  }

  if (hasTitle) label(spec.takeaway, titleRect.x, titleRect.y, titleRect.w, 'takeaway', size * (compactH ? 1.15 : 1.28));
  const footer = [spec.unit, spec.source].filter(Boolean).join(' · ');
  if (footer) label(footer, sourceRect.x, sourceRect.y + Math.max(0, (sourceH - size * 1.1) * 0.35), sourceRect.w, 'source', size * 0.82);

  const axisBottomReserve = spec.type === 'donut' ? pad * 0.4 : size * (horizontal ? 1.35 : 1.45);
  const plotY = y + titleH;
  const plotH = Math.max(Math.min(24, h * 0.35), h - titleH - sourceH - axisBottomReserve);

  let plotRect = {
    x: x + pad * 2.25,
    y: plotY,
    w: Math.max(1, w - pad * 3.0),
    h: Math.max(1, plotH),
  };

  if (horizontal) {
    const axisFont = Math.min(size * 0.82, (plotRect.h / Math.max(1, rowCount)) * 0.68);
    const maxLabelW = data.reduce((mx, d) => Math.max(mx, measureText(String(d?.label ?? ''), axisFont)), size * 2);
    const left = Math.max(pad * 2.2, Math.min(w * 0.34, maxLabelW + pad * 1.4));
    const rightReserve = Math.min(w * 0.16, size * 2.2);
    plotRect = {
      ...plotRect,
      x: x + left,
      w: Math.max(1, w - left - Math.max(pad * 1.1, rightReserve)),
    };
  }

  if (spec.type === 'donut') {
    plotRect = { x: x + pad, y: y + titleH, w: Math.max(1, w - 2 * pad), h: Math.max(1, (h - titleH - sourceH) * 0.64) };
    const stride = Math.max(1, Math.ceil(data.length / 5));
    const legendRows = Math.ceil(data.length / stride);
    const legendStep = Math.min(size * 1.35, Math.max(10, (h - (y + titleH + plotRect.h) - sourceH * 0.4) / Math.max(1, legendRows)));
    data.forEach((d, i) => {
      if (i % stride === 0) {
        const rowIdx = Math.floor(i / stride);
        label(`${d.label}  ${d.value}`, x + pad, y + titleH + plotRect.h + size * 0.25 + rowIdx * legendStep, w - 2 * pad - size, 'legend', Math.min(size * 0.88, legendStep * 0.82)).dataIndex = i;
      }
    });
    if (stride > 1) diagnostics.push({ code: 'chart-label-overflow', rect: plotRect, message: 'Dense donut legend: show fewer categories in a separate shot.' });
  } else {
    const stride = Math.max(1, Math.ceil(data.length / (horizontal ? 8 : 6)));
    // Match D3 scaleBand().padding(0.3) geometry so category labels align accurately with bar centers
    const n = Math.max(1, data.length);
    const padBand = 0.3;
    const stepLen = (horizontal ? plotRect.h : plotRect.w) / Math.max(1, n - padBand + padBand * 2);
    const bandOffset = stepLen * padBand;
    const bandW = stepLen * (1 - padBand);

    data.forEach((d, i) => {
      if (i % stride) return;
      if (horizontal) {
        const rowCenterY = plotRect.y + bandOffset + i * stepLen + bandW * 0.5;
        const rowFont = Math.min(size * 0.82, stepLen * 0.68);
        const availW = Math.max(12, plotRect.x - x - pad * 1.25);
        label(d.label, x + pad * 0.85, rowCenterY - rowFont * 0.62, availW, 'axis', rowFont, { centerY: rowCenterY });
      } else {
        const colCenterX = plotRect.x + bandOffset + i * stepLen + bandW * 0.5;
        const slotW = Math.max(14, (plotRect.w / n) * stride * 0.92);
        const axisFont = Math.min(size * 0.8, slotW * 0.52);
        const estW = Math.min(slotW, measureText(String(d.label ?? ''), axisFont));
        const lx = Math.max(x + 2, Math.min(x + w - estW - 2, colCenterX - estW * 0.5));
        label(d.label, lx, plotRect.y + plotRect.h + size * 0.22, slotW, 'axis', axisFont, { centerX: colCenterX, align: 'center' });
      }
    });
  }
  return { plotRect, titleRect, sourceRect, labels, diagnostics, size };
}
