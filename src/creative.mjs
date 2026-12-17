/** Open creative brief. Technology choices describe capability, never an art-style menu. */
const str = (v, n = 1200) => String(v || '').trim().slice(0, n);
const strItem = (v, n = 600) => {
  if (v && typeof v === 'object') {
    if (!Object.keys(v).length) return '';
    const named = v.text || v.sourceQuote || v.claim || v.name || v.label || v.title || v.id;
    const desc = v.description || v.desc || v.spec || v.role || v.color || v.note || '';
    if (named && desc) return str(`${named}: ${typeof desc === 'string' ? desc : JSON.stringify(desc)}`, n);
    if (named) return str(named, n);
    try { return str(JSON.stringify(v), n); } catch { return ''; }
  }
  return str(v, n);
};
const list = v => (Array.isArray(v) ? v : []).map(x => strItem(x, 600)).filter(Boolean).slice(0, 24);
const factList = list;
export const ENGINES = ['canvas2d', 'three', 'svg', 'shader', 'image', 'html', 'video', 'lottie', 'd3'];
export function normalizeHolds(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 24).map(h => ({
    start: Number(h.start), end: Number(h.end), payoff: Number(h.payoff),
    pauseIntent: str(h.pauseIntent, 600), visualActivity: str(h.visualActivity, 600), soundIntent: str(h.soundIntent, 600),
  })).filter(h => Number.isFinite(h.start) && Number.isFinite(h.end) && Number.isFinite(h.payoff) && h.start >= 0 && h.end > h.start);
}
export function normalizeCreative(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    version: 3,
    ...(r.planningVersion === 4 ? { planningVersion: 4 } : {}),
    intent: str(r.intent, 600), audience: str(r.audience, 400),
    genre: str(r.genre || 'custom', 120), premise: str(r.premise, 900),
    narrative: str(r.narrative, 1800), rationale: str(r.rationale, 1200),
    narration: ['voiceover', 'sparse', 'none'].includes(r.narration) ? r.narration : 'voiceover',
    voiceFraction: Math.max(0, Math.min(1, Number.isFinite(+r.voiceFraction) ? +r.voiceFraction : .65)),
    ...(r.visualPresentation === 'world_action' || r.visualPresentation === 'editorial_slide' ? { visualPresentation: r.visualPresentation } : {}),
    direction: str(r.direction, 2400), alternatives: list(r.alternatives),
    signature: str(r.signature, 900), ending: str(r.ending, 600),
    constraints: list(r.constraints), facts: factList(r.facts), unknowns: list(r.unknowns),
  };
}
export function normalizeScenePlan(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const engines = list(r.engines).filter(x => ENGINES.includes(x));
  return { engines: engines.length ? engines : ['canvas2d'], reason: str(r.reason, 800),
    contentType:str(r.contentType,100),chartType:['bar','line','area','donut'].includes(r.chartType)?r.chartType:undefined,
    representation:typeof r.representation==='string'?{kind:str(r.representation,40)}:{kind:str(r.representation?.kind,40),assetId:str(r.representation?.assetId,160),
      treatment:{family:str(r.representation?.treatment?.family,40),variant:str(r.representation?.treatment?.variant,40)},
      mediaShot:Object.fromEntries([
        ...['in','out','rate','audioDb'].filter(k=>Number.isFinite(r.representation?.mediaShot?.[k])).map(k=>[k,r.representation.mediaShot[k]]),
        ...['frameStyle','fit','treatment'].filter(k=>typeof r.representation?.mediaShot?.[k]==='string'&&r.representation.mediaShot[k].trim()).map(k=>[k,str(r.representation.mediaShot[k],40)]),
        ...(typeof r.representation?.mediaShot?.preserveAudio==='boolean'?[['preserveAudio',r.representation.mediaShot.preserveAudio]]:[]),
      ])},
    focalEntity: str(r.focalEntity || r.focal, 900), meaningBefore: str(r.meaningBefore, 900), meaningAfter: str(r.meaningAfter, 900),
    visibleEvent: str(r.visibleEvent, 900), cameraPurpose: str(r.cameraPurpose, 900), composition: str(r.composition, 1200),
    acceptanceFrame: str(r.acceptanceFrame, 900),
    focal: str(r.focal, 900), construction: str(r.construction, 2000),
    layers: list(r.layers), animation: str(r.animation, 1800),
    transition: str(r.transition, 900), assets: list(r.assets) };
}
export function normalizeProductionKit(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { version: 4, materials: list(r.materials), typography: list(r.typography), proportions: list(r.proportions),
    cameraConvention: str(r.cameraConvention, 1200), entities: list(r.entities), helperSignatures: list(r.helperSignatures),
    sharedNumbers: list(r.sharedNumbers), keyNaming: str(r.keyNaming || 'sN-entity-purpose', 400) };
}

