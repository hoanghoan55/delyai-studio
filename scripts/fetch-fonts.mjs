#!/usr/bin/env node
/* Tải font (Google Fonts, giấy phép OFL, có tiếng Việt) về assets/fonts và ghi fonts.json.
   Chạy: npm run fonts            (tải tất cả)     |     node scripts/fetch-fonts.mjs Unbounded
   Đổi nguồn: FONT_BASE_URL=http://... node scripts/fetch-fonts.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), DIR = path.join(ROOT, 'assets', 'fonts');
const BASE = process.env.FONT_BASE_URL || 'https://raw.githubusercontent.com/google/fonts/main/ofl';
const FONTS = [
  { family: 'Geist', file: 'Geist.ttf', path: 'geist/Geist%5Bwght%5D.ttf', weight: '100 900', license: 'SIL Open Font License 1.1', source: 'https://github.com/google/fonts/tree/main/ofl/geist' },
  { family: 'Inter', file: 'Inter.ttf', path: 'inter/Inter%5Bopsz,wght%5D.ttf', weight: '100 900', license: 'SIL Open Font License 1.1', source: 'https://github.com/google/fonts/tree/main/ofl/inter' },
  { family: 'Unbounded', file: 'Unbounded.ttf', path: 'unbounded/Unbounded%5Bwght%5D.ttf', weight: '200 900', license: 'SIL Open Font License 1.1', source: 'https://github.com/google/fonts/tree/main/ofl/unbounded' },
  /* Be Vietnam Pro là font GIAO DIỆN (web/app.html), KHÔNG phải font model chọn cho video — nên
     `uiOnly` giữ nó ra khỏi fonts.json (availableFonts() đọc file đó; lọt vào là đổi luôn lựa chọn
     font của kịch bản). Google Fonts không phát hành bản biến cho family này (bản cũ trỏ
     BeVietnamPro%5Bwght%5D.ttf → 404 và đó chính là lý do UI rơi về Segoe UI, đo 17/10), nên tải
     bốn file tĩnh đúng bốn weight mà styles.css dùng. Bốn file này ĐÃ nằm trong repo (.gitignore có
     dòng `!`); mục này để `npm run fonts` khôi phục được khi thiếu. */
  { family: 'Be Vietnam Pro', uiOnly: true, license: 'SIL Open Font License 1.1', source: 'https://github.com/google/fonts/tree/main/ofl/bevietnampro',
    parts: [['Regular', 400], ['Medium', 500], ['SemiBold', 600], ['Bold', 700]].map(([w, n]) => ({ file: `BeVietnamPro-${w}.ttf`, path: `bevietnampro/BeVietnamPro-${w}.ttf`, weight: String(n) })) },
  { family: 'Montserrat', file: 'Montserrat.ttf', path: 'montserrat/Montserrat%5Bwght%5D.ttf', weight: '100 900', license: 'SIL Open Font License 1.1', source: 'https://github.com/google/fonts/tree/main/ofl/montserrat' },
  { family: 'Space Grotesk', file: 'SpaceGrotesk.ttf', path: 'spacegrotesk/SpaceGrotesk%5Bwght%5D.ttf', weight: '300 700', license: 'SIL Open Font License 1.1', source: 'https://github.com/google/fonts/tree/main/ofl/spacegrotesk' },
];
const VALID_FONT_MAGICS = ['\x00\x01\x00\x00', 'true', 'OTTO'];
const REQUIRED_CORE_FILES = [
  'Geist.ttf',
  'Inter.ttf',
  'Unbounded.ttf',
  'BeVietnamPro-Regular.ttf',
  'BeVietnamPro-Medium.ttf',
  'BeVietnamPro-SemiBold.ttf',
  'BeVietnamPro-Bold.ttf',
  'BarlowCondensed-Regular.ttf',
  'BarlowCondensed-Medium.ttf',
  'BarlowCondensed-SemiBold.ttf',
  'BarlowCondensed-Bold.ttf',
];

