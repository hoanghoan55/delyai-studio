// Investigative Dossier & Editorial Documentary visual kit (2.5D tactile paper, highlighter, stamps, telemetry HUD).
// 100% deterministic by progress/t/seed — never calls Math.random(). Theme-aware via MotionVisualKit theme(o).

const clamp = (v, a = 0, b = 1) => (!Number.isFinite(v) ? a : v < a ? a : v > b ? b : v);
const lerp = (a, b, p) => a + (b - a) * p;
const easeOutCubic = p => 1 - Math.pow(1 - clamp(p), 3);
const easeInCubic = p => Math.pow(clamp(p), 3);
const easeOutBack = (p, s = 1.65) => {
  const q = clamp(p);
  if (q <= 0) return 0;
  if (q >= 1) return 1;
  const u = q - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
};

function mkRng(seed = 1) {
  let a = ((Number(seed) || 1) * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseHex(hex) {
  if (typeof hex !== 'string') return null;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[\da-f]{3}$/i.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (/^[\da-f]{6,8}$/i.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return null;
}

function rgba(color, alpha = 1, fallback = '0, 0, 0') {
  const a = clamp(alpha);
  const rgb = parseHex(color);
  if (rgb) return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${a.toFixed(3)})`;
  return `rgba(${fallback}, ${a.toFixed(3)})`;
}

function luma(color) {
  const rgb = parseHex(color);
  if (!rgb) return 0.5;
  return (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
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

export function createDossierKit(V, theme) {
  const R = V.R;

  const bounds = o => {
    const b = { x: o.x ?? 0, y: o.y ?? 0, w: o.w ?? R.W, h: o.h ?? R.H };
    if (!Object.values(b).every(Number.isFinite) || b.w <= 0 || b.h <= 0) {
      throw new Error('Dossier kit needs finite positive bounds');
    }
    return b;
  };

  function draw(o, fn) {
    const b = bounds(o);
    const c = R.ctx;
    const p = clamp(o.progress ?? 1);
    if (!Number.isFinite(p)) throw new Error('Dossier kit progress must be finite');
    c.save();
    c.beginPath();
    c.rect(b.x, b.y, b.w, b.h);
    c.clip();
    try {
      fn(b, theme(o), p);
    } finally {
      c.restore();
    }
    V.used('canvas2d');
    V.used('kit:dossier');
  }

  function nfcStr(s) {
    const str = String(s ?? '');
    return typeof R.nfc === 'function' ? R.nfc(str) : str.normalize('NFC');
  }

  function setFont(size, weight = 600) {
    const c = R.ctx;
    if (typeof R.fnt === 'function') {
      c.font = R.fnt(Math.max(8, size), weight);
    } else {
      const fam = V.projectData?.font || 'Inter, system-ui, sans-serif';
      c.font = `${weight} ${Math.max(8, size)}px "${fam}", sans-serif`;
    }
  }

  function fitSize(s, size, maxW, weight = 600, track = 0) {
    const c = R.ctx;
    if (!track && typeof R.fit === 'function') return R.fit(s, size, maxW, weight);
    c.save();
    try {
      setFont(size, weight);
      if (track) {
        try { c.letterSpacing = (size * track).toFixed(2) + 'px'; } catch (_) {}
      }
      const w = c.measureText(s).width || 1;
      return w > maxW ? Math.max(8, size * (maxW / w) * 0.94) : size;
    } finally {
      c.restore();
    }
  }

  function text(s, x, y, size, maxW, color, weight = 600, align = 'left', track = 0) {
    if (maxW <= 0 || s == null || s === '') return;
    const str = nfcStr(s);
    const fitted = fitSize(str, size, maxW, weight, track);
    if (track && typeof R.type === 'function') {
      return R.type(str, x, y, {
        size: fitted,
        weight,
        color,
        alpha: R.ctx.globalAlpha,
        align,
        track,
      });
    }
    if (typeof R.txt === 'function') {
      R.txt(str, x, y, fitted, color, R.ctx.globalAlpha, weight, align);
      return;
    }
    const c = R.ctx;
    c.save();
    setFont(fitted, weight);
    if (track) {
      try { c.letterSpacing = (fitted * track).toFixed(2) + 'px'; } catch (_) {}
    }
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillText(str, x, y);
    c.restore();
  }

  function wrapLines(s, maxW, size, weight = 700, maxLines = 4) {
    const raw = nfcStr(s).trim();
    if (!raw) return [];
    const words = raw.split(/\s+/);
    setFont(size, weight);
    const lines = [];
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (R.ctx.measureText(candidate).width <= maxW || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = w;
        if (lines.length >= maxLines - 1) {
          // Put remainder onto last line (fitSize will keep it within maxW)
          break;
        }
      }
    }
    if (current) {
      const consumedCount = lines.reduce((acc, ln) => acc + ln.split(/\s+/).length, 0);
      const restWords = words.slice(consumedCount);
      if (lines.length >= maxLines) {
        lines[lines.length - 1] = `${lines[lines.length - 1]} ${restWords.join(' ')}`.trim();
      } else {
        lines.push(restWords.join(' '));
      }
    }
    return lines.slice(0, maxLines);
  }

  function fillRounded(x, y, w, h, color, radius = 8, stroke = null, lineWidth = 1) {
    const c = R.ctx;
    rrPath(c, x, y, w, h, radius);
    c.fillStyle = color;
    c.fill();
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = lineWidth;
      c.stroke();
    }
  }

  function grainTile(seed = 17, dark = true) {
    if (typeof document === 'undefined') return null;
    const key = `kit:dossier:grain:${seed}:${dark ? 'd' : 'l'}`;
    return V.object(key, () => {
      const sz = 160;
      const cv = document.createElement('canvas');
      cv.width = sz;
      cv.height = sz;
      const g = cv.getContext('2d');
      const rng = mkRng(seed);
      for (let i = 0; i < 650; i++) {
        const x = rng() * sz;
        const y = rng() * sz;
        const v = rng();
        const a = dark ? 0.025 + v * 0.045 : 0.02 + v * 0.035;
        g.fillStyle = v > 0.5 ? `rgba(255,250,240,${a.toFixed(3)})` : `rgba(8,6,4,${(a * 1.15).toFixed(3)})`;
        g.fillRect(x, y, 1.4, 1.4);
      }
      return { canvas: cv };
    });
  }

  function drawSilhouette(c, x, y, w, h, inkColor, bgColor, accentColor, label) {
    c.save();
    fillRounded(x, y, w, h, bgColor, 4, rgba(inkColor, 0.25), 1.2);
    c.beginPath();
    rrPath(c, x, y, w, h, 4);
    c.clip();

    // Subtle film/matte diagonal hatch
    c.strokeStyle = rgba(inkColor, 0.07);
    c.lineWidth = 1;
    const step = Math.max(8, Math.min(w, h) * 0.08);
    for (let d = -h; d < w + h; d += step) {
      c.beginPath();
      c.moveTo(x + d, y + h);
      c.lineTo(x + d + h * 0.55, y);
      c.stroke();
    }

    // Crisp editorial vector silhouette (head + shoulders + collar notch)
    const cx = x + w * 0.5;
    const topY = y + h * 0.2;
    const headR = Math.min(w, h) * 0.165;
    c.fillStyle = rgba(inkColor, 0.88);
    c.beginPath();
    c.arc(cx, topY + headR, headR, 0, Math.PI * 2);
    c.fill();

    // Shoulders torso dome
    const bodyTop = topY + headR * 2.08;
    const bodyW = Math.min(w * 0.72, headR * 4.1);
    c.beginPath();
    c.moveTo(cx - bodyW * 0.5, y + h);
    c.quadraticCurveTo(cx - bodyW * 0.48, bodyTop, cx - bodyW * 0.14, bodyTop - headR * 0.12);
    c.lineTo(cx + bodyW * 0.14, bodyTop - headR * 0.12);
    c.quadraticCurveTo(cx + bodyW * 0.48, bodyTop, cx + bodyW * 0.5, y + h);
    c.closePath();
    c.fill();

    // Corner viewfinder ticks inside photo frame
    const tk = Math.min(w, h) * 0.08;
    const m = Math.max(6, Math.min(w, h) * 0.055);
    c.strokeStyle = rgba(accentColor, 0.72);
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(x + m, y + m + tk); c.lineTo(x + m, y + m); c.lineTo(x + m + tk, y + m);
    c.moveTo(x + w - m - tk, y + m); c.lineTo(x + w - m, y + m); c.lineTo(x + w - m, y + m + tk);
    c.stroke();

    // Bottom label strip
    if (label) {
      const stripH = Math.max(20, h * 0.17);
      c.fillStyle = 'rgba(10, 12, 16, 0.86)';
      c.fillRect(x, y + h - stripH, w, stripH);
      text(String(label).toUpperCase(), cx, y + h - stripH * 0.5, Math.min(13, stripH * 0.5), w * 0.86, '#F4F1E8', 700, 'center', 0.08);
    }
    c.restore();
  }

  function drawPin(c, x, y, r, accentColor, kind = 'tack') {
    c.save();
    if (kind === 'tape') {
      c.translate(x, y);
      c.rotate(-0.18);
      c.fillStyle = 'rgba(242, 232, 198, 0.62)';
      c.fillRect(-r * 2.2, -r * 0.75, r * 4.4, r * 1.5);
      c.strokeStyle = 'rgba(120, 104, 72, 0.25)';
      c.lineWidth = 1;
      c.strokeRect(-r * 2.2, -r * 0.75, r * 4.4, r * 1.5);
    } else if (kind === 'clip') {
      c.strokeStyle = '#B8BEC8';
      c.lineWidth = Math.max(2, r * 0.28);
      c.beginPath();
      c.roundRect?.(x - r * 0.55, y - r * 1.25, r * 1.1, r * 2.4, r * 0.55);
      c.stroke();
    } else {
      // Brass/Crimson pushpin tack with cast shadow
      c.fillStyle = 'rgba(0,0,0,0.42)';
      c.beginPath();
      c.arc(x + r * 0.22, y + r * 0.34, r * 0.92, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = accentColor || '#C94A38';
      c.beginPath();
      c.arc(x, y, r * 0.92, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = 'rgba(255,255,255,0.42)';
      c.beginPath();
      c.arc(x - r * 0.26, y - r * 0.26, r * 0.3, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  return {
    /* 1. DESKBACKDROP — nền bàn điều tra/phóng sự với đèn rọi overhead, vân gỗ/giấy hữu cơ và lưới tọa độ mảnh. */
    deskBackdrop(o = {}) {
      draw(o, (b, c, p) => {
        const ctx = R.ctx;
        const tone = o.tone ?? 'desk';
        const isDark = tone === 'noir' || tone === 'desk' ? true : tone === 'paper' ? false : luma(c.surface || c.paper) < 0.45;
        V.__dossierTone = isDark ? 'dark' : 'light';
        const baseColor = o.bg ?? (tone === 'noir' ? '#08090C' : tone === 'desk' ? '#130E0B' : tone === 'paper' ? (c.paper || '#EFECE4') : (c.surface || c.paper || '#13161D'));
        const spotTint = o.spotColor ?? (tone === 'desk' ? '#5A3A24' : tone === 'noir' ? (c.accent || '#3B4252') : '#FFFFFF');

        ctx.save();
        ctx.globalAlpha *= p;
        ctx.fillStyle = baseColor;
        ctx.fillRect(b.x, b.y, b.w, b.h);

        // Subtle mahogany / tabletop planks for desk tone
        if (tone === 'desk' && o.plankLines !== false) {
          const plankCount = 6;
          const rng = mkRng(o.seed ?? 42);
          ctx.lineWidth = 1;
          for (let i = 1; i < plankCount; i++) {
            const py = b.y + (b.h * i) / plankCount + (rng() - 0.5) * 10;
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.32)';
            ctx.beginPath();
            ctx.moveTo(b.x, py);
            ctx.lineTo(b.x + b.w, py);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(255, 224, 185, 0.04)';
            ctx.beginPath();
            ctx.moveTo(b.x, py + 1.5);
            ctx.lineTo(b.x + b.w, py + 1.5);
            ctx.stroke();
          }
        }

        // Overhead warm/cool spotlight cone
        const spotCfg = o.spotlight;
        if (spotCfg !== false && typeof ctx.createRadialGradient === 'function') {
          const tShift = Number.isFinite(o.t) ? Math.sin(o.t * 0.45) * 0.025 : 0;
          const sx = b.x + b.w * ((spotCfg?.x ?? 0.5) + tShift);
          const sy = b.y + b.h * (spotCfg?.y ?? 0.44);
          const rad = Math.max(b.w, b.h) * (spotCfg?.radius ?? 0.62);
          const intensity = clamp(spotCfg?.intensity ?? (tone === 'desk' ? 0.42 : 0.24));
          const grad = ctx.createRadialGradient(sx, sy, rad * 0.05, sx, sy, rad);
          grad.addColorStop(0, rgba(spotTint, intensity));
          grad.addColorStop(0.55, rgba(spotTint, intensity * 0.28));
          grad.addColorStop(1, rgba(spotTint, 0));
          ctx.fillStyle = grad;
          ctx.fillRect(b.x, b.y, b.w, b.h);
        }

        // Optional archival coordinate grid
        if (o.grid) {
          const step = Math.max(36, Math.min(b.w, b.h) * (o.grid.step ?? 0.08));
          ctx.strokeStyle = o.gridColor ?? (isDark ? 'rgba(255,255,255,0.045)' : rgba(c.border || '#1E293B', 0.12));
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let gx = b.x + step; gx < b.x + b.w; gx += step) {
            ctx.moveTo(gx, b.y);
            ctx.lineTo(gx, b.y + b.h);
          }
          for (let gy = b.y + step; gy < b.y + b.h; gy += step) {
            ctx.moveTo(b.x, gy);
            ctx.lineTo(b.x + b.w, gy);
          }
          ctx.stroke();
        }

        // Deterministic film / tabletop grain
        const grainAmt = clamp(o.grain ?? 0.45);
        if (grainAmt > 0) {
          const tile = grainTile(o.seed ?? 17, isDark);
          if (tile?.canvas && typeof ctx.createPattern === 'function') {
            ctx.save();
            ctx.globalAlpha *= grainAmt;
            const pat = ctx.createPattern(tile.canvas, 'repeat');
            if (pat) {
              ctx.fillStyle = pat;
              ctx.fillRect(b.x, b.y, b.w, b.h);
            }
            ctx.restore();
          }
        }

        // Soft corner vignette
        const vig = clamp(o.vignette ?? 0.65);
        if (vig > 0 && typeof ctx.createRadialGradient === 'function') {
          const cx = b.x + b.w * 0.5;
          const cy = b.y + b.h * 0.5;
          const rIn = Math.min(b.w, b.h) * 0.34;
          const rOut = Math.hypot(b.w, b.h) * 0.54;
          const vg = ctx.createRadialGradient(cx, cy, rIn, cx, cy, rOut);
          vg.addColorStop(0, 'rgba(0,0,0,0)');
          vg.addColorStop(1, `rgba(4,5,8,${(0.72 * vig).toFixed(3)})`);
          ctx.fillStyle = vg;
          ctx.fillRect(b.x, b.y, b.w, b.h);
        }
        ctx.restore();
      });
    },

    /* 2. DOSSIERCARD — thẻ hồ sơ vật lý 2.5D có tai gập, đinh ghim, ảnh silhouette/tư liệu và dòng bôi đen redacted. */
    dossierCard(o = {}) {
      draw(o, (b, c, p) => {
        const ctx = R.ctx;
        const enter = easeOutCubic(p);
        const cx = b.x + b.w * 0.5;
        const cy = b.y + b.h * 0.5;
        const dy = (1 - enter) * Math.min(b.h * 0.16, 90);
        const angle = (o.angle ?? -0.022) + (1 - enter) * -0.045;
        const pad = Math.max(16, Math.min(b.w, b.h) * 0.06);
        const paperColor = o.paperColor ?? o.bg ?? '#EFEAE0';
        const inkColor = o.inkColor ?? '#15181E';
        const mutedInk = o.mutedColor ?? '#555B66';
        const accentColor = o.accentColor ?? c.accent2 ?? '#DC2626';

        ctx.save();
        ctx.globalAlpha *= p;
        ctx.translate(cx, cy + dy);
        ctx.rotate(angle);
        ctx.translate(-cx, -cy);

        const cw = b.w * 0.94;
        const ch = b.h * 0.92;
        const x = b.x + (b.w - cw) * 0.5;
        const y = b.y + (b.h - ch) * 0.52;
        const tabH = o.tab ? Math.min(30, ch * 0.085) : 0;

        // Soft cast desk shadow
        fillRounded(x + 8, y + 14, cw, ch, 'rgba(4, 5, 8, 0.42)', 10);
        fillRounded(x + 3, y + 6, cw, ch, 'rgba(4, 5, 8, 0.25)', 10);

        // Optional manila folder tab at top-left
        if (o.tab) {
          const tabW = Math.min(cw * 0.48, Math.max(130, cw * 0.36));
          fillRounded(x + 14, y - tabH + 4, tabW, tabH + 8, '#DDD4C3', 7, 'rgba(21,24,30,0.18)', 1);
          text(o.tab, x + 26, y - tabH * 0.38, Math.min(13, tabH * 0.52), tabW - 24, mutedInk, 700, 'left', 0.08);
        }

        // Main archival paper body
        fillRounded(x, y, cw, ch, paperColor, 8, 'rgba(21, 24, 30, 0.24)', 1.2);

        // Subtle inner document border rule
        const innerPad = Math.max(14, Math.min(cw, ch) * 0.05);
        ctx.strokeStyle = 'rgba(21, 24, 30, 0.1)';
        ctx.lineWidth = 1;
        rrPath(ctx, x + innerPad * 0.55, y + innerPad * 0.55, cw - innerPad * 1.1, ch - innerPad * 1.1, 4);
        ctx.stroke();

        // Pin / clip / tape
        const pin = o.pin ?? 'tack';
        if (pin !== 'none') {
          drawPin(ctx, x + cw * 0.5, y + Math.max(8, innerPad * 0.35), Math.max(7, Math.min(cw, ch) * 0.024), accentColor, pin);
        }

        // Split photo + content vs single column
        const hasPhoto = Boolean(o.photo || o.imageKey);
        const landscape = cw / ch > 1.12;
        let contentX = x + innerPad;
        let contentY = y + innerPad * 1.15;
        let contentW = cw - innerPad * 2;
        let contentH = ch - innerPad * 2.2;

        if (hasPhoto) {
          if (landscape) {
            const pw = Math.min(cw * 0.35, contentH * 0.85);
            const ph = Math.min(contentH * 0.86, pw * 1.22);
            const px = contentX;
            const py = contentY + (contentH - ph) * 0.18;
            if (o.imageKey) {
              V.drawImage(o.imageKey, { x: px, y: py, w: pw, h: ph, fit: 'cover', radius: 4, alpha: p });
            } else {
              drawSilhouette(ctx, px, py, pw, ph, '#2B303A', '#D6CFC1', accentColor, typeof o.photo === 'object' ? o.photo.label : (o.photo === 'silhouette' ? 'NO FREE PHOTO' : 'EXHIBIT A'));
            }
            contentX += pw + innerPad * 0.9;
            contentW -= pw + innerPad * 0.9;
          } else {
            const ph = Math.min(ch * 0.32, cw * 0.52);
            const pw = cw - innerPad * 2;
            if (o.imageKey) {
              V.drawImage(o.imageKey, { x: contentX, y: contentY, w: pw, h: ph, fit: 'cover', radius: 4, alpha: p });
            } else {
              drawSilhouette(ctx, contentX, contentY, pw, ph, '#2B303A', '#D6CFC1', accentColor, typeof o.photo === 'object' ? o.photo.label : (o.photo === 'silhouette' ? 'NO FREE PHOTO' : 'EXHIBIT A'));
            }
            contentY += ph + innerPad * 0.7;
            contentH -= ph + innerPad * 0.7;
          }
        }

        let cursorY = contentY + 6;
        // Header code + badge row
        if (o.code || o.badge) {
          const eySize = Math.max(11, Math.min(15, ch * 0.034));
          const bw = o.badge ? Math.min(contentW * 0.34, 136) : 0;
          if (o.code) {
            const codeMaxW = o.badge ? Math.max(40, contentW - bw - 14) : contentW;
            text(String(o.code).toUpperCase(), contentX, cursorY + eySize * 0.48, eySize, codeMaxW, accentColor, 700, 'left', 0.07);
          }
          if (o.badge) {
            fillRounded(contentX + contentW - bw, cursorY - 2, bw, eySize * 1.48, rgba(accentColor, 0.14), 3, rgba(accentColor, 0.65), 1);
            text(String(o.badge).toUpperCase(), contentX + contentW - bw * 0.5, cursorY + eySize * 0.66, eySize * 0.8, bw - 14, accentColor, 700, 'center', 0.06);
          }
          cursorY += eySize * 1.9;
        }

        // Title + subtitle
        if (o.title) {
          const titleSize = Math.max(18, Math.min(34, contentW * 0.072, ch * 0.075));
          const titleLines = wrapLines(o.title, contentW, titleSize, 800, 2);
          for (const ln of titleLines) {
            text(ln, contentX, cursorY + titleSize * 0.46, titleSize, contentW, inkColor, 800, 'left');
            cursorY += titleSize * 1.16;
          }
          cursorY += 4;
        }
        if (o.subtitle) {
          const subSize = Math.max(12, Math.min(18, ch * 0.04));
          text(o.subtitle, contentX, cursorY + subSize * 0.4, subSize, contentW, mutedInk, 500, 'left');
          cursorY += subSize * 1.55;
        }

        // Divider hairline
        ctx.strokeStyle = 'rgba(21, 24, 30, 0.18)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(contentX, cursorY);
        ctx.lineTo(contentX + contentW, cursorY);
        ctx.stroke();
        cursorY += Math.max(10, innerPad * 0.45);

        // Structured Key-Value Rows
        const rows = Array.isArray(o.rows) ? o.rows : [];
        const rowSize = Math.max(13, Math.min(19, contentW * 0.042, ch * 0.042));
        const rowStep = rowSize * 1.75;
        const maxRows = Math.max(0, Math.floor((y + ch - innerPad - cursorY) / rowStep));
        for (let i = 0; i < Math.min(rows.length, maxRows); i++) {
          const r = rows[i];
          if (r.highlight) {
            const hlP = clamp(r.highlightProgress ?? Math.max(0, (p - 0.35) / 0.4));
            fillRounded(contentX - 4, cursorY - rowSize * 0.1, (contentW + 8) * hlP, rowSize * 1.25, 'rgba(250, 204, 21, 0.45)', 3);
          }
          text(r.label ?? r.k ?? '', contentX, cursorY + rowSize * 0.48, rowSize * 0.9, contentW * 0.46, mutedInk, 600, 'left');
          text(r.value ?? r.v ?? '', contentX + contentW, cursorY + rowSize * 0.48, rowSize, contentW * 0.52, r.color ?? inkColor, 700, 'right');
          cursorY += rowStep;
        }

        // Redacted skeleton bars (classified censored lines)
        const redCount = Array.isArray(o.redactedLines) ? o.redactedLines.length : (o.redactedLines || 0);
        if (redCount > 0) {
          const weights = Array.isArray(o.redactedLines) ? o.redactedLines : [0.88, 0.64, 0.94, 0.52, 0.78, 0.6];
          const barH = Math.max(9, Math.min(15, ch * 0.032));
          const barGap = barH * 1.68;
          const unredact = clamp(o.unredact ?? 0);
          const rng = mkRng(o.seed ?? 9);
          for (let i = 0; i < redCount && cursorY + barH < y + ch - innerPad * 0.8; i++) {
            const ratio = clamp(weights[i % weights.length] ?? (0.5 + rng() * 0.44), 0.25, 0.96);
            const bw = contentW * ratio;
            const revealShift = clamp(unredact * redCount - i);
            fillRounded(contentX, cursorY, bw, barH, rgba(inkColor, 0.16), 2);
            if (revealShift < 1) {
              fillRounded(contentX + bw * revealShift, cursorY, bw * (1 - revealShift), barH, '#161920', 2);
            }
            cursorY += barGap;
          }
        }
        ctx.restore();
      });
    },

    /* 3. MARKERHIGHLIGHT — nét bút dạ quang vát xéo quét trái -> phải bám sát dòng chữ/dữ liệu. */
    markerHighlight(o = {}) {
      draw(o, (b, c, p) => {
        const ctx = R.ctx;
        const color = o.color ?? '#FACC15';
        const alpha = clamp(o.alpha ?? 0.52);
        const sweep = easeOutCubic(p);
        if (sweep <= 0.005) return;

        const cx = b.x + b.w * 0.5;
        const cy = b.y + b.h * 0.5;
        const angle = o.angle ?? -0.008;
        const slant = Math.min(b.h * 0.28, 10);
        const w = b.w * sweep;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.translate(-cx, -cy);

        if (o.style === 'underline') {
          const uh = Math.max(4, b.h * 0.22);
          ctx.fillStyle = rgba(color, Math.min(0.95, alpha * 1.45));
          ctx.beginPath();
          ctx.moveTo(b.x, b.y + b.h - uh);
          ctx.lineTo(b.x + w, b.y + b.h - uh);
          ctx.lineTo(b.x + Math.max(0, w - slant * 0.6), b.y + b.h);
          ctx.lineTo(b.x, b.y + b.h);
          ctx.closePath();
          ctx.fill();
        } else {
          // Chisel highlighter polygon with natural slanted pen ends and subtle ink edge
          ctx.fillStyle = rgba(color, alpha);
          ctx.beginPath();
          ctx.moveTo(b.x + slant, b.y);
          ctx.lineTo(b.x + Math.max(slant, w), b.y + 1);
          ctx.lineTo(b.x + Math.max(0, w - slant), b.y + b.h);
          ctx.lineTo(b.x, b.y + b.h - 1);
          ctx.closePath();
          ctx.fill();

          // Deeper ink meniscus at top & bottom of stroke
          ctx.strokeStyle = rgba(color, Math.min(0.85, alpha * 1.35));
          ctx.lineWidth = Math.max(1.2, b.h * 0.08);
          ctx.beginPath();
          ctx.moveTo(b.x + slant, b.y + 1);
          ctx.lineTo(b.x + Math.max(slant, w), b.y + 1.5);
          ctx.moveTo(b.x, b.y + b.h - 1);
          ctx.lineTo(b.x + Math.max(0, w - slant), b.y + b.h - 0.5);
          ctx.stroke();
        }
        ctx.restore();
      });
    },

    /* 4. STAMPSLAM — dấu mộc cao su dập mạnh vào hồ sơ với phản hồi giật lực và hiệu ứng hạt mực. */
    stampSlam(o = {}) {
      draw(o, (b, c, p) => {
        if (p <= 0.01) return;
        const ctx = R.ctx;
        const color = o.color ?? (c.accent2 || '#DC2626');
        const label = String(o.text ?? 'CLASSIFIED').toUpperCase();
        const subtext = o.subtext ? String(o.subtext).toUpperCase() : '';
        const angle = o.angle ?? -0.15;

        let scale = 1;
        let alpha = 1;
        if (p < 0.24) {
          const u = p / 0.24;
          scale = lerp(2.15, 0.93, easeInCubic(u));
          alpha = clamp(u * 1.5);
        } else if (p < 0.45) {
          const u = (p - 0.24) / 0.21;
          scale = lerp(0.93, 1.0, easeOutBack(u));
          alpha = 1;
        }

        const cx = b.x + b.w * 0.5;
        const cy = b.y + b.h * 0.5;
        const sw = b.w * 0.84;
        const sh = b.h * 0.72;
        const x = cx - sw * 0.5;
        const y = cy - sh * 0.5;

        ctx.save();
        // Expanding shock wave right at impact (p in 0.24..0.75)
        if (o.impact !== false && p >= 0.22 && p <= 0.78) {
          const u = (p - 0.22) / 0.56;
          const expand = 1 + u * 0.22;
          ctx.strokeStyle = rgba(color, (1 - u) * 0.35);
          ctx.lineWidth = Math.max(1.5, (1 - u) * 4);
          rrPath(ctx, cx - (sw * expand) * 0.5, cy - (sh * expand) * 0.5, sw * expand, sh * expand, 8);
          ctx.stroke();
        }

        ctx.globalAlpha *= alpha;
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.scale(scale, scale);
        ctx.translate(-cx, -cy);

        // Subtle rubber ink wash fill
        ctx.fillStyle = rgba(color, 0.08);
        if (o.variant === 'oval') {
          ctx.beginPath();
          ctx.ellipse?.(cx, cy, sw * 0.5, sh * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          rrPath(ctx, x, y, sw, sh, 8);
          ctx.fill();
        }

        // Bold outer & inner stamp borders
        ctx.strokeStyle = rgba(color, 0.92);
        ctx.lineWidth = Math.max(3, Math.min(sw, sh) * 0.048);
        if (o.variant === 'oval') {
          ctx.beginPath();
          ctx.ellipse?.(cx, cy, sw * 0.5, sh * 0.5, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.lineWidth = Math.max(1.5, ctx.lineWidth * 0.42);
          ctx.beginPath();
          ctx.ellipse?.(cx, cy, sw * 0.44, sh * 0.42, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          rrPath(ctx, x, y, sw, sh, 8);
          ctx.stroke();
          if (o.variant !== 'box') {
            const ins = Math.max(5, Math.min(sw, sh) * 0.07);
            ctx.lineWidth = Math.max(1.4, ctx.lineWidth * 0.42);
            rrPath(ctx, x + ins, y + ins, sw - ins * 2, sh - ins * 2, 5);
            ctx.stroke();
          }
        }

        // Deterministic micro ink-distress flecks over edges (never blocks central text)
        const rng = mkRng(o.seed ?? 3);
        ctx.fillStyle = rgba(color, 0.25);
        for (let i = 0; i < 18; i++) {
          const sx = x + rng() * sw;
          const sy = i % 2 === 0 ? y + rng() * (sh * 0.14) : y + sh - rng() * (sh * 0.14);
          ctx.fillRect(sx, sy, 2 + rng() * 3, 2);
        }

        const mainSize = Math.min(sh * (subtext ? 0.34 : 0.44), sw * 0.16, 48);
        const textY = subtext ? cy - sh * 0.1 : cy;
        text(label, cx, textY, mainSize, sw * 0.76, rgba(color, 0.95), 800, 'center', 0.08);
        if (subtext) {
          text(subtext, cx, cy + sh * 0.21, Math.max(9, mainSize * 0.34), sw * 0.74, rgba(color, 0.85), 700, 'center', 0.08);
        }
        ctx.restore();
      });
    },

    /* 5. SCATTERSLIPS — rải chồng thẻ chứng cứ / shell company / hóa đơn theo quỹ đạo định sẵn và dây nối ghim. */
    scatterSlips(o = {}) {
      draw(o, (b, c, p) => {
        const ctx = R.ctx;
        const items = Array.isArray(o.items) ? o.items : [];
        if (!items.length) return;

        const rng = mkRng(o.seed ?? 7);
        const layout = o.layout ?? 'scatter';
        const narrow = b.w < 460 && layout !== 'fan';
        const cols = layout === 'fan' ? items.length : (narrow ? 1 : Math.max(2, Math.min(3, Math.ceil(Math.sqrt(items.length * 1.4)))));
        const rows = Math.max(1, Math.ceil(items.length / cols));
        const cardW = o.cardWidth ?? (layout === 'fan'
          ? Math.min((b.w * 0.86) / Math.max(1.8, items.length * 0.78), 260)
          : narrow ? Math.min(b.w * 0.82, 290) : Math.min(b.w * 0.38, 280));
        const cardH = o.cardHeight ?? Math.min((b.h * 0.78) / Math.max(1, rows * 0.9), b.h * 0.28, 128);
        const paper = o.cardBg ?? '#ECE6DA';
        const ink = o.inkColor ?? '#161920';
        const muted = o.mutedColor ?? '#5E6470';
        const pinAccent = o.accentColor ?? c.accent2 ?? '#DC2626';

        const points = items.map((item, idx) => {
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          let cx, cy, rot;
          if (layout === 'fan') {
            const u = items.length === 1 ? 0.5 : idx / (items.length - 1);
            cx = b.x + cardW * 0.56 + u * Math.max(10, b.w - cardW * 1.12);
            cy = b.y + b.h * 0.54 - Math.sin(u * Math.PI) * b.h * 0.1;
            rot = (u - 0.5) * 0.28;
          } else if (layout === 'stack') {
            const step = Math.min(18, b.w * 0.03);
            cx = b.x + b.w * 0.5 + (idx - (items.length - 1) * 0.5) * step;
            cy = b.y + b.h * 0.5 + (idx - (items.length - 1) * 0.5) * step * 0.55;
            rot = (rng() - 0.5) * 0.14;
          } else {
            const spanX = Math.max(12, b.w - cardW * 1.12);
            const spanY = Math.max(16, b.h - cardH * 1.16);
            const cellX = cols === 1 ? 0.5 : col / (cols - 1);
            const cellY = rows === 1 ? 0.5 : row / (rows - 1);
            cx = b.x + cardW * 0.56 + cellX * spanX + (rng() - 0.5) * Math.min(34, spanX * 0.32);
            cy = b.y + cardH * 0.58 + cellY * spanY + (rng() - 0.5) * Math.min(20, spanY * 0.14);
            rot = (rng() - 0.5) * 0.16;
          }
          return { item, idx, cx, cy, rot };
        });

        // Optional string links drawn underneath cards
        if (o.pinLinks && points.length > 1) {
          ctx.save();
          ctx.strokeStyle = rgba(pinAccent, 0.72 * p);
          ctx.lineWidth = 2;
          for (let i = 0; i < points.length - 1; i++) {
            const a = points[i];
            const z = points[i + 1];
            const segP = clamp((p - i * 0.08) / 0.35);
            if (segP <= 0) continue;
            ctx.beginPath();
            ctx.moveTo(a.cx, a.cy - cardH * 0.32);
            ctx.lineTo(lerp(a.cx, z.cx, segP), lerp(a.cy - cardH * 0.32, z.cy - cardH * 0.32, segP));
            ctx.stroke();
          }
          ctx.restore();
        }

        const stagger = items.length > 1 ? 0.5 / (items.length - 1) : 0;
        for (const pt of points) {
          const itemP = easeOutCubic(clamp((p - pt.idx * stagger) / 0.45));
          if (itemP <= 0.01) continue;
          const obj = typeof pt.item === 'string' ? { title: pt.item } : (pt.item || {});
          const isHi = o.highlightIndex === pt.idx || obj.highlight;
          const cardAccent = obj.accent ?? (isHi ? pinAccent : (c.accent || '#2563EB'));

          ctx.save();
          ctx.globalAlpha *= itemP;
          const scale = lerp(1.12, 1.0, itemP);
          ctx.translate(pt.cx, pt.cy + (1 - itemP) * 28);
          ctx.rotate(pt.rot);
          ctx.scale(scale, scale);

          const x = -cardW * 0.5;
          const y = -cardH * 0.5;
          fillRounded(x + 5, y + 8, cardW, cardH, 'rgba(4,5,8,0.34)', 6);
          fillRounded(x, y, cardW, cardH, obj.color ?? paper, 6, isHi ? rgba(cardAccent, 0.85) : 'rgba(21,24,30,0.2)', isHi ? 2 : 1);

          // Left accent filing stripe
          fillRounded(x + 1, y + 1, 7, cardH - 2, cardAccent, 4);

          const px = x + 18;
          const pw = cardW - 32;
          if (obj.code || obj.tag) {
            const codeMaxW = obj.value ? pw * 0.52 : pw * 0.92;
            text(String(obj.code || obj.tag).toUpperCase(), px, y + Math.max(20, cardH * 0.22), Math.min(12, cardH * 0.13), codeMaxW, cardAccent, 700, 'left', 0.06);
          }
          if (obj.value) {
            text(obj.value, x + cardW - 14, y + Math.max(20, cardH * 0.22), Math.min(13, cardH * 0.14), pw * 0.42, ink, 700, 'right');
          }
          const tSize = Math.min(19, cardH * 0.21, cardW * 0.085);
          text(obj.title || `DOC #${pt.idx + 1}`, px, y + cardH * 0.58, tSize, pw, ink, 800, 'left');
          if (obj.sub) {
            text(obj.sub, px, y + cardH * 0.82, Math.min(12, cardH * 0.13), pw, muted, 500, 'left');
          }

          if (o.pinLinks || obj.pinned) {
            drawPin(ctx, 0, y + 3, Math.max(4.5, cardH * 0.048), cardAccent, 'tack');
          }
          ctx.restore();
        }
      });
    },

    /* 6. DOCTITLECARD — thẻ tiêu đề tối giản tương phản cao (Noir/Editorial) + câu hỏi mở kết chương. */
    docTitleCard(o = {}) {
      draw(o, (b, c, p) => {
        const ctx = R.ctx;
        const variant = o.variant ?? 'noir';
        const isDark = variant === 'noir' || variant === 'verdict' || luma(o.bg || c.surface || c.paper) < 0.45;
        const bg = o.bg ?? (variant === 'noir' ? '#07080B' : variant === 'verdict' ? '#12080A' : (c.paper || '#F4F1EA'));
        const ink = o.color ?? (isDark ? '#F5F3EE' : (c.ink || '#11151C'));
        const muted = o.mutedColor ?? (isDark ? '#9BA3B4' : (c.muted || '#535B6B'));
        const accent = o.accentColor ?? (variant === 'verdict' ? '#EF4444' : (c.accent || '#FACC15'));
        const align = o.align ?? 'center';
        const padX = Math.max(48, b.w * 0.09);
        const maxW = b.w - padX * 2;
        const anchorX = align === 'center' ? b.x + b.w * 0.5 : b.x + padX;

        ctx.save();
        ctx.fillStyle = bg;
        ctx.fillRect(b.x, b.y, b.w, b.h);

        // Subtle spotlight center glow for noir depth
        if (typeof ctx.createRadialGradient === 'function') {
          const rg = ctx.createRadialGradient(b.x + b.w * 0.5, b.y + b.h * 0.46, 20, b.x + b.w * 0.5, b.y + b.h * 0.5, Math.max(b.w, b.h) * 0.55);
          rg.addColorStop(0, rgba(accent, isDark ? 0.08 : 0.05));
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = rg;
          ctx.fillRect(b.x, b.y, b.w, b.h);
        }

        const kickerSize = Math.max(14, Math.min(22, Math.min(b.w, b.h) * 0.025));
        const titleSize = Math.max(30, Math.min(76, b.w * 0.052, b.h * 0.09));
        const lines = wrapLines(o.title ?? '', maxW, titleSize, 800, 3);
        const qSize = Math.max(18, Math.min(34, titleSize * 0.46));
        const qLines = o.question ? wrapLines(o.question, maxW * 0.9, qSize, 500, 2) : [];

        const lineH = titleSize * 1.15;
        const totalH = (o.kicker ? kickerSize * 2.2 : 0) + lines.length * lineH + 26 + (qLines.length ? qLines.length * qSize * 1.38 + 14 : 0);
        let y = b.y + (b.h - totalH) * 0.5;

        const kP = easeOutCubic(clamp(p / 0.3));
        if (o.kicker) {
          ctx.save();
          ctx.globalAlpha *= kP;
          text(String(o.kicker).toUpperCase(), anchorX, y + kickerSize * 0.4, kickerSize, maxW, accent, 700, align, 0.12);
          ctx.restore();
          y += kickerSize * 2.2;
        }

        const tP = easeOutCubic(clamp((p - 0.08) / 0.42));
        for (let i = 0; i < lines.length; i++) {
          const lnP = easeOutCubic(clamp((tP - i * 0.12) / 0.72));
          ctx.save();
          ctx.globalAlpha *= lnP;
          text(lines[i], anchorX, y + titleSize * 0.5 + (1 - lnP) * 14, titleSize, maxW, ink, 800, align);
          ctx.restore();
          y += lineH;
        }

        // Animated divider bar
        const barP = easeOutCubic(clamp((p - 0.24) / 0.4));
        const barW = Math.min(180, maxW * 0.28) * barP;
        const barX = align === 'center' ? anchorX - barW * 0.5 : anchorX;
        fillRounded(barX, y + 10, barW, 4, accent, 2);
        y += 30;

        if (qLines.length) {
          const qP = easeOutCubic(clamp((p - 0.36) / 0.45));
          ctx.save();
          ctx.globalAlpha *= qP;
          for (const ql of qLines) {
            text(ql, anchorX, y + qSize * 0.5 + (1 - qP) * 10, qSize, maxW * 0.9, muted, 500, align);
            y += qSize * 1.36;
          }
          ctx.restore();
        }

        if (o.source) {
          const sP = clamp((p - 0.5) / 0.4);
          ctx.save();
          ctx.globalAlpha *= sP * 0.72;
          text(o.source, b.x + b.w * 0.5, b.y + b.h - Math.max(32, b.h * 0.055), Math.max(12, kickerSize * 0.85), maxW, muted, 500, 'center', 0.08);
          ctx.restore();
        }
        ctx.restore();
      });
    },

    /* 7. TELEMETRYHUD — lớp định vị vệ tinh / tem hồ sơ / REC ở 4 góc an toàn, không đè chủ thể giữa. */
    telemetryHud(o = {}) {
      draw(o, (b, c, p) => {
        const ctx = R.ctx;
        const padX = Math.max(36, o.pad ?? Math.min(b.w, b.h) * 0.045);
        const padTop = Math.max(54, o.padTop ?? padX * 1.35);
        const isDark = o.tone ? o.tone === 'dark' : (V.__dossierTone === 'dark' || luma(c.surface || c.paper) < 0.45);
        const ink = o.color ?? (isDark ? '#E2E8F0' : (c.ink || '#1E293B'));
        const accent = o.accent ?? c.accent2 ?? '#EF4444';
        const fontSize = Math.max(11, Math.min(16, Math.min(b.w, b.h) * 0.018));
        const enter = easeOutCubic(p);

        ctx.save();
        ctx.globalAlpha *= enter;

        // Corner L-brackets
        if (o.corners !== false) {
          const arm = Math.min(26, Math.min(b.w, b.h) * 0.03);
          const x1 = b.x + padX;
          const y1 = b.y + padTop;
          const x2 = b.x + b.w - padX;
          const y2 = b.y + b.h - padX;
          ctx.strokeStyle = rgba(ink, 0.44);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x1, y1 + arm); ctx.lineTo(x1, y1); ctx.lineTo(x1 + arm, y1);
          ctx.moveTo(x2 - arm, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + arm);
          ctx.moveTo(x1, y2 - arm); ctx.lineTo(x1, y2); ctx.lineTo(x1 + arm, y2);
          ctx.moveTo(x2 - arm, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - arm);
          ctx.stroke();
        }

        const topY = b.y + padTop + fontSize * 0.95;
        const botY = b.y + b.h - padX - fontSize * 0.95;
        let leftX = b.x + padX + 14;

        if (o.live !== false) {
          const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin((o.t ?? 0) * 4.2));
          ctx.fillStyle = rgba(accent, pulse);
          ctx.beginPath();
          ctx.arc(leftX + 5, topY, Math.max(4, fontSize * 0.28), 0, Math.PI * 2);
          ctx.fill();
          leftX += fontSize * 1.1;
        }
        if (o.caseId || o.live !== false) {
          text(String(o.caseId || 'REC · ARCHIVE').toUpperCase(), leftX, topY, fontSize, b.w * 0.38, rgba(ink, 0.92), 700, 'left', 0.08);
        }

        if (o.coords || o.timestamp) {
          const rightStr = [o.coords, o.timestamp].filter(Boolean).join(' · ');
          text(rightStr.toUpperCase(), b.x + b.w - padX - 14, topY, fontSize, b.w * 0.46, rgba(ink, 0.86), 600, 'right', 0.07);
        }

        if (o.label) {
          text(String(o.label).toUpperCase(), b.x + padX + 14, botY, fontSize * 0.92, b.w * 0.48, rgba(ink, 0.78), 600, 'left', 0.08);
        }
        if (o.ticker) {
          text(String(o.ticker).toUpperCase(), b.x + b.w - padX - 14, botY, fontSize * 0.92, b.w * 0.4, accent, 700, 'right', 0.08);
        }
        ctx.restore();
      });
    },
  };
}
