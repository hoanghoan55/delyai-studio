const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();

const EXPLICIT_EFFECTS = ['camera-zoom', 'spotlight-popout', 'cursor-click', 'callout'];
const sameRect = (a, b) => a && b && ['x', 'y', 'w', 'h'].every(k => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) <= 0.002);
const clampRange = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const JUNK_NAV_LABEL_RE = /^(toggle navigation|skip to content|homepage|home|sign in|sign up|log in|login|register|accept all|cookie|menu|search|copilot|actions|close|dismiss)$/i;
const isUserPinnedAnchor = a => Boolean(a && (a.source === 'user' || String(a.id || '').startsWith('pin-')));
const isJunkWebAnchor = a => {
  if (!a || !a.rect) return true;
  if (isUserPinnedAnchor(a)) return false;
  const label = String(a.label || '').trim();
  if (JUNK_NAV_LABEL_RE.test(label)) return true;
  // Tiny top-navbar icon/button or full-width hidden mobile drawer item near top edge
  if ((a.kind === 'cta' || a.kind === 'tab') && a.rect.y < 0.05 && (a.rect.w < 0.06 || a.rect.w > 0.85) && a.rect.h < 0.07) return true;
  return false;
};

function validAnchorsOf(asset) {
  const raw = Array.isArray(asset?.anchors) ? asset.anchors : [];
  return raw.filter(a => a && !a.synthetic && a.rect && !(a.id === 'cta-2' && a.label === 'Điểm nổi bật') && !isJunkWebAnchor(a));
}

function resolveAnchorMode(anchor, { isVideo = false } = {}) {
  if (EXPLICIT_EFFECTS.includes(anchor?.effect)) {
    if (isVideo && anchor.effect === 'spotlight-popout') {
      return Number(anchor?.rect?.w) >= 0.42 ? 'callout' : 'camera-zoom';
    }
    return anchor.effect;
  }
  const isRealClickTarget = (anchor?.kind === 'cta' || anchor?.kind === 'tab') && !anchor?.synthetic;
  if (isRealClickTarget) return 'cursor-click';
  if (isVideo) {
    return Number(anchor?.rect?.w) >= 0.42 ? 'callout' : 'camera-zoom';
  }
  return anchor?.kind === 'code' || (anchor?.rect?.w < 0.65 && anchor?.rect?.h < 0.45)
    ? 'spotlight-popout'
    : 'camera-zoom';
}

function resolveAnchorZoom(anchor, mode, { isVideo = false } = {}) {
  const wideTarget = Number(anchor?.rect?.w) >= 0.42;
  if (Number.isFinite(anchor?.zoom) && anchor.zoom >= 1.05 && anchor.zoom <= 2.2) {
    return wideTarget ? Math.min(anchor.zoom, 1.12) : (isVideo ? Math.min(anchor.zoom, 1.24) : anchor.zoom);
  }
  if (wideTarget) return 1.1;
  if (isVideo) return mode === 'camera-zoom' ? 1.2 : 1.12;
  return mode === 'camera-zoom' ? 1.35 : 1.45;
}

function scoreAnchor(anchor, idx, query, asset) {
  const words = fold(anchor.label).split(/[^a-z0-9]+/).filter(w => w.length > 2);
  const hits = words.filter(w => query.includes(w)).length;
  const kindBonus = (anchor.kind === 'cta' || anchor.kind === 'tab') && /\b(bam|click|nut|cta|tab|mo)\b/.test(query) ? 3
    : anchor.kind === 'code' && /\b(code|ma|lenh|api|sdk)\b/.test(query) ? 3
    : anchor.kind === 'heading' ? 1 : 0;
  const focalBonus = asset?.focalRect && sameRect(anchor.rect, asset.focalRect) ? 1.5 : 0;
  const pinBonus = String(anchor.id || '').startsWith('pin-') ? 0.5 : 0;
  return hits * 2 + kindBonus + focalBonus + pinBonus - idx * 0.1;
}

function matchSegment(asset, query) {
  const segs = Array.isArray(asset?.segments) ? asset.segments : [];
  if (!segs.length) return null;
  const scored = segs.map((s, idx) => {
    const words = fold(`${s.label || ''} ${s.action || ''}`).split(/[^a-z0-9]+/).filter(w => w.length > 2);
    const hits = words.filter(w => query.includes(w)).length;
    return { s, hits, idx };
  }).sort((a, b) => b.hits - a.hits || a.idx - b.idx);
  return scored[0].hits > 0 ? scored[0].s : null;
}

