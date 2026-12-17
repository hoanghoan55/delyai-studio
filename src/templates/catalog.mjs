import { repoIntro } from './repo-intro.mjs';
import { comparison } from './comparison.mjs';

const definitions = [repoIntro, comparison];
const keyOf = (id, version) => `${id}@${version}`;
const byKey = new Map(definitions.map(t => [keyOf(t.id, t.version), t]));

export function listTemplates() {
  return definitions.filter(t => t.published).map(({ id, version, title, description, category, formats, durationRange, poster, preview, previewVideo, previewLayout, inputs, requiresOneOf = [], tags }) =>
    ({ id, version, title, description, category, formats: [...formats], durationRange: { ...durationRange }, poster, preview, previewVideo, previewLayout, inputs, requiresOneOf, tags: [...tags] }));
}

export function getTemplate(id, version) {
  if (typeof id !== 'string') return null;
  const found = version == null
    ? definitions.filter(t => t.id === id && t.published).sort((a, b) => b.version - a.version)[0]
    : byKey.get(keyOf(id, Number(version)));
  return found?.published ? found : null;
}

export function validateTemplateInputs(template, inputs = {}) {
  if (!template || !inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return { ok: false, errors: ['Thông tin mẫu không hợp lệ'] };
  const errors = [];
  for (const field of template.inputs) {
    const value = inputs[field.id];
    if (field.required && (typeof value !== 'string' || !value.trim())) errors.push(`Cần điền: ${field.label}`);
    if (value != null && (typeof value !== 'string' || value.length > field.maxLength)) errors.push(`${field.label} tối đa ${field.maxLength} ký tự`);
  }
  for (const group of template.requiresOneOf || []) {
    if (!group.some(id => String(inputs[id] || '').trim())) errors.push(`Cần điền ít nhất một mục: ${group.join(' hoặc ')}`);
  }
  return { ok: errors.length === 0, errors };
}

export function templatePromptContext(template, inputs = {}) {
  if (!template) return '';
  const provided = Object.fromEntries(template.inputs.filter(f => inputs[f.id]).map(f => [f.id, String(inputs[f.id]).slice(0, f.maxLength)]));
  return `\n# VIDEO TEMPLATE ${template.id}@${template.version}\n${JSON.stringify({
    sceneTypes: template.sceneTypes.map(id => ({ id, guide: template.sceneGuides[id] })),
    inputs: provided, design: template.design,
  })}\nUse exactly these scene type ids in scenes[].templateType. Put visible text and structured values in scenes[].templateProps. Common fields include headline, subhead, stat, label, steps (array), and cta; use any template-specific fields defined by the scene guides. Keep researched claims and displayed words sourced. Do not invent product metrics. New story facts and narration belong only to this video.\n`;
}
