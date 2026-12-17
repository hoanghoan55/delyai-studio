import {frameMedia} from './media-framing.js';
import {recordVisualDiagnostics} from './visual-diagnostics.js';

const clamp01 = v => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
const clampRange = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const easeOutCubic = t => { const p = clamp01(t); return 1 - Math.pow(1 - p, 3); };
const easeInOutCubic = t => { const p = clamp01(t); return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; };

function validNormRect(r) {
  return Boolean(r && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(r[k])) && r.w > 0 && r.h > 0);
}

function tryEventLocalTime(V, eventId) {
  if (!eventId || typeof V?.eventTime !== 'function') return null;
  try {
    const t = V.eventTime(eventId, { local: true });
    return Number.isFinite(t) ? Math.max(0, t) : null;
  } catch {
    return null;
  }
}

function computeSourceCrop(base, cx, cy, zoom, targetRect = null) {
  let z = clampRange(Number(zoom) || 1, 1, 2.2);
  if (validNormRect(targetRect)) {
    const maxSafeZ = 1 / Math.min(1, Math.max(0.45, Math.max(targetRect.w + 0.14, targetRect.h + 0.14)));
    z = Math.min(z, Math.max(1, maxSafeZ));
  }
  if (z <= 1.001) return { ...base };
  const cw = base.w / z;
  const ch = base.h / z;
  const sx = clampRange(cx - cw * 0.5, base.x, base.x + base.w - cw);
  const sy = clampRange(cy - ch * 0.5, base.y, base.y + base.h - ch);
  return { x: sx, y: sy, w: cw, h: ch };
}

function capCameraZoomForTarget(rawZoom, rect, o, V) {
  let z = clampRange(Number(rawZoom) || 1, 1, 2.2);
  if (validNormRect(rect)) {
    const maxSafeZ = 1 / Math.min(1, Math.max(0.45, Math.max(rect.w + 0.14, rect.h + 0.14)));
    z = Math.min(z, Math.max(1, maxSafeZ));
  }
  const isPortraitCanvas = Boolean(V?.R && V.R.W < V.R.H);
  if (o?.frameStyle === 'device-phone') {
    z = Math.min(z, 1.16);
  } else if (isPortraitCanvas) {
    z = Math.min(z, 1.24);
  }
  return z;
}

function lerpCam(a, b, t) {
  const k = clamp01(t);
  return {
    cx: a.cx + (b.cx - a.cx) * k,
    cy: a.cy + (b.cy - a.cy) * k,
    zoom: a.zoom + (b.zoom - a.zoom) * k,
  };
}

function rectOverlapArea(a, b) {
  if (!a || !b) return 0;
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ox * oy;
}

