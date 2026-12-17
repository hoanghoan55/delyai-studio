import { createHash } from 'node:crypto';

const quote = value => JSON.stringify(String(value ?? ''));
const number = value => Number.isFinite(value) ? String(value) : '0';
const color = value => /^#[\da-f]{3,8}$/i.test(String(value || '')) || /^(?:white|black|transparent)$/i.test(String(value || ''))
  ? quote(value) : "'#ffffff'";

/** Compile a validated data-only manifest into deterministic canvas scene functions. */
export function compileSceneManifest(manifest, { header = '', runtimeCapabilities = ['canvas2d'], assets = manifest?.assets || [] } = {}) {
  if (manifest?.version !== 1 || !Array.isArray(manifest.scenes) || !manifest.scenes.length) throw new Error('Cannot compile an invalid scene manifest');
  const supported = new Set(runtimeCapabilities), sourceMap = [], functions = [], imageSetups = [];
  const assetById = new Map((Array.isArray(assets) ? assets : []).map(asset => [asset?.id, asset]));
  for (const [index, scene] of manifest.scenes.entries()) {
    const sid = String(scene.id), fn = `s${index + 1}`, lines = [`function ${fn}(t){`, 'const w=R.W,h=R.H,c=R.ctx;c.save();'];
    for (const el of scene.elements || []) {
      if (!['text', 'shape', 'image'].includes(el.type) || (el.engine && !supported.has(el.engine)) || (el.type === 'image' && el.engine !== 'image'))
        throw new Error(`Compiler capability unavailable for ${sid}/${el.id}: ${el.type}/${el.engine || 'default'}`);
      const b = el.props?.bounds;
      if (!b || !['x','y','w','h'].every(key => Number.isFinite(b[key]))) throw new Error(`Missing normalized bounds for ${sid}/${el.id}`);
      const motions = (scene.motion || []).filter(m => m.target === el.id);
      if (motions.length) {
        for (const [motionIndex, motion] of motions.entries()) {
          if (!['fade-in', 'rise', 'drift'].includes(motion.type)) throw new Error(`Unsupported motion type ${motion.type} in ${sid}/${el.id}`);
          const elapsedName = `e_${String(motion.id || motionIndex).replace(/[^a-zA-Z0-9_$]/g, '_')}_${motionIndex}`;
          lines.push(`const ${elapsedName}=V.eventElapsed(${quote(motion.eventId)},t);`);
          const p = `Math.min(1,Math.max(0,${elapsedName}/${number(motion.duration || .45)}))`;
          if (motion.type === 'fade-in') lines.push(`c.globalAlpha*=(${p});`);
          else lines.push(`c.translate(0,(1-${p})*h*${number(motion.distance || .035)});`);
        }
      }
      if (el.type === 'image') {
        const asset = assetById.get(el.props?.assetId), file = asset?.file;
        if (!asset || asset.kind !== 'image' || typeof file !== 'string' || file.startsWith('/') || file.split('/').some(part => !part || part === '.' || part === '..') || !/^[a-zA-Z0-9_./ -]+$/.test(file))
          throw new Error(`Image asset unavailable or unsafe for ${sid}/${el.id}`);
        const key = `manifest_s${index + 1}_${String(el.id).replace(/[^a-zA-Z0-9_]/g, '_')}`;
        imageSetups.push({ sceneIndex: index, key, file });
        lines.push(`R.V.drawImage(${quote(key)},{x:w*${number(b.x)},y:h*${number(b.y)},w:w*${number(b.w)},h:h*${number(b.h)},fit:${quote(['contain','cover'].includes(el.props.fit) ? el.props.fit : 'contain')}});`);
      } else if (el.type === 'shape') {
        const shape = el.props.shape;
        if (!['rect', 'circle'].includes(shape)) throw new Error(`Unsupported shape ${String(shape)} in ${sid}/${el.id}`);
        lines.push(`c.fillStyle=${color(el.props.color)};`);
        if (shape === 'circle') lines.push(`c.beginPath();c.arc(w*${number(b.x + b.w/2)},h*${number(b.y + b.h/2)},Math.min(w*${number(b.w/2)},h*${number(b.h/2)}),0,Math.PI*2);c.fill();`);
        else lines.push(`c.fillRect(w*${number(b.x)},h*${number(b.y)},w*${number(b.w)},h*${number(b.h)});`);
      } else {
        const size = number(el.props.size || .05), align = ['left','center','right'].includes(el.props.align) ? el.props.align : 'left';
        lines.push(`c.fillStyle=${color(el.props.color)};c.textAlign=${quote(align)};c.textBaseline='middle';c.font='${number(el.props.weight || 600)} '+Math.min(w*${size},h*${number(b.h*.8)})+'px '+${quote(el.props.font || 'sans-serif')};`);
        lines.push(`c.fillText(${quote(el.props.text)},w*${number(b.x)},h*${number(b.y + b.h/2)},w*${number(b.w)});`);
      }
      sourceMap.push({ function: fn, sceneId: sid, elementId: el.id });
    }
    lines.push('c.restore();}'); functions.push(lines.join(''));
  }
  const scenes = manifest.scenes.map((scene, i) => `{dur:${Number(scene.duration)},draw:s${i + 1}}`).join(',');
  const setup = imageSetups.length ? `\nasync function setup(V){${imageSetups.map(item => `V.image(${quote(item.key)},${quote(item.file)});`).join('')}}` : '';
  const manifestHash = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  return { projectSource: `${header}\n${setup}\n${functions.join('\n')}\nconst SCENES=[${scenes}];\nfunction score(K){}`, renderPlans: manifest.scenes.map(s => s.representation), sourceMap, manifestHash };
}
