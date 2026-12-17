/* Soi CHUỖI HIỂN THỊ trong web/src/*.jsx tìm em dash và emoji.
 *
 * Vì sao phải soi thay vì grep thẳng: nguồn của dự án lấy đầy comment tiếng Việt có em dash, và em dash
 * trong ghi chú kỹ thuật là hợp lệ. Nhưng em dash trong nhãn người dùng đọc là dấu canh gọi — chữ trông như
 * bản dịch máy. Comment không hiện ra nên không được tính vào; chuỗi trong JSX thì có.
 */
import fs from 'node:fs';
import path from 'node:path';

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;
const DASH = /[—–]/;

export function findLabelGlyphs(dir) {
  const bad = [];
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.jsx'))) {
    const raw = fs.readFileSync(path.join(dir, f), 'utf8');
    const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    const push = s => {
      const t = s.trim().replace(/\s+/g, ' ');
      if (t && (DASH.test(t) || EMOJI.test(t))) bad.push(f + ': ' + t.slice(0, 70));
    };
    for (const m of src.matchAll(/>([^<>{}]+)</g)) push(m[1]);          // JSX text
    for (const m of src.matchAll(/"([^"\n]{4,})"/g)) push(m[1]);        // thuộc tính / chuỗi
    for (const m of src.matchAll(/'([^'\n]{4,})'/g)) push(m[1]);
    for (const m of src.matchAll(/`([^`\n]{4,})`/g)) push(m[1]);
  }
  return bad;
}
