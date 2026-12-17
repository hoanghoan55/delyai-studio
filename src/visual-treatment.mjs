const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
export function chooseVisualTreatment(plan = {}, { kind, asset = null, aspect = 16 / 9 } = {}) {
  const text = fold([plan.contentType, plan.focalEntity, plan.construction].join(' '));
  const hint = plan.representation?.treatment || plan.treatment || {};
  const focus = typeof plan.visibleEvent === 'string' ? plan.visibleEvent.slice(0, 160) : null;
  const stacked = aspect < 1.25;
  let family, variants, fallback;
  if (kind === 'html') {
    family = 'ui'; variants = ['browser', 'app', 'code', 'terminal'];
    fallback = /terminal|command|cai dat|install/.test(text) ? 'terminal' : /code|snippet/.test(text) ? 'code' : /app|dashboard|panel/.test(text) ? 'app' : 'browser';
  } else if (kind === 'd3') {
    family = 'chart'; variants = ['bar', 'line', 'area', 'donut'];
    fallback = variants.includes(plan.chartType) ? plan.chartType : /donut|ti trong|thi phan/.test(text) ? 'donut' : /trend|xu huong|line/.test(text) ? 'line' : /area/.test(text) ? 'area' : 'bar';
  } else if (kind === 'image' || kind === 'video') {
    family = 'media'; variants = ['fullbleed', 'editorial', 'comparison'];
    fallback = /comparison|so sanh/.test(text) ? 'comparison' : asset?.role === 'photo' ? 'fullbleed' : 'editorial';
  } else return null;
  return { version: 1, family, variant: (!hint.family || hint.family === family) && variants.includes(hint.variant) ? hint.variant : fallback,
    layout: stacked ? 'stack' : family === 'chart' ? 'wide' : 'split', focus,
    /* Media is the hero of its scene: it owns most of the frame, everything else overlays it. Normalised to W/H. */
    ...(family === 'media' ? { hero: true, heroRect: stacked ? { x: .05, y: .1, w: .9, h: .66 } : { x: .04, y: .12, w: .92, h: .72 } } : {}) };
}
