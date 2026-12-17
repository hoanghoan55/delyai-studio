import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function defaultExportsDir() {
  return path.join(os.homedir(), 'Videos', 'Delyai Studio');
}

export function exportsDirFor(cfg) {
  return cfg?.exportsDir || defaultExportsDir();
}

export function cleanMp4FileName(meta, id) {
  const existing = String(meta?.render?.exportFile || '').trim();
  if (
    existing &&
    /\.mp4$/i.test(existing) &&
    !existing.includes('/') &&
    !existing.includes('\\') &&
    !/[<>:"|?*\x00-\x1F]/.test(existing)
  ) {
    return existing;
  }
  const raw = (
    String(meta?.title || meta?.brief || id || 'delyai-video')
      .normalize('NFC')
      .replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim()
      .slice(0, 72) || 'delyai-video'
  );
  const shortId = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(-8);
  return shortId && !raw.includes(shortId) ? `${raw} (${shortId}).mp4` : `${raw}.mp4`;
}

export function publishMp4ToExports(cfg, projectDir, id, meta) {
  const srcMp4 = path.join(projectDir, 'out.mp4');
  if (!fs.existsSync(srcMp4) || fs.statSync(srcMp4).size <= 0) return null;
  const dir = exportsDirFor(cfg);
  fs.mkdirSync(dir, { recursive: true });
  const fileName = cleanMp4FileName(meta, id);
  const dest = path.join(dir, fileName);
  fs.copyFileSync(srcMp4, dest);
  return { dir, fileName, filePath: dest };
}

export function resolveOrSyncExportedMp4(cfg, agent, id) {
  const dir = exportsDirFor(cfg);
  fs.mkdirSync(dir, { recursive: true });
  const m = agent.meta(id);
  const fileName = cleanMp4FileName(m, id);
  const dest = path.join(dir, fileName);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
    return { dir, fileName, filePath: dest, exists: true };
  }
  const srcMp4 = path.join(agent.dir(id), 'out.mp4');
  if (fs.existsSync(srcMp4) && fs.statSync(srcMp4).size > 0) {
    fs.copyFileSync(srcMp4, dest);
    if (m.render && m.render.exportFile !== fileName) {
      agent.saveMeta(id, { render: { ...m.render, exportFile: fileName, exportPath: dest } });
    }
    return { dir, fileName, filePath: dest, exists: true };
  }
  return { dir, fileName, filePath: dest, exists: false };
}