export function buildInteractionSteps(plan = {}, { asset, shotDuration = 5, text = '', clipIn = 0, clipOut = Infinity, rate = 1 } = {}) {
  if (!asset || asset.kind === 'video') return null;
  const maxSteps = Math.max(1, Math.min(4, Math.floor((shotDuration - 0.6) / 1.1)));
  if (maxSteps < 2) return null;

  const isVideo = asset.kind === 'video';
  const distinct = [];
  for (let i = 0; i < validAnchorsOf(asset).length; i++) {
    const a = validAnchorsOf(asset)[i];
    if (isVideo && Number.isFinite(a.at) && (a.at < clipIn - 0.25 || a.at > clipOut + 0.25)) continue;
    if (!distinct.some(prev => sameRect(prev.a.rect, a.rect))) distinct.push({ a, idx: i });
  }
  if (distinct.length < 2) return null;

  const query = fold([plan.contentType, plan.focalEntity, plan.construction, plan.visibleEvent, text].join(' '));
  const top = distinct
    .map(item => ({ ...item, score: scoreAnchor(item.a, item.idx, query, asset) }))
    .sort((x, y) => y.score - x.score || x.idx - y.idx)
    .slice(0, maxSteps);

  const hasVideoTimes = isVideo && top.some(item => Number.isFinite(item.a.at) || Number.isFinite(item.a.from));
  if (hasVideoTimes) {
    top.sort((x, y) => {
      const tx = Number.isFinite(x.a.at) ? x.a.at : (Number.isFinite(x.a.from) ? x.a.from : Infinity);
      const ty = Number.isFinite(y.a.at) ? y.a.at : (Number.isFinite(y.a.from) ? y.a.from : Infinity);
      return tx - ty || x.idx - y.idx;
    });
  } else {
    top.sort((x, y) => {
      const fx = asset.focalRect && sameRect(x.a.rect, asset.focalRect) ? 1 : 0;
      const fy = asset.focalRect && sameRect(y.a.rect, asset.focalRect) ? 1 : 0;
      return fy - fx || x.idx - y.idx;
    });
  }

  const safeRate = Math.max(0.25, Number(rate) || 1);
  const startWindow = 0.35;
  const endWindow = Math.max(startWindow + 1.25, shotDuration - 0.45);
  const slot = (endWindow - startWindow) / top.length;

  const steps = top.map((item, i) => {
    const a = item.a;
    const mode = resolveAnchorMode(a, { isVideo });
    const zoom = resolveAnchorZoom(a, mode, { isVideo });
    let from = null;
    let to = null;

    if (isVideo && Number.isFinite(a.at)) {
      const localAt = (a.at - clipIn) / safeRate;
      from = clampRange(localAt - 0.5, 0.25, Math.max(0.35, shotDuration - 0.85));
      if (!Number.isFinite(a.to)) {
        to = clampRange(from + 1.35, from + 0.6, endWindow);
      }
    } else if (Number.isFinite(a.from)) {
      const mappedFrom = isVideo ? (a.from - clipIn) / safeRate : a.from;
      from = clampRange(mappedFrom, 0.25, Math.max(0.35, shotDuration - 0.85));
      if (Number.isFinite(a.to)) {
        const mappedTo = isVideo ? (a.to - clipIn) / safeRate : a.to;
        to = clampRange(mappedTo, from + 0.6, endWindow);
      }
    }
    if (from == null) {
      from = startWindow + i * slot;
    }
    return {
      id: a.id || `step-${i + 1}`,
      mode,
      anchor: a,
      rect: a.rect,
      zoom,
      callout: a.label,
      from,
      to,
      ...(Number.isFinite(a.at) ? { at: a.at } : {}),
    };
  });

  steps.sort((a, b) => a.from - b.from);
  const minDur = 0.6;
  const maxStepSpan = isVideo ? 1.45 : Infinity;
  for (let i = 0; i < steps.length; i++) {
    if (i > 0) steps[i].from = Math.max(steps[i].from, steps[i - 1].from + minDur + 0.04);
  }
  for (let i = 0; i < steps.length; i++) {
    const nextLimit = i + 1 < steps.length ? steps[i + 1].from - 0.04 : endWindow;
    const targetTo = steps[i].to != null
      ? Math.min(nextLimit, steps[i].to)
      : Math.min(nextLimit, steps[i].from + maxStepSpan);
    steps[i].from = +steps[i].from.toFixed(2);
    steps[i].to = +Math.max(steps[i].from + minDur, targetTo).toFixed(2);
  }
  return steps;
}

