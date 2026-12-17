import { createHash } from 'node:crypto';
import { extractJson } from '../llm.mjs';

export function proposalMessages(manifest, instruction, scope = {}, assets = []) {
  const scenes = (manifest.scenes || []).filter(scene => !scope.sceneId || scene.id === scope.sceneId).map(scene => ({
    id: scene.id, start: scene.start, duration: scene.duration,
    elements: (scene.elements || []).map(({ id, type, props }) => ({ id, type, props })),
  }));
  return [
    { role: 'system', content: 'Return exactly one JSON object: {"commands":[...]}. Do not return code, prose, markdown, file paths or new IDs. You may use only commands set_element, replace_image, set_audio_gain. set_element values may contain only text, color, font, size, weight, align. replace_image must use an exact ID from availableAssets. Preserve every fact and the original narration. Do not change scene timing or utterance assignments.' },
    { role: 'user', content: JSON.stringify({ instruction, scope, document: { version: manifest.version, scenes, audioSettings: manifest.editorAudioSettings || { music: 1, sfx: 1, vo: 1 }, availableAssets: assets.map(({ id, mime, width, height }) => ({ id, mime, width, height })) } }) },
  ];
}

export function parseProposal(text) {
  let value;
  try { value = extractJson(text); }
  catch { throw Object.assign(new Error('AI không trả về đề xuất JSON hợp lệ.'), { status: 422, code: 'INVALID_PROPOSAL' }); }
  if (!value || Object.keys(value).some(key => key !== 'commands') || !Array.isArray(value.commands) || !value.commands.length || value.commands.length > 16)
    throw Object.assign(new Error('Đề xuất cần có từ 1 đến 16 lệnh chỉnh hợp lệ.'), { status: 422, code: 'INVALID_PROPOSAL' });
  return value.commands;
}

export function proposalId(videoId, revision, commands) {
  return createHash('sha256').update(`${videoId}:${revision}:${JSON.stringify(commands)}:${Date.now()}`).digest('hex').slice(0, 24);
}
