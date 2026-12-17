import fs from 'node:fs';
import path from 'node:path';

const names = ['project.js', 'body.js', 'preview.jpg', 'cues.json'];
const keys = ['versions', 'lastChange', 'validation', 'critique', 'audioReview', 'render', 'qa', 'exportAttempt', 'patched', 'status', 'error'];
const directory = dir => path.join(dir, '.edit-transaction');

function clean(tx) {
  for (const file of [...names.map((_, i) => `${i}.bak`), 'marker.json', 'committed.json', 'marker.tmp']) {
    const target = path.join(tx, file); if (fs.existsSync(target)) fs.unlinkSync(target);
  }
  if (fs.existsSync(tx)) fs.rmdirSync(tx);
}

export function beginEditTransaction(dir, meta) {
  const tx = directory(dir);
  if (fs.existsSync(path.join(tx, 'marker.json')) || fs.existsSync(path.join(tx, 'committed.json'))) throw new Error('Cần khôi phục giao dịch sửa cảnh trước khi tiếp tục');
  if (fs.existsSync(tx)) clean(tx);
  fs.mkdirSync(tx);
  const files = names.map((name, i) => {
    const file = path.join(dir, name), exists = fs.existsSync(file);
    if (exists) fs.copyFileSync(file, path.join(tx, `${i}.bak`));
    return { name, exists };
  });
  const before = Object.fromEntries(keys.map(key => [key, meta[key] ?? null]));
  fs.writeFileSync(path.join(tx, 'marker.tmp'), JSON.stringify({ files, before }));
  fs.renameSync(path.join(tx, 'marker.tmp'), path.join(tx, 'marker.json'));
}

export function recoverEditTransaction(dir) {
  const tx = directory(dir), marker = path.join(tx, 'marker.json');
  if (!fs.existsSync(tx)) return null;
  if (fs.existsSync(path.join(tx, 'committed.json'))) { clean(tx); return null; }
  if (!fs.existsSync(marker)) { clean(tx); return null; }
  const saved = JSON.parse(fs.readFileSync(marker, 'utf8'));
  if (!Array.isArray(saved.files) || saved.files.length !== names.length || saved.files.some((f, i) => f.name !== names[i])) throw new Error('Bản sao giao dịch sửa cảnh không hợp lệ');
  for (const [i, file] of saved.files.entries()) {
    const target = path.join(dir, file.name), backup = path.join(tx, `${i}.bak`);
    if (file.exists) fs.copyFileSync(backup, target);
    else if (fs.existsSync(target)) fs.unlinkSync(target);
  }
  return saved.before;
}

export function finishEditRollback(dir) { const tx = directory(dir); if (fs.existsSync(tx)) clean(tx); }

export function commitEditTransaction(dir) {
  const tx = directory(dir);
  fs.renameSync(path.join(tx, 'marker.json'), path.join(tx, 'committed.json'));
  clean(tx);
}