export function chooseMediaInteraction(plan = {}, { asset, text = '' } = {}) {
  if (!asset || asset.kind === 'video') return null;
  const isVideo = asset.kind === 'video';
  const query = fold([plan.contentType, plan.focalEntity, plan.construction, plan.visibleEvent, text].join(' '));
  const matchedSeg = isVideo ? matchSegment(asset, query) : null;
  if (matchedSeg?.rect) {
    const segWide = Number(matchedSeg.rect.w) >= 0.42;
    return {
      mode: segWide ? 'callout' : 'camera-zoom',
      anchor: { id: matchedSeg.id || 'seg-focus', kind: 'panel', label: matchedSeg.label || 'Điểm nhấn demo', rect: matchedSeg.rect },
      zoom: segWide ? 1.1 : 1.22,
      callout: matchedSeg.label
    };
  }
  const anchors = validAnchorsOf(asset);
  const actions = Array.isArray(asset.capture?.actions) ? asset.capture.actions : [];
  const tabAction = actions.find(a => a.kind === 'tab' && a.rect && !a.synthetic);
  if (tabAction) {
    return {
      mode: 'cursor-click',
      at: tabAction.at,
      anchor: { id: 'capture-tab', kind: 'tab', label: 'Chuyển tab', rect: tabAction.rect },
      zoom: 1.18
    };
  }
  if (anchors.length) {
    const scored = anchors
      .map((a, idx) => ({ a, score: scoreAnchor(a, idx, query, asset) }))
      .sort((x, y) => y.score - x.score);
    const chosen = scored[0].a;
    const mode = resolveAnchorMode(chosen, { isVideo });
    const zoom = resolveAnchorZoom(chosen, mode, { isVideo });
    return {
      mode,
      anchor: chosen,
      zoom,
      callout: chosen.label,
      ...(Number.isFinite(chosen.at) ? { at: chosen.at } : {}),
      ...(Number.isFinite(chosen.from) && Number.isFinite(chosen.to) ? { from: chosen.from, to: chosen.to } : {}),
    };
  }
  if (asset.focalRect) {
    const wideFocal = Number(asset.focalRect.w) >= 0.42;
    return {
      mode: isVideo ? (wideFocal ? 'callout' : 'camera-zoom') : 'spotlight-popout',
      anchor: { id: 'focal', kind: 'region', label: String(plan.focalEntity || asset.description || '').slice(0, 80), rect: asset.focalRect },
      zoom: isVideo ? (wideFocal ? 1.1 : 1.2) : 1.35,
      callout: String(plan.focalEntity || asset.description || '').slice(0, 80)
    };
  }
  return null;
}