function resolveMediaChoreography({ o, V, kind, sw, sh, baseSourceRect, progress, inter, focusOpt, popoutOpt, cursorOpt, calloutOpt }) {
  const rawSteps = Array.isArray(o.steps) ? o.steps : (Array.isArray(inter?.steps) ? inter.steps : null);
  const validRawSteps = rawSteps ? rawSteps.filter(st => validNormRect(st?.rect || st?.anchor?.rect)) : [];

  if (validRawSteps.length > 0) {
    const explicitSceneDur = Number(o.dur ?? V.R?.sceneDur ?? 0);
    const localT = Number.isFinite(o.t)
      ? Math.max(0, o.t)
      : (Number.isFinite(V.R?.now) && Number.isFinite(V.R?.sceneStart)
        ? Math.max(0, V.R.now - V.R.sceneStart)
        : clamp01(progress) * (explicitSceneDur > 0 ? explicitSceneDur : validRawSteps.length * 1.85 + 0.9));
    const scDur = Math.max(1.8, explicitSceneDur > 0 ? explicitSceneDur : (validRawSteps.length * 1.85 + 0.9));

    const parsed = validRawSteps.map((st, idx) => {
      const rect = st.rect || st.anchor.rect;
      const rawMode = st.mode || st.effect || inter?.mode || 'camera-zoom';
      const mode = kind === 'video' && rawMode === 'spotlight-popout'
        ? (rect.w >= 0.42 ? 'callout' : 'camera-zoom')
        : rawMode;
      const label = String(st.callout || st.label || st.anchor?.label || '').trim();
      const rawZoom = Number.isFinite(st.zoom) ? st.zoom
        : (mode === 'camera-zoom' ? 1.35 : mode === 'spotlight-popout' ? 1.45 : 1.22);
      const zoom = clampRange(rawZoom, 1.05, 2.2);
      const uncappedCamZoom = Number.isFinite(st.cameraZoom)
        ? clampRange(st.cameraZoom, 1, 2.2)
        : (mode === 'camera-zoom' ? zoom : mode === 'cursor-click' ? clampRange(zoom * 0.88, 1.08, 1.45) : 1);
      const camZoom = capCameraZoomForTarget(uncappedCamZoom, rect, o, V);
      const evT = tryEventLocalTime(V, st.eventId);
      const clipIn = Number(o.in) || 0;
      const clipRate = Math.max(0.25, Number(o.rate) || 1);
      const mappedAt = kind === 'video' && Number.isFinite(st.at) ? (st.at - clipIn) / clipRate : null;
      const rawFrom = evT ?? (Number.isFinite(st.from) ? Math.max(0, st.from) : (Number.isFinite(mappedAt) ? Math.max(0.2, mappedAt - 0.55) : null));
      const rawTo = Number.isFinite(st.to) ? st.to : null;
      return { idx, raw: st, rect, mode, label, zoom, camZoom, from: rawFrom, to: rawTo };
    });

    const usableSpan = Math.max(1.2, scDur - 0.85);
    const stepSlot = usableSpan / parsed.length;
    parsed.forEach((st, i) => {
      if (st.from == null) {
        st.from = +(0.32 + i * stepSlot).toFixed(3);
      }
    });
    parsed.sort((a, b) => a.from - b.from || a.idx - b.idx);

    const minStepDur = 0.48;
    const maxVideoStepSpan = kind === 'video' ? 1.45 : Infinity;
    for (let i = 0; i < parsed.length; i++) {
      const st = parsed[i];
      if (i > 0) {
        st.from = Math.max(st.from, parsed[i - 1].from + minStepDur);
      }
    }
    const maxEnd = Math.max(parsed.at(-1).from + minStepDur, scDur - 0.42);
    for (let i = 0; i < parsed.length; i++) {
      const st = parsed[i];
      const nextFrom = i + 1 < parsed.length ? parsed[i + 1].from - 0.04 : maxEnd;
      const fallbackTo = Math.max(st.from + minStepDur, Math.min(nextFrom, st.from + maxVideoStepSpan));
      st.to = st.to != null ? Math.max(st.from + minStepDur, Math.min(nextFrom > st.from + minStepDur ? nextFrom : maxEnd, st.to)) : fallbackTo;
    }

    const fullCam = {
      cx: baseSourceRect.x + baseSourceRect.w * 0.5,
      cy: baseSourceRect.y + baseSourceRect.h * 0.5,
      zoom: 1,
    };
    const camFor = st => ({
      cx: (st.rect.x + st.rect.w * 0.5) * sw,
      cy: (st.rect.y + st.rect.h * 0.5) * sh,
      zoom: st.camZoom,
    });

    let cam = fullCam;
    let activeStep = null;
    let focusEase = 0;
    let cursorState = { moveT: 0, clickT: 0, alpha: 0 };

    if (localT < parsed[0].from) {
      cam = fullCam;
    } else {
      const ai = parsed.findIndex(st => localT >= st.from && localT < st.to);
      if (ai >= 0) {
        const st = parsed[ai];
        const prevCam = ai === 0 ? fullCam : camFor(parsed[ai - 1]);
        const targetCam = camFor(st);
        const span = Math.max(0.45, st.to - st.from);
        const transDur = Math.min(0.55, span * 0.38);
        const elapsed = localT - st.from;
        const remain = st.to - localT;
        cam = lerpCam(prevCam, targetCam, easeInOutCubic(clamp01(elapsed / transDur)));
        const inAlpha = easeOutCubic(clamp01((elapsed - transDur * 0.22) / Math.min(0.32, span * 0.28)));
        const outAlpha = remain < 0.22 ? easeOutCubic(clamp01(remain / 0.22)) : 1;
        focusEase = clamp01(inAlpha * outAlpha);
        activeStep = st;

        const ct = elapsed - transDur * 0.2;
        if (ct > 0) {
          const moveT = easeInOutCubic(clamp01(ct / 0.42));
          const clickT = ct > 0.42 ? clamp01((ct - 0.42) / 0.42) : 0;
          const fadeIn = clamp01(ct / 0.12);
          const fadeOut = 1 - easeInOutCubic(clamp01((ct - Math.max(0.92, span - 0.36)) / 0.32));
          cursorState = { moveT, clickT, alpha: clamp01(fadeIn * fadeOut * outAlpha) };
        }
      } else if (localT >= parsed.at(-1).to) {
        const lastCam = camFor(parsed.at(-1));
        const outroDur = 0.55;
        const exitT = easeInOutCubic(clamp01((localT - parsed.at(-1).to) / outroDur));
        cam = lerpCam(lastCam, fullCam, exitT);
      } else {
        for (let k = 0; k < parsed.length - 1; k++) {
          if (localT >= parsed[k].to && localT < parsed[k + 1].from) {
            const gap = Math.max(0.01, parsed[k + 1].from - parsed[k].to);
            cam = lerpCam(camFor(parsed[k]), camFor(parsed[k + 1]), easeInOutCubic(clamp01((localT - parsed[k].to) / gap)));
            break;
          }
        }
      }
    }

    const activeSourceRect = computeSourceCrop(baseSourceRect, cam.cx, cam.cy, cam.zoom, activeStep?.rect || null);
    const activePopout = activeStep && kind !== 'video'
      ? (popoutOpt && typeof popoutOpt === 'object' ? { ...popoutOpt, rect: activeStep.rect, label: activeStep.label || popoutOpt.label }
        : (activeStep.mode === 'spotlight-popout' || activeStep.raw.popout
          ? { rect: activeStep.rect, label: activeStep.label, scale: activeStep.zoom } : null))
      : null;
    const activeCursor = activeStep
      ? (cursorOpt && typeof cursorOpt === 'object' ? { ...cursorOpt, rect: activeStep.rect }
        : (activeStep.mode === 'cursor-click' || activeStep.raw.cursor ? { rect: activeStep.rect } : null))
      : null;
    const activeCallout = activeStep && activeStep.label && !activePopout
      ? { ...(calloutOpt || {}), text: activeStep.label, rect: activeStep.rect }
      : null;
    const wantSpotlight = activeStep
      ? (activeStep.raw.spotlight != null ? !!activeStep.raw.spotlight : (o.spotlight != null ? !!o.spotlight : true))
      : false;

    return {
      activeSourceRect,
      activeZoom: cam.zoom,
      targetNormRect: activeStep?.rect || null,
      focusEase,
      interProg: focusEase,
      popoutOpt: activePopout,
      cursorOpt: activeCursor,
      calloutOpt: activeCallout,
      wantSpotlight,
      cursorState,
      activeStep,
    };
  }

  // Single-step focus / interaction with backwards-compatible pinned progress OR organic 3-phase envelope
  const targetNormRect = focusOpt?.rect || popoutOpt?.rect || cursorOpt?.rect || calloutOpt?.rect || inter?.anchor?.rect || null;
  const pinnedProg = Number.isFinite(focusOpt?.progress)
    ? focusOpt.progress
    : (Number.isFinite(inter?.progress) ? inter.progress : (!Number.isFinite(o.t) ? progress : null));

  let focusEase = 0;
  let zoomEase = 0;
  let interProg = 0;
  let cursorState = { moveT: 0, clickT: 0, alpha: 0 };

  if (pinnedProg !== null) {
    interProg = clamp01(pinnedProg);
    focusEase = easeOutCubic(interProg);
    zoomEase = easeInOutCubic(interProg);
    cursorState = {
      moveT: easeInOutCubic(clamp01(interProg / 0.55)),
      clickT: interProg > 0.55 ? clamp01((interProg - 0.55) / 0.45) : 0,
      alpha: interProg > 0.02 ? 1 : 0,
    };
  } else {
    const localT = Math.max(0, o.t);
    const scDur = Number(o.dur ?? V.R?.sceneDur ?? 0);
    const evT = tryEventLocalTime(V, inter?.eventId || focusOpt?.eventId);
    const clipIn = Number(o.in) || 0;
    const clipRate = Math.max(0.25, Number(o.rate) || 1);
    const mappedAt = kind === 'video' && Number.isFinite(inter?.at) ? (inter.at - clipIn) / clipRate : null;
    const introHold = evT ?? (Number.isFinite(inter?.from)
      ? Math.max(0, inter.from)
      : (Number.isFinite(mappedAt) ? Math.max(0.15, mappedAt - 0.55) : (scDur >= 3.0 ? 0.25 : 0.12)));
    const enterDur = 0.68;
    const enterP = clamp01((localT - introHold) / enterDur);
    const outroDur = 0.52;
    const effectiveTo = Number.isFinite(inter?.to)
      ? inter.to
      : (kind === 'video' ? Math.min(scDur > 0 ? scDur : Infinity, introHold + enterDur + 0.95) : null);
    const hasOutro = Number.isFinite(effectiveTo) || (scDur >= 3.2 && !(Number.isFinite(inter?.to) && inter.to >= scDur));
    const outroStart = Number.isFinite(effectiveTo)
      ? Math.max(introHold + enterDur + 0.35, effectiveTo - outroDur)
      : Math.max(introHold + enterDur + 0.85, scDur - outroDur);
    const exitP = hasOutro && localT > outroStart ? clamp01((localT - outroStart) / outroDur) : 0;
    const exitFade = 1 - easeInOutCubic(exitP);
    focusEase = clamp01(easeOutCubic(enterP) * exitFade);
    zoomEase = clamp01(easeInOutCubic(enterP) * exitFade);
    interProg = focusEase;

    const ct = localT - (introHold + 0.12);
    if (ct > 0) {
      const moveT = easeInOutCubic(clamp01(ct / 0.48));
      const clickT = ct > 0.48 ? clamp01((ct - 0.48) / 0.44) : 0;
      const fadeIn = clamp01(ct / 0.14);
      const fadeOut = 1 - easeInOutCubic(clamp01((ct - 1.18) / 0.35));
      cursorState = { moveT, clickT, alpha: clamp01(fadeIn * fadeOut * exitFade) };
    }
  }

  let activeZoom = 1;
  let activeSourceRect = { ...baseSourceRect };
  const camZoomVal = typeof o.cameraZoom === 'number'
    ? o.cameraZoom
    : (o.cameraZoom && typeof o.cameraZoom === 'object' ? o.cameraZoom.zoom : null)
      ?? focusOpt?.zoom
      ?? (inter?.mode === 'camera-zoom' || (kind === 'video' && inter?.mode === 'spotlight-popout') ? (inter.zoom || 1.22) : null);
  const camTarget = (o.cameraZoom && typeof o.cameraZoom === 'object' && o.cameraZoom.rect) ? o.cameraZoom.rect : targetNormRect;
  if (Number.isFinite(camZoomVal) && camZoomVal > 1.01 && validNormRect(camTarget)) {
    const cappedTargetZoom = capCameraZoomForTarget(camZoomVal, camTarget, o, V);
    activeZoom = 1 + (cappedTargetZoom - 1) * zoomEase;
    const cx = (camTarget.x + camTarget.w * 0.5) * sw;
    const cy = (camTarget.y + camTarget.h * 0.5) * sh;
    activeSourceRect = computeSourceCrop(baseSourceRect, cx, cy, activeZoom, camTarget);
  }

  const effectivePopoutOpt = kind === 'video' ? null : popoutOpt;
  const fallbackCalloutText = kind === 'video' && !calloutOpt
    ? String(popoutOpt?.label || focusOpt?.label || inter?.callout || inter?.anchor?.label || '').trim()
    : '';
  const effectiveCalloutOpt = calloutOpt || (fallbackCalloutText && targetNormRect ? { text: fallbackCalloutText, rect: targetNormRect } : null);
  const wantSpotlight = o.spotlight != null ? !!o.spotlight : !!(targetNormRect && (focusOpt || popoutOpt || inter));
  return {
    activeSourceRect,
    activeZoom,
    targetNormRect,
    focusEase,
    interProg,
    popoutOpt: effectivePopoutOpt,
    cursorOpt,
    calloutOpt: effectiveCalloutOpt,
    wantSpotlight,
    cursorState,
    activeStep: null,
  };
}

