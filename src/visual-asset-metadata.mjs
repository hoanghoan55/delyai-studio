export const unitRect = r => r && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(r[k])) && r.x >= 0 && r.y >= 0 && r.w > 0 && r.h > 0 && r.x + r.w <= 1.000001 && r.y + r.h <= 1.000001;
export function normalizeVisualAssetMetadata(a) {
  const metadata = {}, warnings = [];
  const warn = k => warnings.push(`Invalid optional visual metadata: ${k}`);
  const roles = ['photo', 'screenshot', 'illustration', 'screen-recording', 'footage'];
  const inferred = (Array.isArray(a.tags) ? a.tags : []).join(' ');
  if (roles.includes(a.role)) metadata.role = a.role;
  else if (/screenshot/.test(inferred)) metadata.role = 'screenshot';
  else if (/screen recording/.test(inferred)) metadata.role = 'screen-recording';
  else if (a.role != null) warn('role');
  for (const [k, n] of [['sourceId', 160], ['credit', 400]]) if (typeof a[k] === 'string') metadata[k] = a[k].slice(0, n);
  if (a.sourceURL) try {
    const u = new URL(a.sourceURL);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new Error();
    for (const key of [...u.searchParams.keys()]) if (/token|key|auth|secret|password|code/i.test(key)) u.searchParams.set(key, '[redacted]');
    if (u.toString().length > 2048) throw new Error();
    metadata.sourceURL = u.toString();
  } catch { warn('sourceURL'); }
  if (a.focalPoint) {
    if (['x', 'y'].every(k => Number.isFinite(a.focalPoint[k]) && a.focalPoint[k] >= 0 && a.focalPoint[k] <= 1)) metadata.focalPoint = { x: a.focalPoint.x, y: a.focalPoint.y };
    else warn('focalPoint');
  }
  if (a.focalRect) { if (unitRect(a.focalRect)) metadata.focalRect = { ...a.focalRect }; else warn('focalRect'); }
  if (a.userNote != null) {
    if (typeof a.userNote === 'string') { const s = a.userNote.trim().slice(0, 240); if (s) metadata.userNote = s; }
    else warn('userNote');
  }
  const treatments = ['device-browser', 'device-phone', 'perspective-3d', 'editorial', 'fullbleed', 'comparison'];
  if (a.preferredTreatment != null) {
    if (treatments.includes(a.preferredTreatment)) metadata.preferredTreatment = a.preferredTreatment;
    else warn('preferredTreatment');
  }
  if (a.compareWith != null) {
    const cw = typeof a.compareWith === 'string' ? { assetId: a.compareWith } : a.compareWith;
    if (cw && typeof cw === 'object' && typeof cw.assetId === 'string' && /^[a-zA-Z0-9_.-]+$/.test(cw.assetId.trim())) {
      metadata.compareWith = {
        assetId: cw.assetId.trim().slice(0, 96),
        ...(typeof cw.labelBefore === 'string' && cw.labelBefore.trim() ? { labelBefore: cw.labelBefore.trim().slice(0, 32) } : {}),
        ...(typeof cw.labelAfter === 'string' && cw.labelAfter.trim() ? { labelAfter: cw.labelAfter.trim().slice(0, 32) } : {}),
      };
    } else warn('compareWith');
  }
  if (a.clipRange != null) {
    const r = a.clipRange;
    if (r && typeof r === 'object' && (!Number.isFinite(r.in) || r.in >= 0) && (!Number.isFinite(r.out) || r.out > (r.in || 0))) {
      const rate = Number.isFinite(r.rate) ? Math.min(4, Math.max(0.5, +r.rate)) : 1;
      const audioDb = Number.isFinite(r.audioDb) ? Math.max(-30, Math.min(6, +r.audioDb)) : null;
      const cleanRange = {
        ...(Number.isFinite(r.in) ? { in: +Number(r.in).toFixed(3) } : {}),
        ...(Number.isFinite(r.out) ? { out: +Number(r.out).toFixed(3) } : {}),
        rate: +rate.toFixed(2),
        ...(r.preserveAudio === true ? { preserveAudio: true } : {}),
        ...(audioDb != null ? { audioDb: +audioDb.toFixed(1) } : {}),
      };
      if (Object.keys(cleanRange).length) metadata.clipRange = cleanRange;
    } else warn('clipRange');
  }
  if (a.segments != null) {
    if (Array.isArray(a.segments)) {
      const validSegs = a.segments.slice(0, 16).filter(s =>
        s && typeof s === 'object' && Number.isFinite(s.from) && s.from >= 0 && Number.isFinite(s.to) && s.to > s.from
        && (!s.rect || unitRect(s.rect))
      ).map((s, idx) => ({
        id: String(s.id || `seg-${idx + 1}`).slice(0, 64),
        from: +Number(s.from).toFixed(3),
        to: +Number(s.to).toFixed(3),
        label: String(s.label || '').trim().slice(0, 140),
        ...(typeof s.action === 'string' && s.action.trim() ? { action: s.action.trim().slice(0, 140) } : {}),
        ...(Number.isFinite(s.suggestedRate) ? { suggestedRate: +Math.min(4, Math.max(0.5, s.suggestedRate)).toFixed(2) } : {}),
        ...(s.rect ? { rect: { x: s.rect.x, y: s.rect.y, w: s.rect.w, h: s.rect.h } } : {}),
      }));
      if (validSegs.length !== Math.min(a.segments.length, 16)) warn('segments');
      if (validSegs.length) metadata.segments = validSegs;
    } else warn('segments');
  }
  if (a.vision != null) {
    if (a.vision && typeof a.vision === 'object' && typeof a.vision.summary === 'string') {
      metadata.vision = {
        ...(typeof a.vision.analyzedAt === 'string' ? { analyzedAt: a.vision.analyzedAt.slice(0, 48) } : {}),
        summary: a.vision.summary.trim().slice(0, 400),
        ...(typeof a.vision.subject === 'string' && a.vision.subject.trim() ? { subject: a.vision.subject.trim().slice(0, 120) } : {}),
        ...(['good', 'fair', 'poor'].includes(a.vision.quality) ? { quality: a.vision.quality } : {}),
        ...(treatments.includes(a.vision.suggestedTreatment) ? { suggestedTreatment: a.vision.suggestedTreatment } : {}),
      };
    } else warn('vision');
  }
  const anchorKinds = ['heading', 'cta', 'tab', 'code', 'panel', 'metric', 'region'];
  const anchorEffects = ['camera-zoom', 'spotlight-popout', 'cursor-click', 'callout'];
  if (a.anchors != null) {
    if (Array.isArray(a.anchors)) {
      const valid = a.anchors.slice(0, 12).filter(item =>
        item && typeof item === 'object' && unitRect(item.rect) &&
        (item.kind == null || anchorKinds.includes(item.kind)) &&
        (item.id == null || typeof item.id === 'string') &&
        (item.label == null || typeof item.label === 'string') &&
        (item.effect == null || item.effect === '' || item.effect === 'auto' || anchorEffects.includes(item.effect)) &&
        (item.at == null || (Number.isFinite(item.at) && item.at >= 0)) &&
        ((item.from == null && item.to == null) || (Number.isFinite(item.from) && Number.isFinite(item.to) && item.from >= 0 && item.to > item.from)) &&
        (item.zoom == null || (Number.isFinite(item.zoom) && item.zoom >= 1.05 && item.zoom <= 2.2))
      ).map((item, idx) => ({
        id: String(item.id || `anchor-${idx + 1}`).slice(0, 64),
        kind: anchorKinds.includes(item.kind) ? item.kind : 'region',
        label: String(item.label || '').trim().slice(0, 120),
        rect: { x: item.rect.x, y: item.rect.y, w: item.rect.w, h: item.rect.h },
        ...(anchorEffects.includes(item.effect) ? { effect: item.effect } : {}),
        ...(Number.isFinite(item.at) ? { at: +Number(item.at).toFixed(2) } : {}),
        ...(Number.isFinite(item.from) && Number.isFinite(item.to) ? { from: +Number(item.from).toFixed(2), to: +Number(item.to).toFixed(2) } : {}),
        ...(Number.isFinite(item.zoom) ? { zoom: +Number(item.zoom).toFixed(2) } : {}),
      }));
      if (valid.length !== Math.min(a.anchors.length, 12)) warn('anchors');
      if (valid.length) metadata.anchors = valid;
    } else warn('anchors');
  }
  if (a.capture) {
    const v = a.capture.viewport;
    if (a.capture.version === 1 && v && [v.width, v.height].every(n => Number.isInteger(n) && n > 0 && n <= 4096) && Array.isArray(a.capture.actions)) {
      metadata.capture = { version: 1, viewport: { width: v.width, height: v.height }, actions: a.capture.actions.slice(0, 32).filter(e =>
        Number.isFinite(e.at) && e.at >= 0 && e.at <= (a.duration || 6) && ['scroll', 'tab', 'hold'].includes(e.kind) && (!e.rect || unitRect(e.rect)))
        .map(e => ({ at: e.at, kind: e.kind, ...(e.rect ? { rect: { ...e.rect } } : {}) })) };
      if(metadata.capture.actions.length!==a.capture.actions.length)warn('capture.actions');
    } else warn('capture');
  }
  return { metadata, warnings };
}
