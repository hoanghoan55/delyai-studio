import path from 'node:path';
import { launchBrowser, startStaticServer, pageUrl } from './browser.mjs';
import { canvasFor } from './validate.mjs';
import { estimateEdit } from './edit-budget.mjs';
import { extractJson } from './llm.mjs';
import { assertRuntimeTimeline } from './render-input-check.mjs';

const MAX_IMAGE_BYTES = 24000;
const OUTPUT_TOKENS = 2048;
export function editVisionMessages(instruction, before, after) {
  return [{ role: 'system', content: 'Bạn là người kiểm tra hình ảnh độc lập. So sánh các khung cùng thời điểm của cảnh trước và sau. Kiểm tra cẩn thận: chữ nhỏ hoặc tương phản kém, bị cắt hoặc che; đối tượng hay biểu tượng chồng lên nhau gây khó hiểu (ví dụ người che đồng hồ); hình không phù hợp nội dung; thay đổi bố cục lệch hoặc không đáp ứng yêu cầu. Chỉ báo lỗi mới nhìn thấy rõ so với trước; chỉ rõ đối tượng và khung hình. Không suy đoán chuyển động giữa các khung. Trả đúng JSON {"regression":boolean,"issues":["mô tả bằng chứng"]}. Nếu không đủ bằng chứng trả {"regression":null,"issues":[]}.' },
    { role: 'user', content: [{ type: 'text', text: `Yêu cầu sửa: ${String(instruction).slice(0, 2000)}\nẢnh TRƯỚC:` }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + before } }, { type: 'text', text: 'Ảnh SAU, cùng các thời điểm:' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + after } }] }];
}
export function editVisionEstimate(instruction) {
  return estimateEdit(editVisionMessages(instruction, 'A'.repeat(MAX_IMAGE_BYTES * 4 / 3), 'A'.repeat(MAX_IMAGE_BYTES * 4 / 3)), OUTPUT_TOKENS);
}
export function parseEditVision(text) {
  const value = extractJson(text);
  if (!value || !Array.isArray(value.issues) || value.issues.some(x => typeof x !== 'string') || ![true, false, null].includes(value.regression)) throw new Error('Model không trả đánh giá hình ảnh hợp lệ');
  if (value.regression === true && !value.issues.some(x => x.trim())) throw new Error('Đánh giá hình ảnh thiếu bằng chứng');
  if (value.regression === false && value.issues.some(x => x.trim())) throw new Error('Đánh giá hình ảnh mâu thuẫn');
  if (value.regression === null) throw new Error('Model không đủ bằng chứng để so sánh hình ảnh');
  return { regression: value.regression, issues: value.issues.map(x => x.slice(0, 500)).slice(0, 8) };
}

// Render two identical scene-relative times without writing critic artifacts over a previous review.
export async function captureEditScene(cfg, id, sceneIndex, base) {
  const canvas = canvasFor(path.join(cfg.projectsDir, id));
  const scale = Math.min(1, 640 / Math.max(canvas.CW, canvas.CH));
  const width = Math.round(canvas.CW * scale), height = Math.round(canvas.CH * scale);
  const srv = base ? null : await startStaticServer(cfg); let browser;
  try {
    browser = await launchBrowser(cfg);
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    await page.goto(pageUrl(base || srv.base, id, { w: width, h: height }, cfg));
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    const info = await page.evaluate(() => ({ error: window.__error, info: window.__info() }));
    if (info.error) throw new Error(info.error);
    await assertRuntimeTimeline(page, path.join(cfg.projectsDir, id));
    const start = info.info.starts?.[sceneIndex], dur = info.info.durs?.[sceneIndex], fps = Number(info.info.fps) || 30;
    if (!Number.isFinite(start) || !Number.isFinite(dur) || dur <= 0) throw new Error('Không tìm thấy thời gian cảnh để so sánh');
    const frames = [];
    for (const fraction of [.35, .75]) frames.push(await page.evaluate(frame => window.__frame(frame, false), Math.max(0, Math.round((start + dur * fraction) * fps))));
    const jpeg = await page.evaluate(async ({ frames, width, height, maxBytes }) => {
      const c = document.createElement('canvas'); c.width = width * 2; c.height = height;
      const ctx = c.getContext('2d');
      for (let i = 0; i < frames.length; i++) { const image = new Image(); image.src = 'data:image/jpeg;base64,' + frames[i]; await image.decode(); ctx.drawImage(image, i * width, 0, width, height); }
      for (const quality of [.6, .45, .3, .2, .1]) {
        const image = c.toDataURL('image/jpeg', quality).split(',')[1];
        if (Math.ceil(image.length * 3 / 4) <= maxBytes) return image;
      }
      return c.toDataURL('image/jpeg', .1).split(',')[1];
    }, { frames, width, height, maxBytes: MAX_IMAGE_BYTES });
    if (Buffer.byteLength(jpeg, 'base64') > MAX_IMAGE_BYTES) throw new Error('Ảnh so sánh quá lớn cho ngân sách review');
    return jpeg;
  } finally { if (browser) await browser.close().catch(() => {}); if (srv) await srv.close?.().catch(() => {}); }
}
