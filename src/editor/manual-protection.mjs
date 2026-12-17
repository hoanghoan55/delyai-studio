const clone = value => JSON.parse(JSON.stringify(value));

/** Reapply user-owned fields after AI regenerates a manifest. Missing targets are conflicts, never silent loss. */
export function applyManualProtections(manifest, protectedFields = []) {
  const next = clone(manifest), conflicts = [];
  for (const entry of protectedFields) {
    const scene = next.scenes?.find(item => item.id === entry.sceneId);
    const element = scene?.elements?.find(item => item.id === entry.elementId);
    if (!element || !element.props || !['text', 'color', 'font', 'size', 'weight', 'align', 'assetId'].includes(entry.field)
        || element.type !== 'text' && !(element.type === 'shape' && entry.field === 'color') && !(element.type === 'image' && entry.field === 'assetId')) {
      conflicts.push({ sceneId: entry.sceneId, elementId: entry.elementId, field: entry.field });
      continue;
    }
    element.props[entry.field] = entry.value;
  }
  return { manifest: next, conflicts };
}

export function updateManualProtections(current, manifest, commands = []) {
  const next = new Map((current || []).map(item => [`${item.sceneId}\0${item.elementId}\0${item.field}`, item]));
  for (const command of commands) {
    if (command?.type === 'replace_image') {
      const key = `${command.sceneId}\0${command.elementId}\0assetId`;
      next.set(key, { sceneId: command.sceneId, elementId: command.elementId, field: 'assetId', value: command.assetId });
      continue;
    }
    if (command?.type !== 'set_element' || !command.values) continue;
    for (const [field, value] of Object.entries(command.values)) {
      const key = `${command.sceneId}\0${command.elementId}\0${field}`;
      next.set(key, { sceneId: command.sceneId, elementId: command.elementId, field, value });
    }
  }
  for (const item of next.values()) {
    const scene = manifest.scenes?.find(value => value.id === item.sceneId), element = scene?.elements?.find(value => value.id === item.elementId);
    if (element?.props && Object.hasOwn(element.props, item.field)) item.value = element.props[item.field];
  }
  return [...next.values()].slice(-500);
}
