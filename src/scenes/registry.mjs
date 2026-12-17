import { createHash } from 'node:crypto';
import fs from 'node:fs';

export const hash = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : stable(value)).digest('hex');
export function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
const fields = {
  title: { headline: 'text:90', subhead: 'text:160?', badge: 'text:40?' },
  product: { headline: 'text:90', benefits: 'benefits', assetId: 'asset?' },
  'problem-solution': { headline: 'text:90', problem: 'text:120', solution: 'text:120', problemLabel: 'text:40?', solutionLabel: 'text:40?' },
  comparison: { headline: 'text:90', leftLabel: 'text:40', rightLabel: 'text:40', rows: 'comparisonRows' },
  statistic: { headline: 'text:90', value: 'text:16', unit: 'text:16?', label: 'text:120', sourceId: 'source' },
  steps: { headline: 'text:90', items: 'steps' },
  'media-caption': { headline: 'text:90', assetId: 'asset', caption: 'text:160?' },
  closing: { headline: 'text:90', cta: 'text:100?', assetId: 'asset?' },
};
const rendererHash=hash(fs.readFileSync(new URL('./draw.js',import.meta.url)));
const fontRoot=new URL('../../assets/fonts/',import.meta.url);
const fontHashes=Object.fromEntries(fs.readdirSync(fontRoot).filter(p=>/\.(ttf|woff2|json)$/.test(p)).map(p=>[p,hash(fs.readFileSync(new URL(p,fontRoot)))]));
export const COMPONENTS = Object.fromEntries(Object.entries(fields).map(([id, props]) => {
  const value = { id, version: 1, props, propsSchema: props, formats: ['youtube','tiktok','square'], variants: ['editorial', 'spotlight'], motion: ['reveal', 'pan', 'still'], motionPresets: ['reveal','pan','still'], limits: {minTextSize: .031, maxHeadlineLines: 3}, dependencies: {rendererHash,fontHashes}, eventDefinitions: [], published: true };
  return [id, Object.freeze({ ...value, hash: hash(value) })];
}));
export const THEMES = Object.fromEntries(Object.entries({
  midnight: { background: '#101820', foreground: '#f7f4ec', accent: '#c7ef70', muted: '#aab5ba', font: 'Be Vietnam Pro' },
  paper: { background: '#f4efe5', foreground: '#1c2928', accent: '#b14324', muted: '#566562', font: 'Be Vietnam Pro' },
}).map(([id, colors]) => { const v = { id, version: 1, ...colors }; return [id, Object.freeze({ ...v, hash: hash(v) })]; }));
export const RUNTIME_ABI = 'scene-runtime-v1';
export function ref(value) { return { id: value.id, version: value.version, hash: value.hash }; }
export const registry = {
  component: reference => { const c = COMPONENTS[reference?.id]; return c && c.version === reference.version && c.hash === reference.hash ? c : null; },
  theme: reference => { const c = THEMES[reference?.id]; return c && c.version === reference.version && c.hash === reference.hash ? c : null; },
};
export function catalog(snapshot=null) { return { components: (snapshot?.components||Object.values(COMPONENTS)).filter(c=>c.published).map(({id,version,hash,props,formats,variants,motion,limits})=>({id,version,hash,props,formats,variants,motion,limits})), themes: snapshot?.themes||Object.values(THEMES), formats: ['youtube', 'tiktok', 'square'], motion: ['reveal', 'pan', 'still'] }; }
export function scene(id, componentId, props, seconds = 5) {
  return { id, component: ref(COMPONENTS[componentId]), variant: 'editorial', props, narration: [], timing: { targetSeconds: seconds, leadSeconds: .25, tailSeconds: .35 }, motion: { preset: 'reveal', intensity: 'normal' }, locks: [] };
}

export function registryFrom(snapshot) {
  return {snapshot,component:r=>snapshot.components.find(c=>c.id===r?.id&&c.version===r.version&&c.hash===r.hash)||null,
    theme:r=>snapshot.themes.find(c=>c.id===r?.id&&c.version===r.version&&c.hash===r.hash)||null};
}
export function pinnedRegistry(root,pin) {
  const snapshot=JSON.parse(fs.readFileSync(new URL('file:///'+root.replaceAll('\\','/')+'/.scene-runtimes/'+pin.hash+'/registry.json'),'utf8'));
  return registryFrom(snapshot);
}