export function planMediaShot(plan = {}, { asset, shotDuration = 5, aspect = 16 / 9, text = '' } = {}) {
  if (!asset || !['image', 'video'].includes(asset.kind)) return null;
  if (!(Number.isFinite(shotDuration) && shotDuration > 0 && Number.isFinite(aspect) && aspect > 0)) throw new Error('Invalid media shot duration/aspect');
  const userMedia = plan.userMedia && typeof plan.userMedia === 'object' ? plan.userMedia : null;
  const rawHint = plan.representation?.mediaShot || plan.mediaShot || {};
  const hint = rawHint.autoPlanned
    ? (rawHint.authoredHint && typeof rawHint.authoredHint === 'object' ? rawHint.authoredHint : {})
    : rawHint;
  const warnings = [];
  const screenshot = ['screenshot', 'screen-recording'].includes(asset.role);
  const focal = asset.focalPoint || { x: .5, y: .5 };
  let fit = userMedia?.fit && ['contain', 'cover'].includes(userMedia.fit)
    ? userMedia.fit
    : (screenshot ? 'contain' : hint.fit === 'contain' ? 'contain' : 'cover');
  if (asset.focalRect && asset.width && asset.height && fit === 'cover') {
    const sa = asset.width / asset.height, cw = Math.min(1, aspect / sa), ch = Math.min(1, sa / aspect), r = asset.focalRect;
    if (r.w > cw || r.h > ch) fit = 'contain';
  }
  const query = fold([plan.contentType, plan.focalEntity, plan.construction, plan.visibleEvent, text].join(' '));
  const matchedSeg = asset.kind === 'video' ? matchSegment(asset, query) : null;
  let interaction = asset.kind === 'video' ? null : chooseMediaInteraction(plan, { asset, text });
  /* Frame follows the asset: a tall page in a wide browser leaves a thin strip, so tall sources get a phone-shaped
     frame and wide screens a browser frame. Photos stay frameless; user/stored treatment beats authored hint. */
  const sa = asset.width && asset.height ? asset.width / asset.height : null;
  const autoFrame = screenshot && sa ? (sa < .8 ? 'device-phone' : 'device-browser') : null;
  const frameStyle = userMedia?.frameStyle || asset.preferredTreatment || hint.frameStyle || asset.vision?.suggestedTreatment || autoFrame;
  const rawCompare = userMedia?.compareWith || asset.compareWith || hint.compareWith || null;
  const validCompare = rawCompare && typeof rawCompare.assetId === 'string' && rawCompare.assetId.trim() && rawCompare.assetId.trim() !== asset.id
    ? {
        assetId: rawCompare.assetId.trim().slice(0, 96),
        ...(typeof rawCompare.labelBefore === 'string' && rawCompare.labelBefore.trim() ? { labelBefore: rawCompare.labelBefore.trim().slice(0, 32) } : {}),
        ...(typeof rawCompare.labelAfter === 'string' && rawCompare.labelAfter.trim() ? { labelAfter: rawCompare.labelAfter.trim().slice(0, 32) } : {}),
      }
    : null;
  const rawTreatment = validCompare ? 'comparison' : (userMedia?.treatment || (frameStyle === 'comparison' ? 'comparison' : hint.treatment));
  const videoInfoRaw = asset.kind === 'video'
    ? (matchedSeg?.label || asset.vision?.summary || asset.userNote || asset.description || '')
    : '';
  const videoInfo = String(videoInfoRaw || '').replace(/\s+/g, ' ').trim().slice(0, 220);
  const out = { assetId: asset.id, loop: false, fit, positionX: focal.x, positionY: focal.y,
    treatment: ['fullbleed', 'editorial', 'comparison'].includes(rawTreatment) ? rawTreatment : 'editorial',
    ...(frameStyle && ['device-browser', 'device-phone', 'perspective-3d', 'editorial', 'fullbleed'].includes(frameStyle) ? { frameStyle } : {}),
    ...(validCompare ? { compareWith: validCompare } : {}),
    ...(videoInfo ? { videoInfo } : {}),
    warnings };
  let clipBegin = 0, clipEnd = Infinity, clipRate = 1;
  if (asset.kind === 'video') {
    if (!(asset.duration > 0)) {
      warnings.push({ code: 'media-duration-unknown', message: 'Inspect local clip duration before use' });
      return out;
    }
    const rangeIn = Number.isFinite(userMedia?.in) ? userMedia.in
      : Number.isFinite(asset.clipRange?.in) ? asset.clipRange.in
      : (matchedSeg?.from ?? (Number.isFinite(hint.in) ? hint.in : 0));
    const rangeOut = Number.isFinite(userMedia?.out) ? userMedia.out
      : Number.isFinite(asset.clipRange?.out) ? asset.clipRange.out
      : (matchedSeg?.to ?? (Number.isFinite(hint.out) ? hint.out : asset.duration));
    const begin = Math.max(0, Math.min(asset.duration - 0.1, Number(rangeIn) || 0));
    const end = Math.max(begin + 0.1, Math.min(asset.duration, Number(rangeOut) || asset.duration));
    const rawRate = Number.isFinite(userMedia?.rate) ? userMedia.rate
      : Number.isFinite(asset.clipRange?.rate) ? asset.clipRange.rate
      : (matchedSeg?.suggestedRate ?? (Number.isFinite(hint.rate) ? hint.rate : 1));
    const rate = +Math.min(4, Math.max(.5, Number(rawRate) || 1)).toFixed(2);
    clipBegin = begin; clipEnd = end; clipRate = rate;
    const preserveAudio = Boolean(userMedia?.preserveAudio ?? asset.clipRange?.preserveAudio ?? hint.preserveAudio);
    const rawDb = Number.isFinite(userMedia?.audioDb) ? userMedia.audioDb
      : Number.isFinite(asset.clipRange?.audioDb) ? asset.clipRange.audioDb
      : hint.audioDb;
    const audioDb = preserveAudio ? +Math.max(-30, Math.min(6, Number(rawDb ?? -6))).toFixed(1) : undefined;
    Object.assign(out, {
      in: +begin.toFixed(3),
      out: +end.toFixed(3),
      rate,
      ...(preserveAudio ? { preserveAudio: true, audioDb } : {}),
    });
    if ((end - begin) / rate + .04 < shotDuration) warnings.push({ code: 'media-too-short', message: 'Split this shot or use a still/callout for the remainder; do not loop the clip.' });
  }
  if (asset.kind !== 'video') {
    const steps = buildInteractionSteps(plan, { asset, shotDuration, text, clipIn: clipBegin, clipOut: clipEnd, rate: clipRate });
    if (steps?.length >= 2 && interaction) {
      interaction = { ...interaction, steps };
    }
    if (interaction) out.interaction = interaction;
  }
  return out;
}
export function captureActionTime(action, { in: begin = 0, out: end = Infinity, rate = 1, offset = 0 } = {}) {
  if (!(rate > 0) || !Number.isFinite(action.at) || action.at < begin || action.at >= end) return null;
  return offset + (action.at - begin) / rate;
}