function mapNormalizedRect(r, sw, sh, s, dest) {
  if (!r || !['x', 'y', 'w', 'h'].every(k => Number.isFinite(r[k])) || r.w <= 0 || r.h <= 0) return null;
  const tx = dest.x + ((r.x * sw - s.x) / s.w) * dest.w;
  const ty = dest.y + ((r.y * sh - s.y) / s.h) * dest.h;
  const tw = (r.w * sw / s.w) * dest.w;
  const th = (r.h * sh / s.h) * dest.h;
  const x1 = Math.max(dest.x, Math.min(dest.x + dest.w, tx));
  const y1 = Math.max(dest.y, Math.min(dest.y + dest.h, ty));
  const x2 = Math.max(x1, Math.min(dest.x + dest.w, tx + tw));
  const y2 = Math.max(y1, Math.min(dest.y + dest.h, ty + th));
  if (x2 - x1 < 4 || y2 - y1 < 4) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

function drawCornerBrackets(c, rect, color, len, lineWidth) {
  const { x, y, w, h } = rect;
  const l = Math.min(len, w * 0.35, h * 0.35);
  c.save();
  c.strokeStyle = color;
  c.lineWidth = lineWidth;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x, y + l); c.lineTo(x, y); c.lineTo(x + l, y);
  c.moveTo(x + w - l, y); c.lineTo(x + w, y); c.lineTo(x + w, y + l);
  c.moveTo(x, y + h - l); c.lineTo(x, y + h); c.lineTo(x + l, y + h);
  c.moveTo(x + w - l, y + h); c.lineTo(x + w, y + h); c.lineTo(x + w, y + h - l);
  c.stroke();
  c.restore();
}

function drawVectorCursor(c, x, y, size, scale, accentColor, rippleProgress) {
  c.save();
  if (rippleProgress > 0 && rippleProgress < 1) {
    const r1 = size * (0.5 + rippleProgress * 1.6);
    c.strokeStyle = accentColor;
    c.globalAlpha *= (1 - rippleProgress) * 0.85;
    c.lineWidth = Math.max(1.5, size * 0.1);
    c.beginPath();
    c.arc(x, y, r1, 0, Math.PI * 2);
    c.stroke();
  }
  c.restore();
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.fillStyle = '#FFFFFF';
  c.strokeStyle = '#0F172A';
  c.lineWidth = Math.max(1.5, size * 0.09);
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(0, size * 1.05);
  c.lineTo(size * 0.28, size * 0.82);
  c.lineTo(size * 0.48, size * 1.22);
  c.lineTo(size * 0.66, size * 1.12);
  c.lineTo(size * 0.45, size * 0.72);
  c.lineTo(size * 0.78, size * 0.72);
  c.closePath();
  c.fill();
  c.stroke();
  c.restore();
}

export function roundedPath(c, x, y, w, h, r) {
  const arr = Array.isArray(r) ? r : [r, r, r, r];
  const [tl, tr, br, bl] = arr.map(v => Math.max(0, Math.min(w * 0.5, h * 0.5, Number(v) || 0)));
  c.beginPath();
  c.moveTo(x + tl, y);
  c.lineTo(x + w - tr, y);
  if (tr) c.quadraticCurveTo(x + w, y, x + w, y + tr);
  c.lineTo(x + w, y + h - br);
  if (br) c.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  c.lineTo(x + bl, y + h);
  if (bl) c.quadraticCurveTo(x, y + h, x, y + h - bl);
  c.lineTo(x, y + tl);
  if (tl) c.quadraticCurveTo(x, y, x + tl, y);
  c.closePath();
}

function drawBlurredBackdrop(V, key, kind, mediaRect, mediaTime, palette, o = {}) {
  const c = V.R.ctx;
  const isLiveVideo = kind === 'video' && Boolean(V.media?.video?.liveMode && !V.media?.video?.collecting);
  c.save();
  try {
    c.beginPath();
    c.rect(mediaRect.x, mediaRect.y, mediaRect.w, mediaRect.h);
    c.clip();
    const useCssBlur = !isLiveVideo && typeof c.filter === 'string';
    if (useCssBlur) c.filter = 'blur(22px) brightness(0.42) saturate(1.18)';
    const bgArgs = {
      x: mediaRect.x - 16, y: mediaRect.y - 16,
      w: mediaRect.w + 32, h: mediaRect.h + 32,
      fit: 'cover', alpha: useCssBlur ? 0.92 : 0.22,
      ...(kind === 'video' ? {
        t: mediaTime,
        ...(o.in !== undefined ? { in: o.in } : {}),
        ...(o.out !== undefined ? { out: o.out } : {}),
        ...(o.rate !== undefined ? { rate: o.rate } : {}),
        ...(o.loop !== undefined ? { loop: o.loop } : {}),
      } : {}),
    };
    if (kind === 'image') V.drawImage(key, bgArgs);
    else V.drawVideo(key, bgArgs);
    if (useCssBlur) c.filter = 'none';
    const grad = c.createLinearGradient(mediaRect.x, mediaRect.y, mediaRect.x, mediaRect.y + mediaRect.h);
    grad.addColorStop(0, isLiveVideo ? 'rgba(8, 12, 22, 0.58)' : 'rgba(8, 12, 22, 0.28)');
    grad.addColorStop(1, isLiveVideo ? 'rgba(8, 12, 22, 0.78)' : 'rgba(8, 12, 22, 0.52)');
    c.fillStyle = grad;
    c.fillRect(mediaRect.x, mediaRect.y, mediaRect.w, mediaRect.h);
  } finally { c.restore(); }
}

function drawGlassSheen(c, rect, radius, sheenProg) {
  if (!(sheenProg > 0.02 && sheenProg < 0.98)) return;
  c.save();
  roundedPath(c, rect.x, rect.y, rect.w, rect.h, radius);
  c.clip();
  const sweep = -0.35 + sheenProg * 1.7;
  const x0 = rect.x + rect.w * sweep;
  const g = c.createLinearGradient(x0 - rect.w * 0.22, rect.y, x0 + rect.w * 0.22, rect.y + rect.h);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(rect.x, rect.y, rect.w, rect.h);
  c.restore();
}

function resolveMockupGeometry(mediaRect, frameStyle, sw, sh) {
  const baseRadius = Math.max(8, Math.min(20, Math.round(Math.min(mediaRect.w, mediaRect.h) * 0.028)));
  if (frameStyle === 'device-browser') {
    const chromeH = Math.max(24, Math.min(38, Math.round(mediaRect.h * 0.08)));
    const pad = 2;
    /* A tall page inside a wide browser leaves a thin strip between blurred bars: fit the frame to the page. */
    const sa = sw && sh ? sw / sh : 0;
    const outer = { ...mediaRect };
    if (sa && sa < 1) {
      const innerH = Math.max(20, mediaRect.h - chromeH - pad);
      const innerW = Math.min(Math.max(20, mediaRect.w - pad * 2), innerH * sa);
      outer.w = innerW + pad * 2;
      outer.x = mediaRect.x + (mediaRect.w - outer.w) * 0.5;
    }
    return {
      style: 'device-browser',
      outerRect: outer,
      screenRect: {
        x: outer.x + pad,
        y: outer.y + chromeH,
        w: Math.max(20, outer.w - pad * 2),
        h: Math.max(20, outer.h - chromeH - pad),
      },
      chromeH,
      radius: baseRadius,
      screenRadius: [0, 0, Math.max(4, baseRadius - 2), Math.max(4, baseRadius - 2)],
    };
  }
  if (frameStyle === 'device-phone') {
    const targetAspect = sw && sh && sw / sh < 0.8 ? sw / sh : 9 / 19.2;
    let pw = Math.min(mediaRect.w, mediaRect.h * targetAspect);
    let ph = pw / targetAspect;
    if (ph > mediaRect.h) { ph = mediaRect.h; pw = ph * targetAspect; }
    const bezel = Math.max(8, Math.min(18, Math.round(pw * 0.036)));
    const outerX = mediaRect.x + (mediaRect.w - pw) * 0.5;
    const outerY = mediaRect.y + (mediaRect.h - ph) * 0.5;
    const radius = Math.max(18, Math.round(pw * 0.115));
    const innerR = Math.max(12, radius - bezel * 0.65);
    return {
      style: 'device-phone',
      outerRect: { x: outerX, y: outerY, w: pw, h: ph },
      screenRect: { x: outerX + bezel, y: outerY + bezel, w: Math.max(20, pw - bezel * 2), h: Math.max(20, ph - bezel * 2) },
      bezel,
      radius,
      screenRadius: innerR,
    };
  }
  if (frameStyle === 'perspective-3d') {
    return {
      style: 'perspective-3d',
      outerRect: { ...mediaRect },
      screenRect: { ...mediaRect },
      radius: baseRadius,
      screenRadius: baseRadius,
    };
  }
  return null;
}

