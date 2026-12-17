import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';

const VALID_ID = /^[a-z0-9-]+$/;
const VALID_FILE = /^[a-z0-9-]+\.glb$/;

const fold = s => String(s || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/gi, 'd')
  .toLowerCase();

export function readModelManifest(dirPath) {
  try {
    if (!dirPath) return [];
    const file = path.join(dirPath, 'manifest.json');
    if (!fs.existsSync(file)) return [];
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (Array.isArray(data?.models) ? data.models : [])
      .filter(m => m && VALID_ID.test(m.id || '') && VALID_FILE.test(m.file || ''));
  } catch {
    return [];
  }
}

export function listAvailableModels(projectDir = null) {
  const shared = readModelManifest(path.join(ROOT, 'assets', 'models'));
  const local = projectDir ? readModelManifest(path.join(projectDir, 'models')) : [];
  const byId = new Map();
  for (const m of shared) byId.set(m.id, m);
  for (const m of local) byId.set(m.id, m);
  return [...byId.values()];
}

export function matchModelsForBrief(brief = '', models = [], limit = 6) {
  const foldedBrief = fold(brief);
  const scored = models.map((m, idx) => {
    let score = 0;
    const idTokens = fold(m.id).split('-').filter(t => t.length >= 2);
    for (const tok of idTokens) {
      if (foldedBrief.includes(tok)) score += 3;
    }
    for (const tag of Array.isArray(m.tags) ? m.tags : []) {
      const fTag = fold(tag).trim();
      if (fTag && foldedBrief.includes(fTag)) score += fTag.includes(' ') ? 5 : 3;
    }
    const cat = fold(m.category);
    if (cat && foldedBrief.includes(cat)) score += 2;
    return { model: m, score, idx };
  });
  return scored
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, limit)
    .map(x => x.model);
}

export function modelLine(brief = '', projectDir = null) {
  try {
    const models = listAvailableModels(projectDir);
    if (!models.length) return '';
    const matched = matchModelsForBrief(brief, models, 6);
    const allIds = models.map(m => m.id).join(', ');
    const rec = matched.length
      ? ` Gợi ý hợp brief: ${matched.map(m => `${m.id} (${m.name})`).join(', ')}.`
      : '';
    return `Kho mô hình 3D .glb CC0 CÓ SẴN (${models.length} mẫu tự đồng bộ bảng màu — nạp \`V.model('<id>')\` 1 lần trong \`setup(V)\`, đặt vào cảnh bằng \`V.kit.model('key', '<id>', { size: 2.2 })\`): ${allIds}.${rec}`;
  } catch {
    return '';
  }
}
