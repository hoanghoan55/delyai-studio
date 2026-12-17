import fs from 'node:fs';
import path from 'node:path';

// A renderer may recover from a failed timeline fetch, but a validator or visual
// comparison must never silently treat that incomplete render as evidence.
export async function assertRuntimeTimeline(page, projectDir) {
  const file = path.join(projectDir, 'timeline.json');
  if (!fs.existsSync(file)) return;
  let expected;
  try { expected = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { throw new Error('Không đọc được timeline.json để kiểm tra khung hình'); }
  const actual = await page.evaluate(() => window.__p?.timeline ?? null);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('Không nạp đúng timeline.json; không thể kiểm tra video hoặc phụ đề một cách đáng tin cậy');
}
