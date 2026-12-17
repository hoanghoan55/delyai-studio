/** Conservative diagnostic for the observed GPU failure. Render/order checks remain authoritative. */
export function animationStateDiagnostics(code) {
  // Mask strings/comments while retaining offsets and braces outside them.
  const masked = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g,
    s => s.replace(/[^\n]/g, ' '));
  const errors = [];
  for (const fn of masked.matchAll(/\bfunction\s+(s\d+|draw)\s*\([^)]*\)\s*\{/g)) {
    const start = fn.index + fn[0].length;
    let end = start, depth = 1;
    for (; end < masked.length && depth; end++) { if (masked[end] === '{') depth++; if (masked[end] === '}') depth--; }
    const body = masked.slice(start, end - 1);
    for (const local of body.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*\{/g)) {
      let nesting = 0;
      for (const c of body.slice(0, local.index)) { if (c === '{') nesting++; if (c === '}') nesting--; }
      if (nesting) continue; // Do not flag objects allocated inside a cached rig factory.
      const target = local[1];
      const seek = /\bV\s*\.\s*(?:seek|timeline)\s*\(/.exec(body.slice(local.index));
      if (!seek || !new RegExp('\\.\\s*(?:fromTo|to|from|set)\\s*\\(\\s*' + target + '\\b').test(body.slice(local.index))) continue;
      const original = code.slice(start + local.index + seek.index);
      const key = /V\s*\.\s*(?:seek|timeline)\s*\(\s*(['"])(.*?)\1/.exec(original)?.[2] || '(dynamic key)';
      const line = code.slice(0, start + local.index).split('\n').length;
      errors.push(`${fn[1]} dòng ${line}, timeline ${key}: GSAP target ${target} được tạo lại trong draw; dùng V.object('${fn[1]}-state', () => ({...})) hoặc V.animate để giữ identity, rồi giữ nguyên timeline/draw.`);
    }
  }
  return errors;
}

/** Runs in the renderer's browser. Same size, seed and device; never compares across GPUs. */
export async function seekOrderAudit({ channelTolerance = 2, pixelFraction = .001 } = {}) {
  const p = window.__p, canvas = p.canvas;
  const snapshot = async t => { await p.drawFrame(t, true); return new Uint8Array(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data); };
  const compare = (a, b) => {
    let changed = 0;
    for (let k = 0; k < a.length; k += 4) {
      if ([0, 1, 2, 3].some(c => Math.abs(a[k + c] - b[k + c]) > channelTolerance)) changed++;
    }
    return changed / (a.length / 4);
  };
  const scenes = [], errors = [];
  for (let i = 0; i < p.proj.SCENES.length; i++) {
    const s = p.starts[i], d = p.proj.SCENES[i].dur;
    try {
      const at = s + d * .76, first = await snapshot(at);
      await snapshot(s + d * .23);
      let changed = compare(first, await snapshot(at));
      // Deterministic pseudo-random order: reproducible across validator runs.
      const times = [.11, .37, .63, .89].map(x => s + d * x);
      const refs = [];for(const time of times)refs.push(await snapshot(time));
      for (const j of [2, 0, 3, 1]) changed = Math.max(changed, compare(refs[j], await snapshot(times[j])));
      const row = { scene: i + 1, changedFraction: changed, timelines: [...(p.studio?.timelineNames || [])], ok: changed <= pixelFraction };
      scenes.push(row);
      if (!row.ok) errors.push(`Cảnh ${i + 1}, timeline ${row.timelines.join(', ') || '(analytic)'}: seek A→B→A/shuffled đổi ${(changed * 100).toFixed(3)}% pixel; giữ state bằng V.object/V.animate và gán từ thời gian tuyệt đối.`);
    } catch (e) { errors.push(`Cảnh ${i + 1}: motion audit: ${e.message}`); }
  }
  return { ok: !errors.length, errors, scenes, channelTolerance, pixelFraction };
}