export function normalizeSceneEvents(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 32).map((e, i) => {
    const a = e?.anchor;
    if (a?.utteranceId) {
      const hasOffset = a.offset !== undefined && a.offset !== null && Number.isFinite(+a.offset);
      const hasFrac = a.frac !== undefined && a.frac !== null && Number.isFinite(+a.frac);
      const phrase = str(a.phrase, 160);
      return {
        id: str(e.id || `event${i + 1}`, 80),
        action: str(e.action, 900),
        anchor: {
          utteranceId: str(a.utteranceId, 80),
          edge: a.edge === 'end' ? 'end' : 'start',
          ...(Number.isInteger(a.unit) && a.unit >= 0 ? { unit: a.unit } : {}),
          ...(phrase ? { phrase } : {}),
          ...(hasFrac ? { frac: Math.max(0, Math.min(1, +a.frac)) } : {}),
          ...(hasOffset ? { offset: Number(a.offset) } : {}),
        },
      };
    }
    return {
      id: str(e?.id || `event${i + 1}`, 80),
      action: str(e?.action, 900),
      anchor: { progress: Number(a?.progress ?? 0) },
    };
  });
}

export function normalizeShots(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 24).map((s, i) => ({ id: str(s.id || `shot${i + 1}`, 80),
    from: Number(s.from), to: Number(s.to), ...normalizeScenePlan(s) }));
}
export function creativeContext(sb, { sceneIndexes = null } = {}) {
  const selected = sceneIndexes == null ? null : new Set(sceneIndexes);
  let creativeData = sb.creative || {};
  if (selected && creativeData && typeof creativeData === 'object') {
    const { alternatives: _alt, rationale: _rat, ...rest } = creativeData;
    creativeData = rest;
  }
  const serializedCreative = selected ? JSON.stringify(creativeData) : JSON.stringify(creativeData, null, 2);
  return `# OPEN CREATIVE DIRECTION — v3
${serializedCreative}
Art direction is free text. Libraries are tools, never styles. Choose the simplest engine that can realize
the concept: Three.js for spatial camera/mesh/lighting, GLSL for a material or field, SVG for precise vectors,
Canvas for illustration/data/typography. Mix when justified. A 2D final composite is only an export surface.
Do not approximate a planned Three.js scene with M.project3D. Do not imitate a single demo or prepend
the same 3D object to every subject. Interpret the subject with original geometry/material/composition.
Scene construction plans:
${(sb.scenes || []).map((s, i) => ({ s, i })).filter(({ i }) => selected == null || selected.has(i))
    .map(({ s, i }) => `${i + 1}. ${JSON.stringify({ ...s.render_plan, holds: s.holds || [] })}`).join('\n')}
Production kit (shared across all chunks, not a layout template):
${JSON.stringify(sb.productionKit || {})}
Each scene must implement its declared engines. Do not invent addresses, opening hours, prices, discounts,
statistics or scientific facts. Unknown business details stay unknown, never become decorative claims.`;
}
