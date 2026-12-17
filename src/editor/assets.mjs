import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const MAX_BYTES = 1024 * 1024;
function safeDir(dir, relative) {
  const root = fs.realpathSync(dir), candidate = path.resolve(root, relative);
  if (!candidate.startsWith(root + path.sep)) throw new Error('Asset path escapes the project');
  fs.mkdirSync(candidate, { recursive: true });
  const real = fs.realpathSync(candidate);
  if (!real.startsWith(root + path.sep)) throw new Error('Asset directory escapes the project');
  return real;
}
const indexPath = dir => path.join(safeDir(dir, '.studio-editor'), 'assets.json');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function imageType(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && bytes.toString('ascii', 12, 16) === 'IHDR')
    return { mime: 'image/png', ext: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 4 <= bytes.length) {
      if (bytes[at] !== 0xff) { at++; continue; }
      const marker = bytes[at + 1]; at += 2;
      if ([0xd8,0xd9,0x01,0xd0,0xd1,0xd2,0xd3,0xd4,0xd5,0xd6,0xd7].includes(marker)) continue;
      if (at + 2 > bytes.length) break;
      const length = bytes.readUInt16BE(at); if (length < 2 || at + length > bytes.length) break;
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
        if (length < 7) break;
        return { mime: 'image/jpeg', ext: 'jpg', height: bytes.readUInt16BE(at + 3), width: bytes.readUInt16BE(at + 5) };
      }
      at += length;
    }
  }
  return null;
}

function atomicJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(temp, JSON.stringify(value, null, 2), { flag: 'wx' }); fs.renameSync(temp, file); }
  finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}

export function editorAssets(dir) {
  try {
    const file = indexPath(dir);
    if (!fs.existsSync(file)) return [];
    const root = fs.realpathSync(dir), realFile = fs.realpathSync(file);
    if (!realFile.startsWith(root + path.sep)) return [];
    const value = JSON.parse(fs.readFileSync(realFile, 'utf8'));
    return Array.isArray(value) ? value.filter(asset => asset && /^asset-[a-f0-9]{24}$/.test(asset.id) && typeof asset.file === 'string') : [];
  } catch { return []; }
}

export function verifyEditorAsset(dir, asset) {
  if (!asset || !/^asset-[a-f0-9]{24}$/.test(asset.id) || !/^[a-f0-9]{64}$/.test(asset.hash)
      || !/^assets\/studio-[a-f0-9]{64}\.(?:png|jpg)$/.test(asset.file) || asset.file !== `assets/studio-${asset.hash}.${asset.file.endsWith('.png') ? 'png' : 'jpg'}`) return false;
  const root = path.resolve(dir), file = path.resolve(root, asset.file);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return false;
  try { const realRoot = fs.realpathSync(root), realFile = fs.realpathSync(file); return realFile.startsWith(realRoot + path.sep) && digest(fs.readFileSync(realFile)) === asset.hash; } catch { return false; }
}

export function ingestEditorImage({ dir, bytes, ffmpeg = 'ffmpeg' }) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES) throw Object.assign(new Error('Ảnh phải nhỏ hơn hoặc bằng 1 MiB.'), { status: 413, code: 'ASSET_TOO_LARGE' });
  const detected = imageType(bytes);
  if (!detected || detected.width < 1 || detected.height < 1 || detected.width > 8192 || detected.height > 8192 || detected.width * detected.height > 25000000)
    throw Object.assign(new Error('Chỉ nhận PNG/JPEG hợp lệ, tối đa 8192px và 25 megapixel.'), { status: 422, code: 'INVALID_ASSET' });
  const hash = digest(bytes), id = `asset-${hash.slice(0, 24)}`, file = `assets/studio-${hash}.${detected.ext}`;
  if (!verifyEditorAsset(dir, { id, hash, file })) {
    const root = fs.realpathSync(dir), destination = path.resolve(root, file), temp = `${destination}.${randomUUID()}.tmp`;
    if (!destination.startsWith(root + path.sep)) throw Object.assign(new Error('Đường dẫn asset vượt khỏi project.'), { status: 422, code: 'INVALID_ASSET' });
    const assetDir = safeDir(dir, 'assets');
    if (path.dirname(destination) !== assetDir) throw Object.assign(new Error('Đường dẫn asset vượt khỏi project.'), { status: 422, code: 'INVALID_ASSET' });
    try {
      fs.writeFileSync(temp, bytes, { flag: 'wx' });
      const decoded = spawnSync(ffmpeg, ['-v', 'error', '-nostdin', '-i', temp, '-frames:v', '1', '-f', 'null', '-'],
        { encoding: 'utf8', timeout: 8000, windowsHide: true, maxBuffer: 128 * 1024 });
      if (decoded.error || decoded.status !== 0) throw Object.assign(new Error('Ảnh không giải mã được; file không được thêm vào project.'), { status: 422, code: 'INVALID_ASSET' });
      if (!fs.existsSync(destination)) fs.renameSync(temp, destination);
    } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
  }
  const current = editorAssets(dir), entry = { id, kind: 'image', file, hash, mime: detected.mime, width: detected.width, height: detected.height };
  if (!current.some(asset => asset.id === id)) atomicJson(indexPath(dir), [...current, entry]);
  return entry;
}