function isValidFontFile(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size < 20000) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const hdr = Buffer.alloc(4);
      fs.readSync(fd, hdr, 0, 4, 0);
      return VALID_FONT_MAGICS.includes(hdr.toString('latin1', 0, 4));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

const rawArgs = process.argv.slice(2);
const forceDownload = rawArgs.includes('--force');
const only = rawArgs.filter(s => s !== '--force').map(s => s.toLowerCase());
fs.mkdirSync(DIR, { recursive: true });
const manPath = path.join(DIR, 'fonts.json');
let origManRaw = '';
let man = {};
try {
  origManRaw = fs.readFileSync(manPath, 'utf8');
  man = JSON.parse(origManRaw);
} catch { /* chưa có */ }
let okCount = 0;
let downloadedAny = false;
for (const f of FONTS) {
  if (only.length && !only.includes(f.family.toLowerCase())) continue;
  /* `parts` = family gồm nhiều file tĩnh (mỗi weight một file). Không có `parts` thì một file duy nhất. */
  for (const p of f.parts || [{ file: f.file, path: f.path, weight: f.weight }]) {
    const dest = path.join(DIR, p.file);
    const localValid = isValidFontFile(dest);
    if (!forceDownload && localValid) {
      if (!f.uiOnly && !man[f.family]) {
        man[f.family] = { file: p.file, weight: p.weight, license: f.license, source: f.source };
        downloadedAny = true;
      }
      okCount++;
      const kb = (fs.statSync(dest).size / 1024).toFixed(0);
      console.log(`✔ ${f.family}${f.parts ? ' ' + p.weight : ''}  (${kb} KB, sẵn có)`);
      continue;
    }
    try {
      const r = await fetch(`${BASE}/${p.path}`, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer()), magic = buf.toString('latin1', 0, 4);
      if (buf.length < 20000 || !VALID_FONT_MAGICS.includes(magic)) throw new Error('file tải về không phải font TTF/OTF');
      fs.writeFileSync(dest, buf);
      /* license+source PHẢI đi theo mỗi mục: fonts.json là nơi khai giấy phép (LICENSE MIT không phủ font,
         font mang SIL OFL 1.1). Ghi thiếu hai field này thì đúng nghĩa `npm run fonts` xóa sạch khai giấy
         phép vừa có — CI chạy `npm run fonts` trước test nên lỗi đó nhân bản trên mọi build.
         uiOnly: font giao diện, KHÔNG được lọt vào fonts.json (xem availableFonts, src/agent.mjs). */
      if (!f.uiOnly) {
        man[f.family] = { file: p.file, weight: p.weight, license: f.license, source: f.source };
        downloadedAny = true;
      }
      okCount++;
      console.log(`✔ ${f.family}${f.parts ? ' ' + p.weight : ''}  (${(buf.length / 1024).toFixed(0)} KB)`);
    } catch (e) {
      if (localValid) {
        okCount++;
        console.log(`⚠ ${f.family}${f.parts ? ' ' + p.weight : ''}: dùng bản sẵn có (${e.message})`);
      } else {
        console.log(`✘ ${f.family}${f.parts ? ' ' + p.weight : ''}: ${e.message}`);
      }
    }
  }
}
const nextManRaw = JSON.stringify(man, null, 2);
if (downloadedAny || !fs.existsSync(manPath) || (!origManRaw && Object.keys(man).length > 0)) {
  fs.writeFileSync(manPath, nextManRaw);
}
const missingCore = only.length === 0 ? REQUIRED_CORE_FILES.filter(name => !isValidFontFile(path.join(DIR, name))) : [];
if (missingCore.length > 0) {
  console.error(`\n✘ Thiếu font cốt lõi bắt buộc: ${missingCore.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log(okCount ? `\nĐã xác minh ${okCount} font & ${manPath}` : '\nKhông tải được font nào — kiểm tra mạng.');
  process.exitCode = okCount || (only.length === 0 && Object.keys(man).length > 0) ? 0 : 1;
}
