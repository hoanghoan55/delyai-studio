#!/usr/bin/env node
/* Đăng ký mô hình 3D (.glb) thương mại/CC0 vào assets/models + manifest.json.
   Chạy: node scripts/fetch-models.mjs <file-hoặc-thư-mục> [--id ten] [--name "Tên"] [--category nhom] [--tags "a,b"] [--license "CC0-1.0"] [--source "Kenney"] [--no-recolor] */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'assets', 'models');
const MAX_BYTES = 5 * 1024 * 1024;
const ID_RE = /^[a-z0-9-]+$/;

export function validateGlbBuffer(buf, filename = 'model.glb') {
  if (!Buffer.isBuffer(buf) || buf.length < 28) throw new Error(`${filename}: file .glb quá nhỏ hoặc hỏng`);
  if (buf.length > MAX_BYTES) throw new Error(`${filename}: vượt quá giới hạn ${Math.round(MAX_BYTES / (1024 * 1024))} MB`);
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const totalLen = buf.readUInt32LE(8);
  if (magic !== 0x46546c67 || version !== 2 || totalLen > buf.length) {
    throw new Error(`${filename}: không phải binary glTF v2 (.glb) hợp lệ`);
  }
  const chunkLen = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  if (chunkType !== 0x4e4f534a || 20 + chunkLen > buf.length) {
    throw new Error(`${filename}: thiếu JSON chunk hợp lệ`);
  }
  let doc;
  try { doc = JSON.parse(buf.subarray(20, 20 + chunkLen).toString('utf8')); }
  catch { throw new Error(`${filename}: JSON bên trong .glb bị lỗi`); }

  const exts = [...(doc.extensionsUsed || []), ...(doc.extensionsRequired || [])];
  if (exts.includes('KHR_draco_mesh_compression')) {
    throw new Error(`${filename}: đang nén Draco — hãy xuất lại bản .glb không nén Draco để chạy 100% offline`);
  }
  for (const row of [...(doc.buffers || []), ...(doc.images || [])]) {
    if (row?.uri && !/^data:/i.test(String(row.uri).trim())) {
      throw new Error(`${filename}: chứa URI ngoài (${row.uri}); chỉ nhận .glb tự chứa hoàn toàn`);
    }
  }
  return doc;
}

function runCli() {
  const argv = process.argv.slice(2), flags = {}, positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { positional.push(a); continue; }
    const key = a.slice(2), next = argv[i + 1];
    if (next && !next.startsWith('--')) { flags[key] = next; i++; } else flags[key] = true;
  }
  const src = positional[0];
  if (!src) {
    console.error('Dùng: node scripts/fetch-models.mjs <file-glb-hoặc-thư-mục> [--id ten] [--name "Tên"] [--category nhom] [--tags "a,b"] [--license "CC0-1.0"] [--source "Kenney"] [--no-recolor]');
    process.exit(1);
  }
  if (!fs.existsSync(src)) { console.error('Không tồn tại: ' + src); process.exit(1); }

  fs.mkdirSync(DIR, { recursive: true });
  const manPath = path.join(DIR, 'manifest.json');
  let man = { version: 1, models: [] };
  try {
    const m = JSON.parse(fs.readFileSync(manPath, 'utf8'));
    if (Array.isArray(m.models)) man = { version: m.version || 1, models: m.models };
  } catch { /* fresh manifest */ }

  const isDir = fs.statSync(src).isDirectory();
  const files = isDir
    ? fs.readdirSync(src).filter(f => /\.glb$/i.test(f)).map(f => path.join(src, f))
    : [src];
  if (!files.length) { console.error('Không tìm thấy file .glb nào trong ' + src); process.exit(1); }

  let ok = 0;
  for (const filePath of files) {
    const baseName = path.basename(filePath);
    const rawSlug = (files.length === 1 && flags.id)
      ? String(flags.id)
      : path.basename(filePath, path.extname(filePath));
    const id = rawSlug
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
    try {
      if (!ID_RE.test(id)) throw new Error(`${baseName}: id "${id}" không hợp lệ (chỉ a-z, 0-9, dấu -)`);
      const buf = fs.readFileSync(filePath);
      validateGlbBuffer(buf, baseName);
      const outFile = `${id}.glb`;
      fs.writeFileSync(path.join(DIR, outFile), buf);
      const prev = man.models.find(m => m.id === id) || {};
      const parsedTags = typeof flags.tags === 'string'
        ? flags.tags.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
        : (Array.isArray(prev.tags) ? prev.tags : [id]);
      const entry = {
        id,
        file: outFile,
        name: String(flags.name || prev.name || id),
        category: String(flags.category || prev.category || 'custom'),
        tags: [...new Set(parsedTags)],
        bytes: buf.length,
        recolor: flags['no-recolor'] ? false : (prev.recolor ?? true),
        license: String(prev.license || flags.license || 'CC0-1.0'),
        source: String(prev.source || flags.source || 'user-provided'),
      };
      man.models = man.models.filter(m => m.id !== id).concat(entry);
      ok++;
    } catch (e) {
      console.error('✘ ' + e.message);
    }
  }

  man.models.sort((a, b) => a.id.localeCompare(b.id));
  fs.writeFileSync(manPath, JSON.stringify(man, null, 2) + '\n');
  console.log(`Đã nhập ${ok}/${files.length} mô hình .glb → assets/models/ (tổng ${man.models.length} mô hình).`);
  if (!ok) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
