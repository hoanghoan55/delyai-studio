import { topLevelFunctions } from './codegen.mjs';

export const reviewProblems = critique => (critique?.problems || []).filter(p => ['high', 'med'].includes(p.severity));
export const reviewScore = critique => reviewProblems(critique).reduce((n, p) => n + (p.severity === 'high' ? 3 : 1), 0);
export function reviewOwner(p) { return ['script', 'timing', 'visual', 'audio'].includes(p.owner) ? p.owner : 'visual'; }

/** All changed bytes must lie inside the assigned scene functions. No header/VO/score/shared rewrites. */
export function guardVisualPatch(before, after, problems) {
  const allowed = new Set(problems.flatMap(p => [`s${p.scene}`, `setup${p.scene}`]));
  const a = topLevelFunctions(before), b = topLevelFunctions(after);
  const outside = (src, functions) => {
    for (const f of functions.filter(f => allowed.has(f.name)).sort((x, y) => y.start - x.start)) {
      let end = f.end;
      while (end < src.length && (src[end] === ' ' || src[end] === '\t' || src[end] === '\r' || src[end] === '\n')) end++;
      src = src.slice(0, f.start) + src.slice(end);
    }
    return src;
  };
  if (outside(before, a) !== outside(after, b)) throw new Error('Patch vượt phạm vi scene: không đổi helper chung/score/SCENES/header/lời');
  if (after === before) throw new Error('Patch không thay đổi hình');
}

export function sequenceSamples({ start, dur, fps, events = [], shots = [] }) {
  const end = start + dur, sceneShots = shots.filter(s => s.start >= start - .001 && s.start < end);
  const anchor = events.find(e => e.t >= start && e.t < end)?.t
    ?? (sceneShots[0] ? sceneShots[0].start + sceneShots[0].dur * .5 : start + dur * .5);
  const span = Math.min(.3, dur * .12), clamp = t => Math.max(start, Math.min(end - 1 / fps, t));
  const samples = [{ role: 'before', at: clamp(anchor - span) }, { role: 'during', at: clamp(anchor) }, { role: 'after', at: clamp(anchor + span) }];
  const shot = sceneShots.at(-1);
  if (shot) samples.push({ role: 'acceptance', at: clamp(shot.acceptanceAt), criterion: shot.acceptanceFrame, shotId: shot.id });
  return samples.map(s => ({ ...s, at: Math.round(s.at * fps) / fps }));
}
