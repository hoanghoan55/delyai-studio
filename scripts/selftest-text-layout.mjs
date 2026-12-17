import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const box = {}; vm.createContext(box);
vm.runInContext(fs.readFileSync(new URL('../web/runtime.js', import.meta.url), 'utf8'), box);
const R = box.MotionRuntime.R;
const calls = [];
const ctx = {
  font: '', textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1,
  save() {}, restore() {}, beginPath() {}, rect(...args) { calls.push(['rect', ...args]); }, clip() {},
  fill() {}, stroke() {}, roundRect(...args) { calls.push(['roundRect', ...args]); },
  measureText(text) { return { width: [...String(text)].length * parseFloat(this.font.match(/([\d.]+)px/)?.[1] || 16) * .58 }; },
  fillText(text, x, y) { calls.push(['text', String(text), x, y, this.font]); },
};
R.ctx = ctx; R.W = 640; R.H = 360; R.S = 360; R.U = 3.6; R.__P = { safe: { top: .08, bottom: .1, side: .06 } };
const narrow = R.card({ x: 24, y: 24, w: 150, h: 110, title: 'Tiêu đề rất dài cho thẻ nhỏ', body: 'TỪ_KHÔNG_CÓ_KHOẢNG_TRẮNG_XYZ nội dung tiếng Việt quá dài cần tự xuống dòng và không được tràn ra khỏi nền thẻ.' });
assert.ok(narrow.w <= 150 && narrow.h <= 110);
assert.ok(calls.some(c => c[0] === 'rect'), 'card text must be clipped to its inner bounds');
const rendered = calls.filter(c => c[0] === 'text').map(c => c[1]);
assert.ok(rendered.some(s => s.includes('TỪ_') || s.includes('KHÔNG')), 'long unbroken token must be divided into lines');
assert.ok(rendered.every(s => ctx.measureText(s).width <= 150), 'card text lines must fit inside the narrow card');
const beforeShort = calls.filter(c => c[0] === 'text').length;
R.card({ x: 24, y: 160, w: 150, h: 55, title: 'Thẻ thấp', body: 'Văn bản vượt chiều cao nên phải được cắt gọn có chủ đích.' });
const shortTexts = calls.filter(c => c[0] === 'text').slice(beforeShort);
assert.ok(shortTexts.length <= 3, 'short card must cap rendered text lines');
assert.ok(shortTexts.every(c => c[3] <= 215), 'short card text must remain inside its clipped inner height');
const layout = R.__layout.wrappedCaption(ctx, 'Một câu caption tiếng Việt rất dài cần tự động xuống nhiều dòng thay vì chạy ra khỏi nền pill và khung hình.', 14, 150, 500);
assert.ok(layout.rows.length > 1, 'long caption must wrap');
assert.ok(layout.sizes.every(size => ctx.measureText('Một').width <= 150 && size <= 14));
console.log('✔ Cards clip wrapped text, split long tokens and omit excess short-card lines; captions wrap into bounded lines');
