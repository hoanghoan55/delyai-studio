#!/usr/bin/env node
/* Đăng ký logo thương hiệu vào assets/logos + manifest.json.
   Chạy: node scripts/fetch-logos.mjs <thư-mục-chứa-svg> [--id tên] [--name "Tên"] [--brand "Hãng"] [--hex "#RRGGBB"]
   Không tải từ mạng: logo là nhãn hiệu của chủ sở hữu, người dùng tự đưa file vào. Script chỉ kiểm tra
   an toàn, chép vào kho và ghi manifest — cùng khuôn với fetch-fonts.mjs (idempotent, giữ license cũ). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), DIR = path.join(ROOT, 'assets', 'logos');
const MAX = 200 * 1024;
const ID = /^[a-z0-9-]+$/;

const argv = process.argv.slice(2), flags = {}, positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) { positional.push(a); continue; }
  const key = a.slice(2), next = argv[i + 1];
  if (next && !next.startsWith('--')) { flags[key] = next; i++; } else flags[key] = true;
}
const src = positional[0];
if (!src) { console.error('Dùng: node scripts/fetch-logos.mjs <thư-mục-chứa-svg> [--id tên] [--name "Tên"] [--brand "Hãng"] [--hex "#RRGGBB"]'); process.exit(1); }
if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) { console.error('Không phải thư mục: ' + src); process.exit(1); }

/* Cùng bộ luật với V.svg (web/studio.js): SVG có script/tài nguyên ngoài là lỗ hổng, không phải logo. */
function checkSvg(markup, name) {
  if (markup.length > MAX) throw new Error(`${name}: lớn hơn ${MAX / 1024} KB`);
  if (!/<svg[\s>]/i.test(markup)) throw new Error(`${name}: không phải SVG`);
  if (/<script[\s>]/i.test(markup)) throw new Error(`${name}: có <script>`);
  if (/<foreignObject[\s>]/i.test(markup)) throw new Error(`${name}: có <foreignObject>`);
  if (/\son[a-z]+\s*=/i.test(markup)) throw new Error(`${name}: có thuộc tính sự kiện on*`);
  if (/(?:href|src)\s*=\s*["'](?!\s*#)/i.test(markup)) throw new Error(`${name}: trỏ ra tài nguyên ngoài`);
  if (/url\(\s*["']?(?!\s*#)/i.test(markup)) throw new Error(`${name}: có url() ngoài #fragment`);
}

fs.mkdirSync(DIR, { recursive: true });
const manPath = path.join(DIR, 'manifest.json');
let man = { version: 1, logos: [] };
try { const m = JSON.parse(fs.readFileSync(manPath, 'utf8')); if (Array.isArray(m.logos)) man = { version: m.version || 1, logos: m.logos }; } catch { /* chưa có */ }

const files = fs.readdirSync(src).filter(f => /\.svg$/i.test(f));
if (!files.length) { console.error('Không có .svg trong ' + src); process.exit(1); }
let ok = 0;
for (const f of files) {
  const id = (files.length === 1 && flags.id ? String(flags.id) : path.basename(f, path.extname(f))).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  try {
    if (!ID.test(id)) throw new Error(`${f}: id "${id}" không hợp lệ (chỉ a-z, 0-9, dấu -)`);
    const markup = fs.readFileSync(path.join(src, f), 'utf8');
    checkSvg(markup, f);
    const file = id + '.svg';
    fs.writeFileSync(path.join(DIR, file), markup);
    /* Entry đã có thì GIỮ license/source — cùng cái bẫy fetch-fonts.mjs đã ghi: ghi đè là xoá khai
       giấy phép vừa có, và lần chạy sau lặng lẽ phát tán logo không ghi nguồn. */
    const prev = man.logos.find(l => l.id === id) || {};
    man.logos = man.logos.filter(l => l.id !== id).concat({
      id, file,
      name: String(flags.name || prev.name || id),
      brand: String(flags.brand || prev.brand || ''),
      ...(flags.hex || prev.hex ? { hex: String(flags.hex || prev.hex) } : {}),
      source: String(prev.source || flags.source || 'user-provided'),
      license: String(prev.license || 'Nhãn hiệu của chủ sở hữu. Chỉ dùng nội bộ/minh họa.'),
    }).sort((a, b) => a.id.localeCompare(b.id));
    ok++;
    console.log('✔ ' + id + ' ← ' + f);
  } catch (e) { console.error('✘ ' + e.message); }
}
man.logos.sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(manPath, JSON.stringify(man, null, 2) + '\n');
/* Entry trỏ tới file đã bị xoá là bẫy im lặng: V.logo sẽ 404 lúc render, không phải lúc biên tập. */
for (const l of man.logos) if (!fs.existsSync(path.join(DIR, l.file))) console.warn('⚠ manifest có "' + l.id + '" nhưng thiếu ' + l.file);
console.log(`${ok}/${files.length} logo đã đăng ký · manifest: ${man.logos.length} mục`);
process.exitCode = ok ? 0 : 1;