export function createMediaKit(V,theme) {
  function drawMedia(key,optsArg={},maybeOpts) {
    let rawOpts = optsArg;
    if (typeof optsArg === 'string') {
      rawOpts = (maybeOpts && typeof maybeOpts === 'object') ? maybeOpts : {};
    } else if (!optsArg || typeof optsArg !== 'object') {
      rawOpts = {};
    }
    const normFrameStyle = ['device-browser', 'device-phone', 'perspective-3d'].includes(rawOpts.frameStyle)
      ? rawOpts.frameStyle
      : (rawOpts.frameStyle === 'browser' || rawOpts.device === 'browser' || rawOpts.frame === 'browser'
          ? 'device-browser'
          : (rawOpts.frameStyle === 'phone' || rawOpts.device === 'phone' || rawOpts.frame === 'phone'
              ? 'device-phone'
              : (['device-browser', 'device-phone', 'perspective-3d'].includes(rawOpts.frame) ? rawOpts.frame : rawOpts.frameStyle)));
    const o = {
      ...rawOpts,
      ...(rawOpts.in === undefined && Number.isFinite(rawOpts.from) ? { in: rawOpts.from } : {}),
      ...(rawOpts.out === undefined && Number.isFinite(rawOpts.to) ? { out: rawOpts.to } : {}),
      ...(normFrameStyle ? { frameStyle: normFrameStyle } : {}),
    };
    const {R}=V,c=R.ctx;
    const inferredKind = V.images.has(key) ? 'image' : (V.media?.video?.layers?.has(key) ? 'video' : 'image');
    const kind = o.kind ?? inferredKind;
    if(!['image','video'].includes(kind))throw new Error('Media kit requires image/video');
    const resource=kind==='image'?V.images.get(key):V.media.video.layers.get(key);
    const sw=resource?.naturalWidth||resource?.video?.videoWidth||resource?.width;
    const sh=resource?.naturalHeight||resource?.video?.videoHeight||resource?.height;
    if(!(sw>0&&sh>0))throw new Error('Media not prepared: '+key);
    const x=o.x??0,y=o.y??0,w=o.w??R.W,h=o.h??R.H,progress=o.progress??1;
    if(![x,y,w,h,progress].every(Number.isFinite)||w<=0||h<=0)throw new Error('Invalid media viewport/progress');
    const screenshot=['screenshot','screen-recording'].includes(o.role),stack=w/h<1.25;
    let mediaRect={x,y,w,h},textRect=null;
    if(o.title||o.credit) {
      const gap=Math.min(w,h)*.04;
      if(stack||o.treatment==='fullbleed'){const rail=Math.min(h*.22,Math.min(w,h)*.28);mediaRect.h-=rail+gap;textRect={x,y:y+mediaRect.h+gap,w,h:rail};}
      else {const rail=w*.3;mediaRect.w-=rail+gap;textRect={x:x+mediaRect.w+gap,y,w:rail,h};}
    }
    const frameStyle = ['device-browser', 'device-phone', 'perspective-3d'].includes(o.frameStyle)
      ? o.frameStyle
      : (o.device === 'browser' ? 'device-browser' : o.device === 'phone' ? 'device-phone' : null);
    const mockup = resolveMockupGeometry(mediaRect, frameStyle, sw, sh);
    const screenBox = mockup ? mockup.screenRect : mediaRect;
    const fit=screenshot&&!o.focalRect?'contain':o.fit||'contain';
    if(!['contain','cover'].includes(fit))throw new Error('Media kit does not stretch images or footage');
    const frame=frameMedia({sourceWidth:sw,sourceHeight:sh,...screenBox,fit,focalPoint:o.focalPoint||{x:o.positionX??.5,y:o.positionY??.5},focalRect:o.focalRect,
      zoom:kind==='image'&&!screenshot&&o.motion==='gentle'?1+.06*Math.max(0,Math.min(1,progress)):1,outputScale:o.outputScale??1});
    const dest=frame.destinationRect,palette=theme(o),alpha=c.globalAlpha*(o.alpha??1);

    // Only image assets support interactive zoom/spotlight/popout/cursor/callout overlays;
    // video assets always play cleanly so in-video text and UI information remain unobstructed.
    const allowInteraction = kind === 'image';
    const inter = allowInteraction && o.interaction && typeof o.interaction === 'object' ? o.interaction : null;
    const focusOpt = allowInteraction && o.focus && typeof o.focus === 'object' ? o.focus : null;
    const popoutOpt = allowInteraction && o.popout && typeof o.popout === 'object' ? o.popout : (allowInteraction && (o.popout === true || focusOpt?.popout || inter?.mode === 'spotlight-popout') ? {} : null);
    const cursorOpt = allowInteraction && o.cursor && typeof o.cursor === 'object' ? o.cursor : (allowInteraction && (o.cursor === true || focusOpt?.cursor || inter?.mode === 'cursor-click') ? {} : null);
    const calloutOpt = allowInteraction ? (typeof o.callout === 'string' ? { text: o.callout } : (o.callout && typeof o.callout === 'object' ? o.callout : null)) : null;
    const choreo = resolveMediaChoreography({
      o: allowInteraction ? o : { ...o, interaction: null, focus: null, spotlight: false, popout: null, cursor: null, callout: null, cameraZoom: null },
      V,
      kind,
      sw,
      sh,
      baseSourceRect: frame.sourceRect,
      progress,
      inter,
      focusOpt,
      popoutOpt,
      cursorOpt,
      calloutOpt,
    });
    const { activeSourceRect, activeZoom, targetNormRect, focusEase } = choreo;

    let focusRect = targetNormRect ? mapNormalizedRect(targetNormRect, sw, sh, activeSourceRect, dest) : null;
    let calloutRect = null, popoutRect = null;
    const mediaTime = kind === 'video' ? (Number.isFinite(o.t) ? o.t : Math.max(0, (V.R?.now ?? 0) - (V.R?.sceneStart ?? 0))) : o.t;

    if (kind === 'video' && o.preserveAudio && resource?.file) {
      if (!(V.audioClipCues instanceof Map)) V.audioClipCues = new Map();
      const scStart = Number(V.R?.sceneStart ?? 0);
      const rate = Math.max(0.5, Math.min(4, Number(o.rate || 1)));
      const clipIn = Math.max(0, Number(o.in || 0));
      const rawOut = Number.isFinite(o.out) ? Number(o.out) : Number(resource.duration || 0);
      const clipOut = Math.max(clipIn + 0.1, rawOut || (clipIn + 1));
      const scDur = Number(V.R?.sceneDur || 0) || Math.max(0.2, (clipOut - clipIn) / rate);
      const audioDb = Number.isFinite(o.audioDb) ? Math.max(-30, Math.min(6, Number(o.audioDb))) : -6;
      const cueId = `${scStart.toFixed(3)}|${resource.file}`;
      if (!V.audioClipCues.has(cueId)) {
        V.audioClipCues.set(cueId, {
          key,
          file: resource.file,
          timelineStart: scStart,
          timelineDur: scDur,
          clipIn,
          clipOut,
          rate,
          loop: Boolean(o.loop),
          audioDb,
        });
      }
    }

    const aspectMismatch = Math.max((sw / sh) / (screenBox.w / Math.max(1, screenBox.h)), (screenBox.w / Math.max(1, screenBox.h)) / (sw / sh));
    const wantBlurBackdrop = o.backdrop === 'blur' || (o.backdrop !== false && fit === 'contain' && aspectMismatch > 1.35 && (mockup || o.treatment === 'editorial'));

    c.save();try {
      // Inner transform scope for card + screen + chrome + on-card overlays (keeps caption rail crisp outside)
      c.save();
      try {
        let tiltDamp = 1;
        if (mockup) {
          const reveal = easeOutCubic(clamp01(progress));
          if (mockup.style === 'perspective-3d') {
            const cx = mockup.outerRect.x + mockup.outerRect.w * 0.5;
            const cy = mockup.outerRect.y + mockup.outerRect.h * 0.5;
            const t3d = Number.isFinite(o.t) ? o.t : progress * 2.4;
            tiltDamp = clamp01((1.45 - activeZoom) / 0.35);
            const tiltX = (-0.022 + 0.012 * Math.sin(t3d * 0.85)) * tiltDamp;
            const tiltY = (0.014 * Math.cos(t3d * 0.65)) * tiltDamp;
            const floatY = Math.sin(t3d * 1.15) * Math.min(6, mockup.outerRect.h * 0.008) * tiltDamp + (1 - reveal) * Math.min(28, mockup.outerRect.h * 0.05);
            const scX = (0.94 + 0.06 * reveal) * (1 - Math.abs(tiltX) * 0.45);
            const scY = (0.94 + 0.06 * reveal) * (1 - Math.abs(tiltY) * 0.35);
            c.translate(cx, cy + floatY);
            if (typeof c.transform === 'function') c.transform(scX, tiltY, tiltX, scY, 0, 0);
            else c.scale(scX, scY);
            c.translate(-cx, -cy);
          }

          // Ambient floor glow & directional shadow + extruded physical bevel slab for perspective-3d
          c.save();
          if (mockup.style === 'perspective-3d') {
            const glow = c.createRadialGradient(
              mockup.outerRect.x + mockup.outerRect.w * 0.5,
              mockup.outerRect.y + mockup.outerRect.h * 0.5,
              mockup.outerRect.w * 0.1,
              mockup.outerRect.x + mockup.outerRect.w * 0.5,
              mockup.outerRect.y + mockup.outerRect.h * 0.5,
              Math.max(mockup.outerRect.w, mockup.outerRect.h) * 0.72
            );
            glow.addColorStop(0, /^#[0-9a-f]{6}$/i.test(palette.accent || '') ? `${palette.accent}26` : 'rgba(56,189,248,0.16)');
            glow.addColorStop(1, 'rgba(0,0,0,0)');
            c.fillStyle = glow;
            c.fillRect(mockup.outerRect.x - 40, mockup.outerRect.y - 40, mockup.outerRect.w + 80, mockup.outerRect.h + 80);

            const bevelScale = Math.max(0.35, tiltDamp);
            const bevelDx = Math.max(4, mockup.outerRect.w * 0.007) * bevelScale;
            const bevelDy = Math.max(5, mockup.outerRect.h * 0.009) * bevelScale;
            c.save();
            c.shadowColor = 'rgba(2, 6, 23, 0.56)';
            c.shadowBlur = Math.max(18, Math.min(40, mockup.outerRect.w * 0.042));
            c.shadowOffsetX = bevelDx * 1.4;
            c.shadowOffsetY = bevelDy * 1.8;
            const rimGrad = c.createLinearGradient(
              mockup.outerRect.x - bevelDx,
              mockup.outerRect.y + bevelDy,
              mockup.outerRect.x + mockup.outerRect.w,
              mockup.outerRect.y + mockup.outerRect.h + bevelDy
            );
            rimGrad.addColorStop(0, '#334155');
            rimGrad.addColorStop(0.5, '#1E293B');
            rimGrad.addColorStop(1, '#0F172A');
            c.fillStyle = rimGrad;
            roundedPath(
              c,
              mockup.outerRect.x - bevelDx,
              mockup.outerRect.y + bevelDy,
              mockup.outerRect.w,
              mockup.outerRect.h,
              mockup.radius
            );
            c.fill();
            c.restore();
          }
          c.shadowColor = 'rgba(2, 6, 23, 0.52)';
          c.shadowBlur = Math.max(14, Math.min(34, mockup.outerRect.w * 0.035));
          c.shadowOffsetY = Math.max(6, Math.min(18, mockup.outerRect.h * 0.025));
          c.fillStyle = mockup.style === 'device-phone' ? '#0B0F1A' : '#111827';
          roundedPath(c, mockup.outerRect.x, mockup.outerRect.y, mockup.outerRect.w, mockup.outerRect.h, mockup.radius);
          c.fill();
          c.restore();
        } else if (o.treatment === 'editorial') {
          c.fillStyle = palette.surface;
          c.fillRect(mediaRect.x, mediaRect.y, mediaRect.w, mediaRect.h);
        }

        // Inner clipped media viewport (also clips Spotlight dimming + corner brackets so bezels stay untouched)
        c.save();
        if (mockup) {
          roundedPath(c, mockup.screenRect.x, mockup.screenRect.y, mockup.screenRect.w, mockup.screenRect.h, mockup.screenRadius);
          c.clip();
        } else {
          c.beginPath();
          c.rect(dest.x, dest.y, dest.w, dest.h);
          c.clip();
        }
        if (wantBlurBackdrop) {
          drawBlurredBackdrop(V, key, kind, screenBox, mediaTime, palette, o);
        } else if (mockup) {
          c.fillStyle = palette.surface || '#0F172A';
          c.fillRect(screenBox.x, screenBox.y, screenBox.w, screenBox.h);
        }

        const args={...o,...dest,sourceRect:activeSourceRect,fit:'stretch',...(kind==='video'?{t:mediaTime}:{})};
        if(kind==='image')V.drawImage(key,args);else V.drawVideo(key,args);V.used('kit:media');

        // 1. Spotlight dimming & HUD focus frame clipped strictly inside screenBox / dest
        if (focusRect && choreo.wantSpotlight && focusEase > 0.01) {
          const clipBox = mockup ? mockup.screenRect : dest;
          const dimAlpha = (typeof o.spotlight === 'object' && Number.isFinite(o.spotlight.opacity) ? o.spotlight.opacity : 0.48) * focusEase;
          c.save();
          c.fillStyle = `rgba(8, 12, 20, ${dimAlpha.toFixed(3)})`;
          if (focusRect.y > clipBox.y) c.fillRect(clipBox.x, clipBox.y, clipBox.w, focusRect.y - clipBox.y);
          const fy2 = focusRect.y + focusRect.h;
          if (fy2 < clipBox.y + clipBox.h) c.fillRect(clipBox.x, fy2, clipBox.w, clipBox.y + clipBox.h - fy2);
          if (focusRect.x > clipBox.x) c.fillRect(clipBox.x, focusRect.y, focusRect.x - clipBox.x, focusRect.h);
          const fx2 = focusRect.x + focusRect.w;
          if (fx2 < clipBox.x + clipBox.w) c.fillRect(fx2, focusRect.y, clipBox.x + clipBox.w - fx2, focusRect.h);
          c.strokeStyle = palette.accent;
          c.lineWidth = Math.max(2, Math.min(dest.w, dest.h) * 0.004);
          c.strokeRect(focusRect.x, focusRect.y, focusRect.w, focusRect.h);
          drawCornerBrackets(c, {
            x: Math.max(clipBox.x, focusRect.x - 4),
            y: Math.max(clipBox.y, focusRect.y - 4),
            w: Math.min(clipBox.x + clipBox.w - Math.max(clipBox.x, focusRect.x - 4), focusRect.w + 8),
            h: Math.min(clipBox.y + clipBox.h - Math.max(clipBox.y, focusRect.y - 4), focusRect.h + 8)
          }, palette.accent2 || palette.accent, Math.min(dest.w, dest.h) * 0.035, Math.max(2.5, Math.min(dest.w, dest.h) * 0.005));
          c.restore();
        }
        c.restore();

        // Mockup chrome overlays (macOS browser header / iPhone bezel & dynamic island / glass border & sheen)
        if (mockup?.style === 'device-browser') {
          const { outerRect, chromeH, radius } = mockup;
          c.save();
          roundedPath(c, outerRect.x, outerRect.y, outerRect.w, chromeH, [radius, radius, 0, 0]);
          c.fillStyle = '#1E293B';
          c.fill();
          const dotR = Math.max(3.5, Math.min(5.5, chromeH * 0.16));
          const dotY = outerRect.y + chromeH * 0.5;
          const dotStart = outerRect.x + Math.max(14, chromeH * 0.55);
          ['#FF5F56', '#FFBD2E', '#27C93F'].forEach((col, di) => {
            c.fillStyle = col;
            c.beginPath();
            c.arc(dotStart + di * (dotR * 3.1), dotY, dotR, 0, Math.PI * 2);
            c.fill();
          });
          const pillW = Math.max(80, Math.min(outerRect.w * 0.44, 340));
          const pillH = Math.max(14, chromeH * 0.56);
          const pillX = outerRect.x + (outerRect.w - pillW) * 0.5;
          const pillY = outerRect.y + (chromeH - pillH) * 0.5;
          roundedPath(c, pillX, pillY, pillW, pillH, pillH * 0.5);
          c.fillStyle = 'rgba(15, 23, 42, 0.72)';
          c.fill();
          const labelTxt = String(o.chromeUrl || o.deviceTitle || o.title || 'preview.app').slice(0, 38);
          if (pillW > 90) {
            R.txt(labelTxt, pillX + pillW * 0.5, pillY + pillH * 0.53, Math.max(9, pillH * 0.56), 'rgba(226, 232, 240, 0.75)', alpha, 500, 'center');
          }
          c.strokeStyle = 'rgba(255, 255, 255, 0.12)';
          c.lineWidth = 1.2;
          roundedPath(c, outerRect.x, outerRect.y, outerRect.w, outerRect.h, radius);
          c.stroke();
          c.restore();
        } else if (mockup?.style === 'device-phone') {
          const { outerRect, radius, bezel } = mockup;
          c.save();
          c.strokeStyle = 'rgba(255, 255, 255, 0.22)';
          c.lineWidth = 2;
          roundedPath(c, outerRect.x, outerRect.y, outerRect.w, outerRect.h, radius);
          c.stroke();
          const islandW = Math.max(44, outerRect.w * 0.28);
          const islandH = Math.max(10, Math.min(18, bezel * 1.15));
          const ix = outerRect.x + (outerRect.w - islandW) * 0.5;
          const iy = outerRect.y + bezel + Math.max(5, outerRect.h * 0.015);
          roundedPath(c, ix, iy, islandW, islandH, islandH * 0.5);
          c.fillStyle = '#020617';
          c.fill();
          c.restore();
        } else if (mockup?.style === 'perspective-3d') {
          c.save();
          c.strokeStyle = 'rgba(255, 255, 255, 0.24)';
          c.lineWidth = 1.6;
          roundedPath(c, mockup.outerRect.x, mockup.outerRect.y, mockup.outerRect.w, mockup.outerRect.h, mockup.radius);
          c.stroke();
          // Subtle top-left glass catchlight
          c.strokeStyle = 'rgba(255, 255, 255, 0.34)';
          c.lineWidth = 1.2;
          c.beginPath();
          c.moveTo(mockup.outerRect.x + mockup.radius, mockup.outerRect.y + 1);
          c.lineTo(mockup.outerRect.x + mockup.outerRect.w * 0.68, mockup.outerRect.y + 1);
          c.stroke();
          c.restore();
        } else if (o.treatment === 'editorial') {
          c.strokeStyle = palette.border;
          c.lineWidth = 1;
          c.strokeRect(mediaRect.x, mediaRect.y, mediaRect.w, mediaRect.h);
        }

        if (mockup && o.sheen !== false) {
          const sheenT = clamp01(((Number.isFinite(o.t) ? o.t : progress) - 0.12) / 0.75);
          drawGlassSheen(c, mockup.screenRect, mockup.screenRadius, sheenT);
        }

        // Active bottom subtitle safe zone when PROJECT.captions is enabled
        const capCfg = V.projectData?.captions ?? R.__P?.captions;
        const hasCaptions = Boolean(capCfg && !o._insideCompare && (R.clock?.vo?.length || V.projectData?.VO?.length || capCfg === true || typeof capCfg === 'object'));
        const capY = Number(capCfg?.y) || 0.9;
        const subBandRect = hasCaptions
          ? { x: R.W * 0.08, y: R.H * Math.max(0.76, capY - 0.08), w: R.W * 0.84, h: R.H * 0.14 }
          : null;

        // 2. Pop-out Magnifier Card (drawn AFTER chrome so it floats cleanly above bezels, placed to avoid overlapping focusRect & subtitle band)
        let activePopout = choreo.popoutOpt;
        if (focusRect && activePopout && targetNormRect && focusEase > 0.05) {
          const scale = clampRange(Number.isFinite(activePopout.scale) ? activePopout.scale : (choreo.activeStep?.zoom || inter?.zoom || 1.45), 1.2, 1.85);
          const maxPopW = dest.w * 0.46, maxPopH = dest.h * 0.46;
          let pw = Math.min(maxPopW, Math.max(dest.w * 0.24, focusRect.w * scale));
          let ph = Math.min(maxPopH, Math.max(dest.h * 0.18, focusRect.h * scale));
          const srcAspect = (targetNormRect.w * sw) / Math.max(1, targetNormRect.h * sh);
          if (pw / ph > srcAspect) pw = ph * srcAspect; else ph = pw / srcAspect;
          const gap = Math.min(dest.w, dest.h) * 0.032;
          const safeMargin = Math.max(12, Math.min(R.W, R.H) * 0.025);
          const bleedX = Math.max(gap, R.W * 0.06);
          const bleedY = Math.max(gap, R.H * 0.05);
          const boundMinX = Math.max(safeMargin, Math.min(dest.x - bleedX, mockup ? mockup.outerRect.x - bleedX * 0.6 : dest.x));
          const boundMaxX = Math.min(R.W - safeMargin, Math.max(dest.x + dest.w + bleedX, mockup ? mockup.outerRect.x + mockup.outerRect.w + bleedX * 0.6 : dest.x + dest.w));
          const boundMinY = Math.max(safeMargin, Math.min(dest.y - bleedY, mockup ? mockup.outerRect.y : dest.y));
          const boundMaxY = Math.min(R.H - safeMargin, Math.max(dest.y + dest.h + bleedY, mockup ? mockup.outerRect.y + mockup.outerRect.h : dest.y + dest.h));
          const clampX = vx => clampRange(vx, boundMinX, Math.max(boundMinX, boundMaxX - pw));
          const clampY = vy => clampRange(vy, boundMinY, Math.max(boundMinY, boundMaxY - ph));

          const candidates = [
            { side: 'right', x: clampX(focusRect.x + focusRect.w + gap), y: clampY(focusRect.y + (focusRect.h - ph) * 0.5) },
            { side: 'left', x: clampX(focusRect.x - pw - gap), y: clampY(focusRect.y + (focusRect.h - ph) * 0.5) },
            { side: 'bottom', x: clampX(focusRect.x + (focusRect.w - pw) * 0.5), y: clampY(focusRect.y + focusRect.h + gap) },
            { side: 'top', x: clampX(focusRect.x + (focusRect.w - pw) * 0.5), y: clampY(focusRect.y - ph - gap) },
          ];
          const preferredSide = activePopout.side;
          let best = candidates[0], bestScore = Infinity, bestOvFocus = Infinity;
          for (const cand of candidates) {
            const cRect = { x: cand.x, y: cand.y, w: pw, h: ph };
            const ovFocus = rectOverlapArea(cRect, focusRect);
            const ovText = textRect ? rectOverlapArea(cRect, textRect) : 0;
            const ovSub = subBandRect ? rectOverlapArea(cRect, subBandRect) : 0;
            const overhang = Math.max(0, cRect.w * cRect.h - rectOverlapArea(cRect, dest));
            const sideBias = preferredSide && cand.side === preferredSide ? -25 : 0;
            const score = ovFocus * 1000 + ovText * 800 + ovSub * 900 + overhang * 0.35 + sideBias;
            if (score < bestScore) { bestScore = score; best = cand; bestOvFocus = ovFocus; }
          }

          if (bestOvFocus > Math.min(pw * ph, focusRect.w * focusRect.h) * 0.1) {
            activePopout = null;
          } else {
            const animScale = 0.86 + 0.14 * focusEase;
            const aw = pw * animScale, ah = ph * animScale;
            const ax = best.x + (pw - aw) * 0.5, ay = best.y + (ph - ah) * 0.5;
            popoutRect = { x: ax, y: ay, w: aw, h: ah };

            c.save();
            c.globalAlpha = alpha * focusEase;
            const startX = best.side === 'right' ? focusRect.x + focusRect.w
              : best.side === 'left' ? focusRect.x
              : focusRect.x + focusRect.w * 0.5;
            const startY = best.side === 'bottom' ? focusRect.y + focusRect.h
              : best.side === 'top' ? focusRect.y
              : focusRect.y + focusRect.h * 0.5;
            const endX = best.side === 'right' ? ax
              : best.side === 'left' ? ax + aw
              : ax + aw * 0.5;
            const endY = best.side === 'bottom' ? ay
              : best.side === 'top' ? ay + ah
              : ay + ah * 0.5;
            c.strokeStyle = palette.accent;
            c.lineWidth = 2;
            c.beginPath();
            c.moveTo(startX, startY);
            c.lineTo(endX, endY);
            c.stroke();
            c.fillStyle = palette.accent;
            c.beginPath();
            c.arc(startX, startY, 4, 0, Math.PI * 2);
            c.fill();

            const popR = Math.max(6, Math.min(12, Math.min(aw, ah) * 0.06));
            c.save();
            c.shadowColor = 'rgba(2, 6, 23, 0.58)';
            c.shadowBlur = 18;
            c.shadowOffsetY = 8;
            c.fillStyle = '#0F172A';
            roundedPath(c, ax - 3, ay - 3, aw + 6, ah + 6, popR + 2);
            c.fill();
            c.restore();

            const cropSource = {
              x: Math.max(0, targetNormRect.x * sw),
              y: Math.max(0, targetNormRect.y * sh),
              w: Math.min(sw, targetNormRect.w * sw),
              h: Math.min(sh, targetNormRect.h * sh)
            };
            c.save();
            roundedPath(c, ax, ay, aw, ah, popR);
            c.clip();
            const popArgs = { ...o, x: ax, y: ay, w: aw, h: ah, sourceRect: cropSource, fit: 'stretch', ...(kind === 'video' ? { t: mediaTime } : {}) };
            if (kind === 'image') V.drawImage(key, popArgs); else V.drawVideo(key, popArgs);
            c.restore();

            c.strokeStyle = palette.accent;
            c.lineWidth = 2.4;
            roundedPath(c, ax - 1, ay - 1, aw + 2, ah + 2, popR);
            c.stroke();

            const popLabel = String(activePopout.label || focusOpt?.label || inter?.callout || inter?.anchor?.label || '').trim();
            if (popLabel) {
              const badgeFs = Math.max(11, Math.min(R.W, R.H) * 0.022);
              c.font = `600 ${badgeFs}px "${V.projectData?.font || 'sans-serif'}"`;
              const maxLabelW = Math.max(40, aw - 12);
              const fitted = typeof R.fit === 'function' ? R.fit(popLabel, badgeFs, maxLabelW, 600) : badgeFs;
              const bh = fitted * 1.65;
              const by = ay >= boundMinY + bh + 6 ? ay - bh - 5 : ay + ah + 5;
              c.fillStyle = palette.accent;
              roundedPath(c, ax, by, aw, bh, Math.min(8, bh * 0.35));
              c.fill();
              R.txt(popLabel, ax + 10, by + bh * 0.54, fitted, '#0F172A', alpha * focusEase, 700, 'left');
            }
            c.restore();
          }
        }

        // 3. Callout badge with leader line (when callout or focus label is given without popout)
        const activeCallout = choreo.calloutOpt;
        const calloutText = String(activeCallout?.text || activeCallout?.label || (!activePopout && (choreo.popoutOpt?.label || choreo.activeStep?.label || focusOpt?.label || inter?.callout || inter?.anchor?.label)) || '').trim();
        if (calloutText && focusRect && focusEase > 0.05) {
          const cfs = Math.max(12, Math.min(R.W, R.H) * 0.025);
          const padX = cfs * 0.85;
          const maxCw = Math.min(dest.w * 0.58, Math.max(96, dest.w - 20));
          const fittedFs = typeof R.fit === 'function' ? R.fit(calloutText, cfs, maxCw - padX * 2.2, 600) : cfs;
          c.font = `600 ${fittedFs}px "${V.projectData?.font || 'sans-serif'}"`;
          const tw = Math.min(maxCw - padX * 2, c.measureText(calloutText).width * 1.08);
          const boxW = tw + padX * 2.2, boxH = fittedFs * 1.85;
          const gap = Math.min(dest.w, dest.h) * 0.028;
          const bottomLimit = subBandRect ? Math.min(dest.y + dest.h, subBandRect.y - 4) : dest.y + dest.h;
          const preferSide = activeCallout?.side
            || (focusRect.y - boxH - gap >= dest.y ? 'top'
              : (focusRect.y + focusRect.h + gap + boxH <= bottomLimit ? 'bottom'
                : (focusRect.x + focusRect.w + gap + boxW <= dest.x + dest.w ? 'right' : 'left')));
          let cx = focusRect.x + (focusRect.w - boxW) * 0.5;
          let cy = preferSide === 'top' ? focusRect.y - boxH - gap : focusRect.y + focusRect.h + gap;
          if (preferSide === 'right') { cx = focusRect.x + focusRect.w + gap; cy = focusRect.y + (focusRect.h - boxH) * 0.5; }
          else if (preferSide === 'left') { cx = focusRect.x - boxW - gap; cy = focusRect.y + (focusRect.h - boxH) * 0.5; }
          cx = clampRange(cx, dest.x + 6, Math.max(dest.x + 6, dest.x + dest.w - boxW - 6));
          cy = clampRange(cy, dest.y + 6, Math.max(dest.y + 6, dest.y + dest.h - boxH - 6));
          calloutRect = { x: cx, y: cy, w: boxW, h: boxH };

          c.save();
          c.globalAlpha = alpha * focusEase;
          const anchorX = clampRange(cx + boxW * 0.5, focusRect.x, focusRect.x + focusRect.w);
          const anchorY = cy + boxH * 0.5 < focusRect.y + focusRect.h * 0.5 ? focusRect.y : focusRect.y + focusRect.h;
          c.strokeStyle = palette.accent;
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(anchorX, anchorY);
          c.lineTo(cx + boxW * 0.5, cy + (cy < focusRect.y ? boxH : 0));
          c.stroke();
          roundedPath(c, cx, cy, boxW, boxH, 8);
          c.fillStyle = '#0F172A';
          c.fill();
          c.strokeStyle = palette.accent;
          c.lineWidth = 1.8;
          c.stroke();
          R.txt(calloutText, cx + boxW * 0.5, cy + boxH * 0.54, fittedFs, '#F8FAFC', alpha * focusEase, 600, 'center');
          c.restore();
        }

        // 4. Animated Cursor & Click Ripple with natural fade-out after click
        if (choreo.cursorOpt && focusRect && choreo.cursorState.alpha > 0.01) {
          const tx = focusRect.x + focusRect.w * 0.5;
          const ty = focusRect.y + focusRect.h * 0.5;
          const sx = clampRange(tx + dest.w * 0.18, dest.x + 16, Math.max(dest.x + 16, dest.x + dest.w - 16));
          const sy = clampRange(ty + dest.h * 0.18, dest.y + 16, Math.max(dest.y + 16, dest.y + dest.h - 16));
          const curX = sx + (tx - sx) * choreo.cursorState.moveT;
          const curY = sy + (ty - sy) * choreo.cursorState.moveT;
          const clickT = choreo.cursorState.clickT;
          const clickScale = clickT > 0 && clickT < 0.5 ? 1 - 0.16 * Math.sin(clickT * 2 * Math.PI) : 1;
          const cursorSize = Math.max(16, Math.min(dest.w, dest.h) * 0.042);
          c.save();
          c.globalAlpha = alpha * choreo.cursorState.alpha;
          drawVectorCursor(c, curX, curY, cursorSize, clickScale, palette.accent, clickT);
          c.restore();
        }

        // Recorded coordinates are valid only during this action's brief hold, never during another scroll.
        if(allowInteraction&&kind==='video'&&Array.isArray(o.actions)) {
          const sourceTime=V.media.video.sourceTime(resource,{...o,t:mediaTime}),current=o.actions.filter(a=>a.at<=sourceTime).at(-1);
          if(current?.rect&&current.kind==='tab'&&sourceTime-current.at<=.45){
            const r=current.rect,s=activeSourceRect;
            const target={x:dest.x+(r.x*sw-s.x)/s.w*dest.w,y:dest.y+(r.y*sh-s.y)/s.h*dest.h,w:r.w*sw/s.w*dest.w,h:r.h*sh/s.h*dest.h};
            if(target.x>=dest.x&&target.y>=dest.y&&target.x+target.w<=dest.x+dest.w&&target.y+target.h<=dest.y+dest.h){
              c.strokeStyle=palette.accent;c.lineWidth=3;c.strokeRect(target.x,target.y,target.w,target.h);
              const dt = clamp01((sourceTime - current.at) / 0.45);
              const cursorSize = Math.max(15, Math.min(dest.w, dest.h) * 0.038);
              drawVectorCursor(c, target.x + target.w * 0.5, target.y + target.h * 0.5, cursorSize, dt < 0.35 ? 0.88 : 1, palette.accent, dt);
              if (!focusRect) focusRect = target;
            }
          }
        }

        // Phase 3 layout & collision diagnostics for validator / repair feedback
        if (!o._insideCompare) {
          const canvasArea = Math.max(1, R.W * R.H);
          if (screenshot && (mediaRect.w * mediaRect.h) / canvasArea < 0.25) {
            frame.diagnostics.push({
              code: 'media-hero-too-small',
              rect: mediaRect,
              message: 'UI screenshot/screen-recording occupies <25% of frame; enlarge mediaRect so product details stay readable.',
            });
          }
          if (subBandRect) {
            for (const [ovName, ovRect] of [['popout', popoutRect], ['callout', calloutRect]]) {
              if (ovRect && rectOverlapArea(ovRect, subBandRect) > ovRect.w * ovRect.h * 0.15) {
                frame.diagnostics.push({
                  code: 'media-caption-collision',
                  rect: ovRect,
                  message: `Media ${ovName} overlaps the bottom subtitle band; move mediaRect higher or place ${ovName} on top/left/right.`,
                });
              }
            }
          }
          if (calloutRect && focusRect && rectOverlapArea(calloutRect, focusRect) > focusRect.w * focusRect.h * 0.22) {
            frame.diagnostics.push({
              code: 'media-overlay-overlap',
              rect: calloutRect,
              message: 'Media callout badge overlaps focusRect; enlarge mediaRect or place callout on an open side.',
            });
          }
        }
      } finally { c.restore(); }

      if(textRect){
        const captionInk = o.theme?.ink || '#F8FAFC';
        const fs=Math.min(R.W,R.H)*.038,pad=Math.min(w,h)*.025;
        const text=String(o.title||''),words=text.split(/\s+/),rows=[];let row='';c.font=`650 ${fs}px "${V.projectData?.font||'sans-serif'}"`;
        for(const word of words){const next=row?row+' '+word:word;if(c.measureText(next).width>textRect.w&&row){rows.push(row);row=word;}else row=next;}if(row)rows.push(row);
        const available=Math.max(1,Math.floor((textRect.h-pad-(o.credit?fs*1.7:0))/(fs*1.35)));
        if(rows.length>available)frame.diagnostics.push({code:'ui-content-overflow',rect:textRect,message:'Media caption is too long for this region.'});
        const maxW = Math.max(20, textRect.w - pad);
        rows.slice(0,available).forEach((s,i)=>{
          const fittedFs = typeof R.fit === 'function' ? R.fit(s, fs, maxW, 650) : fs;
          R.txt(s,textRect.x,textRect.y+pad+fs*(.7+i*1.35),fittedFs,captionInk,alpha,650,'left');
        });
        if(o.credit){
          const creditFs = fs * .65;
          const fittedCreditFs = typeof R.fit === 'function' ? R.fit(String(o.credit), creditFs, maxW, 400) : creditFs;
          R.txt(String(o.credit).slice(0,100),textRect.x,textRect.y+textRect.h-fs*.5,fittedCreditFs,captionInk,alpha,400,'left');
        }
      }
    }finally{c.restore();}
    const diagnostics=frame.diagnostics.map(d=>({...d,key}));recordVisualDiagnostics(V,diagnostics);
    return {mediaRect,textRect,focusRect,calloutRect,popoutRect,sourceRect:activeSourceRect,zoom:activeZoom,diagnostics};
  }
  function interactMedia(key, o = {}) {
    const inferredKind = o.kind ?? (V.images.has(key) ? 'image' : (V.media?.video?.layers?.has(key) ? 'video' : 'image'));
    return drawMedia(key, inferredKind === 'video' ? o : { spotlight: true, ...o });
  }
  function compareMedia(keyBefore, keyAfter, o = {}) {
    const { R } = V, c = R.ctx;
    const x = o.x ?? 0, y = o.y ?? 0, w = o.w ?? R.W, h = o.h ?? R.H;
    const kind = o.kind || 'image';
    const progress = clamp01(o.progress ?? 0.5);
    const split = Number.isFinite(o.split) ? clamp01(o.split) : clamp01(0.18 + 0.64 * easeInOutCubic(progress));
    const palette = theme(o), radius = Math.max(8, Math.min(20, Math.round(Math.min(w, h) * 0.025)));
    const wipeX = x + w * split;

    c.save();
    roundedPath(c, x, y, w, h, radius);
    c.clip();
    // Draw Before on left region and After on right region seamlessly
    c.save();
    c.beginPath(); c.rect(x, y, Math.max(0, wipeX - x), h); c.clip();
    drawMedia(keyBefore, { ...o, x, y, w, h, title: undefined, credit: undefined, kind, frameStyle: undefined, backdrop: o.backdrop ?? false, sheen: false, _insideCompare: true });
    c.restore();

    c.save();
    c.beginPath(); c.rect(wipeX, y, Math.max(0, x + w - wipeX), h); c.clip();
    drawMedia(keyAfter, { ...o, x, y, w, h, title: undefined, credit: undefined, kind, frameStyle: undefined, backdrop: o.backdrop ?? false, sheen: false, _insideCompare: true });
    c.restore();

    // Glowing split slider line & handle
    c.strokeStyle = palette.accent || '#38BDF8';
    c.lineWidth = Math.max(2.5, Math.min(w, h) * 0.004);
    c.beginPath(); c.moveTo(wipeX, y); c.lineTo(wipeX, y + h); c.stroke();
    const hr = Math.max(12, Math.min(20, Math.min(w, h) * 0.032));
    c.fillStyle = '#0F172A';
    c.beginPath(); c.arc(wipeX, y + h * 0.5, hr, 0, Math.PI * 2); c.fill();
    c.stroke();
    c.fillStyle = palette.accent || '#38BDF8';
    c.beginPath();
    c.moveTo(wipeX - hr * 0.42, y + h * 0.5); c.lineTo(wipeX - hr * 0.14, y + h * 0.5 - hr * 0.25); c.lineTo(wipeX - hr * 0.14, y + h * 0.5 + hr * 0.25); c.closePath(); c.fill();
    c.beginPath();
    c.moveTo(wipeX + hr * 0.42, y + h * 0.5); c.lineTo(wipeX + hr * 0.14, y + h * 0.5 - hr * 0.25); c.lineTo(wipeX + hr * 0.14, y + h * 0.5 + hr * 0.25); c.closePath(); c.fill();

    // Before / After pills
    const fs = Math.max(11, Math.min(R.W, R.H) * 0.021);
    const isEn = R.__P?.language === 'en';
    const labelBefore = String(o.labelBefore || (isEn ? 'Before' : 'Trước')).slice(0, 24);
    const labelAfter = String(o.labelAfter || (isEn ? 'After' : 'Sau')).slice(0, 24);
    if (wipeX - x > w * 0.16) {
      roundedPath(c, x + 12, y + 12, labelBefore.length * fs * 0.72 + 22, fs * 1.75, 8);
      c.fillStyle = 'rgba(15,23,42,0.78)'; c.fill();
      R.txt(labelBefore, x + 23, y + 12 + fs * 0.9, fs, '#E2E8F0', 1, 600, 'left');
    }
    if (x + w - wipeX > w * 0.16) {
      const aw = labelAfter.length * fs * 0.72 + 22;
      roundedPath(c, x + w - aw - 12, y + 12, aw, fs * 1.75, 8);
      c.fillStyle = 'rgba(15,23,42,0.78)'; c.fill();
      R.txt(labelAfter, x + w - aw * 0.5 - 12, y + 12 + fs * 0.9, fs, palette.accent || '#38BDF8', 1, 700, 'center');
    }
    c.restore();
    V.used('kit:media');
    return { wipeX, rect: { x, y, w, h } };
  }
  return {drawMedia, interactMedia, compareMedia};
}
